import { createRealtimeClient } from "@neon/realtime/client";
import { request } from "./apiRequest.js";

const realtimeUrl = import.meta.env.VITE_NEON_REALTIME_URL;

export async function startRealtimeSync(token) {
  if (!token || !realtimeUrl) {
    return () => {};
  }

  const client = createRealtimeClient({ url: realtimeUrl });
  let subscription = null;
  let renewalTimer = null;
  let reconnectTimer = null;
  let stopped = false;
  let receivedInitialSnapshot = false;
  let reconnecting = false;

  const fetchSealedQuery = () => request("/sync/live", { method: "POST", token });

  const dispatchChange = () => {
    if (typeof window !== "undefined") window.dispatchEvent(new Event("ifac:realtime-change"));
  };

  const scheduleRenewal = (expiresAt) => {
    window.clearTimeout(renewalTimer);
    renewalTimer = window.setTimeout(async () => {
      if (stopped || !subscription) return;
      try {
        const next = await fetchSealedQuery();
        await subscription.renew(next);
        scheduleRenewal(next.expiresAt);
      } catch {
        scheduleReconnect(1500);
      }
    }, Math.max(1000, expiresAt - Date.now() - 10000));
  };

  const scheduleReconnect = (delay = 2000) => {
    if (stopped || reconnecting || (typeof navigator !== "undefined" && !navigator.onLine)) return;
    reconnecting = true;
    window.clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(async () => {
      reconnecting = false;
      if (stopped) return;
      try {
        subscription?.unsubscribe();
        subscription = null;
        await connect();
      } catch {
        scheduleReconnect(5000);
      }
    }, delay);
  };

  const connect = async () => {
    const sealedQuery = await fetchSealedQuery();
    if (stopped) return;
    receivedInitialSnapshot = false;
    subscription = client.subscribe(sealedQuery);
    subscription.onChange(() => {
      if (!receivedInitialSnapshot) {
        receivedInitialSnapshot = true;
        return;
      }
      dispatchChange();
    });
    subscription.onStateChange((state) => {
      if (state?.status === "error") scheduleReconnect(2000);
    });
    scheduleRenewal(sealedQuery.expiresAt);
  };

  const reconnect = () => {
    if (document.visibilityState === "visible") scheduleReconnect(0);
  };
  window.addEventListener("online", reconnect);
  document.addEventListener("visibilitychange", reconnect);

  try {
    await connect();
  } catch {
    scheduleReconnect(5000);
  }

  return () => {
    stopped = true;
    window.clearTimeout(renewalTimer);
    window.clearTimeout(reconnectTimer);
    window.removeEventListener("online", reconnect);
    document.removeEventListener("visibilitychange", reconnect);
    subscription?.unsubscribe();
    client.close();
  };
}
