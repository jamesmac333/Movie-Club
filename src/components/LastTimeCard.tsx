import React, { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { MovieNight, NightOverview, Review, User, isAuthenticGatheringPhoto } from "../types.ts";
import { filmRatings, watchedFilms } from "../clubStats.ts";
import ClampedText from "./ClampedText.tsx";
import GatheringPhoto from "./GatheringPhoto.tsx";
import { FavouriteStamp } from "./Motion.tsx";
import ReviewReactions from "./ReviewReactions.tsx";
import { Avatar, Stars } from "./Avatar.tsx";

interface LastTimeCardProps {
  nights: MovieNight[];
  reviews: Review[];
  sealedNightIds: Set<string>;
  overviews: NightOverview[];
  currentUser: User;
  users: User[];
  onOpenFilm: (nightId: string) => void;
  onReact: (reviewId: string, emoji: string) => Promise<void>;
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const first = (name: string) => name.split(" ")[0];

// The last night on Home: a short preview that opens to show the film, recap, photo and reviews
export default function LastTimeCard({ nights, reviews, sealedNightIds, overviews, currentUser, users, onOpenFilm, onReact }: LastTimeCardProps) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const react = async (reviewId: string, emoji: string) => {
    setError("");
    try {
      await onReact(reviewId, emoji);
    } catch (err: any) {
      setError(err?.message || "Couldn't save your reaction. Try again.");
    }
  };
  const reduce = useReducedMotion();
  const night = watchedFilms(nights).pop();
  if (!night) return null;

  const movie = night.movie!;
  const overview = overviews.find((o) => o.movieNightId === night.id);
  // Everyone else's reviews stay hidden until this member has posted theirs
  const sealed = sealedNightIds.has(night.id);
  const { ratings, average } = filmRatings(reviews, night.id);
  const mine = ratings.find((r) => r.user === currentUser.name);
  const written = sealed ? [] : ratings.filter((r) => r.comment).sort((a, b) => Number(!!b.isStarred) - Number(!!a.isStarred));
  const userFor = (name: string) => users.find((u) => u.name === name);
  const date = new Date(night.date).toLocaleDateString("en-NZ", { weekday: "short", day: "numeric", month: "short" });
  const facts = [movie.year, movie.runtime ? `${Math.floor(movie.runtime / 60)}h ${movie.runtime % 60}m` : null, movie.genre].filter(Boolean).join(" · ");

  return (
    <section aria-labelledby="last-time" className="flex flex-col gap-3">
      <h2 id="last-time" className="font-serif text-3xl text-zinc-50">Last time</h2>
      <div className="bg-zinc-900 rounded-3xl overflow-hidden">
        <button type="button" aria-expanded={open} aria-controls="last-time-details" onClick={() => setOpen(!open)} className="w-full p-3 pr-4 flex items-center gap-4 text-left cursor-pointer hover:bg-zinc-850 transition-colors">
          {movie.posterUrl ? (
            <img src={movie.posterUrl} alt="" className="w-[72px] aspect-[2/3] rounded-xl object-cover shrink-0" referrerPolicy="no-referrer" />
          ) : (
            <span className="w-[72px] aspect-[2/3] rounded-xl bg-slate shrink-0" />
          )}
          <span className="flex-1 min-w-0 flex flex-col gap-1">
            <span className="text-lg leading-snug font-semibold text-zinc-50 line-clamp-2">{movie.title}</span>
            <span className="text-sm text-zinc-400">{date}, {first(night.selector)}'s pick</span>
            <span className="text-sm text-zinc-400 flex gap-3">
              {!sealed && average !== null && <span>Club <span className="font-semibold text-amber-500">{average.toFixed(1)}★</span></span>}
              {mine && <span>You <span className="font-semibold text-zinc-100">{fmt(mine.rating)}★</span></span>}
              {sealed && <span>Rate it to see the reviews</span>}
            </span>
          </span>
          <ChevronDown className={`w-5 h-5 text-zinc-400 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>

        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              id="last-time-details"
              initial={{ height: reduce ? "auto" : 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: reduce ? "auto" : 0, opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="overflow-hidden"
            >
              <div className="px-3 pb-4 flex flex-col gap-5">
                <div className="px-1 flex flex-col gap-1.5 text-zinc-200">
                  {facts && <p className="text-[15px] text-zinc-400">{facts}</p>}
                  {movie.overview && <ClampedText text={movie.overview} lines={3} className="leading-relaxed" />}
                </div>

                {isAuthenticGatheringPhoto(overview?.imageUrl) && (
                  <div className="rounded-2xl overflow-hidden">
                    <GatheringPhoto src={overview!.imageUrl!} alt={`The club on the night of ${movie.title}`} />
                  </div>
                )}

                {overview ? (
                  <div className="paper rounded-2xl p-4 flex flex-col gap-2">
                    <p className="text-sm text-zinc-400">{first(overview.author || "Ash")}'s recap</p>
                    <h3 className="font-serif text-2xl leading-tight text-zinc-50">{overview.title}</h3>
                    <ClampedText text={overview.content} lines={6} more="Read the rest" className="leading-relaxed" />
                  </div>
                ) : (
                  <p className="px-1 text-zinc-400">Ash's recap is on its way.</p>
                )}

                {written.length > 0 && (
                  <ul className="px-1 divide-y divide-zinc-800">
                    {written.map((r) => (
                      <li key={r.id} className="py-4 first:pt-0 flex flex-col gap-2">
                        <div className="flex items-center gap-3">
                          <Avatar user={userFor(r.user)} name={r.user} className="w-8 h-8" badgeSize="sm" />
                          <span className="flex-1 font-semibold text-zinc-100">{r.guestId ? r.user : first(r.user)}</span>
                          <Stars rating={r.rating} />
                        </div>
                        {r.isStarred && <span className="self-start"><FavouriteStamp /></span>}
                        <ClampedText text={r.comment} lines={3} className="leading-relaxed text-zinc-200" />
                        <ReviewReactions review={r} users={users} currentUser={currentUser} onReact={react} />
                      </li>
                    ))}
                  </ul>
                )}

                {error && <p role="alert" className="px-1 text-red-300">{error}</p>}

                <button type="button" onClick={() => onOpenFilm(night.id)} className="min-h-12 rounded-2xl border border-zinc-600 hover:border-amber-500 text-zinc-100 font-semibold flex items-center justify-center gap-1 cursor-pointer">
                  Open the film page
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}
