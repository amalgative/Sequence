/**
 * Pure helper for summarizing optional additive `capabilities.cloud` metadata
 * from Amalgative Server v0.2.5+ `GET /info` discovery responses.
 */

export interface CloudCapabilitiesMap {
  readonly cloud?: Readonly<Record<string, unknown>>;
  readonly [key: string]: unknown;
}

function capabilityLabel(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase());
}

/**
 * Summarize optional additive `capabilities.cloud` flags from Server v0.2.5+
 * `GET /info` responses without assuming fixed capability keys.
 */
export function summarizeCloudCapabilities(
  capabilities: CloudCapabilitiesMap | undefined,
): { enabled: boolean; features: string[] } {
  const cloud = capabilities?.cloud;
  if (!cloud || typeof cloud !== "object" || Array.isArray(cloud)) {
    return { enabled: false, features: [] };
  }
  const features: string[] = [];
  for (const [key, val] of Object.entries(cloud)) {
    const label = capabilityLabel(key);
    if (typeof val === "boolean") {
      if (val) features.push(label);
    } else if (Array.isArray(val)) {
      if (val.length > 0) features.push(`${label} (${val.map(String).join(", ")})`);
    } else if (typeof val === "object" && val !== null) {
      const rec = val as Record<string, unknown>;
      if ("enabled" in rec) {
        if (rec.enabled === true) features.push(label);
      } else if (Object.keys(rec).length > 0) {
        features.push(label);
      }
    } else if (typeof val === "string") {
      const trimmed = val.trim();
      if (trimmed && trimmed !== "off" && trimmed !== "disabled" && trimmed !== "false") {
        features.push(`${label}: ${trimmed}`);
      }
    }
  }
  return { enabled: features.length > 0, features };
}

export interface CloudOwnerCheckable {
  readonly defaultRole?: string;
  readonly roles?: readonly string[];
  readonly org?: { readonly defaultRole?: string };
}

/** True when a Cloud user profile holds org-owner access (`defaultRole: "owner"`). */
export function isCloudOrgOwner(profile: CloudOwnerCheckable | null | undefined): boolean {
  if (!profile) return false;
  return (
    profile.org?.defaultRole === "owner" ||
    profile.defaultRole === "owner" ||
    Boolean(profile.roles?.includes("owner"))
  );
}
