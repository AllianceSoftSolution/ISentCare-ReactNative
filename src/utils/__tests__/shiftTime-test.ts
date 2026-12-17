import { formatPunchClockTime, shiftCalendarDateKey } from '@/utils/shiftTime';

describe('formatPunchClockTime', () => {
  test('converts UTC ISO to Eastern wall clock', () => {
    // 2026-12-12 13:26:33 UTC = 08:26 EST
    expect(formatPunchClockTime('2026-12-12T13:26:33.372160+00:00')).toBe('08:26');
    expect(formatPunchClockTime('2026-12-12T20:48:17.000Z')).toBe('15:48');
  });

  test('passes through bare HH:mm already localized by the API', () => {
    expect(formatPunchClockTime('08:26')).toBe('08:26');
    expect(formatPunchClockTime('15:48:17')).toBe('15:48');
  });

  test('returns empty for blank', () => {
    expect(formatPunchClockTime(null)).toBe('');
    expect(formatPunchClockTime('')).toBe('');
  });
});

describe('shiftCalendarDateKey', () => {
  test('keeps plain dates', () => {
    expect(shiftCalendarDateKey('2026-12-12')).toBe('2026-12-12');
  });

  test('uses Eastern calendar day for UTC ISO', () => {
    expect(shiftCalendarDateKey('2026-12-12T13:26:33.000Z')).toBe('2026-12-12');
  });
});
