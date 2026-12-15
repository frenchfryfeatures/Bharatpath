import { createStepUp, type StepUpUi } from "@/lib/auth/step-up";

let host: StepUpUi | null = null;

/** The console's dialogs register here. With none on screen, every question is declined. */
export function registerStepUpHost(ui: StepUpUi): () => void {
  host = ui;
  return () => {
    if (host === ui) host = null;
  };
}

export const stepUp = createStepUp({
  askReason: (request) => host?.askReason(request) ?? Promise.resolve(null),
  confirmIdentity: () => host?.confirmIdentity() ?? Promise.resolve(false),
  needAuthenticator: () => host?.needAuthenticator(),
});
