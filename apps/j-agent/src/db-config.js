/**
 * J Agent — database schema (IndexedDB).
 */
import { initDB } from "./core/storage/db.js";

initDB({
  name: "jagent",
  version: 1,
  stores: {
    domains: {
      keyPath: "id",
      indexes: [{ name: "host", keyPath: "host", unique: true }],
    },
  },
});
