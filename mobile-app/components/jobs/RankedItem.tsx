import React, { useCallback, useRef } from 'react';
import { AppState, Dimensions, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { rankingEvent } from '@/services/api/jobs';

// A mounted carousel card may be off screen in either direction.
export function RankedItem({ id, children }: {id?: string; children: React.ReactNode}) {
  const ref = useRef<View>(null);
  useFocusEffect(useCallback(() => {
    if (!id) return;
    let active = true;
    let previous = false;
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') { previous = false; return; }
      ref.current?.measureInWindow((x, y, w, h) => {
        if (!active) return;
        const { width, height } = Dimensions.get('window');
        const visible = w > 0 && h > 0 &&
          Math.max(0, Math.min(width, x+w)-Math.max(0,x)) *
          Math.max(0, Math.min(height, y+h)-Math.max(0,y)) >= w*h/2;
        if (visible && previous) {
          clearInterval(timer);
          active = false;
          void rankingEvent('seen', [id]);
        }
        previous = visible;
      });
    }, 700);
    return () => { active = false; clearInterval(timer); };
  }, [id]));
  return <View ref={ref} collapsable={false}>{children}</View>;
}
