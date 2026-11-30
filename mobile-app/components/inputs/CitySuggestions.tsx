/**
 * Indian city suggestions under a city field (2026-11-23).
 *
 * Reads the curated catalogue (`GET /reference/cities`, public so sign-up can
 * use it) as the person types. Suggestions only: any town can still be typed,
 * because the catalogue cannot list every place someone lives. Rendered
 * inline under the field -- not a floating dropdown -- so the keyboard and
 * the system navigation bar can never hide it.
 *
 * A vertical list of rows since 2026-11-30: the sideways chip row it replaced
 * did not read as a dropdown, and people did not see they could pick from it.
 */
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MapPin } from 'phosphor-react-native';
import { apiRequest } from '@/services/api/client';

export interface CityChoice {
  key: string;
  label: string;
  /** Two-letter state code, e.g. MH. */
  state_code?: string | null;
}

/** The term being typed: for a comma-separated list, the last entry. */
export function cityQuery(value: string, list = false): string {
  const text = list ? value.split(',').pop() ?? '' : value;
  return text.trim();
}

export function CitySuggestions({
  value,
  onPick,
  list = false,
  visible = true,
}: {
  value: string;
  onPick: (city: string) => void;
  /** The field holds comma-separated places; a pick replaces the last one. */
  list?: boolean;
  visible?: boolean;
}) {
  const query = cityQuery(value, list);
  const [items, setItems] = useState<CityChoice[]>([]);

  useEffect(() => {
    if (!visible || query.length < 2) {
      setItems([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      apiRequest<{ items: CityChoice[] }>(`/reference/cities?q=${encodeURIComponent(query)}&limit=8`)
        .then((page) => { if (active) setItems(page.items ?? []); })
        .catch(() => { if (active) setItems([]); });
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [query, visible]);

  // Hide once the field already says exactly one of them.
  const exact = items.some((item) => item.label.toLowerCase() === query.toLowerCase());
  if (!visible || !items.length || exact) return null;

  const pick = (label: string) => {
    if (!list) return onPick(label);
    const parts = value.split(',').map((part) => part.trim()).filter(Boolean);
    parts.pop();
    onPick([...parts, label].join(', '));
  };

  return (
    <View style={styles.list} accessibilityLabel="City suggestions">
      {items.slice(0, 6).map((item, index) => (
        <Pressable
          key={item.key}
          onPress={() => pick(item.label)}
          accessibilityRole="button"
          accessibilityLabel={`Use ${item.label}${item.state_code ? `, ${item.state_code}` : ''}`}
          style={({ pressed }) => [
            styles.row,
            index > 0 && styles.rowBorder,
            pressed && styles.rowPressed,
          ]}
        >
          <MapPin size={16} color="#5F4DB2" />
          <Text style={styles.label} numberOfLines={1}>
            {item.label}
          </Text>
          {item.state_code ? <Text style={styles.state}>{item.state_code}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    marginTop: 6,
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  rowBorder: { borderTopWidth: 1, borderTopColor: '#F1ECE3' },
  rowPressed: { backgroundColor: '#F7F4FC' },
  label: { flex: 1, fontFamily: 'GeneralSans-Medium', fontSize: 15, lineHeight: 20, color: '#0A1931' },
  state: { fontFamily: 'GeneralSans-Regular', fontSize: 12, color: '#5F6B80' },
});
