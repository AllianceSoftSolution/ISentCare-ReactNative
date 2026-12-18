import * as Location from 'expo-location';
import { Platform } from 'react-native';

/**
 * Client-side accuracy gate (meters). This is NOT the facility geofence —
 * the backend still enforces SHIFT_GEOFENCE_RADIUS_METERS. Fused GPS often
 * reports 100–400m indoors; rejecting those blocked punch-in/out entirely.
 */
const MAX_ACCURACY_METERS = 300;
const MAX_LOCATION_AGE_MS = 60_000;
const LOCATION_TIMEOUT_MS = 60_000;

export class ShiftLocationError extends Error {
  constructor(
    message: string,
    readonly canOpenSettings = false,
  ) {
    super(message);
    this.name = 'ShiftLocationError';
  }
}

function isValidCoords(location: Location.LocationObject) {
  const { latitude, longitude } = location.coords;
  return (
    Number.isFinite(latitude)
    && Number.isFinite(longitude)
    && latitude >= -90
    && latitude <= 90
    && longitude >= -180
    && longitude <= 180
  );
}

function isFresh(location: Location.LocationObject) {
  const age = Date.now() - location.timestamp;
  return age <= MAX_LOCATION_AGE_MS;
}

function isAccurateEnough(location: Location.LocationObject) {
  const { accuracy } = location.coords;
  // Missing accuracy is common on web / some devices — let the backend geofence decide.
  if (accuracy == null || !Number.isFinite(accuracy)) return true;
  return accuracy <= MAX_ACCURACY_METERS;
}

function isUsableReading(location: Location.LocationObject) {
  return isValidCoords(location) && isFresh(location) && isAccurateEnough(location);
}

function readingRank(location: Location.LocationObject): number {
  const { accuracy } = location.coords;
  if (accuracy == null || !Number.isFinite(accuracy)) return 9999;
  return accuracy;
}

async function readCurrentPosition(): Promise<Location.LocationObject> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Location.getCurrentPositionAsync({
        // High is faster/more reliable than Highest on many Android devices.
        accuracy: Location.Accuracy.High,
        mayShowUserSettingsDialog: true,
      }),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new ShiftLocationError('Could not get a GPS reading in time. Move to an open area and try again.')),
          LOCATION_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

/**
 * A one-time request can resolve with Android's most recent fused-location
 * result before the GPS has had time to improve it. Keep listening briefly
 * when that happens, and use the first usable fix — or the best reading we saw.
 */
function waitForUsablePosition(): Promise<Location.LocationObject> {
  return new Promise((resolve, reject) => {
    let subscription: Location.LocationSubscription | null = null;
    let finished = false;
    let best: Location.LocationObject | null = null;

    const finish = (callback: () => void) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      subscription?.remove();
      callback();
    };

    const timeout = setTimeout(() => {
      finish(() => {
        if (best && isValidCoords(best)) {
          resolve(best);
          return;
        }
        reject(new ShiftLocationError(
          'Could not get an accurate GPS reading in time. Move to an open area and try again.',
        ));
      });
    }, LOCATION_TIMEOUT_MS);

    Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.High,
        timeInterval: 1_000,
        distanceInterval: 0,
        mayShowUserSettingsDialog: true,
      },
      (location) => {
        if (!isValidCoords(location) || !isFresh(location)) return;
        if (!best || readingRank(location) < readingRank(best)) {
          best = location;
        }
        if (isUsableReading(location)) {
          finish(() => resolve(location));
        }
      },
    ).then((nextSubscription) => {
      subscription = nextSubscription;
      // The timeout may have fired while the subscription was being created.
      if (finished) subscription.remove();
    }).catch((error) => {
      finish(() => reject(error));
    });
  });
}

export async function getFreshShiftLocation(): Promise<Location.LocationObjectCoords> {
  if (!(await Location.hasServicesEnabledAsync())) {
    throw new ShiftLocationError('Turn on location services in your device settings, then try again.');
  }

  const permission = await Location.requestForegroundPermissionsAsync();
  if (permission.status !== 'granted') {
    throw new ShiftLocationError(
      permission.canAskAgain
        ? 'Location permission is needed to start this shift. Allow access and try again.'
        : Platform.OS === 'web'
          ? 'Location permission is blocked. Enable location access for this site in your browser settings, then try again.'
          : 'Location permission is blocked. Enable location access for IsentCare in your device settings.',
      !permission.canAskAgain && Platform.OS !== 'web',
    );
  }

  try {
    const location = await readCurrentPosition();
    if (isUsableReading(location)) return location.coords;
    // Keep a mediocre one-shot as fallback if the watch also struggles.
    if (isValidCoords(location) && isFresh(location)) {
      try {
        return (await waitForUsablePosition()).coords;
      } catch {
        return location.coords;
      }
    }
  } catch {
    // A failed one-time request is followed by a foreground GPS watch below.
  }

  try {
    return (await waitForUsablePosition()).coords;
  } catch (locationError) {
    if (locationError instanceof ShiftLocationError) throw locationError;
    throw new ShiftLocationError(
      'Unable to get your current location. Check location services and try again.',
    );
  }
}
