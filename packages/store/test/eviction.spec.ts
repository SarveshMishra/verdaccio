import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CacheLedger } from '../src/cache-ledger';
import { CacheEviction } from '../src/eviction';

describe('Cache Eviction', () => {
  let eviction: CacheEviction;
  let ledger: CacheLedger;
  let mockStorage: any;
  let mockLogger: any;
  let mockConfig: any;
  let storagePath: string;

  beforeEach(() => {
    storagePath = path.join(os.tmpdir(), 'verdaccio-test-eviction-' + Date.now());
    ledger = new CacheLedger(storagePath);

    mockConfig = {
      store: {
        cache_eviction: {
          enabled: true,
          max_age_days: 90,
          schedule: '0 1 * * *',
          evict_private: false,
          exclude: ['@mycompany/*'],
        },
      },
    };

    mockLogger = {
      info: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
    };

    mockStorage = {
      getPackageLocalMetadata: vi.fn(),
      getPrivatePackageStorage: vi.fn(),
    };

    eviction = new CacheEviction(mockConfig, mockLogger, ledger, mockStorage);
  });

  afterEach(() => {
    eviction.stop();
    ledger.close();
  });

  it('should skip private packages if evict_private is false', async () => {
    const pkgName = '@private/pkg';
    const version = '1.0.0';

    // Add old record
    ledger.recordPull(pkgName, version);
    (ledger as any).data.pulls[`${pkgName}@${version}`].last_pulled_at =
      Date.now() - 100 * 24 * 60 * 60 * 1000;
    (ledger as any).save();

    mockStorage.getPackageLocalMetadata.mockResolvedValue({
      name: pkgName,
      versions: { '1.0.0': {} },
      _uplinks: {}, // Private
    });

    await eviction.runEviction();

    // The package should not be removed
    const records = ledger.getPullRecords();
    expect(records.length).toBe(1);
    expect(mockStorage.getPrivatePackageStorage).not.toHaveBeenCalled();
  });

  it('should evict private packages if evict_private is true', async () => {
    mockConfig.store.cache_eviction.evict_private = true;

    const pkgName = '@private/pkg2';
    const version = '1.0.0';

    // Add old record
    ledger.recordPull(pkgName, version);
    (ledger as any).data.pulls[`${pkgName}@${version}`].last_pulled_at =
      Date.now() - 100 * 24 * 60 * 60 * 1000;
    (ledger as any).save();

    mockStorage.getPackageLocalMetadata.mockResolvedValue({
      name: pkgName,
      versions: { '1.0.0': { dist: { unpackedSize: 100 } } },
      _uplinks: {}, // Private
    });

    const mockPkgStorage = {
      deletePackage: vi.fn(),
      savePackage: vi.fn(),
      removePackage: vi.fn(),
    };
    mockStorage.getPrivatePackageStorage.mockReturnValue(mockPkgStorage);

    await eviction.runEviction();

    // The package should be removed
    const records = ledger.getPullRecords();
    expect(records.length).toBe(0);
    expect(mockPkgStorage.deletePackage).toHaveBeenCalledWith('@private-pkg2-1.0.0.tgz');
  });

  it('should skip packages matching the exclude list', async () => {
    mockConfig.store.cache_eviction.evict_private = true;

    const pkgName = '@mycompany/excluded-pkg';
    const version = '1.0.0';

    // Add old record
    ledger.recordPull(pkgName, version);
    (ledger as any).data.pulls[`${pkgName}@${version}`].last_pulled_at =
      Date.now() - 100 * 24 * 60 * 60 * 1000;
    (ledger as any).save();

    await eviction.runEviction();

    const records = ledger.getPullRecords();
    expect(records.length).toBe(1);
    expect(mockStorage.getPackageLocalMetadata).not.toHaveBeenCalled();
  });
});
