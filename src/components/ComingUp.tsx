import React from "react";
import { MovieNight, PublicRotationTheme, User } from "../types.ts";
import { themeForNight } from "../rotationThemes.ts";
import { nextClubNight } from "../clubStats.ts";
import ThemeBadge from "./ThemeBadge.tsx";
import { Avatar } from "./Avatar.tsx";

// Home: the few nights after the next one, which has the big card above
export default function ComingUp({ nights, users, rotationThemes, onViewSchedule, limit = 3 }: { nights: MovieNight[]; users: User[]; rotationThemes: PublicRotationTheme[]; onViewSchedule: () => void; limit?: number }) {
  const nextId = nextClubNight(nights)?.id;
  const after = nights
    .filter((n) => n.status === "scheduled" && n.id !== nextId && new Date(n.date).getTime() > Date.now())
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
    .slice(0, limit);
  if (!after.length) return null;

  return (
    <section aria-labelledby="coming-up" className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="coming-up" className="font-serif text-3xl text-zinc-50">After that</h2>
        <button type="button" onClick={onViewSchedule} className="min-h-11 px-1 text-sm font-medium text-amber-500 hover:text-amber-300 cursor-pointer">
          Full schedule
        </button>
      </div>
      <ul className="bg-zinc-900 border border-zinc-800 rounded-3xl divide-y divide-zinc-800 overflow-hidden">
        {after.map((night) => {
          const d = new Date(night.date);
          const theme = themeForNight(nights, night.id, rotationThemes);
          return (
            <li key={night.id} className="flex items-center gap-4 px-4 py-3.5">
              <div className="w-12 text-center shrink-0">
                <p className="slate text-amber-500">{d.toLocaleDateString("en-NZ", { month: "short" })}</p>
                <p className="font-serif text-2xl leading-none text-zinc-50">{d.getDate()}</p>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[15px] font-medium text-zinc-100 truncate">{night.selector.split(" ")[0]} hosts</p>
                <p className="text-sm text-zinc-400 truncate">{night.movie?.title || "Not chosen yet"}</p>
                {theme && <ThemeBadge name={theme.name} number={theme.number} className="mt-1.5" />}
              </div>
              <Avatar user={users.find((u) => u.name === night.selector)} name={night.selector} className="w-10 h-10" badgeSize="sm" />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
