import React, { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { MovieNight } from "../types.ts";
import { readDraft, saveDraft } from "../reviewDrafts.ts";
import Sheet from "./Sheet.tsx";
import StarInput from "./StarInput.tsx";

interface ReviewSheetProps {
  night: MovieNight;
  // Changing a review that's already posted
  editing?: boolean;
  heading?: string;
  // What an unfinished review is kept under: the night for a new one, the review when editing
  draftId?: string;
  initialRating?: number;
  initialComment?: string;
  // Older nights can be rated from memory without words
  commentOptional?: boolean;
  onSubmit: (rating: number, comment: string) => Promise<void>;
  onClose: () => void;
}

// Slide-up panel for writing a review: big tappable stars (with halves) and a comment box
export default function ReviewSheet({ night, editing = false, heading, draftId = night.id, initialRating = 0, initialComment = "", commentOptional = false, onSubmit, onClose }: ReviewSheetProps) {
  const [draft] = useState(() => readDraft(draftId));
  const [rating, setRating] = useState(draft?.rating || initialRating);
  const [comment, setComment] = useState(draft?.comment || initialComment);
  const restored = !!draft?.comment;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const title = night.movie?.title || "this film";
  const hostFirstName = night.selector.split(" ")[0];
  const date = new Date(night.date).toLocaleDateString("en-NZ", { weekday: "short", day: "numeric", month: "short" });

  useEffect(() => {
    if (saving) return;
    const changed = rating !== initialRating || comment !== initialComment;
    saveDraft(draftId, changed ? { rating, comment } : null);
  }, [rating, comment, saving]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rating) return setError("Tap the stars to give it a rating.");
    if (!comment.trim() && !commentOptional) return setError("Add a few words about it.");
    setSaving(true);
    setError("");
    try {
      await onSubmit(rating, comment.trim());
      saveDraft(draftId, null);
      onClose();
    } catch (err: any) {
      setError(err?.message || editing ? "Couldn't save your changes. Try again." : "Couldn't post your review. Please try again.");
      setSaving(false);
    }
  };

  return (
    <Sheet labelledBy="review-sheet-title" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-5">
        <div className="min-w-0">
          <p className="text-sm text-zinc-400">{date} · {hostFirstName}'s pick</p>
          <h2 id="review-sheet-title" className="font-serif text-2xl text-zinc-50 mt-1">{heading || `Your review of ${title}`}</h2>
          {restored && <p role="status" className="mt-1 text-sm text-zinc-300">We kept what you'd written.</p>}
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="slate text-zinc-400 mb-2">Your rating · {rating ? `${rating} out of 5` : "tap a star"}</legend>
          <StarInput value={rating} onChange={setRating} label="Your rating" size="lg" />
          <p className="text-xs text-zinc-500">Tap the left side of a star for a half, or slide along the stars.</p>
        </fieldset>

        <div className="flex flex-col gap-2">
          <label htmlFor="review-comment" className="slate text-zinc-400">What did you think?{commentOptional && <span className="normal-case tracking-normal font-normal text-zinc-500"> · optional</span>}</label>
          <textarea
            id="review-comment"
            rows={6}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={commentOptional ? "Whatever you remember, or leave it blank" : "The bit that got you, the bit that didn't…"}
            className="rounded-2xl border border-zinc-700 bg-zinc-950 text-zinc-100 text-base leading-relaxed p-4 resize-none focus:outline-none focus:ring-2 focus:ring-amber-500"
          />
        </div>

        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}

        <button
          type="submit"
          disabled={saving}
          className="min-h-14 rounded-2xl bg-red-700 hover:bg-red-600 disabled:opacity-60 text-ticket font-semibold text-lg flex items-center justify-center gap-2 cursor-pointer"
        >
          {saving && <Loader2 className="w-5 h-5 animate-spin" />}
          {editing ? (saving ? "Saving…" : "Save changes") : saving ? "Posting…" : "Post review"}
        </button>
      </form>
    </Sheet>
  );
}
