import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { applyForWork, formatWorkDate } from '@/api/work';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { FORM_PRIMARY } from '@/components/ui/RegistrationFields';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SuccessTickModal } from '@/components/ui/SuccessTickModal';
import { invalidateWorkListCache, removeWorkItemFromCache } from '@/store/workListCache';
import {
  mutationConflictMessage,
  shouldDropStaleWorkItem,
} from '@/utils/mutationConflict';
import { openFacilityMap, type FacilityLocation } from '@/utils/facilityLocation';

export default function ShiftDetailsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    id: string;
    facility: string;
    date: string;
    timing: string;
    price: string;
    address?: string;
    latitude?: string;
    longitude?: string;
  }>();
  const [loading, setLoading] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successVisible, setSuccessVisible] = useState(false);

  const facilityLocation = useMemo<FacilityLocation>(() => ({
    formatted: params.address || null,
    latitude: params.latitude || null,
    longitude: params.longitude || null,
  }), [params.address, params.latitude, params.longitude]);

  const requestPick = () => {
    const shiftId = Number(params.id);
    if (!Number.isInteger(shiftId) || shiftId < 1 || loading) {
      setError('This shift is unavailable. Return to the shifts list and try again.');
      return;
    }
    setError(null);
    setConfirmVisible(true);
  };

  const confirmPick = () => {
    const shiftId = Number(params.id);
    if (!Number.isInteger(shiftId) || shiftId < 1 || loading) return;
    setConfirmVisible(false);
    setLoading(true);
    setError(null);
    void applyForWork('/per_diem_job_applications/', shiftId)
      .then(() => {
        removeWorkItemFromCache('per_diem', shiftId);
        invalidateWorkListCache('shift_counts');
        setSuccessVisible(true);
      })
      .catch((applyError: unknown) => {
        const message = mutationConflictMessage(
          applyError,
          'Your application could not be submitted. Please try again.',
        );
        setError(message);
        if (shouldDropStaleWorkItem(applyError)) {
          removeWorkItemFromCache('per_diem', shiftId);
          invalidateWorkListCache('per_diem');
          invalidateWorkListCache('shift_counts');
        }
      })
      .finally(() => setLoading(false));
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['left', 'right']}>
      <SuccessTickModal
        visible={successVisible}
        onDone={() => {
          setSuccessVisible(false);
          router.replace('/(tabs)/home');
        }}
      />
      <ConfirmModal
        visible={confirmVisible}
        title="Pick this shift?"
        message={`Apply to the shift at ${params.facility || 'this facility'}?`}
        confirmLabel="Pick"
        destructive={false}
        busy={loading}
        onCancel={() => {
          if (!loading) setConfirmVisible(false);
        }}
        onConfirm={confirmPick}
      />
      <ScreenHeader title="Shift Details" onBack={() => router.back()} backLabel="Back to shifts" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <View style={styles.facilityIcon}>
            <MaterialIcons name="local-hospital" size={26} color={FORM_PRIMARY} />
          </View>
          <Pressable
            accessibilityRole="link"
            accessibilityHint="Opens facility address in maps"
            onPress={() => void openFacilityMap(facilityLocation, params.facility)}>
            <Text style={styles.facilityLink}>{params.facility || 'Facility'}</Text>
          </Pressable>
          {params.address ? (
            <Pressable
              accessibilityRole="link"
              onPress={() => void openFacilityMap(facilityLocation, params.facility)}>
              <Text style={styles.address}>{params.address}</Text>
            </Pressable>
          ) : (
            <Text style={styles.addressMuted}>Address unavailable</Text>
          )}
          <Text style={styles.status}>Available</Text>
          <View style={styles.infoRow}>
            <MaterialIcons name="event" size={20} color={FORM_PRIMARY} />
            <Text style={styles.infoText}>{formatWorkDate(params.date)}</Text>
          </View>
          <View style={styles.infoRow}>
            <MaterialIcons name="schedule" size={20} color={FORM_PRIMARY} />
            <Text style={styles.infoText}>{params.timing || 'Timing unavailable'}</Text>
          </View>
          <View style={styles.infoRow}>
            <MaterialIcons name="payments" size={20} color={FORM_PRIMARY} />
            <Text style={styles.infoText}>{params.price || 'Pay unavailable'}</Text>
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          style={styles.mapButton}
          onPress={() => void openFacilityMap(facilityLocation, params.facility)}>
          <MaterialIcons name="map" size={22} color={FORM_PRIMARY} />
          <Text style={styles.mapButtonText}>Open in Maps</Text>
        </Pressable>

        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        <Pressable
          accessibilityRole="button"
          style={[styles.pickButton, loading && styles.disabled]}
          onPress={requestPick}
          disabled={loading}>
          {loading
            ? <ActivityIndicator color="#fff" />
            : <Text style={styles.pickButtonText}>Pick This Shift</Text>}
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f7f9fc' },
  content: { width: '100%', maxWidth: 720, alignSelf: 'center', padding: 20, gap: 16 },
  card: { alignItems: 'center', gap: 14, padding: 20, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e7edf3' },
  facilityIcon: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: '#eaf3fb' },
  facilityLink: { color: FORM_PRIMARY, fontSize: 19, fontWeight: '700', textAlign: 'center', textDecorationLine: 'underline' },
  address: { color: '#475467', fontSize: 14, textAlign: 'center', lineHeight: 20 },
  addressMuted: { color: '#98a2b3', fontSize: 13, textAlign: 'center' },
  status: { color: '#067647', fontSize: 13, fontWeight: '700', textTransform: 'uppercase' },
  infoRow: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#f0f2f5' },
  infoText: { color: '#344054', fontSize: 15 },
  mapButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: FORM_PRIMARY,
    backgroundColor: '#fff',
  },
  mapButtonText: { color: FORM_PRIMARY, fontSize: 15, fontWeight: '700' },
  error: { padding: 12, borderRadius: 8, color: '#b42318', backgroundColor: '#fef3f2', fontSize: 14 },
  pickButton: { minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: FORM_PRIMARY },
  pickButtonText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  disabled: { opacity: 0.6 },
});
