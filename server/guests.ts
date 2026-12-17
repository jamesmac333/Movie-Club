import crypto from "crypto";
import type { Express, Request, Response } from "express";
import { DatabaseSchema, generateUniqueId, mutateDb, readDb } from "./db.ts";
import { guestPassEnds, GuestPass } from "../src/guestPass.ts";
import { nextClubNight } from "../src/clubStats.ts";
import { sendGuestPassEmail } from "./edm.ts";
import { clientAddress, createToken, loginRetryMinutes, recordLoginFailure, recordLoginSuccess } from "./auth.ts";

export interface GuestRecord {
  id: string;
  code: string;
  nightId: string;
  createdAt: string;
  createdBy: string;
  // What they typed when they first signed in
  name?: string;
  emailedAt?: string;
  cancelled?: boolean;
}

// A guest's session is signed for this username, which can't clash with a member's
export const GUEST_PREFIX = "guest:";

// No characters that get mixed up when read aloud or copied from a message
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const plain = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");
// How a guest appears everywhere on the site, so they're never mistaken for a member
export const guestName = (name: string) => `${name} (Guest)`;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Starts with a word from the film so it's easy to recognise; the random part is what keeps it private.
// No dash, so a double tap or long press on a phone selects the whole code.
function newCode(filmTitle: string | undefined, taken: string[]): string {
  const word = (filmTitle || "").toUpperCase().split(/[^A-Z]+/).find((w) => w.length >= 3 && w !== "THE") || "CLUB";
  for (;;) {
    const code = `${word.slice(0, 6)}${Array.from({ length: 6 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join("")}`;
    if (!taken.includes(code)) return code;
  }
}

function endsAt(db: DatabaseSchema, guest: GuestRecord): Date {
  return guestPassEnds(db.nights.find((n) => n.id === guest.nightId)?.date || guest.createdAt);
}

// The guest a session belongs to, or null once the pass has ended or been cancelled
export function activeGuest(username: string): GuestRecord | null {
  const db = readDb();
  const guest = (db.guests || []).find((g) => GUEST_PREFIX + g.id === username);
  return guest && guest.name && !guest.cancelled && endsAt(db, guest).getTime() > Date.now() ? guest : null;
}

// Everything a guest may change: their own review of their one night, once it's started.
// Returns why not, or null if it's fine. Anything not listed here is refused.
export function guestRefusal(guest: GuestRecord, req: Request): string | null {
  const db = readDb();
  const review = req.path.match(/^\/api\/reviews\/([^/]+)$/);
  if (review && (req.method === "PUT" || req.method === "DELETE")) {
    const mine = db.reviews.some((r) => r.id === decodeURIComponent(review[1]) && r.guestId === guest.id);
    return mine ? null : "Guests can only change their own review.";
  }
  if (req.method === "POST" && req.path === "/api/reviews") {
    const night = db.nights.find((n) => n.id === guest.nightId);
    if (req.body?.movieNightId !== guest.nightId || !night?.movie) return "Your guest pass is for reviewing one film night.";
    if (new Date(night.date).getTime() > Date.now()) return "You can review it once the film night has started.";
    return null;
  }
  return "Guests can look around and review their film night, but not change anything else.";
}

function forAdmins(db: DatabaseSchema, guest: GuestRecord): GuestPass {
  const night = db.nights.find((n) => n.id === guest.nightId);
  const ends = endsAt(db, guest);
  return {
    id: guest.id,
    code: guest.code,
    nightId: guest.nightId,
    filmTitle: night?.movie?.title || null,
    nightDate: night?.date || null,
    endsAt: ends.toISOString(),
    name: guest.name,
    emailedAt: guest.emailedAt,
    status: guest.cancelled ? "cancelled" : ends.getTime() <= Date.now() ? "ended" : guest.name ? "active" : "waiting",
    reviewed: db.reviews.some((r) => r.guestId === guest.id)
  };
}

class Refused extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const fail = (res: Response, error: unknown, fallback: string) => {
  if (error instanceof Refused) return res.status(error.status).json({ error: error.message });
  console.error(fallback, error);
  res.status(500).json({ error: fallback });
};

export function registerGuestRoutes(app: Express) {
  // Sign in with a pass. The first time sets the guest's name; after that the same code and name get them back in.
  app.post("/api/auth/guest", async (req: Request, res: Response) => {
    const code = plain(String(req.body?.code || "").slice(0, 40));
    const name = String(req.body?.name || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\(guest\)\s*$/i, "").replace(/\s+/g, " ").trim();
    const address = clientAddress(req);
    const attempt = `${GUEST_PREFIX}${address}`;
    const wait = loginRetryMinutes(attempt, address);
    if (wait > 0) return res.status(429).json({ error: `Too many tries. Wait ${wait} minute${wait === 1 ? "" : "s"}, then try again.` });
    if (!code) return res.status(400).json({ error: "Enter your guest code." });
    if (!name || name.length > 30) return res.status(400).json({ error: name ? "Use a shorter name, up to 30 letters." : "Enter your name." });

    try {
      const guest = await mutateDb((db) => {
        const found = (db.guests || []).find((g) => plain(g.code) === code);
        if (!found) {
          recordLoginFailure(attempt, address);
          throw new Refused(401, "That code isn't right. Check it and try again.");
        }
        if (found.cancelled || endsAt(db, found).getTime() <= Date.now()) throw new Refused(410, "This guest pass has ended.");
        if (found.name) {
          if (!same(found.name, name)) {
            recordLoginFailure(attempt, address);
            throw new Refused(409, "This pass has already been used. Enter the same name as last time.");
          }
          return found;
        }
        // Reviews are kept under a name, so two people on one night can't share one
        const taken =
          (db.guests || []).some((g) => g.nightId === found.nightId && g.name && same(g.name, name)) ||
          db.reviews.some((r) => r.movieNightId === found.nightId && same(r.user, guestName(name)));
        if (taken) throw new Refused(409, "Someone's already using that name. Add your last name or an initial.");
        found.name = name;
        return found;
      });
      recordLoginSuccess(attempt);
      const username = GUEST_PREFIX + guest.id;
      res.json({ user: { username, name: guestName(guest.name!), isAdmin: false, isAsh: false, guest: { nightId: guest.nightId } }, token: createToken(username) });
    } catch (error) {
      fail(res, error, "Couldn't sign you in. Try again.");
    }
  });

  // Admins only from here (see ADMIN_ROUTES in auth.ts)
  app.get("/api/admin/guests", (_req: Request, res: Response) => {
    const db = readDb();
    res.setHeader("Cache-Control", "no-store");
    res.json((db.guests || []).map((g) => forAdmins(db, g)).reverse());
  });

  app.post("/api/admin/guests", async (req: Request, res: Response) => {
    try {
      const pass = await mutateDb((db) => {
        const night = nextClubNight(db.nights);
        if (!night) throw new Refused(409, "There's no film night coming up.");
        db.guests = db.guests || [];
        const guest: GuestRecord = {
          id: generateUniqueId("guest"),
          code: newCode(night.movie?.title, db.guests.map((g) => g.code)),
          nightId: night.id,
          createdAt: new Date().toISOString(),
          createdBy: req.authUser!.name
        };
        db.guests.push(guest);
        return forAdmins(db, guest);
      });
      res.json(pass);
    } catch (error) {
      fail(res, error, "Couldn't make a guest pass.");
    }
  });

  app.post("/api/admin/guests/:id/email", async (req: Request, res: Response) => {
    const email = String(req.body?.email || "").trim();
    if (email.length > 200 || !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email)) return res.status(400).json({ error: "That email address doesn't look right." });
    try {
      const db = readDb();
      const guest = (db.guests || []).find((g) => g.id === req.params.id);
      if (!guest) throw new Refused(404, "That pass doesn't exist any more.");
      const status = forAdmins(db, guest).status;
      if (status === "ended" || status === "cancelled") throw new Refused(409, "That pass has ended.");
      const night = db.nights.find((n) => n.id === guest.nightId);
      if (!night) throw new Refused(409, "That film night isn't on the schedule any more.");
      await sendGuestPassEmail(email, { code: guest.code, night, from: req.authUser!.name, endsAt: endsAt(db, guest) });
      const pass = await mutateDb((fresh) => {
        const g = (fresh.guests || []).find((x) => x.id === guest.id);
        if (!g) throw new Refused(404, "That pass doesn't exist any more.");
        g.emailedAt = new Date().toISOString();
        return forAdmins(fresh, g);
      });
      res.json(pass);
    } catch (error) {
      fail(res, error, "The email didn't send. Share the code another way.");
    }
  });

  // Ends a pass early. The guest is signed out; any review they wrote stays.
  app.delete("/api/admin/guests/:id", async (req: Request, res: Response) => {
    try {
      const pass = await mutateDb((db) => {
        const guest = (db.guests || []).find((g) => g.id === req.params.id);
        if (!guest) throw new Refused(404, "That pass doesn't exist any more.");
        guest.cancelled = true;
        return forAdmins(db, guest);
      });
      res.json(pass);
    } catch (error) {
      fail(res, error, "Couldn't cancel the pass.");
    }
  });
}
