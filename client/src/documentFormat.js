const MAGIC = new Uint8Array([0x49, 0x46, 0x41, 0x43, 0x33, 0x57, 0x50, 0x47]); // IFAC3WPG
const VERSION_LEGACY = 1;
const VERSION_CHUNKED = 2;
const LEGACY_HEADER_LENGTH = MAGIC.length + 1 + 12;
const CHUNKED_HEADER_LENGTH = MAGIC.length + 1 + 4 + 8 + 4;
const LEGACY_AAD = new Uint8Array([...MAGIC, VERSION_LEGACY]);
export const DEFAULT_DOCUMENT_CHUNK_SIZE = 256 * 1024;
const MIN_CHUNK_SIZE = 16 * 1024;
const MAX_CHUNK_SIZE = 1024 * 1024;
const GCM_NONCE_LENGTH = 12;
const GCM_TAG_LENGTH = 16;

function assertBytes(value) {
  if (!(value instanceof Uint8Array)) throw new TypeError("document_bytes_must_be_uint8array");
}

function equalPrefix(bytes, prefix) {
  if (bytes.length < prefix.length) return false;
  return prefix.every((value, index) => bytes[index] === value);
}

function assertKey(cryptoKey) {
  if (!cryptoKey) throw new TypeError("document_key_required");
}

function readUint32(bytes, offset) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, false);
}

function readUint64(bytes, offset) {
  const value = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getBigUint64(offset, false);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("ifac_document_size_unsupported");
  return Number(value);
}

function writeUint32(bytes, offset, value) {
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint32(offset, value, false);
}

function writeUint64(bytes, offset, value) {
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setBigUint64(offset, BigInt(value), false);
}

function validateChunkSize(chunkSize) {
  if (!Number.isInteger(chunkSize) || chunkSize < MIN_CHUNK_SIZE || chunkSize > MAX_CHUNK_SIZE) {
    throw new RangeError("ifac_document_chunk_size_invalid");
  }
}

export function createDocumentKey() {
  const key = new Uint8Array(32);
  crypto.getRandomValues(key);
  return key;
}

export async function encryptDocument(documentBytes, cryptoKey) {
  assertBytes(documentBytes);
  assertKey(cryptoKey);
  const iv = crypto.getRandomValues(new Uint8Array(GCM_NONCE_LENGTH));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: LEGACY_AAD, tagLength: 128 },
    cryptoKey,
    documentBytes
  ));
  const output = new Uint8Array(LEGACY_HEADER_LENGTH + ciphertext.length);
  output.set(MAGIC, 0);
  output[MAGIC.length] = VERSION_LEGACY;
  output.set(iv, MAGIC.length + 1);
  output.set(ciphertext, LEGACY_HEADER_LENGTH);
  return output;
}

function parseChunkedHeader(encryptedBytes) {
  assertBytes(encryptedBytes);
  if (!equalPrefix(encryptedBytes, MAGIC)) throw new Error("ifac_document_header_invalid");
  if (encryptedBytes[MAGIC.length] !== VERSION_CHUNKED) throw new Error("ifac_document_version_unsupported");
  if (encryptedBytes.length < CHUNKED_HEADER_LENGTH) throw new Error("ifac_document_header_truncated");
  const chunkSize = readUint32(encryptedBytes, MAGIC.length + 1);
  const plainSize = readUint64(encryptedBytes, MAGIC.length + 5);
  const chunkCount = readUint32(encryptedBytes, MAGIC.length + 13);
  validateChunkSize(chunkSize);
  const expectedCount = Math.ceil(plainSize / chunkSize);
  if (!plainSize || chunkCount !== expectedCount || !chunkCount) throw new Error("ifac_document_header_invalid");
  return { chunkSize, plainSize, chunkCount, dataOffset: CHUNKED_HEADER_LENGTH };
}

function chunkPlainLength(header, index) {
  if (!Number.isInteger(index) || index < 0 || index >= header.chunkCount) {
    throw new RangeError("ifac_document_chunk_index_invalid");
  }
  return index === header.chunkCount - 1
    ? header.plainSize - index * header.chunkSize
    : header.chunkSize;
}

function chunkOffset(header, index) {
  return header.dataOffset + index * (GCM_NONCE_LENGTH + header.chunkSize + GCM_TAG_LENGTH);
}

function chunkAAD(header, index, plainLength) {
  const aad = new Uint8Array(MAGIC.length + 1 + 4 + 8 + 4 + 4);
  aad.set(MAGIC, 0);
  aad[MAGIC.length] = VERSION_CHUNKED;
  writeUint32(aad, MAGIC.length + 1, header.chunkSize);
  writeUint64(aad, MAGIC.length + 5, header.plainSize);
  writeUint32(aad, MAGIC.length + 13, index);
  writeUint32(aad, MAGIC.length + 17, plainLength);
  return aad;
}

/**
 * Format v2: fixed-size independently authenticated AES-GCM chunks.
 * This API still accepts a complete Uint8Array; storage/network streaming must
 * be wired separately before claiming bounded end-to-end memory use.
 */
export async function encryptDocumentChunked(documentBytes, cryptoKey, options = {}) {
  assertBytes(documentBytes);
  assertKey(cryptoKey);
  const chunkSize = options.chunkSize ?? DEFAULT_DOCUMENT_CHUNK_SIZE;
  validateChunkSize(chunkSize);
  if (!documentBytes.length) throw new Error("ifac_document_payload_invalid");
  const chunkCount = Math.ceil(documentBytes.length / chunkSize);
  if (!Number.isSafeInteger(documentBytes.length) || chunkCount > 0xffffffff) {
    throw new RangeError("ifac_document_size_unsupported");
  }
  const header = { chunkSize, plainSize: documentBytes.length, chunkCount };
  const outputLength = CHUNKED_HEADER_LENGTH + documentBytes.length + chunkCount * (GCM_NONCE_LENGTH + GCM_TAG_LENGTH);
  const output = new Uint8Array(outputLength);
  output.set(MAGIC, 0);
  output[MAGIC.length] = VERSION_CHUNKED;
  writeUint32(output, MAGIC.length + 1, chunkSize);
  writeUint64(output, MAGIC.length + 5, documentBytes.length);
  writeUint32(output, MAGIC.length + 13, chunkCount);

  let outputOffset = CHUNKED_HEADER_LENGTH;
  for (let index = 0; index < chunkCount; index += 1) {
    const start = index * chunkSize;
    const part = documentBytes.subarray(start, Math.min(start + chunkSize, documentBytes.length));
    const nonce = crypto.getRandomValues(new Uint8Array(GCM_NONCE_LENGTH));
    const encrypted = new Uint8Array(await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce, additionalData: chunkAAD(header, index, part.length), tagLength: 128 },
      cryptoKey,
      part
    ));
    output.set(nonce, outputOffset);
    outputOffset += GCM_NONCE_LENGTH;
    output.set(encrypted, outputOffset);
    outputOffset += encrypted.length;
  }
  return output;
}

export function getChunkedDocumentInfo(encryptedBytes) {
  const header = parseChunkedHeader(encryptedBytes);
  const expectedLength = header.dataOffset + header.plainSize
    + header.chunkCount * (GCM_NONCE_LENGTH + GCM_TAG_LENGTH);
  if (encryptedBytes.length !== expectedLength) throw new Error("ifac_document_payload_length_invalid");
  return Object.freeze({
    version: VERSION_CHUNKED,
    chunkSize: header.chunkSize,
    plainSize: header.plainSize,
    chunkCount: header.chunkCount
  });
}

export async function decryptDocumentChunk(encryptedBytes, index, cryptoKey) {
  assertBytes(encryptedBytes);
  assertKey(cryptoKey);
  const header = parseChunkedHeader(encryptedBytes);
  const expectedLength = header.dataOffset + header.plainSize
    + header.chunkCount * (GCM_NONCE_LENGTH + GCM_TAG_LENGTH);
  if (encryptedBytes.length !== expectedLength) throw new Error("ifac_document_payload_length_invalid");
  const plainLength = chunkPlainLength(header, index);
  const offset = chunkOffset(header, index);
  const nonce = encryptedBytes.slice(offset, offset + GCM_NONCE_LENGTH);
  const encryptedLength = plainLength + GCM_TAG_LENGTH;
  const ciphertext = encryptedBytes.slice(offset + GCM_NONCE_LENGTH, offset + GCM_NONCE_LENGTH + encryptedLength);
  try {
    return new Uint8Array(await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: nonce, additionalData: chunkAAD(header, index, plainLength), tagLength: 128 },
      cryptoKey,
      ciphertext
    ));
  } catch {
    throw new Error("ifac_document_authentication_failed");
  }
}

export async function decryptDocument(encryptedBytes, cryptoKey) {
  assertBytes(encryptedBytes);
  assertKey(cryptoKey);
  if (!equalPrefix(encryptedBytes, MAGIC)) throw new Error("ifac_document_header_invalid");
  const version = encryptedBytes[MAGIC.length];
  if (version === VERSION_CHUNKED) {
    const header = parseChunkedHeader(encryptedBytes);
    const parts = [];
    for (let index = 0; index < header.chunkCount; index += 1) {
      parts.push(await decryptDocumentChunk(encryptedBytes, index, cryptoKey));
    }
    const output = new Uint8Array(header.plainSize);
    let offset = 0;
    for (const part of parts) {
      output.set(part, offset);
      offset += part.length;
    }
    return output;
  }
  if (version !== VERSION_LEGACY) throw new Error("ifac_document_version_unsupported");
  if (encryptedBytes.length <= LEGACY_HEADER_LENGTH + 15) throw new Error("ifac_document_payload_invalid");
  const iv = encryptedBytes.slice(MAGIC.length + 1, LEGACY_HEADER_LENGTH);
  const ciphertext = encryptedBytes.slice(LEGACY_HEADER_LENGTH);
  try {
    return new Uint8Array(await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: LEGACY_AAD, tagLength: 128 },
      cryptoKey,
      ciphertext
    ));
  } catch {
    throw new Error("ifac_document_authentication_failed");
  }
}
