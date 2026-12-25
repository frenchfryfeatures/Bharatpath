/**
 * What the camera showed in a video interview: what was seen, why it matters
 * and what to do, area by area. The words are the server's. There is no number
 * and no picture: they are gone by the time this is read. A student is told of
 * a recording, never of photos (the client, 2026-12-24).
 */
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import type { OnCamera } from '@/services/api/interview';
import { Radii } from '@/theme/tokens';
import { LevelBadge } from './LevelBadge';

const NOTHING_TO_SHOW = {
  PENDING: 'Your camera recording is being reviewed. This part appears here in a few minutes.',
  NOT_ENOUGH: 'The camera did not see you clearly enough to say anything fair about how you came across.',
  FAILED: 'The camera recording could not be reviewed, so there is no camera feedback this time. It has been deleted.',
  REMOVED: 'You carried on with audio only, so the camera recording and what it showed were deleted.',
} as const;

export function OnCameraReport({ camera }: { camera: OnCamera }) {
  return (
    <>
      <Text style={styles.heading} accessibilityRole="header">On camera</Text>
      {camera.status !== 'READY' ? (
        <View style={[styles.card, styles.message]}>
          {camera.status === 'PENDING' ? <ActivityIndicator color="#5F4DB2" /> : null}
          <Text style={[styles.body, styles.flex]}>{NOTHING_TO_SHOW[camera.status]}</Text>
        </View>
      ) : (
        <>
          {camera.simulated ? <Text style={styles.body}>Demo feedback uses simulated observations. It does not assess your actual recording.</Text> : null}
          {camera.top_fix ? (
            <View style={styles.first}>
              <Text style={styles.firstTitle}>Change this first</Text>
              <Text style={styles.firstBody}>{camera.top_fix}</Text>
            </View>
          ) : null}
          <View style={styles.card}>
            {camera.areas.map((area, i) => (
              <View key={area.code} style={[styles.area, i > 0 && styles.divider]}>
                <View style={styles.areaTop}>
                  <Text style={styles.areaTitle}>{area.label}</Text>
                  {area.level ? <LevelBadge level={area.level} /> : null}
                </View>
                <Text style={styles.body}>{area.evidence ?? (area.level ? 'Camera review' : 'Not seen clearly enough to say.')}</Text>
                {area.issues.map((issue) => (
                    <View key={issue.code} style={styles.issue}>
                      <Text style={styles.seen}>{issue.seen}</Text>
                      {issue.frequency ? <Text style={styles.quiet}>{issue.frequency}</Text> : null}
                      {issue.example ? <Text style={styles.example}>Seen on camera: {issue.example}</Text> : null}
                      <Text style={styles.body}>{issue.why}</Text>
                      <Text style={styles.fix}>{issue.fix}</Text>
                    </View>
                  ))}
                {area.practice ? <View style={styles.issue}>
                  <Text style={styles.firstPractice}>Try this next</Text>
                  <Text style={styles.body}>{area.practice}</Text>
                </View> : null}
              </View>
            ))}
          </View>
          {camera.noticed.length > 0 ? (
            <View style={[styles.card, styles.noticed]}>
              <Text style={styles.areaTitle}>Also noticed</Text>
              {camera.noticed.map((item) => <Text key={item.code} style={styles.body}>{item.text}</Text>)}
              <Text style={styles.quiet}>
                A real interviewer would ask about this. Only you see it, and it changes nothing else.
              </Text>
            </View>
          ) : null}
          <Text style={styles.quiet}>The camera recording has been deleted.</Text>
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  heading: { marginTop: 10, fontFamily: 'GeneralSans-Semibold', fontSize: 20, lineHeight: 26, color: '#0A1931' },
  card: { borderWidth: 1, borderColor: '#E7E0D4', borderRadius: Radii.card, paddingHorizontal: 16, backgroundColor: '#FFFFFF' },
  message: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16 },
  first: { padding: 18, gap: 6, borderRadius: Radii.card, backgroundColor: '#0A1931' },
  firstPractice: { fontFamily: 'GeneralSans-Semibold', color: '#4A3E8F', fontSize: 14 },
  firstTitle: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 18, color: '#C9BEFF' },
  firstBody: { fontFamily: 'GeneralSans-Semibold', fontSize: 17, lineHeight: 24, color: '#FFFFFF' },
  area: { paddingVertical: 16, gap: 10 },
  divider: { borderTopWidth: 1, borderTopColor: '#F0EBDF' },
  areaTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  areaTitle: { flexShrink: 1, fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 21, color: '#0A1931' },
  issue: { gap: 6 },
  seen: { fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: '#0A1931' },
  example: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 19, color: '#5F6B80' },
  body: { fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 20, color: '#3A4761' },
  fix: { fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: '#4A3E8F' },
  noticed: { paddingVertical: 16, gap: 8 },
  quiet: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 18, color: '#5F6B80' },
});
