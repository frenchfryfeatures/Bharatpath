export type ReportSource =
  | { type: "employer"; applicationId: string; messageId: string; employer: string; body: string }
  | { type: "job"; jobId: string; employer: string; body: string }
  | { type: "ai"; body: string };

export const reportReasons = [
  "Spam or scam",
  "Harassment or discrimination",
  "Harmful or inappropriate content",
  "Incorrect or misleading information",
  "Other",
];

// OTHER disputes allow 2,000 characters. Keep identifiers ahead of the excerpt.
export function messageReport(source: ReportSource, reason: string, note: string) {
  const lines = [source.type === "ai" ? "AI reply report" : "Employer message report"];
  if (source.type === "job") {
    lines[0] = "Employer or job report";
    lines.push("Job ID: " + source.jobId, "Employer: " + source.employer.slice(0, 100));
  }
  if (source.type === "employer") {
    lines.push(
      "Application ID: " + source.applicationId,
      "Message ID: " + source.messageId,
      "Employer: " + source.employer.replace(/[\r\n]+/g, " ").slice(0, 100),
    );
  }
  lines.push("Reason: " + reason);
  if (note.trim()) lines.push("Candidate note: " + note.trim().slice(0, 300));
  lines.push("Reported text:", source.body.trim() || "(No message text)");
  const description = lines.join("\n");
  if (description.length <= 2000) return description;
  const characters = Array.from(description);
  return characters.length > 2000
    ? characters.slice(0, 1980).join("") + "… [truncated]"
    : description;
}
