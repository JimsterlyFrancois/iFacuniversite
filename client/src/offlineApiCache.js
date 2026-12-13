import { protectOfflineApiCacheValue, restoreOfflineApiCacheValue } from "./nativeStorage.js";

const DB_NAME = "ifac-offline-data";
const STORE_NAME = "responses";
const DB_VERSION = 1;
const memoryFallback = new Map();
let databasePromise;

function openDatabase() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (!databasePromise) {
    databasePromise = new Promise((resolve) => {
      try {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            const store = db.createObjectStore(STORE_NAME, { keyPath: "key" });
            store.createIndex("savedAt", "savedAt");
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return databasePromise;
}

async function scopeToken(token) {
  if (!token) return "public";
  try {
    if (globalThis.crypto?.subtle && typeof TextEncoder !== "undefined") {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
      return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    }
  } catch {}
  let hash = 2166136261;
  for (let i = 0; i < token.length; i += 1) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

async function makeKey(url, token) {
  return (await scopeToken(token)) + ":" + String(url);
}

function transactionRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("offline_cache_read_failed"));
  });
}

export async function getOfflineApiResponse(url, token) {
  const key = await makeKey(url, token);
  const db = await openDatabase();
  if (!db) return memoryFallback.has(key) ? restoreOfflineApiCacheValue(memoryFallback.get(key)) : undefined;
  try {
    const tx = db.transaction(STORE_NAME, "readonly");
    const record = await transactionRequest(tx.objectStore(STORE_NAME).get(key));
    return record ? await restoreOfflineApiCacheValue(record.data) : undefined;
  } catch {
    return memoryFallback.has(key) ? restoreOfflineApiCacheValue(memoryFallback.get(key)) : undefined;
  }
}

export async function putOfflineApiResponse(url, token, data) {
  const key = await makeKey(url, token);
  const db = await openDatabase();
  if (!db) {
    memoryFallback.set(key, await protectOfflineApiCacheValue(data));
    return false;
  }
  try {
    const protectedData = await protectOfflineApiCacheValue(data);
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put({ key, data: protectedData, savedAt: Date.now() });
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error("offline_cache_write_failed"));
      tx.onabort = () => reject(tx.error || new Error("offline_cache_write_aborted"));
    });
    return true;
  } catch {
    memoryFallback.set(key, await protectOfflineApiCacheValue(data));
    return false;
  }
}


export async function fetchOfflineAsset(url, token, fetchImpl = (...args) => globalThis.fetch(...args)) {
  const cacheUrl = "asset:" + String(url);
  let cached;
  try { cached = await getOfflineApiResponse(cacheUrl, token); } catch {}
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return typeof Blob !== "undefined" && cached instanceof Blob ? cached : null;
  }

  try {
    const response = await fetchImpl(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!response.ok) {
      if (response.status >= 500 && typeof Blob !== "undefined" && cached instanceof Blob) return cached;
      return null;
    }
    const blob = await response.blob();
    await putOfflineApiResponse(cacheUrl, token, blob);
    return blob;
  } catch {
    return typeof Blob !== "undefined" && cached instanceof Blob ? cached : null;
  }
}
