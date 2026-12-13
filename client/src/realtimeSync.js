import { createRealtimeClient } from "@neon/realtime/client";
import { request } from "./apiRequest.js";
import { getRealtimeReconnectDelay, getRealtimeRenewalDelay } from "./realtimeSyncPolicy.js";

const realtimeUrl = import.meta.env.VITE_NEON_REALTIME_URL;
const RENEW_RETRY_MS = 1000;

export async function startRealtimeSync(token) {
  if (!token || !realtimeUrl || typeof window === "undefined") return () => {};

  let client = null;
  let subscription = null;
  let renewalTimer = null;
  let reconnectTimer = null;
  let stopped = false;
  let receivedInitialSnapshot = false;
  let reconnectAttempt = 0;
  let connectionState = "connecting";

  const fetchSealedQuery = () => request("/sync/live", { method: "POST", token });
  const dispatchChange = () => window.dispatchEvent(new Event("ifac:realtime-change"));

  const clearRenewal = () => {
    window.clearTimeout(renewalTimer);
    renewalTimer = null;
  };

  const disposeConnection = () => {
    clearRenewal();
    try { subscription?.unsubscribe(); } catch {}
    subscription = null;
    try { client?.close(); } catch {}
    client = null;
    connectionState = "closed";
  };

  const connect = async () => {
    const sealedQuery = await fetchSealedQuery();
    if (stopped) return;

    client = createRealtimeClient({ url: realtimeUrl });
    receivedInitialSnapshot = false;
    connectionState = "connecting";
    subscription = client.subscribe(sealedQuery);

    subscription.onChange(() => {
      if (!receivedInitialSnapshot) {
        receivedInitialSnapshot = true;
        return;
      }
      dispatchChange();
    });

    subscription.onStateChange(state => {
      connectionState = state?.status || connectionState;
      if (connectionState === "live") {
        reconnectAttempt = 0;
        // Re-read authoritative API data after every new subscription snapshot.
        dispatchChange();
      } else if (connectionState === "error") {
        reconnectAttempt += 1;
        scheduleReconnect(getRealtimeReconnectDelay(reconnectAttempt));
      }
    });

    scheduleRenewal(sealedQuery.expiresAt);
  };

  const scheduleReconnect = delay => {
    if (stopped || reconnectTimer !== null) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;

    const wait = Number.isFinite(delay) ? Math.max(0, delay) : getRealtimeReconnectDelay(reconnectAttempt);
    reconnectTimer = window.setTimeout(async () => {
      reconnectTimer = null;
      if (stopped || (typeof navigator !== "undefined" && !navigator.onLine)) return;
      disposeConnection();
      try {
        await connect();
      } catch {
        reconnectAttempt += 1;
        scheduleReconnect(getRealtimeReconnectDelay(reconnectAttempt));
      }
    }, wait);
  };

  const forceReconnect = () => {
    if (stopped || (typeof navigator !== "undefined" && !navigator.onLine)) return;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    scheduleReconnect(0);
  };

  const scheduleRenewal = expiresAt => {
    clearRenewal();
    renewalTimer = window.setTimeout(async () => {
      if (stopped || !subscription) return;
      let next;
      try {
        next = await fetchSealedQuery();
      } catch {
        // Keep the current subscription while retrying a temporary API failure.
        scheduleRenewal(Date.now() + RENEW_RETRY_MS + 10000);
        return;
      }

      try {
        await subscription.renew(next);
        scheduleRenewal(next.expiresAt);
      } catch {
        forceReconnect();
      }
    }, getRealtimeRenewalDelay(expiresAt));
  };

  const onResume = () => {
    if (document.visibilityState !== "visible") return;
    // Mobile OS suspension can leave a half-open socket that still reports "live".
    // Recreate it to obtain a fresh server snapshot, then refresh active screens.
    dispatchChange();
    forceReconnect();
  };

  const onOnline = () => {
    dispatchChange();
    forceReconnect();
  };

  window.addEventListener("online", onOnline);
  document.addEventListener("visibilitychange", onResume);

  try {
    await connect();
  } catch {
    reconnectAttempt += 1;
    scheduleReconnect(getRealtimeReconnectDelay(reconnectAttempt));
  }

  return () => {
    stopped = true;
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
    window.removeEventListener("online", onOnline);
    document.removeEventListener("visibilitychange", onResume);
    disposeConnection();
  };
}
