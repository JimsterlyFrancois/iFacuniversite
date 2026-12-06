const MAGIC = new Uint8Array([0x49, 0x46, 0x41, 0x43, 0x33, 0x57, 0x50, 0x47]); // IFAC3WPG
const VERSION = 1;
const HEADER_LENGTH = MAGIC.length + 1 + 12;
const AAD = new Uint8Array([...MAGIC, VERSION]);

function assertBytes(value) {
  if (!(value instanceof Uint8Array)) throw new TypeError("document_bytes_must_be_uint8array");
}

function equalPrefix(bytes, prefix) {
  if (bytes.length < prefix.length) return false;
  return prefix.every((value, index) => bytes[index] === value);
}

export function createDocumentKey() {
  const key = new Uint8Array(32);
  crypto.getRandomValues(key);
  return key;
}

export async function encryptDocument(documentBytes, cryptoKey) {
  assertBytes(documentBytes);
  if (!cryptoKey) throw new TypeError("document_key_required");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: AAD, tagLength: 128 },
    cryptoKey,
    documentBytes
  ));
  const output = new Uint8Array(HEADER_LENGTH + ciphertext.length);
  output.set(MAGIC, 0);
  output[MAGIC.length] = VERSION;
  output.set(iv, MAGIC.length + 1);
  output.set(ciphertext, HEADER_LENGTH);
  return output;
}

export async function decryptDocument(encryptedBytes, cryptoKey) {
  assertBytes(encryptedBytes);
  if (!equalPrefix(encryptedBytes, MAGIC)) throw new Error("ifac_document_header_invalid");
  if (encryptedBytes[MAGIC.length] !== VERSION) throw new Error("ifac_document_version_unsupported");
  if (encryptedBytes.length <= HEADER_LENGTH + 15) throw new Error("ifac_document_payload_invalid");
  if (!cryptoKey) throw new TypeError("document_key_required");
  const iv = encryptedBytes.slice(MAGIC.length + 1, HEADER_LENGTH);
  const ciphertext = encryptedBytes.slice(HEADER_LENGTH);
  try {
    return new Uint8Array(await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: AAD, tagLength: 128 },
      cryptoKey,
      ciphertext
    ));
  } catch {
    throw new Error("ifac_document_authentication_failed");
  }
}
