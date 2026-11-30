# Memory

## Git workflow (required)
- Commit and push on **`AemanNisar`** if available; otherwise **`Aeman`** (this repo’s usual branch).
- Then merge into **`main`** and push `main`. Do not ship commits only on `main`.

## Tasks Completed

- Read AGENTS.md and aligned project with modular folder structure.
- Grouped authentication screens under `src/app/(auth)/`.
- Moved reusable themed components to `src/components/ui/`.
- Extracted login API logic into `src/api/auth.ts`.
- Added `src/api/apiClient.ts` using apisauce with auth request/response transforms.
- Added `src/store/authStore.ts` for token state and logout.
- Refactored auth API calls to use apiClient.
- Updated login/logout flows to sync auth store token.
- Added multi-step registration screen at `src/app/(auth)/register.tsx`.
- Wired Register link on login to navigate to registration.
- Added register API function using apiClient.
- Added onboarding screen `src/app/(auth)/onboarding.tsx` with license, education, and employment sections.
- Added Save and Continue Later button on onboarding.
- Registration now routes to onboarding after successful signup.
- Trimmed apiClient base URL and cleaned .env to fix state fetching.
- Tightened validations (SSN 9 digits, duration one decimal).
- Added DateTimePicker for date fields in registration and onboarding.
- Updated onboarding to a single page with all sections and icons; aligned with web.
- Replaced per-section Save buttons with one Save button that submits all sections sequentially.
- Added `src/app/index.tsx` as the branded splash and session-routing entry point.
- Replaced all direct fetch calls with apiClient across the app.
- Fixed Expo Router typed-route references after restructuring.
- Fixed tab icon color typing in `src/app/(tabs)/_layout.tsx`.
- Added secure session restoration, profile verification routing, and authenticated tab guards.
- Added Get Started, Sign In, and Forgot Password screens with backend password-reset handling.
- Added secure token migration and confirmed sign-out with credential and in-memory state cleanup.
- Added registration age validation, foreground location capture, address suggestions, and session rerouting after signup.
- Applied Flutter-inspired styling to the new authentication screens while keeping onboarding styling unchanged.
- Configured the Expo Location permission message for registration.
- Added paginated per-diem, completed-shift, and permanent-job discovery, with distance filtering, details, and application flows.
- Preserved loaded opportunities when pagination fails and added inline retry actions.
- Forced the app to use a white/light theme regardless of the device appearance setting.
- Added fresh, high-accuracy location checks for shift punch-in and server-side facility geofencing with a configurable 100-meter radius.
- Styled Home with the Flutter-inspired welcome banner and live available/completed shift totals while preserving location-gated shift start.
- Replaced the Calendar placeholder with a selectable month grid, scheduled-shift markers, selected-day shift cards, and month-scoped calendar API loading.
- Added an API-backed Profile header and navigation to existing Shifts, Jobs, and Calendar screens while retaining uploaded-document access and confirmed sign-out.
- Expanded Profile to include all reference menu options and added functional profile details, paginated time sheets/earnings, employment, education, attachment, license, reference, and settings pages; Support and Share launch native actions.
- Added authenticated profile-image rendering and replaced full-screen initial loading indicators on Home, Calendar, and Profile detail screens with skeleton placeholders.
- Kept production punch-in windows on UTC and enabled the newer local-time and missed-shift login messaging only in development; restored the pre-existing account-block behavior for any punch-in outside the scheduled window.
- Verified with `npx tsc --noEmit` and `npx expo lint`.

## Persistent ops context (ALWAYS keep stored / updated)

User directive: **always keep the context stored.** Update this section and the agent store `project-context.md` whenever accounts, build commands, UDIDs, document/open behavior, icons, or API base URLs change. Do not rely on chat history alone.

- Expo/EAS owner account: `this.is.aeman` (project `isentcare_android`).
- Live API: `https://isentcare.com` via `EXPO_PUBLIC_API_BASE_URL` in `eas.json` preview/production.
- Android APK (internal preview):
  `npx eas-cli@latest build --platform android --profile preview --non-interactive`
- iOS internal install (ad hoc, registered devices only):
  `npx eas-cli@latest build --platform ios --profile preview`
- iOS simulator:
  `npx eas-cli@latest build --platform ios --profile ios-simulator`
- Add iPhone UDID (exact format, keep hyphens if present), then rebuild iOS:
  `npx eas-cli@latest device:create`
- Internal iOS builds do **not** appear in App Store Connect/TestFlight until `eas submit`.
- Client install: send Expo build install link (Safari on registered device); raw IPA is a poor client path.
- Documents open via JWT download endpoints `/professional/api/.../download/` then view (Android Intent / iOS in-app viewer). Show BusyOverlay and block duplicate taps while opening.
- Secure-file backend must pass request context when minting `/files/secure/` URLs; never fall back to raw S3 links for mobile.
- Android adaptive icon should stay whitish: `adaptiveIcon.backgroundColor` `#FFFFFF` + white/transparent icon assets (not black corners).
- EAS GraphQL may fail with `getaddrinfo ENOTFOUND api.expo.dev` — retry the same build command when DNS recovers.
- Agent-store mirror: `AgentStores/.../e77cff9d-a5bd-4bf6-9d21-33dde3157fd3/files/project-context.md`
- Latest Android preview APK (finished): https://expo.dev/accounts/this.is.aeman/projects/isentcare_android/builds/dfd53300-b897-4418-b43d-50820a82ed83
- Registration is 3 steps on mobile + website: (1) Create Account — email, phone, password + OTP; (2) Personal Information — rest of profile, no credential repeat; (3) Employment onboarding. APIs: `POST /users/register_account/`, OTP verify, then `POST /users/complete_registration/`. Gate via `Professional.registration_profile_completed` (migration `0103`). Session status `needsProfile` opens step 2.
- Professionals may hold only one license (expiry tracked). No “Add another license” in onboarding; settings Add license only when none exists. API rejects a second create.

<!-- 
________________________
issues:
1. add duration instead of start year end year in employment history.
2. type: You have already added a license. no api call should be made unless all the validaiton are performed so that redundant data storing can be avoided.
3. save using local storage.
4. match the fields, the document encoding problem , signature,
5. Cross-match employment eligiblity sections' dropdown with web ones.
6. The dropdwon in employment eligibility section should be kept same as that in web
7. add the statement of accuracy too and signature canvas too
8.  -->