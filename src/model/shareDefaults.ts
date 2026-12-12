/**
 * §14.3's share-link options, with the workspace's defaults filled in.
 *
 * ⚠⚠ **ONE PLACE, because there are TWO callers** — `publish.link`'s handler
 * and the form in `ui/panels/PermissionsPanel.tsx` that dispatches it. A
 * default applied in the action alone would publish links with an expiry the
 * person never saw in the field they were looking at; applied in the panel
 * alone, an agent calling the action would ignore the firm's standard entirely.
 *
 * ⚠⚠ **THERE IS NO DEFAULT PASSWORD AND THERE MUST NOT BE.** §18.2.1 lists
 * "default share behaviour" for this section, and a password is a SECRET: user
 * settings are exported as a template and travel inside §18.3's shareable
 * profiles, which is exactly why join codes and API keys live in
 * `state/secretsStore` instead. A default password would be one secret shared
 * by every link a firm ever published, written to a file people pass around.
 * The parameter passes through this function untouched so that stays visible.
 *
 * ⚠ **A DEFAULT, not a policy.** An explicit value from the caller wins — the
 * person clearing the expiry field on one link means that link. §18.1's policy
 * is a different mechanism and it acts one layer up, on the setting itself:
 * a locked workspace value is what `settingsStore` resolves before this is
 * reached.
 */

export interface ShareLinkOptions {
  expiresInDays?: number;
  password?: string;
  noDownload?: boolean;
}

export interface ShareDefaults {
  /** ⚠ **Zero means "no default expiry"**, not "expires immediately". */
  expiresInDays: number;
  noDownload: boolean;
}

export function withShareDefaults(asked: ShareLinkOptions, defaults: ShareDefaults): ShareLinkOptions {
  const out: ShareLinkOptions = {};
  const days = asked.expiresInDays ?? (defaults.expiresInDays > 0 ? defaults.expiresInDays : undefined);
  if (days !== undefined) out.expiresInDays = days;
  // ⚠ `??` and not `||`: a caller passing `false` is SAYING no, and a firm's
  // default must not turn that back on. The two are different sentences and
  // `||` cannot tell them apart.
  const noDownload = asked.noDownload ?? defaults.noDownload;
  if (noDownload) out.noDownload = true;
  // ⚠ Untouched. See the header.
  if (asked.password !== undefined) out.password = asked.password;
  return out;
}
