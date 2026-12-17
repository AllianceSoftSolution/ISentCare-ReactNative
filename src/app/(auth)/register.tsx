import { useRouter } from 'expo-router';
import {
  RegisterError,
  checkSignupAvailability,
  completeRegistrationProfile,
  registerAccount,
  requestSignupOtp,
  verifySignupOtp,
} from '@/api/auth';
import { restoreSession, saveSessionTokens } from '@/api/session';
import apiClient from '@/api/apiClient';
import { networkReachabilityMessage } from '@/api/work';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Spacing } from '@/constants/theme';
import {
  FORM_PRIMARY,
  IconDateField,
  IconTextInput,
  normalizeApiDate,
  RegistrationStepper,
} from '@/components/ui/RegistrationFields';
import { IdCameraModal } from '@/components/ui/IdCameraModal';
import { ImageSourceSheet } from '@/components/ui/ImageSourceSheet';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { useFormFieldChain } from '@/hooks/useFormFieldChain';
import { useKeyboardBottomInset } from '@/hooks/useKeyboardBottomInset';
import {
  ACCOUNT_DRAFT_KEY,
  CAMERA_RESUME_KEY,
  PERSONAL_DRAFT_KEY,
} from '@/utils/registrationDraftKeys';
import { LEGACY_ONBOARDING_DRAFT_KEY } from '@/utils/onboardingDraftKeys';
import {
  deleteLocalStorageItem,
  getLocalStorageItem,
  setLocalStorageItem,
} from '@/utils/storage';
import type { SelectedUpload } from '@/utils/upload';
import {
  formatPhoneNumber,
  isValidUsPhone,
  normalizePhoneInput,
  phoneDigits,
  US_PHONE_ERROR,
  US_PHONE_INPUT_MAX_LENGTH,
} from '@/utils/phone';
import {
  formatMaskedSsn,
  isValidSsn,
  SSN_ERROR,
  SSN_INPUT_MAX_LENGTH,
  ssnDigits,
  ssnDigitsFromChange,
} from '@/utils/ssn';
import {
  fetchAddressSuggestions,
  fetchPlaceAddressDetails,
  hasPlacesApiKey,
  type AddressSuggestion,
} from '@/api/places';
import { MaterialIcons } from '@expo/vector-icons';
import useAuthStore from '@/store/authStore';

type StateOption = { id: number; name: string };
type PersonalDraft = {
  firstName: string;
  lastName: string;
  dob: string;
  address: string;
  city: string;
  zipCode: string;
  selectedState: StateOption | null;
  idImage: SelectedUpload | null;
};

const SIGNUP_OTP_TTL_SECONDS = 5 * 60;

type AccountDraft = {
  email: string;
  phone: string;
  accountCreated: boolean;
};

function requiredTrimmed(value: string, label: string) {
  return value.trim() ? null : `${label} is required.`;
}

export default function RegisterScreen() {
  const router = useRouter();
  const colors = Colors.light;
  const sessionStatus = useAuthStore((state) => state.sessionStatus);
  const {
    scrollRef,
    register: registerField,
    onFieldFocus,
    submitField,
    clearOrder,
    focus: focusField,
    onScroll,
    setKeyboardHeight,
    scrollFieldIntoView,
  } = useFormFieldChain();
  // iOS needs keyboard height for avoiding; Android resizes the window already
  // (softwareKeyboardLayoutMode: "resize") — adding it again creates a white gap.
  const { keyboardHeight, bottomInset } = useKeyboardBottomInset(Platform.OS === 'ios' ? 24 : 0);
  const otpInputRef = useRef<{ focus: () => void } | null>(null);
  useEffect(() => {
    setKeyboardHeight(Platform.OS === 'ios' ? keyboardHeight : 0);
  }, [keyboardHeight, setKeyboardHeight]);

  // 0 = Create Account (+ OTP), 1 = Personal Information
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [dob, setDob] = useState('');
  const [ssn, setSsn] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [verificationEmail, setVerificationEmail] = useState('');
  const [accountCreated, setAccountCreated] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpExpiresAt, setOtpExpiresAt] = useState<number | null>(null);
  const [otpRemainingSeconds, setOtpRemainingSeconds] = useState(0);
  const accountLocked = accountCreated;
  const [address, setAddress] = useState('');
  const [addressSelected, setAddressSelected] = useState(false);
  const [addressSuggestions, setAddressSuggestions] = useState<AddressSuggestion[]>([]);
  const [addressSearchLoading, setAddressSearchLoading] = useState(false);
  const [addressSearchError, setAddressSearchError] = useState<string | null>(null);
  const [city, setCity] = useState('');
  const [zipCode, setZipCode] = useState('');
  const [coordinates, setCoordinates] = useState<{ latitude: number; longitude: number } | null>(null);
  const [idImage, setIdImage] = useState<SelectedUpload | null>(null);
  const [imageSourceVisible, setImageSourceVisible] = useState(false);
  const [idCameraVisible, setIdCameraVisible] = useState(false);
  const [states, setStates] = useState<StateOption[]>([]);
  const [statesLoading, setStatesLoading] = useState(false);
  const [statesError, setStatesError] = useState<string | null>(null);
  const [selectedState, setSelectedState] = useState<StateOption | null>(null);
  const [stateModalVisible, setStateModalVisible] = useState(false);

  // Returning users who already verified email but still need personal info.
  useEffect(() => {
    if (sessionStatus === 'needsProfile') {
      setStep(1);
      setAccountCreated(true);
    }
  }, [sessionStatus]);

  useEffect(() => {
    if (!otpSent || otpExpiresAt === null) return;

    const updateRemainingTime = () => {
      const remaining = Math.max(0, Math.ceil((otpExpiresAt - Date.now()) / 1000));
      setOtpRemainingSeconds(remaining);
      if (remaining === 0) clearInterval(timer);
    };
    const timer = setInterval(updateRemainingTime, 1000);
    updateRemainingTime();
    return () => clearInterval(timer);
  }, [otpExpiresAt, otpSent]);

  useEffect(() => {
    let active = true;
    const query = address.trim();

    if (step !== 1 || addressSelected || query.length < 3) {
      return;
    }

    if (!hasPlacesApiKey()) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setAddressSearchLoading(true);
      setAddressSearchError(null);
      try {
        const suggestions = await fetchAddressSuggestions(query, controller.signal);
        if (!active) return;
        setAddressSuggestions(suggestions);
      } catch (searchError) {
        if (!active || (searchError instanceof Error && searchError.name === 'AbortError')) return;
        setAddressSuggestions([]);
        setAddressSearchError(
          searchError instanceof Error
            ? `${searchError.message} You can still enter your address manually.`
            : 'Address lookup failed. You can still enter your address manually.',
        );
      } finally {
        if (active) setAddressSearchLoading(false);
      }
    }, 350);

    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [address, addressSelected, step]);

  // Keep address suggestions above the keyboard (they render below the field in the form).
  useEffect(() => {
    if (step !== 1 || addressSuggestions.length === 0) return;
    const suggestionRoom = Math.min(addressSuggestions.length * 52, 220) + 12;
    const run = () => scrollFieldIntoView('address', { belowGap: suggestionRoom });
    requestAnimationFrame(run);
    const t1 = setTimeout(run, 120);
    const t2 = setTimeout(run, 320);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [addressSuggestions, step, scrollFieldIntoView]);

  const onSelectAddressSuggestion = async (suggestion: AddressSuggestion) => {
    Keyboard.dismiss();
    setAddress(suggestion.label);
    setAddressSelected(true);
    setAddressSuggestions([]);
    setAddressSearchError(null);
    try {
      const details = await fetchPlaceAddressDetails(suggestion.id);
      if (details?.city) setCity(details.city);
      if (details?.zipCode) setZipCode(details.zipCode.replace(/\D/g, '').slice(0, 5));
    } catch {
      // Manual city/ZIP entry remains available.
    }
  };

  const startOtpCountdown = () => {
    setOtpExpiresAt(Date.now() + SIGNUP_OTP_TTL_SECONDS * 1000);
    setOtpRemainingSeconds(SIGNUP_OTP_TTL_SECONDS);
  };

  const loadStates = useCallback(async () => {
    setStatesLoading(true);
    setStatesError(null);
    try {
      const response = await apiClient.get<StateOption[] | { results?: StateOption[] }>(
        '/states/?page=1&page_size=500',
      );
      if (!response.ok) {
        throw new Error(networkReachabilityMessage(response.problem) || 'Unable to load states.');
      }
      const rows = Array.isArray(response.data)
        ? response.data
        : Array.isArray(response.data?.results)
          ? response.data.results
          : [];
      setStates(rows);
    } catch (loadError) {
      setStatesError(loadError instanceof Error ? loadError.message : 'Unable to load states.');
    } finally {
      setStatesLoading(false);
    }
  }, []);

  const applyIdImageAsset = (asset: {
    uri: string;
    fileName?: string | null;
    mimeType?: string | null;
    file?: File;
  }) => {
    const nextImage: SelectedUpload = {
      uri: asset.uri,
      name: asset.fileName || 'identity-image.jpg',
      mimeType: asset.mimeType || undefined,
      file: asset.file,
    };
    setIdImage(nextImage);
    setError(null);
    void persistPersonalDraft({ idImage: nextImage });
  };

  const persistPersonalDraft = async (overrides?: Partial<PersonalDraft>) => {
    const draft: PersonalDraft = {
      firstName,
      lastName,
      dob,
      address,
      city,
      zipCode,
      selectedState,
      idImage,
      ...overrides,
    };
    try {
      await setLocalStorageItem(PERSONAL_DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // Best-effort only — used to survive Android activity destruction.
    }
  };

  const clearPersonalDraft = async () => {
    try {
      await deleteLocalStorageItem(PERSONAL_DRAFT_KEY);
    } catch {
      // ignore
    }
  };

  const persistAccountDraft = async (draft: AccountDraft) => {
    try {
      await setLocalStorageItem(ACCOUNT_DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // Best-effort — survives remounts after register_account succeeds.
    }
  };

  const clearAccountDraft = async () => {
    try {
      await deleteLocalStorageItem(ACCOUNT_DRAFT_KEY);
    } catch {
      // ignore
    }
  };

  const markCameraResume = async () => {
    try {
      await setLocalStorageItem(CAMERA_RESUME_KEY, '1');
    } catch {
      // Best-effort.
    }
  };

  const clearCameraResume = async () => {
    try {
      await deleteLocalStorageItem(CAMERA_RESUME_KEY);
    } catch {
      // ignore
    }
  };

  const pickIdImageFromLibrary = async () => {
    await persistPersonalDraft();
    await markCameraResume();
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (permission.status !== 'granted') {
      await clearCameraResume();
      setError('Photo library permission is required to upload an ID image.');
      return;
    }
    // No allowsEditing — Android's crop activity also destroys MainActivity → splash.
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.8,
    });
    await clearCameraResume();
    if (!result.canceled && result.assets?.[0]) {
      applyIdImageAsset(result.assets[0]);
    }
  };

  // In-app camera only — never ImagePicker.launchCameraAsync (that kills MainActivity → splash).
  const takeIdImagePhoto = async () => {
    await persistPersonalDraft();
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (permission.status !== 'granted') {
      setError('Camera permission is required to take an ID photo.');
      return;
    }
    setIdCameraVisible(true);
  };

  const pickIdImage = () => {
    setError(null);
    setImageSourceVisible(true);
  };

  // Recover signup progress after remounts (Android activity kill, reload).
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const accountRaw = await getLocalStorageItem(ACCOUNT_DRAFT_KEY);
        if (accountRaw && active) {
          const draft = JSON.parse(accountRaw) as AccountDraft;
          if (draft.accountCreated && draft.email) {
            setEmail(draft.email);
            if (draft.phone) setPhone(draft.phone);
            setAccountCreated(true);
            setVerificationEmail(draft.email);
            // Always restore the OTP panel — accountCreated without otpSent left users stuck
            // on locked Create Account with no verification field after app restart.
            setOtpSent(true);
            setPassword('');
            setConfirmPassword('');
            try {
              await requestSignupOtp(draft.email, draft.phone);
              if (!active) return;
              startOtpCountdown();
              setError(null);
            } catch (resumeOtpError) {
              if (!active) return;
              setError(
                resumeOtpError instanceof Error
                  ? resumeOtpError.message
                  : 'Could not resend the verification code. Tap Resend to try again.',
              );
              setOtpExpiresAt(Date.now());
              setOtpRemainingSeconds(0);
            }
          }
        }
      } catch {
        // Ignore corrupt drafts.
      }

      try {
        const raw = await getLocalStorageItem(PERSONAL_DRAFT_KEY);
        if (raw && active) {
          const draft = JSON.parse(raw) as PersonalDraft;
          setFirstName(draft.firstName || '');
          setLastName(draft.lastName || '');
          setDob(draft.dob || '');
          setAddress(draft.address || '');
          setAddressSelected(Boolean(draft.address));
          setCity(draft.city || '');
          setZipCode(draft.zipCode || '');
          setSelectedState(draft.selectedState || null);
          if (draft.idImage?.uri) setIdImage(draft.idImage);
          setStep(1);
          setAccountCreated(true);
        }
      } catch {
        // Ignore corrupt drafts.
      }

      if (Platform.OS !== 'android') {
        await clearCameraResume();
        return;
      }
      try {
        const pending = await ImagePicker.getPendingResultAsync();
        if (!active || !pending || !('canceled' in pending)) {
          await clearCameraResume();
          return;
        }
        if (!pending.canceled && pending.assets?.[0]) {
          applyIdImageAsset(pending.assets[0]);
          setStep(1);
          setAccountCreated(true);
        }
      } catch {
        // No pending result.
      } finally {
        await clearCameraResume();
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const captureRegistrationLocation = async () => {
    if (!(await Location.hasServicesEnabledAsync())) {
      throw new Error('Turn on location services in your device settings, then try again.');
    }
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      throw new Error(
        permission.canAskAgain
          ? 'Location access is needed to continue registration. Allow access and try again.'
          : 'Location access is needed to continue registration. Enable it for IsentCare in your device settings.',
      );
    }
    const location = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.High,
      mayShowUserSettingsDialog: true,
    });
    if (
      !Number.isFinite(location.coords.latitude) ||
      !Number.isFinite(location.coords.longitude) ||
      location.coords.latitude < -90 ||
      location.coords.latitude > 90 ||
      location.coords.longitude < -180 ||
      location.coords.longitude > 180
    ) {
      throw new Error('Your current location could not be determined. Please try again.');
    }
    const next = {
      latitude: location.coords.latitude,
      longitude: location.coords.longitude,
    };
    setCoordinates(next);
    return next;
  };

  const onOpenStatePicker = () => {
    setStateModalVisible(true);
    void loadStates();
  };

  const sendSignupOtp = async () => {
    await requestSignupOtp(email, phone);
    setVerificationEmail(email.trim());
    setVerificationCode('');
    setOtpSent(true);
    startOtpCountdown();
  };

  const onResendSignupOtp = async () => {
    if (resendLoading || loading) return;
    if (!accountCreated) {
      setError('Create your account first, then request a verification code.');
      return;
    }
    setResendLoading(true);
    setError(null);
    try {
      await sendSignupOtp();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not resend the verification code.');
    } finally {
      setResendLoading(false);
    }
  };

  const onSubmitAccount = async () => {
    setEmailError(null);
    setPhoneError(null);
    setError(null);

    if (!email.trim() || !phone.trim()) {
      setError('Enter your email and phone number.');
      return;
    }
    if (!isValidUsPhone(phone)) {
      setPhoneError(US_PHONE_ERROR);
      return;
    }

    // Password is only required for the first create. After resume the account
    // already exists — do not block OTP verification on empty locked password fields.
    if (!accountCreated) {
      if (!password) {
        setError('Enter your email, phone number, and password.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters.');
        return;
      }
      if (/^\d+$/.test(password)) {
        setError('Password cannot be entirely numeric.');
        return;
      }
      // Never call signup APIs until passwords match — mismatch must not create a user.
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    if (otpSent && otpRemainingSeconds === 0) {
      setError('Your verification code has expired. Request a new code to continue.');
      return;
    }

    setLoading(true);
    try {
      // 1) Uniqueness / resumable check. 2) Create or resume account. 3) OTP.
      if (!accountCreated) {
        try {
          await checkSignupAvailability({ email, phone });
        } catch (availabilityError) {
          if (availabilityError instanceof RegisterError) {
            if (availabilityError.fields.email) setEmailError(availabilityError.fields.email);
            if (availabilityError.fields.phone) setPhoneError(availabilityError.fields.phone);
            if (availabilityError.fields.email || availabilityError.fields.phone) {
              return;
            }
          }
          throw availabilityError;
        }
        try {
          await registerAccount({ email, phone, password });
          setAccountCreated(true);
          await persistAccountDraft({
            email: email.trim(),
            phone: phoneDigits(phone),
            accountCreated: true,
          });
        } catch (createError) {
          if (createError instanceof RegisterError) {
            if (createError.fields.email) setEmailError(createError.fields.email);
            if (createError.fields.phone) setPhoneError(createError.fields.phone);
            if (createError.fields.email || createError.fields.phone) {
              return;
            }
          }
          throw createError;
        }
      }

      if (!otpSent) {
        await sendSignupOtp();
        return;
      }

      if (!/^\d{5}$/.test(verificationCode.trim())) {
        setError('Enter the 5-digit verification code sent to your email.');
        return;
      }
      const tokens = await verifySignupOtp(verificationEmail || email, verificationCode);
      await saveSessionTokens(tokens);
      await clearAccountDraft();
      useAuthStore.getState().setSessionStatus('needsProfile');
      setStep(1);
      setError(null);
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : 'Registration failed.';
      if (message.toLowerCase().includes('expired')) {
        setOtpExpiresAt(Date.now());
        setOtpRemainingSeconds(0);
      }
      if (submitError instanceof RegisterError) {
        if (submitError.fields.email) setEmailError(submitError.fields.email);
        if (submitError.fields.phone) setPhoneError(submitError.fields.phone);
        if (submitError.fields.email || submitError.fields.phone) return;
      }
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const onSubmitPersonalInfo = async () => {
    const formattedDob = normalizeApiDate(dob);
    if (!formattedDob) {
      setError('Select a valid date of birth.');
      return;
    }
    const birthDate = new Date(`${formattedDob}T00:00:00`);
    const today = new Date();
    let age = today.getFullYear() - birthDate.getFullYear();
    if (
      today.getMonth() < birthDate.getMonth() ||
      (today.getMonth() === birthDate.getMonth() && today.getDate() < birthDate.getDate())
    ) {
      age -= 1;
    }
    if (age < 18) {
      setError('You must be at least 18 years old to create an account.');
      return;
    }
    if (
      !firstName.trim() ||
      !lastName.trim() ||
      !ssn.trim() ||
      !address.trim() ||
      !city.trim() ||
      !zipCode.trim() ||
      !selectedState
    ) {
      setError('Please complete all required personal information fields.');
      return;
    }
    if (!/^\d{5}$/.test(zipCode)) {
      setError('ZIP code must contain exactly 5 digits.');
      return;
    }
    if (!isValidSsn(ssn)) {
      setError(SSN_ERROR);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const location = coordinates ?? (await captureRegistrationLocation());
      await completeRegistrationProfile(
        {
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          dob: formattedDob,
          ssn: ssnDigits(ssn),
          address: address.trim(),
          city: city.trim(),
          state: selectedState.id,
          zip_code: zipCode.trim(),
          latitude: location.latitude,
          longitude: location.longitude,
        },
        idImage,
      );
      await clearPersonalDraft();
      await clearAccountDraft();
      // Prevent a prior account's onboarding form from appearing for this new user.
      await deleteLocalStorageItem(LEGACY_ONBOARDING_DRAFT_KEY).catch(() => undefined);
      await restoreSession(true);
      router.replace('/');
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Unable to save personal information.');
    } finally {
      setLoading(false);
    }
  };

  const fieldColors = {
    backgroundColor: colors.backgroundElement,
    textColor: colors.text,
  };

  useEffect(() => {
    clearOrder();
  }, [step, otpSent, clearOrder]);

  useEffect(() => {
    if (!otpSent || step !== 0) return;
    const focusTimer = setTimeout(() => {
      focusField('verificationCode');
      otpInputRef.current?.focus();
      scrollFieldIntoView('verificationCode', { belowGap: 110 });
    }, 220);
    return () => {
      clearTimeout(focusTimer);
    };
  }, [otpSent, step, focusField, scrollFieldIntoView]);

  const showFieldError = (message: string) => {
    setError(message);
  };

  const onHeaderBack = () => {
    if (step === 1) {
      // After OTP the account exists; leave registration via get-started / splash routing.
      if (router.canGoBack()) {
        router.back();
        return;
      }
      router.replace('/(auth)/get-started');
      return;
    }
    // Waiting for email OTP — allow leaving; draft keeps accountCreated so resume works.
    if (accountLocked && otpSent) {
      if (router.canGoBack()) {
        router.back();
        return;
      }
      router.replace('/(auth)/get-started');
      return;
    }
    if (accountLocked) {
      setOtpSent(true);
      setError('Enter the verification code sent to your email, or tap Resend for a new code.');
      void onResendSignupOtp();
      return;
    }
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/(auth)/get-started');
  };

  return (
    <View style={styles.screenRoot}>
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['left', 'right', 'bottom']}>
      <ScreenHeader
        title={step === 0 ? 'Create Account' : 'Personal Information'}
        onBack={onHeaderBack}
      />
      <KeyboardAvoidingView
        style={styles.keyboardAvoiding}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        enabled={Platform.OS === 'ios'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 72 : 0}>
        <ScrollView
          ref={scrollRef as never}
          onScroll={onScroll}
          scrollEventThrottle={16}
          // Keep Create Account static until OTP appears — then allow scroll so the
          // verification field can sit above the keyboard.
          scrollEnabled={step !== 0 || otpSent}
          bounces={step !== 0 || otpSent}
          contentContainerStyle={[
            styles.container,
            step === 0
              ? [
                  styles.createAccountContent,
                  otpSent ? { paddingBottom: Platform.OS === 'ios' ? Math.max(bottomInset, 48) : 48 } : null,
                ]
              : {
                  // Android window already shrinks with the keyboard; only need room for the Save button.
                  paddingBottom: Platform.OS === 'ios' ? Math.max(bottomInset, 48) : 48,
                },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}>
          <RegistrationStepper activeStep={step === 0 ? 1 : 2} />
          {error ? <Text style={styles.error}>{error}</Text> : null}

          {step === 0 ? (
            <View style={styles.form}>
              <IconTextInput
                {...fieldColors}
                ref={registerField('email')}
                icon="email"
                placeholder="Email *"
                value={email}
                onChangeText={(value) => {
                  setEmail(value);
                  if (emailError) setEmailError(null);
                  if (error) setError(null);
                }}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                editable={!accountLocked}
                onFocus={onFieldFocus('email')}
                onSubmitEditing={submitField('email', {
                  validate: () => {
                    const trimmed = email.trim();
                    if (!trimmed) return 'Email is required.';
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return 'Enter a valid email address.';
                    return null;
                  },
                  onInvalid: showFieldError,
                  nextKey: 'phone',
                })}
              />
              {emailError ? <Text style={styles.fieldError}>{emailError}</Text> : null}
              <IconTextInput
                {...fieldColors}
                ref={registerField('phone')}
                icon="phone"
                placeholder="Phone Number *"
                value={formatPhoneNumber(phone)}
                onChangeText={(value) => {
                  setPhone(normalizePhoneInput(value));
                  if (phoneError) setPhoneError(null);
                  if (error) setError(null);
                }}
                keyboardType="phone-pad"
                autoComplete="tel"
                textContentType="telephoneNumber"
                maxLength={US_PHONE_INPUT_MAX_LENGTH}
                editable={!accountLocked}
                returnKeyType="next"
                onFocus={onFieldFocus('phone')}
                onSubmitEditing={submitField('phone', {
                  validate: () => (isValidUsPhone(phone) ? null : US_PHONE_ERROR),
                  onInvalid: showFieldError,
                  nextKey: 'password',
                })}
              />
              {phoneError ? <Text style={styles.fieldError}>{phoneError}</Text> : null}
              <IconTextInput
                {...fieldColors}
                ref={registerField('password')}
                icon="lock"
                placeholder="Password *"
                value={password}
                onChangeText={(value) => {
                  setPassword(value);
                  if (error) setError(null);
                }}
                secureTextEntry
                autoCapitalize="none"
                editable={!accountLocked}
                onFocus={onFieldFocus('password')}
                onSubmitEditing={submitField('password', {
                  validate: () => {
                    if (password.length < 8) return 'Password must be at least 8 characters.';
                    if (/^\d+$/.test(password)) return 'Password cannot be entirely numeric.';
                    return null;
                  },
                  onInvalid: showFieldError,
                  nextKey: 'confirmPassword',
                })}
              />
              <IconTextInput
                {...fieldColors}
                ref={registerField('confirmPassword')}
                icon="lock-outline"
                placeholder="Confirm Password *"
                value={confirmPassword}
                onChangeText={(value) => {
                  setConfirmPassword(value);
                  if (error) setError(null);
                }}
                secureTextEntry
                autoCapitalize="none"
                editable={!accountLocked}
                returnKeyType={otpSent ? 'next' : 'done'}
                onFocus={onFieldFocus('confirmPassword')}
                onSubmitEditing={submitField('confirmPassword', {
                  validate: () => (confirmPassword === password ? null : 'Passwords do not match.'),
                  onInvalid: showFieldError,
                  nextKey: otpSent ? 'verificationCode' : null,
                })}
              />
              {otpSent ? (
                <View style={styles.verificationPanel}>
                  <Text style={styles.verificationTitle}>Verify your email</Text>
                  <Text style={styles.verificationMessage}>
                    Enter the 5-digit code sent to {verificationEmail}.
                  </Text>
                  <Text style={styles.verificationMessage}>
                    {otpRemainingSeconds > 0
                      ? `Code expires in ${String(Math.floor(otpRemainingSeconds / 60)).padStart(2, '0')}:${String(otpRemainingSeconds % 60).padStart(2, '0')}.`
                      : 'This code has expired. Request a new code to continue.'}
                  </Text>
                  <IconTextInput
                    {...fieldColors}
                    ref={(node) => {
                      registerField('verificationCode')(node);
                      otpInputRef.current = node as { focus: () => void } | null;
                    }}
                    icon="mark-email-read"
                    placeholder="Email verification code"
                    value={verificationCode}
                    onChangeText={(value) => setVerificationCode(value.replace(/\D/g, '').slice(0, 5))}
                    keyboardType="number-pad"
                    autoComplete="one-time-code"
                    maxLength={5}
                    editable={!loading && otpRemainingSeconds > 0}
                    returnKeyType="done"
                    onFocus={() => {
                      onFieldFocus('verificationCode')();
                      setTimeout(
                        () => scrollFieldIntoView('verificationCode', { belowGap: 110 }),
                        Platform.OS === 'ios' ? 80 : 200,
                      );
                    }}
                    onSubmitEditing={submitField('verificationCode', {
                      validate: () => (
                        verificationCode.length === 5
                          ? null
                          : 'Enter the 5-digit verification code sent to your email.'
                      ),
                      onInvalid: showFieldError,
                      nextKey: null,
                    })}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ disabled: resendLoading || loading }}
                    onPress={() => void onResendSignupOtp()}
                    disabled={resendLoading || loading}
                    style={[styles.resendButton, (resendLoading || loading) && styles.disabled]}>
                    {resendLoading ? (
                      <ActivityIndicator color={FORM_PRIMARY} />
                    ) : (
                      <Text style={styles.resendText}>Resend verification code</Text>
                    )}
                  </Pressable>
                </View>
              ) : null}
              <Pressable
                style={[styles.button, loading && styles.disabled]}
                onPress={() => void onSubmitAccount()}
                disabled={loading}>
                {loading ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.buttonText}>
                    {otpSent ? 'Verify & Continue' : 'Create Account'}
                  </Text>
                )}
              </Pressable>
            </View>
          ) : (
            <View style={styles.form}>
              <Pressable
                style={styles.imageUpload}
                onPress={pickIdImage}
                accessibilityRole="button"
                accessibilityLabel="Upload or take ID image">
                {idImage ? (
                  <Image source={{ uri: idImage.uri }} style={styles.idImage} />
                ) : (
                  <>
                    <View style={styles.imageUploadIcons}>
                      <MaterialIcons name="photo-camera" size={26} color={FORM_PRIMARY} />
                      <MaterialIcons name="file-upload" size={26} color={FORM_PRIMARY} />
                    </View>
                    <Text style={styles.imageUploadText}>Upload or take ID image</Text>
                    <Text style={styles.imageUploadHint}>Camera or photo library</Text>
                  </>
                )}
              </Pressable>
              {idImage ? (
                <Pressable onPress={() => setIdImage(null)} style={styles.removeImage}>
                  <MaterialIcons name="close" size={16} color="#b42318" />
                  <Text style={styles.removeImageText}>Remove image</Text>
                </Pressable>
              ) : null}
              <IconTextInput
                {...fieldColors}
                ref={registerField('firstName')}
                icon="person"
                placeholder="First Name *"
                value={firstName}
                onChangeText={(value) => {
                  setFirstName(value);
                  if (error) setError(null);
                }}
                autoCapitalize="words"
                onFocus={onFieldFocus('firstName')}
                onSubmitEditing={submitField('firstName', {
                  validate: () => requiredTrimmed(firstName, 'First name'),
                  onInvalid: showFieldError,
                  nextKey: 'lastName',
                })}
              />
              <IconTextInput
                {...fieldColors}
                ref={registerField('lastName')}
                icon="person-outline"
                placeholder="Last Name *"
                value={lastName}
                onChangeText={(value) => {
                  setLastName(value);
                  if (error) setError(null);
                }}
                autoCapitalize="words"
                onFocus={onFieldFocus('lastName')}
                onSubmitEditing={submitField('lastName', {
                  validate: () => requiredTrimmed(lastName, 'Last name'),
                  onInvalid: showFieldError,
                  nextKey: 'ssn',
                })}
              />
              <IconDateField
                {...fieldColors}
                placeholder="Date of Birth *"
                value={dob}
                onChange={setDob}
                maximumDate={new Date()}
              />
              <IconTextInput
                {...fieldColors}
                ref={registerField('ssn')}
                icon="fingerprint"
                placeholder="SSN *"
                value={formatMaskedSsn(ssn)}
                onChangeText={(value) => {
                  setSsn(ssnDigitsFromChange(ssn, value));
                  if (error) setError(null);
                }}
                keyboardType="number-pad"
                maxLength={SSN_INPUT_MAX_LENGTH}
                returnKeyType="next"
                onFocus={onFieldFocus('ssn')}
                onSubmitEditing={submitField('ssn', {
                  validate: () => (isValidSsn(ssn) ? null : SSN_ERROR),
                  onInvalid: showFieldError,
                  nextKey: 'address',
                })}
              />
              <View style={styles.addressBlock}>
                <IconTextInput
                  {...fieldColors}
                  ref={registerField('address')}
                  icon="home"
                  placeholder="Address *"
                  value={address}
                  onChangeText={(value) => {
                    setAddress(value);
                    setAddressSelected(false);
                    setAddressSuggestions([]);
                    setAddressSearchLoading(false);
                    setAddressSearchError(
                      value.trim().length >= 3 && !hasPlacesApiKey()
                        ? 'Address suggestions are unavailable. Enter your full address manually.'
                        : null,
                    );
                    if (error) setError(null);
                  }}
                  autoCapitalize="words"
                  onFocus={() => {
                    onFieldFocus('address')();
                    if (addressSuggestions.length) {
                      const suggestionRoom = Math.min(addressSuggestions.length * 52, 220) + 12;
                      setTimeout(
                        () => scrollFieldIntoView('address', { belowGap: suggestionRoom }),
                        Platform.OS === 'ios' ? 120 : 280,
                      );
                    }
                  }}
                  onSubmitEditing={submitField('address', {
                    validate: () => requiredTrimmed(address, 'Address'),
                    onInvalid: showFieldError,
                    nextKey: 'city',
                  })}
                />
                {addressSearchLoading ? (
                  <View style={styles.addressSearchStatus}>
                    <ActivityIndicator size="small" color={FORM_PRIMARY} />
                    <Text style={styles.addressSearchText}>Finding addresses…</Text>
                  </View>
                ) : null}
                {addressSuggestions.length ? (
                  <ScrollView
                    style={styles.suggestionList}
                    nestedScrollEnabled
                    keyboardShouldPersistTaps="handled"
                    bounces={false}>
                    {addressSuggestions.map((suggestion) => (
                      <Pressable
                        key={suggestion.id}
                        accessibilityRole="button"
                        style={styles.suggestion}
                        onPress={() => void onSelectAddressSuggestion(suggestion)}>
                        <MaterialIcons name="place" size={19} color={FORM_PRIMARY} />
                        <Text style={styles.suggestionText}>{suggestion.label}</Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                ) : null}
                {addressSearchError ? <Text style={styles.addressSearchError}>{addressSearchError}</Text> : null}
              </View>
              <IconTextInput
                {...fieldColors}
                ref={registerField('city')}
                icon="location-city"
                placeholder="City *"
                value={city}
                onChangeText={(value) => {
                  setCity(value);
                  if (error) setError(null);
                }}
                autoCapitalize="words"
                onFocus={onFieldFocus('city')}
                onSubmitEditing={submitField('city', {
                  validate: () => requiredTrimmed(city, 'City'),
                  onInvalid: showFieldError,
                  nextKey: 'zipCode',
                })}
              />
              <Pressable
                style={[styles.selectField, { backgroundColor: colors.backgroundElement }]}
                onPress={onOpenStatePicker}>
                <MaterialIcons name="map" size={20} color="#6b7280" />
                <Text style={[styles.selectText, { color: selectedState ? colors.text : '#7b8490' }]}>
                  {selectedState?.name || 'Select State *'}
                </Text>
                <MaterialIcons name="arrow-drop-down" size={22} color="#6b7280" />
              </Pressable>
              <IconTextInput
                {...fieldColors}
                ref={registerField('zipCode')}
                icon="markunread-mailbox"
                placeholder="Zip / Postal Code *"
                value={zipCode}
                onChangeText={(value) => {
                  setZipCode(value.replace(/\D/g, '').slice(0, 5));
                  if (error) setError(null);
                }}
                keyboardType="number-pad"
                maxLength={5}
                returnKeyType="done"
                onFocus={onFieldFocus('zipCode')}
                onSubmitEditing={submitField('zipCode', {
                  validate: () => (/^\d{5}$/.test(zipCode) ? null : 'ZIP code must contain exactly 5 digits.'),
                  onInvalid: showFieldError,
                  nextKey: null,
                })}
              />
              <Pressable
                style={[styles.button, loading && styles.disabled]}
                onPress={() => void onSubmitPersonalInfo()}
                disabled={loading}>
                {loading ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.buttonText}>Continue</Text>
                )}
              </Pressable>
            </View>
          )}

          <Modal
            visible={stateModalVisible}
            animationType="slide"
            transparent
            onRequestClose={() => setStateModalVisible(false)}>
            <View style={styles.modalOverlay}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Dismiss"
                style={StyleSheet.absoluteFill}
                onPress={() => setStateModalVisible(false)}
              />
              <View style={styles.modalContent}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>Select State</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Close"
                    hitSlop={8}
                    onPress={() => setStateModalVisible(false)}>
                    <MaterialIcons name="close" size={22} color="#667085" />
                  </Pressable>
                </View>
                <ScrollView style={styles.stateList}>
                  {statesLoading ? (
                    <ActivityIndicator color={FORM_PRIMARY} />
                  ) : statesError ? (
                    <View>
                      <Text>{statesError}</Text>
                      <Pressable onPress={() => void loadStates()}>
                        <Text style={styles.retryText}>Try again</Text>
                      </Pressable>
                    </View>
                  ) : states.length === 0 ? (
                    <Text>No states are available.</Text>
                  ) : (
                    states.map((state) => (
                      <Pressable
                        key={state.id}
                        style={styles.stateItem}
                        onPress={() => {
                          setSelectedState(state);
                          setStateModalVisible(false);
                        }}>
                        <Text style={styles.stateName}>{state.name}</Text>
                        {selectedState?.id === state.id ? (
                          <MaterialIcons name="check" size={20} color={FORM_PRIMARY} />
                        ) : null}
                      </Pressable>
                    ))
                  )}
                </ScrollView>
                <Pressable style={styles.button} onPress={() => setStateModalVisible(false)}>
                  <Text style={styles.buttonText}>Close</Text>
                </Pressable>
              </View>
            </View>
          </Modal>

          <ImageSourceSheet
            visible={imageSourceVisible}
            title="Add ID image"
            onClose={() => setImageSourceVisible(false)}
            onTakePhoto={() => void takeIdImagePhoto()}
            onChooseLibrary={() => void pickIdImageFromLibrary()}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
    <IdCameraModal
      visible={idCameraVisible}
      onClose={() => setIdCameraVisible(false)}
      onCaptured={(photo) => {
        applyIdImageAsset({
          uri: photo.uri,
          fileName: 'identity-image.jpg',
          mimeType: 'image/jpeg',
        });
      }}
    />
    </View>
  );
}

const styles = StyleSheet.create({
  screenRoot: { flex: 1 },
  safeArea: { flex: 1 },
  keyboardAvoiding: { flex: 1 },
  container: { width: '100%', maxWidth: 720, alignSelf: 'center', padding: 20, gap: Spacing.two, flexGrow: 1 },
  createAccountContent: { flexGrow: 1, paddingBottom: 20 },
  form: { gap: Spacing.two },
  imageUpload: {
    minHeight: 118,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: FORM_PRIMARY,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#f5faff',
    paddingHorizontal: 16,
  },
  imageUploadIcons: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  imageUploadText: { color: FORM_PRIMARY, fontWeight: '600' },
  imageUploadHint: { color: '#667085', fontSize: 12 },
  idImage: { width: '100%', height: 150, resizeMode: 'contain' },
  removeImage: { alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', gap: 4 },
  removeImageText: { color: '#b42318', fontSize: 13 },
  selectField: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: '#d8e0e8',
    borderRadius: Spacing.two,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  selectText: { flex: 1, fontSize: 15 },
  addressBlock: { gap: Spacing.two, zIndex: 2 },
  addressSearchStatus: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  addressSearchText: { color: '#667085', fontSize: 13 },
  suggestionList: {
    maxHeight: 220,
    borderWidth: 1,
    borderColor: '#d8e0e8',
    borderRadius: 10,
    backgroundColor: '#fff',
    overflow: 'hidden',
  },
  suggestion: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#eef1f4',
  },
  suggestionText: { flex: 1, color: '#344054', fontSize: 14 },
  addressSearchError: { color: '#667085', fontSize: 12, paddingHorizontal: 4 },
  button: {
    minHeight: 50,
    backgroundColor: FORM_PRIMARY,
    paddingVertical: Spacing.three,
    borderRadius: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.one,
  },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  error: { color: '#b42318', backgroundColor: '#fef3f2', padding: 12, borderRadius: 8, fontSize: 14 },
  fieldError: { color: '#b42318', fontSize: 13, marginTop: -4, paddingHorizontal: 4 },
  verificationPanel: {
    gap: Spacing.two,
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#c9dced',
    backgroundColor: '#f5faff',
  },
  verificationTitle: { color: '#202b36', fontSize: 16, fontWeight: '700' },
  verificationMessage: { color: '#475467', fontSize: 14 },
  resendButton: { minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingVertical: 6 },
  resendText: { color: FORM_PRIMARY, fontWeight: '600' },
  disabled: { opacity: 0.6 },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.4)',
    padding: 20,
  },
  modalContent: { width: '100%', maxWidth: 440, backgroundColor: '#fff', borderRadius: 12, padding: 16, gap: Spacing.two },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  modalTitle: { flex: 1, fontSize: 18, fontWeight: '700', color: '#202b36' },
  stateList: { maxHeight: 360 },
  stateItem: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  stateName: { color: '#344054', fontSize: 15 },
  retryText: { color: FORM_PRIMARY, marginTop: 12, fontWeight: '600' },
});
