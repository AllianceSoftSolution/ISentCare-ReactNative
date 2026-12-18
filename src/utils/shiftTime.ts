/** Resolve display TZ the same way backend does for LOCAL_DB vs production. */
function resolveShiftTimeZone(): string {
  const configured =
    typeof process !== 'undefined' ? process.env?.EXPO_PUBLIC_SHIFT_TIME_ZONE?.trim() : '';
  if (configured) return configured;
  const apiBase =
    typeof process !== 'undefined' ? (process.env?.EXPO_PUBLIC_API_BASE_URL ?? '') : '';
  // Local Django (LOCAL_DB) defaults to Asia/Karachi — match when talking to localhost.
  if (/localhost|127\.0\.0\.1/i.test(apiBase)) {
    return 'Asia/Karachi';
  }
  return 'America/New_York';
}

/** Facility shift display timezone — matches backend SHIFT_TIME_ZONE. */
export const SHIFT_TIME_ZONE = resolveShiftTimeZone();

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

/** 24h hour + minute → `12:50 pm` style (matches shift window labels). */
function format12HourClock(hour24: number, minute: string | number): string {
  const h = ((Number(hour24) % 24) + 24) % 24;
  const display = h % 12 || 12;
  const suffix = h >= 12 ? 'pm' : 'am';
  return `${display}:${pad2(Number(minute))} ${suffix}`;
}

/**
 * Format a punch / clock time for display in SHIFT_TIME_ZONE (12-hour + am/pm).
 *
 * - ISO timestamps (with Z/offset) → wall clock in SHIFT_TIME_ZONE
 * - Already-local "HH:mm" / "HH:mm:ss" from the API → convert to 12-hour
 * - Unparseable → original string
 */
export function formatPunchClockTime(
  value?: string | null,
  timeZone: string = SHIFT_TIME_ZONE,
): string {
  if (value === null || value === undefined) return '';
  const raw = String(value).trim();
  if (!raw) return '';

  // Legacy / timesheet APIs often send "08:26" already in shift TZ.
  const bare = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (bare) {
    return format12HourClock(Number(bare[1]), bare[2]);
  }

  // Full ISO / datetime → convert absolute instant to shift wall clock.
  const ms = Date.parse(raw);
  if (!Number.isNaN(ms)) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: 'numeric',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(ms));
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
    return format12HourClock(hour, minute);
  }

  return raw;
}

/**
 * Format a shift calendar date in the shift TZ when given an ISO datetime;
 * plain YYYY-MM-DD values are returned unchanged for formatWorkDate.
 */
export function shiftCalendarDateKey(
  value?: string | null,
  timeZone: string = SHIFT_TIME_ZONE,
): string | null {
  if (!value) return null;
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return raw.slice(0, 10) || null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(ms));
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  if (!y || !m || !d) return null;
  return `${y}-${m}-${d}`;
}
