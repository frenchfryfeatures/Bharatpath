"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";
import { usePopupFocus } from "@/hooks/use-popup-focus";
import { useHeld, usePresence } from "@/hooks/use-presence";
import { useScrollLock } from "@/hooks/use-scroll-lock";
import { Loader2, LogOut, X } from "lucide-react";

import { Button } from "./button";

interface ConfirmModalProps {
  readonly open: boolean;
  readonly title: string;
  readonly description: string;
  readonly confirmLabel?: string;
  readonly cancelLabel?: string;
  /** Shows a spinner on the confirm button and blocks the dialog while true. */
  readonly confirmLoading?: boolean;
  /** `danger` styles the confirm button red, for irreversible actions. */
  readonly tone?: "default" | "danger";
  /** Replaces the default icon in the header. */
  readonly icon?: ReactNode;
  readonly children?: ReactNode;
  readonly onClose: () => void;
  /** Only when the second button is an answer of its own, and not the same as closing. */
  readonly onCancel?: () => void;
  readonly onConfirm: () => void;
  /** It has gone from the page, and the keyboard is free again. */
  readonly onClosed?: () => void;
  readonly variant?: "default" | "student";
}

/** Keep it mounted and change `open`: one that is taken away has no time to leave. */
export function ConfirmModal(props: ConfirmModalProps) {
  const { mounted } = usePresence(props.open);
  const shown = useHeld(props, props.open);
  const { onClosed } = props;
  const wasMounted = useRef(false);
  useEffect(() => {
    if (wasMounted.current && !mounted) onClosed?.();
    wasMounted.current = mounted;
  }, [mounted, onClosed]);
  if (!mounted) return null;
  return shown.variant === "student" ? (
    <StudentConfirmation {...shown} open={props.open} />
  ) : (
    <DefaultConfirmation {...shown} open={props.open} />
  );
}

function StudentConfirmation({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  confirmLoading = false,
  tone,
  icon,
  children,
  onClose,
  onCancel = onClose,
  onConfirm,
}: ConfirmModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const danger = tone === "danger";
  useScrollLock(true);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    // The browser's modal layer keeps focus here and places this above drawers and the assistant.
    dialog.showModal();
    return () => dialog.close();
  }, []);

  // Not `inert` while it leaves: the keyboard would fall to the page, and a second
  // Escape would close what is under this. So a press then does nothing instead.
  const press = (run: () => void) => () => {
    if (open && !confirmLoading) run();
  };
  const button =
    "inline-flex min-h-11 min-w-0 cursor-pointer items-center justify-center gap-2 rounded-full px-2 py-2 text-center text-[13px] font-semibold leading-5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5944AC] disabled:cursor-not-allowed disabled:opacity-60 sm:px-4 sm:text-sm";
  return (
    <dialog
      ref={ref}
      data-scroll-lock-root
      data-popup="dialog"
      data-state={open ? "open" : "closing"}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      aria-busy={confirmLoading}
      onCancel={(event) => {
        event.preventDefault();
        press(onClose)();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") event.stopPropagation();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) press(onClose)();
      }}
      className={"fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[460px] overflow-y-auto overscroll-contain rounded-[22px] border border-[#E7E0D4] bg-white p-0 font-sans text-[#0A1931] shadow-[0_24px_80px_rgba(10,25,49,0.22)] backdrop:bg-[#0A1931]/45 backdrop:backdrop-blur-[2px]" + (confirmLoading ? "" : " backdrop:cursor-pointer")}
    >
      <div className="p-5 sm:p-6">
        <header className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className={`grid size-10 shrink-0 place-items-center rounded-xl ${danger ? "bg-[#FDECEB] text-[#AF302F]" : "bg-[#F0EBFB] text-[#5944AC]"}`}
          >
            {icon ?? <LogOut size={19} />}
          </span>
          <h2
            id={titleId}
            className="min-w-0 flex-1 break-words text-[17px] font-semibold leading-6 sm:text-lg"
          >
            {title}
          </h2>
          <button
            type="button"
            aria-label="Close confirmation dialog"
            disabled={confirmLoading}
            onClick={press(onClose)}
            className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-[#5F6B80] hover:bg-[#F4F1FA] focus-visible:outline-[#5944AC] disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </header>
        <p
          id={descriptionId}
          className="mt-4 break-words text-sm leading-[22px] text-[#47566F]"
        >
          {description}
        </p>
        {children && <div className="mt-4">{children}</div>}
        <footer className="mt-6 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            className={
              button +
              " border border-[#DCD5EB] bg-white text-[#413568] hover:bg-[#F7F4FE]"
            }
            onClick={press(onCancel)}
            disabled={confirmLoading}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={
              button +
              " text-white " +
              (danger
                ? "bg-[#B33135] hover:bg-[#98252B]"
                : "bg-[#5944AC] hover:bg-[#493796]")
            }
            disabled={confirmLoading}
            onClick={press(onConfirm)}
          >
            {confirmLoading ? (
              <span role="status" className="flex items-center gap-1.5">
                <Loader2 className="animate-spin" size={15} />
                Working…
              </span>
            ) : (
              confirmLabel
            )}
          </button>
        </footer>
      </div>
    </dialog>
  );
}

function DefaultConfirmation({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  confirmLoading = false,
  tone = "default",
  icon,
  children,
  onClose,
  onCancel = onClose,
  onConfirm,
}: ConfirmModalProps) {
  const panel = useRef<HTMLDivElement>(null);
  usePopupFocus(open, panel);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !confirmLoading) {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [confirmLoading, onClose, open]);

  return (
    <dialog
      data-popup="window"
      data-state={open ? "open" : "closing"}
      inert={!open}
      open
      className="fixed inset-0 z-100 flex h-screen w-screen max-w-none items-center justify-center bg-[#151b2b]/45 px-4"
    >
      <div
        ref={panel}
        tabIndex={-1}
        aria-labelledby="confirm-modal-title"
        aria-describedby="confirm-modal-description"
        className={`w-full max-w-105 rounded-[14px] border border-[#e7e9ee] bg-white p-6 shadow-[0_20px_60px_rgba(15,23,42,0.18)]`}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span
              className={`grid h-10 w-10 shrink-0 place-items-center rounded-[10px] ${
                tone === "danger"
                  ? "bg-[#fff0f1] text-[#c92f3f]"
                  : "bg-[#edf2fa] text-[#3566b8]"
              }`}
            >
              {icon ?? <LogOut size={18} strokeWidth={1.8} />}
            </span>
            <div>
              <h2
                id="confirm-modal-title"
                className={`text-[16px] leading-5.5 font-semibold text-[#151b2b]`}
              >
                {title}
              </h2>
              <p
                id="confirm-modal-description"
                className={`mt-1.5 text-[#5d6673] text-[13px] leading-4.75`}
              >
                {description}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close confirmation dialog"
            disabled={confirmLoading}
            className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-lg text-[#7b8494] transition-colors hover:bg-[#f5f6f8] hover:text-[#151b2b] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>

        {children ? <div className="mt-4">{children}</div> : null}

        <div className="mt-6 flex justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onCancel}
            disabled={confirmLoading}
          >
            {cancelLabel}
          </Button>
          {tone === "danger" ? (
            <button
              type="button"
              onClick={onConfirm}
              disabled={confirmLoading}
              className={`inline-flex h-9 cursor-pointer items-center justify-center rounded-lg bg-[#c92f3f] px-4 text-[13px] font-semibold text-white transition-colors hover:bg-[#a82331] disabled:cursor-not-allowed disabled:opacity-60`}
            >
              {confirmLoading ? "Working…" : confirmLabel}
            </button>
          ) : (
            <Button
              type="button"
              variant="dark"
              size="sm"
              onClick={onConfirm}
              isLoading={confirmLoading}
            >
              {confirmLabel}
            </Button>
          )}
        </div>
      </div>
    </dialog>
  );
}
