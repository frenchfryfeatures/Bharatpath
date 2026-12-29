/**
 * After "Check your details" (2026-12-29): the resume as it will look, and what
 * our AI says about it. Only to read: nothing is edited, asked for again or
 * downloaded here, and nothing on it may stop somebody going on.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, X } from 'phosphor-react-native';
import { PrimaryButton } from '@/components/buttons/PrimaryButton';
import { AppModal } from '@/components/layout/AppModal';
import { ZoomableResumePages } from '@/components/resume-builder/ZoomableResumePages';
import { getResumeDraft, previewResumeDraft, requestResumePoints, type ResumePreviewResponse } from '@/services/api/resumeBuilder';
import { logger } from '@/utils/logger';
import { Colors, Radii } from '@/theme/tokens';

/** The layout every new resume starts in. It is never named here. */
const LAYOUT = 'classic';
/** A4, until a page says otherwise. */
const PAGE = 210 / 297;

export function ResumeCommentsScreen({ onBack, onContinue, onNothing }: {
  onBack: () => void;
  onContinue: () => void;
  /** A file used as it is: there is no resume of ours to draw or to comment on. */
  onNothing: () => void;
}) {
  const [resume, setResume] = useState<ResumePreviewResponse | null>(null);
  const [lost, setLost] = useState(false);
  // Null while they are being written.
  const [comments, setComments] = useState<string[] | null>(null);
  const [open, setOpen] = useState(false);
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const nothing = useRef(onNothing);
  nothing.current = onNothing;

  const draw = useCallback(async () => {
    setLost(false);
    try {
      const { content } = await getResumeDraft();
      if (!here.current) return;
      if (!content.experience?.length && !content.projects?.length && !content.education?.length && !content.skills?.length) { nothing.current(); return; }
      const drawn = await previewResumeDraft(LAYOUT, content);
      if (here.current) setResume(drawn);
    } catch (error) {
      logger.warn('ResumeComments', 'The resume could not be drawn', error);
      if (here.current) setLost(true);
    }
  }, []);
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void draw();
    // The ones an upload brought are given back as they are, unless something was changed since.
    void requestResumePoints()
      .then(({ status, points }) => (status === 'READY' ? points.map((point) => point.advice) : []), () => [])
      .then((found) => { if (here.current) setComments(found); });
  }, [draw]);

  const mime = resume?.mime ?? 'image/png';
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <View style={styles.top}>
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Go back" style={styles.round}><ArrowLeft size={20} color={Colors.navy} /></Pressable>
        <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={styles.title}>Your resume</Text>
      </View>
      <ScrollView style={styles.fill} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.comments}>
          <Text accessibilityRole="header" style={styles.heading}>AI comments</Text>
          {comments === null ? (
            <View accessibilityLiveRegion="polite" style={styles.row}>
              <ActivityIndicator color={Colors.brandAccent} />
              <Text style={styles.comment}>Reading your resume.</Text>
            </View>
          ) : comments.length ? comments.map((comment, index) => (
            <View key={comment} style={styles.row}>
              <Text style={styles.number}>{index + 1}</Text>
              <Text style={styles.comment}>{comment}</Text>
            </View>
          )) : <Text style={styles.hint}>There are no comments right now. You can go on.</Text>}
        </View>

        {resume ? resume.pages.map((page, index) => (
          <Pressable key={index} onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`Your resume, page ${index + 1} of ${resume.page_count}. Tap to make it bigger`}>
            <Image source={{ uri: `data:${mime};base64,${page}` }} resizeMode="contain" style={styles.page} />
          </Pressable>
        )) : (
          <View style={[styles.page, styles.empty]}>
            {lost ? <>
              <Text style={styles.hint}>Your resume could not be shown. It is saved.</Text>
              <Pressable accessibilityRole="button" onPress={() => void draw()} hitSlop={10}><Text style={styles.link}>Try again</Text></Pressable>
            </> : <ActivityIndicator accessibilityLabel="Opening your resume" color={Colors.brandAccent} size="large" />}
          </View>
        )}
      </ScrollView>
      <View style={styles.footer}><PrimaryButton slim label="Continue" onPress={onContinue} /></View>

      <AppModal visible={open && Boolean(resume)} animationType="slide" onRequestClose={() => setOpen(false)}>
        <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
          <View style={styles.top}>
            <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>Your resume</Text>
            <Pressable onPress={() => setOpen(false)} accessibilityRole="button" accessibilityLabel="Close" style={styles.round}><X size={20} color={Colors.navy} /></Pressable>
          </View>
          {resume && <ZoomableResumePages pages={resume.pages} mime={mime} />}
        </SafeAreaView>
      </AppModal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.offWhite },
  fill: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: Colors.surface.hairline },
  round: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: Colors.surface.border, backgroundColor: Colors.surface.card, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, minWidth: 0, fontFamily: 'GeneralSans-Semibold', fontSize: 24, lineHeight: 30, letterSpacing: -0.3, color: Colors.navy },
  content: { width: '100%', maxWidth: 600, alignSelf: 'center', padding: 20, gap: 20 },
  comments: { gap: 12, padding: 16, borderRadius: Radii.card, backgroundColor: Colors.indigoSemantic.bg },
  heading: { fontFamily: 'GeneralSans-Semibold', fontSize: 18, lineHeight: 25, color: Colors.navy },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  number: { width: 24, height: 24, borderRadius: 12, overflow: 'hidden', textAlign: 'center', fontFamily: 'GeneralSans-Bold', fontSize: 13, lineHeight: 24, color: '#FFFFFF', backgroundColor: Colors.brandAccent },
  comment: { flex: 1, minWidth: 0, fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 21, color: Colors.navy },
  page: { width: '100%', aspectRatio: PAGE, borderWidth: 1, borderColor: Colors.surface.border, backgroundColor: '#FFFFFF' },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 10, padding: 20 },
  link: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 20, color: Colors.brandAccent },
  hint: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 19, color: Colors.text.muted },
  footer: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 20, borderTopWidth: 1, borderTopColor: Colors.surface.hairline, backgroundColor: Colors.offWhite },
});
