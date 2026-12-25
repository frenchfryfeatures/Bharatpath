import { useEffect, useRef, useState } from "react";

export function Practice() {
  const [state, setState] = useState<"idle" | "starting" | "recording" | "stopping">("idle");
  const [clip, setClip] = useState("");
  const [error, setError] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const active = useRef(false);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      const mic = recorder.current;
      if (mic?.state === "recording") mic.stop();
      mic?.stream.getTracks().forEach(track => track.stop());
    };
  }, []);
  useEffect(() => () => { if (clip) URL.revokeObjectURL(clip); }, [clip]);

  async function start() {
    setState("starting");
    setClip("");
    setError(false);
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!active.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      const mic = new MediaRecorder(stream);
      recorder.current = mic;
      const chunks: Blob[] = [];
      mic.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      mic.onerror = () => setError(true);
      mic.onstop = () => {
        clearTimeout(timer);
        mic.stream.getTracks().forEach(track => track.stop());
        if (!active.current) return;
        if (chunks.length) setClip(URL.createObjectURL(new Blob(chunks, { type: mic.mimeType })));
        else setError(true);
        setState("idle");
      };
      mic.start();
      const timer = setTimeout(() => { if (mic.state === "recording") mic.stop(); }, 120_000);
      setState("recording");
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      setError(true);
      setState("idle");
    }
  }

  return (
    <div className="mt-4 space-y-3 rounded-xl bg-[#F5F2FC] p-4 text-sm">
      <p>Record up to two minutes and listen back. This stays on your device and won’t be evaluated or use a credit.</p>
      {clip && <audio className="w-full" controls src={clip} aria-label="Practice answer" />}
      <button type="button" className="rounded-lg bg-[#604BB5] px-4 py-2 font-semibold text-white disabled:opacity-60"
        disabled={state === "starting" || state === "stopping"}
        onClick={() => {
          if (state === "idle") void start();
          else if (recorder.current?.state === "recording") {
            setState("stopping");
            recorder.current.stop();
          }
        }}>
        {state === "recording" ? "Stop recording" : state !== "idle" ? "Please wait…" : clip ? "Record again" : "Start recording"}
      </button>
      {error && <p role="alert">Recording failed. Check microphone access and try again.</p>}
    </div>
  );
}
