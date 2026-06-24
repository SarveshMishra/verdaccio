import { CronJob } from 'cron';
import buildDebug from 'debug';

import type { Config, Logger } from '@verdaccio/types';

import { CacheLedger } from './cache-ledger';
import { getVersion } from './lib/versions-utils';
import { Storage } from './storage';

const debug = buildDebug('verdaccio:cache-eviction');

export class CacheEviction {
  private config: Config;
  private logger: Logger;
  private cacheLedger: CacheLedger;
  private storage: Storage;
  private job: CronJob | null = null;

  constructor(config: Config, logger: Logger, cacheLedger: CacheLedger, storage: Storage) {
    this.config = config;
    this.logger = logger;
    this.cacheLedger = cacheLedger;
    this.storage = storage;
    this.init();
  }

  private init() {
    const evictionConfig = this.config.store?.cache_eviction;
    if (!evictionConfig || !evictionConfig.enabled) {
      return;
    }

    const schedule = evictionConfig.schedule || '0 1 * * *';
    this.job = new CronJob(schedule, async () => {
      await this.runEviction();
    });
    this.job.start();
    debug('Cache eviction cron job started with schedule %s', schedule);
  }

  public async runEviction() {
    const evictionConfig = this.config.store?.cache_eviction;
    if (!evictionConfig || !evictionConfig.enabled) {
      return;
    }

    const maxAgeDays = evictionConfig.max_age_days || 90;
    const evictPrivate = evictionConfig.evict_private || false;
    const excludeList = evictionConfig.exclude || [];
    const dryRun = evictionConfig.dry_run || false;

    this.logger.info(
      { evict_private: evictPrivate },
      'Eviction started (evict_private: @{evict_private})'
    );

    const now = Date.now();
    const records = this.cacheLedger.getPullRecords();
    let evictedCount = 0;
    let freedBytes = 0;

    for (const record of records) {
      const ageDays = (now - record.last_pulled_at) / (1000 * 60 * 60 * 24);
      if (ageDays < maxAgeDays) continue;

      if (this.isExcluded(record.package, excludeList)) {
        this.logger.info({ name: record.package }, 'Skipped: @{name} [excluded]');
        continue;
      }

      try {
        const metadata = await this.storage.getPackageLocalMetadata(record.package);
        const isPrivate = !metadata._uplinks || Object.keys(metadata._uplinks).length === 0;

        if (isPrivate && !evictPrivate) {
          continue; // private package, eviction disabled
        }

        const typeLabel = isPrivate ? 'private' : 'upstream';
        const versionData = getVersion(metadata.versions, record.version);

        if (!dryRun) {
          const filename = `${record.package.replace(/\//, '-')}-${record.version}.tgz`;
          const pkgStorage = (this.storage as any).getPrivatePackageStorage(record.package);

          if (pkgStorage) {
            // Determine size from metadata dist.unpackedSize or similar, but just approximate or 0 if unknown
            const size = versionData?.dist?.unpackedSize || 0;

            try {
              await pkgStorage.deletePackage(filename);
            } catch (e: any) {
              debug('Could not delete tarball %s: %s', filename, e.message);
            }

            if (metadata.versions && metadata.versions[record.version]) {
              delete metadata.versions[record.version];

              if (metadata.time && metadata.time[record.version]) {
                delete metadata.time[record.version];
              }

              // Remove from dist-tags if it was tagged
              for (const tag of Object.keys(metadata['dist-tags'] || {})) {
                if (metadata['dist-tags'][tag] === record.version) {
                  delete metadata['dist-tags'][tag];
                }
              }

              // Update manifest
              await pkgStorage.savePackage(record.package, metadata);
            }

            this.cacheLedger.removePullRecord(record.package, record.version);
            evictedCount++;
            freedBytes += size;

            this.logger.info(
              { name: record.package, version: record.version, type: typeLabel },
              'Evicted: @{name}@@{version} [@{type}]'
            );

            // If no versions left, delete whole package
            if (Object.keys(metadata.versions).length === 0) {
              try {
                await pkgStorage.deletePackage('package.json');
                await pkgStorage.removePackage(record.package);
              } catch (e) {
                debug('Could not remove package folder %s', record.package);
              }
            }
          }
        }
      } catch (err) {
        debug('Error during eviction for %o: %o', record.package, err);
      }
    }

    this.logger.info({ evictedCount }, 'Eviction complete — @{evictedCount} versions evicted');
  }

  private isExcluded(pkgName: string, excludeList: string[]): boolean {
    return excludeList.some((pattern) => {
      const regex = new RegExp('^' + pattern.replace(/\*/g, '.*') + '$');
      return regex.test(pkgName);
    });
  }

  public stop() {
    if (this.job) {
      this.job.stop();
    }
  }
}
