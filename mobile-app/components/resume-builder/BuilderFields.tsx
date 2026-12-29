import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { DropdownSelect } from '@/components/inputs/DropdownSelect';
import { IndianCityDropdown } from '@/components/inputs/IndianCityDropdown';
import { FieldDiff } from '@/components/resume-builder/DraftChanges';
import { SkillSuggestions } from '@/components/resume-builder/SkillSuggestions';
import { formatResumeDate, parseResumeDate, resumeDateDays, resumeDateMonths, resumeDateYears } from '@/utils/resumeDate';
import { View, Text, TextInput, ScrollView, Pressable, StyleSheet, Keyboard, Platform } from 'react-native';
import { Check } from 'phosphor-react-native';
import { proficiencyOptions, type Field } from '@/screens/onboarding/resume-builder/model';
import { FormBox, FormText } from '@/theme/tokens';
type Place = Pick<TextInput, 'measureInWindow'>;
const FocusContext = createContext<(place: Place | null, above?: number) => void>(() => { });
/** Brings a box in this scroll above the keyboard, or an entry just opened to the top. */
export const useReveal = () => useContext(FocusContext);
export function BuilderScroll({ children, jump, bottom }: {
  children: React.ReactNode;
  /** The room below the last line, when it is not the usual. */
  bottom?: number;
  /** Scrolls here each time it is a new one. */
  jump?: { y: number } | null;
}) {
  const scroll = useRef<ScrollView>(null), offset = useRef(0), active = useRef<Place | null>(null), room = useRef(0);
  // What is already open when the page is drawn stays where it is.
  const drawn = useRef(false);
  useEffect(() => { drawn.current = true; }, []);
  const reveal = () => {
    const input = active.current;
    requestAnimationFrame(() => input?.measureInWindow((_x, y, _w, h) => {
      scroll.current?.getNativeScrollRef()?.measureInWindow((_sx, top) => {
        if (h)
          scroll.current?.scrollTo({ y: Math.max(0, offset.current + y - top - room.current), animated: true });
      });
    }));
  };
  useEffect(() => { if (jump) scroll.current?.scrollTo?.({ y: Math.max(0, jump.y - 12), animated: true }); }, [jump]);
  useEffect(() => { const listener = Keyboard.addListener('keyboardDidShow', reveal); return () => listener.remove(); }, []);
  return <FocusContext.Provider value={(place, above = 36) => { active.current = place; room.current = above; if (drawn.current) reveal(); }}><ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={[styles.form, bottom !== undefined && { paddingBottom: bottom }]} onScroll={event => { offset.current = event.nativeEvent.contentOffset.y; }} scrollEventThrottle={16} keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'} showsVerticalScrollIndicator={false}>{children}</ScrollView></FocusContext.Provider>;
}
/** A box, and under it what the draft changes on the saved resume. `changes`: what that is called there. */
export function BuilderField({ changes, ...box }: BoxProps & { changes?: string | string[] }) {
  return changes ? <View style={styles.field}><Box {...box} /><FieldDiff of={changes} /></View> : <Box {...box} />;
}
interface BoxProps {
  field: Field;
  value: unknown;
  onChange: (value: unknown) => void;
  error?: string;
}
function Box({ field, value, onChange, error }: {
  field: Field;
  value: unknown;
  onChange: (value: unknown) => void;
  error?: string;
}) {
  const list = field.kind === 'list' || field.kind === 'lines';
  const separator = field.kind === 'lines' ? '\n' : ', ';
  const display = Array.isArray(value) ? value.join(separator) : String(value ?? '');
  const [raw, setRaw] = useState(display);
  const own = useRef(JSON.stringify(value));
  const input = useRef<TextInput>(null);
  const reveal = useContext(FocusContext);
  // Skill suggestions show while the box is in use. The delay lets a tap on one land first.
  const [focused, setFocused] = useState(false);
  const blur = useRef<ReturnType<typeof setTimeout>>(undefined);
  const parts = raw.split(',');
  const pickSkill = (name: string) => {
    const next = [...parts.slice(0, -1).map(part => part.trim()).filter(Boolean), name];
    setRaw(`${next.join(', ')}, `);
    own.current = JSON.stringify(next);
    onChange(next);
  };
  const signature = JSON.stringify(value);
  useEffect(() => {
    if (own.current !== signature) {
      setRaw(display);
      own.current = signature;
    }
  }, [signature, display]);
  if (field.kind === 'boolean')
    return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: Boolean(value) }} onPress={() => onChange(!value)} style={styles.checkboxRow}>
      <View style={[styles.checkbox, !!value && styles.checkboxActive]}>{!!value && <Check size={14} color="#fff" />}</View><Text style={styles.label}>{field.label}</Text></Pressable>;
  if (field.kind === 'date') {
    return <ResumeDateField label={field.label} required={field.required} value={display} invalid={Boolean(error)} onChange={onChange} />;
  }
  if (field.kind === 'city')
    return <View style={styles.field}><Text style={styles.label}>{field.label}{field.required ? ' *' : ''}</Text>
      <IndianCityDropdown allowCustom value={display} placeholder="Search a city" modalTitle={field.label} invalid={Boolean(error)} onChange={onChange} />
    </View>;
  if (field.kind === 'select')
    return <View style={styles.field}><Text style={styles.label}>{field.label}{field.required ? ' *' : ''}</Text>
      <DropdownSelect value={display} options={proficiencyOptions(display).map(option => ({ value: option, label: option }))} placeholder={`Select ${field.label.toLowerCase()}`} modalTitle={field.label} invalid={Boolean(error)} onChange={onChange} />
    </View>;
  return <View style={styles.field}><Text style={styles.label}>{field.label}{field.required ? ' *' : ''}</Text>
    <TextInput ref={input} accessibilityLabel={field.spoken ?? field.label} style={[styles.input, (field.kind === 'long' || field.kind === 'lines') && styles.textArea, focused && styles.focused, !!error && styles.invalid]} value={list ? raw : display} onFocus={() => { clearTimeout(blur.current); setFocused(true); reveal(input.current); }} onBlur={() => { blur.current = setTimeout(() => setFocused(false), 250); }} onChangeText={text => {
      if (list) {
        setRaw(text);
        const next = text.split(field.kind === 'lines' ? '\n' : ',').map(item => item.trim()).filter(Boolean);
        own.current = JSON.stringify(next);
        onChange(next);
      }
      else
        onChange(text);
    }} multiline={field.kind === 'long' || field.kind === 'lines'} maxLength={list || field.several ? undefined : field.kind === 'long' ? 5000 : field.kind === 'url' ? 500 : 300} keyboardType={field.kind === 'email' ? 'email-address' : field.kind === 'phone' ? 'phone-pad' : 'default'} autoCapitalize={field.kind === 'email' || field.kind === 'url' ? 'none' : 'sentences'} placeholder={field.kind === 'lines' ? 'One item per line' : field.kind === 'list' ? 'Separate with commas' : field.label} placeholderTextColor="#9AA1AE" />
    {field.suggestSkills && focused && <SkillSuggestions typed={parts[parts.length - 1]} exclude={parts.slice(0, -1)} onPick={pickSkill} />}
  </View>;
}
const dateYears = [{ value: '', label: 'Year' }, ...resumeDateYears.map(year => ({ value: year, label: year }))];
const dateMonths = [{ value: '', label: 'Month' }, ...resumeDateMonths.map(month => ({ ...month, label: month.label.slice(0, 3) }))];

function ResumeDateField({ label, required, value, invalid, onChange }: {
  label: string;
  required?: boolean;
  value: string;
  invalid: boolean;
  onChange: (value: string) => void;
}) {
  const { year, month, day } = parseResumeDate(value) ?? { year: '', month: '', day: '' };
  const days = [{ value: '', label: 'Day' }, ...resumeDateDays(year, month)];
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}{required ? ' *' : ''}</Text>
      <View style={styles.dateRow}>
        <View style={styles.datePart}>
          <DropdownSelect value={year} options={dateYears} placeholder="Year" modalTitle={label + ': year'}
            compact searchable invalid={invalid} onChange={next => onChange(formatResumeDate(next, month, day))} />
        </View>
        <View style={styles.datePart}>
          <DropdownSelect value={month} options={dateMonths} placeholder="Month" modalTitle={label + ': month'}
            compact disabled={!year} invalid={invalid} onChange={next => onChange(formatResumeDate(year, next, day))} />
        </View>
        <View style={styles.datePart}>
          <DropdownSelect value={day} options={days} placeholder="Day" modalTitle={label + ': day'}
            compact disabled={!month} invalid={invalid} onChange={next => onChange(formatResumeDate(year, month, next))} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  form: {
    padding: 20, gap: 18, paddingBottom: 28
  }, field: { gap: 6 }, dateRow: { flexDirection: 'row', gap: 6 }, datePart: { flex: 1, minWidth: 0 }, label: {
    fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: '#0A1931'
  }, input: {
    ...FormBox, borderWidth: 1, borderColor: '#DDD6C7', fontFamily: 'GeneralSans-Regular', fontSize: FormText, color: '#0A1931', backgroundColor: '#fff'
  }, textArea: { minHeight: 96, textAlignVertical: 'top' }, invalid: { borderColor: '#993A22' }, checkboxRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44
  }, checkbox: {
    width: 22, height: 22, borderRadius: 6, borderWidth: 1, borderColor: '#C9BEEB', alignItems: 'center', justifyContent: 'center'
  }, checkboxActive: { backgroundColor: '#5F4DB2' }, focused: { borderColor: '#5F4DB2' }
});
