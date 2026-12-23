"use client";

import { useRef, useState } from "react";
import {
  type DeviceCheckReadings,
  useCheckInterviewDeviceMutation,
  useIssueInterviewDeviceProbeMutation,
} from "@/store/student/learning.api";
import { playInterviewTestTone, sampleInterviewAudio, verifyInterviewStorage } from "./interview-device-probes";

const steps = [
  { title: "Microphone", prompt: "Speak for two seconds after selecting Test microphone.", action: "Test microphone" },
  { title: "Audio output", prompt: "Play a tone and confirm whether you heard it.", action: "Play test tone" },
  { title: "Connection", prompt: "Send a small test file to check your connection.", action: "Test upload" },
  { title: "Storage", prompt: "Write a temporary recording and measure available browser storage.", action: "Test storage" },
  { title: "Background noise", prompt: "Stay quiet for two seconds while we measure background noise.", action: "Measure noise" },
];

const initial: DeviceCheckReadings = {
  mic_ok: false, audio_out_ok: false, storage_mb: null, quiet_env_ok: false,
};

export function InterviewDeviceCheck({ scope, onPassed }: { scope: string; onPassed: () => void }) {
  const [issueProbe] = useIssueInterviewDeviceProbeMutation();
  const [save] = useCheckInterviewDeviceMutation();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [heardPrompt, setHeardPrompt] = useState(false);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState<Record<number, string>>({});
  const readings = useRef(initial);
  const clip = useRef<Blob | null>(null);
  const inFlight = useRef(false);

  async function fail(message: string) {
    setError(message);
    try {
      await save({ scope, readings: {
        ...readings.current, probe_id: undefined, upload_elapsed_ms: undefined,
      } }).unwrap();
    } catch {
      setError(message + " The result could not be saved. Check your connection and retry.");
    }
  }

  async function run(heard?: boolean) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      switch (step) {
        case 0:
          clip.current = await sampleInterviewAudio(false);
          readings.current = { ...readings.current, mic_ok: true };
          break;
        case 1:
          if (heard === undefined) {
            setHeardPrompt(false);
            await playInterviewTestTone();
            setHeardPrompt(true);
            return;
          }
          setHeardPrompt(false);
          if (!heard) throw new Error("Turn up the sound or switch output devices, then replay the tone.");
          readings.current = { ...readings.current, audio_out_ok: true };
          break;
        case 2: {
          const probe = await issueProbe(scope).unwrap();
          const started = performance.now();
          const response = await fetch(probe.url, {
            method: "PUT",
            body: new Uint8Array(probe.size_bytes),
            signal: AbortSignal.timeout(12_000),
          });
          if (!response.ok) throw new Error("The test file was not accepted. Check your connection and retry.");
          const elapsed = Math.max(1, Math.ceil(performance.now() - started));
          const kbps = Math.floor(probe.size_bytes * 8 / elapsed);
          if (kbps < 16) throw new Error("The upload was too slow. Switch to a stronger connection and retry.");
          readings.current = { ...readings.current, probe_id: probe.id, upload_elapsed_ms: elapsed };
          setSummary((current) => ({ ...current, 2: kbps + " kbps upload" }));
          break;
        }
        case 3: {
          if (!clip.current) throw new Error("The microphone test recording is unavailable.");
          const free = await verifyInterviewStorage(clip.current);
          if (free < 20) throw new Error("Free at least 20 MB of browser storage and retry.");
          readings.current = { ...readings.current, storage_mb: free };
          setSummary((current) => ({ ...current, 3: free + " MB available" }));
          break;
        }
        case 4: {
          await sampleInterviewAudio(true);
          let result;
          try {
            result = await save({ scope, readings: { ...readings.current, quiet_env_ok: true } }).unwrap();
          } catch {
            setError("Could not verify and save your device check right now. Check your connection and retry.");
            return;
          }
          if (!result.passed || !result.valid_until) {
            setStep(2);
            setError("The upload could not be verified. Run the connection check again.");
            return;
          }
          clip.current = null;
          setStep(steps.length);
          onPassed();
          return;
        }
      }
      setStep(step + 1);
    } catch (caught) {
      const fallback = step === 0 ? "Allow microphone access and try recording again."
        : step === 1 ? "Audio playback failed. Check your output device and retry."
        : step === 2 ? "The test file did not go through. Check your connection and retry."
        : step === 3 ? "Could not verify browser storage. Check storage settings and retry."
        : "The quiet-room check could not finish. Check microphone access and retry.";
      await fail(caught instanceof Error && caught.name === "Error" ? caught.message : fallback);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-[#E7E0D4] bg-[#FFFCF7] p-4">
      <ol className="space-y-3">
        {steps.map(({ title, prompt, action }, index) => (
          <li key={title} className="border-b border-[#E7E0D4] pb-3 text-sm last:border-0 last:pb-0" aria-current={index === step ? "step" : undefined}>
            <div className="flex justify-between gap-3">
              <span className="font-semibold text-[#0A1931]">{title}</span>
              <span className={index < step ? "text-[#1F6B45]" : "text-[#5F6B80]"}>
                {index < step ? "Passed" + (summary[index] ? " · " + summary[index] : "") : index > step ? "Pending" : busy ? "Testing…" : error ? "Retry needed" : "Not tested"}
              </span>
            </div>
            {index === step && (
              <div className="mt-2 text-[#5F6B80]">
                <p>{heardPrompt ? "Did you hear the tone?" : prompt}</p>
                {error && <p className="mt-2 text-[#993A22]" role="alert">{error}</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  {heardPrompt && (
                    <>
                      <button type="button" disabled={busy} onClick={() => void run(true)} className="rounded-lg bg-[#5F4DB2] px-3 py-1.5 text-white">I heard it</button>
                      <button type="button" disabled={busy} onClick={() => void run(false)} className="rounded-lg border border-[#C9BEEB] px-3 py-1.5">I did not hear it</button>
                    </>
                  )}
                  <button type="button" disabled={busy} onClick={() => void run()} className="rounded-lg border border-[#C9BEEB] px-3 py-1.5 text-[#4A3E8F] disabled:opacity-50">
                    {heardPrompt ? "Replay tone" : error ? "Test again" : action}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
