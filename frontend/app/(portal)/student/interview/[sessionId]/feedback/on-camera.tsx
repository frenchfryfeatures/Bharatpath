import { LoaderCircle } from "lucide-react";

import type { InterviewReport } from "@/store/student/learning.api";

/**
 * What the camera showed in a video interview (2026-12-23). The words are the
 * server's, there is no number, and the pictures are already deleted. A student
 * is told of a recording, never of photos (the client, 2026-12-24).
 */
type OnCamera = NonNullable<InterviewReport["on_camera"]>;

const LEVELS = {
  STRONG: { label: "Strength", style: "bg-[#E6F1EA] text-[#1F6B45]" },
  DEVELOPING: { label: "Developing", style: "bg-[#F7EFD6] text-[#7A5C0E]" },
  FOCUS_AREA: { label: "Focus area", style: "bg-[#F9E2DA] text-[#8A3E2A]" },
} as const;

const NOTHING_TO_SHOW = {
  PENDING: "Your camera recording is being reviewed. This part appears here in a few minutes.",
  NOT_ENOUGH: "The camera did not see you clearly enough to say anything fair about how you came across.",
  FAILED: "The camera recording could not be reviewed, so there is no camera feedback this time. It has been deleted.",
  REMOVED: "You carried on with audio only, so the camera recording and what it showed were deleted.",
} as const;

export function OnCameraReport({ camera }: { camera: OnCamera }) {
  return (
    <section className="mt-6" aria-labelledby="on-camera">
      <h2 id="on-camera" className="text-xl font-semibold text-[#0A1931]">On camera</h2>
      {camera.status !== "READY" ? (
        <p className="mt-3 flex items-center gap-3 rounded-2xl border border-[#E7E0D4] bg-white p-5 text-sm leading-6 text-[#3A4761]">
          {camera.status === "PENDING" && <LoaderCircle className="h-5 w-5 shrink-0 animate-spin text-[#604BB5]" aria-hidden="true" />}
          {NOTHING_TO_SHOW[camera.status]}
        </p>
      ) : (
        <>
          {camera.simulated && <p className="mt-3 text-sm text-[#7A5C0E]">Demo feedback uses simulated observations. It does not assess your actual recording.</p>}
          {camera.top_fix && (
            <div className="mt-3 rounded-2xl bg-[#0A1931] p-5 text-white">
              <p className="text-[13px] font-medium text-[#C9BEFF]">Change this first</p>
              <p className="mt-1 text-[17px] font-semibold leading-6">{camera.top_fix}</p>
            </div>
          )}
          <div className="mt-4 divide-y divide-[#EEE8DC] rounded-2xl border border-[#E7E0D4] bg-white px-5">
            {camera.areas.map((area) => (
              <div key={area.code} className="py-5">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-[15px] font-semibold text-[#0A1931]">{area.label}</h3>
                  {area.level && (
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${LEVELS[area.level].style}`}>
                      {LEVELS[area.level].label}
                    </span>
                  )}
                </div>
                <p className="mt-2 text-sm leading-6 text-[#5F6B80]">{area.evidence ?? (area.level ? "Camera review" : "Not seen clearly enough to say.")}</p>
                {area.issues.map((issue) => (
                    <div key={issue.code} className="mt-3 max-w-[70ch] text-sm leading-6 text-[#3A4761]">
                      <p className="font-medium text-[#0A1931]">{issue.seen}</p>
                      {issue.frequency && <p className="text-[13px] text-[#5F6B80]">{issue.frequency}</p>}
                      {issue.example && <p className="text-[13px] text-[#5F6B80]">Seen on camera: {issue.example}</p>}
                      <p>{issue.why}</p>
                      <p className="font-medium text-[#4A3E8F]">{issue.fix}</p>
                    </div>
                  ))}
                {area.practice && <div className="mt-3 rounded-xl bg-[#F8F6FF] px-4 py-3 text-sm leading-6 text-[#3A4761]">
                  <p className="font-semibold text-[#4A3E8F]">Try this next</p>
                  {area.practice}
                </div>}
              </div>
            ))}
          </div>
          {camera.noticed.length > 0 && (
            <div className="mt-4 rounded-2xl border border-[#E7E0D4] bg-white p-5 text-sm leading-6 text-[#3A4761]">
              <h3 className="text-[15px] font-semibold text-[#0A1931]">Also noticed</h3>
              {camera.noticed.map((item) => <p key={item.code} className="mt-2">{item.text}</p>)}
              <p className="mt-2 text-[13px] text-[#5F6B80]">
                A real interviewer would ask about this. Only you see it, and it changes nothing else.
              </p>
            </div>
          )}
          <p className="mt-3 text-[13px] text-[#5F6B80]">The camera recording has been deleted.</p>
        </>
      )}
    </section>
  );
}
