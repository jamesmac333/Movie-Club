import React, { useState, useEffect } from "react";
import { MovieNight, User, MOVIE_CLUB_USERS, PublicRotationTheme } from "../types.ts";
import { Film, Search, Sparkles, AlertCircle, RefreshCw, Play, Undo2 } from "lucide-react";
import { themeForNight } from "../rotationThemes.ts";
import { motion } from "motion/react";
import PaletteStrip from "./PaletteStrip.tsx";
import { FlipText } from "./Motion.tsx";
import { MarqueeBulbs } from "./LightsDown.tsx";
import { showingNow } from "../clubStats.ts";
import { TICKET_LANDED_EVENT } from "./SelectionAlertModal.tsx";
import AddToCalendarButton from "./AddToCalendarButton.tsx";

interface NextMovieHeroProps {
  nights: MovieNight[];
  currentUser: User | null;
  onChooseMovie: (id: string, title: string, selector: string) => Promise<void>;
  onResetMovie: (id: string) => Promise<void>;
  rotationThemes?: PublicRotationTheme[];
  users?: User[];
}

export default function NextMovieHero({ nights, currentUser, onChooseMovie, onResetMovie, rotationThemes = [], users = MOVIE_CLUB_USERS }: NextMovieHeroProps) {
  const [showPlot, setShowPlot] = useState(false);
  const [movieInput, setMovieInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingReset, setLoadingReset] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0 });

  // Lights up for a moment when the ticket from the new-film pop-up lands here
  const [caught, setCaught] = useState(0);
  useEffect(() => {
    const onLanded = () => setCaught((n) => n + 1);
    window.addEventListener(TICKET_LANDED_EVENT, onLanded);
    return () => window.removeEventListener(TICKET_LANDED_EVENT, onLanded);
  }, []);

  // Auto-clear confirmation state after 4 seconds
  useEffect(() => {
    if (!confirmReset) return;
    const timer = setTimeout(() => {
      setConfirmReset(false);
    }, 4000);
    return () => clearTimeout(timer);
  }, [confirmReset]);

  // Find the next upcoming scheduled night (chronologically, date is in the future)
  // A night stays "next" until four hours after it starts; then the following one takes over
  // A night being shown right now stays here even if it's already been marked watched
  const nextNight = showingNow(nights) || nights
    .filter(n => n.status === "scheduled" && new Date(n.date).getTime() > Date.now() - 4 * 3600000)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())[0] ||
    nights
    .filter(n => n.status === "scheduled")
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())[0] ||
    nights.filter(n => n.movie === null)[0] || 
    nights[nights.length - 1]; // fallback

  const selectorUser = nextNight ? users.find(
    u => u.name.toLowerCase() === nextNight.selector.toLowerCase() ||
         u.username.toLowerCase() === nextNight.selector.toLowerCase()
  ) : null;

  const isNextSelector = currentUser && nextNight && nextNight.selector.toLowerCase() === currentUser.name.toLowerCase();
  const isAdmin = currentUser?.isAdmin || false;
  const canSelect = isNextSelector || isAdmin;
  const canReset = isNextSelector || isAdmin;

  // Countdown timer to the next movie night
  useEffect(() => {
    if (!nextNight) return;

    // Work it out straight away, so the label doesn't start at "now"
    const tick = () => {
      const now = new Date().getTime();
      const eventTime = new Date(nextNight.date).getTime();
      const difference = eventTime - now;

      if (difference <= 0) {
        setTimeLeft({ days: 0, hours: 0, minutes: 0, seconds: 0 });
      } else {
        const days = Math.floor(difference / (1000 * 60 * 60 * 24));
        const hours = Math.floor((difference % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
        const minutes = Math.floor((difference % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((difference % (1000 * 60)) / 1000);
        setTimeLeft({ days, hours, minutes, seconds });
      }
    };
    tick();
    const timer = setInterval(tick, 1000);

    return () => clearInterval(timer);
  }, [nextNight]);

  const handleSelectMovie = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movieInput.trim()) {
      setError("Please enter a movie title");
      return;
    }

    setError("");
    setSuccess("");
    setLoading(true);

    try {
      await onChooseMovie(nextNight.id, movieInput.trim(), nextNight.selector);
      setSuccess(`Successfully selected "${movieInput}"! Movie metadata was retrieved.`);
      setMovieInput("");
    } catch (e: any) {
      setError(e.message || "Failed to search and retrieve movie metadata. Try again!");
    } finally {
      setLoading(false);
    }
  };

  const handleResetMovieSelection = async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }

    setError("");
    setSuccess("");
    setLoadingReset(true);

    try {
      await onResetMovie(nextNight.id);
      setSuccess("Movie selection reset successfully!");
      setConfirmReset(false);
    } catch (e: any) {
      setError(e.message || "Failed to reset movie choice. Try again!");
    } finally {
      setLoadingReset(false);
    }
  };

  if (!nextNight) {
    return (
      <div className="bg-zinc-950 border border-zinc-900 rounded-2xl p-10 text-center">
        <Film className="w-12 h-12 text-zinc-500 mx-auto mb-4 animate-pulse" />
        <p className="text-zinc-400">All nights completed or no nights configured.</p>
      </div>
    );
  }

  const hasMovie = nextNight.movie !== null;
  const theme = themeForNight(nights, nextNight.id, rotationThemes);
  const sentBack = !hasMovie && nextNight.sentBack && (isNextSelector || isAdmin) ? nextNight.sentBack : null;

  const eventDate = new Date(nextNight.date);
  const shortDate = eventDate.toLocaleDateString("en-NZ", { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
  const shortTime = eventDate.toLocaleTimeString("en-NZ", { hour: "numeric", minute: "2-digit", hour12: true }).replace(":00", "");
  const hostFirstName = nextNight.selector.split(" ")[0];
  // Counts down in bigger steps when it's far off, and turns over like a flip clock as it changes
  const totalHours = timeLeft.days * 24 + timeLeft.hours;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const countdownLabel =
    timeLeft.days >= 2 ? `in ${plural(timeLeft.days, "day")}`
    : totalHours >= 1 ? `in ${plural(totalHours, "hour")}`
    : timeLeft.minutes >= 1 ? `in ${plural(timeLeft.minutes, "minute")}`
    : timeLeft.seconds > 0 ? "any minute"
    : "now";
  // 7 pm on the night: the card becomes a lit marquee
  const showing = hasMovie && !!showingNow([nextNight]);

  const hostPhoto = selectorUser?.avatarUrl ? (
    <img src={selectorUser.avatarUrl} alt="" className="w-8 h-8 shrink-0 rounded-full object-cover" referrerPolicy="no-referrer" />
  ) : (
    <span aria-hidden="true" className="w-8 h-8 shrink-0 rounded-full bg-red-800 text-ticket text-xs font-semibold flex items-center justify-center">{hostFirstName.slice(0, 2).toUpperCase()}</span>
  );
  const quiet = "min-h-11 text-sm font-medium text-zinc-400 hover:text-zinc-100 cursor-pointer";

  return (
    <motion.section
      aria-label="Next movie night"
      initial={{ opacity: 0, y: 25 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.21, 0.47, 0.32, 0.98] }}
      className="relative bg-zinc-900 paper-grain border border-zinc-800 rounded-3xl overflow-hidden mb-12 [--ticket-notch:var(--color-zinc-950)]"
    >
      {caught > 0 && (
        <motion.div
          key={caught}
          aria-hidden="true"
          initial={{ opacity: 0.9 }}
          animate={{ opacity: 0 }}
          transition={{ duration: 1.4, ease: "easeOut" }}
          className="pointer-events-none absolute inset-0 z-10 rounded-3xl ring-4 ring-inset ring-amber-400 bg-amber-400/10"
        />
      )}
      {showing ? (
        <div className="px-5 sm:px-8 pt-5 sm:pt-7 flex flex-col gap-3">
          <MarqueeBulbs />
          <motion.p
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 1.2, delay: 1.5 }}
            className="marquee-glow text-center font-serif text-3xl sm:text-4xl text-amber-300"
          >
            Tonight: {nextNight.movie!.title}
          </motion.p>
          <MarqueeBulbs />
        </div>
      ) : (
        <div className="flex items-baseline justify-between gap-3 px-5 sm:px-8 pt-5 sm:pt-7">
          <p className="slate text-amber-500 whitespace-nowrap">Now showing · <FlipText text={countdownLabel} /></p>
          <p className="text-sm text-zinc-100 font-medium whitespace-nowrap">{shortDate}, {shortTime}</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,340px)_minmax(0,1fr)] gap-4 md:gap-10 p-4 pb-3 sm:p-8 md:items-center">
        {/* Poster: the feature of the card */}
        <div className="flex flex-col gap-3">
          {hasMovie && nextNight.movie!.posterUrl ? (
            <img
              src={nextNight.movie!.posterUrl}
              alt={`${nextNight.movie!.title} poster`}
              className="w-full aspect-[2/3] object-cover rounded-2xl border border-zinc-700 shadow-[0_24px_50px_rgba(0,0,0,0.5)]"
              referrerPolicy="no-referrer"
            />
          ) : (
            <>
            {/* Before a film is picked: a short ticket instead of an empty poster, so the theme stays the focus */}
            {!hasMovie ? (
              <div className="w-full rounded-2xl border border-zinc-700 bg-slate shadow-[0_16px_36px_rgba(0,0,0,0.45)] flex items-center md:flex-col md:items-start gap-4 md:gap-5 p-4 md:p-6">
                {selectorUser?.avatarUrl ? (
                  <img src={selectorUser.avatarUrl} alt="" className="w-16 h-16 min-[400px]:w-20 min-[400px]:h-20 md:w-24 md:h-24 shrink-0 rounded-full object-cover border-2 border-amber-500" referrerPolicy="no-referrer" />
                ) : (
                  <span aria-hidden="true" className="w-16 h-16 min-[400px]:w-20 min-[400px]:h-20 md:w-24 md:h-24 shrink-0 rounded-full border-2 border-amber-500 bg-zinc-900 flex items-center justify-center font-serif text-4xl text-amber-300">
                    {hostFirstName.charAt(0)}
                  </span>
                )}
                <div className="min-w-0 flex flex-col gap-1">
                  <span className="slate text-amber-500">{hostFirstName}'s pick</span>
                  <p className="font-serif text-[1.6rem] min-[400px]:text-3xl md:text-4xl whitespace-nowrap leading-tight text-ticket">Still choosing…</p>
                  <p className="slate text-zinc-300">
                    {timeLeft.days}d {timeLeft.hours}h {timeLeft.minutes}m to go
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex w-full aspect-[2/3] rounded-2xl border border-zinc-700 bg-slate shadow-[0_24px_50px_rgba(0,0,0,0.5)] flex-col justify-between p-6">
                <span className="slate text-amber-500">No poster</span>
                <p className="font-serif text-5xl leading-[0.95] text-ticket">{nextNight.movie!.title}</p>
              </div>
            )}
            </>
          )}
          <PaletteStrip posterUrl={hasMovie ? nextNight.movie!.posterUrl : null} className="h-2 rounded" />
        </div>

        <div className="flex flex-col gap-3 md:gap-4 min-w-0">
          {hasMovie ? (
            <>
              <h1 className="font-serif text-3xl sm:text-5xl lg:text-7xl leading-[1.05] lg:leading-[0.95] text-zinc-50 break-words">
                {nextNight.movie!.title}
              </h1>
              {/* Two lines say it all: what it is, and whose night it is */}
              <p className="text-[15px] sm:text-base text-zinc-300">
                {[nextNight.movie!.year, nextNight.movie!.rating, nextNight.movie!.runtime ? `${Math.floor(nextNight.movie!.runtime / 60)}h ${nextNight.movie!.runtime % 60}m` : null].filter(Boolean).join(" · ")}
              </p>
              <div className="flex items-center gap-2.5">
                {hostPhoto}
                <p className="min-w-0 text-[15px] sm:text-base leading-snug text-zinc-300">
                  <span className="font-semibold text-zinc-100">{hostFirstName}'s pick</span>
                  {theme && <> for <span className="text-amber-500">{theme.name}</span></>}
                </p>
              </div>
              {nextNight.movie!.overview && <p className="hidden md:block text-base leading-relaxed text-zinc-300 max-w-xl">{nextNight.movie!.overview}</p>}
            </>
          ) : (
            <>
              <h1 className="font-serif text-4xl sm:text-5xl leading-tight text-zinc-50">It's {hostFirstName}'s turn to pick</h1>
              {theme ? (
                <div className="bg-amber-500/10 border border-amber-500/40 rounded-2xl p-4 max-w-xl flex flex-col gap-1">
                  <p className="slate text-amber-500 flex items-center gap-1.5"><Sparkles className="w-4 h-4" aria-hidden="true" />Rotation {theme.number} theme</p>
                  <p className="font-serif text-3xl sm:text-4xl leading-tight text-amber-200 break-words">{theme.name}</p>
                  {theme.description && <p className="text-sm sm:text-base text-zinc-300 whitespace-pre-wrap">{theme.description}</p>}
                  <p className="text-sm text-zinc-400 mt-1">{isNextSelector ? "Your pick has to fit it." : `${hostFirstName}'s pick has to fit it.`}</p>
                </div>
              ) : (
                <p className="text-sm sm:text-base leading-relaxed text-zinc-400 max-w-lg">
                  Hosting rotates every fortnight. Once {hostFirstName} chooses, the poster, plot and running time appear here.
                </p>
              )}
            </>
          )}

          {sentBack && (
            <div role="status" className="bg-red-950/40 border border-red-800 rounded-2xl p-4 max-w-xl flex gap-3">
              <Undo2 className="w-5 h-5 text-red-300 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-sm text-zinc-200">
                <p><span className="font-semibold">{sentBack.by.split(" ")[0]}</span> sent back <span className="font-semibold">{sentBack.title}</span> because it doesn't fit the theme.</p>
                {sentBack.note && <p className="mt-1 text-zinc-300">"{sentBack.note}"</p>}
                <p className="mt-1 text-zinc-400">{isNextSelector ? "Pick another film that fits." : `${hostFirstName} needs to pick another.`}</p>
              </div>
            </div>
          )}

          {!hasMovie && (
            <div className="flex items-center gap-2.5">
              {hostPhoto}
              <span className="text-[15px] text-zinc-200">{hostFirstName} is hosting</span>
            </div>
          )}

          {/* Host or admin: choose the film */}
          {!hasMovie && canSelect && (
            <form onSubmit={handleSelectMovie} className="bg-zinc-950/60 border border-zinc-800 rounded-2xl p-4 space-y-3 max-w-xl">
              <label htmlFor="movie-search" className="slate text-amber-500 block">
                {isNextSelector ? "Your turn: pick the film" : "Admin: pick the film"}
              </label>
              <div className="flex gap-2">
                <input
                  id="movie-search"
                  type="text"
                  placeholder="Film title, e.g. Gladiator"
                  value={movieInput}
                  onChange={(e) => setMovieInput(e.target.value)}
                  disabled={loading}
                  className="flex-1 min-w-0 h-12 bg-zinc-950 border border-zinc-700 rounded-xl px-4 text-base text-zinc-100 placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="h-12 px-5 rounded-xl bg-red-700 hover:bg-red-600 disabled:opacity-60 text-ticket font-semibold text-sm flex items-center gap-2 cursor-pointer"
                >
                  {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  {loading ? "Searching…" : "Choose"}
                </button>
              </div>
              {error && (
                <p className="flex items-center gap-1.5 text-sm text-red-400">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {error}
                </p>
              )}
              {success && <p className="text-sm text-emerald-400">{success}</p>}
            </form>
          )}
        </div>
      </div>

      {/* Ticket stub: the two things to do */}
      <div className="ticket-tear" aria-hidden="true"><span /></div>
      <div className="px-4 sm:px-8 pb-3 sm:pb-6 pt-2 flex flex-col gap-1">
        <div className="flex gap-2.5">
          <AddToCalendarButton className="flex-[1.5] sm:flex-none !px-3 sm:!px-5 whitespace-nowrap" />
          {hasMovie && nextNight.movie!.trailerUrl && (
            <a
              href={nextNight.movie!.trailerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 sm:flex-none min-h-12 px-4 rounded-2xl border border-zinc-600 hover:border-amber-500 text-zinc-100 font-medium flex items-center justify-center gap-2"
            >
              <Play className="w-4 h-4 fill-current" />
              Trailer
            </a>
          )}
        </div>
        {hasMovie && (
          <div className="flex flex-wrap items-center justify-between gap-x-4">
            {nextNight.movie!.overview && (
              <button type="button" aria-expanded={showPlot} onClick={() => setShowPlot(!showPlot)} className={`${quiet} md:hidden`}>
                {showPlot ? "Hide the plot" : "What's it about?"}
              </button>
            )}
            {canReset && (
              <button type="button" onClick={handleResetMovieSelection} disabled={loadingReset} className={`${quiet} disabled:opacity-50 ${confirmReset ? "!text-red-300" : ""}`}>
                {loadingReset ? "Clearing…" : confirmReset ? "Tap again to clear it" : "Change the pick"}
              </button>
            )}
            {showPlot && nextNight.movie!.overview && (
              <p className="md:hidden basis-full order-last pb-2 text-base leading-relaxed text-zinc-300">
                {nextNight.movie!.overview}
                {(nextNight.movie!.genre || nextNight.movie!.director) && (
                  <span className="block mt-2 text-sm text-zinc-400">{[nextNight.movie!.genre, nextNight.movie!.director && `directed by ${nextNight.movie!.director}`].filter(Boolean).join(", ")}</span>
                )}
              </p>
            )}
          </div>
        )}
        {hasMovie && (error || success) && (
          <p className={`text-sm ${error ? "text-red-400" : "text-emerald-400"}`}>{error || success}</p>
        )}
      </div>

    </motion.section>
  );
}
