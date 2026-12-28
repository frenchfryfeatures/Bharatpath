/**
 * The moving slides on the app's first page (2026-12-28).
 *
 * Five pictures with a good word each, on a timer, round and round. A finger
 * on them holds the timer, a swipe goes either way, and nothing moves by
 * itself for somebody who asked for less motion or uses a screen reader.
 *
 * What a slide says must be true of the app: it promises no job, pay or score.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, Easing, Image, PanResponder, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Confetti, Heart, Plant, Sparkle, Star } from 'phosphor-react-native';
import { FeatureArt } from '@/components/cards/FeatureArt';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { Colors, Layout, Radii, Spacing } from '@/theme/tokens';

/** How long a slide stays: time to read the longest one. */
export const SLIDE_MS = 6000;
const MOVE_MS = 420;

/** Every title is one line and every paragraph three, on any phone: `welcome-slides.cjs` measures them. */
export const WELCOME_SLIDES = [
  {
    picture: 'profile',
    title: 'Build your career profile',
    text: 'Start with your resume/CV, review your details, and discover opportunities. Scoring starts once you have a plan or a college seat.',
    note: 'Every big career starts small',
  },
  {
    picture: 'jobs',
    title: 'Find jobs that fit you',
    text: 'See jobs matched to your skills, your city and your experience. Look through what each one asks for, and apply in a few taps.',
    note: 'Your skills count',
  },
  {
    picture: 'interview',
    title: 'Practise for the big day',
    text: 'Take a mock interview with questions written for your resume. Answer out loud, then read helpful feedback on every answer.',
    note: 'It’s okay to be nervous',
  },
  {
    picture: 'course',
    title: 'Grow a little every day',
    text: 'Learn new skills from short video lessons whenever you have a few minutes, and come back each day to keep your streak going.',
    note: 'Small steps add up',
  },
  {
    picture: 'news',
    title: 'Good news finds you',
    text: 'We let you know when an employer shortlists you, invites you to an interview or sends you a message, so you know what comes next.',
    note: 'We are cheering for you',
  },
] as const;

type Slide = (typeof WELCOME_SLIDES)[number];
type Picture = Slide['picture'];
const COUNT = WELCOME_SLIDES.length;
const NOTE_ICON = { profile: Plant, jobs: Star, interview: Heart, course: Sparkle, news: Confetti } as const;

function SlidePicture({ picture }: { picture: Picture }) {
  if (picture === 'profile' || picture === 'news') {
    return (
      <Image
        source={picture === 'profile' ? require('../../assets/icons/intro-hero.png') : require('../../assets/icons/notify-bell.png')}
        style={styles.image}
        resizeMode="contain"
        accessible={false}
      />
    );
  }
  return <FeatureArt kind={picture} purple />;
}

/** True while a screen reader is on: a page that moves by itself would talk over it. */
function useScreenReader(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web') return; // A browser cannot tell, and React Native's web copy always says yes.
    let here = true;
    AccessibilityInfo.isScreenReaderEnabled().then((value) => { if (here) setOn(value); }).catch(() => undefined);
    const watching = AccessibilityInfo.addEventListener('screenReaderChanged', setOn);
    return () => { here = false; watching?.remove?.(); };
  }, []);
  return on;
}

export function WelcomeSlides() {
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  const reader = useScreenReader();
  const auto = !still && !reader;
  const [at, setAt] = useState(0);
  // Where the row of slides is (1.5 is halfway between the second and the third), and how much of this slide's time is spent.
  const position = useRef(new Animated.Value(0)).current;
  const progress = useRef(new Animated.Value(0)).current;
  const now = useRef({ at: 0, spent: 0, held: false, open: false });

  const { play, hold, letGo, go } = useMemo(() => {
    const start = () => {
      if (!auto) { progress.setValue(1); return; }
      if (now.current.held || !now.current.open) return;
      const { spent } = now.current;
      progress.setValue(spent);
      Animated.timing(progress, { toValue: 1, duration: Math.round(SLIDE_MS * (1 - spent)), easing: Easing.linear, useNativeDriver: true })
        .start(({ finished }) => { if (finished) move(1); });
    };
    const stop = () => progress.stopAnimation((value) => { if (auto) now.current.spent = value; });
    /** On or back, from wherever a finger left it. 0 puts the slide back. */
    const move = (by: -1 | 0 | 1, dragged = 0) => {
      const from = now.current.at;
      position.setValue(from - dragged);
      Animated.timing(position, { toValue: from + by, duration: still ? 0 : MOVE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      if (by) {
        now.current.at = (from + by + COUNT) % COUNT;
        now.current.spent = 0;
        setAt(now.current.at);
        progress.setValue(auto ? 0 : 1);
      }
      start();
    };
    return {
      go: move,
      play: () => { now.current.open = true; start(); return () => { now.current.open = false; stop(); }; },
      hold: () => { now.current.held = true; stop(); },
      letGo: () => { now.current.held = false; start(); },
    };
  }, [auto, still, position, progress]);

  // Not while another page is on top.
  useFocusEffect(useCallback(() => play(), [play]));

  const swipe = useMemo(() => {
    const end = (dx: number, vx: number) => {
      now.current.held = false;
      const way = Math.abs(vx) > 0.4 ? vx : Math.abs(dx) > width / 5 ? dx : 0;
      go(way < 0 ? 1 : way > 0 ? -1 : 0, still ? 0 : dx / width);
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.5,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: hold,
      onPanResponderMove: (_, { dx }) => { if (!still) position.setValue(now.current.at - dx / width); },
      onPanResponderRelease: (_, { dx, vx }) => end(dx, vx),
      onPanResponderTerminate: (_, { dx }) => end(dx, 0),
    });
  }, [go, hold, position, still, width]);

  // Round and round: 2 is in the middle of the page, 1 waits on the right, 3 has gone to the left.
  const places = useMemo(() => WELCOME_SLIDES.map((_, i) => {
    const place = Animated.modulo(Animated.add(position, COUNT + 2 - i), COUNT);
    return {
      translateX: place.interpolate({ inputRange: [0, COUNT], outputRange: [(2 - i) * width, (2 - i - COUNT) * width] }),
      scale: place.interpolate({ inputRange: [1, 2, 3], outputRange: [0.8, 1, 0.8], extrapolate: 'clamp' }),
    };
  }), [position, width]);
  /** One part of every slide, side by side: the row is as tall as its tallest, so what is under it never jumps. */
  const across = (testID: string, part: (slide: Slide, i: number) => React.ReactNode) => (
    <View style={styles.row}>
      {WELCOME_SLIDES.map((slide, i) => (
        <Animated.View key={slide.title} testID={testID} style={[styles.part, { width, transform: [{ translateX: places[i].translateX }] }]}>
          {part(slide, i)}
        </Animated.View>
      ))}
    </View>
  );

  const small = width < 352 || height < 640;
  // As tall as the picture (3 by 2) at most, and smaller where the words need the room.
  const tall = Math.min((Math.min(width, Layout.maxContentWidth) - 2 * Spacing.xl) / 1.5, height * (small ? 0.2 : 0.28));
  const bar = (Math.min(width, Layout.maxContentWidth) - 2 * Spacing.xl - (COUNT - 1) * Spacing.opt6) / COUNT;
  const shown = WELCOME_SLIDES[at];

  return (
    <View
      style={styles.all}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={`${shown.title}. ${shown.text} ${shown.note}.`}
      accessibilityValue={{ text: `Slide ${at + 1} of ${COUNT}` }}
      accessibilityActions={[{ name: 'increment', label: 'Next' }, { name: 'decrement', label: 'Back' }]}
      onAccessibilityAction={({ nativeEvent }) => go(nativeEvent.actionName === 'decrement' ? -1 : 1)}
      onTouchStart={hold}
      onTouchEnd={letGo}
      onTouchCancel={letGo}
      {...swipe.panHandlers}
    >
      <View style={styles.bars}>
        {WELCOME_SLIDES.map((slide, i) => {
          const state = i < at ? 'done' : i === at ? 'now' : 'next';
          return <View key={slide.title} testID={`slide-bar:${state}`} style={[styles.bar, { width: bar }, state === 'done' && styles.full]} />;
        })}
        {/* One bar that goes from slide to slide: React Native stops a timer when what shows it leaves the page. */}
        <View testID="slide-timer" style={[styles.timer, { width: bar, left: at * (bar + Spacing.opt6) }]}>
          <Animated.View style={[styles.fill, { transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-bar, 0] }) }] }]} />
        </View>
      </View>

      {/* Scrolls on a small phone or with large text. */}
      <ScrollView contentContainerStyle={styles.scroll} alwaysBounceVertical={false} showsVerticalScrollIndicator={false}>
        {across('slide-art', (slide, i) => (
          <Animated.View testID="slide-picture" style={[styles.picture, { height: tall, width: tall * 1.5, transform: [{ scale: places[i].scale }] }]}>
            <View style={[styles.halo, { width: tall, height: tall, borderRadius: tall / 2 }]} />
            <View style={styles.image}><SlidePicture picture={slide.picture} /></View>
          </Animated.View>
        ))}
        {across('slide-title', (slide) => <Text style={[styles.title, small && styles.titleSmall]}>{slide.title}</Text>)}
        {across('slide-text', (slide) => <Text style={[styles.text, small && styles.textSmall]}>{slide.text}</Text>)}
        {across('slide-note', (slide) => {
          const Icon = NOTE_ICON[slide.picture];
          return (
            <View style={styles.note}>
              <Icon size={16} color={Colors.brandAccent} weight="fill" />
              <Text style={styles.noteText}>{slide.note}</Text>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  all: { flex: 1, overflow: 'hidden' },
  bars: { flexDirection: 'row', alignSelf: 'center', gap: Spacing.opt6, marginTop: Spacing.md },
  bar: { height: 4, borderRadius: Radii.pill, backgroundColor: 'rgba(95, 77, 178, 0.18)' },
  full: { backgroundColor: Colors.brandAccent },
  timer: { position: 'absolute', top: 0, height: 4, borderRadius: Radii.pill, overflow: 'hidden' },
  fill: { ...StyleSheet.absoluteFillObject, borderRadius: Radii.pill, backgroundColor: Colors.brandAccent },
  scroll: { flexGrow: 1, justifyContent: 'center', paddingVertical: Spacing.md },
  row: { flexDirection: 'row' },
  part: { alignItems: 'center', paddingHorizontal: Spacing.base },
  picture: { alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute', backgroundColor: 'rgba(255, 255, 255, 0.6)' },
  image: { width: '100%', height: '100%' },
  title: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.5,
    color: Colors.navy,
    textAlign: 'center',
    maxWidth: 320,
    marginTop: Spacing.lg,
  },
  titleSmall: { fontSize: 24, lineHeight: 30, maxWidth: 288, marginTop: Spacing.sm },
  text: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    lineHeight: 22,
    color: Colors.text.primary,
    textAlign: 'center',
    marginTop: Spacing.sm,
    maxWidth: 320,
  },
  textSmall: { fontSize: 13, lineHeight: 20, maxWidth: 288 },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.opt6,
    marginTop: Spacing.md,
    paddingVertical: Spacing.opt6,
    paddingHorizontal: Spacing.opt14,
    borderRadius: Radii.pill,
    backgroundColor: Colors.surface.card,
  },
  noteText: { flexShrink: 1, fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 18, color: Colors.indigoSemantic.fg },
});
