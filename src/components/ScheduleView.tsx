import React, { useState } from "react";
import { AnimatePresence } from "motion/react";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import { MovieNight, NightPush, PublicRotationTheme, User } from "../types.ts";
import { groupIntoRotations } from "../rotationThemes.ts";
import { nextClubNight } from "../clubStats.ts";
import AddToCalendarButton from "./AddToCalendarButton.tsx";
import { Avatar } from "./Avatar.tsx";
import ManageNight from "./ManageNight.tsx";

interface ScheduleViewProps {
  nights: MovieNight[];
  currentUser: User;
  users: User[];
  rotationThemes: PublicRotationTheme[];
  onOpenFilm: (nightId: string) => void;
  onUpdateDate: (id: string, newDate: string, pushFollowing?: boolean) => Promise<{ confirm?: NightPush[] } | void>;
  onUpdateSelector: (id: string, newSelector: string, realignSubsequent?: boolean) => Promise<void>;
  onForceStatus: (id: string, newStatus: MovieNight["status"]) => Promise<void>;
}

const first = (name: string) => name.split(" ")[0];
const part = (d: Date, options: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-NZ", options);

// Every club night as a cinema ticket: the date on the stub, the host and film on the rest.
// Admins get one "more" button a night, which opens everything they can change in a single card.
export default function ScheduleView({ nights, currentUser, users, rotationThemes, onOpenFilm, ...changes }: ScheduleViewProps) {
  const [showPast, setShowPast] = useState(false);
  const [managing, setManaging] = useState<string | null>(null);
  const isAdmin = !!currentUser.isAdmin;

  const sorted = [...nights].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const today = new Date().setHours(0, 0, 0, 0);
  const isPast = (n: MovieNight) => n.status === "watched" || (n.status === "skipped" && new Date(n.date).getTime() < today);
  const past = sorted.filter(isPast).reverse();
  const next = nextClubNight(sorted);
  const rotations = groupIntoRotations(sorted, rotationThemes)
    .map((r) => ({ ...r, shown: r.nights.filter((n) => !isPast(n)) }))
    .filter((r) => r.shown.length > 0);
  const managed = nights.find((n) => n.id === managing);

  const more = (night: MovieNight) =>
    isAdmin && (
      <button type="button" onClick={() => setManaging(night.id)} aria-label={`Change ${first(night.selector)}'s night on ${part(new Date(night.date), { day: "numeric", month: "long" })}`} className="w-11 h-11 -mr-2 shrink-0 rounded-full text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800 flex items-center justify-center cursor-pointer">
        <MoreHorizontal className="w-5 h-5" aria-hidden="true" />
      </button>
    );

  const ticket = (night: MovieNight) => {
    const date = new Date(night.date);
    const mine = night.selector === currentUser.name;
    const skipped = night.status === "skipped";
    const done = isPast(night);
    const host = mine ? `You ${done ? "hosted" : "host"}` : `${first(night.selector)} ${done ? "hosted" : "hosts"}`;
    const about = (
      <>
        <Avatar user={users.find((u) => u.name === night.selector)} name={night.selector} className="w-10 h-10" badgeSize="sm" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-zinc-50 leading-snug">{night.movie ? night.movie.title : host}</span>
          <span className="block text-sm text-zinc-400">{skipped ? "Skipped" : night.movie ? host : "Film not chosen yet"}</span>
        </span>
      </>
    );
    return (
      <li key={night.id} className={`schedule-ticket flex items-stretch rounded-2xl bg-zinc-900 ${skipped ? "opacity-55" : ""}`}>
        <div className={`w-[76px] shrink-0 py-3 rounded-l-2xl text-center flex flex-col justify-center ${mine && !done ? "bg-amber-500 text-zinc-950" : "text-zinc-100"}`}>
          <span className={`text-sm leading-tight ${mine && !done ? "" : "text-amber-500"}`}>{part(date, { month: "short" })}</span>
          <span className="font-serif text-3xl leading-none">{date.getDate()}</span>
          <span className={`text-sm leading-tight mt-0.5 ${mine && !done ? "" : "text-zinc-400"}`}>{part(date, { weekday: "short" })}</span>
        </div>
        <span aria-hidden="true" className="schedule-tear" />
        <div className="min-w-0 flex-1 flex items-center pr-3">
          {night.movie ? (
            <button type="button" onClick={() => onOpenFilm(night.id)} className="min-w-0 flex-1 self-stretch py-3 pl-4 flex items-center gap-3 text-left cursor-pointer">{about}</button>
          ) : (
            <div className="min-w-0 flex-1 py-3 pl-4 flex items-center gap-3">{about}</div>
          )}
          {more(night)}
        </div>
      </li>
    );
  };

  const bigTicket = (night: MovieNight) => {
    const date = new Date(night.date);
    const days = Math.round((new Date(night.date).setHours(0, 0, 0, 0) - today) / 86400000);
    const when = days <= 0 ? "Tonight" : days === 1 ? "Tomorrow" : `In ${days} days`;
    const mine = night.selector === currentUser.name;
    const time = date.toLocaleTimeString("en-NZ", { hour: "numeric", minute: "2-digit", hour12: true }).replace(":00", "");
    const details = (
      <>
        {night.movie?.posterUrl && <img src={night.movie.posterUrl} alt="" className="w-24 aspect-[2/3] rounded-xl object-cover shrink-0" referrerPolicy="no-referrer" />}
        <span className="min-w-0 flex-1 flex flex-col gap-1">
          <span className="font-semibold text-amber-500">{when}</span>
          <span className="font-serif text-[26px] leading-tight text-zinc-50 break-words">{night.movie ? night.movie.title : mine ? "Your turn to pick" : `${first(night.selector)} is choosing`}</span>
          <span className="flex items-center gap-2 mt-1 text-[15px] text-zinc-200">
            <Avatar user={users.find((u) => u.name === night.selector)} name={night.selector} className="w-7 h-7" badgeSize="sm" />
            {mine ? "You host" : `${first(night.selector)} hosts`}
          </span>
        </span>
      </>
    );
    return (
      <li key={night.id} className="rounded-3xl bg-zinc-900 border border-amber-500/50 overflow-hidden [--ticket-notch:var(--color-zinc-950)]">
        {night.movie ? (
          <button type="button" onClick={() => onOpenFilm(night.id)} className="w-full p-4 pb-2 flex items-center gap-4 text-left cursor-pointer">{details}</button>
        ) : (
          <div className="p-4 pb-2 flex items-center gap-4">{details}</div>
        )}
        <div className="ticket-tear" aria-hidden="true"><span /></div>
        <div className="px-4 pb-2 min-h-11 flex items-center justify-between gap-3">
          <p className="text-zinc-100 font-medium">{part(date, { weekday: "long", day: "numeric", month: "long" }).replace(",", "")}, {time}</p>
          {more(night)}
        </div>
      </li>
    );
  };

  return (
    <div className="max-w-3xl mx-auto flex flex-col gap-8">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-4xl sm:text-5xl text-zinc-50">Schedule</h1>
          <p className="text-sm text-zinc-400 mt-1">Every second Friday, 7 pm</p>
        </div>
        <AddToCalendarButton quiet />
      </div>

      {rotations.length === 0 && <p className="text-zinc-300">No nights scheduled yet.</p>}
      {rotations.map(({ start, theme, shown }) => (
        <section key={start.id} aria-label={theme ? `Theme: ${theme.name}` : "Theme not spun yet"} className="flex flex-col gap-3">
          <header>
            <p className="text-sm text-zinc-400">{theme ? `Rotation ${theme.number} theme` : "Next rotation"}</p>
            <h2 className={`font-serif text-2xl ${theme ? "text-amber-500" : "text-zinc-200"}`}>{theme ? theme.name : "Theme still to be spun"}</h2>
            {theme?.description && <p className="mt-1 text-[15px] leading-relaxed text-zinc-300 whitespace-pre-wrap">{theme.description}</p>}
          </header>
          <ul className="flex flex-col gap-2.5">{shown.map((n) => (n.id === next?.id ? bigTicket(n) : ticket(n)))}</ul>
        </section>
      ))}

      {past.length > 0 && (
        <section aria-labelledby="past-nights" className="flex flex-col gap-3">
          <h2 id="past-nights">
            <button type="button" aria-expanded={showPast} onClick={() => setShowPast(!showPast)} className="min-h-12 w-full flex items-center justify-between border-t border-zinc-800 pt-2 text-left cursor-pointer">
              <span className="font-serif text-2xl text-zinc-50">Past nights <span className="font-sans not-italic text-base text-zinc-400">{past.length}</span></span>
              <ChevronDown className={`w-5 h-5 text-zinc-400 transition-transform ${showPast ? "rotate-180" : ""}`} aria-hidden="true" />
            </button>
          </h2>
          {showPast && <ul className="flex flex-col gap-2.5">{past.map(ticket)}</ul>}
        </section>
      )}

      <AnimatePresence>
        {managed && isAdmin && <ManageNight key={managed.id} night={managed} users={users} onClose={() => setManaging(null)} {...changes} />}
      </AnimatePresence>
    </div>
  );
}
