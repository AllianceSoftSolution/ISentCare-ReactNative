import { useCallback, useRef, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { applyForWork, fetchWorkPage, itemName, type WorkItem } from '@/api/work';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { FORM_PRIMARY } from '@/components/ui/RegistrationFields';
import { Skeleton, SkeletonLines } from '@/components/ui/Skeleton';
import { SuccessTickModal } from '@/components/ui/SuccessTickModal';
import {
  getWorkListCache,
  invalidateWorkListCache,
  removeWorkItemFromCache,
  setWorkListCache,
} from '@/store/workListCache';
import {
  isMutationConflictError,
  mutationConflictMessage,
  shouldDropStaleWorkItem,
} from '@/utils/mutationConflict';
import { formatFacilityAddress, openFacilityMap } from '@/utils/facilityLocation';

function JobSkeletonCard() {
  return (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <Skeleton style={styles.skeletonIcon} />
        <View style={styles.cardHeading}>
          <Skeleton style={{ width: '68%', height: 16 }} />
          <Skeleton style={{ width: '42%', height: 13 }} />
        </View>
      </View>
      <SkeletonLines count={2} />
      <Skeleton style={{ width: '100%', height: 42, borderRadius: 9 }} />
    </View>
  );
}

function jobType(job: WorkItem) {
  if (job.fix_time) return 'Fixed Term Contract';
  if (job.tra_assign) return 'Traveling Assignment';
  if (job.per_place) return 'Permanent Placement';
  return '—';
}

function stripHtml(value?: string | null) {
  if (!value) return '—';
  return value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim() || '—';
}

export default function JobsScreen() {
  const router = useRouter();
  const [jobs, setJobs] = useState<WorkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [applyingId, setApplyingId] = useState<number | null>(null);
  const [pendingJob, setPendingJob] = useState<WorkItem | null>(null);
  const [detailJob, setDetailJob] = useState<WorkItem | null>(null);
  const [successVisible, setSuccessVisible] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const page = useRef(1);
  const request = useRef(0);
  const moreBusy = useRef(false);
  const applyBusy = useRef(false);

  const loadJobs = useCallback((options?: { force?: boolean }) => {
    const requestId = ++request.current;
    const cached = getWorkListCache('permanent');
    if (cached && !options?.force) {
      setJobs(cached.data.results);
      setHasMore(cached.data.hasMore);
      page.current = cached.data.page;
      setLoading(false);
    } else {
      setLoading(true);
      if (!cached) {
        setJobs([]);
        setHasMore(false);
        page.current = 1;
      }
    }
    setLoadingMore(false);
    setError(null);
    void fetchWorkPage<WorkItem>('/permanent_jobs/', 1)
      .then((result) => {
        if (requestId !== request.current) return;
        setJobs(result.results);
        setHasMore(result.hasMore);
        page.current = 1;
        setWorkListCache('permanent', {
          results: result.results,
          hasMore: result.hasMore,
          page: 1,
        });
      })
      .catch((loadError: unknown) => {
        if (requestId === request.current && !cached) {
          setError(loadError instanceof Error ? loadError.message : 'Unable to load jobs.');
        }
      })
      .finally(() => {
        if (requestId === request.current) setLoading(false);
      });
  }, []);

  useFocusEffect(useCallback(() => {
    loadJobs();
    return () => {
      request.current += 1;
    };
  }, [loadJobs]));

  const loadMore = async () => {
    if (moreBusy.current) return;
    moreBusy.current = true;
    setLoadingMore(true);
    setError(null);
    const requestId = request.current;
    const nextPage = page.current + 1;
    try {
      const result = await fetchWorkPage<WorkItem>('/permanent_jobs/', nextPage);
      if (requestId !== request.current) return;
      setJobs((current) => {
        const merged = [...current, ...result.results];
        setWorkListCache('permanent', {
          results: merged,
          hasMore: result.hasMore,
          page: nextPage,
        });
        return merged;
      });
      page.current = nextPage;
      setHasMore(result.hasMore);
    } catch (loadError) {
      if (requestId === request.current) {
        setError(loadError instanceof Error ? loadError.message : 'Unable to load more jobs.');
      }
    } finally {
      moreBusy.current = false;
      if (requestId === request.current) setLoadingMore(false);
    }
  };

  const requestApply = (job: WorkItem) => {
    if (applyBusy.current) return;
    setApplyError(null);
    setPendingJob(job);
  };

  const confirmApply = () => {
    if (!pendingJob || applyBusy.current) return;
    const job = pendingJob;
    setPendingJob(null);
    applyBusy.current = true;
    setApplyingId(job.id);
    void applyForWork('/permanent_job_applications/', job.id)
      .then(() => {
        removeWorkItemFromCache('permanent', job.id);
        setJobs((current) => current.filter((item) => item.id !== job.id));
        invalidateWorkListCache('shift_counts');
        setSuccessVisible(true);
      })
      .catch((error: unknown) => {
        const message = mutationConflictMessage(
          error,
          'Your application could not be submitted. Please try again.',
        );
        setApplyError(message);
        if (shouldDropStaleWorkItem(error) || isMutationConflictError(error)) {
          if (shouldDropStaleWorkItem(error)) {
            removeWorkItemFromCache('permanent', job.id);
            setJobs((current) => current.filter((item) => item.id !== job.id));
          }
          void loadJobs({ force: true });
        }
      })
      .finally(() => {
        applyBusy.current = false;
        setApplyingId(null);
      });
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <Text style={styles.title}>Permanent / Fixed Term Contract and Travelling Jobs</Text>
        {error && jobs.length === 0 ? (
          <View style={styles.statusPanel}>
            <MaterialIcons name="wifi-off" size={26} color="#b42318" />
            <Text style={styles.errorText}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={() => loadJobs({ force: true })}>
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : loading && jobs.length === 0 ? (
          <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
            <JobSkeletonCard />
            <JobSkeletonCard />
            <JobSkeletonCard />
          </ScrollView>
        ) : jobs.length === 0 ? (
          <View style={styles.statusPanel}>
            <MaterialIcons name="work-off" size={34} color="#98a2b3" />
            <Text style={styles.emptyTitle}>No jobs available</Text>
            <Text style={styles.mutedText}>
              New permanent, fixed term contract, and travelling opportunities will appear here.
            </Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
            {error ? (
              <View style={styles.inlineError}>
                <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
                <Pressable accessibilityRole="button" onPress={() => void loadMore()}>
                  <Text style={styles.retryText}>Try again</Text>
                </Pressable>
              </View>
            ) : null}
            {jobs.map((job) => (
              <View key={job.id} style={styles.card}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityHint="Opens job details"
                  onPress={() => setDetailJob(job)}>
                  <View style={styles.cardTop}>
                    <View style={styles.jobIcon}>
                      <MaterialIcons name="work-outline" size={22} color={FORM_PRIMARY} />
                    </View>
                    <View style={styles.cardHeading}>
                      <Text style={styles.specialty}>{itemName(job.speciality) || 'Specialty unavailable'}</Text>
                      <Text style={styles.jobType}>{jobType(job)}</Text>
                    </View>
                  </View>
                  <Text style={styles.profession}>{itemName(job.profession) || 'Profession unavailable'}</Text>
                </Pressable>
                {job.facility ? (
                  <Pressable
                    accessibilityRole="link"
                    accessibilityHint="Opens facility address in maps"
                    onPress={() => void openFacilityMap(job.facility_location, job.facility)}>
                    <Text style={styles.facilityNameLink}>{job.facility}</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  style={styles.location}
                  accessibilityRole="link"
                  onPress={() => void openFacilityMap(job.facility_location, job.facility)}>
                  <MaterialIcons name="place" size={18} color="#667085" />
                  <Text style={styles.locationText}>
                    {formatFacilityAddress(job.facility_location)
                      || [job.city, job.state].filter(Boolean).join(', ')
                      || 'Location unavailable'}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  style={[styles.applyButton, applyingId === job.id && styles.disabled]}
                  onPress={() => requestApply(job)}
                  disabled={applyingId !== null}>
                  {applyingId === job.id
                    ? <ActivityIndicator color="#fff" size="small" />
                    : <Text style={styles.applyText}>Apply</Text>}
                </Pressable>
              </View>
            ))}
            {hasMore ? (
              <Pressable
                accessibilityRole="button"
                style={[styles.loadMore, loadingMore && styles.disabled]}
                onPress={() => void loadMore()}
                disabled={loadingMore}>
                {loadingMore
                  ? <ActivityIndicator color={FORM_PRIMARY} />
                  : <Text style={styles.loadMoreText}>Load More</Text>}
              </Pressable>
            ) : null}
          </ScrollView>
        )}
      </View>

      <Modal
        visible={detailJob != null}
        transparent
        animationType="fade"
        onRequestClose={() => setDetailJob(null)}>
        <View style={styles.detailOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setDetailJob(null)} />
          <View style={styles.detailCard}>
            <View style={styles.detailHeader}>
              <View style={{ flex: 1 }} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={8}
                onPress={() => setDetailJob(null)}>
                <MaterialIcons name="close" size={22} color="#667085" />
              </Pressable>
            </View>
            <ScrollView style={styles.detailScroll} contentContainerStyle={styles.detailBody}>
              <DetailRow label="Position" value={itemName(detailJob?.profession) || '—'} />
              <DetailRow label="Speciality" value={itemName(detailJob?.speciality) || '—'} />
              <DetailRow label="Type" value={detailJob ? jobType(detailJob) : '—'} />
              <DetailRow label="City" value={detailJob?.city || '—'} />
              <DetailRow label="State" value={detailJob?.state || '—'} />
              <DetailRow label="Duration" value={detailJob?.duration || '—'} />
              <DetailRow label="Status" value={detailJob?.status || '—'} />
              <DetailRow label="Job Detail" value={stripHtml(detailJob?.detail)} multiline />
            </ScrollView>
            <Pressable
              accessibilityRole="button"
              style={[styles.applyButton, applyingId === detailJob?.id && styles.disabled]}
              disabled={applyingId !== null || !detailJob}
              onPress={() => {
                const job = detailJob;
                setDetailJob(null);
                if (job) requestApply(job);
              }}>
              <Text style={styles.applyText}>Apply</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <ConfirmModal
        visible={pendingJob != null}
        title="Apply for this job?"
        message={`Submit an application for ${itemName(pendingJob?.profession) || 'this position'}?`}
        confirmLabel="Apply"
        destructive={false}
        busy={applyingId !== null}
        onCancel={() => {
          if (applyingId === null) setPendingJob(null);
        }}
        onConfirm={confirmApply}
      />

      <ConfirmModal
        visible={applyError != null}
        title="Unable to apply"
        message={applyError || ''}
        confirmLabel="OK"
        cancelLabel="Close"
        destructive={false}
        onCancel={() => setApplyError(null)}
        onConfirm={() => setApplyError(null)}
      />

      <SuccessTickModal
        visible={successVisible}
        title="Apply Successfully"
        message="Your job application was submitted."
        onDone={() => {
          setSuccessVisible(false);
          try {
            router.replace('/(tabs)/home');
          } catch {
            // Stay on Jobs if navigation is unavailable; apply already succeeded.
          }
        }}
      />
    </SafeAreaView>
  );
}

function DetailRow({
  label,
  value,
  multiline = false,
}: {
  label: string;
  value: string;
  multiline?: boolean;
}) {
  return (
    <Text style={multiline ? styles.detailMultiline : styles.detailLine}>
      <Text style={styles.detailLabel}>{label}: </Text>
      <Text style={styles.detailValue}>{value}</Text>
    </Text>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f7f9fc' },
  container: { flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 16 },
  title: { marginBottom: 14, color: '#263341', fontSize: 20, fontWeight: '700', lineHeight: 26 },
  list: { paddingBottom: 24, gap: 12 },
  card: { padding: 16, gap: 12, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e7edf3', elevation: 1 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  jobIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#eaf3fb' },
  skeletonIcon: { width: 42, height: 42, borderRadius: 12 },
  cardHeading: { flex: 1, gap: 4 },
  specialty: { color: '#263341', fontSize: 16, fontWeight: '700' },
  jobType: { alignSelf: 'flex-start', color: FORM_PRIMARY, fontSize: 12, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, backgroundColor: '#eaf3fb' },
  profession: { color: '#475467', fontSize: 14 },
  facilityNameLink: { color: FORM_PRIMARY, fontSize: 15, fontWeight: '700', textDecorationLine: 'underline' },
  location: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  locationText: { flex: 1, color: '#667085', fontSize: 13 },
  applyButton: { minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: FORM_PRIMARY },
  applyText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  loadMore: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: FORM_PRIMARY, borderRadius: 10, backgroundColor: '#fff' },
  loadMoreText: { color: FORM_PRIMARY, fontSize: 14, fontWeight: '700' },
  statusPanel: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 12 },
  emptyTitle: { color: '#344054', fontSize: 16, fontWeight: '700', textAlign: 'center' },
  mutedText: { color: '#667085', fontSize: 14, textAlign: 'center' },
  errorText: { color: '#b42318', fontSize: 14, textAlign: 'center' },
  inlineError: { alignItems: 'center', padding: 10, borderRadius: 8, backgroundColor: '#fef3f2' },
  retryText: { color: FORM_PRIMARY, fontSize: 14, fontWeight: '700', padding: 8 },
  disabled: { opacity: 0.6 },
  detailOverlay: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  detailCard: {
    maxHeight: '88%',
    gap: 14,
    padding: 18,
    borderRadius: 16,
    backgroundColor: '#fff',
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  detailScroll: { maxHeight: 420 },
  detailBody: { gap: 10, paddingBottom: 4 },
  detailLine: { color: '#344054', fontSize: 15, lineHeight: 22 },
  detailMultiline: { color: '#344054', fontSize: 15, lineHeight: 22 },
  detailLabel: { color: '#263341', fontSize: 15, fontWeight: 'bold' },
  detailValue: { color: '#344054', fontSize: 15, fontWeight: 'normal' },
});
