import { PillButton } from "./ui";

/** The server has not said where this student is, so nobody is moved. */
export function CouldNotLoad({ onRetry, onLogOut }: Readonly<{ onRetry: () => void; onLogOut: () => void }>) {
  return (
    <main className="grid min-h-dvh place-items-center bg-[#FFFCF7] px-5">
      <div role="alert" className="flex w-full max-w-[400px] flex-col rounded-[20px] border border-[#E7E0D4] bg-white p-6 text-center text-[#0A1931]">
        <h1 className="m-0 text-[20px] font-semibold leading-7">Could not load your account</h1>
        <p className="m-0 mt-1.5 text-[14px] leading-[22px] text-[#3A4761]">Check your connection and try again.</p>
        <PillButton size="compact" onClick={onRetry} className="mt-5">Try again</PillButton>
        <PillButton size="compact" variant="secondary" onClick={onLogOut} className="mt-2.5">Log out</PillButton>
      </div>
    </main>
  );
}
