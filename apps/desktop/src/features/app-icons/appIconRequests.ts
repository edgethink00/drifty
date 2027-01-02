import { isExcludedSegment, type ActivitySegment, type AppIconMap, type AppIdentity } from "@drifty/domain";

export type AppIconSubject = Pick<ActivitySegment, "appName" | "bundleId" | "exclusionSource">;

/**
 * Icon maps are keyed by names recorded from the computer, and an app can be
 * called "constructor". Without a prototype, a missing icon stays missing
 * instead of resolving to a built-in such as `Object.prototype.constructor`.
 */
export function createIconMap(entries: Readonly<Record<string, string | null>> = {}): Record<string, string | null> {
  return Object.assign(Object.create(null) as Record<string, string | null>, entries);
}

export function collectMissingAppIconRequests(segments: readonly AppIconSubject[], currentIcons: AppIconMap): AppIdentity[] {
  const requests = new Map<string, AppIdentity>();

  for (const segment of segments) {
    if (isExcludedSegment(segment)) continue;
    const identity = segmentToAppIdentity(segment);
    const identityKey = appIconIdentityKey(identity);
    if (hasIconEntry(currentIcons, identityKey)) continue;
    if (!requests.has(identityKey)) requests.set(identityKey, identity);
  }

  return Array.from(requests.values());
}

export function mergeAppIconResults(currentIcons: AppIconMap, identities: readonly AppIdentity[], resolvedIcons: AppIconMap): AppIconMap {
  let changed = false;
  const nextIcons = createIconMap(currentIcons);
  const resolved = createIconMap(resolvedIcons);

  for (const identity of identities) {
    const identityKey = appIconIdentityKey(identity);
    const iconSrc = resolved[identityKey] ?? resolved[identity.appName] ?? null;

    if (nextIcons[identityKey] !== iconSrc) {
      nextIcons[identityKey] = iconSrc;
      changed = true;
    }
    if (nextIcons[identity.appName] !== iconSrc) {
      nextIcons[identity.appName] = iconSrc;
      changed = true;
    }
  }

  return changed ? nextIcons : currentIcons;
}

function segmentToAppIdentity(segment: AppIconSubject): AppIdentity {
  const bundleId = segment.bundleId?.trim();
  return { appName: segment.appName, bundleId: bundleId ? bundleId : null };
}

export function appIconIdentityKey(identity: AppIdentity): string {
  const bundleId = identity.bundleId?.trim();
  return bundleId ? bundleId : identity.appName;
}

function hasIconEntry(appIcons: AppIconMap, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(appIcons, key);
}

export type AppIconLoadRequest = {
  readonly segments: readonly AppIconSubject[];
  readonly shouldReportFailure?: () => boolean;
  readonly failureMessage: string;
};
