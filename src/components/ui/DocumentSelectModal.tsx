import { MaterialIcons } from '@expo/vector-icons';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FORM_PRIMARY } from '@/components/ui/RegistrationFields';
import { Spacing } from '@/constants/theme';

export type DocumentSelectOption = { id: number; name: string };

type DocumentSelectModalProps = {
  visible: boolean;
  title: string;
  options: DocumentSelectOption[];
  selectedId?: number | null;
  uploadFileName?: string | null;
  uploadLabel?: string;
  onSelect: (option: DocumentSelectOption | null) => void;
  onPickUpload: () => void;
  onSubmit: () => void;
  onClose: () => void;
};

/**
 * Pick a document type, then upload the file in the same sheet.
 * Close is replaced by Submit once a type is selected.
 */
export function DocumentSelectModal({
  visible,
  title,
  options,
  selectedId,
  uploadFileName,
  uploadLabel = 'Upload document *',
  onSelect,
  onPickUpload,
  onSubmit,
  onClose,
}: DocumentSelectModalProps) {
  const insets = useSafeAreaInsets();
  const hasSelection = selectedId != null;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <View style={[styles.content, { paddingBottom: Math.max(insets.bottom, 12) + Spacing.three }]}>
          <View style={styles.header}>
            <Text style={styles.title}>{title}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              hitSlop={8}
              onPress={onClose}>
              <MaterialIcons name="close" size={22} color="#667085" />
            </Pressable>
          </View>
          <Text style={styles.hint}>
            {hasSelection
              ? 'Upload the selected document, then tap Submit.'
              : 'Select a document type, then upload the document.'}
          </Text>
          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
            {options.map((option) => {
              const selected = selectedId === option.id;
              return (
                <Pressable
                  key={option.id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected }}
                  style={styles.row}
                  onPress={() => onSelect(selected ? null : option)}>
                  <Text style={styles.rowText}>{option.name}</Text>
                  <MaterialIcons
                    name={selected ? 'check-box' : 'check-box-outline-blank'}
                    size={21}
                    color={FORM_PRIMARY}
                    style={styles.checkIcon}
                  />
                </Pressable>
              );
            })}
          </ScrollView>

          {hasSelection ? (
            <View style={styles.actions}>
              <Text style={styles.uploadFieldLabel}>{uploadLabel}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={uploadFileName ? `Selected file ${uploadFileName}. Tap to change.` : 'Select file'}
                style={[styles.uploadRow, uploadFileName ? styles.uploadRowFilled : null]}
                onPress={onPickUpload}>
                <MaterialIcons
                  name={uploadFileName ? 'insert-drive-file' : 'attach-file'}
                  size={22}
                  color={FORM_PRIMARY}
                />
                <View style={styles.uploadCopy}>
                  <Text style={styles.uploadActionText}>
                    {uploadFileName ? 'Change file' : 'Select file'}
                  </Text>
                  <Text style={styles.uploadHintText} numberOfLines={2}>
                    {uploadFileName || 'Choose a PDF or image from your device'}
                  </Text>
                </View>
                <MaterialIcons name="folder-open" size={20} color={FORM_PRIMARY} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                style={[styles.button, !uploadFileName && styles.buttonDisabled]}
                disabled={!uploadFileName}
                onPress={onSubmit}>
                <Text style={styles.buttonText}>Submit</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable accessibilityRole="button" style={styles.button} onPress={onClose}>
              <Text style={styles.buttonText}>Close</Text>
            </Pressable>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15,23,42,0.45)',
  },
  content: {
    maxHeight: '80%',
    gap: Spacing.two,
    paddingTop: Spacing.three,
    paddingHorizontal: Spacing.three,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    backgroundColor: '#fff',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: { flex: 1, color: '#263341', fontSize: 17, fontWeight: '700' },
  hint: { color: FORM_PRIMARY, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  list: { maxHeight: 320 },
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e7edf3',
  },
  rowText: { flex: 1, flexShrink: 1, color: '#344054', fontSize: 15 },
  checkIcon: { flexShrink: 0 },
  actions: { gap: Spacing.two },
  uploadFieldLabel: { color: '#344054', fontSize: 13, fontWeight: '600' },
  uploadRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: FORM_PRIMARY,
    borderRadius: 10,
    backgroundColor: '#f5faff',
  },
  uploadRowFilled: {
    borderStyle: 'solid',
    borderColor: '#c9dced',
    backgroundColor: '#fff',
  },
  uploadCopy: { flex: 1, gap: 2 },
  uploadActionText: { color: FORM_PRIMARY, fontSize: 15, fontWeight: '700' },
  uploadHintText: { color: '#667085', fontSize: 12, lineHeight: 16 },
  button: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Spacing.two,
    backgroundColor: FORM_PRIMARY,
  },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
