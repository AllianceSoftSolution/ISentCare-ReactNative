import {
  ACTIVE_SHIFT_IN_PROGRESS_MESSAGE,
  chainDisplayPunchIn,
  confirmShiftBreak,
  fetchTodayShifts,
  findActiveShiftOutsideGroup,
  findOtherActiveShift,
  groupConsecutiveTodayShifts,
  isShiftInProgress,
  punchIn,
  punchOut,
  type BreakConfirmation,
  type ConsecutiveShiftGroup,
  type TodayShift,
} from '@/api/shifts';
import { fetchWorkCount, formatMoney, formatShiftTiming, formatWorkDate } from '@/api/work';
import { FORM_PRIMARY } from '@/components/ui/RegistrationFields';
import { Skeleton, SkeletonLines } from '@/components/ui/Skeleton';
import {
  getWorkListCache,
  invalidateWorkListCache,
  removeWorkItemFromCache,
  setWorkListCache,
} from '@/store/workListCache';
import {
  mutationConflictMessage,
  shouldDropStaleWorkItem,
} from '@/utils/mutationConflict';
import { formatFacilityAddress, openFacilityMap } from '@/utils/facilityLocation';
import { getFreshShiftLocation, ShiftLocationError } from '@/utils/shift-location';
import { formatPunchClockTime } from '@/utils/shiftTime';
import { MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

type ConfirmAction = {
  shift: TodayShift;
  mode: 'start' | 'end';
  chainCount?: number;
  /** Never-started segments left in this chain (for Start copy). */
  remainingToStart?: number;
  /** Remaining consecutive segments still available after this end. */
  remainingAfterEnd?: number;
};

type BreakQueueState = {
  queue: BreakConfirmation[];
  index: number;
  busy: boolean;
};

export default function HomeScreen() {
  const router = useRouter();
  const [shifts, setShifts] = useState<TodayShift[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyApplicationId, setBusyApplicationId] = useState<number | null>(null);
  const [shiftCounts, setShiftCounts] = useState<{ available: number; completed: number } | null>(null);
  const [countsLoading, setCountsLoading] = useState(true);
  const [countsError, setCountsError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<ConfirmAction | null>(null);
  const [breakQueue, setBreakQueue] = useState<BreakQueueState | null>(null);
  const [breakError, setBreakError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    title: string;
    message: string;
    canOpenSettings?: boolean;
  } | null>(null);
  const requestId = useRef(0);
  const actionBusy = useRef(false);
  /** When true, runShiftAction left busy held for the break dialog queue. */
  const holdBusyForBreak = useRef(false);
  const countsRequestId = useRef(0);
  /** Local punch-in timestamps by application id (fallback before todayShifts refresh). */
  const localPunchInAt = useRef<Record<number, number>>({});

  const loadShifts = useCallback(async (options?: { force?: boolean }) => {
    const currentRequest = ++requestId.current;
    const cached = getWorkListCache('today');
    if (cached && !options?.force) {
      setShifts(cached.data);
      setLoading(false);
    } else if (!cached) {
      setLoading(true);
    }
    setError(null);
    try {
      const results = await fetchTodayShifts();
      if (currentRequest !== requestId.current) return;
      setShifts(results);
      setWorkListCache('today', results);
    } catch (loadError) {
      if (currentRequest === requestId.current && !cached) {
        setError(loadError instanceof Error ? loadError.message : 'Unable to load today’s shifts.');
      }
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, []);

  const loadCounts = useCallback(async (options?: { force?: boolean }) => {
    const currentRequest = ++countsRequestId.current;
    const cached = getWorkListCache('shift_counts');
    if (cached && !options?.force) {
      setShiftCounts(cached.data);
      setCountsLoading(false);
    } else if (!cached) {
      setCountsLoading(true);
    }
    setCountsError(null);
    try {
      const [available, completed] = await Promise.all([
        fetchWorkCount('/per_diem_jobs/'),
        fetchWorkCount('/shifts/completed_shifts/'),
      ]);
      if (currentRequest !== countsRequestId.current) return;
      const next = { available, completed };
      setShiftCounts(next);
      setWorkListCache('shift_counts', next);
    } catch (countError) {
      if (currentRequest === countsRequestId.current && !cached) {
        setCountsError(countError instanceof Error ? countError.message : 'Unable to load shift totals.');
      }
    } finally {
      if (currentRequest === countsRequestId.current) setCountsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      // Always hit the network so server handoff / auto punch-out run.
      invalidateWorkListCache('today');
      void loadShifts({ force: true });
      void loadCounts({ force: true });
      return () => {
        requestId.current += 1;
        countsRequestId.current += 1;
      };
    }, [loadShifts, loadCounts]),
  );

  const releaseBusy = () => {
    holdBusyForBreak.current = false;
    actionBusy.current = false;
    setBusyApplicationId(null);
  };

  const refreshTodayShifts = async () => {
    try {
      const results = await fetchTodayShifts();
      setShifts(results);
      setWorkListCache('today', results);
      return results;
    } catch {
      return null;
    }
  };

  const finishBreakQueue = () => {
    setBreakQueue(null);
    setBreakError(null);
    releaseBusy();
    invalidateWorkListCache('completed');
    invalidateWorkListCache('shift_counts');
    void loadCounts({ force: true });
    setNotice({
      title: 'Shift ended',
      message: 'Your shifts have ended. Break choices were saved.',
    });
  };

  const answerBreakConfirmation = async (tookBreak: boolean) => {
    if (!breakQueue || breakQueue.busy) return;
    const current = breakQueue.queue[breakQueue.index];
    if (!current) {
      finishBreakQueue();
      return;
    }
    setBreakError(null);
    setBreakQueue({ ...breakQueue, busy: true });
    try {
      await confirmShiftBreak(current.shift_id, tookBreak);
      const nextIndex = breakQueue.index + 1;
      if (nextIndex >= breakQueue.queue.length) {
        finishBreakQueue();
        return;
      }
      setBreakQueue({
        queue: breakQueue.queue,
        index: nextIndex,
        busy: false,
      });
    } catch (actionError) {
      // Keep the dialog open for retry, and clear the global Start/End lock
      // so a failed save cannot freeze the home actions.
      setBreakQueue({ ...breakQueue, busy: false });
      releaseBusy();
      setBreakError(
        mutationConflictMessage(
          actionError,
          'Unable to save your break choice. Please try again.',
        ),
      );
    }
  };

  const runShiftAction = async (shift: TodayShift, mode: 'start' | 'end') => {
    if (actionBusy.current) return;
    if (mode === 'start' && isShiftInProgress(shift)) return;
    if (mode === 'end' && !isShiftInProgress(shift)) return;

    if (mode === 'start' && findOtherActiveShift(shifts, shift.id)) {
      setNotice({
        title: 'Shift already in progress',
        message: ACTIVE_SHIFT_IN_PROGRESS_MESSAGE,
      });
      return;
    }

    actionBusy.current = true;
    setBusyApplicationId(shift.id);
    try {
      const location = await getFreshShiftLocation();
      if (mode === 'start') {
        const punchedAt = Date.now();
        const shiftId = await punchIn(shift.id, {
          latitude: location.latitude,
          longitude: location.longitude,
        });
        localPunchInAt.current[shift.id] = punchedAt;
        setShifts((current) => {
          const next = current.map((item) =>
            item.id === shift.id
              ? { ...item, shift: shiftId, punch_in: new Date(punchedAt).toISOString() }
              : item,
          );
          setWorkListCache('today', next);
          return next;
        });
        setNotice({
          title: 'Shift started',
          message: 'Your location was verified and your shift has started. You can end it anytime while at the facility.',
        });
      } else {
        if (shift.shift === null) return;
        const result = await punchOut(shift.shift, {
          latitude: location.latitude,
          longitude: location.longitude,
        });
        delete localPunchInAt.current[shift.id];
        const refreshed = await refreshTodayShifts();
        if (!refreshed) {
          // Mark this segment completed locally; keep siblings so the chain card stays coherent.
          setShifts((current) => {
            const next = current.map((item) =>
              item.id === shift.id
                ? { ...item, shift: null, punch_in: item.punch_in ?? null }
                : item,
            );
            setWorkListCache('today', next);
            return next;
          });
          void loadShifts({ force: true });
        }
        if (result.pending_break_confirmations.length > 0) {
          holdBusyForBreak.current = true;
          setBreakQueue({
            queue: result.pending_break_confirmations,
            index: 0,
            busy: false,
          });
          return;
        }
        invalidateWorkListCache('completed');
        invalidateWorkListCache('shift_counts');
        void loadCounts({ force: true });
        setNotice({
          title: 'Shift ended',
          message: result.message,
        });
      }
    } catch (actionError) {
      holdBusyForBreak.current = false;
      const message = mutationConflictMessage(
        actionError,
        mode === 'start'
          ? 'Unable to start your shift. Please try again.'
          : 'Unable to end your shift. Please try again.',
      );
      if (mode === 'start' && shouldDropStaleWorkItem(actionError)) {
        removeWorkItemFromCache('today', shift.id);
        setShifts((current) => current.filter((item) => item.id !== shift.id));
        void loadShifts({ force: true });
      }
      setNotice({
        title: actionError instanceof ShiftLocationError
          ? 'Location required'
          : mode === 'start'
            ? 'Unable to start shift'
            : 'Unable to end shift',
        message,
        canOpenSettings: actionError instanceof ShiftLocationError && actionError.canOpenSettings,
      });
    } finally {
      // Break queue owns the busy lock until confirmations finish.
      if (holdBusyForBreak.current) return;
      actionBusy.current = false;
      setBusyApplicationId(null);
    }
  };

  const confirmShiftAction = (shift: TodayShift, mode: 'start' | 'end') => {
    if (actionBusy.current) return;
    if (mode === 'start' && isShiftInProgress(shift)) return;
    if (mode === 'end' && !isShiftInProgress(shift)) return;
    if (mode === 'start' && findOtherActiveShift(shifts, shift.id)) {
      setNotice({
        title: 'Shift already in progress',
        message: ACTIVE_SHIFT_IN_PROGRESS_MESSAGE,
      });
      return;
    }
    setConfirming({ shift, mode });
  };

  const confirmGroupAction = (group: ConsecutiveShiftGroup, mode: 'start' | 'end') => {
    const other = findOtherActiveShift(shifts, group.actionShift.id);
    if (mode === 'start' && other) {
      setNotice({
        title: 'Shift already in progress',
        message: ACTIVE_SHIFT_IN_PROGRESS_MESSAGE,
      });
      return;
    }
    const activeIndex = group.segments.findIndex((s) => s.id === group.actionShift.id);
    const neverStartedAfter =
      mode === 'end' && activeIndex >= 0
        ? group.segments
            .slice(activeIndex + 1)
            .filter((s) => !isShiftInProgress(s) && !(typeof s.punch_in === 'string' && s.punch_in))
            .length
        : 0;
    setConfirming({
      shift: group.actionShift,
      mode,
      chainCount: group.chainCount,
      remainingToStart: group.remainingToStart,
      remainingAfterEnd: neverStartedAfter,
    });
  };

  const shiftGroups = groupConsecutiveTodayShifts(shifts);

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.welcomeBanner}>
          <Text style={styles.welcomeTitle}>Welcome Back...!</Text>
          <Text style={styles.welcomeText}>
            Your trusted partner in healthcare staffing solutions.
          </Text>
        </View>
        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>Today’s shifts</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh today’s shifts"
            onPress={() => void loadShifts({ force: true })}
            disabled={loading}>
            <MaterialIcons name="refresh" size={23} color={FORM_PRIMARY} />
          </Pressable>
        </View>

        {loading && shifts.length === 0 ? (
          <View style={styles.shiftList}>
            {[0, 1].map((item) => (
              <View key={item} style={styles.card}>
                <View style={styles.cardHeading}>
                  <Skeleton style={styles.skeletonIcon} />
                  <View style={styles.facilityDetails}>
                    <Skeleton style={{ width: '66%', height: 16 }} />
                    <Skeleton style={{ width: '42%', height: 13 }} />
                  </View>
                </View>
                <SkeletonLines count={2} />
                <Skeleton style={{ width: '100%', height: 44, borderRadius: 9 }} />
              </View>
            ))}
          </View>
        ) : error ? (
          <View style={styles.statePanel}>
            <MaterialIcons name="wifi-off" size={28} color="#b42318" />
            <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={() => void loadShifts({ force: true })}>
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : shifts.length === 0 ? (
          <View style={styles.statePanel}>
            <MaterialIcons name="event-available" size={32} color="#98a2b3" />
            <Text style={styles.emptyTitle}>No shifts scheduled for today</Text>
          </View>
        ) : (
          <View style={styles.shiftList}>
            {shiftGroups.map((group) => {
              const shift = group.actionShift;
              const started = isShiftInProgress(shift);
              const blockedByOther = !started && !!findActiveShiftOutsideGroup(shifts, group);
              const busy = group.segments.some((s) => busyApplicationId === s.id);
              // Consecutive card: always show the first segment's punch-in time.
              const punchIn = chainDisplayPunchIn(group);
              return (
                <View key={group.key} style={styles.card}>
                  <View style={styles.cardHeading}>
                    <View style={styles.facilityIcon}>
                      <MaterialIcons name="local-hospital" size={22} color={FORM_PRIMARY} />
                    </View>
                    <View style={styles.facilityDetails}>
                      <Pressable
                        accessibilityRole="link"
                        accessibilityHint="Opens facility address in maps"
                        onPress={() => void openFacilityMap(shift.facility_location, shift.facility)}>
                        <Text style={styles.facilityNameLink}>{shift.facility}</Text>
                      </Pressable>
                      <Text style={styles.position}>{shift.position}</Text>
                      {group.isChain ? (
                        <Text style={styles.chainHint}>
                          {group.remainingToStart > 1
                            ? `Includes ${group.chainCount} consecutive shifts — end early to start the next yourself, or stay clocked in and the next starts at its scheduled time`
                            : `Includes ${group.chainCount} consecutive shifts — start the next segment when you are ready`}
                        </Text>
                      ) : null}
                      {formatFacilityAddress(shift.facility_location) ? (
                        <Pressable
                          accessibilityRole="link"
                          onPress={() => void openFacilityMap(shift.facility_location, shift.facility)}>
                          <Text style={styles.facilityAddress}>
                            {formatFacilityAddress(shift.facility_location)}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                  <View style={styles.detailRow}>
                    <MaterialIcons name="event" size={18} color="#667085" />
                    <Text style={styles.detailText}>{formatWorkDate(shift.start_date)}</Text>
                    <MaterialIcons name="schedule" size={18} color="#667085" />
                    <Text style={styles.detailText}>{group.combinedTiming}</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <MaterialIcons name="place" size={18} color="#667085" />
                    <Text style={styles.detailText}>{shift.state}</Text>
                    <Text style={styles.pay}>{formatMoney(shift.pay_rate)}</Text>
                  </View>
                  {started ? (
                    <>
                      <View style={styles.startedBadge}>
                        <MaterialIcons name="check-circle" size={19} color="#067647" />
                        <Text style={styles.startedText}>
                          {formatPunchClockTime(punchIn)
                            ? `Started ${formatPunchClockTime(punchIn)}`
                            : 'Shift in progress'}
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        style={[styles.endButton, busy && styles.disabled]}
                        onPress={() => confirmGroupAction(group, 'end')}
                        disabled={busyApplicationId !== null}>
                        {busy
                          ? <ActivityIndicator color="#fff" />
                          : (
                            <Text style={styles.startButtonText}>End Shift</Text>
                          )}
                      </Pressable>
                    </>
                  ) : (
                    <>
                      {blockedByOther ? (
                        <Text style={styles.blockedHint}>
                          End your active shift before starting this one.
                        </Text>
                      ) : null}
                      <Pressable
                        accessibilityRole="button"
                        style={[styles.startButton, (busy || blockedByOther) && styles.disabled]}
                        onPress={() => confirmGroupAction(group, 'start')}
                        disabled={busyApplicationId !== null || blockedByOther}>
                        {busy
                          ? <ActivityIndicator color="#fff" />
                          : (
                            <Text style={styles.startButtonText}>Start Shift</Text>
                          )}
                      </Pressable>
                    </>
                  )}
                </View>
              );
            })}
          </View>
        )}
        <View style={styles.summaryHeader}>
          <Text style={styles.sectionTitle}>Your shifts</Text>
          {countsError ? (
            <Pressable accessibilityRole="button" onPress={() => void loadCounts({ force: true })} disabled={countsLoading}>
              <Text style={styles.retryText}>{countsLoading ? 'Loading…' : 'Retry totals'}</Text>
            </Pressable>
          ) : null}
        </View>
        {countsError ? <Text accessibilityRole="alert" style={styles.summaryError}>{countsError}</Text> : null}
        <View style={styles.summaryRow}>
          <Pressable
            accessibilityRole="button"
            style={styles.summaryCard}
            onPress={() => router.push({ pathname: '/(tabs)/shifts', params: { tab: 'available' } })}>
            <MaterialIcons name="work-outline" size={23} color={FORM_PRIMARY} />
            <Text style={styles.summaryLabel}>Available shifts</Text>
            {countsLoading && !shiftCounts
              ? <Skeleton style={{ width: 31, height: 24 }} />
              : <Text style={styles.summaryCount}>{shiftCounts?.available ?? '—'}</Text>}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            style={styles.summaryCard}
            onPress={() => router.push({ pathname: '/(tabs)/shifts', params: { tab: 'completed' } })}>
            <MaterialIcons name="task-alt" size={23} color={FORM_PRIMARY} />
            <Text style={styles.summaryLabel}>Completed shifts</Text>
            {countsLoading && !shiftCounts
              ? <Skeleton style={{ width: 31, height: 24 }} />
              : <Text style={styles.summaryCount}>{shiftCounts?.completed ?? '—'}</Text>}
          </Pressable>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Opens your shifts"
          style={styles.approvedCard}
          onPress={() => router.push('/(tabs)/profile/my-shifts')}>
          <View style={styles.approvedCardLeft}>
            <MaterialIcons name="event-available" size={23} color={FORM_PRIMARY} />
            <View style={styles.approvedCopy}>
              <Text style={styles.summaryLabel}>Shifts</Text>
              <Text style={styles.approvedHint}>View pending, approved, and rejected per-diem shifts</Text>
            </View>
          </View>
          <MaterialIcons name="chevron-right" size={24} color="#98a2b3" />
        </Pressable>
      </ScrollView>
      <Modal
        transparent
        animationType="fade"
        visible={confirming !== null || breakQueue !== null || notice !== null}
        onRequestClose={() => {
          if (confirming && actionBusy.current) return;
          if (breakQueue) return;
          setConfirming(null);
          setNotice(null);
        }}>
        <View style={styles.modalOverlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (confirming && actionBusy.current) return;
              if (breakQueue) {
                // Must answer each break dialog; dismissing skips remaining only after confirm.
                return;
              }
              setConfirming(null);
              setNotice(null);
            }}
          />
          <View style={styles.dialog}>
            {confirming ? (
              <>
                <View style={styles.dialogHeader}>
                  <Text style={styles.dialogTitle}>
                    {confirming.mode === 'start'
                      ? (confirming.remainingToStart && confirming.remainingToStart > 1
                        ? 'Start first shift?'
                        : 'Start this shift?')
                      : 'End this shift?'}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Close"
                    hitSlop={8}
                    disabled={actionBusy.current}
                    onPress={() => setConfirming(null)}>
                    <MaterialIcons name="close" size={22} color="#667085" />
                  </Pressable>
                </View>
                <Text style={styles.dialogMessage}>
                  {confirming.mode === 'start'
                    ? confirming.remainingToStart && confirming.remainingToStart > 1
                      ? `We’ll start the first of ${confirming.remainingToStart} consecutive shifts at ${confirming.shift.facility} (location required). End this segment when finished to leave later ones for you to start, or stay clocked in and the next segment starts automatically at its scheduled time.`
                      : `We’ll confirm you’re at ${confirming.shift.facility} before starting (location required).`
                    : confirming.remainingAfterEnd && confirming.remainingAfterEnd > 0
                      ? `Ending closes only this segment (location required). ${confirming.remainingAfterEnd} more consecutive shift${confirming.remainingAfterEnd === 1 ? '' : 's'} will stay available for you to start manually. If you stay clocked in until the next window, the next segment starts automatically.`
                      : `We’ll confirm you’re still at ${confirming.shift.facility} before ending (location required).`}
                </Text>
                <View style={styles.dialogActions}>
                  <Pressable
                    accessibilityRole="button"
                    style={styles.cancelButton}
                    onPress={() => setConfirming(null)}>
                    <Text style={styles.cancelButtonText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    style={styles.confirmButton}
                    onPress={() => {
                      const action = confirming;
                      setConfirming(null);
                      void runShiftAction(action.shift, action.mode);
                    }}>
                    <Text style={styles.confirmButtonText}>
                      {confirming.mode === 'start' ? 'Start Shift' : 'End Shift'}
                    </Text>
                  </Pressable>
                </View>
              </>
            ) : breakQueue ? (
              <>
                <View style={styles.dialogHeader}>
                  <Text style={styles.dialogTitle}>
                    Break time ({breakQueue.index + 1} of {breakQueue.queue.length})
                  </Text>
                </View>
                <Text style={styles.dialogMessage}>
                  {breakQueue.queue[breakQueue.index]?.label
                    ?? '30 minutes will be deducted from this shift.'}
                  {'\n\n'}
                  If you did not take a break on this shift, choose the option on the left.
                </Text>
                {breakError ? (
                  <Text style={styles.breakErrorText}>{breakError}</Text>
                ) : null}
                <View style={styles.breakActions}>
                  <Pressable
                    accessibilityRole="button"
                    style={[styles.noBreakButton, breakQueue.busy && styles.disabled]}
                    disabled={breakQueue.busy}
                    onPress={() => void answerBreakConfirmation(false)}>
                    {breakQueue.busy
                      ? <ActivityIndicator color={FORM_PRIMARY} />
                      : <Text style={styles.noBreakButtonText}>I didn’t take a break</Text>}
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    style={[styles.confirmButton, breakQueue.busy && styles.disabled]}
                    disabled={breakQueue.busy}
                    onPress={() => void answerBreakConfirmation(true)}>
                    {breakQueue.busy
                      ? <ActivityIndicator color="#fff" />
                      : <Text style={styles.confirmButtonText}>OK</Text>}
                  </Pressable>
                </View>
              </>
            ) : notice ? (
              <>
                <View style={styles.dialogHeader}>
                  <Text style={styles.dialogTitle}>{notice.title}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Close"
                    hitSlop={8}
                    onPress={() => setNotice(null)}>
                    <MaterialIcons name="close" size={22} color="#667085" />
                  </Pressable>
                </View>
                <Text accessibilityRole="alert" style={styles.dialogMessage}>{notice.message}</Text>
                {notice.canOpenSettings ? (
                  <View style={styles.dialogActions}>
                    <Pressable
                      accessibilityRole="button"
                      style={styles.cancelButton}
                      onPress={() => setNotice(null)}>
                      <Text style={styles.cancelButtonText}>Not now</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      style={styles.confirmButton}
                      onPress={() => {
                        setNotice(null);
                        void Linking.openSettings().catch(() => {
                          setNotice({
                            title: 'Settings unavailable',
                            message: 'Open your device settings and enable location access for IsentCare.',
                          });
                        });
                      }}>
                      <Text style={styles.confirmButtonText}>Open Settings</Text>
                    </Pressable>
                  </View>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    style={styles.confirmButton}
                    onPress={() => setNotice(null)}>
                    <Text style={styles.confirmButtonText}>OK</Text>
                  </Pressable>
                )}
              </>
            ) : null}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#fff' },
  container: { width: '100%', maxWidth: 760, alignSelf: 'center', padding: 18, gap: 16 },
  welcomeBanner: { minHeight: 142, justifyContent: 'center', alignItems: 'center', gap: 10, paddingHorizontal: 24, paddingVertical: 22, borderBottomLeftRadius: 38, borderBottomRightRadius: 38, backgroundColor: '#eaf3fb' },
  welcomeTitle: { color: '#263341', fontSize: 22, fontWeight: '700', textAlign: 'center' },
  welcomeText: { maxWidth: 320, color: '#475467', fontSize: 15, lineHeight: 22, textAlign: 'center' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { color: '#344054', fontSize: 18, fontWeight: '700' },
  summaryHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  summaryRow: { flexDirection: 'row', gap: 12 },
  summaryCard: { flex: 1, minHeight: 118, alignItems: 'flex-start', justifyContent: 'space-between', padding: 14, gap: 8, borderRadius: 13, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e7edf3', elevation: 1 },
  summaryLabel: { color: '#475467', fontSize: 13, fontWeight: '600' },
  summaryCount: { color: '#263341', fontSize: 23, fontWeight: '700' },
  summaryError: { color: '#b42318', fontSize: 13 },
  approvedCard: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 13,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e7edf3',
    elevation: 1,
  },
  approvedCardLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  approvedCopy: { flex: 1, gap: 2 },
  approvedHint: { color: '#667085', fontSize: 12 },
  shiftList: { gap: 12 },
  card: { padding: 16, gap: 14, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e7edf3', elevation: 1 },
  cardHeading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  facilityIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: '#eaf3fb' },
  skeletonIcon: { width: 44, height: 44, borderRadius: 13 },
  facilityDetails: { flex: 1, gap: 3 },
  facilityName: { color: '#263341', fontSize: 16, fontWeight: '700' },
  facilityNameLink: { color: FORM_PRIMARY, fontSize: 16, fontWeight: '700', textDecorationLine: 'underline' },
  facilityAddress: { color: '#667085', fontSize: 12, lineHeight: 16 },
  position: { color: '#667085', fontSize: 13 },
  detailRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  detailText: { color: '#475467', fontSize: 13 },
  pay: { marginLeft: 'auto', color: '#263341', fontSize: 15, fontWeight: '700' },
  startButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: FORM_PRIMARY },
  endButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: '#b42318' },
  startButtonText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  startedBadge: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 9, backgroundColor: '#ecfdf3' },
  startedText: { color: '#067647', fontSize: 14, fontWeight: '700' },
  chainHint: { color: FORM_PRIMARY, fontSize: 12, fontWeight: '600' },
  blockedHint: { color: '#b54708', fontSize: 13, lineHeight: 18, fontWeight: '600' },
  statePanel: { minHeight: 190, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e7edf3' },
  emptyTitle: { color: '#344054', fontSize: 15, fontWeight: '600', textAlign: 'center' },
  mutedText: { color: '#667085', fontSize: 14, textAlign: 'center' },
  errorText: { color: '#b42318', fontSize: 14, textAlign: 'center' },
  breakErrorText: { color: '#b42318', fontSize: 13, lineHeight: 18, fontWeight: '600' },
  retryText: { padding: 8, color: FORM_PRIMARY, fontSize: 14, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  modalOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(16, 24, 40, 0.55)' },
  dialog: { width: '100%', maxWidth: 420, padding: 20, gap: 14, borderRadius: 16, backgroundColor: '#fff', elevation: 8 },
  dialogHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  dialogTitle: { flex: 1, color: '#263341', fontSize: 18, fontWeight: '700' },
  dialogMessage: { color: '#475467', fontSize: 15, lineHeight: 22 },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 4 },
  breakActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 4 },
  cancelButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 9, borderWidth: 1, borderColor: '#d0d5dd' },
  cancelButtonText: { color: '#344054', fontSize: 14, fontWeight: '600' },
  noBreakButton: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 9, borderWidth: 1, borderColor: '#d0d5dd' },
  noBreakButtonText: { color: '#344054', fontSize: 13, fontWeight: '600', textAlign: 'center' },
  confirmButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 9, backgroundColor: FORM_PRIMARY },
  confirmButtonText: { color: '#fff', fontSize: 14, fontWeight: '700' },
});
