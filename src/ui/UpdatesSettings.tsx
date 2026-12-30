/**
 * Settings ▸ General ▸ Updates, About — §18.2.1's row, as a bespoke surface.
 *
 * ⚠ This file is Sequence's; everything under `src/updater/` is VENDORED from
 * `amalgative-support/updater` and must not be edited here. This is the seam —
 * the whole of what an app taking the module has to write for this surface.
 *
 * ⚠⚠ **IT REPORTS; THE ONE SWITCH IS A SETTINGS ROW BELOW IT.** Until 2026-10-01
 * Sequence ran no automatic update check — Help ▸ Check for Updates… was the only
 * caller of `runCheck`, so an installed copy never offered a published release on
 * its own (reported 2026-10-01: it was not working on macOS and Linux). `ui/silentUpdateCheck.ts`
 * now runs Redline's schedule, governed by `updates.autoCheck` (on by default),
 * which `settingsTree.ts` renders under this surface. amalgative.com's privacy page
 * already describes update checks and the Settings switch for the applications.
 *
 * ## ⛔⛔ THIS BLOCK USED TO SAY THE OPPOSITE, AND WENT ON SAYING IT
 *
 * It read: *"IT REPORTS THAT THIS BUILD CANNOT UPDATE ITSELF, and that is the
 * point rather than a gap — `isSupported` is hard `false`: self-updating needs
 * the plugin, a feed ENDPOINT and a signing PUBKEY, and none of the three is
 * issued yet."* All three were issued on 2026-09-14 and `0.5.2 B` published
 * signed manifests — and this panel kept telling testers the build could not
 * update itself while the status-bar indicator offered them the update.
 * ⚠ Nothing in this repo caught it. Redline asked whether the privacy page's
 * claim about Sequence was still true, and the answer found this instead.
 *
 * ⚠ There is deliberately NO release-channel selector, though §18.2.1's row
 * names the channel. The feed URL is baked in at build time, so a dropdown here
 * would move and change nothing — and a person who used it would believe they
 * had switched channels. The module's own docblock reaches the same conclusion
 * independently.
 */

import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { hasTauri } from "../ipc/commands";
import { VERSION } from "../version";
import { sequenceHost } from "../licensing/sequenceHost";
import { UpdatesSettingsView } from "../updater/ui/UpdatesSettingsView";
import { useUpdaterStore } from "../state/updaterStore";
import { DEFAULT_UPDATER_TEXT, DEFAULT_UPDATES_SETTINGS_TEXT } from "../updater/defaultText";
import { IDLE } from "../updater/core/policy";
import type { InstallSource } from "../updater/core/host";
import { asSource } from "./installSource";
import { useT } from "../i18n";

/**
 * ⚠⚠ **VALIDATED, not cast.** `install_source` is a Rust command returning a
 * bare `String`, so `as InstallSource` would let a value the Rust side stopped
 * producing — or a typo in a future arm of `classify_install` — flow into
 * `selfUpdates()` and be read as "not appimage, no button", quietly. An
 * unrecognised answer must land on `unknown`, which is the value that WITHHOLDS
 * the update button; that is the safe direction and `sourceOf` says so.
 */
// ⚠ The list and the validator moved to `src/updater/installSource.ts` on 2026-09-14, when the
// updater host became a second reader. One list, two readers — see that file for why not a cast.

/**
 * ⚠ The host's own formatting, because the module has no date policy — its
 * prop comment says so. `undefined` locale means the user's, not the
 * developer's.
 */
export function UpdatesSettings() {
  const { bcp47 } = useT();
  /**
   * ⚠⚠ Resolved ASYNCHRONOUSLY and started at `unknown`, because
   * `UpdaterHost.installSource()` is SYNCHRONOUS and `invoke` is not. A host
   * method that returned a cached value would report `unknown` on the first
   * paint and something else later with nothing re-rendering — so the resolution
   * lives here, where React can own it, and the surface takes the answer as a
   * prop. ⚠ `unknown` is also the honest starting value rather than a
   * placeholder: it is what the platform has told us so far.
   */
  const [source, setSource] = useState<InstallSource>("unknown");
  /*
   * ⚠ Subscribed, not read once: an explicit check from the Help menu moves the store while this
   * panel is open, and a snapshot would leave Settings ▸ Updates describing the moment it mounted.
   */
  const stage = useUpdaterStore((s) => s.stage);
  const version = useUpdaterStore((s) => s.version);
  const lastCheckedMs = useUpdaterStore((s) => s.lastCheckedMs);
  const error = useUpdaterStore((s) => s.error);
  const supported = useUpdaterStore((s) => s.host.isSupported());
  const updater = { ...IDLE, stage, version, lastCheckedMs, error };

  useEffect(() => {
    // ⚠ `npm run dev:web` has no Tauri runtime. Asking anyway throws, and the
    // catch would swallow a REAL failure alongside the expected one.
    if (!hasTauri()) return;
    let live = true;
    void invoke<string>("sequence_install_source")
      .then((s) => {
        if (live) setSource(asSource(s));
      })
      // ⚠ Left at `unknown` on failure — the value that withholds the button.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  return (
    <UpdatesSettingsView
      text={DEFAULT_UPDATES_SETTINGS_TEXT}
      policyText={DEFAULT_UPDATER_TEXT}
      /**
       * ## ⛔⛔ THESE WERE HARDCODED, AND BY 2026-09-14 THEY WERE LYING
       *
       * They read `state={IDLE}` and `isSupported={false}`, with a note saying *"Sequence runs no
       * update check — there is no feed to check against"*. Both were true when written. Then the
       * updater was wired, `0.5.2 B` published signed manifests to dl.amalgative.com, and this
       * panel went on telling a tester **"this build cannot update itself"** while the status-bar
       * indicator and Help ▸ Check for Updates could find, download and install one.
       *
       * ⚠⚠ Two surfaces of one product disagreeing, and the stale half was the one asserted in
       * prose. Found by Redline asking a question about the PRIVACY PAGE — nothing in this repo
       * was looking. The justification outlived the thing it justified, which is the same failure
       * this session hit four times in the version-naming rule.
       *
       * ▶ Both now come from the live store, which is the one place that knows. `IDLE` is still
       * what they show until someone checks — the difference is that it is now a FACT about this
       * session rather than a claim about the product.
       */
      state={updater}
      source={source}
      installedVersion={VERSION.display}
      isBetaChannel={VERSION.channel === "beta"}
      /**
       * ⚠ From the HOST, exactly as the update panel asks it. A hardcoded `false` here is the
       * safe-looking answer and it is not the honest one: it is right in a browser build and
       * wrong in every signed desktop build, which is the half that matters.
       */
      isSupported={supported}
      /**
       * ⚠ The app's OWN constant, reused rather than re-declared, so the next
       * move of the download page is one edit for the whole product — the
       * reasoning `sequenceHost` already records for it.
       * ⛔ `/software/` currently 404s on the live site. That is a DEPLOY gap
       * already tracked for the maintainer, not a reason to invent a second URL here;
       * this surface is now the second place that lands on it.
       */
      downloadUrl={sequenceHost.downloadUrl}
      formatDateTime={(ms) =>
        new Date(ms).toLocaleString(bcp47, { dateStyle: "medium", timeStyle: "short" })
      }
    />
  );
}
