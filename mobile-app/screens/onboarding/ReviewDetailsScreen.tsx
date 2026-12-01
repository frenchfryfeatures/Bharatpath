import { AppAlert } from '@/components/feedback/AppAlert';
import { AppToast } from '@/components/feedback/AppToast';
import { savedMessage } from '@/services/files/saveToDevice';
import { ZoomableResumePages } from '@/components/resume-builder/ZoomableResumePages';
import {ResumeBuilderScreen} from './ResumeBuilderScreen';
import {legacyResumeDocument} from '@/services/profile/resumeDocument';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppModal as Modal } from '@/components/layout/AppModal';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  ActivityIndicator,
  BackHandler,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import {
  Eye,
  DownloadSimple,
  X,
  User,
  GraduationCap,
  Wrench,
  Flask,
  CheckCircle,
  WarningCircle,
  PencilLine,
  ClipboardText,
  Trophy,
  Globe,
  FileText,
  ArrowLeft,
  UploadSimple,
  ArrowRight,
} from 'phosphor-react-native';
import { Colors, Radii, Spacing } from '@/theme/tokens';
import type { ManualResumeData } from './ManualResumeModal';
import {
  previewResumeVersion,
  downloadResumeVersion,
  confirmResumeVersion,
  getResumeVersionDetails,
  listResumeVersions,
  ResumeVersionDetailResponse,
  SectionKind,
} from '@/services/api/resume';
import { ApiError } from '@/services/api/client';
import { extractCandidateResumeInfo } from '@/services/profile/extractedResume';
import {
  readyStructuredResume,
  structuredResumeSections,
} from '@/services/profile/structuredResume';

export interface ReviewDetailsScreenProps {
  onBack?: () => void;
  title?: string;
  subtitle?: string;
  confirmButtonText?: string;
  showReadyBadge?: boolean;
  onConfirm?: (
    confirmedVersionId?: string,
    confirmedAt?: string,
    alreadyConfirmed?: boolean
  ) => void;
  candidateName?: string;
  candidateEmail?: string;
  manualData?: ManualResumeData;
  versionId?: string;
  versionDetails?: ResumeVersionDetailResponse | null;
  onVersionUpdated?: (
    versionId: string,
    versionDetails: ResumeVersionDetailResponse
  ) => void;
  onUploadNewResume?: () => void;
  onRequireSubscription?: () => void;
  requireEditToSave?: boolean;
  initialHasEdited?: boolean;
}

// Parse header lines into structured basics
function parseHeaderBasics(body: string, parsed?: any, fallbackName?: string) {
  const lines = (body || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let name = parsed?.full_name?.trim() || fallbackName || '';
  let phone = '';
  let city = '';
  const extras: string[] = [];

  lines.forEach((line, index) => {
    if (index === 0 && !name && !line.includes('@') && !/\d{5,}/.test(line)) {
      name = line;
      return;
    }
    const phoneMatch = line.match(/(?:\+?\d{1,3}[\s-]?)?\(?\d{2,5}\)?[\s-]?\d{3,5}[\s-]?\d{3,5}/);
    if (phoneMatch && !phone) {
      phone = phoneMatch[0].trim();
    }
    if (
      (/,\s*[A-Za-z\s]+$/.test(line) ||
        /India|Maharashtra|Karnataka|Delhi|Kanpur|Mumbai|Pune|Bangalore|Bengaluru|Noida|Gurugram/i.test(
          line
        )) &&
      !city &&
      !line.includes('@')
    ) {
      city = line.split('|')[0].trim();
    } else if (line !== phone && line !== name) {
      extras.push(line);
    }
  });

  if (!name && lines.length > 0) {
    name = lines[0];
  }

  return { name, phone, city, extras };
}

export function ReviewDetailsScreen({
  onBack,
  title,
  subtitle,
  confirmButtonText,
  showReadyBadge = false,
  onConfirm,
  candidateName,
  candidateEmail,
  manualData,
  versionId,
  versionDetails,
  onVersionUpdated,
  onUploadNewResume,
  onRequireSubscription,
  requireEditToSave = false,
  initialHasEdited = false,
}: ReviewDetailsScreenProps) {
  const [documentAction, setDocumentAction] = useState<'preview' | 'download' | null>(null);
  const [preview,setPreview] = useState<{pages:string[];truncated:boolean}|null>(null);
  const [activeVersionId, setActiveVersionId] = useState(versionId);
  const [details, setDetails] = useState(versionDetails);
  const [hasEdited, setHasEdited] = useState(initialHasEdited);

  const initialVersionIdRef = React.useRef(versionId);

  useEffect(() => {
    if (versionId && initialVersionIdRef.current && versionId !== initialVersionIdRef.current) {
      setHasEdited(true);
    }
  }, [versionId]);

  useEffect(() => {
    if (initialHasEdited) {
      setHasEdited(true);
    }
  }, [initialHasEdited]);

  const canSave = requireEditToSave ? hasEdited : (hasEdited || !details?.confirmed);

  // Modals state
  const [builderOpen,setBuilderOpen] = useState(false);
  // Action status
  const documentActionsDisabled = documentAction !== null || builderOpen || !activeVersionId;
  const [isConfirming, setIsConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  useEffect(() => {
    setActiveVersionId(versionId);
    setDetails(versionDetails);
  }, [versionDetails, versionId]);

  const parsed = details?.parsed;
  const rawText = typeof parsed?.raw_text === 'string' ? parsed.raw_text : '';
  const structuredResume = useMemo(
    () => readyStructuredResume(details),
    [details],
  );
  const sections = useMemo(() => {
    if (structuredResume) return structuredResumeSections(structuredResume);
    return details?.sections || null;
  }, [details?.sections, structuredResume]);
  const structuredStatus =
    details?.structured_status ?? details?.parsed?.structured_status;

  const resumeInfo = useMemo(
    () => extractCandidateResumeInfo(details, candidateName),
    [details, candidateName]
  );

  const totalUnclear = useMemo(() => {
    if (!sections) return 0;
    return sections.reduce((acc, section) => {
      if (!section.items) return acc;
      return acc + section.items.filter((item) => item.unclear).length;
    }, 0);
  }, [sections]);

  const structuredData = useMemo<ManualResumeData>(
    () => ({
      full_name:
        structuredResume?.full_name?.trim() ||
        parsed?.full_name?.trim() ||
        resumeInfo.name ||
        manualData?.full_name ||
        candidateName ||
        '',
      headline:
        structuredResume?.headline || parsed?.headline || manualData?.headline,
      experience: structuredResume?.experience?.length
        ? structuredResume.experience.map((experience) => ({
            employer: experience.company || '',
            title: experience.job_title || '',
            start_year:
              Number.parseInt(experience.start_date?.slice(0, 4) || '', 10) ||
              new Date().getFullYear(),
            end_year: experience.is_current
              ? null
              : Number.parseInt(experience.end_date?.slice(0, 4) || '', 10) ||
                null,
            summary: experience.description || null,
          }))
        : Array.isArray(parsed?.experience)
        ? parsed.experience
        : manualData?.experience || [],
      education: structuredResume?.education?.length
        ? structuredResume.education.map((education) => ({
            institution: education.institution || '',
            qualification: [
              education.qualification,
              education.field_of_study,
            ]
              .filter(Boolean)
              .join(' — '),
            completed_year:
              Number.parseInt(education.end_date?.slice(0, 4) || '', 10) ||
              null,
          }))
        : Array.isArray(parsed?.education)
        ? parsed.education
        : manualData?.education || [],
      skills: structuredResume?.skills?.length
        ? structuredResume.skills
        : Array.isArray(parsed?.skills)
          ? parsed.skills
          : manualData?.skills || [],
    }),
    [candidateName, manualData, parsed, resumeInfo.name, structuredResume]
  );

  const reviewDocument=useMemo(()=>legacyResumeDocument(structuredResume||{...parsed,...structuredData}),[structuredResume,structuredData,parsed]);
  // Editing goes through the Bharatpath Builder only (2026-11-23), which
  // rebuilds the resume in one of our templates. An uploaded resume reaches
  // employers exactly as uploaded, so say so first and let the candidate
  // choose the template before changing anything.
  const isBuiltWithUs = details?.source === 'BUILDER';
  const openBuilder = () => {
    setConfirmError(null);
    setBuilderOpen(true);
  };
  const startEditResume = () => {
    if (isBuiltWithUs) { openBuilder(); return; }
    AppAlert.alert(
      'Choose a resume template',
      'Editing rebuilds your resume in a Bharatpath template. Your uploaded file stays unchanged until you save.',
      [{ text: 'Choose template', onPress: openBuilder }],
      { showCloseButton: true, fullWidthSingleButton: true },
    );
  };
  const errorMessage = (error: unknown, fallback: string): string => {
    if (error instanceof ApiError) {
      const detail = error.problem?.params?.detail;
      if (Array.isArray(detail)) {
        const msgs = detail
          .map((d: any) =>
            typeof d === 'string'
              ? d
              : typeof d?.msg === 'string'
              ? d.msg
              : typeof d?.title === 'string'
              ? d.title
              : JSON.stringify(d)
          )
          .filter(Boolean);
        if (msgs.length > 0) return msgs.join('. ');
      } else if (typeof detail === 'string' && detail.trim()) {
        return detail.trim();
      } else if (detail && typeof detail === 'object') {
        return (detail as any).msg || (detail as any).title || JSON.stringify(detail);
      }
      if (typeof error.problem?.title === 'string' && error.problem.title.trim())
        return error.problem.title.trim();
      if (typeof error.message === 'string' && error.message.trim())
        return error.message.trim();
    }
    if (error instanceof Error && typeof error.message === 'string' && error.message.trim()) {
      return error.message.trim();
    }
    return fallback;
  };

  const isSubscriptionRequiredError = (error: unknown): boolean =>
    error instanceof ApiError && (error.status === 402 || error.code === 'subscription_required');

  const adoptEditedVersion = async (newVersionId: string) => {
    const newDetails = await getResumeVersionDetails(newVersionId);
    setActiveVersionId(newVersionId);
    setDetails(newDetails);
    setHasEdited(true);
    onVersionUpdated?.(newVersionId, newDetails);
  };

  const handleAttemptBack = useCallback(() => {
    if (!onBack) return;
    if (requireEditToSave && hasEdited && !isConfirming) {
      AppAlert.alert(
        'Unsaved changes',
        'You have unsaved changes to your resume. If you leave without tapping "Update Resume", your updated information will be lost.',
        [
          { text: 'Stay', style: 'cancel' },
          { text: 'Discard and leave', style: 'destructive', onPress: onBack },
        ]
      );
      return;
    }
    onBack();
  }, [hasEdited, isConfirming, onBack, requireEditToSave]);

  useEffect(() => {
    if (!onBack) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (builderOpen || preview !== null) return false;
      handleAttemptBack();
      return true;
    });
    return () => sub.remove();
  }, [builderOpen, handleAttemptBack, onBack, preview]);

  // Confirm gate
  const confirmCurrentVersion = async () => {
    setConfirmError(null);
    if (!activeVersionId) {
      const msg = 'Resume version is missing. Please return and submit your resume again.';
      setConfirmError(msg);
      AppToast.error(msg);
      return;
    }
    try {
      setIsConfirming(true);
      let targetId = activeVersionId;
      let res;
      try {
        res = await confirmResumeVersion(targetId);
      } catch (firstErr: any) {
        const errCode = firstErr?.code || firstErr?.problem?.code || firstErr?.message;
        const isCooldown = errCode === 'resume_scoring_cooldown';
        const isSuperseded =
          !isCooldown &&
          (errCode === 'resume_version_superseded' ||
            String(firstErr?.message || '').includes('replaced by a newer one') ||
            firstErr?.status === 409);

        if (isSuperseded) {
          const freshVersions = await listResumeVersions();
          const newest = freshVersions.find((v) => !v.superseded) ?? freshVersions[0];
          if (newest && newest.resume_version_id !== targetId) {
            targetId = newest.resume_version_id;
            setActiveVersionId(targetId);
            res = await confirmResumeVersion(targetId);
          } else {
            throw firstErr;
          }
        } else {
          throw firstErr;
        }
      }
      onConfirm?.(targetId, res?.confirmed_at, res?.already_confirmed);
    } catch (error) {
      if (isSubscriptionRequiredError(error)) {
        onRequireSubscription?.();
        return;
      }
      let msg = errorMessage(error, 'Could not confirm this resume version.');
      if (error instanceof ApiError && error.code === 'resume_scoring_cooldown') {
        const nextAt = error.problem?.params?.next_scoring_at;
        if (typeof nextAt === 'string') {
          const dt = new Date(nextAt);
          if (!Number.isNaN(dt.getTime())) {
            const formatted = dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
            msg = `Your resume was recently scored and can be scored again after ${formatted}.`;
          }
        }
      }
      setConfirmError(msg);
      AppToast.error(msg);
    } finally {
      setIsConfirming(false);
    }
  };

  const openResumeDocument = async (action: 'preview' | 'download') => {
    if (!activeVersionId || documentActionsDisabled) return;
    const download = action === 'download';
    setDocumentAction(action);
    setConfirmError(null);
    try {
      if (download) {
        const saved = savedMessage(await downloadResumeVersion(activeVersionId));
        if (saved) AppToast.success(saved);
      }
      else setPreview(await previewResumeVersion(activeVersionId));
    } catch (failure) {
      AppToast.error(errorMessage(failure, download ? 'The resume could not be downloaded. Please try again.' : 'Your resume could not be opened. Please try again.'));
    } finally {
      setDocumentAction(null);
    }
  };

  const sectionIconForKind = (kind: SectionKind) => {
    switch (kind) {
      case 'header':
        return User;
      case 'education':
        return GraduationCap;
      case 'skills':
        return Wrench;
      case 'experience':
      case 'projects':
        return Flask;
      case 'certifications':
        return CheckCircle;
      case 'languages':
        return Globe;
      case 'summary':
        return FileText;
      case 'achievements':
        return Trophy;
      default:
        return ClipboardText;
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar style="dark" animated />
      <View style={styles.headerBar}>
        {onBack ? (
          <Pressable
            style={({ pressed }) => [
              styles.headerIconBtn,
              styles.headerBackBtn,
              pressed && styles.buttonPressed,
            ]}
            onPress={handleAttemptBack}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <ArrowLeft size={18} color={Colors.navy} weight="bold" />
          </Pressable>
        ) : null}
        <Text style={styles.headerTitle} numberOfLines={1}>
          {title || 'Resume Builder'}
        </Text>
        <View style={styles.headerActions}>
          {([
            { action: 'preview', label: 'Preview resume', Icon: Eye },
            { action: 'download', label: 'Download resume', Icon: DownloadSimple },
          ] as const).map(({ action, label, Icon }) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ disabled: documentActionsDisabled, busy: documentAction === action }}
              disabled={documentActionsDisabled}
              onPress={() => void openResumeDocument(action)}
              style={({ pressed }) => [
                styles.headerIconBtn,
                { opacity: documentActionsDisabled && documentAction !== action ? 0.5 : 1 },
                pressed && styles.buttonPressed,
              ]}
            >
              {documentAction === action ? (
                <ActivityIndicator size="small" color={Colors.brandAccent} />
              ) : (
                <Icon size={18} color={Colors.brandAccent} weight="bold" />
              )}
            </Pressable>
          ))}
        </View>
      </View>
      <View style={styles.container}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Subtitle & status badge */}
          {((subtitle ?? 'Nothing is scored until you confirm.') || totalUnclear > 0 || showReadyBadge) ? (
            <View style={styles.titleSection}>
              {(subtitle ?? 'Nothing is scored until you confirm.') ? (
                <Text style={styles.subtitle}>{subtitle ?? 'Nothing is scored until you confirm.'}</Text>
              ) : null}
              {totalUnclear > 0 ? (
                <View style={styles.toFixBadge}>
                  <WarningCircle size={15} color="#7A5C0E" weight="bold" />
                  <Text style={styles.toFixBadgeText}>{totalUnclear} to fix</Text>
                </View>
              ) : showReadyBadge ? (
                <View style={styles.allFixedBadge}>
                  <CheckCircle size={15} color="#1F6B45" weight="fill" />
                  <Text style={styles.allFixedBadgeText}>
                    {details?.source === 'EDIT' ? 'New version' : 'Ready to review'}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {onUploadNewResume ? (
            <Pressable
              style={({ pressed }) => [
                styles.uploadNewBanner,
                pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] },
              ]}
              onPress={onUploadNewResume}
              accessibilityRole="button"
              accessibilityLabel="Upload new resume file"
            >
              <View style={styles.uploadNewBannerIcon}>
                <UploadSimple size={20} color="#5F4DB2" weight="bold" />
              </View>
              <View style={styles.uploadNewBannerTextCol}>
                <Text style={styles.uploadNewBannerTitle}>Upload new resume</Text>
                <Text style={styles.uploadNewBannerSub}>
                  Upload a PDF or DOCX file to replace current resume
                </Text>
              </View>
              <ArrowRight size={16} color="#5F4DB2" weight="bold" />
            </Pressable>
          ) : null}

          {/* Edit resume, below Upload new resume (2026-11-23) */}
          {onUploadNewResume && activeVersionId ? (
            <Pressable
              style={({ pressed }) => [
                styles.uploadNewBanner,
                pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] },
              ]}
              onPress={startEditResume}
              accessibilityRole="button"
              accessibilityLabel="Edit resume in the Bharatpath Builder"
            >
              <View style={styles.uploadNewBannerIcon}>
                <PencilLine size={20} color="#5F4DB2" weight="bold" />
              </View>
              <View style={styles.uploadNewBannerTextCol}>
                <Text style={styles.uploadNewBannerTitle}>Edit resume</Text>
                <Text style={styles.uploadNewBannerSub}>
                  {isBuiltWithUs ? 'Change your details or template in the Bharatpath Builder' : 'Rebuild it in a Bharatpath template and make changes'}
                </Text>
              </View>
              <ArrowRight size={16} color="#5F4DB2" weight="bold" />
            </Pressable>
          ) : null}

          {confirmError ? (
            <View style={styles.errorBanner}>
              <WarningCircle size={17} color="#8F3B3B" weight="fill" />
              <Text style={styles.errorBannerText}>
                {typeof confirmError === 'string'
                  ? confirmError
                  : typeof (confirmError as any)?.message === 'string'
                  ? (confirmError as any).message
                  : JSON.stringify(confirmError)}
              </Text>
            </View>
          ) : null}

          {!structuredResume &&
          (structuredStatus === 'FAILED' || structuredStatus === 'UNAVAILABLE') ? (
            <View style={styles.errorBanner}>
              <WarningCircle size={17} color="#7A5C0E" weight="fill" />
              <Text style={styles.errorBannerText}>
                Structured resume details are {structuredStatus.toLowerCase()}.
                Showing the extracted resume text instead.
              </Text>
            </View>
          ) : null}

          {/* Cards List */}
          <View style={styles.cardsList}>
            {sections && sections.length > 0 ? (
              /* DYNAMIC SECTIONS LIST */
              <>
                {sections.map((section, idx) => {
                  const Icon = sectionIconForKind(section.kind);
                  const displayHeading =
                    section.kind === 'header'
                      ? 'BASICS'
                      : (section.heading || section.kind).toUpperCase();

                  const unclearCount =
                    section.items?.filter((item) => item.unclear).length || 0;
                  const hasWarning = unclearCount > 0;

                  return (
                    <View key={`section-${idx}`} style={styles.detailCard}>
                      {/* Card Header Row */}
                      <View style={styles.cardHeaderRow}>
                        <Icon size={16} color="#5F6B80" weight="bold" />
                        <Text style={styles.cardEyebrow}>{displayHeading}</Text>

                        {hasWarning ? (
                          <View style={styles.unclearBadge}>
                            <WarningCircle size={13} color="#7A5C0E" weight="fill" />
                            <Text style={styles.unclearBadgeText}>{unclearCount} unclear</Text>
                          </View>
                        ) : (
                          <CheckCircle size={18} color="#1F6B45" weight="fill" />
                        )}

                      </View>

                      {/* Card Body by Kind */}
                      {section.items ? (
                        /* CHIP ITEMS (Skills, Languages, Certifications) */
                        <View style={styles.chipsWrapRow}>
                          {section.items.map((item, itemIdx) =>
                            item.unclear ? (
                              <View key={`${item.text}-${itemIdx}`} style={styles.dashedChip}>
                                <Text style={styles.dashedChipText}>{item.text}</Text>
                              </View>
                            ) : (
                              <View key={`${item.text}-${itemIdx}`} style={styles.solidChip}>
                                <Text style={styles.solidChipText}>{item.text}</Text>
                              </View>
                            )
                          )}
                        </View>
                      ) : section.kind === 'header' ? (
                        /* BASICS KEY-VALUE LIST */
                        (() => {
                          const basics = parseHeaderBasics(
                            section.body,
                            parsed,
                            structuredData.full_name
                          );
                          return (
                            <View style={styles.keyValueList}>
                              <View style={styles.keyValueRow}>
                                <Text style={styles.keyText}>Name</Text>
                                <Text style={styles.valueText}>{basics.name}</Text>
                              </View>
                              {basics.phone ? (
                                <View style={styles.keyValueRow}>
                                  <Text style={styles.keyText}>Phone</Text>
                                  <Text style={styles.valueText}>{basics.phone}</Text>
                                </View>
                              ) : null}
                              {basics.city ? (
                                <View style={styles.keyValueRow}>
                                  <Text style={styles.keyText}>City</Text>
                                  <Text style={styles.valueText}>{basics.city}</Text>
                                </View>
                              ) : null}
                              {basics.extras.length > 0 ? (
                                <View style={styles.keyValueRow}>
                                  <Text style={styles.keyText}>Details</Text>
                                  <Text style={[styles.valueText, styles.valueTextWrap]}>
                                    {basics.extras.join('\n')}
                                  </Text>
                                </View>
                              ) : null}
                            </View>
                          );
                        })()
                      ) : section.kind === 'education' ? (
                        /* EDUCATION LIST */
                        <View style={styles.eduList}>
                          {!structuredResume && structuredData.education.length > 0 ? (
                            structuredData.education.map((edu, eduIdx) => (
                              <React.Fragment key={`edu-${eduIdx}`}>
                                {eduIdx > 0 && <View style={styles.hairlineDivider} />}
                                <View style={styles.eduItem}>
                                  <Text style={styles.eduTitle}>{edu.qualification}</Text>
                                  <Text style={styles.eduSubtitle}>
                                    {edu.institution}
                                    {edu.completed_year ? ` · ${edu.completed_year}` : ''}
                                  </Text>
                                </View>
                              </React.Fragment>
                            ))
                          ) : (
                            (section.body || '').split('\n\n').map((block, blockIdx) => {
                              const lines = block.split('\n').filter(Boolean);
                              const title = lines[0] || '';
                              const subtitle = lines.slice(1).join(' · ');
                              return (
                                <React.Fragment key={`edu-block-${blockIdx}`}>
                                  {blockIdx > 0 && <View style={styles.hairlineDivider} />}
                                  <View style={styles.eduItem}>
                                    <Text style={styles.eduTitle}>{title}</Text>
                                    {subtitle ? (
                                      <Text style={styles.eduSubtitle}>{subtitle}</Text>
                                    ) : null}
                                  </View>
                                </React.Fragment>
                              );
                            })
                          )}
                        </View>
                      ) : section.kind === 'experience' || section.kind === 'projects' ? (
                        /* EXPERIENCE & PROJECTS LIST */
                        <View style={styles.expList}>
                          {!structuredResume &&
                          section.kind === 'experience' &&
                          structuredData.experience.length > 0 ? (
                            structuredData.experience.map((exp, expIdx) => (
                              <React.Fragment key={`exp-${expIdx}`}>
                                {expIdx > 0 && <View style={styles.hairlineDivider} />}
                                <View style={styles.expItem}>
                                  <Text style={styles.expTitle}>{exp.title}</Text>
                                  <Text style={styles.expSubtitle}>
                                    {exp.employer} · {exp.start_year}–
                                    {exp.end_year || 'Present'}
                                  </Text>
                                  {exp.summary ? (
                                    <Text style={[styles.eduSubtitle, { marginTop: 4 }]}>
                                      {exp.summary}
                                    </Text>
                                  ) : null}
                                </View>
                              </React.Fragment>
                            ))
                          ) : (
                            (section.body || '').split('\n\n').map((block, blockIdx) => {
                              const lines = block.split('\n').filter(Boolean);
                              const title = lines[0] || '';
                              const rest = lines.slice(1);
                              return (
                                <React.Fragment key={`proj-block-${blockIdx}`}>
                                  {blockIdx > 0 && <View style={styles.hairlineDivider} />}
                                  <View style={styles.expItem}>
                                    <Text style={styles.expTitle}>{title}</Text>
                                    {rest.map((r, rIdx) => (
                                      <Text key={rIdx} style={styles.bodyText}>
                                        {r}
                                      </Text>
                                    ))}
                                  </View>
                                </React.Fragment>
                              );
                            })
                          )}
                        </View>
                      ) : (
                        /* GENERIC PROSE SECTION (Summary, Achievements, Personal, etc.) */
                        <View style={styles.expList}>
                          {(section.body || '').split('\n\n').map((para, pIdx) => (
                            <Text key={pIdx} style={styles.bodyText}>
                              {para}
                            </Text>
                          ))}
                        </View>
                      )}
                    </View>
                  );
                })}

              </>
            ) : rawText ? (
              /* RAW TEXT FALLBACK (If sections are null) */
              <View style={styles.detailCard}>
                <View style={styles.cardHeaderRow}>
                  <ClipboardText size={16} color="#5F6B80" weight="bold" />
                  <Text style={styles.cardEyebrow}>EXTRACTED RESUME TEXT</Text>
                  <CheckCircle size={18} color="#1F6B45" weight="fill" />
                </View>
                <Text style={styles.rawText}>{rawText}</Text>
              </View>
            ) : (
              /* STRUCTURED FALLBACK (For manual resumes) */
              <>
                {/* BASICS */}
                <View style={styles.detailCard}>
                  <View style={styles.cardHeaderRow}>
                    <User size={16} color="#5F6B80" weight="bold" />
                    <Text style={styles.cardEyebrow}>BASICS</Text>
                    <CheckCircle size={18} color="#1F6B45" weight="fill" />
                  </View>
                  <View style={styles.keyValueList}>
                    <View style={styles.keyValueRow}>
                      <Text style={styles.keyText}>Name</Text>
                      <Text style={styles.valueText}>{structuredData.full_name}</Text>
                    </View>
                    {structuredData.headline ? (
                      <View style={styles.keyValueRow}>
                        <Text style={styles.keyText}>Headline</Text>
                        <Text style={styles.valueText}>{structuredData.headline}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>

                {/* EDUCATION */}
                <View style={styles.detailCard}>
                  <View style={styles.cardHeaderRow}>
                    <GraduationCap size={16} color="#5F6B80" weight="bold" />
                    <Text style={styles.cardEyebrow}>EDUCATION</Text>
                  </View>
                  <View style={styles.eduList}>
                    {structuredData.education.length ? (
                      structuredData.education.map((edu, idx) => (
                        <React.Fragment key={`edu-${idx}`}>
                          {idx > 0 && <View style={styles.hairlineDivider} />}
                          <View style={styles.eduItem}>
                            <Text style={styles.eduTitle}>{edu.qualification}</Text>
                            <Text style={styles.eduSubtitle}>
                              {edu.institution}
                              {edu.completed_year ? ` · ${edu.completed_year}` : ''}
                            </Text>
                          </View>
                        </React.Fragment>
                      ))
                    ) : (
                      <View style={styles.eduItem}>
                        <Text style={styles.eduTitle}>No education added</Text>
                        <Text style={styles.eduSubtitle}>Tap to add your qualification</Text>
                      </View>
                    )}
                  </View>
                </View>

                {/* SKILLS */}
                <View style={styles.detailCard}>
                  <View style={styles.cardHeaderRow}>
                    <Wrench size={16} color="#5F6B80" weight="bold" />
                    <Text style={styles.cardEyebrow}>SKILLS</Text>
                  </View>
                  {structuredData.skills.length ? (
                    <View style={styles.chipsWrapRow}>
                      {structuredData.skills.map((skill, index) => (
                        <View key={`${skill}-${index}`} style={styles.solidChip}>
                          <Text style={styles.solidChipText}>{skill}</Text>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <Text style={styles.eduSubtitle}>No skills added. Tap to add skills.</Text>
                  )}
                </View>

                {/* EXPERIENCE & PROJECTS */}
                <View style={styles.detailCard}>
                  <View style={styles.cardHeaderRow}>
                    <Flask size={16} color="#5F6B80" weight="bold" />
                    <Text style={styles.cardEyebrow}>EXPERIENCE & PROJECTS</Text>
                  </View>
                  <View style={styles.expList}>
                    {structuredData.experience.length ? (
                      structuredData.experience.map((exp, idx) => (
                        <React.Fragment key={`exp-${idx}`}>
                          {idx > 0 && <View style={styles.hairlineDivider} />}
                          <View style={styles.expItem}>
                            <Text style={styles.expTitle}>{exp.title}</Text>
                            <Text style={styles.expSubtitle}>
                              {exp.employer} · {exp.start_year}–{exp.end_year || 'Present'}
                            </Text>
                            {exp.summary ? (
                              <Text style={[styles.eduSubtitle, { marginTop: 4 }]}>
                                {exp.summary}
                              </Text>
                            ) : null}
                          </View>
                        </React.Fragment>
                      ))
                    ) : (
                      <View style={styles.expItem}>
                        <Text style={styles.expTitle}>No experience added</Text>
                        <Text style={styles.expSubtitle}>Tap to add a role or project</Text>
                      </View>
                    )}
                  </View>
                </View>
              </>
            )}
          </View>
        </ScrollView>

        {/* Bottom CTA Action Area */}
        <View style={styles.bottomSection}>
          <Pressable
            style={({ pressed }) => [
              styles.confirmButton,
              (isConfirming || (requireEditToSave && !canSave)) && styles.buttonDisabled,
              pressed && !isConfirming && (!requireEditToSave || canSave) && styles.buttonPressed,
            ]}
            onPress={confirmCurrentVersion}
            disabled={isConfirming || (requireEditToSave && !canSave)}
            accessibilityRole="button"
            accessibilityState={{ disabled: isConfirming || (requireEditToSave && !canSave) }}
          >
            {isConfirming ? (
              <View style={styles.buttonLoadingRow}>
                <ActivityIndicator size="small" color="#FFFFFF" />
                <Text style={styles.confirmButtonText}>Confirming...</Text>
              </View>
            ) : (
              <Text
                style={[
                  styles.confirmButtonText,
                  requireEditToSave && !canSave && styles.confirmButtonTextDisabled,
                ]}
              >
                {confirmButtonText || 'Confirm'}
              </Text>
            )}
          </Pressable>
          {!(requireEditToSave && !canSave) ? (
            <Text style={styles.bottomSubtext}>You can edit any of this later</Text>
          ) : null}
        </View>

        <Modal visible={preview!==null} animationType="slide" onRequestClose={()=>setPreview(null)}>
          <SafeAreaView edges={['top', 'left', 'right']} style={{flex:1,backgroundColor:'#FFFCF7'}}>
            <View style={{padding:16,flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
              <Text style={{fontFamily:'GeneralSans-Semibold',fontSize:22,color:'#0A1931'}}>Resume preview</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close resume preview" onPress={()=>setPreview(null)} style={styles.backButton}><X size={22} color="#0A1931"/></Pressable>
            </View>
            <ZoomableResumePages pages={preview?.pages ?? []} truncated={preview?.truncated}/>
          </SafeAreaView>
        </Modal>
        <Modal visible={builderOpen} animationType="slide" onRequestClose={()=>setBuilderOpen(false)}>
          <ResumeBuilderScreen initialContent={reviewDocument} initialStep={0} startWithTemplates
            templateNotice={isBuiltWithUs ? undefined : 'Your edited resume will use the template you choose here. Your uploaded file stays as it is.'}
            onBack={()=>setBuilderOpen(false)} onDone={async id=>{await adoptEditedVersion(id);setBuilderOpen(false);}}/>
        </Modal>

      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.offWhite,
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.base,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.surface.border,
    backgroundColor: Colors.offWhite,
  },
  headerIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.surface.tint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBackBtn: {
    marginRight: Spacing.md,
  },
  headerTitle: {
    flex: 1,
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 18,
    color: Colors.navy,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginLeft: Spacing.sm,
  },
  container: {
    flex: 1,
    paddingHorizontal: Spacing.lg, // 20px
    justifyContent: 'space-between',
  },
  scrollContent: {
    paddingTop: Spacing.base, // 16px
    paddingBottom: Spacing.base, // 16px
    gap: Spacing.base, // 16px
  },
  titleSection: {
    gap: 8,
    alignItems: 'flex-start',
  },
  topBackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#DDD6C7',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    gap: 8,
  },
  title: {
    flexShrink: 1,
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 27,
    lineHeight: 33,
    letterSpacing: -0.6,
    color: '#0A1931',
  },
  toFixBadge: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.pill, // 999
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#7A5C0E',
  },
  toFixBadgeText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 12,
    lineHeight: 16,
    color: '#7A5C0E',
  },
  allFixedBadge: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    backgroundColor: '#E6F1EA',
  },
  allFixedBadgeText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 12,
    lineHeight: 16,
    color: '#1F6B45',
  },
  subtitle: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 15,
    lineHeight: 22,
    color: '#5F6B80',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FDECEC',
    borderWidth: 1,
    borderColor: '#F8B4B4',
    borderRadius: 12,
    padding: 12,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: 'GeneralSans-Medium',
    fontSize: 13,
    lineHeight: 18,
    color: '#8F3B3B',
  },
  cardsList: {
    gap: Spacing.md, // 12px
  },
  detailCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EAE4DA',
    borderRadius: 22,
    padding: Spacing.lg,
    gap: 16,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
  },
  cardPressed: {
    opacity: 0.7,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardEyebrow: {
    flex: 1,
    fontFamily: 'GeneralSans-Bold',
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 1.2,
    color: '#5F6B80',
  },
  pencilRight: {
    marginLeft: 'auto',
    padding: 4,
  },
  unclearBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.pill,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#7A5C0E',
  },
  unclearBadgeText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 11,
    lineHeight: 14,
    color: '#7A5C0E',
  },
  chipsWrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    width: '100%',
  },
  solidChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 14,
    backgroundColor: '#F5EFE0',
    maxWidth: '100%',
  },
  solidChipText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 14,
    lineHeight: 20,
    color: '#0A1931',
  },
  dashedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6C79A',
    borderStyle: 'dashed',
    maxWidth: '100%',
  },
  dashedChipText: {
    flexShrink: 1,
    fontFamily: 'GeneralSans-Medium',
    fontSize: 14,
    lineHeight: 20,
    color: '#7A5C0E',
  },
  dashedChipIcon: {
    flexShrink: 0,
    alignSelf: 'center',
  },
  keyValueList: {
    gap: 12,
  },
  keyValueRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.base,
  },
  keyText: {
    flexShrink: 0,
    fontFamily: 'GeneralSans-Regular',
    fontSize: 15,
    lineHeight: 20,
    color: '#5F6B80',
  },
  valueText: {
    flexShrink: 1,
    fontFamily: 'GeneralSans-Bold',
    fontSize: 15,
    lineHeight: 20,
    color: '#0A1931',
    textAlign: 'right',
  },
  valueTextWrap: {
    flex: 1,
    fontFamily: 'GeneralSans-Medium',
    fontSize: 13,
  },
  eduList: {
    gap: 14,
  },
  eduItem: {
    gap: 3,
  },
  eduTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    lineHeight: 22,
    color: '#0A1931',
  },
  eduSubtitle: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: '#5F6B80',
  },
  hairlineDivider: {
    height: 1,
    backgroundColor: '#F5EFE0',
    marginVertical: 2,
  },
  expList: {
    gap: 14,
  },
  expItem: {
    gap: 4,
  },
  expTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    lineHeight: 22,
    color: '#0A1931',
  },
  expSubtitle: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: '#5F6B80',
  },
  bodyText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    lineHeight: 22,
    color: '#3A4761',
  },
  addSectionCardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: Radii.pill,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D4C7F5',
    borderStyle: 'dashed',
    marginTop: 4,
  },
  addSectionCardText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    color: '#5F4DB2',
  },
  rawText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    lineHeight: 21,
    color: '#0A1931',
  },
  rawActions: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryEditButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#D9D0F5',
    borderRadius: 12,
    paddingVertical: 11,
    backgroundColor: '#FFFFFF',
  },
  secondaryEditButtonText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 13,
    color: '#5E4DB2',
  },
  primaryEditButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    paddingVertical: 11,
    backgroundColor: '#5E4DB2',
  },
  primaryEditButtonText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 13,
    color: '#FFFFFF',
  },
  bottomSection: {
    gap: 4,
    paddingBottom: 6,
    paddingTop: 8,
    backgroundColor: Colors.offWhite,
  },
  confirmButton: {
    width: '100%',
    backgroundColor: '#5F4DB2', // Purple matching screenshot
    paddingVertical: 15,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#5F4DB2',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 4,
  },
  buttonDisabled: {
    backgroundColor: '#D1CCEC',
    shadowOpacity: 0,
    elevation: 0,
  },
  confirmButtonTextDisabled: {
    color: '#8E85BF',
  },
  buttonLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  buttonPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.98 }],
  },
  confirmButtonText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    lineHeight: 20,
    color: '#FFFFFF',
  },
  bottomSubtext: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 18,
    color: '#5F6B80',
    textAlign: 'center',
  },
  uploadNewBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D4C7F5',
    borderRadius: 16,
    padding: 14,
    gap: 12,
    marginBottom: 8,
    shadowColor: '#5F4DB2',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  uploadNewBannerIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#F1EAF7',
    justifyContent: 'center',
    alignItems: 'center',
  },
  uploadNewBannerTextCol: {
    flex: 1,
    gap: 2,
  },
  uploadNewBannerTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 14,
    color: '#0A1931',
  },
  uploadNewBannerSub: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 12,
    color: '#5F6B80',
  },
});
