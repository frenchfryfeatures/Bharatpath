import { BrandColors } from "@/components/BrandWordmark";
import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Image, Pressable, Animated, Easing } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Colors } from '@/theme/tokens';

interface SplashScreenProps {
  onFinish?: () => void;
  autoPlay?: boolean;
}

export function SplashScreen({ onFinish, autoPlay = true }: SplashScreenProps) {
  // Animated values matching BharatPath R_26Aug2026.dc.html phase sequence
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const logoScale = useRef(new Animated.Value(0.82)).current;

  const wordmarkOpacity = useRef(new Animated.Value(0)).current;
  const wordmarkTranslateY = useRef(new Animated.Value(10)).current;

  const ruleOpacity = useRef(new Animated.Value(0)).current;
  const ruleWidth = useRef(new Animated.Value(0)).current;

  const taglineOpacity = useRef(new Animated.Value(0)).current;
  const taglineTranslateY = useRef(new Animated.Value(8)).current;

  const finishedRef = useRef(false);

  const finishCallback = () => {
    if (!finishedRef.current) {
      finishedRef.current = true;
      if (onFinish) {
        onFinish();
      }
    }
  };

  useEffect(() => {
    const easeOutCubic = Easing.bezier(0.16, 0.6, 0.15, 1);

    // Four short reveals followed by a hold add up to about three seconds.
    const animSequence = Animated.sequence([
      Animated.delay(60),

      // Phase 1: Logo fade + scale
      Animated.parallel([
        Animated.timing(logoOpacity, {
          toValue: 1,
          duration: 490,
          easing: Easing.ease,
          useNativeDriver: true,
        }),
        Animated.timing(logoScale, {
          toValue: 1,
          duration: 490,
          easing: easeOutCubic,
          useNativeDriver: true,
        }),
      ]),

      Animated.delay(80),

      // Phase 2: Wordmark fade + slide up
      Animated.parallel([
        Animated.timing(wordmarkOpacity, {
          toValue: 1,
          duration: 650,
          easing: Easing.ease,
          useNativeDriver: true,
        }),
        Animated.timing(wordmarkTranslateY, {
          toValue: 0,
          duration: 730,
          easing: easeOutCubic,
          useNativeDriver: true,
        }),
      ]),

      Animated.delay(90),

      // Phase 3: Saffron Rule expansion
      Animated.parallel([
        Animated.timing(ruleOpacity, {
          toValue: 1,
          duration: 220,
          easing: Easing.ease,
          useNativeDriver: false,
        }),
        Animated.timing(ruleWidth, {
          toValue: 44,
          duration: 350,
          easing: easeOutCubic,
          useNativeDriver: false,
        }),
      ]),

      Animated.delay(100),

      // Phase 4: Tagline fade + slide up
      Animated.parallel([
        Animated.timing(taglineOpacity, {
          toValue: 1,
          duration: 650,
          easing: Easing.ease,
          useNativeDriver: true,
        }),
        Animated.timing(taglineTranslateY, {
          toValue: 0,
          duration: 650,
          easing: Easing.ease,
          useNativeDriver: true,
        }),
      ]),

      // Hold the full logo and tagline briefly.
      Animated.delay(450),
    ]);

    animSequence.start(({ finished }) => {
      if (finished && autoPlay) {
        finishCallback();
      }
    });

    return () => {
      animSequence.stop();
    };
  }, []);

  const handleSkip = () => {
    finishCallback();
  };

  return (
    <Pressable style={styles.container} onPress={handleSkip}>
      <StatusBar style="dark" animated />
      <View style={styles.centerContent}>
        {/* Brand Group: Logo Mark + Wordmark in Vertical Stack */}
        <View style={styles.brandStack}>
          {/* Logo Mark */}
          <Animated.View
            style={[
              styles.logoContainer,
              {
                opacity: logoOpacity,
                transform: [{ scale: logoScale }],
              },
            ]}
          >
            <Image
              source={require('../../assets/icons/bharatpath-icon.png')}
              style={styles.logoImage}
              resizeMode="contain"
            />
          </Animated.View>

          {/* Shared navy-and-orange wordmark */}
          <Animated.View
            style={[
              styles.wordmarkWrapper,
              {
                opacity: wordmarkOpacity,
                transform: [{ translateY: wordmarkTranslateY }],
              },
            ]}
          >
            <Text style={styles.wordmarkText} numberOfLines={1}>
              <Text style={styles.wordmarkBharat}>Bharat</Text>
              <Text style={styles.wordmarkPath}>Path</Text>
            </Text>
          </Animated.View>
        </View>

        {/* Horizontal Saffron Rule (#FC8201) */}
        <Animated.View
          style={[
            styles.saffronRule,
            {
              opacity: ruleOpacity,
              width: ruleWidth,
            },
          ]}
        />

        {/* Tagline (#3A4761) */}
        <Animated.View
          style={{
            opacity: taglineOpacity,
            transform: [{ translateY: taglineTranslateY }],
          }}
        >
          <Text style={styles.taglineText}>Find your best fit</Text>
        </Animated.View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.offWhite, // #FFFCF7 (Warm cream background matching R_26Aug2026 design)
    justifyContent: 'center',
    alignItems: 'center',
  },
  centerContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandStack: {
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoContainer: {
    width: 88,
    height: 88,
    justifyContent: 'center',
    alignItems: 'center',
  },
  logoImage: {
    width: 88,
    height: 88,
  },
  wordmarkWrapper: {
    overflow: 'hidden',
    marginTop: 16,
  },
  wordmarkText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 30,
    lineHeight: 34,
    letterSpacing: -0.6, // -0.02em tracking
    textAlign: 'center',
  },
  wordmarkBharat: {
    color: BrandColors.navy,
  },
  wordmarkPath: {
    color: BrandColors.orange,
  },
  saffronRule: {
    height: 2,
    borderRadius: 2,
    backgroundColor: BrandColors.orange,
    marginTop: 22,
  },
  taglineText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 16,
    lineHeight: 22,
    letterSpacing: 0.64, // 0.04em tracking
    color: '#3A4761', // Charcoal Slate
    marginTop: 14,
    textAlign: 'center',
  },
});
