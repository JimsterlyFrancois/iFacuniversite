import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  createDocumentKey,
  decryptDocument,
  decryptDocumentChunk,
  encryptDocument,
  encryptDocumentChunked,
  getChunkedDocumentInfo
} from "./documentFormat.js";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

async function importKey(raw) {
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

test("legacy v1 document format remains readable", async () => {
  const source = new TextEncoder().encode("%PDF-1.7\nprivate course notes");
  const key = await importKey(createDocumentKey());
  const encrypted = await encryptDocument(source, key);
  assert.notDeepEqual(encrypted, source);
  assert.deepEqual(await decryptDocument(encrypted, key), source);
  assert.equal(new TextDecoder().decode(encrypted.slice(0, 8)), "IFAC3WPG");
  assert.equal(encrypted[8], 1);
});

test("legacy v1 rejects a wrong key and modified or unsupported files", async () => {
  const key = await importKey(createDocumentKey());
  const wrongKey = await importKey(createDocumentKey());
  const encrypted = await encryptDocument(new TextEncoder().encode("private document"), key);
  const modified = encrypted.slice();
  modified[modified.length - 1] ^= 1;
  await assert.rejects(() => decryptDocument(encrypted, wrongKey), /authentication_failed/);
  await assert.rejects(() => decryptDocument(modified, key), /authentication_failed/);
  await assert.rejects(() => decryptDocument(new Uint8Array([1, 2, 3]), key), /header_invalid/);
  const unsupported = encrypted.slice();
  unsupported[8] = 99;
  await assert.rejects(() => decryptDocument(unsupported, key), /version_unsupported/);
});

test("v2 encrypts independently authenticated chunks and restores the original", async () => {
  const source = Uint8Array.from({ length: 150_123 }, (_, index) => index % 251);
  const key = await importKey(createDocumentKey());
  const encrypted = await encryptDocumentChunked(source, key, { chunkSize: 16 * 1024 });
  const info = getChunkedDocumentInfo(encrypted);
  assert.equal(info.version, 2);
  assert.equal(info.chunkCount, 10);
  assert.equal(info.plainSize, source.length);
  assert.deepEqual(await decryptDocument(encrypted, key), source);
  assert.deepEqual(await decryptDocumentChunk(encrypted, 4, key), source.slice(4 * info.chunkSize, 5 * info.chunkSize));
});

test("v2 rejects a wrong key, a corrupted chunk, and a corrupted header", async () => {
  const source = crypto.getRandomValues(new Uint8Array(40_000));
  const key = await importKey(createDocumentKey());
  const wrongKey = await importKey(createDocumentKey());
  const encrypted = await encryptDocumentChunked(source, key, { chunkSize: 16 * 1024 });
  await assert.rejects(() => decryptDocumentChunk(encrypted, 0, wrongKey), /authentication_failed/);

  const corrupted = encrypted.slice();
  const info = getChunkedDocumentInfo(corrupted);
  const secondChunkOffset = 8 + 1 + 4 + 8 + 4 + (12 + info.chunkSize + 16);
  corrupted[secondChunkOffset + 12 + 5] ^= 1;
  await assert.rejects(() => decryptDocumentChunk(corrupted, 1, key), /authentication_failed/);

  const badHeader = encrypted.slice();
  badHeader[11] = 0;
  await assert.rejects(() => getChunkedDocumentInfo(badHeader), /chunk_size_invalid/);
});

test("v2 rejects truncated, overlong, and invalid chunk requests", async () => {
  const source = new TextEncoder().encode("x".repeat(20_000));
  const key = await importKey(createDocumentKey());
  const encrypted = await encryptDocumentChunked(source, key, { chunkSize: 16 * 1024 });
  await assert.rejects(() => decryptDocument(encrypted.slice(0, -1), key), /payload_length_invalid/);
  await assert.rejects(() => getChunkedDocumentInfo(new Uint8Array([...encrypted, 0])), /payload_length_invalid/);
  await assert.rejects(() => decryptDocumentChunk(encrypted, 8, key), /chunk_index_invalid/);
});

test("v2 rejects invalid chunk sizes and empty payloads", async () => {
  const key = await importKey(createDocumentKey());
  await assert.rejects(() => encryptDocumentChunked(new Uint8Array(0), key), /payload_invalid/);
  await assert.rejects(() => encryptDocumentChunked(new Uint8Array(1), key, { chunkSize: 1024 }), /chunk_size_invalid/);
});
