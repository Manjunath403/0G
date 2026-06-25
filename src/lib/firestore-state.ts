import type { CareState, CaptureMedia, MemoryEvent, PersonProfile } from "./types";

const MAX_INLINE_URL_LENGTH = 4096;

export function sanitizeCareStateForFirestore(state: CareState): Omit<CareState, "latestMobileFrame"> {
  const { latestMobileFrame: _latestMobileFrame, ...rest } = state;
  return {
    ...rest,
    people: (rest.people || []).map(sanitizePerson),
    memoryEvents: (rest.memoryEvents || []).slice(0, 80).map(sanitizeMemoryEvent),
    captureSessions: (rest.captureSessions || []).slice(0, 30).map((session) => ({
      ...session,
      audit_log: (session.audit_log || []).slice(0, 12)
    })),
    captureMedia: (rest.captureMedia || []).slice(0, 30).map(sanitizeCaptureMedia),
    alerts: (rest.alerts || []).slice(0, 40),
    communityTasks: (rest.communityTasks || []).slice(0, 40),
    wearEvents: (rest.wearEvents || []).slice(0, 30),
    rewardTransactions: (rest.rewardTransactions || []).slice(0, 30)
  };
}

export function safeMediaUrlForState(value: unknown) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return isInlineOrHugeUrl(trimmed) ? undefined : trimmed;
}

function sanitizeCaptureMedia(media: CaptureMedia): CaptureMedia {
  const mediaUrl = safeMediaUrlForState(media.media_url);
  const hadUnsafeUrl = Boolean(media.media_url && !mediaUrl);
  return {
    ...media,
    media_url: mediaUrl,
    storage_path: media.storage_path || (hadUnsafeUrl ? `ephemeral://${media.kind}/${media.id}` : media.storage_path)
  };
}

function sanitizeMemoryEvent(event: MemoryEvent): MemoryEvent {
  return {
    ...event,
    media_url: safeMediaUrlForState(event.media_url)
  };
}

function sanitizePerson(person: PersonProfile): PersonProfile {
  return {
    ...person,
    profile_photo_url: safeMediaUrlForState(person.profile_photo_url) || "/samples/rwa.svg"
  };
}

function isInlineOrHugeUrl(value: string) {
  return value.startsWith("data:") || value.length > MAX_INLINE_URL_LENGTH;
}
