import test from "node:test";
import assert from "node:assert/strict";
import {
  getRealtimeReconnectDelay,
  getRealtimeRenewalDelay,
  REALTIME_RENEW_RETRY_MS
} from "./realtimeSyncPolicy.js";

test("renews a sealed query ten seconds before expiry", () => {
  assert.equal(getRealtimeRenewalDelay(70_000, 20_000), 40_000);
});

test("renews immediately when a sealed query is already near expiry", () => {
  assert.equal(getRealtimeRenewalDelay(25_000, 20_000), 0);
});

test("uses a short retry when expiry metadata is invalid", () => {
  assert.equal(getRealtimeRenewalDelay(undefined, 20_000), REALTIME_RENEW_RETRY_MS);
});

test("uses bounded exponential backoff for reconnect attempts", () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6].map(getRealtimeReconnectDelay),
    [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]
  );
});

test("normalizes invalid reconnect attempt values", () => {
  assert.equal(getRealtimeReconnectDelay(-4), 1_000);
  assert.equal(getRealtimeReconnectDelay(Number.NaN), 1_000);
});
