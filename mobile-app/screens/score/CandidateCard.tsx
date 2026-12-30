import React, { useEffect, useMemo, useState } from 'react';
import { ShareResultScreen } from '@/screens/onboarding/ShareResultScreen';
import { useAuthContext } from '@/context/AuthContext';
import { getCandidateProfile } from '@/services/api/auth';
import { UI_SCORE_MAX } from '@/services/api/scoring';
import {
  listResumeVersions,
  getResumeVersionDetails,
  ResumeVersionDetailResponse,
} from '@/services/api/resume';
import { extractCandidateResumeInfo } from '@/services/profile/extractedResume';
import { resolveCandidateFullName } from '@/services/profile/name';
import { shareBharatpathCard } from '@/services/share/shareCard';

interface CandidateCardProps {
  scoreNum?: number;
  band?: string;
  onBack: () => void;
}

/** The same card and share action for onboarding, home and profile. */
export function CandidateCard({scoreNum, band, onBack}: CandidateCardProps) {
  const { candidateFullName, setCandidateFullName } = useAuthContext();
  const [profileName, setProfileName] = useState<string>(candidateFullName || '');
  const [profileCity, setProfileCity] = useState<string>('');
  const [resumeDetails, setResumeDetails] = useState<ResumeVersionDetailResponse | null>(null);

  useEffect(() => {
    let cancelled = false;

    // Fetch candidate profile for name & location
    getCandidateProfile()
      .then((profile) => {
        if (cancelled) return;
        if (profile.full_name?.trim()) {
          setProfileName(profile.full_name.trim());
        }
        if (profile.city?.trim()) {
          setProfileCity(profile.city.trim());
        }
      })
      .catch(() => undefined);

    // Resolve full name if needed
    resolveCandidateFullName(candidateFullName || null)
      .then((name) => {
        if (!cancelled && name) {
          setProfileName(name);
          setCandidateFullName(name);
        }
      })
      .catch(() => undefined);

    // Fetch resume details for field of study & score date
    listResumeVersions()
      .then(async (versions) => {
        if (cancelled || versions.length === 0) return;
        const preferred =
          versions.find((v) => v.confirmed && !v.superseded) ??
          versions.find((v) => !v.superseded) ??
          versions.find((v) => v.confirmed) ??
          versions[0];
        const details = await getResumeVersionDetails(preferred.resume_version_id);
        if (!cancelled) setResumeDetails(details);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

  const resumeInfo = useMemo(() => {
    return extractCandidateResumeInfo(
      resumeDetails,
      profileName || candidateFullName || undefined,
      profileCity || undefined
    );
  }, [resumeDetails, profileName, candidateFullName, profileCity]);

  const displayName = resumeInfo.name || profileName || candidateFullName || undefined;

  const handleShare = (imageUri: string | null) =>
    shareBharatpathCard({ imageUri, score: scoreNum, band });

  return (
    <ShareResultScreen
      score={scoreNum}
      maxScore={UI_SCORE_MAX}
      bandName={band}
      candidateName={displayName}
      candidateField={resumeInfo.field || undefined}
      candidateCity={resumeInfo.city || profileCity || undefined}
      scoreDate={resumeInfo.scoreDate}
      onBack={onBack}
      onShare={handleShare}
    />
  );
}
