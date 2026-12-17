import React, { useState } from "react";
import { ChevronRight, Image as ImageIcon } from "lucide-react";
import { DATA_LOSS_NOTE, MovieNight, NightOverview, Review, User, isAuthenticGatheringPhoto, isBeforeDataLoss } from "../types.ts";
import { draftIdFor, readDraft } from "../reviewDrafts.ts";
import { filmRatings, hasHappened } from "../clubStats.ts";

interface MemoriesListProps {
  nights: MovieNight[];
  reviews: Review[];
  sealedNightIds: Set<string>;
  overviews: NightOverview[];
  currentUser: User;
  onOpenFilm: (nightId: string) => void;
}

const FILTERS = ["All", "Photos", "To review"] as const;
type Filter = (typeof FILTERS)[number];

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

// Every film the club has watched, newest first, one row each.
// The recap, photo and reviews live on the film page that a row opens.
export default function MemoriesList({ nights, reviews, sealedNightIds, overviews, currentUser, onOpenFilm }: MemoriesListProps) {
  const [filter, setFilter] = useState<Filter>("All");
  const canReview = (nightId: string) => !currentUser.guest || currentUser.guest.nightId === nightId;
  const thisYear = new Date().getFullYear();

  const films = nights
    .filter((n) => hasHappened(n))
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .map((night) => {
      const { average, ratings } = filmRatings(reviews, night.id);
      const date = new Date(night.date);
      return {
        night,
        mine: ratings.find((r) => r.user === currentUser.name),
        // The club's score stays hidden until you've posted yours
        club: sealedNightIds.has(night.id) ? null : average,
        hasPhoto: overviews.some((o) => o.movieNightId === night.id && isAuthenticGatheringPhoto(o.imageUrl)),
        date: date.toLocaleDateString("en-NZ", { day: "numeric", month: "short", ...(date.getFullYear() === thisYear ? {} : { year: "numeric" }) })
      };
    });

  const matches: Record<Filter, typeof films> = {
    All: films,
    Photos: films.filter((f) => f.hasPhoto),
    "To review": films.filter((f) => !f.mine && canReview(f.night.id))
  };
  const shown = matches[filter];

  return (
    <div className="flex flex-col gap-4 max-w-3xl mx-auto">
      <h1 className="text-4xl sm:text-5xl font-serif text-zinc-50">Memories</h1>

      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {FILTERS.filter((f) => f !== "To review" || !currentUser.guest).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={`min-h-11 px-4 rounded-full border font-medium cursor-pointer transition-colors ${filter === f ? "bg-amber-500 border-amber-500 text-zinc-950" : "border-zinc-700 text-zinc-100 hover:border-amber-500"}`}
          >
            {f}
            {f === "To review" && matches[f].length > 0 && ` (${matches[f].length})`}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="py-8 text-zinc-300">
          {filter === "To review" ? "You're all caught up." : filter === "Photos" ? "No photos yet. Ash adds one with each recap." : "Films show up here once we've watched them."}
        </p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {shown.map(({ night, mine, club, hasPhoto, date }) => (
            <li key={night.id}>
              <button type="button" onClick={() => onOpenFilm(night.id)} className="w-full bg-zinc-900 hover:bg-zinc-850 rounded-2xl p-2.5 pr-3 flex items-center gap-3.5 text-left cursor-pointer transition-colors">
                {night.movie!.posterUrl ? (
                  <img src={night.movie!.posterUrl} alt="" loading="lazy" className="w-14 sm:w-16 aspect-[2/3] rounded-lg object-cover shrink-0" referrerPolicy="no-referrer" />
                ) : (
                  <span className="w-14 sm:w-16 aspect-[2/3] rounded-lg bg-slate shrink-0" />
                )}
                <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                  <span className="text-[17px] leading-snug font-semibold text-zinc-100 line-clamp-2">{night.movie!.title}</span>
                  <span className="text-sm text-zinc-400">{date}, {night.selector.split(" ")[0]} hosted</span>
                  {mine ? (
                    <span className="text-sm text-zinc-400 flex gap-3">
                      <span>You <span className="font-semibold text-amber-500">{fmt(mine.rating)}★</span></span>
                      {club !== null && <span>Club <span className="font-semibold text-zinc-100">{club.toFixed(1)}★</span></span>}
                    </span>
                  ) : !canReview(night.id) ? (
                    club !== null && <span className="text-sm text-zinc-400">Club <span className="font-semibold text-zinc-100">{club.toFixed(1)}★</span></span>
                  ) : (
                    <span className="paper self-start mt-0.5 rounded-lg px-2.5 py-0.5 text-sm font-semibold">{readDraft(draftIdFor(currentUser.username, night.id)) ? "Finish your review" : "Add your review"}</span>
                  )}
                </span>
                {hasPhoto && (
                  <span className="text-amber-500 shrink-0">
                    <ImageIcon className="w-5 h-5" aria-hidden="true" />
                    <span className="sr-only">Has a photo from the night</span>
                  </span>
                )}
                <ChevronRight className="w-5 h-5 text-zinc-500 shrink-0" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {films.some((f) => isBeforeDataLoss(f.night.date)) && (
        <details className="text-sm text-zinc-400">
          <summary className="min-h-11 inline-flex items-center cursor-pointer">Why some older reviews are missing</summary>
          <p className="leading-relaxed">{DATA_LOSS_NOTE}</p>
        </details>
      )}
    </div>
  );
}
