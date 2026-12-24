import React, { useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Eye, ChatCircleText, Target } from 'phosphor-react-native';
import { Colors, Radii, Spacing } from '@/theme/tokens';
import { OffersCheckbox, keepOffers } from '@/components/notifications/OffersCheckbox';
import {
  setPhoneDisabled,
  enablePushNotifications,
  getDeviceNotificationStatus,
  isExpoGo,
} from '@/services/notifications/device';

export interface NotificationPermissionScreenProps {
  onAllow?: () => void;
  onNotNow?: () => void;
}

export function NotificationPermissionScreen({
  onAllow,
  onNotNow,
}: NotificationPermissionScreenProps) {
  const [isRequesting, setIsRequesting] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [offers, setOffers] = useState(false);

  const finish = async () => {
    if (offers) await keepOffers();
    onAllow?.();
  };

  const handleAllow = async () => {
    setIsRequesting(true);
    setPermissionError(null);
    setShowSettings(false);

    try {
      const result = await enablePushNotifications();

      if (result.status === 'unsupported') {
        // Not a failure the candidate can act on, so the choice is still
        // saved and onboarding continues.
        await finish();
        return;
      }

      if (result.status === 'denied') {
        // Not kept as "off on this phone": the phone already says no, and
        // allowing alerts later in its own settings has to work.
        setShowSettings(!result.canAskAgain);
        setPermissionError(
          result.canAskAgain
            ? 'Notifications were not allowed. You can try again or choose Not now.'
            : 'Notifications are blocked in your device settings. Open settings to allow them.'
        );
        return;
      }

      await finish();
    } catch (error) {
      console.warn('[Notification permission]', error);
      // If the device has already granted notification permission at OS level,
      // do not trap onboarding because a background server sync had an issue.
      try {
        const current = await getDeviceNotificationStatus();
        if (current.status === 'granted') {
          await finish();
          return;
        }
      } catch {}
      setPermissionError(
        'Permission was requested, but BharatPath could not save your preference. Please try again.'
      );
    } finally {
      setIsRequesting(false);
    }
  };

  const handleNotNow = async () => {
    setIsRequesting(true);
    try {
      // Only a phone that would show alerts is marked off. One that already
      // says no needs nothing from us, and can be allowed later in its settings.
      const phone = await getDeviceNotificationStatus();
      if (phone.status === 'granted') await setPhoneDisabled(true);
    } catch (error) {
      // Do not trap onboarding because a preference update could not be saved.
      console.warn('[Notification preference]', error);
    } finally {
      setIsRequesting(false);
      onNotNow?.();
    }
  };

  return (
    <View style={styles.root}>
      <StatusBar style="dark" animated />
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Header Title & Subtitle */}
          <View style={styles.headingSection}>
            <Text style={styles.title}>Can we message you?</Text>
            <Text style={styles.subtitle}>
              So you never miss the news that matters in your job search.
            </Text>
          </View>

          {/* 3 Notification Value Proposition Cards */}
          <View style={styles.cardsContainer}>
            {/* Card 1: Employer opened profile */}
            <View style={styles.card}>
              <Eye size={20} color="#5F4DB2" weight="duotone" />
              <Text style={styles.cardText}>
                Interview invitations and time changes
              </Text>
            </View>

            {/* Card 2: Application moved forward */}
            <View style={styles.card}>
              <ChatCircleText size={20} color={Colors.navy} weight="duotone" />
              <Text style={styles.cardText}>
                Shortlists and employer messages
              </Text>
            </View>

            {/* Card 3: Job match */}
            <View style={styles.card}>
              <Target size={20} color={Colors.navy} weight="duotone" />
              <Text style={styles.cardText}>
                Support replies and important account updates
              </Text>
            </View>
          </View>

          {/* Center 3D Bell Illustration */}
          <View style={styles.illustrationContainer}>
            <Image
              source={require('../../assets/icons/notify-bell.png')}
              style={styles.bellImage}
              resizeMode="contain"
            />
          </View>

          {/* Bottom Actions */}
          <View style={styles.bottomActions}>
            {isExpoGo && (
              <View style={styles.devNoteBox}>
                <Text style={styles.devNoteText}>
                  Running in Expo Go: permission can be granted, but a
                  server-sent notification only reaches the tray in a
                  development build.
                </Text>
              </View>
            )}

            <OffersCheckbox checked={offers} disabled={isRequesting} onChange={setOffers} />

            <Pressable
              style={({ pressed }) => [
                styles.allowButton,
                pressed && styles.buttonPressed,
              ]}
              onPress={handleAllow}
              disabled={isRequesting}
              accessibilityRole="button"
            >
              {isRequesting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.allowButtonText}>Allow notifications</Text>
              )}
            </Pressable>

            {permissionError && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{permissionError}</Text>
                {showSettings && Platform.OS !== 'web' && (
                  <Pressable onPress={() => Linking.openSettings()} accessibilityRole="button">
                    <Text style={styles.settingsText}>Open device settings</Text>
                  </Pressable>
                )}
              </View>
            )}

            <Pressable
              style={({ pressed }) => [
                styles.notNowButton,
                pressed && styles.buttonPressed,
              ]}
              onPress={handleNotNow}
              disabled={isRequesting}
              accessibilityRole="button"
            >
              <Text style={styles.notNowButtonText}>Not now</Text>
            </Pressable>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FFFCF7', // Matches brand offWhite canvas
  },
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: Spacing.lg, // 20px
    paddingTop: 14,
    paddingBottom: 10,
    justifyContent: 'space-between',
    gap: 10,
  },
  headingSection: {
    gap: 4,
  },
  title: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 26,
    lineHeight: 30,
    letterSpacing: -0.6,
    color: Colors.navy, // #0A1931
  },
  subtitle: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    lineHeight: 20,
    color: Colors.text.primary, // #3A4761
  },
  cardsContainer: {
    gap: 8,
    marginTop: 8,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  cardText: {
    flex: 1,
    fontFamily: 'GeneralSans-Medium',
    fontSize: 14,
    lineHeight: 19,
    color: Colors.navy, // #0A1931
  },
  illustrationContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 4,
    flex: 1,
    minHeight: 100,
  },
  bellImage: {
    width: '70%',
    height: 130,
    maxWidth: 200,
  },
  bottomActions: {
    gap: 6,
    marginTop: 4,
  },
  allowButton: {
    width: '100%',
    backgroundColor: '#5F4DB2',
    paddingVertical: 15,
    borderRadius: Radii.pill, // 999
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
  allowButtonText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    lineHeight: 20,
    color: '#FFFFFF',
  },
  notNowButton: {
    width: '100%',
    backgroundColor: 'transparent',
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notNowButtonText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 14,
    lineHeight: 20,
    color: Colors.text.primary, // #3A4761
  },
  devNoteBox: {
    backgroundColor: Colors.amber.bg,
    borderRadius: Radii.input,
    padding: 10,
  },
  devNoteText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 12,
    lineHeight: 17,
    color: Colors.amber.fg,
    textAlign: 'center',
  },
  errorBox: {
    backgroundColor: Colors.red.bg,
    borderRadius: Radii.input,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  errorText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: Colors.red.fg,
    textAlign: 'center',
  },
  settingsText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    lineHeight: 20,
    color: Colors.navy,
    textAlign: 'center',
    textDecorationLine: 'underline',
  },
});
