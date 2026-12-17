import { useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { FORM_PRIMARY } from '@/components/ui/RegistrationFields';

export type StatusFilterOption<T extends string> = {
  value: T;
  label: string;
};

type Props<T extends string> = {
  value: T;
  options: readonly StatusFilterOption<T>[];
  onChange: (value: T) => void;
  accessibilityLabel?: string;
};

export function StatusFilterSelect<T extends string>({
  value,
  options,
  onChange,
  accessibilityLabel = 'Filter by status',
}: Props<T>) {
  const [open, setOpen] = useState(false);
  const selectedLabel = useMemo(
    () => options.find((option) => option.value === value)?.label ?? 'Select',
    [options, value],
  );

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint="Opens status filter options"
        onPress={() => setOpen(true)}
        style={styles.trigger}>
        <Text style={styles.triggerText}>{selectedLabel}</Text>
        <MaterialIcons name="arrow-drop-down" size={24} color="#475467" />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <Pressable style={styles.backdrop} onPress={() => setOpen(false)} />
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Show</Text>
            {options.map((option) => {
              const selected = option.value === value;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                  style={[styles.option, selected && styles.optionSelected]}>
                  <Text style={[styles.optionText, selected && styles.optionTextSelected]}>
                    {option.label}
                  </Text>
                  {selected ? <MaterialIcons name="check" size={20} color={FORM_PRIMARY} /> : null}
                </Pressable>
              );
            })}
          </View>
        </View>
      </Modal>
    </>
  );
}

export function applicationStatusTone(status?: string | null): 'approved' | 'pending' | 'rejected' | 'neutral' {
  const value = String(status || '').trim().toLowerCase();
  if (!value) return 'neutral';
  if (value === 'a' || value.includes('approv')) return 'approved';
  if (value === 'p' || value.includes('pend')) return 'pending';
  if (value === 'r' || value.includes('reject') || value.includes('disapprov')) return 'rejected';
  return 'neutral';
}

const styles = StyleSheet.create({
  trigger: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#d0d5dd',
    backgroundColor: '#fff',
  },
  triggerText: { flex: 1, color: '#263341', fontSize: 15, fontWeight: '600' },
  overlay: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  backdrop: { ...StyleSheet.absoluteFill },
  sheet: {
    borderRadius: 14,
    backgroundColor: '#fff',
    paddingVertical: 10,
    paddingHorizontal: 8,
    gap: 4,
  },
  sheetTitle: {
    color: '#667085',
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  option: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  optionSelected: { backgroundColor: '#eaf3fb' },
  optionText: { color: '#344054', fontSize: 15, fontWeight: '600' },
  optionTextSelected: { color: FORM_PRIMARY },
});
