import { professionalApiClient } from '@/api/apiClient';
import { formatApiFailure, formatShiftTiming } from '@/api/work';
import type { FacilityLocation } from '@/utils/facilityLocation';

export type TodayShift = {
  id: number;
  shift: number | null;
  /** ISO timestamp from the server when the shift was punched in. */
  punch_in?: string | null;
  start_date: string;
  timing: string;
  position: string;
  facility: string;
  facility_id?: number | null;
  facility_location?: FacilityLocation | null;
  state: string;
  pay_rate: number | string | null;
};

/** One UI card that may wrap 1+ consecutive same-facility segments. */
export type ConsecutiveShiftGroup = {
  key: string;
  segments: TodayShift[];
  /** Segment used for Start (next never-started) or End (currently open). */
  actionShift: TodayShift;
  combinedTiming: string;
  isChain: boolean;
  chainCount: number;
  /** Segments in this chain that have never been punched in. */
  remainingToStart: number;
};

/** Matches Shift.calculate_duration(): break only applies at/after 6 hours. */
export const BREAK_DEDUCTION_MIN_MS = 6 * 60 * 60 * 1000;

/** Matches backend ShiftSerializer parallel-shift punch-in rejection. */
export const ACTIVE_SHIFT_IN_PROGRESS_MESSAGE =
  'You already have an active shift in progress. Please punch out before starting another shift.';

export type BreakConfirmation = {
  shift_id: number;
  application_id: number;
  timing: string;
  label: string;
};

export type PunchOutResult = {
  continued: boolean;
  message: string;
  pending_break_confirmations: BreakConfirmation[];
  next_shift?: {
    id: number;
    application_id: number;
    punch_in?: string | null;
    timing?: string;
  } | null;
};

export function isShiftInProgress(shift: Pick<TodayShift, 'shift'>): boolean {
  return shift.shift !== null && Number.isInteger(shift.shift) && (shift.shift as number) > 0;
}

/** Another punched-in (not ended) shift in the list — blocks starting a new one. */
export function findOtherActiveShift(
  shifts: readonly TodayShift[],
  applicationId: number,
): TodayShift | undefined {
  return shifts.find((item) => item.id !== applicationId && isShiftInProgress(item));
}

function facilityKey(shift: TodayShift): string {
  if (shift.facility_id != null) return `id:${shift.facility_id}`;
  return `name:${shift.facility}`;
}

function sameFacility(a: TodayShift, b: TodayShift): boolean {
  return facilityKey(a) === facilityKey(b);
}

/** Sort key AM → PM → NOC from display/API timing labels. */
export function timingSortKey(timing: string): number {
  const label = formatShiftTiming(timing).toLowerCase();
  if (label.startsWith('7:00')) return 0;
  if (label.startsWith('3:00')) return 1;
  if (label.startsWith('11:00')) return 2;
  return 99;
}

function timingWindowEnds(timing: string): { start: string; end: string } | null {
  const label = formatShiftTiming(timing);
  const match = label.match(/^(.+?)\s*-\s*(.+)$/i);
  if (!match) return null;
  return { start: match[1].trim().toLowerCase(), end: match[2].trim().toLowerCase() };
}

/** True when B's scheduled window starts exactly when A's ends (same facility assumed). */
export function areTimingsConsecutive(aTiming: string, bTiming: string): boolean {
  const a = timingWindowEnds(aTiming);
  const b = timingWindowEnds(bTiming);
  if (!a || !b) return false;
  return a.end === b.start;
}

/** YYYY-MM-DD: later is exactly one calendar day after earlier (NOC → next-morning AM). */
export function isNextCalendarDay(earlier: string, later: string): boolean {
  const a = Date.parse(`${String(earlier).trim()}T12:00:00Z`);
  const b = Date.parse(`${String(later).trim()}T12:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return b - a === 24 * 60 * 60 * 1000;
}

function canChainConsecutiveSegments(prev: TodayShift, next: TodayShift): boolean {
  if (!sameFacility(prev, next) || !areTimingsConsecutive(prev.timing, next.timing)) {
    return false;
  }
  const prevDate = String(prev.start_date);
  const nextDate = String(next.start_date);
  if (prevDate === nextDate) return true;
  // Overnight NOC (start_date D) into AM (start_date D+1).
  return isNextCalendarDay(prevDate, nextDate);
}

export function combinedChainTiming(segments: readonly TodayShift[]): string {
  if (segments.length === 0) return '-';
  if (segments.length === 1) return formatShiftTiming(segments[0].timing);
  const first = timingWindowEnds(segments[0].timing);
  const last = timingWindowEnds(segments[segments.length - 1].timing);
  if (first && last) {
    const start = formatShiftTiming(segments[0].timing).split(/\s*-\s*/i)[0]?.trim();
    const end = formatShiftTiming(segments[segments.length - 1].timing).split(/\s*-\s*/i)[1]?.trim();
    if (start && end) return `${start} - ${end}`;
  }
  return segments.map((s) => formatShiftTiming(s.timing)).join(' + ');
}

/** Punch-in shown on the card: always the first segment's start in a consecutive chain. */
export function chainDisplayPunchIn(group: ConsecutiveShiftGroup): string | null {
  for (const segment of group.segments) {
    if (typeof segment.punch_in === 'string' && segment.punch_in) {
      return segment.punch_in;
    }
  }
  const fallback = group.actionShift.punch_in;
  return typeof fallback === 'string' && fallback ? fallback : null;
}

/**
 * Merge back-to-back same-facility today shifts into one card group each.
 * Underlying applications/shifts stay separate for punch + break confirmations.
 */
export function groupConsecutiveTodayShifts(
  shifts: readonly TodayShift[],
): ConsecutiveShiftGroup[] {
  const sorted = [...shifts].sort((a, b) => {
    const fac = facilityKey(a).localeCompare(facilityKey(b));
    if (fac !== 0) return fac;
    const date = String(a.start_date).localeCompare(String(b.start_date));
    if (date !== 0) return date;
    return timingSortKey(a.timing) - timingSortKey(b.timing);
  });

  const chains: TodayShift[][] = [];
  for (const shift of sorted) {
    const prevChain = chains[chains.length - 1];
    const prev = prevChain?.[prevChain.length - 1];
    if (prev && canChainConsecutiveSegments(prev, shift)) {
      prevChain.push(shift);
    } else {
      chains.push([shift]);
    }
  }

  return chains.map((segments) => {
    const active = segments.find((s) => isShiftInProgress(s));
    // Prefer an open punch; otherwise the next never-started segment (no punch_in).
    // Completed segments still return punch_in from the API but shift=null — skip those for Start.
    const nextStartable = segments.find(
      (s) => !isShiftInProgress(s) && !(typeof s.punch_in === 'string' && s.punch_in),
    );
    const actionShift = active ?? nextStartable ?? segments[0];
    const remainingToStart = segments.filter(
      (s) => !isShiftInProgress(s) && !(typeof s.punch_in === 'string' && s.punch_in),
    ).length;
    return {
      key: segments.map((s) => s.id).join('-'),
      segments,
      actionShift,
      combinedTiming: combinedChainTiming(segments),
      isChain: segments.length > 1,
      chainCount: segments.length,
      remainingToStart,
    };
  });
}

/** Active shift outside this group's segments (blocks starting another facility/block). */
export function findActiveShiftOutsideGroup(
  shifts: readonly TodayShift[],
  group: ConsecutiveShiftGroup,
): TodayShift | undefined {
  const ids = new Set(group.segments.map((s) => s.id));
  return shifts.find((item) => !ids.has(item.id) && isShiftInProgress(item));
}

export function isBreakDeductionEligible(
  shift: Pick<TodayShift, 'punch_in'>,
  localPunchInAtMs?: number | null,
  nowMs: number = Date.now(),
): boolean {
  const fromServer = typeof shift.punch_in === 'string' ? Date.parse(shift.punch_in) : Number.NaN;
  const startMs = Number.isFinite(fromServer)
    ? fromServer
    : typeof localPunchInAtMs === 'number' && Number.isFinite(localPunchInAtMs)
      ? localPunchInAtMs
      : null;
  // Fail closed: without a known punch-in time, do not offer/claim a break deduction.
  if (startMs === null) return false;
  return nowMs - startMs >= BREAK_DEDUCTION_MIN_MS;
}

export type PunchInLocation = {
  latitude: number;
  longitude: number;
};

export async function fetchTodayShifts(): Promise<TodayShift[]> {
  const response = await professionalApiClient.get<{ results?: TodayShift[] }>(
    '/per_diem_job_applications/todayShifts/',
  );
  if (!response.ok) {
    throw new Error(formatApiFailure(response, 'Unable to load today’s shifts.'));
  }
  if (!response.data || !Array.isArray(response.data.results)) {
    throw new Error('The server returned an invalid list of today’s shifts.');
  }
  return response.data.results;
}

export async function punchIn(applicationId: number, location: PunchInLocation): Promise<number> {
  const response = await professionalApiClient.post<{ id?: number }>(
    '/shifts/punch_in/',
    {
      application: applicationId,
      latitude: location.latitude,
      longitude: location.longitude,
    },
  );
  if (!response.ok) {
    const error = new Error(
      formatApiFailure(response, 'Unable to start your shift.'),
    ) as Error & { status?: number };
    if (typeof response.status === 'number') error.status = response.status;
    throw error;
  }
  const shiftId = response.data?.id;
  if (!Number.isInteger(shiftId) || !shiftId || shiftId < 1) {
    throw new Error('The server did not confirm that your shift started. Refresh and check its status.');
  }
  return shiftId;
}

function parsePunchOutPayload(data: unknown): PunchOutResult {
  const body = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const pendingRaw = Array.isArray(body.pending_break_confirmations)
    ? body.pending_break_confirmations
    : [];
  const pending: BreakConfirmation[] = pendingRaw
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const row = item as Record<string, unknown>;
      const shiftId = Number(row.shift_id);
      const applicationId = Number(row.application_id);
      if (!Number.isInteger(shiftId) || shiftId < 1) return null;
      return {
        shift_id: shiftId,
        application_id: Number.isInteger(applicationId) ? applicationId : 0,
        timing: typeof row.timing === 'string' ? row.timing : '',
        label:
          typeof row.label === 'string' && row.label.trim()
            ? row.label
            : '30 minutes will be deducted from this shift.',
      };
    })
    .filter((item): item is BreakConfirmation => item !== null);

  const nextRaw = body.next_shift;
  let next_shift: PunchOutResult['next_shift'] = null;
  if (nextRaw && typeof nextRaw === 'object') {
    const next = nextRaw as Record<string, unknown>;
    const id = Number(next.id);
    const applicationId = Number(next.application_id);
    if (Number.isInteger(id) && id > 0) {
      next_shift = {
        id,
        application_id: Number.isInteger(applicationId) ? applicationId : 0,
        punch_in: typeof next.punch_in === 'string' ? next.punch_in : null,
        timing: typeof next.timing === 'string' ? next.timing : undefined,
      };
    }
  }

  return {
    continued: body.continued === true,
    message:
      typeof body.message === 'string' && body.message.trim()
        ? body.message
        : 'Your shift has ended.',
    pending_break_confirmations: pending,
    next_shift,
  };
}

export async function punchOut(
  shiftId: number,
  location: PunchInLocation,
): Promise<PunchOutResult> {
  const response = await professionalApiClient.patch(
    `/shifts/${shiftId}/punch_out/`,
    {
      latitude: location.latitude,
      longitude: location.longitude,
    },
  );
  if (!response.ok) {
    const error = new Error(
      formatApiFailure(response, 'Unable to end your shift.'),
    ) as Error & { status?: number };
    if (typeof response.status === 'number') error.status = response.status;
    throw error;
  }
  return parsePunchOutPayload(response.data);
}

export async function confirmShiftBreak(
  shiftId: number,
  tookBreak: boolean,
): Promise<{ message: string }> {
  const response = await professionalApiClient.patch<{ message?: string }>(
    `/shifts/${shiftId}/confirm_break/`,
    { took_break: tookBreak },
  );
  if (!response.ok) {
    const error = new Error(
      formatApiFailure(response, 'Unable to save your break choice.'),
    ) as Error & { status?: number };
    if (typeof response.status === 'number') error.status = response.status;
    throw error;
  }
  return {
    message:
      typeof response.data?.message === 'string' && response.data.message.trim()
        ? response.data.message
        : tookBreak
          ? '30 minutes were deducted for your break.'
          : 'No break time was deducted.',
  };
}
