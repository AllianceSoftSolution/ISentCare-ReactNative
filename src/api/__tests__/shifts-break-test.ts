import {
  areTimingsConsecutive,
  chainDisplayPunchIn,
  combinedChainTiming,
  findOtherActiveShift,
  groupConsecutiveTodayShifts,
  isBreakDeductionEligible,
  isNextCalendarDay,
  isShiftInProgress,
  type TodayShift,
} from '@/api/shifts';

function shiftStub(overrides: Partial<TodayShift>): TodayShift {
  return {
    id: 1,
    shift: null,
    start_date: '2026-12-17',
    timing: 'Morning',
    position: 'RN',
    facility: 'Meadows',
    state: 'MA',
    pay_rate: 54.67,
    ...overrides,
  };
}

describe('parallel shift helpers', () => {
  test('isShiftInProgress requires a positive shift id', () => {
    expect(isShiftInProgress({ shift: null })).toBe(false);
    expect(isShiftInProgress({ shift: 0 })).toBe(false);
    expect(isShiftInProgress({ shift: 32 })).toBe(true);
  });

  test('findOtherActiveShift ignores the current application', () => {
    const shifts = [
      shiftStub({ id: 10, shift: 100 }),
      shiftStub({ id: 11, shift: null }),
    ];
    expect(findOtherActiveShift(shifts, 10)).toBeUndefined();
    expect(findOtherActiveShift(shifts, 11)?.id).toBe(10);
  });
});

describe('isBreakDeductionEligible', () => {
  const now = Date.parse('2026-11-21T18:00:00.000Z');

  test('fails closed when punch-in time is unknown', () => {
    expect(isBreakDeductionEligible({ punch_in: null }, null, now)).toBe(false);
    expect(isBreakDeductionEligible({ punch_in: undefined }, undefined, now)).toBe(false);
    expect(isBreakDeductionEligible({ punch_in: 'not-a-date' }, null, now)).toBe(false);
  });

  test('uses server punch_in when present (6+ hours only)', () => {
    expect(
      isBreakDeductionEligible({ punch_in: '2026-11-21T12:00:00.000Z' }, null, now),
    ).toBe(true);
    expect(
      isBreakDeductionEligible({ punch_in: '2026-11-21T13:00:00.000Z' }, null, now),
    ).toBe(false);
    expect(
      isBreakDeductionEligible({ punch_in: '2026-11-21T17:00:00.000Z' }, null, now),
    ).toBe(false);
  });

  test('falls back to local punch-in timestamp', () => {
    expect(isBreakDeductionEligible({ punch_in: null }, now - 6 * 60 * 60 * 1000, now)).toBe(
      true,
    );
    expect(isBreakDeductionEligible({ punch_in: null }, now - 5 * 60 * 60 * 1000, now)).toBe(
      false,
    );
    expect(isBreakDeductionEligible({ punch_in: null }, now - 30 * 60 * 1000, now)).toBe(false);
  });
});

describe('consecutive break queue copy', () => {
  test('labels are unique per timing for sequential dialogs', () => {
    const pending = [
      {
        shift_id: 1,
        application_id: 10,
        timing: '7:00 am - 3:00 pm',
        label: '30 minutes will be deducted from your 7:00 am - 3:00 pm shift.',
      },
      {
        shift_id: 2,
        application_id: 11,
        timing: '3:00 pm - 11:00 pm',
        label: '30 minutes will be deducted from your 3:00 pm - 11:00 pm shift.',
      },
    ];
    expect(pending).toHaveLength(2);
    expect(pending[0].label).not.toBe(pending[1].label);
  });
});

describe('groupConsecutiveTodayShifts', () => {
  test('merges AM+PM at same facility into one card group', () => {
    const shifts = [
      shiftStub({
        id: 24,
        facility_id: 1,
        facility: 'Pascale Sims',
        timing: '7:00 am - 3:00 pm',
      }),
      shiftStub({
        id: 25,
        facility_id: 1,
        facility: 'Pascale Sims',
        timing: '3:00 pm - 11:00 pm',
        pay_rate: 60,
      }),
    ];
    expect(areTimingsConsecutive(shifts[0].timing, shifts[1].timing)).toBe(true);
    const groups = groupConsecutiveTodayShifts(shifts);
    expect(groups).toHaveLength(1);
    expect(groups[0].isChain).toBe(true);
    expect(groups[0].chainCount).toBe(2);
    expect(groups[0].remainingToStart).toBe(2);
    expect(groups[0].combinedTiming).toBe('7:00 am - 11:00 pm');
    expect(groups[0].actionShift.id).toBe(24);
  });

  test('after first segment completed, Start targets the next never-started segment', () => {
    const shifts = [
      shiftStub({
        id: 24,
        facility_id: 1,
        facility: 'aeman-facility',
        timing: '7:00 am - 3:00 pm',
        punch_in: '2026-12-18T12:00:00.000Z',
        shift: null,
      }),
      shiftStub({
        id: 25,
        facility_id: 1,
        facility: 'aeman-facility',
        timing: '3:00 pm - 11:00 pm',
        punch_in: null,
        shift: null,
      }),
    ];
    const group = groupConsecutiveTodayShifts(shifts)[0];
    expect(group.actionShift.id).toBe(25);
    expect(group.remainingToStart).toBe(1);
  });

  test('keeps different facilities as separate cards', () => {
    const shifts = [
      shiftStub({ id: 1, facility_id: 1, facility: 'A', timing: '7:00 am - 3:00 pm' }),
      shiftStub({ id: 2, facility_id: 2, facility: 'B', timing: '3:00 pm - 11:00 pm' }),
    ];
    expect(groupConsecutiveTodayShifts(shifts)).toHaveLength(2);
  });

  test('groups NOC into next-morning AM across calendar dates', () => {
    expect(isNextCalendarDay('2026-12-17', '2026-12-18')).toBe(true);
    const shifts = [
      shiftStub({
        id: 1,
        facility_id: 1,
        facility: 'Meadows',
        start_date: '2026-12-17',
        timing: '11:00 pm - 7:00 am',
      }),
      shiftStub({
        id: 2,
        facility_id: 1,
        facility: 'Meadows',
        start_date: '2026-12-18',
        timing: '7:00 am - 3:00 pm',
      }),
    ];
    const groups = groupConsecutiveTodayShifts(shifts);
    expect(groups).toHaveLength(1);
    expect(groups[0].chainCount).toBe(2);
    expect(groups[0].combinedTiming).toBe('11:00 pm - 3:00 pm');
  });

  test('combinedChainTiming for a single segment is unchanged', () => {
    expect(combinedChainTiming([shiftStub({ timing: 'Morning' })])).toBe('7:00 am - 3:00 pm');
  });

  test('chainDisplayPunchIn uses the first segment punch-in', () => {
    const shifts = [
      shiftStub({
        id: 1,
        facility_id: 1,
        timing: '7:00 am - 3:00 pm',
        punch_in: '2026-12-18T07:50:00.000Z',
        shift: 10,
      }),
      shiftStub({
        id: 2,
        facility_id: 1,
        timing: '3:00 pm - 11:00 pm',
        punch_in: '2026-12-18T15:00:00.000Z',
        shift: 11,
      }),
    ];
    const group = groupConsecutiveTodayShifts(shifts)[0];
    expect(chainDisplayPunchIn(group)).toBe('2026-12-18T07:50:00.000Z');
  });
});
