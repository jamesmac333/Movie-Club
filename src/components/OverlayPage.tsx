import React from "react";
import { User } from "../types.ts";
import type { Room } from "../rooms.ts";
import { WithGapBadge } from "./GapBadge.tsx";
import { StarRow } from "./Motion.tsx";
import Sheet from "./Sheet.tsx";

// Film pages and member pages: a tall sheet over the current tab.
// Opening one from another stacks them, so closing the top one goes back to the one below.
export function OverlayPage({ label, room, canGoBack, onClose, footer, children }: { label: string; room: Room; canGoBack: boolean; onClose: () => void; footer?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Sheet label={label} room={room} back={canGoBack} onClose={onClose} footer={footer || undefined} tall wide flush>
      <div className="px-4 sm:px-6">{children}</div>
    </Sheet>
  );
}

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
