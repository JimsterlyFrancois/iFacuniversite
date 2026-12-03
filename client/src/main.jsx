import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./style.css";

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).then((registration) => {
      // Ask Chrome to check for a fresh web bundle on launch and when the app resumes.
      void registration.update().catch(() => {});
      const checkForWebUpdate = () => {
        if (document.visibilityState === "visible" && navigator.onLine) {
          void registration.update().catch(() => {});
        }
      };
      document.addEventListener("visibilitychange", checkForWebUpdate);
      window.addEventListener("online", checkForWebUpdate);
    }).catch((error) => {
      console.warn("iFac offline shell registration failed:", error);
    });
  });
}

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);