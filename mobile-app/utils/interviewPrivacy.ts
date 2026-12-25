/** Kept identical in the student portal and native client. */

/**
 * The names of the words below and of the line about the score. The server holds
 * the same names (`AGREEMENT_VERSIONS`). New words need a new name in all three,
 * and are then asked for again.
 *
 * A student is told they are recorded, never how (the client, 2026-12-24). Only the
 * camera recording is deleted: their audio is kept for them to replay, so never
 * say that all of it goes.
 */
export const AGREEMENT_WORDS = { AUDIO_PRIVACY: 'privacy-1', VIDEO_PRIVACY: 'privacy-2', SCORE_NOTICE: 'score-1' };

/** `contact` is the address people write to, which each client holds once. */
export const interviewPrivacy = (video: boolean, contact: string) => [
  ['Device checks',
    'We check your microphone, playback, storage, connection and room noise.',
    'Sound samples stay on your device. The upload check sends a test file.'],
  ['Your answers',
    'Record starts the microphone. Save sends your answer to BharatPath for transcription and AI feedback.',
    'We use your resume and earlier answers to tailor questions. Your saved audio, transcripts and feedback appear in interview history.'],
  ...(video ? [
    ['Camera and live tips',
      'After payment and recording consent, the camera stays on during preview and between answers. Live checks run on your device.',
      'You are recorded while you answer. Save sends the recording for review. Retake discards the previous take.'],
    ['Camera privacy',
      'Only you see camera feedback. It does not affect your score. Video interviews are for ages 18 and over.',
      'The camera recording is deleted after processing, always within 24 hours. OpenAI may retain a copy for up to 30 days to check for misuse.'],
  ] : [['Audio only', 'This interview does not use your camera.']]),
  ['Your choices',
    'Speech and AI providers may process your answers. Avoid sharing sensitive details.',
    'Leaving may discard an unsaved answer. You can return to saved progress or end the attempt early.',
    `Manage your data in Profile or contact ${contact}.`],
];

export const privacySummary = (video: boolean) => [
  'We check your microphone before the interview. When you save an answer, BharatPath sends your recording for transcription and AI feedback.',
  video
    ? 'You are recorded by the camera while you answer. The camera recording is deleted after processing. You must be 18 or older.'
    : 'Your camera stays off throughout the audio interview.',
];

// Hand off the agreement to one route. A pasted link or restart must go
// through the offer and privacy screens again. Never trust a URL flag.
let destination: string | null = null;

export function allowInterviewEntry(target: string) {
  destination = target;
}

export function hasInterviewEntry(target: string) {
  return destination === target;
}

export function clearInterviewEntry(target: string) {
  if (destination === target) destination = null;
}
