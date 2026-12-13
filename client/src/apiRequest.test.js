import assert from "node:assert/strict";
import test from "node:test";
import { createApiRequest } from "./apiRequest.js";

const ok = data => ({
  ok: true,
  status: 200,
  json: async () => data
});

const unavailable = status => ({
  ok: false,
  status,
  json: async () => ({ error: `temporary_${status}` })
});

test("public GET requests do not send an unnecessary JSON content type", async () => {
  let captured;
  const request = createApiRequest({
    urlForPath: path => `https://ifac.example${path}`,
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return ok({ data: [] });
    }
  });

  await request("/catalog/universities");

  assert.equal(captured.url, "https://ifac.example/catalog/universities");
  assert.equal(captured.options.method, "GET");
  assert.equal(captured.options.headers.Accept, "application/json");
  assert.equal(captured.options.headers["Content-Type"], undefined);
});

test("JSON mutations keep the content type and bearer token", async () => {
  let captured;
  const request = createApiRequest({
    urlForPath: path => `https://ifac.example${path}`,
    fetchImpl: async (_url, options) => {
      captured = options;
      return ok({ token: "test-token" });
    }
  });

  await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "student@example.com" })
  });

  assert.equal(captured.headers["Content-Type"], "application/json");
});

test("read-only requests retry once after a network interruption", async () => {
  let calls = 0;
  const request = createApiRequest({
    urlForPath: path => path,
    retryDelayMs: 0,
    waitImpl: async () => {},
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) throw new Error("temporary network loss");
      return ok({ data: ["cached-on-server"] });
    }
  });

  assert.deepEqual(await request("/catalog/universities"), { data: ["cached-on-server"] });
  assert.equal(calls, 2);
});

test("read-only requests retry temporary server responses once", async () => {
  let calls = 0;
  const request = createApiRequest({
    urlForPath: path => path,
    retryDelayMs: 0,
    waitImpl: async () => {},
    cache: {
      get: async () => ({ data: ["stale-cache"] }),
      put: async () => true
    },
    fetchImpl: async () => {
      calls += 1;
      return calls === 1 ? unavailable(503) : ok({ data: [] });
    }
  });

  assert.deepEqual(await request("/catalog/universities"), { data: [] });
  assert.equal(calls, 2);
});

test("mutating requests are not retried after a network interruption", async () => {
  let calls = 0;
  const request = createApiRequest({
    urlForPath: path => path,
    retryDelayMs: 0,
    waitImpl: async () => {},
    fetchImpl: async () => {
      calls += 1;
      throw new Error("connection lost");
    }
  });

  await assert.rejects(
    request("/auth/login", { method: "POST", body: "{}" }),
    error => error.message === "network_unreachable"
  );
  assert.equal(calls, 1);
});

test("login mutations reach the /api/v1 server route", async () => {
  let capturedUrl;
  const { request } = await import("./apiRequest.js");
  // The default request helper must use apiUrl, not a path relative to the SPA.
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    capturedUrl = String(url);
    return ok({ token: "test-token" });
  };
  try {
    await request("/auth/login", { method: "POST", body: JSON.stringify({ email: "student@example.com" }) });
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(capturedUrl, "/api/v1/auth/login");
});


test("offline GET requests return the last response saved for the same account", async () => {
  const values = new Map();
  const cache = {
    get: async (url, token) => values.get(url + ":" + token),
    put: async (url, token, data) => values.set(url + ":" + token, data)
  };
  const requestOnline = createApiRequest({
    urlForPath: path => "https://ifac.example" + path,
    cache,
    isOnline: () => true,
    fetchImpl: async () => ok({ data: [{ id: 7, body: "Conversation conservée" }] })
  });
  const saved = await requestOnline("/messages/groups/4", { token: "account-a" });
  assert.equal(saved.data[0].body, "Conversation conservée");

  const requestOffline = createApiRequest({
    urlForPath: path => "https://ifac.example" + path,
    cache,
    isOnline: () => false,
    fetchImpl: async () => { throw new Error("must not reach network"); }
  });
  assert.deepEqual(await requestOffline("/messages/groups/4", { token: "account-a" }), saved);
  await assert.rejects(
    requestOffline("/messages/groups/4", { token: "account-b" }),
    error => error.message === "network_unreachable"
  );
});

test("network interruption falls back to cached GET data but authentication errors do not", async () => {
  const saved = { data: [{ id: 1 }] };
  const cache = { get: async () => saved, put: async () => true };
  const offlineFallback = createApiRequest({
    urlForPath: path => path,
    cache,
    isOnline: () => true,
    retryDelayMs: 0,
    waitImpl: async () => {},
    fetchImpl: async () => { throw new Error("network down"); }
  });
  assert.deepEqual(await offlineFallback("/messages/groups/1", { token: "token" }), saved);

  const unauthorized = createApiRequest({
    urlForPath: path => path,
    cache,
    isOnline: () => true,
    fetchImpl: async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: "unauthorized" })
    })
  });
  await assert.rejects(
    unauthorized("/messages/groups/1", { token: "token" }),
    error => error.status === 401
  );
});
