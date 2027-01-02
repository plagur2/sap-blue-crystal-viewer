/**
 * Phase 14 — Zero-dependency IndexedDB Workspace Cache for large ABAP repositories.
 * Gracefully no-ops in headless / private environments without IndexedDB.
 */
const DB_NAME = "sap_bc_workspace_idb_v1";
const STORE_NAME = "repos";

function openIdb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME))
        db.createObjectStore(STORE_NAME);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveRepoCache(key, payload) {
  try {
    const db = await openIdb();
    if (!db) return false;
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put({ savedAt: Date.now(), payload }, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    return false;
  }
}

export async function loadRepoCache(key) {
  try {
    const db = await openIdb();
    if (!db) return null;
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result?.payload || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}
