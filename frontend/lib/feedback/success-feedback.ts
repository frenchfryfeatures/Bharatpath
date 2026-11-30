export const SUCCESS_FEEDBACK_EVENT = "bharatpath:success-feedback";

export interface SuccessFeedbackDetail {
  id: number;
  message: string;
  kind?: "success" | "error";
  /** A link shown beside the message, such as "Contact support". */
  action?: { label: string; href: string };
}

let feedbackId = 0;

export function showSuccessFeedback(
  message: string,
  kind: "success" | "error" = "success",
  action?: SuccessFeedbackDetail["action"],
) {
  const trimmedMessage = message.trim();

  if (typeof window === "undefined" || !trimmedMessage) {
    return;
  }

  window.dispatchEvent(
    new CustomEvent<SuccessFeedbackDetail>(SUCCESS_FEEDBACK_EVENT, {
      detail: {
        id: ++feedbackId,
        message: trimmedMessage,
        kind,
        action,
      },
    }),
  );
}

/** The same toast, in the error colours. */
export function showErrorFeedback(message: string, action?: SuccessFeedbackDetail["action"]) {
  showSuccessFeedback(message, "error", action);
}
