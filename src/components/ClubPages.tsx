import React from "react";
import { MovieNight, NightOverview, Review, User, isBeforeDataLoss } from "../types.ts";
import { draftIdFor } from "../reviewDrafts.ts";
import FilmPage from "./FilmPage.tsx";
import MemberPage from "./MemberPage.tsx";
import ReviewForm from "./ReviewForm.tsx";
import Sheet from "./Sheet.tsx";

// What the card can show. Opening one from another adds it to the list; Back takes it off again.
export type ClubPage = { type: "film"; id: string } | { type: "member"; name: string } | { type: "review"; nightId: string; reviewId?: string };

const pageKey = (p: ClubPage) => (p.type === "film" ? `film-${p.id}` : p.type === "member" ? `member-${p.name}` : `review-${p.nightId}-${p.reviewId || "new"}`);

interface ClubPagesProps {
  pages: ClubPage[];
  onOpen: (page: ClubPage) => void;
  onBack: () => void;
  onClose: () => void;
  nights: MovieNight[];
  reviews: Review[];
  // Without the ones still hidden from this member
  openReviews: Review[];
  sealedNightIds: Set<string>;
  overviews: NightOverview[];
  members: User[];
  currentUser: User;
  themeNameFor: (nightId: string) => string | undefined;
  onAddReview: (movieNightId: string, user: string, rating: number, comment: string) => Promise<void>;
  onEditReview: (id: string, rating: number, comment: string) => Promise<void>;
  onDeleteReview: (id: string) => Promise<void>;
  onToggleStarReview: (id: string) => Promise<void>;
  onReact: (reviewId: string, emoji: string) => Promise<void>;
  onDeleteOverview: (id: string) => Promise<void>;
  onUpdateOverviewImage: (overviewId: string, imageUrl: string) => Promise<void>;
  onDeleteOverviewImage: (overviewId: string) => Promise<void>;
}

// Films, members and the review form, all in one card, so a pop-up never opens over another.
// Pages you've come from stay behind the current one, just as you left them.
export default function ClubPages({ pages, onOpen, onBack, onClose, nights, reviews, openReviews, sealedNightIds, overviews, members, currentUser, themeNameFor, onAddReview, onEditReview, ...film }: ClubPagesProps) {
  const top = pages[pages.length - 1];
  const first = (name: string) => name.split(" ")[0];
  const nightFor = (p: ClubPage) => nights.find((n) => n.movie && n.id === (p.type === "film" ? p.id : p.type === "review" ? p.nightId : ""));
  const label = top.type === "member" ? `${first(top.name)}'s page` : nightFor(top)?.movie?.title || "Film";

  return (
    <Sheet label={label} onClose={onClose} onBack={pages.length > 1 ? onBack : undefined} page={`${pages.length}-${pageKey(top)}`} depth={pages.length} tall wide flush>
      {pages.map((page, i) => {
        const active = i === pages.length - 1;
        const night = nightFor(page);
        let content: React.ReactNode = null;

        if (page.type === "film" && night) {
          content = (
            <FilmPage
              night={night}
              active={active}
              reviews={reviews}
              sealed={sealedNightIds.has(night.id)}
              overviews={overviews}
              users={members}
              currentUser={currentUser}
              themeName={themeNameFor(night.id)}
              onOpenMember={(name) => onOpen({ type: "member", name })}
              onWriteReview={(reviewId) => onOpen({ type: "review", nightId: night.id, reviewId })}
              {...film}
            />
          );
        } else if (page.type === "member") {
          const member = members.find((u) => u.name.toLowerCase() === page.name.toLowerCase());
          if (member) content = <MemberPage member={member} nights={nights} reviews={openReviews} isSelf={member.username === currentUser.username} onOpenFilm={(id) => onOpen({ type: "film", id })} />;
        } else if (page.type === "review" && night) {
          const review = reviews.find((r) => r.id === page.reviewId);
          const someoneElses = review && review.user !== currentUser.name;
          content = (
            <ReviewForm
              night={night}
              editing={!!review}
              heading={someoneElses ? `${first(review.user)}'s review of ${night.movie!.title}` : undefined}
              draftId={draftIdFor(currentUser.username, someoneElses ? review.id : night.id)}
              commentOptional={isBeforeDataLoss(night.date)}
              initialRating={review?.rating}
              initialComment={review?.comment}
              onDone={onBack}
              onSubmit={(rating, comment) => (review ? onEditReview(review.id, rating, comment) : onAddReview(night.id, currentUser.name, rating, comment))}
            />
          );
        }
        return (
          <div key={`${i}-${pageKey(page)}`} hidden={!active} className="px-4 sm:px-6">
            {content}
          </div>
        );
      })}
    </Sheet>
  );
}
