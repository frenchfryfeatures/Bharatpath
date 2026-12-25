/**
 * The student's own picture, filling the screen, with room for glass on top.
 * Used to set up and during the interview, so nothing jumps between the two.
 */
import React from 'react';
import { AppState, Linking, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { VideoCameraSlash } from 'phosphor-react-native';
import { GlassBrand } from './GlassBrand';
import { Glass, GlassPanel } from './GlassPanel';
import { GlassButton } from './GlassButton';
import { PICTURE_RATE } from '@/utils/interviewTake';

export function CameraStage({ cameraRef, recording, onBack, onUseAudio, children }: {
  cameraRef: React.RefObject<CameraView | null>;
  /** The camera records answers itself, with their sound. An iPhone attaches the
   * microphone when `muted` ends, so that is done well before the first one. */
  recording?: { muted: boolean; onReady: () => void; onLost: () => void };
  /** The way out while there is no camera. Setting up goes back. An interview
   * already paid for and started carries on with audio, and only then. */
  onBack?: () => void;
  onUseAudio?: () => void;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const [permission, ask, look] = useCameraPermissions();
  const [failed, setFailed] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const allowed = permission?.granted === true;

  // Allowed in Settings: nobody tells the app, so look again on the way back.
  React.useEffect(() => {
    if (allowed) return;
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') void look().catch(() => undefined);
    });
    return () => app.remove();
  }, [allowed, look]);

  return (
    <View style={styles.stage}>
      <StatusBar style="light" />
      {allowed && !failed ? (
        <CameraView
          key={attempt}
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          facing="front"
          animateShutter={false}
          {...(recording
            ? { mode: 'video' as const, mute: recording.muted, videoQuality: '720p' as const, videoBitrate: PICTURE_RATE, onCameraReady: recording.onReady }
            // Sharp enough full screen, light enough for a cheap phone.
            : { mode: 'picture' as const, mute: true, pictureSize: '1280x720' })}
          onMountError={() => {
            setFailed(true);
            recording?.onLost();
          }}
        />
      ) : null}
      {/* The edges fall into shadow, so the glass sits in the picture. */}
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(6, 8, 14, 0.55)', 'rgba(6, 8, 14, 0)', 'rgba(6, 8, 14, 0)', 'rgba(6, 8, 14, 0.60)']}
        locations={[0, 0.3, 0.6, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View style={[styles.over, { paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 14) }]}>
        {!permission ? null : allowed && !failed ? children : (
          <>
            <GlassBrand />
            <View style={styles.blocked}>
              <GlassPanel style={styles.card}>
                <VideoCameraSlash size={34} color={Glass.text} weight="fill" />
                <Text style={styles.title}>{failed ? 'The camera did not start' : 'Camera access is off'}</Text>
                <Text style={styles.body}>
                  {failed
                    ? 'Close any other app that is using the camera, then try again.'
                    : 'A video interview needs your front camera. Allow it to carry on.'}
                  {onUseAudio ? ' If it cannot be fixed, you can carry on with your voice only.' : null}
                </Text>
                <GlassButton
                  style={styles.action}
                  label={failed ? 'Try again' : permission.canAskAgain ? 'Allow camera' : 'Open settings'}
                  onPress={() => {
                    if (failed) {
                      setFailed(false);
                      setAttempt((n) => n + 1);
                    } else if (permission.canAskAgain) void ask();
                    else void Linking.openSettings();
                  }}
                />
                {onBack ? <GlassButton style={styles.action} quiet label="Go back" onPress={onBack} /> : null}
                {onUseAudio ? <GlassButton style={styles.action} quiet label="Continue with audio" onPress={onUseAudio} /> : null}
              </GlassPanel>
            </View>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, backgroundColor: '#06080E' },
  over: { flex: 1, paddingHorizontal: 14, gap: 12 },
  blocked: { flex: 1, justifyContent: 'center' },
  card: { padding: 24, gap: 12, alignItems: 'center' },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 20, lineHeight: 26, color: Glass.text, textAlign: 'center' },
  body: { fontFamily: 'GeneralSans-Regular', fontSize: 15, lineHeight: 22, color: Glass.quiet, textAlign: 'center' },
  action: { alignSelf: 'stretch' },
});
