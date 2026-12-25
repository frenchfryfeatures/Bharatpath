import React from 'react';
import { Text } from '@/components/AppText';

export function ResumeNameNotice({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <Text accessibilityRole="alert" style={{
      marginVertical: 12, borderLeftWidth: 4, borderLeftColor: '#D97706',
      backgroundColor: '#FFFBEB', color: '#451A03', padding: 12, fontSize: 14, lineHeight: 20,
    }}>
      {message}
    </Text>
  );
}
