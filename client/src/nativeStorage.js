import { Capacitor } from "@capacitor/core";
import { SecureStorage } from "@aparajita/capacitor-secure-storage";
import { Directory, Filesystem } from "@capacitor/filesystem";

const native = Capacitor.isNativePlatform();
const PREFIX = "ifac-universite";
const INDEX_KEY = "offline_documents_index";
const SESSION_USER_KEY = "session_user";
let initialized;

async function ensureNativeStorage() {
  if (!native) return false;
  if (!initialized) initialized = SecureStorage.setKeyPrefix(PREFIX);
  await initialized;
  return true;
}

export function isNativeApp() {
  return native;
}

async function readSecureValue(key, fallback = null) {
  if (!(await ensureNativeStorage())) return fallback;
  try {
    return (await SecureStorage.get(key)) ?? fallback;
  } catch (error) {
    // The plugin reports invalidData when one encrypted entry is corrupted.
    // Remove only that entry; never clear the whole Android Keystore namespace.
    if (error?.code === "invalidData") {
      try { await SecureStorage.remove(key); } catch {}
      return fallback;
    }
    throw error;
  }
}

export async function getNativeSession() {
  return (await readSecureValue("session_token", null)) || null;
}

export async function getNativeSessionUser() {
  return (await readSecureValue(SESSION_USER_KEY, null)) || null;
}

export async function saveNativeSession(token, email, user = null) {
  if (!(await ensureNativeStorage())) return;
  await SecureStorage.set("session_token", token);
  if (email) await SecureStorage.set("account_email", email);
  if (user && typeof user === "object" && !Array.isArray(user)) {
    await SecureStorage.set(SESSION_USER_KEY, user);
  }
}

export async function getNativeSavedEmail() {
  return (await readSecureValue("account_email", "")) || "";
}

export async function clearNativeSession() {
  if (!(await ensureNativeStorage())) return;
  await SecureStorage.remove("session_token");
  await SecureStorage.remove(SESSION_USER_KEY).catch(() => {});
}

function privateNotesKey(accountId) {
  const safeId = String(accountId || "default").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 100);
  return `private_notes_${safeId}`;
}

export async function getNativePrivateNotes(accountId) {
  const notes = await readSecureValue(privateNotesKey(accountId), []);
  return Array.isArray(notes) ? notes : [];
}

export async function saveNativePrivateNotes(accountId, notes) {
  if (!(await ensureNativeStorage())) return;
  await SecureStorage.set(privateNotesKey(accountId), Array.isArray(notes) ? notes : []);
}

async function readIndex() {
  const value = await readSecureValue(INDEX_KEY, {});
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function safeDocumentKey(id) {
  return String(id).replace(/[^a-zA-Z0-9_-]/g, "_");
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

export async function cacheNativeDocument(id, title, blob, kind = "class") {
  if (!(await ensureNativeStorage())) throw new Error("Cette fonction est réservée à l’application native.");
  const key = safeDocumentKey(`${kind}-${id}`);
  const path = `documents/${key}.pdf`;
  await Filesystem.writeFile({
    path,
    data: toBase64(await blob.arrayBuffer()),
    directory: Directory.Data,
    recursive: true
  });
  const index = await readIndex();
  const now = new Date().toISOString();
  const previous = index[key] || {};
  index[key] = {
    ...previous,
    id: String(id),
    kind,
    title: title || `Document ${id}`,
    path,
    sizeBytes: Number(blob?.size) || 0,
    cachedAt: previous.cachedAt || now,
    lastAccessedAt: now
  };
  await SecureStorage.set(INDEX_KEY, index);
  return index[key];
}

export async function getCachedNativeDocument(id, kind = "class") {
  if (!(await ensureNativeStorage())) return null;
  const key = safeDocumentKey(`${kind}-${id}`);
  const index = await readIndex();
  const entry = index[key];
  if (!entry) return null;
  try {
    let result;
    try {
      result = await Filesystem.readFile({ path: entry.path, directory: Directory.Data });
    } catch {
      // Migrate downloads created by older APKs from the temporary cache to
      // persistent app data, then remove the temporary duplicate.
      result = await Filesystem.readFile({ path: entry.path, directory: Directory.Cache });
      await Filesystem.writeFile({
        path: entry.path,
        data: result.data,
        directory: Directory.Data,
        recursive: true
      });
      await Filesystem.deleteFile({ path: entry.path, directory: Directory.Cache }).catch(() => {});
      result = await Filesystem.readFile({ path: entry.path, directory: Directory.Data });
    }
    // Older builds could leave the same file in both directories.
    await Filesystem.deleteFile({ path: entry.path, directory: Directory.Cache }).catch(() => {});
    const binary = atob(result.data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const updatedEntry = {
      ...entry,
      sizeBytes: bytes.byteLength,
      lastAccessedAt: new Date().toISOString()
    };
    index[key] = updatedEntry;
    await SecureStorage.set(INDEX_KEY, index);
    return { ...updatedEntry, blob: new Blob([bytes], { type: "application/pdf" }) };
  } catch {
    delete index[key];
    await SecureStorage.set(INDEX_KEY, index);
    return null;
  }
}

export async function listCachedNativeDocuments() {
  const index = await readIndex();
  return Promise.all(Object.values(index).map(async entry => {
    if (Number(entry.sizeBytes) > 0) return entry;
    let sizeBytes = 0;
    try {
      const stat = await Filesystem.stat({ path: entry.path, directory: Directory.Data });
      sizeBytes = Number(stat.size) || 0;
    } catch {
      try {
        const stat = await Filesystem.stat({ path: entry.path, directory: Directory.Cache });
        sizeBytes = Number(stat.size) || 0;
      } catch {}
    }
    return { ...entry, sizeBytes };
  }));
}

export async function deleteCachedNativeDocument(id, kind = "class") {
  if (!(await ensureNativeStorage())) return false;
  const key = safeDocumentKey(`${kind}-${id}`);
  const index = await readIndex();
  const entry = index[key];
  if (!entry) return false;
  // Remove only this document's app-private copies. Session data and notes
  // remain untouched.
  await Filesystem.deleteFile({ path: entry.path, directory: Directory.Data }).catch(() => {});
  await Filesystem.deleteFile({ path: entry.path, directory: Directory.Cache }).catch(() => {});
  delete index[key];
  await SecureStorage.set(INDEX_KEY, index);
  return true;
}
