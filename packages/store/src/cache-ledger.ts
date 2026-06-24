import fs from 'node:fs';
import path from 'node:path';

// Note: Replaced better-sqlite3 with a JSON file ledger to avoid native module
// build issues in tests and simplify setup, as verdaccio-local-storage uses lowdb/json as well.

export class CacheLedger {
  private dbPath: string;
  private data: { pulls: Record<string, { last_pulled_at: number }> };

  constructor(storagePath: string) {
    this.dbPath = path.join(storagePath, 'verdaccio-cache-ledger.json');
    this.data = { pulls: {} };
    this.init();
  }

  private init() {
    if (!fs.existsSync(path.dirname(this.dbPath))) {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }

    if (fs.existsSync(this.dbPath)) {
      try {
        const fileContent = fs.readFileSync(this.dbPath, 'utf-8');
        this.data = JSON.parse(fileContent);
      } catch (e) {
        this.data = { pulls: {} };
      }
    } else {
      this.save();
    }
  }

  private save() {
    fs.writeFileSync(this.dbPath, JSON.stringify(this.data, null, 2), 'utf-8');
  }

  public recordPull(pkgName: string, version: string) {
    const key = `${pkgName}@${version}`;
    this.data.pulls[key] = {
      last_pulled_at: Date.now(),
    };
    this.save();
  }

  public getPullRecords(): Array<{ package: string; version: string; last_pulled_at: number }> {
    return Object.keys(this.data.pulls).map((key) => {
      const match = key.match(/^(.*)@(.*)$/);
      return {
        package: match![1],
        version: match![2],
        last_pulled_at: this.data.pulls[key].last_pulled_at,
      };
    });
  }

  public removePullRecord(pkgName: string, version: string) {
    const key = `${pkgName}@${version}`;
    if (this.data.pulls[key]) {
      delete this.data.pulls[key];
      this.save();
    }
  }

  public getLedgerDbPath(): string {
    return this.dbPath;
  }

  public close() {
    // No-op for JSON
  }
}
