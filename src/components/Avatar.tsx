import React from "react";
import { User } from "../types.ts";
import { WithGapBadge } from "./GapBadge.tsx";
import { StarRow } from "./Motion.tsx";

export function Avatar({ user, name, className, badgeSize = "md" }: { user?: User; name: string; className: string; badgeSize?: "sm" | "md" | "lg" }) {
  return (
    <WithGapBadge show={!!user?.hasGapBadge} size={badgeSize}>
      {user?.avatarUrl ? (
        <img src={user.avatarUrl} alt="" className={`${className} rounded-full object-cover shrink-0`} referrerPolicy="no-referrer" />
      ) : (
        <span className={`${className} rounded-full bg-slate text-zinc-100 text-xs font-semibold flex items-center justify-center shrink-0`}>{name.substring(0, 2).toUpperCase()}</span>
      )}
    </WithGapBadge>
  );
}

export function Stars({ rating }: { rating: number }) {
  return <StarRow rating={rating} />;
}
