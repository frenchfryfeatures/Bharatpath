import React, { useMemo, useState } from 'react';
import { BottomSheet } from '@/components/layout/BottomSheet';
import {
  View,
  Pressable,
  FlatList,
  StyleSheet,
  Keyboard,
  TextInput,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Text } from '@/components/AppText';
import { FormBox, FormText } from '@/theme/tokens';
import { CaretDown, Check, X } from 'phosphor-react-native';

export interface SelectOption {
  value: string;
  label: string;
}

export function DropdownSelect({
  value,
  options,
  placeholder = 'Select',
  modalTitle = 'Select an option',
  onChange,
  invalid = false,
  disabled = false,
  onOpen,
  searchable = false,
  compact = false,
  triggerStyle,
  selectedLabel: savedLabel,
  icon,
}: {
  value: string;
  options: readonly SelectOption[];
  placeholder?: string;
  modalTitle?: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  disabled?: boolean;
  onOpen?: () => void;
  searchable?: boolean;
  compact?: boolean;
  /** For a dropdown that is not a form field, such as a list's sort control. */
  triggerStyle?: StyleProp<ViewStyle>;
  selectedLabel?: string;
  /** Draws the trigger as this alone, for a header button; `triggerStyle` then styles all of it. */
  icon?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const selectedLabel = useMemo(() => {
    const found = options.find((opt) => String(opt.value) === String(value));
    return found ? found.label : '';
  }, [options, value]);

  const handleOpen = () => {
    if (disabled) return;
    Keyboard.dismiss();
    onOpen?.();
    setQuery('');
    setOpen(true);
  };

  return (
    <>
      <Pressable
        disabled={disabled}
        onPress={handleOpen}
        accessibilityRole="button"
        accessibilityLabel={modalTitle}
        accessibilityValue={value ? { text: selectedLabel || savedLabel || value } : undefined}
        style={({ pressed }) => [
          !icon && styles.trigger,
          compact && styles.triggerCompact,
          triggerStyle,
          invalid && styles.triggerInvalid,
          disabled && styles.triggerDisabled,
          pressed && styles.triggerPressed,
        ]}
      >
        {icon ?? (
          <>
            <Text
              style={[
                styles.triggerText,
                (!value || !selectedLabel) && !savedLabel && styles.triggerPlaceholder,
              ]}
              numberOfLines={1}
            >
              {selectedLabel || savedLabel || placeholder}
            </Text>
            <CaretDown size={16} color="#5F6B80" weight="bold" />
          </>
        )}
      </Pressable>

      <BottomSheet visible={open} typing={searchable} maxHeight="72%" onClose={() => setOpen(false)}>
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle}>{modalTitle}</Text>
          <Pressable
            accessibilityRole="button" accessibilityLabel="Close"
            onPress={() => setOpen(false)}
            hitSlop={12}
            style={styles.closeBtn}
          >
            <X size={20} color="#0A1931" weight="bold" />
          </Pressable>
        </View>

        {searchable && <TextInput accessibilityLabel={`Search ${modalTitle}`} placeholder="Type to search" value={query} onChangeText={setQuery}
          autoCorrect={false} style={[styles.trigger, { margin: 14, fontFamily: 'GeneralSans-Regular' }]} />}
        <FlatList
          data={searchable ? options.filter((o) => o.value === '__other__' || o.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) : options}
          keyExtractor={(item) => item.value}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => {
            const isSelected = String(item.value) === String(value);
            return (
              <Pressable
                onPress={() => {
                  onChange(item.value);
                  setOpen(false);
                }}
                style={({ pressed }) => [
                  styles.optionRow,
                  isSelected && styles.optionRowSelected,
                  pressed && styles.optionRowPressed,
                ]}
              >
                <Text
                  style={[
                    styles.optionLabel,
                    isSelected && styles.optionLabelSelected,
                  ]}
                >
                  {item.label}
                </Text>
                {isSelected && (
                  <Check size={18} color="#5F4DB2" weight="bold" />
                )}
              </Pressable>
            );
          }}
        />
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    ...FormBox,
    borderWidth: 1,
    borderColor: '#DDD6C7',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  triggerCompact: { paddingHorizontal: 8, gap: 4 },
  triggerInvalid: {
    borderColor: '#A33A2B',
  },
  triggerDisabled: {
    opacity: 0.6,
    backgroundColor: '#F7F4EC',
  },
  triggerPressed: {
    backgroundColor: '#FAF7F0',
  },
  triggerText: {
    flex: 1,
    fontFamily: 'GeneralSans-Medium',
    fontSize: FormText,
    color: '#0A1931',
  },
  triggerPlaceholder: {
    color: '#9AA1AE',
    fontFamily: 'GeneralSans-Regular',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E7E0D4',
  },
  sheetTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 17,
    color: '#0A1931',
  },
  closeBtn: {
    padding: 4,
  },
  listContent: {
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 12,
  },
  optionRowSelected: {
    backgroundColor: '#F1EAF7',
  },
  optionRowPressed: {
    backgroundColor: '#FAF7F0',
  },
  optionLabel: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 15,
    color: '#0A1931',
  },
  optionLabelSelected: {
    fontFamily: 'GeneralSans-Semibold',
    color: '#5F4DB2',
  },
});
