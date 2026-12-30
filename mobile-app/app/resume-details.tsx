/**
 * BharatPath - Resume Details Route
 * Displays all resume sections and details with full editing, new resume uploading,
 * and automated scoring recalculation flow.
 */
import { ScreenSkeleton } from '@/components/feedback/ScreenSkeleton';
import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import { Text } from '@/components/AppText';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useRouter } from 'expo-router';
import { ArrowLeft } from 'phosphor-react-native';
import * as DocumentPicker from 'expo-document-picker';
import { ReviewDetailsScreen } from '@/screens/onboarding/ReviewDetailsScreen';
import { ParsingScreen } from '@/screens/onboarding/ParsingScreen';
import { PasteTextModal } from '@/screens/onboarding/PasteTextModal';
import { ScoringScreen } from '@/screens/onboarding/ScoringScreen';
import { ScoreRevealScreen } from '@/screens/onboarding/ScoreRevealScreen';
import { SubscribeScreen } from '@/screens/subscription/SubscribeScreen';
import { UploadedFileMeta, ResumeIntakePayload } from '@/services/profile/resumeIntake';
import { AppAlert } from '@/components/feedback/AppAlert';
import { AppToast } from '@/components/feedback/AppToast';
import { AppModal as Modal } from '@/components/layout/AppModal';
import { ResumeBuilderScreen } from '@/screens/onboarding/ResumeBuilderScreen';
import {
  ResumeShortcuts,
} from '@/components/resume-details/ResumeDetailsCards';
import { useAuthContext } from '@/context/AuthContext';
import {
  listResumeVersions,
  getResumeVersionDetails,
  confirmResumeVersion,
  getResumeScoringWindow,
  ResumeVersionDetailResponse,
  ResumeVersionSummary,
  ResumeScoringWindow,
} from '@/services/api/resume';
import { lacks } from '@/services/profile/profileProgress';
import { getCareerFields,getResumeImport,describeFact,type ResumeImport,savePrimaryResume } from '@/services/api/career';
import { getResumeDraft, getResumeTemplates, type ResumeDraftResponse, type ResumeTemplateInfo } from '@/services/api/resumeBuilder';
import { draftChanges, type ComparedResume } from '@/services/profile/draftChanges';
import { describeChange, readyStructuredResume } from '@/services/profile/structuredResume';
import { ApiError } from '@/services/api/client';
import {
  hasDraftWaiting,
  nextScoringMessage,
  pickCurrentVersion,
  scoreUpdatesLine,
  scoringState,
} from '@/services/profile/resumeStatus';
import { getMyScore, CandidateScoreResponse } from '@/services/api/scoring';
import { getCandidateSubscription } from '@/services/api/subscription';
import { resumeFileError } from '@/services/profile/resumeFile';

type Step = 'review' | 'parsing' | 'scoring' | 'score-reveal' | 'subscribe';

export default function ResumeDetailsRoute() {
  const router = useRouter();
  const { session, candidateFullName, updateCandidateScore, setCandidateScore, candidateScore: authScore, refreshScore } = useAuthContext();

  const [step, setStep] = useState<Step>('review');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [versionId, setVersionId] = useState<string | undefined>();
  const [versionDetails, setVersionDetails] = useState<ResumeVersionDetailResponse | null>(null);

  // Upload/Parse state
  const [fileMeta, setFileMeta] = useState<UploadedFileMeta | undefined>();
  const [intakePayload, setIntakePayload] = useState<ResumeIntakePayload | undefined>();
  const [parsingAttempt, setParsingAttempt] = useState(0);
  const [pasteOpen, setPasteOpen] = useState(false);

  // Subscription state
  const [hasSubscription, setHasSubscription] = useState<boolean | null>(null);
  const [pendingPostSubscribeAction, setPendingPostSubscribeAction] = useState<'scoring' | 'upload' | null>(null);

  const verifySubscription = async (): Promise<boolean> => {
    try {
      const sub = await getCandidateSubscription();
      const active = !!sub?.has_access;
      setHasSubscription(active);
      return active;
    } catch (err: any) {
      if (err?.status === 402 || err?.code === 'subscription_required') {
        setHasSubscription(false);
        return false;
      }
      return false;
    }
  };

  // What sits around the resume: other versions, history, a waiting draft
  // and the wait between two score updates.
  const [versions, setVersions] = useState<ResumeVersionSummary[]>([]);

  const [draft, setDraft] = useState<ResumeDraftResponse | null>(null);
  /** The resume on the profile, as the draft is compared with it: null when
   *  its details were never read, absent when there is none. */
  const [compareWith, setCompareWith] = useState<ComparedResume | null | undefined>(undefined);
  const [templates, setTemplates] = useState<ResumeTemplateInfo[]>([]);
  const [scoringWindow, setScoringWindow] = useState<ResumeScoringWindow | null>(null);
  const [scoringFailed, setScoringFailed] = useState(false);

  const [builderOpen, setBuilderOpen] = useState(false);
  /** A resume whose confirm is waiting for a subscription. */
  const pendingConfirmRef = React.useRef<string | null>(null);

  const refreshScoringWindow = useCallback(async () => {
    const latest = await getResumeScoringWindow();
    setScoringWindow(latest);
    setScoringFailed(false);
    return latest;
  }, []);

  // Each part is optional: one failing must not hide the resume.
  const refreshOverview = useCallback(async () => {
    const [versionList, draftResult, templateList] = await Promise.allSettled([
      listResumeVersions(),
      getResumeDraft(),
      getResumeTemplates(),
      refreshScoringWindow().catch(() => setScoringFailed(true)),
    ]);
    if (versionList.status === 'fulfilled') setVersions(versionList.value);

    // Compare the draft with the primary resume independently of its score.
    const onProfile = versionList.status === 'fulfilled' ? versionList.value.find((version) => version.current) : undefined;
    let compared: ComparedResume | null | undefined;
    if (onProfile) {
      try {
        const details = await getResumeVersionDetails(onProfile.resume_version_id);
        const content = readyStructuredResume(details);
        compared = content ? { content, source: details.source, extractor: details.parsed.extractor } : null;
      } catch {
        compared = undefined;
      }
    }
    // Set together, so the draft is never announced before it has been compared.
    if (templateList.status === 'fulfilled') setTemplates(templateList.value.templates);
    if (draftResult.status === 'fulfilled') setDraft(draftResult.value);
    setCompareWith(compared);
  }, [refreshScoringWindow]);

  // Score recalculation state
  const [candidateScore, setLocalCandidateScore] = useState<CandidateScoreResponse | null>(authScore || null);
  const [confirmedAt, setConfirmedAt] = useState<string | null>(null);
  const previousComputedAtRef = React.useRef<string | null>(authScore?.computed_at || null);
  const isReconfirmRef = React.useRef(false);
  const [hasEdited, setHasEdited] = useState(false);

  /** The resume just saved holds a job or a course our questions about are not answered for. */
  const [needsAnswers,setNeedsAnswers]=useState(false);
  const [review,setReview]=useState<(ResumeImport & {id:string}) | null>(null);
  const [reviewAttempt,retryReview]=useState(0);
  const [reviewFailed,setReviewFailed]=useState(false);
  useEffect(()=>{
    let active=true;
    setReview(null);
    setReviewFailed(false);
    if (hasEdited && versionId) void getResumeImport(versionId).then(result=>{
      if (active) setReview({...result,id:versionId});
    }).catch(()=>{if(active) setReviewFailed(true);});
    return ()=>{active=false;};
  },[versionId,hasEdited,reviewAttempt]);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/you');
    }
  };

  // Check subscription status on mount
  useEffect(() => {
    getCandidateSubscription()
      .then((sub) => {
        setHasSubscription(!!sub?.has_access);
      })
      .catch(() => undefined);
  }, []);

  // Record candidate score at mount to distinguish old score from newly computed score
  useEffect(() => {
    let cancelled = false;
    getMyScore()
      .then((s) => {
        if (cancelled) return;
        if (s.status === 'READY') {
          previousComputedAtRef.current = s.computed_at;
          setLocalCandidateScore(s);
          setCandidateScore(s);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [setCandidateScore]);

  // Keep a pending review local until Save. Otherwise load the saved primary.
  const [resumeRevision, setResumeRevision] = useState(0);
  const hasLoadedResume = React.useRef(false);
  const hasPendingDraftRef = React.useRef(false);
  useFocusEffect(useCallback(() => {
    if (step !== 'review') return;
    void refreshOverview();
    if (!hasPendingDraftRef.current) {
      setResumeRevision((value) => value + 1);
    }
  }, [step, refreshOverview]));
  useEffect(() => {
    if (resumeRevision === 0) return;
    let cancelled = false;

    async function loadResume() {
      if (!hasLoadedResume.current) setIsLoading(true);
      setError(null);
      try {
        const list = await listResumeVersions();
        if (cancelled) return;
        setVersions(list);

        const preferred = pickCurrentVersion(list);
        if (!preferred) {
          setVersionId(undefined);
          setVersionDetails(null);
          return;
        }

        const details = await getResumeVersionDetails(preferred.resume_version_id);
        if (cancelled) return;

        setVersionId(preferred.resume_version_id);
        setVersionDetails(details);
        setHasEdited(false);
        hasLoadedResume.current = true;
      } catch (err: any) {
        if (cancelled) return;
        const reason = err?.message || 'Could not load your resume details.';
        // A resume already on the page stays there.
        if (hasLoadedResume.current) AppToast.error(reason);
        else setError(reason);
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    loadResume();

    return () => {
      cancelled = true;
    };
  }, [resumeRevision]);

  /** Each new file or pasted text is read from the start. */
  const startParsing = (meta: UploadedFileMeta, intake: ResumeIntakePayload) => {
    setFileMeta(meta);
    setIntakePayload(intake);
    setParsingAttempt((value) => value + 1);
    setStep('parsing');
  };

  const handlePasteSubmit = (text: string) => {
    setPasteOpen(false);
    const meta: UploadedFileMeta = { fileName: 'Pasted_Resume.txt', fileSize: `${text.length} chars` };
    startParsing(meta, { source: 'paste', fileMeta: meta, pastedText: text });
  };

  const handlePickDocument = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'application/pdf',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ],
        copyToCacheDirectory: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        const validationError = resumeFileError(asset);
        if (validationError) {
          AppAlert.alert('Cannot use this file', validationError);
          return;
        }
        const fileName = asset.name || 'Candidate_Resume.pdf';
        const fileSize = asset.size ? `${(asset.size / 1024).toFixed(0)} KB` : '412 KB';
        const fileSizeBytes = asset.size;
        const fileUri = asset.uri;
        const mimeType = asset.mimeType || 'application/pdf';

        const meta: UploadedFileMeta = {
          fileName,
          fileSize,
          fileSizeBytes,
          fileUri,
          mimeType,
        };

        startParsing(meta, { source: 'upload', fileMeta: meta });
      }
    } catch (e) {
      console.warn('Document picker error:', e);
      AppAlert.alert('File selection failed', 'Please choose the file again.');
    }
  };

  const handleUploadNewPress = () => {
    AppAlert.alert(
      'Upload New Resume',
      'Choose a PDF or DOCX file to replace your current resume.',
      [{ text: 'Choose file', onPress: handlePickDocument }],
      { showCloseButton: true, closeButtonLabel: 'Cancel', fullWidthSingleButton: true },
    );
  };

  const current = pickCurrentVersion(versions);

  // A saved draft that would change nothing on the profile is not waiting.
  const nothingDiffers = Boolean(draft && compareWith && templates.length && draftChanges(compareWith, { content: draft.content, templateKey: draft.template_key, style: draft.style, photoAvailable: draft.photo_available }, templates).length === 0);
  const draftWaiting = hasDraftWaiting(draft) && !nothingDiffers;

  /** Back to the resume on the profile. */
  const showCurrent = () => {
    hasPendingDraftRef.current = false;
    setHasEdited(false);
    setResumeRevision((value) => value + 1);
    void refreshOverview();
  };

  const afterConfirm = async (_confirmedVerId?: string, confAt?: string, alreadyConfirmed?: boolean) => {
    hasPendingDraftRef.current = false;
    setConfirmedAt(confAt || new Date().toISOString());
    isReconfirmRef.current = !!alreadyConfirmed;

    const hasAccess = await verifySubscription();
    if (!hasAccess) {
      setPendingPostSubscribeAction('scoring');
      setStep('subscribe');
      return;
    }

    setStep('scoring');
  };

  const waitForSubscription = (id: string) => {
    pendingConfirmRef.current = id;
    setPendingPostSubscribeAction('scoring');
    setStep('subscribe');
  };

  const confirmThenScore = async (id: string) => {
    try {
      const result = await confirmResumeVersion(id);
      await afterConfirm(id, result.confirmed_at, result.already_confirmed);
    } catch (failure) {
      const apiError = failure instanceof ApiError ? failure : null;
      if (apiError?.status === 402 || apiError?.code === 'subscription_required') {
        waitForSubscription(id);
        return;
      }
      const nextAt = apiError?.problem?.params?.next_scoring_at;
      AppToast.error(apiError?.code === 'resume_scoring_cooldown'
        ? nextScoringMessage(typeof nextAt === 'string' ? nextAt : null)
        : 'The Bharatpath Score could not be updated. Your saved draft is still available.');
      showCurrent();
    }
  };

  const openBuilder = () => setBuilderOpen(true);
  const closeBuilder = () => {
    setBuilderOpen(false);
    void refreshOverview();
  };
  const finishBuilder = async () => {
    setBuilderOpen(false);
    AppToast.success('Primary resume saved.');
    showCurrent();
  };

  // Subscription Gate: Shown only when user has no active subscription when editing/updating score
  if (step === 'subscribe') {
    return (
      <SubscribeScreen
        candidateName={candidateFullName || undefined}
        onSubscribed={() => {
          setHasSubscription(true);
          const waiting = pendingConfirmRef.current;
          pendingConfirmRef.current = null;
          if (waiting) {
            // The confirm was refused for want of a subscription: send it now.
            setPendingPostSubscribeAction(null);
            setStep('review');
            void confirmThenScore(waiting);
          } else if (pendingPostSubscribeAction === 'scoring') {
            setPendingPostSubscribeAction(null);
            setStep('scoring');
          } else if (pendingPostSubscribeAction === 'upload') {
            setPendingPostSubscribeAction(null);
            setStep('review');
            handlePickDocument();
          } else {
            setPendingPostSubscribeAction(null);
            setStep('review');
          }
        }}
        onSkip={() => {
          setHasSubscription(true);
          if (pendingConfirmRef.current) {
            // Nothing was confirmed, so there is no score to wait for.
            pendingConfirmRef.current = null;
            setPendingPostSubscribeAction(null);
            setStep('review');
          } else if (pendingPostSubscribeAction === 'scoring') {
            setPendingPostSubscribeAction(null);
            setStep('scoring');
          } else if (pendingPostSubscribeAction === 'upload') {
            setPendingPostSubscribeAction(null);
            setStep('review');
            handlePickDocument();
          } else {
            setPendingPostSubscribeAction(null);
            setStep('review');
          }
        }}
        onBack={() => {
          pendingConfirmRef.current = null;
          setPendingPostSubscribeAction(null);
          setStep('review');
        }}
      />
    );
  }

  // 1. Parsing Step (After selecting a new file)
  if (step === 'parsing') {
    return (
      <>
        <ParsingScreen
          key={parsingAttempt}
          reviewOnly
          fileMeta={fileMeta}
          payload={intakePayload}
          onReviewFound={(newVerId, newDetails) => {
            hasPendingDraftRef.current = true;
            hasLoadedResume.current = true;
            setVersionId(newVerId);
            setVersionDetails(newDetails);
            setHasEdited(true);
            setError(null);
            setStep('review');
          }}
          onBack={() => setStep('review')}
          onTryAnother={handlePickDocument}
          onPasteInstead={() => setPasteOpen(true)}
          onCancel={versionDetails ? () => {
            setStep('review');
            showCurrent();
          } : undefined}
        />
        <PasteTextModal visible={pasteOpen} onClose={() => setPasteOpen(false)} onSubmit={handlePasteSubmit} />
      </>
    );
  }

  // 2. Scoring Step (Polling backend score after confirming resume changes)
  if (step === 'scoring') {
    return (
      <ScoringScreen
        minComputedAt={isReconfirmRef.current ? null : confirmedAt}
        previousComputedAt={isReconfirmRef.current ? null : previousComputedAtRef.current}
        onReady={(score) => {
          setLocalCandidateScore(score);
          setCandidateScore(score);
          if (score.value != null) {
            updateCandidateScore(score.value, score.band, score.computed_at);
          }
          refreshScore();
          setStep('score-reveal');
        }}
        onContinueWithoutScore={(failed) => {
          refreshScore();
          // Nothing is running in the background when the request failed.
          if (failed) return handleBack();
          AppAlert.alert(
            'Resume Saved',
            'Your updated resume is confirmed. Your Bharatpath Score is being updated in the background.',
            [{ text: 'Return to Profile', onPress: handleBack }]
          );
        }}
      />
    );
  }

  // 3. Score Reveal Step (Celebration & saving updated score)
  if (step === 'score-reveal') {
    return (
      <ScoreRevealScreen
        score={candidateScore?.value ?? undefined}
        band={candidateScore?.band}
        onContinue={() => {
          if (candidateScore?.value != null) {
            setCandidateScore(candidateScore);
            updateCandidateScore(candidateScore.value, candidateScore.band, candidateScore.computed_at);
          }
          refreshScore();
          AppAlert.alert(
            'Bharatpath Score updated',
            `Your Bharatpath Score of ${candidateScore?.value ?? '—'} has been saved to your profile.`,
            [{ text: 'Return to Profile', onPress: handleBack }]
          );
        }}
      />
    );
  }

  // Initial loading
  if (isLoading) {
    return <ScreenSkeleton blocks={4} />;
  }

  // Initial error or empty state
  if (error || !versionId || !versionDetails) {
    return (
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.errorContainer}>
        <StatusBar style="dark" />
        <View style={styles.errorHeader}>
          <Pressable accessibilityRole="button" accessibilityLabel="Go back" style={styles.backButton} onPress={handleBack}>
            <ArrowLeft size={18} color="#0A1931" weight="bold" />
          </Pressable>
          <Text style={styles.headerTitle}>Your resume</Text>
        </View>
        <View style={styles.errorContent}>
          <Text style={styles.errorText}>{error || 'No resume found on your profile yet.'}</Text>
          {error ? (
            <Pressable accessibilityRole="button" style={styles.primaryButton} onPress={() => setResumeRevision((value) => value + 1)}>
              <Text style={styles.primaryButtonText}>Try again</Text>
            </Pressable>
          ) : (
            <Pressable accessibilityRole="button" style={styles.primaryButton} onPress={handleUploadNewPress}>
              <Text style={styles.primaryButtonText}>Upload a Resume</Text>
            </Pressable>
          )}
          <Pressable style={[styles.primaryButton, styles.secondaryButton]} onPress={handleBack}>
            <Text style={styles.secondaryButtonText}>Return to Profile</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  // 4. Default: Review & Edit Details Screen
  return (
    <>
      <ReviewDetailsScreen
        key={versionId}
        onBack={handleBack}
        title="Your resume"
        subtitle=""
        showReadyBadge={false}
        candidateName={candidateFullName || undefined}
        candidateEmail={session?.email}
        versionId={versionId}
        versionDetails={versionDetails}
        hasEdited={hasEdited}
        onUploadNewResume={handleUploadNewPress}
        onEditResume={openBuilder}
        onRequireSubscription={waitForSubscription}
        onVersionUpdated={(newVerId, newDetails) => {
          hasPendingDraftRef.current = true;
          hasLoadedResume.current = true;
          setHasEdited(true);
          setVersionId(newVerId);
          setVersionDetails(newDetails);
          void refreshOverview();
        }}
        onConfirm={afterConfirm}
        scoring={scoringState(scoringWindow)}
        scoringCheckFailed={scoringFailed}
        onScoringChanged={() => void refreshScoringWindow().catch(() => setScoringFailed(true))}
        onSavePrimary={hasEdited ? async () => {
          if (!review || review.id!==versionId) throw new Error('Review the profile changes before saving.');
          try {
            const { details } = await savePrimaryResume(versionId,review.revision);
            void getCareerFields().then(fields => setNeedsAnswers(fields.some(field => ['employment','education'].includes(field.section) && lacks(field, details)))).catch(() => {});
          }
          catch(error){retryReview(i=>i+1);throw error;}
          AppToast.success('Primary resume saved.');
          showCurrent();
        } : undefined}
        onSuperseded={showCurrent}
        notices={hasEdited ? <View style={{gap:8,padding:14,backgroundColor:'#F1EAF7',borderRadius:14}}>
          <Text style={{fontWeight:'700'}}>Changes to your profile</Text>
          {!review ? reviewFailed ? <Pressable onPress={()=>retryReview(i=>i+1)}><Text>Couldn’t compare. Try again</Text></Pressable> : <Text>Comparing details…</Text>
            : !review.readable ? <Text>We couldn’t read this file. Saving will only replace your resume.</Text>
            : !Object.keys(review.changes).length ? <Text>No profile changes.</Text> : <>
              <Text>Saving applies these changes. Missing details and account contacts stay as they are.</Text>
              {Object.entries(review.changes).map(([key,v])=><View key={key}>
                <Text style={{fontWeight:'600',textTransform:'capitalize'}}>{key==='experience'?'Jobs and internships':key.replace('_',' ')}</Text>
                <Text>Before · {describeChange(key,v.before,describeFact)}</Text><Text>After · {describeChange(key,v.after,describeFact)}</Text>
              </View>)}
            </>}
        </View> : <>
          {needsAnswers && <Pressable accessibilityRole="button" onPress={()=>router.push('/profile-details')} style={{padding:14,backgroundColor:'#F1EAF7',borderRadius:14}}>
            <Text style={{color:'#3A4761',fontSize:14,lineHeight:20}}>Your new resume is saved. A few answers about it are still missing. <Text style={{fontWeight:'700',color:'#5F4DB2'}}>Add them</Text></Text>
          </Pressable>}
          <ResumeShortcuts
            scoreUpdates={scoreUpdatesLine(scoringWindow)}
            onReviewDraft={draftWaiting ? openBuilder : undefined}
            onHistory={() => router.push('/resume-history')}
          />
        </>}
        footer={hasEdited && versions.some(version => version.current && version.resume_version_id !== versionId) ? (
          <Text style={{ fontSize: 13, lineHeight: 19, color: '#5F6B80' }}>Your new resume will be used for future applications. Previously submitted applications will remain unchanged.</Text>
        ) : undefined}
      />
      <Modal visible={builderOpen} animationType="slide" onRequestClose={closeBuilder}>
        {builderOpen ? (
          <ResumeBuilderScreen
            startWithTemplates
            profile={{
              fromUpload: current?.source !== 'BUILDER',
              compareWith,
            }}
            onBack={closeBuilder}
            onDone={finishBuilder}
          />
        ) : null}
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: '#F5EFE6',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 15,
    color: '#5F6B80',
  },
  errorContainer: {
    flex: 1,
    backgroundColor: '#F5EFE6',
  },
  errorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 18,
    color: '#0A1931',
  },
  errorContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 16,
  },
  errorText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 15,
    color: '#3A4761',
    textAlign: 'center',
  },
  primaryButton: {
    backgroundColor: '#5F4DB2',
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 999,
    width: '100%',
    maxWidth: 280,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 15,
    color: '#FFFFFF',
  },
  secondaryButton: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
  },
  secondaryButtonText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 15,
    color: '#0A1931',
  },
});
