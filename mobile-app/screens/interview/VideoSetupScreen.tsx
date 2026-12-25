/**
 * Before a video interview (2026-12-23). The room comes straight after privacy.
 * Then only what is still needed: the device check, the boxes not ticked yet,
 * payment, and last a look at yourself in the frame. Payment is verified before
 * the camera opens.
 *
 * The consent text is the server's (`GET /video-consent`) and its version goes
 * back with the checkout and the start: new wording means agreeing again. No box
 * is ticked beforehand, and one ticked for an earlier interview is not shown
 * again (the client, 2026-12-24).
 *
 * While framing, pictures are looked at on the phone and deleted. None is sent.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { AGREEMENT_WORDS, allowInterviewEntry } from '@/utils/interviewPrivacy';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { useCameraPermissions, type CameraView } from 'expo-camera';
import {
  ArrowLeft,
  Check,
  Couch,
  Eye,
  FrameCorners,
  Image as Backdrop,
  Sun,
  TShirt,
  User,
  X,
  type Icon,
} from 'phosphor-react-native';
import { CameraFrame } from '@/components/interview/CameraFrame';
import { CameraStage } from '@/components/interview/CameraStage';
import { FramingPicture } from '@/components/interview/FramingPicture';
import { GlassBrand } from '@/components/interview/GlassBrand';
import { GlassButton } from '@/components/interview/GlassButton';
import { Glass, GlassPanel } from '@/components/interview/GlassPanel';
import { LanguagePicker } from '@/components/interview/LanguagePicker';
import { LiveChecks } from '@/components/interview/LiveChecks';
import { useLiveCamera, useLiveTipsSwitch } from '@/hooks/useLiveCamera';
import { useScreenRefresh } from '@/hooks/useScreenRefresh';
import { PaymentSheet } from '@/screens/subscription/PaymentSheet';
import { ApiError } from '@/services/api/client';
import { isSubscriptionRequiredError } from '@/services/api/courses';
import {
  agreeToInterview,
  checkoutInterviewSession,
  getInterviewOffer,
  getVideoConsent,
  interviewErrorMessage,
  startInterviewSession,
  type InterviewOffer,
  type VideoConsent,
} from '@/services/api/interview';
import { formatMinor, type CheckoutResponse } from '@/services/api/subscription';
import { Colors, Radii, Spacing } from '@/theme/tokens';
import { TIP_TEXT } from '@/utils/cameraChecks';
import type { InterviewLanguage } from '@/utils/interviewLanguages';

const READY: { icon: Icon; title: string; body: string }[] = [
  { icon: Sun, title: 'Light', body: 'Face a window or a lamp. With the light behind you, you are only an outline.' },
  { icon: Backdrop, title: 'Background', body: 'A plain wall or a tidy corner works best.' },
  { icon: FrameCorners, title: 'Framing', body: 'Prop the phone at eye level, about an arm away, with your face and shoulders in view.' },
  { icon: Couch, title: 'Posture', body: 'Sit upright on a chair, not on a bed or a sofa.' },
  { icon: Eye, title: 'Eye contact', body: 'Look at the camera as you speak. The question sits right beside it.' },
  { icon: TShirt, title: 'Clothes', body: 'Wear what you would wear to the real interview.' },
  { icon: User, title: 'Just you', body: 'Sit alone in a quiet room, and ask others not to walk in.' },
];

const SCORE_LINE = 'I understand this session won’t change my Bharatpath Score.';

type Step = 'ready' | 'agree' | 'frame';
/** What this student has to agree to, settled when the screen opens so no box vanishes on the way. */
type Asked = { terms: boolean; score: boolean };

export function VideoSetupScreen({ onBack }: { onBack: () => void }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [step, setStep] = useState<Step>('ready');
  const [offer, setOffer] = useState<InterviewOffer | null>(null);
  const [consent, setConsent] = useState<VideoConsent | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  // Gone to the device check from here.
  const checkingDevice = useRef(false);
  const [picked, setPicked] = useState<InterviewLanguage | null>(null);
  const [ticked, setTicked] = useState<string[]>([]);
  const [missing, setMissing] = useState(false);
  const [checkout, setCheckout] = useState<CheckoutResponse | null>(null);
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [planEnded, setPlanEnded] = useState(false);
  const [, askForCamera] = useCameraPermissions();
  const [tipsOn, setTipsOn] = useLiveTipsSwitch();

  const cameraRef = useRef<CameraView | null>(null);
  const live = useLiveCamera(cameraRef, {
    running: step === 'frame' && !checkout ? 'look' : null,
    // No picture is kept here.
    everyMs: 0,
    maxPhotos: 0,
    maxBytes: 0,
  });

  /** Says what went wrong, and whether only a plan can put it right. */
  const say = useCallback((caught: unknown, fallback: string) => {
    setPlanEnded(isSubscriptionRequiredError(caught));
    setError(interviewErrorMessage(caught, fallback));
  }, []);
  // Takes the place of a button that cannot work without a plan.
  const seePlans = error && planEnded ? () => router.push('/subscription') : null;

  const load = useCallback(async () => {
    setError(null);
    try {
      const [nextOffer, nextConsent] = await Promise.all([getInterviewOffer(), getVideoConsent()]);
      setOffer(nextOffer);
      setConsent(nextConsent);
      const said = nextOffer.agreements ?? {};
      const first: Asked = {
        terms: said.VIDEO_RECORDING !== nextConsent.version,
        score: nextOffer.requires_acknowledgement && !said.SCORE_NOTICE && !nextOffer.video_sessions_available,
      };
      setAsked((now) => now ?? first);
      if (checkingDevice.current && deviceReady(nextOffer)) {
        checkingDevice.current = false;
        if (first.terms || first.score) setStep('agree');
      }
    } catch (caught) {
      say(caught, 'Could not load the video interview.');
    }
  }, [say]);
  // Coming back from the device check reads its result.
  useScreenRefresh(load, { focusGapMs: 0 });
  useEffect(() => {
    void load();
  }, [load]);

  const paidFor = (offer?.video_sessions_available ?? 0) > 0;
  const language = picked ?? offer?.language;
  const boxes = [...(asked?.terms ? consent?.confirmations ?? [] : []), ...(asked?.score ? [SCORE_LINE] : [])];
  const agreed = Boolean(asked && consent) && boxes.every((line) => ticked.includes(line));
  const asks = Boolean(asked?.terms || asked?.score);
  // Told now or before. The server is never told so when the student was not.
  const scoreTold = Boolean(asked?.score || offer?.agreements?.SCORE_NOTICE);

  const toDeviceCheck = () => {
    checkingDevice.current = true;
    router.push('/device-check');
  };

  const goBack = () => {
    setError(null);
    if (step === 'frame') setStep(asks ? 'agree' : 'ready');
    else if (step === 'agree') setStep('ready');
    else onBack();
  };

  const proceed = async () => {
    if (busy || checkout) return;
    if (!offer || !consent || !asked) return void load();
    if (step === 'ready') {
      if (!deviceReady(offer)) return toDeviceCheck();
      if (asks) return setStep('agree');
    } else if (!agreed) {
      return setMissing(true);
    }
    if (!offer.video || offer.open_session_id) return;
    setBusy(true);
    setError(null);
    try {
      // Saved as the student goes ahead, and not shown again after this interview.
      if (step === 'agree' && asked.terms) await agreeToInterview('VIDEO_RECORDING', consent.version);
      if (step === 'agree' && asked.score) await agreeToInterview('SCORE_NOTICE', AGREEMENT_WORDS.SCORE_NOTICE);
      if (paidFor) {
        // Asked for here, with the reason read before. A refusal is explained on
        // the next page.
        await askForCamera().catch(() => undefined);
        await requestRecordingPermissionsAsync().catch(() => undefined);
        setStep('frame');
      } else if (checkingPayment) {
        await load();
      } else {
        setCheckout(await checkoutInterviewSession(scoreTold, { consentVersion: consent.version }));
      }
    } catch (caught) {
      await failed(caught, 'Could not go on. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const failed = async (caught: unknown, fallback: string) => {
    const code = caught instanceof ApiError ? caught.code : null;
    if (code === 'interview_device_check_required') return toDeviceCheck();
    if (code === 'interview_no_score_increase_unacknowledged') {
      setAsked((now) => ({ terms: false, ...now, score: true }));
      setStep('agree');
    } else if (code === 'interview_video_consent_required' || code === 'interview_agreement_changed') {
      setTicked([]);
      setAsked((now) => ({ score: false, ...now, terms: true }));
      setStep('agree');
      await load();
    }
    say(caught, fallback);
  };

  const start = async () => {
    if (!consent || !paidFor || !agreed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const session = await startInterviewSession({
        mode: 'VIDEO', consentVersion: consent.version, ...(language && { language }),
      });
      allowInterviewEntry(session.id);
      router.replace({ pathname: '/interview-session', params: { sessionId: session.id } });
    } catch (caught) {
      await failed(caught, 'Could not start the interview. Your payment is safe, so try again.');
      setBusy(false);
    }
  };

  const paid = async () => {
    setCheckout(null);
    setCheckingPayment(true);
    await load();
  };

  if (step === 'frame' && paidFor && agreed) {
    const { camera, problems, checks } = live.view;
    const seen = checks.some((check) => check.state === 'ok');
    const advice =
      camera === 'covered' ? 'Something is covering the camera.'
      : camera === 'off' ? 'Waiting for the camera.'
      : problems.length ? TIP_TEXT[problems[0]]
      : live.view.faceChecksUnavailable ? 'Live face checks unavailable. Centre your face and shoulders in the frame.'
      : seen ? 'You look ready. Leave the phone where it is.'
      : 'Sit so your face and shoulders are inside the corners.';
    return (
      <CameraStage cameraRef={cameraRef} onBack={goBack}>
        <View style={styles.frameTop}>
          <GlassBrand />
          <GlassPanel style={styles.advice} accessibilityLiveRegion="polite">
            <Text style={styles.adviceText}>{advice}</Text>
          </GlassPanel>
          <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back">
            <GlassPanel radius={22} style={styles.round}>
              <X size={18} color={Glass.text} weight="bold" />
            </GlassPanel>
          </Pressable>
        </View>
        <CameraFrame fix={camera !== 'on' || problems.length > 0} />
        <GlassPanel style={styles.dock}>
          <LiveChecks checks={checks} />
          <View style={styles.rule} />
          <View style={styles.tipsRow}>
            <View style={styles.flex}>
              <Text style={styles.tipsTitle}>Live tips</Text>
              {/* A short phone keeps that room for the picture. */}
              {height >= 720 ? <Text style={styles.tipsBody}>A short tip every minute or two while you answer.</Text> : null}
            </View>
            <Switch
              value={tipsOn}
              onValueChange={setTipsOn}
              accessibilityLabel="Live tips"
              trackColor={{ false: 'rgba(255,255,255,0.25)', true: '#7E6BD6' }}
              thumbColor="#FFFFFF"
              ios_backgroundColor="rgba(255,255,255,0.25)"
            />
          </View>
          {error ? <Text style={styles.glassError} accessibilityRole="alert">{error}</Text> : null}
          <GlassButton
            label={seePlans ? 'See membership plans' : 'Start interview'}
            busy={busy}
            onPress={seePlans ?? (() => void start())}
          />
          <Text style={styles.onPhone}>Preview checks stay on your device and are discarded.</Text>
        </GlassPanel>
      </CameraStage>
    );
  }

  // The last screen before the camera takes the payment and opens it.
  const last = step !== 'ready' || Boolean(offer && consent && asked && !asks && deviceReady(offer));
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safe}>
      <View style={styles.header}>
        <Pressable style={styles.back} onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back">
          <ArrowLeft size={18} color={Colors.navy} weight="bold" />
        </Pressable>
        <Text style={styles.headerTitle}>Video interview</Text>
      </View>

      <ScrollView key={step} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {step === 'ready' ? (
          <>
            <FramingPicture />
            <Text style={styles.title}>Get your room ready</Text>
            <Text style={styles.lead}>
              Six questions, up to 2 minutes each. You are recorded while you answer, and you see what an interviewer
              would notice.
            </Text>
            {language ? <LanguagePicker value={language} busy={busy} onChange={setPicked} /> : null}
            <View style={styles.list}>
              {READY.map(({ icon: ItemIcon, title, body }) => (
                <View key={title} style={styles.item}>
                  <ItemIcon size={24} color={Colors.purple} weight="duotone" />
                  <View style={styles.flex}>
                    <Text style={styles.itemTitle}>{title}</Text>
                    <Text style={styles.itemBody}>{body}</Text>
                  </View>
                </View>
              ))}
            </View>
          </>
        ) : (
          <>
            <Text style={styles.title}>{asked?.terms ? 'What you are agreeing to' : 'Before you pay'}</Text>
            {consent ? (
              <>
                <View style={styles.statements}>
                  {(asked?.terms ? consent.statements : [
                    'Mock interviews don’t change your Bharatpath Score. You still get the full feedback report.',
                  ]).map((line) => <Text key={line} style={styles.statement}>{line}</Text>)}
                </View>
                {boxes.map((line) => (
                  <Tick key={line} label={line} on={ticked.includes(line)} missing={missing && !ticked.includes(line)}
                    onPress={() => {
                      setTicked((now) => (now.includes(line) ? now.filter((x) => x !== line) : [...now, line]));
                      setMissing(false);
                    }} />
                ))}
              </>
            ) : error ? null : <ActivityIndicator size="large" color={Colors.purple} style={styles.loading} />}
          </>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, Spacing.md) }]}>
        {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
        {missing && !agreed ? (
          <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
            {boxes.length === 1 ? 'Tick the box to continue.' : 'Tick every box to continue.'}
          </Text>
        ) : null}
        {seePlans ? (
          <Primary label="See membership plans" onPress={seePlans} />
        ) : last ? (
          <>
            <Text style={styles.itemBody}>
              {paidFor ? 'Payment confirmed. You can now preview your camera.'
                : checkingPayment ? 'Waiting for payment confirmation. Do not pay again.'
                : 'Payment is required before the camera preview.'}
            </Text>
            {!paidFor && offer?.requires_acknowledgement && !asked?.score ? (
              <Text style={styles.itemBody}>This session won’t change your Bharatpath Score.</Text>
            ) : null}
            <Primary label={busy ? 'Please wait…' : paidFor ? 'Turn on the camera'
              : checkingPayment ? 'Check payment' : `Pay ${priceOf(offer)}to continue`} onPress={() => void proceed()} />
          </>
        ) : error && !offer ? (
          <Primary label="Try again" onPress={() => void load()} />
        ) : (
          <Primary label={asked ? 'I am ready' : 'Please wait…'} onPress={() => void proceed()} />
        )}
      </View>
        {checkout ? (
          <PaymentSheet
            checkout={checkout}
            planLabel="Single video interview"
            kind="interview"
            onPaid={() => void paid()}
            onClose={() => setCheckout(null)}
          />
        ) : null}
    </SafeAreaView>
  );
}

const deviceReady = (offer: InterviewOffer) => Boolean(offer.device_check_passed && offer.device_check_valid_until
  && Date.parse(offer.device_check_valid_until) > Date.now());

const priceOf = (offer: InterviewOffer | null) =>
  offer?.video?.price_minor != null ? `${formatMinor(offer.video.price_minor)} ` : '';

function Primary({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable style={({ pressed }) => [styles.primary, pressed && styles.pressed]} onPress={onPress} accessibilityRole="button">
      <Text style={styles.primaryText}>{label}</Text>
    </Pressable>
  );
}

function Tick({ label, on, missing, onPress }: {
  label: string;
  on: boolean;
  missing?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label}
      style={[styles.tick, on && styles.tickOn, missing && styles.tickMissing]}>
      <View style={[styles.box, on && styles.boxOn, missing && styles.boxMissing]}>
        {on ? <Check size={14} color="#FFFFFF" weight="bold" /> : null}
      </View>
      <Text style={styles.tickText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.offWhite },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: Spacing.base, paddingVertical: 10,
    borderBottomWidth: 1, borderBottomColor: Colors.surface.border,
  },
  back: {
    width: 44, height: 44, borderRadius: Radii.pill, alignItems: 'center', justifyContent: 'center',
    backgroundColor: Colors.surface.card, borderWidth: 1, borderColor: Colors.surface.border,
  },
  headerTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 16, color: Colors.navy },
  content: { padding: Spacing.base, paddingBottom: 28, gap: 14 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 25, lineHeight: 32, letterSpacing: -0.3, color: Colors.navy, marginTop: 6 },
  lead: { fontFamily: 'GeneralSans-Regular', fontSize: 15, lineHeight: 22, color: Colors.text.primary },
  list: { gap: 18, marginTop: 8 },
  item: { flexDirection: 'row', gap: 14 },
  itemTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 21, color: Colors.navy },
  itemBody: { fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 20, color: Colors.text.muted },
  statements: { gap: 12, marginBottom: 6 },
  statement: { fontFamily: 'GeneralSans-Regular', fontSize: 15, lineHeight: 22, color: Colors.text.primary },
  tick: {
    minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: Radii.tile,
    borderWidth: 1.5, borderColor: Colors.surface.border, backgroundColor: Colors.surface.card,
  },
  tickOn: { borderColor: Colors.purple },
  tickMissing: { borderColor: '#B42318' },
  tickText: { flex: 1, fontFamily: 'GeneralSans-Medium', fontSize: 15, lineHeight: 21, color: Colors.navy },
  box: {
    width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, borderColor: '#9AA2AF', backgroundColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center',
  },
  boxOn: { borderColor: Colors.purple, backgroundColor: Colors.purple },
  boxMissing: { borderColor: '#B42318' },
  loading: { marginTop: 48 },
  footer: {
    paddingHorizontal: Spacing.base, paddingTop: Spacing.md, gap: 4,
    backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: Colors.surface.border,
  },
  error: { fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: '#993A22', textAlign: 'center', marginBottom: 6 },
  primary: { minHeight: 52, borderRadius: Radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.purple },
  pressed: { opacity: 0.86 },
  primaryText: { fontFamily: 'GeneralSans-Semibold', fontSize: 16, color: '#FFFFFF' },
  frameTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  round: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  advice: { flex: 1, minHeight: 64, justifyContent: 'center', paddingHorizontal: 18, paddingVertical: 12 },
  adviceText: { fontFamily: 'GeneralSans-Semibold', fontSize: 16, lineHeight: 22, color: Glass.text },
  dock: { padding: 16, gap: 14 },
  rule: { height: StyleSheet.hairlineWidth * 2, backgroundColor: Glass.line },
  tipsRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tipsTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 20, color: Glass.text },
  tipsBody: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 18, color: Glass.quiet },
  glassError: { fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: Glass.amber },
  onPhone: { fontFamily: 'GeneralSans-Regular', fontSize: 12, lineHeight: 16, color: Glass.quiet, textAlign: 'center' },
});
