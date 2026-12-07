import { createRealtimeClient } from "@neon/realtime/client";
import { request } from "./apiRequest.js";
import { getRealtimeReconnectDelay, getRealtimeRenewalDelay } from "./realtimeSyncPolicy.js";

const realtimeUrl = import.meta.env.VITE_NEON_REALTIME_URL;
const RENEW_RETRY_MS = 1000;

export async function startRealtimeSync(token) {
  if (!token || !realtimeUrl || typeof window === "undefined") {
    return () => {};
  }

  let client = null;
  let subscription = null;
  let renewalTimer = null;
  let reconnectTimer = null;
  let stopped = false;
  let receivedInitialSnapshot = false;
  let reconnectAttempt = 0;
  let connectionState = "connecting";

  const fetchSealedQuery = () => request("/sync/live", { method: "POST", token });

  const dispatchChange = () => {
    window.dispatchEvent(new Event("ifac:realtime-change"));
  };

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

  const scheduleReconnect = (delay) => {
    if (stopped || reconnectTimer !== null) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;

    const wait = Number.isFinite(delay)
      ? Math.max(0, delay)
      : getRealtimeReconnectDelay(reconnectAttempt);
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

  const scheduleRenewal = (expiresAt) => {
    clearRenewal();
    renewalTimer = window.setTimeout(async () => {
      if (stopped || !subscription) return;
      let next;
      try {
        next = await fetchSealedQuery();
      } catch {
        // A temporary API/network failure does not require replacing a healthy socket.
        scheduleRenewal(Date.now() + RENEW_RETRY_MS + 10000);
        return;
      }

      try {
        await subscription.renew(next);
        scheduleRenewal(next.expiresAt);
      } catch {
        // Neon subscriptions in error are terminal; reconnect with a fresh client.
        scheduleReconnect(0);
      }
    }, getRealtimeRenewalDelay(expiresAt));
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

    subscription.onStateChange((state) => {
      connectionState = state?.status || connectionState;
      if (connectionState === "live") {
        reconnectAttempt = 0;
        // A fresh subscription also reconciles changes missed while the app was suspended.
        dispatchChange();
      } else if (connectionState === "error") {
        reconnectAttempt += 1;
        scheduleReconnect(getRealtimeReconnectDelay(reconnectAttempt));
      }
    });

    scheduleRenewal(sealedQuery.expiresAt);
  };

  const onResume = () => {
    if (document.visibilityState !== "visible") return;
    // TCP/WebSocket connections can look open after mobile OS suspension while
    // having missed server changes. Always reconcile data on foreground return.
    dispatchChange();
    if (!subscription || ["error", "stale", "closed"].includes(connectionState)) {
      scheduleReconnect(0);
    }
  };

  const onOnline = () => {
    dispatchChange();
    reconnectIfNeeded();
  };

  const reconnectIfNeeded = () => {
    if (document.visibilityState !== "visible") return;
    if (!subscription || ["error", "stale", "closed"].includes(connectionState)) {
      scheduleReconnect(0);
    }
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
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
    window.removeEventListener("online", onOnline);
    document.removeEventListener("visibilitychange", onResume);
    disposeConnection();
  };
}
