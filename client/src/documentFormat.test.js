import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createDocumentKey, decryptDocument, encryptDocument } from "./documentFormat.js";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

async function importKey(raw) {
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

test("iFac document format encrypts and restores the original bytes", async () => {
  const source = new TextEncoder().encode("%PDF-1.7\nprivate course notes");
  const key = await importKey(createDocumentKey());
  const encrypted = await encryptDocument(source, key);
  assert.notDeepEqual(encrypted, source);
  assert.equal(new TextDecoder().decode(await decryptDocument(encrypted, key)), new TextDecoder().decode(source));
  assert.equal(new TextDecoder().decode(encrypted.slice(0, 8)), "IFAC3WPG");
});

test("iFac document format rejects a wrong key", async () => {
  const source = new TextEncoder().encode("private document");
  const key = await importKey(createDocumentKey());
  const wrongKey = await importKey(createDocumentKey());
  const encrypted = await encryptDocument(source, key);
  await assert.rejects(() => decryptDocument(encrypted, wrongKey), /authentication_failed/);
});

test("iFac document format rejects modified or unsupported files", async () => {
  const key = await importKey(createDocumentKey());
  const encrypted = await encryptDocument(new TextEncoder().encode("document"), key);
  const modified = encrypted.slice();
  modified[modified.length - 1] ^= 1;
  await assert.rejects(() => decryptDocument(modified, key), /authentication_failed/);
  await assert.rejects(() => decryptDocument(new Uint8Array([1, 2, 3]), key), /header_invalid/);
  const unsupported = encrypted.slice();
  unsupported[8] = 99;
  await assert.rejects(() => decryptDocument(unsupported, key), /version_unsupported/);
});
