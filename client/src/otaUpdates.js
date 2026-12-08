import { Capacitor } from "@capacitor/core";
import { LiveUpdate } from "@capawesome/capacitor-live-update";
import { getOtaManifestUrl, getOtaRetryDelay, validateOtaManifest } from "./otaManifest.js";

const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000;
const MANIFEST_TIMEOUT_MS = 15000;
const OTA_IDLE_DELAY_MS = 90 * 1000;
const OTA_CONSTRAINED_RETRY_MS = 10 * 60 * 1000;
const OTA_RESUME_DELAY_MS = 30 * 1000;

let readyPromise = null;
let updateCheckPromise = null;
let lastSuccessfulCheckAt = 0;
let consecutiveFailures = 0;
let retryTimer = null;
let lastUserActivityAt = Date.now();
let pendingForceCheck = false;

function isSupportedNativeApp() {
  return Capacitor.isNativePlatform() && ["android", "ios"].includes(Capacitor.getPlatform());
}

function isAppVisible() {
  return typeof document === "undefined" || document.visibilityState !== "hidden";
}

function isUserIdle() {
  return Date.now() - lastUserActivityAt >= OTA_IDLE_DELAY_MS;
}

function hasConstrainedConnection() {
  const connection = typeof navigator === "undefined"
    ? null
    : navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  return Boolean(
    connection?.saveData ||
    ["slow-2g", "2g"].includes(String(connection?.effectiveType || "").toLowerCase())
  );
}

async function markCurrentBundleReady() {
  if (!readyPromise) {
    readyPromise = LiveUpdate.ready()
      .then(result => {
        console.info("[iFac OTA] Bundle prêt.", {
          currentBundleId: result?.currentBundleId ?? "default",
          previousBundleId: result?.previousBundleId ?? null,
          rollback: Boolean(result?.rollback)
        });
        return result;
      })
      .catch(error => {
        console.warn("[iFac OTA] Impossible de confirmer le bundle courant.", error);
        return null;
      });
  }
  return readyPromise;
}

// OTA downloads compete for the same limited connection as authenticated API sync.
// Stage them only after a quiet period, and back off further on constrained networks.
function scheduleIdleCheck(force = false, delay = OTA_IDLE_DELAY_MS) {
  if (typeof window === "undefined") return;
  pendingForceCheck = pendingForceCheck || force;
  if (retryTimer !== null) window.clearTimeout(retryTimer);

  retryTimer = window.setTimeout(() => {
    retryTimer = null;
    if (!isAppVisible()) {
      scheduleIdleCheck(pendingForceCheck, OTA_RESUME_DELAY_MS);
      return;
    }
    if (!isUserIdle()) {
      scheduleIdleCheck(pendingForceCheck, OTA_IDLE_DELAY_MS);
      return;
    }
    if (hasConstrainedConnection()) {
      console.info("[iFac OTA] Téléchargement différé : réseau limité ou mode économie de données.");
      scheduleIdleCheck(pendingForceCheck, OTA_CONSTRAINED_RETRY_MS);
      return;
    }

    const shouldForce = pendingForceCheck;
    pendingForceCheck = false;
    void checkForUpdate(shouldForce);
  }, Math.max(0, delay));
}

function scheduleRetry() {
  const delay = getOtaRetryDelay(consecutiveFailures);
  console.info(`[iFac OTA] Nouvelle tentative après une période d'inactivité, dans ${Math.round(delay / 1000)} s.`);
  scheduleIdleCheck(true, delay);
}

async function checkForUpdate(force = false) {
  if (!isSupportedNativeApp() || !isAppVisible()) return;
  if (!isUserIdle() || hasConstrainedConnection()) {
    scheduleIdleCheck(force, hasConstrainedConnection() ? OTA_CONSTRAINED_RETRY_MS : OTA_IDLE_DELAY_MS);
    return;
  }
  if (updateCheckPromise) return updateCheckPromise;
  if (!force && lastSuccessfulCheckAt && Date.now() - lastSuccessfulCheckAt < UPDATE_CHECK_INTERVAL_MS) return;

  updateCheckPromise = (async () => {
    try {
      // The plugin must acknowledge the running bundle before an update can be staged.
      const readyResult = await markCurrentBundleReady();
      if (!readyResult) throw new Error("ota_current_bundle_not_ready");

      const platform = Capacitor.getPlatform();
      const manifestUrl = getOtaManifestUrl(platform);
      if (!manifestUrl) throw new Error("ota_platform_not_supported");
      const url = new URL(manifestUrl);
      url.searchParams.set("_", String(Date.now()));

      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), MANIFEST_TIMEOUT_MS);
      let response;
      try {
        response = await fetch(url.href, {
          method: "GET",
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal: controller.signal
        });
      } finally {
        window.clearTimeout(timeout);
      }

      if (!response.ok) throw new Error(`ota_manifest_http_${response.status}`);

      const manifest = validateOtaManifest(await response.json(), platform);
      if (!manifest) throw new Error("ota_manifest_invalid");

      const [current, next] = await Promise.all([
        LiveUpdate.getCurrentBundle(),
        LiveUpdate.getNextBundle()
      ]);

      if (current?.bundleId === manifest.bundleId || next?.bundleId === manifest.bundleId) {
        lastSuccessfulCheckAt = Date.now();
        consecutiveFailures = 0;
        return;
      }

      // Recheck immediately before the potentially large ZIP transfer.
      if (!isAppVisible() || !isUserIdle() || hasConstrainedConnection()) {
        scheduleIdleCheck(true, hasConstrainedConnection() ? OTA_CONSTRAINED_RETRY_MS : OTA_IDLE_DELAY_MS);
        return;
      }

      const downloaded = await LiveUpdate.getBundles();
      const downloadedIds = Array.isArray(downloaded?.bundleIds) ? downloaded.bundleIds : [];

      if (!downloadedIds.includes(manifest.bundleId)) {
        await LiveUpdate.downloadBundle({
          url: manifest.url,
          bundleId: manifest.bundleId,
          checksum: manifest.checksum,
          signature: manifest.signature
        });
      }

      await LiveUpdate.setNextBundle({ bundleId: manifest.bundleId });
      lastSuccessfulCheckAt = Date.now();
      consecutiveFailures = 0;

      console.info("[iFac OTA] Mise à jour téléchargée et vérifiée. Elle sera activée à la prochaine ouverture complète de l’application.");
    } catch (error) {
      consecutiveFailures += 1;
      console.warn("[iFac OTA] Vérification ou téléchargement impossible.", error);
      scheduleRetry();
    } finally {
      updateCheckPromise = null;
    }
  })();

  return updateCheckPromise;
}

export function initializeOtaUpdates() {
  if (!isSupportedNativeApp()) return undefined;

  // Mark the currently running bundle ready immediately; defer network work.
  void markCurrentBundleReady().then(() => scheduleIdleCheck(true, OTA_IDLE_DELAY_MS));

  const noteUserActivity = () => {
    lastUserActivityAt = Date.now();
  };
  const checkOnResume = () => {
    if (isAppVisible()) scheduleIdleCheck(consecutiveFailures > 0, OTA_RESUME_DELAY_MS);
  };
  const checkOnOnline = () => {
    consecutiveFailures = Math.max(consecutiveFailures, 1);
    scheduleIdleCheck(true, OTA_RESUME_DELAY_MS);
  };
  const checkOnConnectionChange = () => {
    if (isAppVisible()) scheduleIdleCheck(true, OTA_RESUME_DELAY_MS);
  };

  for (const eventName of ["pointerdown", "keydown", "touchstart", "wheel", "click"]) {
    window.addEventListener(eventName, noteUserActivity, { passive: true });
  }
  window.addEventListener("focus", checkOnResume);
  window.addEventListener("online", checkOnOnline);
  document.addEventListener("visibilitychange", checkOnResume);

  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  connection?.addEventListener?.("change", checkOnConnectionChange);

  return () => {
    for (const eventName of ["pointerdown", "keydown", "touchstart", "wheel", "click"]) {
      window.removeEventListener(eventName, noteUserActivity);
    }
    window.removeEventListener("focus", checkOnResume);
    window.removeEventListener("online", checkOnOnline);
    document.removeEventListener("visibilitychange", checkOnResume);
    connection?.removeEventListener?.("change", checkOnConnectionChange);
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }
    pendingForceCheck = false;
  };
}
