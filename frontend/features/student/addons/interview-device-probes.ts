const SAMPLE_MS = 2_000;
const MIN_SPEECH_DB = -45;
const MAX_BACKGROUND_DB = -38;

export function interviewDeviceScope(reset = false): string {
  const key = "interview-device-scope";
  const existing = sessionStorage.getItem(key);
  if (existing && !reset) return existing;
  const scope = crypto.randomUUID();
  sessionStorage.setItem(key, scope);
  return scope;
}

export async function sampleInterviewAudio(quiet: boolean): Promise<Blob> {
  const context = new AudioContext();
  let stream: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;
  try {
    await context.resume();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: quiet ? { noiseSuppression: false, autoGainControl: false } : true,
    });
    const mime = ["audio/webm", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
    recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const activeRecorder = recorder;
    const chunks: BlobPart[] = [];
    const recorded = new Promise<Blob>((resolve, reject) => {
      activeRecorder.ondataavailable = ({ data }) => chunks.push(data);
      activeRecorder.onstop = () => resolve(new Blob(chunks, { type: activeRecorder.mimeType }));
      activeRecorder.onerror = () => reject(new Error("Audio recording failed."));
    });
    // The recorder can fail before the metering loop finishes.
    void recorded.catch(() => {});
    const analyser = context.createAnalyser();
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let peakDb = -Infinity;
    let totalPower = 0;
    let count = 0;
    const started = performance.now();
    activeRecorder.start();
    while (performance.now() - started < SAMPLE_MS) {
      await new Promise((resolve) => setTimeout(resolve, 80));
      analyser.getFloatTimeDomainData(samples);
      let power = 0;
      for (const sample of samples) power += sample * sample;
      power /= samples.length;
      peakDb = Math.max(peakDb, 10 * Math.log10(power));
      totalPower += power;
      count += 1;
    }
    if (activeRecorder.state !== "recording" || !stream.getAudioTracks().some((track) => track.readyState === "live" && !track.muted)) {
      throw new Error("The microphone stopped during the test.");
    }
    activeRecorder.stop();
    const clip = await recorded;
    if (clip.size === 0 || count < 5 || !Number.isFinite(peakDb)) {
      throw new Error("The microphone did not produce a usable sample.");
    }
    if (quiet && 10 * Math.log10(totalPower / count) > MAX_BACKGROUND_DB) {
      throw new Error("Move somewhere quieter, then try again.");
    }
    if (!quiet && peakDb < MIN_SPEECH_DB) {
      throw new Error("Speak closer to the microphone and check that it is unmuted.");
    }
    return clip;
  } finally {
    if (recorder?.state === "recording") recorder.stop();
    stream?.getTracks().forEach((track) => track.stop());
    await context.close();
  }
}

export async function playInterviewTestTone(): Promise<void> {
  const context = new AudioContext();
  try {
    await context.resume();
    const tone = context.createOscillator();
    const volume = context.createGain();
    volume.gain.value = 0.12;
    tone.frequency.value = 660;
    tone.connect(volume).connect(context.destination);
    await new Promise<void>((resolve) => {
      tone.onended = () => resolve();
      tone.start();
      tone.stop(context.currentTime + 0.65);
    });
  } finally {
    await context.close();
  }
}

export async function verifyInterviewStorage(clip: Blob): Promise<number> {
  // Use browser-local storage through a temporary Cache Storage entry.
  const cacheName = "interview-storage-test-" + crypto.randomUUID();
  const key = new URL("/interview-storage-test", location.origin).href;
  try {
    const cache = await caches.open(cacheName);
    await cache.put(key, new Response(clip));
    const stored = await cache.match(key);
    if (!stored || (await stored.blob()).size !== clip.size) {
      throw new Error("The browser could not write the test recording.");
    }
    const { quota, usage } = await navigator.storage.estimate();
    if (quota == null || usage == null) {
      throw new Error("The browser could not measure available storage.");
    }
    return Math.max(0, Math.floor((quota - usage) / (1024 * 1024)));
  } finally {
    await caches.delete(cacheName);
  }
}
