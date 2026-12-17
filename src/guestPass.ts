// Guest passes let a friend join for one night. Shared by the site and the server.
export const GUEST_PASS_DAYS = 7;

// What a signed-in guest carries: the one night they can review
export interface GuestInfo {
  nightId: string;
}

// A pass as the admins see it
export interface GuestPass {
  id: string;
  code: string;
  nightId: string;
  filmTitle: string | null;
  nightDate: string | null;
  endsAt: string;
  name?: string;
  emailedAt?: string;
  status: "waiting" | "active" | "ended" | "cancelled";
  reviewed: boolean;
}

// A pass works from the moment it's made and ends a week after the film night.
// If the night is moved, the pass moves with it.
export const guestPassEnds = (nightDate: string) => new Date(new Date(nightDate).getTime() + GUEST_PASS_DAYS * 86400000);
