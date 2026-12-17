import { useEffect, useRef } from 'react';
import { useRouter } from 'expo-router';
import {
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
import { Spacing } from '@/constants/theme';

const PRIMARY = '#1d66a5';
/** White splash mark is 1280×313 — use real aspect, not a square box. */
const LOGO_ASPECT_RATIO = 1280 / 313;
const LOGO_MAX_WIDTH = 300;
/** No horizontal nudge — keep the logo box aligned with the centered buttons. */
const LOGO_OPTICAL_SHIFT_X = 0;

export default function GetStartedScreen() {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const logoWidth = Math.min(LOGO_MAX_WIDTH, Math.max(200, windowWidth - 48));
  const logoHeight = logoWidth / LOGO_ASPECT_RATIO;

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
    ]).start(({ finished }) => {
      // Web hydrate can skip the animation callback — force visible end state.
      if (!finished) {
        slide.setValue(0);
        fade.setValue(1);
      }
    });
    const fallback = setTimeout(() => {
      slide.setValue(0);
      fade.setValue(1);
    }, 900);
    return () => clearTimeout(fallback);
  }, [fade, slide]);

  const logoMotion = {
    opacity: fade,
    transform: [{ translateY: slide }, { translateX: LOGO_OPTICAL_SHIFT_X }],
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <View style={styles.content}>
          <Animated.View style={[styles.logoWrap, logoMotion]}>
            <Image
              accessibilityLabel="IsentCare Healthcare Staffing"
              source={require('@/assets/images/isent-care-logo-white.png')}
              style={[
                styles.logo,
                {
                  width: logoWidth,
                  height: logoHeight,
                },
              ]}
              resizeMode="contain"
            />
          </Animated.View>
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              style={styles.signInButton}
              onPress={() => router.push('/(auth)/sign-in')}>
              <Text style={styles.signInText}>Sign In</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={styles.signUpButton}
              onPress={() => router.push('/(auth)/register')}>
              <Text style={styles.signUpText}>Sign Up</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: PRIMARY },
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingBottom: Spacing.four,
  },
  content: {
    width: '100%',
    maxWidth: 480,
    alignItems: 'center',
    // Extra room under the logo before Sign In / Sign Up.
    gap: 48,
  },
  logoWrap: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: {
    alignSelf: 'center',
  },
  actions: { width: '100%', gap: Spacing.two },
  signInButton: {
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#fff',
  },
  signInText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  signUpButton: {
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: '#fff',
  },
  signUpText: { color: PRIMARY, fontSize: 16, fontWeight: '700' },
});
