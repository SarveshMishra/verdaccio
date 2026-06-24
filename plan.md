1. **Update `ConfigYaml` Interface (`packages/core/types/src/configuration.ts`)**:

   - Use `replace_with_git_merge_diff` to update `store?: any;` to support the new `cache_eviction` configuration options. Add a new `StoreConf` interface with `cache_eviction` options.
   - Verify the update by using `read_file`.

2. **Database Integration (`packages/store/src/cache-ledger.ts`)**:

   - Create a new module `cache-ledger.ts` using `write_file` to manage the SQLite ledger using the `sqlite3` driver.
   - Implement `recordPull(pkgName, version)`, `getPullRecords()`, `removePullRecord(pkgName, version)`, and `getLedgerDbPath()`.
   - Verify the creation and content of the file using `read_file`.

3. **Track Tarball Pulls (`packages/store/src/storage.ts`)**:

   - Use `replace_with_git_merge_diff` to update `Storage.getTarball` to call `recordPull(name, version)` from the new cache ledger when a tarball is requested.
   - Since filename might be `zustand-4.3.0.tgz`, extract the version.
   - Verify the modifications using `read_file`.

4. **Eviction Logic (`packages/store/src/eviction.ts`)**:

   - Create `packages/store/src/eviction.ts` using `write_file`.
   - Implement an eviction job using `cron`.
   - The eviction job will read config, iterate through all packages/versions tracked in the SQLite ledger, determine max age, check if it's private (`_uplinks` empty in `package.json`), check exclusions, and then use `storage.removeTarball` to delete the `.tgz` and update the metadata using `storage.changePackage` to remove the version. If no versions remain, use `storage.removePackage`.
   - Verify the file creation using `read_file`.

5. **Start Eviction Cron Job**:

   - Use `replace_with_git_merge_diff` to initialize the cron job when `Storage` is instantiated in `packages/store/src/storage.ts`.
   - Verify changes using `read_file`.

6. **Add Unit Tests**:

   - Use `write_file` to create `packages/store/test/eviction.spec.ts` to test eviction logic.
   - Tests should verify `evict_private: false` (skips private packages) and `evict_private: true` (evicts private packages).
   - Verify the file creation using `read_file`.

7. **Run Test Suite**:

   - Run the test suite using `run_in_bash_session` with `pnpm test` to check for regressions.

8. **Pre-commit**:

   - Complete pre-commit steps to ensure proper testing, verification, review, and reflection are done.

9. **Submit**:
   - Once tests pass, submit the pull request.
