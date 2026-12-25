import React, { useEffect, useState, useRef } from 'react';
import { View, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { Text } from '@/components/AppText';
import { Play, Pause, SpeakerHigh, ArrowClockwise } from 'phosphor-react-native';
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio';
import { getInterviewQuestionAudio } from '@/services/api/interview';
import { Radii } from '@/theme/tokens';

interface QuestionAudioPlayerProps {
  sessionId: string;
  index: number;
  /** Off once an answer was recorded: the question is not read out over the review. */
  autoPlay?: boolean;
  /** On the black glass of a video interview: one button to hear it again. */
  glass?: boolean;
  /** Where the voice comes from, when it is not a mock interview's. */
  load?: (id: string, index: number) => Promise<{ url: string } | null>;
  /** The camera is using the microphone, so the phone's sound settings are left
   * alone: changing them would record the next answer without sound. */
  keepMicrophone?: boolean;
}

const clock = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

export function QuestionAudioPlayer({
  sessionId,
  index,
  autoPlay = true,
  glass = false,
  load = getInterviewQuestionAudio,
  keepMicrophone = false,
}: QuestionAudioPlayerProps) {
  const toLoudspeaker = async () => {
    if (!keepMicrophone) await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
  };
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [blocked, setBlocked] = useState(false);
  const [trackWidth, setTrackWidth] = useState(0);

  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);
  const hasAttemptedAutoplay = useRef(false);

  useEffect(() => {
    let cancelled = false;
    hasAttemptedAutoplay.current = false;
    setLoading(true);
    setAudioUrl(null);
    setBlocked(false);

    (async () => {
      try {
        const res = await load(sessionId, index);
        if (cancelled || !res) return;
        setAudioUrl(res.url);

        // Configure audio mode for playback through loudspeaker
        await toLoudspeaker();
        if (cancelled) return;

        player.replace({ uri: res.url });
        if (!autoPlay) return;

        // Autoplay question audio
        try {
          player.play();
          hasAttemptedAutoplay.current = true;
        } catch {
          setBlocked(true);
        }
      } catch (err) {
        // The written prompt remains usable if an unexpected audio error occurs.
        console.log('[QuestionAudio] Audio unavailable for question', index, err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      try {
        player.pause();
        player.seekTo(0);
      } catch {
        // Cleanup
      }
    };
  }, [index, sessionId]);

  if (loading && !glass) {
    return (
      <View style={styles.loadingRow}>
        <ActivityIndicator size="small" color="#5F4DB2" />
        <Text style={styles.loadingText}>Loading interviewer audio…</Text>
      </View>
    );
  }

  if (glass && loading) {
    return (
      <View style={styles.glassBtn} accessible accessibilityLabel="Loading the interviewer's voice">
        <ActivityIndicator size="small" color="#FFFFFF" />
      </View>
    );
  }

  if (!audioUrl) {
    return null;
  }

  const durationSec = Number.isFinite(status.duration) && status.duration > 0 ? status.duration : 0;
  const currentSec = Math.min(status.currentTime || 0, durationSec);
  const progressPercent = durationSec > 0 ? Math.min(100, (currentSec / durationSec) * 100) : 0;

  const togglePlayback = async () => {
    try {
      if (status.playing) {
        player.pause();
      } else {
        await toLoudspeaker();
        if (currentSec >= durationSec && durationSec > 0) {
          await player.seekTo(0);
        }
        player.play();
        setBlocked(false);
      }
    } catch (err) {
      console.warn('[QuestionAudio] toggle error:', err);
    }
  };

  const handleSeek = async (evt: { nativeEvent: { locationX: number } }) => {
    if (!trackWidth || durationSec <= 0) return;
    const clickX = Math.max(0, Math.min(evt.nativeEvent.locationX, trackWidth));
    const targetSeconds = (clickX / trackWidth) * durationSec;
    try {
      await player.seekTo(targetSeconds);
    } catch (err) {
      console.warn('[QuestionAudio] seek error:', err);
    }
  };

  const handleReplay = async () => {
    try {
      await toLoudspeaker();
      await player.seekTo(0);
      player.play();
      setBlocked(false);
    } catch (err) {
      console.warn('[QuestionAudio] replay error:', err);
    }
  };

  if (glass) {
    return (
      <Pressable
        onPress={status.playing ? togglePlayback : handleReplay}
        style={({ pressed }) => [styles.glassBtn, status.playing && styles.glassBtnOn, pressed && styles.btnPressed]}
        accessibilityRole="button"
        accessibilityLabel={status.playing ? 'Pause question audio' : 'Hear the question again'}
        hitSlop={6}
      >
        {status.playing ? (
          <Pause size={18} color="#0A1931" weight="fill" />
        ) : (
          <SpeakerHigh size={18} color="#FFFFFF" weight="fill" />
        )}
      </Pressable>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.playerCard}>
        {/* Play/Pause Button */}
        <Pressable
          onPress={togglePlayback}
          style={({ pressed }) => [styles.playBtn, pressed && styles.btnPressed]}
          accessibilityRole="button"
          accessibilityLabel={status.playing ? 'Pause question audio' : 'Play question audio'}
        >
          {status.playing ? (
            <Pause size={18} color="#FFFFFF" weight="fill" />
          ) : (
            <Play size={18} color="#FFFFFF" weight="fill" style={{ marginLeft: 2 }} />
          )}
        </Pressable>

        {/* Center column: Title on top, Scrubber in middle, Timer on bottom */}
        <View style={styles.centerCol}>
          <View style={styles.titleRow}>
            <SpeakerHigh size={14} color="#5F4DB2" weight="fill" />
            <Text style={styles.headerLabel}>Interviewer audio</Text>
          </View>

          <Pressable
            accessible={false}
            style={styles.trackContainer}
            onPress={handleSeek}
            onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
          >
            <View style={styles.trackBackground}>
              <View style={[styles.trackFill, { width: `${progressPercent}%` }]} />
            </View>
          </Pressable>

          <View style={styles.timerRow}>
            <Text style={styles.timeText}>
              {durationSec > 0 ? `${clock(currentSec)} / ${clock(durationSec)}` : status.playing ? 'Playing…' : '0:00'}
            </Text>
          </View>
        </View>

        {/* Replay action with clear separation and breathing room */}
        <View style={styles.replayWrapper}>
          <Pressable
            onPress={handleReplay}
            style={({ pressed }) => [styles.replayBtn, pressed && styles.btnPressed]}
            accessibilityRole="button"
            accessibilityLabel="Replay question"
            hitSlop={8}
          >
            <ArrowClockwise size={16} color="#5F4DB2" weight="bold" />
          </Pressable>
        </View>
      </View>

      {blocked && (
        <View style={styles.noticeRow}>
          <SpeakerHigh size={13} color="#5F6B80" />
          <Text style={styles.noticeText}>
            Audio ready. Tap play to hear the AI interviewer ask the question.
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  glassBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  glassBtnOn: {
    backgroundColor: '#FFFFFF',
  },
  container: {
    marginTop: 12,
    marginBottom: 6,
    width: '100%',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    marginBottom: 6,
    paddingVertical: 6,
  },
  loadingText: {
    fontSize: 12,
    color: '#5F6B80',
    fontWeight: '500',
  },
  playerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F7F4EC',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: Radii.tile,
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 12,
  },
  playBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#5F4DB2',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#5F4DB2',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 2,
  },
  centerCol: {
    flex: 1,
    gap: 5,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0A1931',
  },
  trackContainer: {
    height: 14,
    justifyContent: 'center',
  },
  trackBackground: {
    height: 5,
    backgroundColor: '#E5DFD4',
    borderRadius: 3,
    overflow: 'hidden',
  },
  trackFill: {
    height: '100%',
    backgroundColor: '#5F4DB2',
    borderRadius: 3,
  },
  timerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  timeText: {
    fontSize: 11,
    fontFamily: 'SpaceMono-Bold',
    color: '#5F6B80',
  },
  replayWrapper: {
    paddingLeft: 4,
    borderLeftWidth: 1,
    borderLeftColor: 'rgba(231, 224, 212, 0.8)',
  },
  replayBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(95, 77, 178, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
  btnPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.94 }],
  },
  noticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
    paddingHorizontal: 4,
  },
  noticeText: {
    fontSize: 12,
    color: '#5F6B80',
    fontWeight: '500',
  },
});
