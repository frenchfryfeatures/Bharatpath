import React, { useEffect, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, type KeyboardAvoidingViewProps } from 'react-native';

/**
 * Keeps a form above the keyboard.
 *
 * On Android, React Native's own view goes on making room once the keyboard
 * has closed: the size it is told then leaves out the status bar, so the form
 * stayed cut off that far above the bottom. Here it makes room only while the
 * keyboard is open.
 */
export function KeyboardFrame(props: Omit<KeyboardAvoidingViewProps, 'behavior' | 'enabled'>) {
  const [open, setOpen] = useState(Platform.OS === 'ios');
  useEffect(() => {
    if (Platform.OS === 'ios') return;
    const shown = Keyboard.addListener('keyboardDidShow', () => setOpen(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setOpen(false));
    return () => { shown.remove(); hidden.remove(); };
  }, []);
  return <KeyboardAvoidingView {...props} behavior="padding" enabled={open} />;
}
