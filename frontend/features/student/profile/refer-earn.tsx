"use client";

import {
  ArrowRight, CircleCheck, Clock3, Coins, Copy, Gift, QrCode, Share2, Star, UserPlus, UserRound, Users,
} from "lucide-react";
import Link from "next/link";
import { Modal } from "@/components/ui/modal";
import { useEffect, useRef, useState } from "react";
import { baseApi } from "@/store/api/base-api";
import { givesWay } from "@/lib/api/error-message";

type Summary = {
  code: string;
  link: string;
  points: number;
  points_per_payment: number;
  registrations: number;
  paid: number;
  pending: number;
  eligible: number;
  history: { reference: string; registered_at: string; status: string; points: number }[];
};

const { useMyReferralsQuery } = baseApi.injectEndpoints({
  endpoints: (build) => ({
    myReferrals: build.query<Summary, number>({
      query: (offset) => ({ url: "/candidate/referrals", params: { offset } }),
      keepUnusedDataFor: 0,
    }),
  }),
});

const count = (value: number) => value.toLocaleString("en-IN");
const action = "inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-full px-2 text-[14px] font-semibold transition disabled:opacity-40 sm:px-4";
const button = `${action} border border-[#E7E0D4] text-[#5F4DB2] hover:bg-[#F7F4EC]`;
const card = "min-w-0 rounded-[20px] border border-[#E7E0D4] bg-white p-4 text-[#0A1931] sm:p-6";
const hero = "overflow-hidden rounded-[24px] bg-[#5F4DB2] bg-linear-to-br from-[#4A3E8F] via-[#5F4DB2] to-[#755FCE] text-white";

function InviteQR({ link }: { link: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void import("qrcode").then((qr) => {
      if (active && canvas.current) return qr.toCanvas(canvas.current, link, { width: 232 });
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [link]);
  return (
    <div className="mt-3 flex flex-col items-center text-sm">
      {failed ? "QR code unavailable. Share the link instead." : (
        <canvas ref={canvas} role="img" aria-label="Scan to join BharatPath" className="max-w-full !h-auto" />
      )}
      <a className="break-all text-center text-xs text-[#5F4DB2] underline" href={link}>{link}</a>
    </div>
  );
}

export function ReferEarn({ rewards = false }: { rewards?: boolean }) {
  const [offset, setOffset] = useState(0);
  const [showQR, setShowQR] = useState(false);
  const [message, setMessage] = useState("");
  const result = useMyReferralsQuery(offset, {
    refetchOnFocus: true, refetchOnMountOrArgChange: true,
  });
  const { currentData: data, refetch } = result;
  if (!data || givesWay(result)) return (
    <section className={card} aria-live="polite">
      {givesWay(result) ? <button onClick={refetch}>Couldn’t load referral points. Try again</button> : "Loading referral points…"}
    </section>
  );
  if (rewards) {
    const steps = [
      { Icon: Share2, title: "Share your invite", body: "Send your link, code or QR code to a friend." },
      { Icon: UserPlus, title: "Your friend joins", body: "They use your invite when they sign up." },
      { Icon: Coins, title: data.points_per_payment ? `Earn ${count(data.points_per_payment)} points` : "Points are paused",
        body: data.points_per_payment ? "You earn points once, after their first successful payment." : "You can still invite friends while awards are paused." },
    ];
    return (
      <div className="mx-auto flex max-w-5xl flex-col gap-5 text-[#0A1931] lg:mt-4">
        <section className={`${hero} flex flex-col-reverse items-center justify-between gap-4 px-6 py-7 text-center md:flex-row md:px-12 md:py-10 md:text-left`}>
          <div>
            <h2 className="text-[27px] leading-tight font-semibold tracking-[-0.035em] text-balance md:text-[40px]">
              Rewards Coming Soon
            </h2>
            <p className="mt-4 flex items-center justify-center gap-2 text-[17px] font-medium md:justify-start">
              <Star size={21} fill="#F4D685" color="#F4D685" aria-hidden="true" />
              {count(data.points)} referral points
            </p>
            <Link href="/student/profile/refer-earn"
              className="mt-6 inline-flex min-h-12 items-center gap-3 rounded-full bg-white px-6 text-[15px] font-semibold text-[#4A3E8F] transition hover:bg-[#F4F0FC]">
              Refer &amp; Earn <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
          <div aria-hidden="true" className="aspect-[320/244] w-52 shrink-0 bg-[url('/images/rewards-gift.svg')] bg-contain bg-center bg-no-repeat md:w-[39%]" />
        </section>
        <section className={`${card} sm:p-7`}>
          <h2 className="text-[20px] font-semibold tracking-tight">How to earn points</h2>
          <ol className="mt-5 grid gap-5 md:grid-cols-3">
            {steps.map(({ Icon, title, body }) => (
              <li key={title} className="flex items-start gap-3 md:flex-col">
                <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-[#F1EAF7] text-[#5F4DB2]">
                  <Icon size={21} aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-[16px] font-semibold">{title}</h3>
                  <p className="mt-1 text-sm leading-5 text-[#5F6B80]">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
        <p className="text-center text-[13px] text-[#5F6B80]">Referral points are separate from your BharatPath Score.</p>
      </div>
    );
  }

  const share = async (code: string, link?: string) => {
    setMessage("");
    try {
      if (link && navigator.share) {
        await navigator.share({ title: "Join BharatPath", url: link });
      } else {
        await navigator.clipboard.writeText(link ?? code);
        setMessage(link ? "Link copied" : "Code copied");
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setMessage(link ? "Select the link below to copy it." : "Select the code above to copy it.");
      if (link) setShowQR(true);
    }
  };

  const totals = [
    { label: "Total signups", value: data.registrations, Icon: Users, tone: "bg-[#F1EAF7] text-[#5F4DB2]" },
    { label: "Pending payment", value: data.pending, Icon: Clock3, tone: "bg-[#F7EFD6] text-[#7A5C0E]" },
    { label: "Paid referrals", value: data.paid, Icon: CircleCheck, tone: "bg-[#E6F1EA] text-[#1F6B45]" },
    { label: "Reward-eligible", value: data.eligible, Icon: Gift, tone: "bg-[#F1EAF7] text-[#5F4DB2]" },
  ];
  return (
    <div className="@container flex flex-col gap-4 text-[#0A1931]">
      <div className="grid gap-4 @3xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section className={`${hero} relative flex flex-col justify-center px-6 py-5 @3xl:p-7`}>
          <div aria-hidden="true" className="absolute inset-y-0 right-0 w-[51%] bg-[url('/images/referral-plane.svg')] bg-contain bg-center bg-no-repeat" />
          <h2 className="relative text-[11px] font-bold tracking-[0.14em] uppercase">Referral points</h2>
          <p className="relative mt-1 text-[42px] leading-tight font-semibold tracking-tight @3xl:text-[50px]">{count(data.points)}</p>
          <Link href="/student/rewards" className="relative mt-1 inline-flex min-h-10 w-fit items-center gap-2 text-[14px] font-semibold text-[#FFE297] hover:underline">
            View rewards <ArrowRight size={17} aria-hidden="true" />
          </Link>
        </section>
        <section className={card}>
          <h2 className="text-xl font-semibold tracking-tight">Invite a friend</h2>
          <p className="mt-1 text-[14px] leading-5 text-[#5F6B80]">
            {data.points_per_payment
              ? `Earn ${count(data.points_per_payment)} points when a friend makes their first payment.`
              : "Referral points are paused. You can still invite friends."}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-2 rounded-2xl border border-dashed border-[#B8A9E2] bg-[#F7F4FD] px-3 sm:px-4">
            <code className="select-all py-2 text-[14px] font-bold tracking-wide text-[#4A3E8F] sm:text-[16px]">{data.code}</code>
            <button className="inline-flex min-h-12 cursor-pointer items-center gap-1.5 text-[13px] font-semibold text-[#5F4DB2] hover:underline"
              onClick={() => void share(data.code)}><Copy size={16} aria-hidden="true" /> Copy Code</button>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:gap-3">
            <button className={button} aria-haspopup="dialog" onClick={() => { setMessage(""); setShowQR(true); }}>
              <QrCode size={18} aria-hidden="true" /> QR Code
            </button>
            <button className={`${action} bg-[#5F4DB2] text-white hover:bg-[#4A3E8F]`} onClick={() => void share(data.code, data.link)}>
              <Share2 size={17} aria-hidden="true" /> Share Link
            </button>
          </div>
          {showQR && (
            <Modal open title="Scan to join BharatPath" description={data.code} variant="student"
              panelClassName="max-w-[380px] !rounded-3xl"
              onClose={() => { setShowQR(false); setMessage(""); }}>
              {message && <p role="status" className="text-sm text-[#5F6B80]">{message}</p>}
              <InviteQR link={data.link} />
            </Modal>
          )}
          <p role="status" className="mt-2 text-center text-sm font-medium text-[#5F4DB2] empty:hidden">{!showQR && message}</p>
        </section>
      </div>
      <dl className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
        {totals.map(({ label, value, Icon, tone }) => (
          <div key={label} className="relative flex min-w-0 flex-col-reverse justify-center rounded-[18px] border border-[#E7E0D4] bg-white p-3 @xl:py-5 @xl:pl-[70px]">
            <dt className="text-[13px] leading-5 text-[#5F6B80]">
              <span className={`absolute top-3 right-3 grid size-7 place-items-center rounded-xl @xl:top-1/2 @xl:left-4 @xl:size-10 @xl:-translate-y-1/2 ${tone}`}>
                <Icon size={18} aria-hidden="true" />
              </span>
              {label}
            </dt>
            <dd className="text-[24px] leading-8 font-semibold tracking-tight">{count(value)}</dd>
          </div>
        ))}
      </dl>
      <section className={card}>
        <h2 className="text-lg font-semibold tracking-tight">Referral history</h2>
        {!data.history.length && <p className="mt-3 text-sm text-[#5F6B80]">Your friends’ signups will appear here.</p>}
        {data.history.map((item) => {
          const paid = item.status === "PAID";
          return (
            <div key={item.reference} className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#F0EBDF] pt-4 text-sm">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-full bg-[#F4F0FC] text-[#5F4DB2]">
                  <UserRound size={19} aria-hidden="true" />
                </span>
                <div>
                  <p className="font-semibold">#{item.reference}</p>
                  <p className="mt-0.5 text-[13px] text-[#5F6B80]">
                    Joined {new Date(item.registered_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                  </p>
                </div>
              </div>
              <span className={`rounded-full px-3 py-1.5 text-[13px] font-medium ${paid ? "bg-[#E6F1EA] text-[#1F6B45]" : "bg-[#F7EFD6] text-[#7A5C0E]"}`}>
                {paid ? (item.points ? `Paid · +${count(item.points)} points` : "Paid · 0 points") : "Pending payment"}
              </span>
            </div>
          );
        })}
        {data.registrations > 20 && <div className="mt-4 flex justify-between">
          <button disabled={!offset} className={button} onClick={() => setOffset(offset - 20)}>Previous</button>
          <button disabled={offset + 20 >= data.registrations} className={button} onClick={() => setOffset(offset + 20)}>Next</button>
        </div>}
      </section>
    </div>
  );
}
