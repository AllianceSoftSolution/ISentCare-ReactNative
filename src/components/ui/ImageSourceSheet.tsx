import { MaterialIcons } from '@expo/vector-icons';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { FORM_PRIMARY } from '@/components/ui/RegistrationFields';
import { Spacing } from '@/constants/theme';

type ImageSourceSheetProps = {
  visible: boolean;
  title?: string;
  subtitle?: string;
  onClose: () => void;
  onTakePhoto: () => void;
  onChooseLibrary: () => void;
};

/**
 * Bottom sheet for camera vs library — same pattern as native action sheets.
 * Prefer this over Alert.alert so Android/iOS both get a clear picker UI
 * that does not fight with the image-picker activity lifecycle.
 */
export function ImageSourceSheet({
  visible,
  title = 'Add ID image',
  subtitle = 'Choose how you want to add your ID photo.',
  onClose,
  onTakePhoto,
  onChooseLibrary,
}: ImageSourceSheetProps) {
  const runAfterClose = (action: () => void) => {
    onClose();
    // Let the sheet finish dismissing before opening the system camera/library UI.
    setTimeout(action, 280);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Take a picture"
            style={styles.option}
            onPress={() => runAfterClose(onTakePhoto)}>
            <View style={styles.optionIcon}>
              <MaterialIcons name="photo-camera" size={22} color={FORM_PRIMARY} />
            </View>
            <View style={styles.optionCopy}>
              <Text style={styles.optionTitle}>Take a picture</Text>
              <Text style={styles.optionHint}>Use your camera for a live photo</Text>
            </View>
            <MaterialIcons name="chevron-right" size={22} color="#98a2b3" />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Select from library"
            style={styles.option}
            onPress={() => runAfterClose(onChooseLibrary)}>
            <View style={styles.optionIcon}>
              <MaterialIcons name="photo-library" size={22} color={FORM_PRIMARY} />
            </View>
            <View style={styles.optionCopy}>
              <Text style={styles.optionTitle}>Select from library</Text>
              <Text style={styles.optionHint}>Choose an existing photo</Text>
            </View>
            <MaterialIcons name="chevron-right" size={22} color="#98a2b3" />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            style={styles.cancelButton}
            onPress={onClose}>
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  sheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.five,
    gap: Spacing.two,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 999,
    backgroundColor: '#d0d5dd',
    marginBottom: Spacing.one,
  },
  title: {
    color: '#101828',
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  subtitle: {
    color: '#667085',
    fontSize: 14,
    textAlign: 'center',
    marginBottom: Spacing.one,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    minHeight: 64,
    paddingHorizontal: Spacing.three,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e4e7ec',
    backgroundColor: '#f8fafc',
  },
  optionIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#e8f1f8',
  },
  optionCopy: {
    flex: 1,
    gap: 2,
  },
  optionTitle: {
    color: '#101828',
    fontSize: 16,
    fontWeight: '600',
  },
  optionHint: {
    color: '#667085',
    fontSize: 13,
  },
  cancelButton: {
    marginTop: Spacing.one,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: '#f2f4f7',
  },
  cancelText: {
    color: '#344054',
    fontSize: 16,
    fontWeight: '600',
  },
});
