import React, { useState } from "react";
import { CalendarClock, CheckCircle2, ChevronRight, RotateCcw, SkipForward, UserRound } from "lucide-react";
import { HOST_ROTATION, MovieNight, NightPush, User } from "../types.ts";
import { Avatar } from "./Avatar.tsx";
import ConfirmButton from "./ConfirmButton.tsx";
import Sheet from "./Sheet.tsx";

interface ManageNightProps {
  key?: string;
  night: MovieNight;
  users: User[];
  onClose: () => void;
  onUpdateDate: (id: string, newDate: string, pushFollowing?: boolean) => Promise<{ confirm?: NightPush[] } | void>;
  onUpdateSelector: (id: string, newSelector: string, realignSubsequent?: boolean) => Promise<void>;
  onForceStatus: (id: string, newStatus: MovieNight["status"]) => Promise<void>;
}

const first = (name: string) => name.split(" ")[0];
const day = (d: string) => new Date(d).toLocaleDateString("en-NZ", { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
// A date and time box works in the phone's own time
const forInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

// Admins only: everything that can change about one night, in one card
export default function ManageNight({ night, users, onClose, onUpdateDate, onUpdateSelector, onForceStatus }: ManageNightProps) {
  const [view, setView] = useState<"menu" | "host" | "date">("menu");
  const [host, setHost] = useState(night.selector);
  const [carryOn, setCarryOn] = useState(true);
  const [when, setWhen] = useState(forInput(new Date(night.date)));
  // Nights a move would land too close to, waiting for the admin to choose
  const [pushes, setPushes] = useState<NightPush[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const show = (next: typeof view) => {
    setError("");
    setPushes(null);
    setView(next);
  };
  const run = async (action: () => Promise<boolean | void>) => {
    setBusy(true);
    setError("");
    try {
      // false means there's another question to answer first
      if ((await action()) !== false) onClose();
    } catch (err: any) {
      setError(err?.message || "That didn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const moveTo = (push?: boolean) =>
    run(async () => {
      if (!when) throw new Error("Pick a date and time.");
      const result = await onUpdateDate(night.id, new Date(when).toISOString(), push);
      if (result && result.confirm) {
        setPushes(result.confirm);
        return false;
      }
    });
  const shift = (days: number) => {
    const d = new Date(when || night.date);
    d.setDate(d.getDate() + days);
    setWhen(forInput(d));
    setPushes(null);
  };

  const title = { menu: `${first(night.selector)}'s night`, host: "Who's hosting?", date: "Move the night" }[view];
  const row = "w-full min-h-16 px-4 py-3 rounded-2xl bg-zinc-850 hover:bg-zinc-800 flex items-center gap-4 text-left cursor-pointer disabled:opacity-60";
  const main = "min-h-12 rounded-2xl bg-red-700 hover:bg-red-600 disabled:opacity-60 text-ticket font-semibold cursor-pointer";
  const other = "min-h-12 rounded-2xl border border-zinc-600 text-zinc-100 font-semibold hover:bg-zinc-800 disabled:opacity-60 cursor-pointer";
  const words = (name: string, note: string) => (
    <span className="min-w-0 flex-1">
      <span className="block font-semibold text-zinc-50">{name}</span>
      <span className="block text-sm text-zinc-300">{note}</span>
    </span>
  );
  const status = (Icon: typeof SkipForward, name: string, note: string, to: MovieNight["status"], confirm: string) => (
    <div className="min-h-16 px-4 py-3 rounded-2xl bg-zinc-850 flex items-center gap-4">
      <Icon className="w-5 h-5 text-amber-500 shrink-0" aria-hidden="true" />
      {words(name, note)}
      <ConfirmButton label={name} confirm={confirm} disabled={busy} onConfirm={() => run(() => onForceStatus(night.id, to))} className="min-h-11 px-4 rounded-xl border border-zinc-600 text-sm font-semibold text-zinc-100 hover:bg-zinc-800 cursor-pointer disabled:opacity-60">
        {to === "skipped" ? "Skip" : to === "watched" ? "Mark" : "Undo"}
      </ConfirmButton>
    </div>
  );

  return (
    <Sheet labelledBy="manage-night" onClose={onClose} onBack={view === "menu" ? undefined : () => show("menu")} page={view} depth={view === "menu" ? 1 : 2}>
      <div className="flex flex-col gap-4">
        <div>
          <h2 id="manage-night" className="font-serif text-3xl text-zinc-50">{title}</h2>
          <p className="text-zinc-300">{day(night.date)}{night.movie ? `, ${night.movie.title}` : ""}</p>
        </div>
        {error && <p role="alert" className="text-red-300">{error}</p>}

        {view === "menu" && (
          <div className="flex flex-col gap-2.5">
            {night.status === "scheduled" && (
              <>
                <button type="button" onClick={() => show("host")} className={row}>
                  <UserRound className="w-5 h-5 text-amber-500 shrink-0" aria-hidden="true" />
                  {words("Change the host", `${first(night.selector)} is hosting`)}
                  <ChevronRight className="w-5 h-5 text-zinc-400 shrink-0" aria-hidden="true" />
                </button>
                <button type="button" onClick={() => show("date")} className={row}>
                  <CalendarClock className="w-5 h-5 text-amber-500 shrink-0" aria-hidden="true" />
                  {words("Move the night", "Pick another date or time")}
                  <ChevronRight className="w-5 h-5 text-zinc-400 shrink-0" aria-hidden="true" />
                </button>
                {status(SkipForward, "Skip this night", "Stays on the schedule, greyed out", "skipped", "Skip it?")}
                {status(CheckCircle2, "Mark as watched", "Happens by itself after the first review", "watched", "Sure?")}
              </>
            )}
            {night.status === "skipped" && status(RotateCcw, "Put it back on", "This night is skipped", "scheduled", "Put it back?")}
            {night.status === "watched" && status(RotateCcw, "Not watched yet", "Moves it back to upcoming", "scheduled", "Sure?")}
          </div>
        )}

        {view === "host" && (
          <>
            <div role="radiogroup" aria-labelledby="manage-night" className="grid grid-cols-3 gap-2.5">
              {HOST_ROTATION.map((name) => (
                <button key={name} type="button" role="radio" aria-checked={host === name} onClick={() => setHost(name)} className={`py-3 rounded-2xl border-2 flex flex-col items-center gap-2 cursor-pointer ${host === name ? "border-amber-500 bg-amber-500/15 text-zinc-50 font-semibold" : "border-transparent bg-zinc-850 text-zinc-200 hover:bg-zinc-800"}`}>
                  <Avatar user={users.find((u) => u.name === name)} name={name} className="w-12 h-12" badgeSize="sm" />
                  {first(name)}
                </button>
              ))}
            </div>
            <label className="flex items-start gap-3 py-1 cursor-pointer">
              <input type="checkbox" checked={carryOn} onChange={(e) => setCarryOn(e.target.checked)} className="mt-1 w-5 h-5 shrink-0 accent-[#e3be8a]" />
              <span className="text-zinc-200">Carry the usual order on from {first(host)}<span className="block text-sm text-zinc-400">Later nights with no film yet change host to match.</span></span>
            </label>
            <button type="button" disabled={busy || (host === night.selector && !carryOn)} onClick={() => run(() => onUpdateSelector(night.id, host, carryOn))} className={main}>{busy ? "Saving…" : "Save host"}</button>
          </>
        )}

        {view === "date" && (
          <>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm text-zinc-300">New date and time</span>
              <input type="datetime-local" value={when} onChange={(e) => { setWhen(e.target.value); setPushes(null); }} className="[color-scheme:dark] w-full min-w-0 h-12 bg-zinc-950 border border-zinc-700 rounded-xl px-4 text-base text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-500" />
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" onClick={() => shift(-7)} className={other}>A week earlier</button>
              <button type="button" onClick={() => shift(7)} className={other}>A week later</button>
            </div>
            {pushes ? (
              <div role="alert" className="rounded-2xl border border-amber-500/60 p-4 flex flex-col gap-3">
                <p className="text-zinc-100">That's less than a week before the next night. Push {pushes.length === 1 ? "it" : "these"} back a week too?</p>
                <ul className="text-zinc-200">
                  {pushes.map((p) => <li key={p.id}>{first(p.selector)}: {day(p.from)} to <span className="font-semibold">{day(p.to)}</span></li>)}
                </ul>
                <button type="button" disabled={busy} onClick={() => moveTo(true)} className={main}>{busy ? "Saving…" : pushes.length === 1 ? "Move both" : `Move all ${pushes.length + 1}`}</button>
                <button type="button" disabled={busy} onClick={() => moveTo(false)} className={other}>Just this one</button>
              </div>
            ) : (
              <button type="button" disabled={busy} onClick={() => moveTo()} className={main}>{busy ? "Saving…" : "Save date"}</button>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
