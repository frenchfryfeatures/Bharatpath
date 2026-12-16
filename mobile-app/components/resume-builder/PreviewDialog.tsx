import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppModal } from '@/components/layout/AppModal';

type Props = { onClose: () => void; children: React.ReactNode };

/** Every resume preview: a popup over the dimmed screen. Tap outside it, or go back, to close. */
export function PreviewDialog({ visible, onClose, children }: Props & { visible: boolean }) {
  return <AppModal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
    <Overlay onClose={onClose}>{children}</Overlay>
  </AppModal>;
}

/** A child of the modal, so it reads that window's own safe area. */
function Overlay({ onClose, children }: Props) {
  const { top } = useSafeAreaInsets();
  return <View style={[styles.overlay, { paddingTop: top + 24 }]}>
    <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
    <View accessibilityViewIsModal style={styles.dialog}>{children}</View>
  </View>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, paddingHorizontal: 12, paddingBottom: 24, backgroundColor: 'rgba(10, 25, 49, 0.6)' },
  dialog: { flex: 1, overflow: 'hidden', borderRadius: 20, backgroundColor: '#FFFCF7' },
});
