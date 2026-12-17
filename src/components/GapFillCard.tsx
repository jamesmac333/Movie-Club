import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import { ChevronDown, ChevronRight, PenLine } from "lucide-react";
import { MovieNight, Review, User, DATA_LOSS_DATE } from "../types.ts";
import { gapFillProgress } from "../clubStats.ts";
import { usePromptTurn } from "../openSheets.ts";
import { draftIdFor, readDraft } from "../reviewDrafts.ts";
import ReviewSheet from "./ReviewSheet.tsx";
import GapsCelebration from "./GapsCelebration.tsx";

interface GapFillCardProps {
  nights: MovieNight[];
  reviews: Review[];
  currentUser: User;
  onAddReview: (movieNightId: string, user: string, rating: number, comment: string) => Promise<void>;
}

// Reviews from before the data loss were wiped. This is a task each member chips away at:
// every lost night needs a rating and a few words. Finished nights drop off,
// and finishing the lot sets off fireworks, earns a badge on the member's photo and unlocks changing it.
export default function GapFillCard({ nights, reviews, currentUser, onAddReview }: GapFillCardProps) {
  const [sheet, setSheet] = useState<{ night: MovieNight; rating: number } | null>(null);
  const [celebrating, setCelebrating] = useState(false);
  // Always starts as one line, so the next film is the first thing on Home
  const [open, setOpen] = useState(false);
  const hadGaps = useRef(false);

  const progress = gapFillProgress(nights, reviews, currentUser.name, DATA_LOSS_DATE);
  const myReview = (nightId: string) => reviews.find((r) => r.movieNightId === nightId && r.user === currentUser.name);

  // Celebrate only when the last gap is filled in front of the member, not on later visits
  useEffect(() => {
    if (progress.remaining.length > 0) hadGaps.current = true;
    else if (hadGaps.current && progress.complete) {
      hadGaps.current = false;
      setCelebrating(true);
    }
  }, [progress.remaining.length, progress.complete]);

  // Waits for the review card to slide away first
  const showFireworks = usePromptTurn(celebrating ? "gaps" : null);

  const celebration = (
    <AnimatePresence>
      {showFireworks && <GapsCelebration firstName={currentUser.name.split(" ")[0]} filmCount={progress.total} onClose={() => setCelebrating(false)} />}
    </AnimatePresence>
  );

  if (progress.total === 0 || progress.complete) return celebration;

  const left = progress.remaining.length;

  // Red, so it reads as a job to finish rather than a permanent part of Home
  return (
    <section aria-labelledby="gap-fill" className="bg-[#3d1410] border-2 border-red-700 rounded-2xl overflow-hidden">
      <button type="button" aria-expanded={open} aria-controls="gap-fill-list" onClick={() => setOpen(!open)} className="w-full min-h-14 px-4 py-2 flex items-center gap-3 text-left cursor-pointer">
        <PenLine className="w-5 h-5 text-zinc-50 shrink-0" aria-hidden="true" />
        <h2 id="gap-fill" className="flex-1 min-w-0 font-semibold text-zinc-50">{left} review{left === 1 ? "" : "s"} to fill in</h2>
        <span className="text-sm text-zinc-200 shrink-0">{progress.done} of {progress.total} done</span>
        <ChevronDown className={`w-5 h-5 text-zinc-200 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>

      {open && (
        <div id="gap-fill-list">
          <p className="px-4 pb-3 text-[15px] leading-relaxed text-zinc-100">
            These were lost in October. Fill them all in to unlock changing your profile picture and earn a badge.
          </p>
          <ul className="border-t border-red-700/60">
            {progress.remaining.map((night) => {
              const mine = myReview(night.id);
              return (
                <li key={night.id} className="border-b border-red-700/60 last:border-b-0">
                  <button type="button" onClick={() => setSheet({ night, rating: mine?.rating || 0 })} className="w-full min-h-14 px-4 py-2 flex items-center gap-3 text-left hover:bg-black/20 cursor-pointer">
                    {night.movie!.posterUrl ? (
                      <img src={night.movie!.posterUrl} alt="" className="w-8 aspect-[2/3] rounded object-cover shrink-0" referrerPolicy="no-referrer" />
                    ) : (
                      <span className="w-8 aspect-[2/3] rounded bg-slate shrink-0" />
                    )}
                    <span className="min-w-0 flex-1 font-medium text-zinc-100 leading-snug break-words">{night.movie!.title}</span>
                    <span className="shrink-0 flex items-center gap-0.5 text-sm font-semibold text-amber-200">
                      {readDraft(draftIdFor(currentUser.username, night.id)) ? "Finish" : mine ? "Add words" : "Review"}
                      <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <AnimatePresence>
        {sheet && (
          <ReviewSheet
            night={sheet.night}
            draftId={draftIdFor(currentUser.username, sheet.night.id)}
            initialRating={sheet.rating}
            initialComment={myReview(sheet.night.id)?.comment || ""}
            onClose={() => setSheet(null)}
            onSubmit={(rating, comment) => onAddReview(sheet.night.id, currentUser.name, rating, comment)}
          />
        )}
      </AnimatePresence>
      {celebration}
    </section>
  );
}
