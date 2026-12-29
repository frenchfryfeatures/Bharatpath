"use client";

/** A question with two answers, where closing it is neither of them. */
import { CircleHelp } from "lucide-react";

import { ConfirmModal } from "./confirm-modal";

interface Choice {
  label: string;
  onPress: () => void;
}

export interface ChoiceDialogProps {
  open: boolean;
  title: string;
  description: string;
  /** The filled button. */
  first: Choice;
  second: Choice;
  /** The X, Escape or a press outside: nothing was chosen. */
  onClose: () => void;
}

export function ChoiceDialog({ open, title, description, first, second, onClose }: Readonly<ChoiceDialogProps>) {
  return (
    <ConfirmModal
      open={open}
      variant="student"
      icon={<CircleHelp size={19} />}
      title={title}
      description={description}
      confirmLabel={first.label}
      cancelLabel={second.label}
      onConfirm={first.onPress}
      onCancel={second.onPress}
      onClose={onClose}
    />
  );
}
