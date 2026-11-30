/** Legacy device-wide key — must not be reused across accounts. */
export const LEGACY_ONBOARDING_DRAFT_KEY = 'professional_onboarding_draft';

/** Per-user local draft so a new registrant never sees another account's progress. */
export function onboardingDraftKeyForUser(userId: number | string) {
  return `professional_onboarding_draft:v2:${userId}`;
}
