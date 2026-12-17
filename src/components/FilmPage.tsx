import React, { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Camera, Loader2, Lock, PenLine, Play, Star, Trash2 } from "lucide-react";
import { MovieNight, Review, NightOverview, User, isAuthenticGatheringPhoto, isBeforeDataLoss } from "../types.ts";
import GatheringPhoto from "./GatheringPhoto.tsx";
import ClampedText from "./ClampedText.tsx";
import { filmRatings, hasHappened } from "../clubStats.ts";
import { compressPhoto } from "../compressPhoto.ts";
import ReviewReactions from "./ReviewReactions.tsx";
import ReviewSheet from "./ReviewSheet.tsx";
import { Avatar, OverlayPage, Stars } from "./OverlayPage.tsx";
import { FavouriteStamp, dealt, useJustRevealed } from "./Motion.tsx";

interface FilmPageProps {
  night: MovieNight;
  reviews: Review[];
  sealed: boolean;
  overviews: NightOverview[];
  users: User[];
  currentUser: User;
  canGoBack: boolean;
  onClose: () => void;
  onOpenMember: (name: string) => void;
  onAddReview: (movieNightId: string, user: string, rating: number, comment: string) => Promise<void>;
  onEditReview: (id: string, rating: number, comment: string) => Promise<void>;
  onDeleteReview: (id: string) => Promise<void>;
  onToggleStarReview: (id: string) => Promise<void>;
  onReact: (reviewId: string, emoji: string) => Promise<void>;
  onDeleteOverview: (id: string) => Promise<void>;
  onUpdateOverviewImage: (overviewId: string, imageUrl: string) => Promise<void>;
  onDeleteOverviewImage: (overviewId: string) => Promise<void>;
  // The rotation theme this pick had to fit
  themeName?: string;
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const first = (name: string) => name.split(" ")[0];

// The one place for a club night: the photo, everyone's ratings, Ash's recap and the reviews
export default function FilmPage({ night, reviews, sealed, overviews, users, currentUser, canGoBack, onClose, onOpenMember, onAddReview, onEditReview, onDeleteReview, onToggleStarReview, onReact, onDeleteOverview, onUpdateOverviewImage, onDeleteOverviewImage, themeName }: FilmPageProps) {
  // "new", or the review being edited
  const [sheet, setSheet] = useState<"new" | Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const reduce = useReducedMotion();
  // Posting your review unlocks everyone else's: deal them out
  const dealing = useJustRevealed(sealed ? [night.id] : []).has(night.id);

  const movie = night.movie!;
  const all = filmRatings(reviews, night.id);
  const { ratings, average } = sealed ? { ratings: [], average: null } : all;
  const mine = reviews.find((r) => r.movieNightId === night.id && r.user === currentUser.name);
  const notRated = users.filter((u) => !ratings.some((r) => r.user === u.name));
  const overview = overviews.find((o) => o.movieNightId === night.id);
  const hasPhoto = isAuthenticGatheringPhoto(overview?.imageUrl);
  const userFor = (name: string) => users.find((u) => u.name === name);
  const watched = hasHappened(night);
  const username = currentUser.username.toLowerCase();
  const isAsh = username === "ash" || currentUser.isAsh === true;
  const isAdmin = !!currentUser.isAdmin || username === "james" || isAsh;

  const date = new Date(night.date).toLocaleDateString("en-NZ", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const facts = [movie.year, movie.runtime ? `${Math.floor(movie.runtime / 60)}h ${movie.runtime % 60}m` : null, movie.director].filter(Boolean).join(" · ");
  // Ash's favourite first, then highest rating down
  const written = ratings.filter((r) => r.comment).sort((a, b) => Number(!!b.isStarred) - Number(!!a.isStarred));

  const run = async (action: () => Promise<void>, failed: string) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err: any) {
      setError(err?.message || failed);
    } finally {
      setBusy(false);
    }
  };

  const react = async (reviewId: string, emoji: string) => {
    setError("");
    try {
      await onReact(reviewId, emoji);
    } catch (err: any) {
      setError(err?.message || "Couldn't save your reaction. Try again.");
    }
  };

  const changePhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !overview) return;
    if (!file.type.startsWith("image/")) return setError("Choose a photo, like a JPG or PNG.");
    if (file.size > 25 * 1024 * 1024) return setError("That photo is over 25 MB. Choose a smaller one.");
    run(async () => onUpdateOverviewImage(overview.id, await compressPhoto(file)), "Couldn't save the photo. Try again.");
  };

  const quiet = "min-h-11 px-2 text-sm font-medium text-zinc-400 hover:text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50";

  const icon = "w-11 h-11 rounded-xl text-zinc-400 hover:text-zinc-100 flex items-center justify-center cursor-pointer disabled:opacity-50";

  return (
    <OverlayPage
      label={movie.title}
      room="film"
      canGoBack={canGoBack}
      onClose={onClose}
      footer={watched && (
        <>
        {error && <p role="alert" className="pb-3 text-center text-red-300">{error}</p>}
        <button type="button" onClick={() => setSheet(mine || "new")} className="w-full min-h-12 rounded-2xl bg-[#e3be8a] hover:bg-[#eac796] text-umber font-semibold flex items-center justify-center gap-2 cursor-pointer">
          <PenLine className="w-5 h-5" aria-hidden="true" />
          {mine ? "Edit your review" : "Add your review"}
        </button>
        </>
      )}
    >
      <div className="flex flex-col gap-6">
        {hasPhoto && (
          <div className="-mx-4 -mt-4 sm:mx-0 sm:mt-0 sm:rounded-2xl overflow-hidden">
            <GatheringPhoto src={overview!.imageUrl!} alt={`The club on the night of ${movie.title}`} />
          </div>
        )}

        <header className="flex gap-4 items-center">
          {movie.posterUrl && (
            <img src={movie.posterUrl} alt={`${movie.title} poster`} className={`${hasPhoto ? "w-20" : "w-28"} sm:w-36 aspect-[2/3] rounded-xl object-cover shrink-0`} referrerPolicy="no-referrer" />
          )}
          <div className="min-w-0 flex flex-col gap-1">
            <h1 className="font-serif text-3xl sm:text-5xl leading-tight text-zinc-50 break-words">{movie.title}</h1>
            <p className="text-[15px] text-zinc-400">
              <button type="button" onClick={() => onOpenMember(night.selector)} className="font-semibold text-zinc-100 hover:text-amber-500 cursor-pointer">{first(night.selector)}'s pick</button>, {date}
            </p>
            {facts && <p className="text-[15px] text-zinc-400">{facts}</p>}
            {themeName && <p className="text-[15px] text-amber-500">{themeName}</p>}
          </div>
        </header>

        {movie.trailerUrl && !watched && (
          <a href={movie.trailerUrl} target="_blank" rel="noopener noreferrer" className="self-start min-h-11 px-4 rounded-xl border border-zinc-700 text-zinc-100 hover:text-amber-500 inline-flex items-center gap-2">
            <Play className="w-4 h-4" aria-hidden="true" />
            Watch the trailer
          </a>
        )}

        {watched && (
          <section aria-labelledby="film-ratings" className="bg-zinc-900 rounded-2xl p-4 sm:p-6 flex flex-col gap-4">
            <div className="flex items-baseline justify-between gap-4">
              <h2 id="film-ratings" className="font-serif text-2xl text-zinc-50">The club's verdict</h2>
              {average !== null && <p className="text-2xl font-semibold text-amber-500">{average.toFixed(1)}★</p>}
            </div>
            {sealed ? (
              <p className="text-zinc-300 flex items-start gap-3">
                <Lock className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
                {all.ratings.length === 0 ? "No reviews yet. Be the first." : `${all.ratings.length} review${all.ratings.length === 1 ? " is" : "s are"} in. Post yours to see what everyone else thought.`}
              </p>
            ) : ratings.length === 0 ? (
              <p className="text-zinc-300">No ratings yet.</p>
            ) : (
              <>
                <ul className="grid grid-cols-6 gap-1">
                  {ratings.map((r) => (
                    <li key={r.id}>
                      <button type="button" onClick={() => onOpenMember(r.user)} aria-label={`${first(r.user)} gave it ${fmt(r.rating)} out of 5`} className="w-full flex flex-col items-center gap-1 cursor-pointer">
                        <Avatar user={userFor(r.user)} name={r.user} className="w-10 h-10 sm:w-12 sm:h-12" badgeSize="sm" />
                        <span className="text-sm font-semibold text-zinc-100">{fmt(r.rating)}★</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {notRated.length > 0 && <p className="text-sm text-zinc-400">Still to rate: {notRated.map((u) => first(u.name)).join(", ")}</p>}
              </>
            )}
          </section>
        )}

        {overview ? (
          <div className="flex flex-col gap-1">
            <section aria-labelledby="film-recap" className="paper rounded-2xl p-4 pb-5 sm:p-7 flex flex-col gap-3">
              <p className="flex items-center gap-2.5 text-[15px] text-zinc-400">
                <Avatar user={userFor(overview.author)} name={overview.author || "Ash"} className="w-7 h-7" badgeSize="sm" />
                {first(overview.author || "Ash")}'s recap
              </p>
              <h2 id="film-recap" className="font-serif text-2xl sm:text-3xl leading-tight text-zinc-50 break-words">{overview.title}</h2>
              <ClampedText text={overview.content} lines={8} more="Read the rest" className="text-base sm:text-[17px] leading-relaxed" />
            </section>
            {isAdmin && (
              <div className="flex flex-wrap items-center -ml-2">
                <button type="button" onClick={() => fileInput.current?.click()} disabled={busy} className={quiet}>
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Camera className="w-4 h-4" aria-hidden="true" />}
                  {hasPhoto ? "Change photo" : "Add photo"}
                </button>
                {hasPhoto && (
                  <button type="button" disabled={busy} onClick={() => confirm("Remove the photo from this night?") && run(() => onDeleteOverviewImage(overview.id), "Couldn't remove the photo.")} className={quiet}>
                    Remove photo
                  </button>
                )}
                <button type="button" disabled={busy} onClick={() => confirm("Delete this recap? This can't be undone.") && run(() => onDeleteOverview(overview.id), "Couldn't delete the recap.")} className={quiet}>
                  Delete recap
                </button>
                <input type="file" ref={fileInput} onChange={changePhoto} accept="image/*" className="hidden" />
              </div>
            )}
          </div>
        ) : watched && (
          <p className="text-zinc-400">
            {isBeforeDataLoss(night.date) ? "This night's recap and photo were lost in the October data loss." : "Ash's recap is on its way."}
            {isAdmin && " You can write it in Admin."}
          </p>
        )}

        {written.length > 0 && (
          <section aria-labelledby="film-reviews" className="flex flex-col gap-3">
            <h2 id="film-reviews" className="font-serif text-2xl sm:text-3xl text-zinc-50">Reviews</h2>
            <ul className="flex flex-col gap-3">
              {written.map((r, i) => {
                const canEdit = r.user === currentUser.name || isAdmin;
                return (
                  <motion.li key={r.id} {...dealt(i, dealing, reduce)} className="bg-zinc-900 rounded-2xl p-4 sm:p-6 flex flex-col gap-3">
                    <div className="flex items-center gap-3">
                      <Avatar user={userFor(r.user)} name={r.user} className="w-9 h-9" badgeSize="sm" />
                      <span className="flex-1 min-w-0 font-semibold text-zinc-100 truncate">{first(r.user)}</span>
                      <Stars rating={r.rating} />
                    </div>
                    <AnimatePresence initial={false}>{r.isStarred && <span className="self-start"><FavouriteStamp /></span>}</AnimatePresence>
                    <ClampedText
                      text={r.comment}
                      lines={5}
                      className="text-base leading-relaxed text-zinc-200"
                      actions={(isAsh || canEdit) && (
                        <span className="flex items-center -mr-2">
                          {isAsh && (
                            <button type="button" disabled={busy} aria-pressed={!!r.isStarred} aria-label={r.isStarred ? `Remove ${first(r.user)}'s review as your favourite` : `Make ${first(r.user)}'s review your favourite`} onClick={() => run(() => onToggleStarReview(r.id), "Couldn't change your favourite.")} className={icon}>
                              <Star className={`w-[18px] h-[18px] ${r.isStarred ? "fill-current text-amber-500" : ""}`} aria-hidden="true" />
                            </button>
                          )}
                          {canEdit && (
                            <>
                              <button type="button" onClick={() => setSheet(r)} aria-label={`Edit ${first(r.user)}'s review`} className={icon}>
                                <PenLine className="w-4 h-4" aria-hidden="true" />
                              </button>
                              <button type="button" disabled={busy} aria-label={`Delete ${first(r.user)}'s review`} onClick={() => confirm(`Delete ${r.user === currentUser.name ? "your" : `${first(r.user)}'s`} review? This can't be undone.`) && run(() => onDeleteReview(r.id), "Couldn't delete the review.")} className={icon}>
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </>
                          )}
                        </span>
                      )}
                    />
                    <ReviewReactions review={r} users={users} currentUser={currentUser} onReact={react} />
                  </motion.li>
                );
              })}
            </ul>
          </section>
        )}
      </div>

      {createPortal(
        <AnimatePresence>
          {sheet && (
            <ReviewSheet
              night={night}
              commentOptional={isBeforeDataLoss(night.date)}
              editing={sheet !== "new"}
              heading={sheet !== "new" && sheet.user !== currentUser.name ? `${first(sheet.user)}'s review of ${movie.title}` : undefined}
              initialRating={sheet === "new" ? 0 : sheet.rating}
              initialComment={sheet === "new" ? "" : sheet.comment}
              onClose={() => setSheet(null)}
              onSubmit={(rating, comment) => (sheet === "new" ? onAddReview(night.id, currentUser.name, rating, comment) : onEditReview(sheet.id, rating, comment))}
            />
          )}
        </AnimatePresence>,
        document.body
      )}
    </OverlayPage>
  );
}
