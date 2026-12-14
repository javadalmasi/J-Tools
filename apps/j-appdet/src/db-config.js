/**
 * J App Detector — database schema (IndexedDB).
 */
import { initDB } from "./core/storage/db.js";

initDB({
  name: "jappdet",
  version: 1,
  stores: {
    fingerprintDb: {
      keyPath: "id",
      indexes: [{ name: "importedAt", keyPath: "importedAt" }],
    },
    cveCache: {
      keyPath: "cpe",
    },
  },
});
