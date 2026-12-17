import React from "react";
import ReviewForm, { ReviewFormProps } from "./ReviewForm.tsx";
import Sheet from "./Sheet.tsx";

// The review form in a card of its own, for opening straight from a page.
// Inside the film card, ClubPages shows the form in the same card instead.
export default function ReviewSheet({ onClose, ...form }: Omit<ReviewFormProps, "onDone"> & { onClose: () => void }) {
  return (
    <Sheet labelledBy="review-sheet-title" onClose={onClose}>
      <ReviewForm {...form} onDone={onClose} />
    </Sheet>
  );
}
