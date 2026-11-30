import { useEffect, useRef, useState } from 'react';
import { MaterialIcons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions, type CameraPictureOptions } from 'expo-camera';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FORM_PRIMARY } from '@/components/ui/RegistrationFields';
import { Spacing } from '@/constants/theme';

export type CapturedIdPhoto = {
  uri: string;
  width?: number;
  height?: number;
};

type IdCameraModalProps = {
  visible: boolean;
  onClose: () => void;
  onCaptured: (photo: CapturedIdPhoto) => void;
};

/**
 * In-app camera overlay rendered inside the current React Native activity.
 * Do not use ImagePicker.launchCameraAsync for ID photos — that opens a
 * separate Android activity and often destroys MainActivity, which remounts
 * the app at the splash route.
 */
export function IdCameraModal({ visible, onClose, onCaptured }: IdCameraModalProps) {
  const insets = useSafeAreaInsets();
  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [busy, setBusy] = useState(false);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) {
      setPreviewUri(null);
      setBusy(false);
      setError(null);
      setFacing('back');
    }
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    if (permission && !permission.granted && permission.canAskAgain) {
      void requestPermission();
    }
  }, [visible, permission, requestPermission]);

  if (!visible) return null;

  const handleClose = () => {
    setPreviewUri(null);
    setBusy(false);
    setError(null);
    onClose();
  };

  const takePicture = async () => {
    if (!cameraRef.current || busy) return;
    setBusy(true);
    setError(null);
    try {
      const options: CameraPictureOptions = {
        quality: 0.8,
        exif: false,
        skipProcessing: false,
      };
      const photo = await cameraRef.current.takePictureAsync(options);
      if (!photo?.uri) {
        setError('Could not capture the photo. Please try again.');
        return;
      }
      setPreviewUri(photo.uri);
    } catch {
      setError('Could not capture the photo. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const usePhoto = () => {
    if (!previewUri) return;
    onCaptured({ uri: previewUri });
    setPreviewUri(null);
    setBusy(false);
    setError(null);
    onClose();
  };

  return (
    <View
      style={[styles.root, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 12) }]}
      pointerEvents="auto">
      <View style={styles.header}>
        <Text style={styles.title}>{previewUri ? 'Review ID photo' : 'Take ID photo'}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close camera" hitSlop={10} onPress={handleClose}>
          <MaterialIcons name="close" size={26} color="#fff" />
        </Pressable>
      </View>

      {!permission ? (
        <View style={styles.center}>
          <ActivityIndicator color="#fff" />
        </View>
      ) : !permission.granted ? (
        <View style={styles.center}>
          <Text style={styles.message}>Camera access is required to take your ID photo.</Text>
          <Pressable style={styles.primaryButton} onPress={() => void requestPermission()}>
            <Text style={styles.primaryButtonText}>Allow camera</Text>
          </Pressable>
          <Pressable style={styles.secondaryButton} onPress={handleClose}>
            <Text style={styles.secondaryButtonText}>Cancel</Text>
          </Pressable>
        </View>
      ) : previewUri ? (
        <>
          <Image source={{ uri: previewUri }} style={styles.preview} resizeMode="contain" />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.actions}>
            <Pressable style={styles.secondaryButton} onPress={() => setPreviewUri(null)}>
              <Text style={styles.secondaryButtonText}>Retake</Text>
            </Pressable>
            <Pressable style={styles.primaryButton} onPress={usePhoto}>
              <Text style={styles.primaryButtonText}>Use photo</Text>
            </Pressable>
          </View>
        </>
      ) : (
        <>
          <CameraView ref={cameraRef} style={styles.camera} facing={facing} mode="picture" />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Flip camera"
              style={styles.iconButton}
              onPress={() => setFacing((current) => (current === 'back' ? 'front' : 'back'))}>
              <MaterialIcons name="cameraswitch" size={26} color="#fff" />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Capture photo"
              style={[styles.shutter, busy && styles.disabled]}
              disabled={busy}
              onPress={() => void takePicture()}>
              {busy ? <ActivityIndicator color="#fff" /> : <View style={styles.shutterInner} />}
            </Pressable>
            <View style={styles.iconButtonPlaceholder} />
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFill,
    zIndex: 1000,
    elevation: 1000,
    backgroundColor: '#000',
    gap: Spacing.two,
  },
  header: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
  },
  title: { color: '#fff', fontSize: 18, fontWeight: '700' },
  camera: { flex: 1, marginHorizontal: Spacing.two, borderRadius: 12, overflow: 'hidden' },
  preview: { flex: 1, marginHorizontal: Spacing.two, borderRadius: 12, backgroundColor: '#111' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.three, paddingHorizontal: 24 },
  message: { color: '#fff', fontSize: 15, textAlign: 'center' },
  error: { color: '#fda29b', textAlign: 'center', paddingHorizontal: 16 },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    gap: Spacing.two,
  },
  shutter: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 4,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#fff',
  },
  iconButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  iconButtonPlaceholder: { width: 48, height: 48 },
  primaryButton: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: FORM_PRIMARY,
    paddingHorizontal: 16,
  },
  primaryButtonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  secondaryButton: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#fff',
    paddingHorizontal: 16,
  },
  secondaryButtonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.6 },
});
