import apiClient, { setAuthToken } from '@/api/apiClient';
import type { LoginResult } from '@/api/auth';
import { formatApiFailure } from '@/api/work';
import useAuthStore, { type SessionStatus } from '@/store/authStore';
import { deleteStorageItem, getStorageItem, setStorageItem } from '@/utils/storage';

const ACCESS_TOKEN_KEY = 'accessToken';
const REFRESH_TOKEN_KEY = 'refreshToken';
const LEGACY_ACCESS_TOKEN_KEY = 'access_token';
const LEGACY_REFRESH_TOKEN_KEY = 'refresh_token';

let restoreInFlight: Promise<SessionStatus> | null = null;
let refreshInFlight: Promise<boolean> | null = null;

function responseError(
  response: { status?: number; problem?: string | null; data?: unknown },
  fallback: string,
) {
  return formatApiFailure(response, fallback);
}

async function readAccessToken() {
  const token = await getStorageItem(ACCESS_TOKEN_KEY);
  if (token) return token;

  const legacyToken = await getStorageItem(LEGACY_ACCESS_TOKEN_KEY);
  if (!legacyToken) return null;

  await setStorageItem(ACCESS_TOKEN_KEY, legacyToken);
  await deleteStorageItem(LEGACY_ACCESS_TOKEN_KEY);
  const legacyRefreshToken = await getStorageItem(LEGACY_REFRESH_TOKEN_KEY);
  if (legacyRefreshToken) {
    await setStorageItem(REFRESH_TOKEN_KEY, legacyRefreshToken);
    await deleteStorageItem(LEGACY_REFRESH_TOKEN_KEY);
  }
  return legacyToken;
}

async function readRefreshToken() {
  const token = await getStorageItem(REFRESH_TOKEN_KEY);
  if (token) return token;

  const legacyToken = await getStorageItem(LEGACY_REFRESH_TOKEN_KEY);
  if (!legacyToken) return null;

  await setStorageItem(REFRESH_TOKEN_KEY, legacyToken);
  await deleteStorageItem(LEGACY_REFRESH_TOKEN_KEY);
  return legacyToken;
}

export async function saveSessionTokens(tokens: LoginResult) {
  if (!tokens.access) {
    throw new Error('The server did not return an access token.');
  }

  await setStorageItem(ACCESS_TOKEN_KEY, tokens.access);
  if (tokens.refresh) {
    await setStorageItem(REFRESH_TOKEN_KEY, tokens.refresh);
  } else {
    await deleteStorageItem(REFRESH_TOKEN_KEY);
  }
  await deleteStorageItem(LEGACY_ACCESS_TOKEN_KEY);
  await deleteStorageItem(LEGACY_REFRESH_TOKEN_KEY);

  const store = useAuthStore.getState();
  store.setToken(tokens.access);
  store.setSessionStatus('unknown');
  setAuthToken(tokens.access);
}

export async function clearSession() {
  await Promise.all([
    deleteStorageItem(ACCESS_TOKEN_KEY),
    deleteStorageItem(REFRESH_TOKEN_KEY),
    deleteStorageItem(LEGACY_ACCESS_TOKEN_KEY),
    deleteStorageItem(LEGACY_REFRESH_TOKEN_KEY),
  ]);
  useAuthStore.getState().logout();
  setAuthToken(null);
  // Drop in-memory caches so the next account cannot see prior data.
  // Catch import failures (e.g. Jest without ESM dynamic import) so sign-out still completes.
  void import('@/store/profileRecordsCache')
    .then(({ invalidateProfileRecordsCache }) => {
      invalidateProfileRecordsCache();
    })
    .catch(() => undefined);
  void import('@/store/accountSettingsCache')
    .then(({ invalidateAccountSettingsCache }) => {
      invalidateAccountSettingsCache();
    })
    .catch(() => undefined);
  void import('@/store/workListCache')
    .then(({ invalidateWorkListCache }) => {
      invalidateWorkListCache();
    })
    .catch(() => undefined);
  void import('@/store/notificationBadgeStore')
    .then((mod) => {
      mod.default.getState().setCount(0);
    })
    .catch(() => undefined);
}

/**
 * Exchange the stored refresh token for a new access token.
 * Returns true when the session was renewed; false when the user must sign in again.
 */
export async function refreshSessionTokens(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const refresh = await readRefreshToken();
    if (!refresh) return false;

    const response = await apiClient.post<{ access?: string; refresh?: string }>(
      '/users/token/refresh/',
      { refresh },
    );
    const access = response.data?.access;
    if (!response.ok || typeof access !== 'string' || !access) {
      return false;
    }

    // Backend rotates refresh tokens — always persist the newest refresh value.
    await saveSessionTokens({
      access,
      refresh: typeof response.data?.refresh === 'string' && response.data.refresh
        ? response.data.refresh
        : refresh,
    });
    return true;
  })()
    .catch(() => false)
    .finally(() => {
      refreshInFlight = null;
    });

  return refreshInFlight;
}

/**
 * Recover from HTTP 401: refresh once, otherwise clear the session.
 * Returns true when credentials were renewed.
 */
export async function recoverSessionAfterUnauthorized(): Promise<boolean> {
  const renewed = await refreshSessionTokens();
  if (renewed) return true;
  await clearSession();
  return false;
}

type ProfilePayload = {
  verified?: unknown;
  registration_profile_completed?: unknown;
  type?: unknown;
};

function statusFromProfile(data: ProfilePayload | undefined): SessionStatus {
  if (
    data?.type === 'P'
    && data?.registration_profile_completed !== true
  ) {
    useAuthStore.getState().setSessionStatus('needsProfile');
    return 'needsProfile';
  }

  const verified = data?.verified;
  if (verified !== true && verified !== false && verified !== null) {
    throw new Error('The server returned an invalid account verification status.');
  }

  const status = verified ? 'verified' : verified === false ? 'pending' : 'incomplete';
  useAuthStore.getState().setSessionStatus(status);
  return status;
}

async function fetchProfileStatus(): Promise<{
  ok: boolean;
  status?: number;
  data?: ProfilePayload;
  errorResponse?: { status?: number; problem?: string | null; data?: unknown };
}> {
  const response = await apiClient.get<ProfilePayload>('/users/my_profile/');
  return {
    ok: Boolean(response.ok),
    status: response.status,
    data: response.data,
    errorResponse: {
      status: response.status,
      problem: response.problem,
      data: response.data,
    },
  };
}

async function restoreSessionOnce(): Promise<SessionStatus> {
  const store = useAuthStore.getState();
  // Never trust a cached signedOut without re-reading secure storage — login()
  // may clear the in-memory token while a prior accessToken is still on disk.
  store.setSessionStatus('checking');
  try {
    const token = await readAccessToken();
    if (!token) {
      useAuthStore.getState().logout();
      return 'signedOut';
    }

    useAuthStore.getState().setToken(token);
    setAuthToken(token);

    let profile = await fetchProfileStatus();
    if (!profile.ok && profile.status === 401) {
      // Access JWT expired or rejected — renew with refresh before wiping storage.
      const renewed = await refreshSessionTokens();
      if (!renewed) {
        await clearSession();
        return 'signedOut';
      }
      profile = await fetchProfileStatus();
    }

    if (!profile.ok) {
      // Only a true auth failure should wipe credentials. Gateway/5xx HTML pages
      // must not sign the professional out.
      if (profile.status === 401) {
        await clearSession();
        return 'signedOut';
      }
      throw new Error(
        responseError(
          profile.errorResponse ?? {},
          'Unable to verify your account status.',
        ),
      );
    }

    return statusFromProfile(profile.data);
  } catch (error) {
    useAuthStore.getState().setSessionStatus('error');
    throw error;
  }
}

export async function restoreSession(force = false): Promise<SessionStatus> {
  const store = useAuthStore.getState();
  if (
    !force &&
    (store.sessionStatus === 'verified' ||
      store.sessionStatus === 'incomplete' ||
      store.sessionStatus === 'needsProfile' ||
      store.sessionStatus === 'pending')
  ) {
    return store.sessionStatus;
  }

  if (restoreInFlight) return restoreInFlight;

  restoreInFlight = restoreSessionOnce().finally(() => {
    restoreInFlight = null;
  });
  return restoreInFlight;
}
