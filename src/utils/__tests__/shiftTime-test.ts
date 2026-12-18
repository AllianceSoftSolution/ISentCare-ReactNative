import { formatPunchClockTime, shiftCalendarDateKey } from '@/utils/shiftTime';

describe('formatPunchClockTime', () => {
  test('converts UTC ISO to Eastern wall clock (12-hour)', () => {
    // 2026-12-12 13:26:33 UTC = 08:26 EST
    expect(formatPunchClockTime('2026-12-12T13:26:33.372160+00:00', 'America/New_York')).toBe(
      '8:26 am',
    );
    expect(formatPunchClockTime('2026-12-12T20:48:17.000Z', 'America/New_York')).toBe('3:48 pm');
  });

  test('converts UTC ISO to Pakistan wall clock for local DB', () => {
    // 07:50 UTC = 12:50 Asia/Karachi
    expect(formatPunchClockTime('2026-12-18T07:50:00.000Z', 'Asia/Karachi')).toBe('12:50 pm');
  });

  test('converts bare HH:mm from the API to 12-hour', () => {
    expect(formatPunchClockTime('08:26')).toBe('8:26 am');
    expect(formatPunchClockTime('15:48:17')).toBe('3:48 pm');
    expect(formatPunchClockTime('00:05')).toBe('12:05 am');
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
    expect(shiftCalendarDateKey('2026-12-12T13:26:33.000Z', 'America/New_York')).toBe('2026-12-12');
  });
});

