// Keeps a half-written review on the phone, so closing the sheet by accident (or a stray swipe)
// doesn't lose it. Cleared once the review is posted.
export interface ReviewDraft {
  rating: number;
  comment: string;
}

const key = (id: string) => `movie_club_review_draft_${id}`;

export function readDraft(id: string): ReviewDraft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(key(id)) || "null");
    return draft && typeof draft.comment === "string" && typeof draft.rating === "number" ? draft : null;
  } catch {
    return null;
  }
}

export function saveDraft(id: string, draft: ReviewDraft | null) {
  try {
    if (draft) localStorage.setItem(key(id), JSON.stringify(draft));
    else localStorage.removeItem(key(id));
  } catch {}
}
