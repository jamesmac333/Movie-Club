import React, { useState } from "react";
import { SmilePlus } from "lucide-react";
import { Review, User } from "../types.ts";
import { REACTIONS } from "../reactions.ts";

interface ReviewReactionsProps {
  review: Review;
  users: User[];
  currentUser: User;
  onReact: (reviewId: string, emoji: string) => Promise<void>;
}

// Reactions under a review: who left what, and a button to add your own.
// You can see reactions to your own review but not react to it.
export default function ReviewReactions({ review, users, currentUser, onReact }: ReviewReactionsProps) {
  const [picking, setPicking] = useState(false);
  // Guests can see reactions but not leave them
  const mine = review.user === currentUser.name || !!currentUser.guest;
  const me = currentUser.username;
  const given = REACTIONS.map((r) => ({ ...r, by: review.reactions?.[r.emoji] || [] }));
  const shown = given.filter((r) => r.by.length > 0);
  if (mine && shown.length === 0) return null;

  const names = (by: string[]) => by.map((u) => (u === me ? "you" : u)).join(", ");
  const chip = "min-h-11 rounded-full border px-3 inline-flex items-center gap-1.5";

  return (
    <div className="flex flex-wrap items-center gap-2">
      {shown.map((r) => {
        const on = r.by.includes(me);
        const inside = (
          <>
            <span className="text-lg leading-none" aria-hidden="true">{r.emoji}</span>
            <span className="flex -space-x-1.5" aria-hidden="true">
              {r.by.map((name) => {
                const user = users.find((u) => u.username === name);
                return user?.avatarUrl ? (
                  <img key={name} src={user.avatarUrl} alt="" className="w-6 h-6 rounded-full object-cover border-2 border-zinc-900" referrerPolicy="no-referrer" />
                ) : (
                  <span key={name} className="w-6 h-6 rounded-full bg-slate text-zinc-100 text-xs font-semibold border-2 border-zinc-900 flex items-center justify-center">{name.charAt(0)}</span>
                );
              })}
            </span>
          </>
        );
        return mine ? (
          <span key={r.emoji} role="img" aria-label={`${r.label}: ${names(r.by)}`} title={names(r.by)} className={`${chip} border-zinc-700`}>{inside}</span>
        ) : (
          <button key={r.emoji} type="button" aria-pressed={on} aria-label={`${r.label}: ${names(r.by)}`} title={names(r.by)} onClick={() => onReact(review.id, r.emoji)} className={`${chip} cursor-pointer ${on ? "border-amber-500 bg-amber-500/15" : "border-zinc-700 hover:border-zinc-500"}`}>
            {inside}
          </button>
        );
      })}
      {!mine && (picking ? (
        <span role="group" aria-label={`React to ${review.user.split(" ")[0]}'s review`} className="min-h-11 rounded-full bg-zinc-800 px-1 inline-flex items-center">
          {given.filter((r) => r.by.length === 0).map((r) => (
            <button key={r.emoji} type="button" aria-label={r.label} title={r.label} onClick={() => { setPicking(false); onReact(review.id, r.emoji); }} className="w-11 h-11 rounded-full text-xl leading-none hover:bg-zinc-700 cursor-pointer">
              {r.emoji}
            </button>
          ))}
        </span>
      ) : shown.length < REACTIONS.length && (
        <button type="button" aria-label={`React to ${review.user.split(" ")[0]}'s review`} onClick={() => setPicking(true)} className={`${chip} border-zinc-700 text-zinc-300 hover:border-zinc-500 text-sm font-medium cursor-pointer`}>
          <SmilePlus className="w-[18px] h-[18px]" aria-hidden="true" />
          {shown.length === 0 && "React"}
        </button>
      ))}
    </div>
  );
}
