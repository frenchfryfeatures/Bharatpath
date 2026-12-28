import React, { useState } from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { ChoiceCard } from '@/components/ui/ChoiceCard';
import { Colors } from '@/theme/tokens';
import { FieldError, QuickPage } from './QuickParts';

export type WorkStatus = 'FRESHER' | 'EXPERIENCED';

const ink = Colors.indigoSemantic.fg;
const FresherPicture = () => (
  <Svg width={72} height={64} viewBox="0 0 72 64" accessible={false}>
    <Circle cx={36} cy={34} r={28} fill={Colors.indigoSemantic.bg} />
    <Path d="M36 15 66 28 36 41 6 28Z" fill={Colors.brandAccent} />
    <Path d="M20 35v11c0 4 7 8 16 8s16-4 16-8V35l-16 7Z" fill="#FFFFFF" stroke={ink} strokeWidth={1.8} strokeLinejoin="round" />
    <Path d="M61 30v15" stroke={ink} strokeWidth={1.8} strokeLinecap="round" />
    <Circle cx={61} cy={48} r={3.4} fill={Colors.goldWarm} stroke={ink} strokeWidth={1.5} />
  </Svg>
);
const WorkingPicture = () => (
  <Svg width={72} height={64} viewBox="0 0 72 64" accessible={false}>
    <Circle cx={36} cy={34} r={28} fill={Colors.amber.bg} />
    <Path d="M27 22v-5c0-2 1.6-3.6 3.6-3.6h10.8c2 0 3.6 1.6 3.6 3.6v5" fill="none" stroke={ink} strokeWidth={2} />
    <Rect x={11} y={22} width={50} height={31} rx={6} fill={Colors.brandAccent} />
    <Path d="M11 34c8 5 16 7 25 7s17-2 25-7" fill="none" stroke="#FFFFFF" strokeWidth={1.8} />
    <Rect x={32} y={37} width={8} height={8} rx={2} fill={Colors.goldWarm} stroke={ink} strokeWidth={1.5} />
  </Svg>
);

export function CareerStep({ saved, onSave, onBack, onNext, notSaved }: {
  saved: WorkStatus | null;
  /** Resolves once the profile has it. */
  onSave: (status: WorkStatus) => Promise<boolean>;
  onBack: () => void;
  onNext: () => void;
  notSaved: boolean;
}) {
  const [status, setStatus] = useState(saved);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const next = async () => {
    if (!status) { setTried(true); return; }
    if (status !== saved) {
      setBusy(true);
      const kept = await onSave(status);
      setBusy(false);
      if (!kept) return;
    }
    onNext();
  };
  return (
    <QuickPage step={2} title="Where are you in your career?" subtitle="So we ask only what fits you." onBack={onBack} onContinue={() => void next()} busy={busy} notSaved={notSaved}>
      <ChoiceCard title="Fresher" detail="Studying, or looking for your first job. Internships and projects count." picture={<FresherPicture />} selected={status === 'FRESHER'} onPress={() => setStatus('FRESHER')} />
      <ChoiceCard title="Working professional" detail="You have had at least one job." picture={<WorkingPicture />} selected={status === 'EXPERIENCED'} onPress={() => setStatus('EXPERIENCED')} />
      <FieldError>{tried && !status ? 'Choose one to go on.' : undefined}</FieldError>
    </QuickPage>
  );
}
