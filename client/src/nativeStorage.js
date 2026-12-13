import { Capacitor } from "@capacitor/core";
import { SecureStorage } from "@aparajita/capacitor-secure-storage";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { createDocumentKey, encryptDocument, decryptDocument } from "./documentFormat.js";
import { IfacPublicDocuments } from "./androidPublicDocuments.js";

const native = Capacitor.isNativePlatform();
const android = native && Capacitor.getPlatform() === "android";
const PREFIX = "ifac-universite";
const INDEX_KEY = "offline_documents_index";
const SESSION_USER_KEY = "session_user";
const DOCUMENT_KEY_KEY = "document_vault_key_v1";
const OFFLINE_API_CACHE_KEY_KEY = "offline_api_cache_key_v1";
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

export async function ensureNativeDocumentRoot() {
  if (!android) return false;
  await IfacPublicDocuments.ensureRoot();
  return true;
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

function fromBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function safeFolderId(value) {
  const result = String(value ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  return result || null;
}

function androidDocumentFolder(kind, metadata = {}) {
  if (kind === "library") return "DOCUMENTS/SHARED";
  if (kind === "attachment-image") return "COMMUNICATION/ATTACHMENTS/IMAGES";
  if (kind === "attachment-audio") return "COMMUNICATION/ATTACHMENTS/AUDIO";
  if (kind === "attachment-document") return "COMMUNICATION/ATTACHMENTS/DOCUMENTS";
  if (kind === "attachment-other") return "COMMUNICATION/ATTACHMENTS/OTHER";
  if (kind === "recording") return "AUDIO/RECORDINGS";
  if (kind === "transcription") return "AUDIO/TRANSCRIPTIONS";
  const universityId = safeFolderId(metadata.universityId);
  const facultyId = safeFolderId(metadata.facultyId);
  const programId = safeFolderId(metadata.programId);
  const courseId = safeFolderId(metadata.courseId);
  if (universityId && facultyId && programId && courseId) {
    return "DOCUMENTS/UNIVERSITIES/" + universityId + "/FACULTIES/" + facultyId + "/PROGRAMS/" + programId + "/COURSES/" + courseId;
  }
  return "DOCUMENTS/IMPORTS";
}

function safeDocumentFileName(title, id) {
  const base = String(title || `Document ${id}`)
    .replace(/[^A-Za-z0-9._ -]/g, "_")
    .replace(/\.[^.]+$/, "")
    .slice(0, 80) || "document";
  return `${base}-${String(id).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 20)}.doc.3wpng4`;
}

function toBase64(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

async function getOfflineApiCacheKey() {
  if (!android) return null;
  await ensureNativeStorage();
  let encodedKey;
  try {
    encodedKey = await SecureStorage.get(OFFLINE_API_CACHE_KEY_KEY);
  } catch {
    throw new Error("ifac_offline_cache_key_unavailable");
  }
  if (typeof encodedKey !== "string" || !encodedKey) {
    const rawKey = createDocumentKey();
    encodedKey = toBase64(rawKey);
    await SecureStorage.set(OFFLINE_API_CACHE_KEY_KEY, encodedKey);
  }
  return crypto.subtle.importKey("raw", fromBase64(encodedKey), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function protectOfflineApiCacheValue(value) {
  if (!android) return { protected: false, value };
  const key = await getOfflineApiCacheKey();
  const isBlob = typeof Blob !== "undefined" && value instanceof Blob;
  const bytes = isBlob
    ? new Uint8Array(await value.arrayBuffer())
    : new TextEncoder().encode(JSON.stringify(value));
  const encrypted = await encryptDocument(bytes, key);
  return {
    protected: true,
    valueType: isBlob ? "blob" : "json",
    mimeType: isBlob ? value.type : undefined,
    payload: toBase64(encrypted)
  };
}

export async function restoreOfflineApiCacheValue(record) {
  if (!record || record.protected !== true) return record?.value ?? record;
  const key = await getOfflineApiCacheKey();
  const decrypted = await decryptDocument(fromBase64(record.payload), key);
  if (record.valueType === "blob") {
    return new Blob([decrypted], { type: record.mimeType || "application/octet-stream" });
  }
  return JSON.parse(new TextDecoder().decode(decrypted));
}

async function getDocumentVaultKey() {
  await ensureNativeStorage();
  // Do not silently replace a damaged or inaccessible key: doing so would
  // make previously cached documents permanently unreadable.
  let encodedKey;
  try {
    encodedKey = await SecureStorage.get(DOCUMENT_KEY_KEY);
  } catch {
    throw new Error("ifac_document_key_unavailable");
  }
  if (typeof encodedKey !== "string" || !encodedKey) {
    const rawKey = createDocumentKey();
    encodedKey = toBase64(rawKey);
    await SecureStorage.set(DOCUMENT_KEY_KEY, encodedKey);
  }
  const binary = atob(encodedKey);
  const rawKey = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) rawKey[i] = binary.charCodeAt(i);
  return crypto.subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function readStoredFile(path, directory) {
  const result = await Filesystem.readFile({ path, directory });
  const binary = atob(result.data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function cacheNativeDocument(id, title, blob, kind = "class", metadata = {}) {
  if (!(await ensureNativeStorage())) throw new Error("Cette fonction est réservée à l’application native.");
  const key = safeDocumentKey(`${kind}-${id}`);
  const index = await readIndex();
  const previous = index[key] || {};
  let path = `documents/${key}.doc.3wpng4`;
  const sourceBytes = new Uint8Array(await blob.arrayBuffer());
  const encryptedBytes = await encryptDocument(sourceBytes, await getDocumentVaultKey());
  let storageLocation = "private-app";
  let relativePath = null;
  if (android) {
    const saved = await IfacPublicDocuments.save({
      relativePath: androidDocumentFolder(kind, metadata),
      displayName: safeDocumentFileName(title, id),
      mimeType: "application/octet-stream",
      data: toBase64(encryptedBytes)
    });
    path = saved.uri;
    relativePath = saved.relativePath;
    storageLocation = "public-documents";
  } else {
    await Filesystem.writeFile({
      path,
      data: toBase64(encryptedBytes),
      directory: Directory.Data,
      recursive: true
    });
  }
  const now = new Date().toISOString();
  index[key] = {
    ...previous,
    id: String(id),
    kind,
    title: title || `Document ${id}`,
    path,
    storageLocation,
    relativePath,
    academicPath: {
      universityId: safeFolderId(metadata.universityId),
      facultyId: safeFolderId(metadata.facultyId),
      programId: safeFolderId(metadata.programId),
      courseId: safeFolderId(metadata.courseId)
    },
    format: "ifac-3wpng4",
    formatVersion: 1,
    mimeType: blob?.type || "application/pdf",
    sizeBytes: encryptedBytes.byteLength,
    cachedAt: previous.cachedAt || now,
    lastAccessedAt: now
  };
  try {
    await SecureStorage.set(INDEX_KEY, index);
  } catch (error) {
    if (android && storageLocation === "public-documents" && path !== previous.path) {
      await IfacPublicDocuments.delete({ uri: path }).catch(() => {});
    }
    throw error;
  }
  // A replacement is committed in the private index before the old public
  // copy is removed. Repeated downloads therefore do not accumulate files.
  if (android && previous.storageLocation === "public-documents" && previous.path && previous.path !== path) {
    await IfacPublicDocuments.delete({ uri: previous.path }).catch(() => {});
  }
  return index[key];
}

export async function getCachedNativeDocument(id, kind = "class") {
  if (!(await ensureNativeStorage())) return null;
  const key = safeDocumentKey(`${kind}-${id}`);
  const index = await readIndex();
  const entry = index[key];
  if (!entry) return null;
  try {
    let storedBytes;
    let sourceDirectory = Directory.Data;
    if (android && entry.storageLocation === "public-documents") {
      const result = await IfacPublicDocuments.read({ uri: entry.path });
      storedBytes = fromBase64(result.data);
    } else {
      try {
        storedBytes = await readStoredFile(entry.path, Directory.Data);
      } catch {
        // Compatibility: recover documents saved by the temporary-cache test build.
        sourceDirectory = Directory.Cache;
        storedBytes = await readStoredFile(entry.path, Directory.Cache);
      }
    }

    let documentBytes;
    let updatedEntry = { ...entry };
    let stagedPrivatePath = null;
    let migratedCacheCopy = false;
    if (entry.formatVersion === 1 && entry.format === "ifac-3wpng4") {
      documentBytes = await decryptDocument(storedBytes, await getDocumentVaultKey());
      // Move encrypted files left by the earlier cache-only test build into
      // persistent app-private storage without decrypting or re-encrypting them.
      if (sourceDirectory === Directory.Cache) {
        await Filesystem.writeFile({
          path: entry.path,
          data: toBase64(storedBytes),
          directory: Directory.Data,
          recursive: true
        });
        // Keep the cache source until the updated private index is committed.
        migratedCacheCopy = true;
      }
    } else {
      // Existing PDF downloads remain readable and are encrypted in the private app folder
      // on first access. The original is removed only after the protected copy is saved.
      documentBytes = storedBytes;
      const encryptedBytes = await encryptDocument(documentBytes, await getDocumentVaultKey());
      const encryptedPath = `documents/${key}.doc.3wpng4`;
      await Filesystem.writeFile({
        path: encryptedPath,
        data: toBase64(encryptedBytes),
        directory: Directory.Data,
        recursive: true
      });
      stagedPrivatePath = encryptedPath;
      updatedEntry = {
        ...entry,
        path: encryptedPath,
        format: "ifac-3wpng4",
        formatVersion: 1,
        mimeType: entry.mimeType || "application/pdf",
        sizeBytes: encryptedBytes.byteLength
      };
    }

    // Android documents are stored in the phone's visible Documents folder.
    // Migrate older private/cache copies only after the public encrypted copy
    // has been read back and successfully authenticated with the existing key.
    if (android && updatedEntry.storageLocation !== "public-documents") {
      const encryptedForPublic = entry.formatVersion === 1 && entry.format === "ifac-3wpng4"
        ? storedBytes
        : await encryptDocument(documentBytes, await getDocumentVaultKey());
      const saved = await IfacPublicDocuments.save({
        relativePath: androidDocumentFolder(entry.kind, entry.academicPath || {}),
        displayName: safeDocumentFileName(entry.title, entry.id),
        mimeType: "application/octet-stream",
        data: toBase64(encryptedForPublic)
      });
      const verification = await IfacPublicDocuments.read({ uri: saved.uri });
      const verifiedBytes = await decryptDocument(fromBase64(verification.data), await getDocumentVaultKey());
      const expectedBytes = documentBytes instanceof Uint8Array ? documentBytes : new Uint8Array(documentBytes);
      const sameContent = verifiedBytes.byteLength === expectedBytes.byteLength
        && verifiedBytes.every((byte, index) => byte === expectedBytes[index]);
      if (!sameContent) {
        await IfacPublicDocuments.delete({ uri: saved.uri }).catch(() => {});
        throw new Error("ifac_public_document_verification_failed");
      }
      updatedEntry = {
        ...updatedEntry,
        path: saved.uri,
        storageLocation: "public-documents",
        relativePath: saved.relativePath,
        format: "ifac-3wpng4",
        formatVersion: 1,
        sizeBytes: encryptedForPublic.byteLength
      };
    }

    const now = new Date().toISOString();
    updatedEntry = {
      ...updatedEntry,
      sizeBytes: updatedEntry.sizeBytes || storedBytes.byteLength,
      lastAccessedAt: now
    };
    index[key] = updatedEntry;
    try {
      await SecureStorage.set(INDEX_KEY, index);
    } catch (error) {
      if (android && updatedEntry.storageLocation === "public-documents" && updatedEntry.path !== entry.path) {
        await IfacPublicDocuments.delete({ uri: updatedEntry.path }).catch(() => {});
      }
      throw error;
    }
    // The new copy is now authenticated and its location is committed in the
    // secure index. Only after that commit may migration sources be removed.
    if (entry.storageLocation !== "public-documents") {
      if (entry.path && !(stagedPrivatePath && entry.path === stagedPrivatePath)) {
        await Filesystem.deleteFile({ path: entry.path, directory: sourceDirectory }).catch(() => {});
        if (!migratedCacheCopy) {
          await Filesystem.deleteFile({
            path: entry.path,
            directory: sourceDirectory === Directory.Data ? Directory.Cache : Directory.Data
          }).catch(() => {});
        }
      }
      if (stagedPrivatePath && stagedPrivatePath !== updatedEntry.path) {
        await Filesystem.deleteFile({ path: stagedPrivatePath, directory: Directory.Data }).catch(() => {});
      }
    }
    return { ...updatedEntry, blob: new Blob([documentBytes], { type: updatedEntry.mimeType || "application/pdf" }) };
  } catch {
    // Keep the index and encrypted file for recovery; never erase metadata
    // automatically when a key is temporarily unavailable or data is damaged.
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
  // Remove only the selected document. Session data and notes remain untouched.
  if (android && entry.storageLocation === "public-documents") {
    await IfacPublicDocuments.delete({ uri: entry.path });
  } else {
    await Filesystem.deleteFile({ path: entry.path, directory: Directory.Data }).catch(() => {});
    await Filesystem.deleteFile({ path: entry.path, directory: Directory.Cache }).catch(() => {});
  }
  delete index[key];
  await SecureStorage.set(INDEX_KEY, index);
  return true;
}
