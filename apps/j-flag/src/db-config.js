/**
 * J Flag — database schema (IndexedDB).
 * The only store keeps the currently installed IP database plus rollback
 * backups; everything else lives in browser.storage.local via kv.
 */
import { initDB } from "./core/storage/db.js";

initDB({
  name: "jflag",
  version: 1,
  stores: {
    ipdb: {
      keyPath: "id",
      indexes: [{ name: "importedAt", keyPath: "importedAt" }],
    },
  },
});
