import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { restoreSession } from '@/api/session';
import { routeForSessionStatus } from '@/utils/sessionRouting';
import {
  ACCOUNT_DRAFT_KEY,
  CAMERA_RESUME_KEY,
  PERSONAL_DRAFT_KEY,
} from '@/utils/registrationDraftKeys';
import { getLocalStorageItem } from '@/utils/storage';

const LOGO_ASPECT_RATIO = 1280 / 313;
const LOGO_MAX_WIDTH = 280;
/** Match get-started — no horizontal nudge. */
const LOGO_OPTICAL_SHIFT_X = 0;

async function shouldResumeRegistration(): Promise<boolean> {
  try {
    const [cameraResume, personalDraft, accountDraft] = await Promise.all([
      getLocalStorageItem(CAMERA_RESUME_KEY),
      getLocalStorageItem(PERSONAL_DRAFT_KEY),
      getLocalStorageItem(ACCOUNT_DRAFT_KEY),
    ]);
    if (cameraResume === '1') return true;
    if (personalDraft) return true;
    if (accountDraft) {
      const parsed = JSON.parse(accountDraft) as { accountCreated?: boolean };
      if (parsed.accountCreated) return true;
    }
  } catch {
    // Fall through to normal splash routing.
  }
  return false;
}

export default function StartupScreen() {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const logoWidth = Math.min(LOGO_MAX_WIDTH, Math.max(200, windowWidth - 48));
  const logoHeight = logoWidth / LOGO_ASPECT_RATIO;
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [resumingRegistration, setResumingRegistration] = useState(false);

  const slide = useRef(new Animated.Value(72)).current;
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    slide.setValue(72);
    fade.setValue(0);
    Animated.parallel([
      Animated.timing(slide, {
        toValue: 0,
        duration: 720,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(fade, {
        toValue: 1,
        duration: 560,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start();
  }, [fade, slide, attempt]);

  useEffect(() => {
    let active = true;

    const initialize = async () => {
      try {
        // Android often destroys MainActivity after the system camera/library.
        // Skip the branded splash delay and jump straight back into registration.
        if (await shouldResumeRegistration()) {
          if (!active) return;
          setResumingRegistration(true);
          void restoreSession(true).catch(() => undefined);
          router.replace('/(auth)/register');
          return;
        }

        const status = await restoreSession(true);
        await minimumSplashTime;
        if (!active) return;
        const route = routeForSessionStatus(status) ?? '/(auth)/onboarding';
        router.replace(route);
      } catch (initializationError) {
        if (!active) return;
        const message =
          initializationError instanceof Error
            ? initializationError.message
            : 'Unable to check your session. Please try again.';
        // Unexpected HTML in an error message is a server/proxy failure, not proof
        // the user is signed out — keep them on splash with retry.
        setError(
          /<\s*(!doctype|html|head|body)\b/i.test(message)
            ? 'Unable to reach IsentCare. Check your internet connection and try again.'
            : message,
        );
      }
    };

    const minimumSplashTime = new Promise((resolve) => setTimeout(resolve, 900));
    void initialize();

    return () => {
      active = false;
    };
  }, [attempt, router]);

  const logoMotion = {
    opacity: fade,
    transform: [
      { translateY: slide },
      { translateX: LOGO_OPTICAL_SHIFT_X },
    ],
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <Animated.View style={[styles.logoWrap, logoMotion]}>
          <Image
            accessibilityLabel="IsentCare Healthcare Staffing"
            source={require('@/assets/images/isent-care-logo-white.png')}
            style={{ width: logoWidth, height: logoHeight }}
            resizeMode="contain"
          />
        </Animated.View>
        {error ? (
          <View style={styles.errorPanel}>
            <Text style={styles.errorTitle}>We couldn’t check your session</Text>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setError(null);
                setAttempt((value) => value + 1);
              }}>
              <Text style={styles.retry}>Try again</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <ActivityIndicator size="large" color="#1d66a5" />
            <Text style={styles.loadingText}>
              {resumingRegistration ? 'Returning to registration…' : 'Loading your account…'}
            </Text>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#000' },
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
    paddingHorizontal: 24,
  },
  logoWrap: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: { color: '#fff', fontSize: 14, fontFamily: 'Poppins' },
  errorPanel: { width: '100%', maxWidth: 400, alignItems: 'center', gap: 12 },
  errorTitle: { color: '#fff', fontSize: 17, fontWeight: '700', textAlign: 'center', fontFamily: 'Poppins' },
  errorText: { color: '#fff', fontSize: 14, textAlign: 'center', fontFamily: 'Poppins' },
  retry: { color: '#fff', fontSize: 15, fontWeight: '700', padding: 8, fontFamily: 'Poppins' },
});
