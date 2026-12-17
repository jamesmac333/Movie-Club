// Saves a review on the phone as it's being written, on every tap and keystroke, so it's still there
// after closing the card, the app or the browser. Cleared once the review is posted.
// Kept per member, in case two people share a phone.
export interface ReviewDraft {
  rating: number;
  comment: string;
}

// Your own review of a night has one draft, wherever you open it from
export const draftIdFor = (username: string, nightId: string) => `${username.toLowerCase()}_${nightId}`;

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
