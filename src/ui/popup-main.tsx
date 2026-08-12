/**
 * Extension popup entry — the new UI wired to the REAL background over
 * BridgeWalletService. Also serves the approval windows the background opens at
 * src/ui/popup.html#/approval/<id>, and the Chrome side panel (sidepanel.html
 * loads this same module; the pathname picks the panel shell).
 *
 * SW keepalive: Chrome kills an idle MV3 service worker in ~30s even with open
 * ports. While this window shows an approval prompt, ping the background so the
 * in-memory resolver survives the user reading the prompt (mirrors the legacy
 * popup's contract; pruneStaleApprovals covers the crash case).
 */

import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./tokens/theme.css";
import { App } from "./app/App";
import { UiProvider } from "./state/provider";
import { BridgeWalletService } from "./services/bridge";
import { sendToBackground } from "../lib/messages";
import { surfaceFromPathname } from "../lib/side-panel";

const service = new BridgeWalletService();

function useApprovalKeepalive() {
  const [isApproval, setIsApproval] = useState(() =>
    window.location.hash.startsWith("#/approval/"),
  );
  useEffect(() => {
    const onHash = () => setIsApproval(window.location.hash.startsWith("#/approval/"));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    if (!isApproval) return;
    const timer = setInterval(() => {
      void sendToBackground({ type: "keepalive" }).catch(() => {});
    }, 15_000);
    return () => clearInterval(timer);
  }, [isApproval]);
}

function Popup() {
  useApprovalKeepalive();
  const isApprovalWindow = window.location.hash.startsWith("#/approval/");
  // Same document, same bridge, different shell: a full browser tab gets a
  // responsive column instead of the 360×600 block Chrome sizes the action
  // popup to. Anything that opens this page with ?frame=expanded is a real tab.
  const expanded = new URLSearchParams(window.location.search).get("frame") === "expanded";

  if (surfaceFromPathname(window.location.pathname) === "side-panel") {
    // Chrome owns the panel viewport — user-resizable width (~360px floor),
    // full window height. The expanded tab's responsive shell without the
    // centered max-width gutter: the panel IS a narrow column already.
    //
    // h-dvh, not min-h-dvh: the app Frame (relative h-full, the overlay portal
    // root) resolves its height against this wrapper, and a min-height alone
    // leaves height:auto — the Frame collapsed to content height and every
    // bottom sheet anchored mid-viewport with dead space below it. A definite
    // height also tracks live panel resizes; screens scroll internally.
    return (
      <div className="w-full h-dvh overflow-hidden bg-surface">
        <App />
      </div>
    );
  }

  if (expanded) {
    // Same definite-height chain as the side panel: the tab shell owns the
    // viewport height and the inner column fills it, so sheets, footers, and
    // toasts anchor to the real bottom instead of the content's bottom edge.
    return (
      <div className="h-dvh flex justify-center bg-surface-sunken">
        <div className="w-full max-w-(--expanded-max-w) h-full bg-surface sm:border-x sm:border-border-subtle">
          <App />
        </div>
      </div>
    );
  }

  return (
    <div
      className={
        // Action popup: Chrome sizes the window to content — exact 360×600.
        // Approval window: 380×640 OUTER (chrome included), so fill the real
        // viewport instead of anchoring a fixed block top-left.
        isApprovalWindow ? "w-dvw h-dvh overflow-hidden" : "w-(--popup-w) h-(--popup-h) overflow-hidden"
      }
    >
      <App />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <UiProvider service={service} applyTheme>
      <Popup />
    </UiProvider>
  </React.StrictMode>,
);
