import React from "react";
import ReactDOM from "react-dom/client";
import App from "./ui/App";
import { hasTauri } from "./ipc/commands";
import { startOffline } from "./platform/offline";
import { startPwaInstall } from "./platform/pwaInstall";
import { useSheetStore } from "./store/sheetStore";
import { installNativeContextMenuSuppressor } from "./ui/nativeContextMenu";
import { LicenseGate } from "./licensing/ui/LicenseGate";
import { sequenceHost, primeLicenseHost } from "./licensing/sequenceHost";
import { loadEmbeddedFaces } from "./output/faceStore";
import { sequenceUpdaterHost, primeInstallSource } from "./ui/sequenceUpdaterHost";
import { useUpdaterStore } from "./state/updaterStore";
import { checkForUpdate } from "./ui/checkForUpdate";
import "dockview-react/dist/styles/dockview.css";
import "./theme/tokens.css";
import "./licensing/ui/licensing.css";
import { LICENSING_HOST_STYLE, applyLicensingHostVars } from "./theme/licensingHostVars";

// Flag the web build so chrome gets breathing room under a browser toolbar
// instead of a Tauri title bar. Forked from Draft's main.tsx — and note that
// Draft, not the editor, is where this is actually wired (plan.md §0, A1).
if (!hasTauri()) document.documentElement.dataset.web = "true";
// ⛔ WEB_PARITY.md #28 — the web version loads offline (a no-op on the desktop and in dev).
startOffline();
startPwaInstall({
  onOpenWebFile: (name, bytes) => useSheetStore.getState().openWebBytes(name, bytes),
});

/**
 * ⚠ Before the first render, and never removed. A right-click on a surface with
 * no menu of its own should show NOTHING rather than the webview's
 * back/forward/stop/reload — see `nativeContextMenu.ts`.
 */
installNativeContextMenuSuppressor();

/**
 * ⚠ The licence gate WRAPS App rather than replacing the render: it returns
 * `children` unchanged whenever there is nothing to ask — and for an open product,
 * which Sequence is from 0.6.4 (Apache-2.0, decided 2026-10-10), that is every
 * launch, the first included: no agreement screen, no expiry.
 * `primeLicenseHost` reads the OS user name for the module's host. It was awaited
 * first because the beta agreement (before 0.6.4) had an optional name field, and a
 * promise resolving mid-render would have filled it in under the user's cursor; it
 * stays awaited so the host is complete before the module reads it, whatever mode
 * the compiled-in document selects.
 */
/**
 * §12.11's embedded text faces, loaded BEFORE the first render.
 *
 * ⚠⚠ **Awaited, not fired and forgotten, because text fitting depends on it.**
 * `plot.ts` measures with the faces when it has them, so a plot made in the
 * moments before they arrived would truncate its labels differently from every
 * plot after — the same template producing two layouts within one session, for
 * reasons nobody could see.
 *
 * ⚠ It never blocks startup on failure: `loadEmbeddedFaces` resolves to `null`
 * rather than rejecting, and the app falls back to exactly what shipped before
 * this existed — the estimator and the standard 14. `faceLoadError()` says why.
 */
/**
 * ⛔⛔ **THE UPDATER HOST IS INJECTED HERE, AND A FORGOTTEN INJECTION IS SILENT.**
 *
 * `state/updaterStore.ts` defaults to a host that reports it cannot self-update — the safe value —
 * because the store may not import the host: it lives in `ui/` (the vendored `updater/` tree may
 * import nothing of ours), and `state → ui` would be a cycle. So the wiring happens at startup,
 * and `src/updaterWiring.test.ts` pins that it happens at all: without this line the app would
 * never find an update and nothing would fail.
 *
 * ⚠ `primeInstallSource` is awaited with the rest rather than fired and forgotten: the panel reads
 * the source DURING render, and a promise resolving mid-render would change the answer under it —
 * the same reason `primeLicenseHost` is awaited for the OS user name.
 */
useUpdaterStore.getState().setHost(sequenceUpdaterHost);
// ⚠ Attached rather than implemented in `licensing/`, which may import only `ipc` and
// `version`. `app.checkForUpdates` reaches it here (the module's expiry screen, its other caller,
// never shows: Sequence is an open product from 0.6.4).
sequenceHost.checkForUpdate = checkForUpdate;
// ⚠ On <body> as well as the wrapper below: the Help dialogs are PORTALLED to <body>, outside the
// wrapper, and drew with the module's dark fallbacks in the light theme — `theme/licensingHostVars.ts`.
applyLicensingHostVars(document.body);

void Promise.all([primeLicenseHost(), loadEmbeddedFaces(), primeInstallSource()]).then(() => {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      {/* ⚠ The licensing module's host colours — `theme/licensingHostVars.ts`. */}
      <div style={LICENSING_HOST_STYLE}>
        {/* ⚠ An OPEN product (decided 2026-10-10: nothing at all at start-up): the gate renders <App /> on its
            first render and reads nothing — `src/openSource.test.ts`. Kept as the wrapper so the
            mode stays the licensing module's decision, made by the compiled-in document. */}
        <LicenseGate host={sequenceHost}>
          <App />
        </LicenseGate>
      </div>
    </React.StrictMode>,
  );
});
