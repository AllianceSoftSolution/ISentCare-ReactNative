/** Facility shift display timezone — matches backend SHIFT_TIME_ZONE. */
export const SHIFT_TIME_ZONE = 'America/New_York';

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

/**
 * Format a punch / clock time for display in Eastern.
 *
 * - ISO timestamps (with Z/offset) → Eastern HH:mm
 * - Already-local "HH:mm" / "HH:mm:ss" from the API → pass through (HH:mm)
 * - Unparseable → original string
 */
export function formatPunchClockTime(value?: string | null): string {
  if (value === null || value === undefined) return '';
  const raw = String(value).trim();
  if (!raw) return '';

  // Legacy / timesheet APIs often send "08:26" already in Eastern.
  const bare = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (bare) {
    return `${pad2(Number(bare[1]))}:${bare[2]}`;
  }

  // Full ISO / datetime → convert absolute instant to Eastern wall clock.
  const ms = Date.parse(raw);
  if (!Number.isNaN(ms)) {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: SHIFT_TIME_ZONE,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(ms));
    const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
    const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
    return `${pad2(Number(hour))}:${minute}`;
  }

  return raw;
}

/**
 * Format a shift calendar date in Eastern when given an ISO datetime;
 * plain YYYY-MM-DD values are returned unchanged for formatWorkDate.
 */
export function shiftCalendarDateKey(value?: string | null): string | null {
  if (!value) return null;
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return raw.slice(0, 10) || null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SHIFT_TIME_ZONE,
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
