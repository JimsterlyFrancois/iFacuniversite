import assert from "node:assert/strict";
import test from "node:test";
import { getOfflineApiResponse, putOfflineApiResponse } from "./offlineApiCache.js";

test("offline API cache persists response data within an account scope", async () => {
  const url = "https://ifac.example/api/v1/messages/groups/42";
  const response = { data: [{ id: 3, body: "Message conservé" }] };
  await putOfflineApiResponse(url, "token-account-one", response);

  assert.deepEqual(await getOfflineApiResponse(url, "token-account-one"), response);
  assert.equal(await getOfflineApiResponse(url, "token-account-two"), undefined);
});

test("offline API cache stores empty responses as valid data", async () => {
  const url = "https://ifac.example/api/v1/notifications";
  await putOfflineApiResponse(url, "token-empty", { data: [] });
  assert.deepEqual(await getOfflineApiResponse(url, "token-empty"), { data: [] });
});
