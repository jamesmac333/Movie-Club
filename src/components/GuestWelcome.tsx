import React from "react";
import { MovieNight, Review, User } from "../types.ts";
import { hasHappened } from "../clubStats.ts";
import { guestPassEnds } from "../guestPass.ts";

// Home, for guests: what their pass is for and how long it lasts
export default function GuestWelcome({ currentUser, nights, reviews }: { currentUser: User; nights: MovieNight[]; reviews: Review[] }) {
  const night = nights.find((n) => n.id === currentUser.guest?.nightId);
  if (!night) return null;
  const film = night.movie?.title || "the next film";
  const day = (d: Date) => d.toLocaleDateString("en-NZ", { weekday: "long", day: "numeric", month: "long" }).replace(",", "");
  const reviewed = reviews.some((r) => r.movieNightId === night.id && r.user === currentUser.name);
  return (
    <section aria-labelledby="guest-welcome" className="paper rounded-2xl px-5 py-4">
      <h2 id="guest-welcome" className="font-serif text-2xl">Welcome, {currentUser.name.split(" ")[0]}</h2>
      <p className="mt-1 leading-relaxed">
        {reviewed
          ? `Thanks for your review of ${film}.`
          : hasHappened(night)
            ? `You're our guest for ${film}. Post your review to see what everyone else thought.`
            : `You're our guest for ${film}, ${day(new Date(night.date))} at 7 pm. You can review it here after the film.`}{" "}
        Your pass lasts until {day(guestPassEnds(night.date))}.
      </p>
    </section>
  );
}
