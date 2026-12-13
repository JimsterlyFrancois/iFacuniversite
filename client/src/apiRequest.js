import { apiUrl } from "./apiBase.js";
import { getOfflineApiResponse, putOfflineApiResponse } from "./offlineApiCache.js";

const DEFAULT_TIMEOUT_MS = 25000;
const DEFAULT_RETRY_DELAY_MS = 900;
const RETRYABLE_STATUS_CODES = new Set([408, 425, 429, 500, 502, 503, 504]);

const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

/**
 * Low-bandwidth, offline-first API client.
 * - Successful GET responses are persisted in IndexedDB, scoped to the signed-in token.
 * - A saved GET response is returned immediately when the device is offline.
 * - Network failures may fall back to the last successful response.
 * - Authentication failures never fall back to cached private data.
 * - Mutating requests are never retried or queued automatically.
 */
export function createApiRequest({
  fetchImpl = (...args) => globalThis.fetch(...args),
  urlForPath = apiUrl,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  waitImpl = wait,
  cache = { get: getOfflineApiResponse, put: putOfflineApiResponse },
  isOnline = () => typeof navigator === "undefined" || navigator.onLine !== false
} = {}) {
  return async function request(path, { token, ...options } = {}) {
    const method = String(options.method || "GET").toUpperCase();
    const hasBody = options.body !== undefined && options.body !== null;
    const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
    const headers = {
      Accept: "application/json",
      ...(hasBody && !isFormData ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers
    };
    const canRetry = method === "GET" || method === "HEAD";
    const cacheable = method === "GET";
    const maxAttempts = canRetry ? 2 : 1;
    const url = urlForPath(path);
    let cached;

    if (cacheable) {
      try { cached = await cache.get(url, token); } catch {}
      if (!isOnline()) {
        if (cached !== undefined) return cached;
        throw new Error("network_unreachable");
      }
    }

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      let response;
      let data;

      try {
        response = await fetchImpl(url, {
          ...options,
          method,
          headers,
          signal: controller.signal
        });
        data = response.status === 204 ? null : await response.json().catch(() => ({}));
      } catch (cause) {
        clearTimeout(timeout);
        const error = new Error(controller.signal.aborted ? "network_timeout" : "network_unreachable");
        error.cause = cause;
        if (attempt + 1 < maxAttempts) {
          await waitImpl(retryDelayMs);
          continue;
        }
        if (cacheable && cached !== undefined) return cached;
        throw error;
      } finally {
        clearTimeout(timeout);
      }

      if (!response.ok) {
        const error = new Error(data?.message || data?.error || `http_${response.status}`);
        error.status = response.status;
        if (canRetry && RETRYABLE_STATUS_CODES.has(response.status) && attempt + 1 < maxAttempts) {
          await waitImpl(retryDelayMs);
          continue;
        }
        if (cacheable && RETRYABLE_STATUS_CODES.has(response.status) && cached !== undefined) return cached;
        throw error;
      }

      if (cacheable) {
        try { await cache.put(url, token, data); } catch {}
      }
      return data;
    }

    if (cacheable && cached !== undefined) return cached;
    throw new Error("network_unreachable");
  };
}

export const request = createApiRequest();
