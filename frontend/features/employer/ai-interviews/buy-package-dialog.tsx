"use client";

import { Mic, Video } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";

import { packageName, rupees } from "./rules";
import type { InterviewKind, PackageOffer } from "./types";

/** Everything that is being bought, before a payment exists. */
export function BuyPackageDialog({
  open,
  offers,
  busy,
  error,
  onBuy,
  onClose,
}: Readonly<{
  open: boolean;
  offers: PackageOffer[];
  busy: boolean;
  error: string | null;
  onBuy: (kind: InterviewKind) => void;
  onClose: () => void;
}>) {
  const [chosen, setChosen] = useState<InterviewKind | null>(null);
  const offer = offers.find((item) => item.kind === chosen) ?? offers[0];
  if (!offer) return null;

  return (
    <Modal
      open={open}
      title={offers.length > 1 ? "Add AI Interviews to this job" : "Buy more interview seats"}
      description="Applicants you have shortlisted answer questions about this job in their own time. You play the recordings and decide."
      onClose={onClose}
      closeDisabled={busy}
      panelClassName="max-w-[600px]"
    >
      <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
        <legend className="sr-only">How applicants answer</legend>
        {offers.map((item) => {
          const selected = item.kind === offer.kind;
          const Icon = item.kind === "VIDEO" ? Video : Mic;
          return (
            <label
              key={item.kind}
              className={`cursor-pointer rounded-[12px] border p-4 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#3566b8] ${
                selected ? "border-[#3566b8] bg-[#f3f7fd]" : "border-[#dfe3e9] bg-white hover:border-[#b9c2cf]"
              }`}
            >
              <input
                type="radio"
                name="interview-kind"
                value={item.kind}
                checked={selected}
                onChange={() => setChosen(item.kind)}
                className="sr-only"
              />
              <span className="flex items-center gap-2 text-[13px] font-semibold text-[#151b2b]">
                <Icon size={16} aria-hidden="true" />
                {packageName(item.kind)}
              </span>
              <span className="mt-2 block text-[24px] font-bold leading-8 text-[#151b2b]">
                {rupees(item.price_minor)}
                {item.tax_inclusive ? null : (
                  <span className="ml-1 text-[12px] font-medium text-[#687386]">+ GST</span>
                )}
              </span>
              <span className="block text-[12px] text-[#4f5969]">{item.seats} seats</span>
            </label>
          );
        })}
      </fieldset>

      <ul className="mt-5 flex list-disc flex-col gap-2 pl-4 marker:text-[#9aa4b2]">
        {offer.terms.map((term) => (
          <li key={term} className="pl-1 text-[13px] leading-[19px] text-[#283247]">
            {term}
          </li>
        ))}
      </ul>

      {error ? (
        <p role="alert" className="mt-4 rounded-[10px] bg-[#fff0f0] px-3.5 py-3 text-[13px] text-[#9f2f36]">
          {error}
        </p>
      ) : null}

      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <Button variant="secondary" size="lg" disabled={busy} onClick={onClose}>
          Not now
        </Button>
        <Button variant="dark" size="lg" isLoading={busy} onClick={() => onBuy(offer.kind)}>
          {`Pay ${rupees(offer.price_minor)}`}
        </Button>
      </div>
    </Modal>
  );
}
