import { Alert, Linking, Platform } from 'react-native';

export type FacilityLocation = {
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zip_code?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  formatted?: string | null;
};

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

export function formatFacilityAddress(location?: FacilityLocation | null): string {
  if (!location) return '';
  if (location.formatted?.trim()) return location.formatted.trim();
  return [location.address, location.city, location.state, location.zip_code]
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean)
    .join(', ');
}

export function facilityMapsUrl(
  location?: FacilityLocation | null,
  facilityName?: string | null,
): string | null {
  if (!location && !facilityName) return null;
  const lat = toFiniteNumber(location?.latitude);
  const lng = toFiniteNumber(location?.longitude);
  const label = formatFacilityAddress(location) || facilityName?.trim() || '';

  if (lat != null && lng != null) {
    const query = encodeURIComponent(`${lat},${lng}`);
    if (Platform.OS === 'ios') {
      return `http://maps.apple.com/?ll=${lat},${lng}&q=${encodeURIComponent(label || `${lat},${lng}`)}`;
    }
    return `https://www.google.com/maps/search/?api=1&query=${query}`;
  }

  if (!label) return null;
  const query = encodeURIComponent(label);
  if (Platform.OS === 'ios') {
    return `http://maps.apple.com/?q=${query}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${query}`;
}

export async function openFacilityMap(
  location?: FacilityLocation | null,
  facilityName?: string | null,
): Promise<void> {
  const url = facilityMapsUrl(location, facilityName);
  if (!url) {
    Alert.alert('Location unavailable', 'No address is on file for this facility yet.');
    return;
  }
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert('Unable to open maps', 'Try again or open Maps manually.');
  }
}
