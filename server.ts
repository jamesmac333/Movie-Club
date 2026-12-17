import express from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { createServer as createViteServer } from "vite";
import { 
  readDb, 
  writeDb, 
  mutateDb, 
  generateUniqueId, 
  ensureFutureNights,
  canonicalizeHostName,
  HOST_ROTATION,
  getRotationIndex,
  getBackupStats,
  getDbFilePath
} from "./server/db.ts";
import { fetchMovieMetadata } from "./server/gemini.ts";
import { isBeforeDataLoss, DATA_LOSS_DATE } from "./src/dataLoss.ts";
import { gapFillProgress } from "./src/clubStats.ts";
import { authenticate, calendarKey, createToken, clientAddress, loginRetryMinutes, recordLoginFailure, recordLoginSuccess } from "./server/auth.ts";
import { hashPassword, verifyPassword } from "./server/passwords.ts";
import { buildClubCalendar } from "./server/calendar.ts";
import { storeImage, sendImage, imageVersion, isStoredImage, isInlineImage, shrinkAvatar } from "./server/images.ts";
import { registerGuestRoutes } from "./server/guests.ts";
import { registerThemeRoutes, publicRotationThemes } from "./server/themes.ts";
import { fixZonelessDate } from "./server/nzTime.ts";
import { planReschedule, applyReschedule, planRealignDates, applyRealignDates, Push } from "./server/schedule.ts";

// Thrown when a night is moved onto a day that already has one, or would push other nights
class DateClashError extends Error {
  constructor(message: string, public confirm?: Push[]) {
    super(message);
  }
}
import { themeForNight } from "./src/rotationThemes.ts";
import { isReaction, toggleReaction } from "./src/reactions.ts";
import { getSealedNightIds } from "./src/reviewSeal.ts";

// Public address of the site, used for links and images in club emails
const SITE_URL = process.env.APP_URL || "https://www.movieclub.co.nz";

// Browser-facing URL for an overview's gathering photo (stored photos are served by the API)
function overviewImagePath(ov: { id: string; imageUrl?: string }): string {
  const value = ov.imageUrl || "";
  if (isStoredImage(value) || isInlineImage(value)) {
    return `/api/overviews/${ov.id}/image?v=${imageVersion(value)}`;
  }
  return value.includes("unsplash.com") ? "" : value;
}
import { MovieNight, Review, NightOverview, EdmRecipient, EdmLog } from "./src/types.ts";
import {
  sendEdm,
  generateNightOverviewEmailHtml,
  generateMovieSelectedEmailHtml,
  generateTestEmailHtml,
  formatNZTDate
} from "./server/edm.ts";

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Browser security headers. Keep in sync with the "headers" section of vercel.json,
  // which applies the same rules to the pages Vercel serves.
  const CONTENT_SECURITY_POLICY = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "connect-src 'self'",
    "frame-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'"
  ].join("; ");
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    // The Vite dev server needs inline scripts and websockets, so only enforce CSP in production
    if (process.env.NODE_ENV === "production") {
      res.setHeader("Content-Security-Policy", CONTENT_SECURITY_POLICY);
    }
    next();
  });

  // Photos are compressed in the browser (~0.3 MB); 15 MB still allows the uncompressed fallback for files under 10 MB
  app.use(express.json({ limit: "15mb" }));
  app.use(express.urlencoded({ limit: "1mb", extended: true }));

  // Verify the caller's session token before any API route runs
  app.use(authenticate);

  // --- API ROUTES ---

  // Auth: Login
  app.post("/api/auth/login", (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: "Missing username or password" });
    }
    const address = clientAddress(req);
    const waitMinutes = loginRetryMinutes(String(username), address);
    if (waitMinutes > 0) {
      return res.status(429).json({ error: `Too many incorrect attempts. Please try again in ${waitMinutes} minute${waitMinutes === 1 ? "" : "s"}.` });
    }
    try {
      const db = readDb();
      const user = db.users.find(u => u.username.toLowerCase() === username.toLowerCase());
      if (!user || !verifyPassword(String(password), user.password)) {
        recordLoginFailure(String(username), address);
        return res.status(401).json({ error: "Incorrect username or password" });
      }
      recordLoginSuccess(user.username);
      const { password: _, seenPicks: __, ...safeUser } = user;
      res.json({ user: safeUser, token: createToken(user.username) });
    } catch (error) {
      res.status(500).json({ error: "Authentication failed" });
    }
  });

  registerGuestRoutes(app);

  // Auth: Change password
  app.post("/api/auth/change-password", (req, res) => {
    const { username, newPassword } = req.body;
    if (!username || !newPassword) {
      return res.status(400).json({ error: "Missing username or new password" });
    }
    try {
      const db = readDb();
      const userIndex = db.users.findIndex(u => u.username.toLowerCase() === username.toLowerCase());
      if (userIndex === -1) {
        return res.status(404).json({ error: "User not found" });
      }
      db.users[userIndex].password = hashPassword(String(newPassword));
      writeDb(db);
      res.json({ message: "Password updated successfully" });
    } catch (error) {
      res.status(500).json({ error: "Failed to update password" });
    }
  });

  // Auth: Admin set password for any user
  app.post("/api/auth/admin-set-password", (req, res) => {
    const { adminUsername, targetUsername, newPassword } = req.body;
    if (!adminUsername || !targetUsername || !newPassword) {
      return res.status(400).json({ error: "Missing fields" });
    }
    const adminLower = adminUsername.toLowerCase();
    if (adminLower !== "james" && adminLower !== "ash") {
      return res.status(403).json({ error: "Unauthorized. Only admins can set passwords." });
    }
    try {
      const db = readDb();
      const userIndex = db.users.findIndex(u => u.username.toLowerCase() === targetUsername.toLowerCase());
      if (userIndex === -1) {
        return res.status(404).json({ error: "Target user not found" });
      }
      db.users[userIndex].password = hashPassword(String(newPassword));
      writeDb(db);
      res.json({ message: `Password for ${db.users[userIndex].name} reset successfully` });
    } catch (error) {
      res.status(500).json({ error: "Failed to set user password" });
    }
  });

  // Database Backup: Status check (Admin only or system check)
  app.get("/api/admin/backup/status", (req, res) => {
    try {
      const stats = getBackupStats();
      res.json(stats);
    } catch (error) {
      res.status(500).json({ error: "Failed to check backup status" });
    }
  });

  // Database Backup: Direct download endpoint for admins (supports main db, .bak, or specific snapshot)
  app.get("/api/admin/backup/download", (req, res) => {
    const requester = (req.query.requester as string)?.toLowerCase()?.trim();
    if (requester !== "james" && requester !== "ash") {
      return res.status(403).json({ error: "Unauthorized. Only admins can export database backups." });
    }
    try {
      const dbPath = getDbFilePath();
      const target = (req.query.target as string)?.toLowerCase();
      let filePath = path.resolve(dbPath);
      let filename = `movie-club-backup-${new Date().toISOString().slice(0, 10)}.json`;

      if (target === "bak") {
        const bakPath = `${dbPath}.bak`;
        if (fs.existsSync(bakPath)) {
          filePath = path.resolve(bakPath);
          filename = `movie-club-backup-auto.bak`;
        }
      } else if (target === "snapshot" && req.query.file) {
        const snapName = path.basename(String(req.query.file));
        const snapPath = path.join(path.dirname(dbPath), "backups", snapName);
        if (fs.existsSync(snapPath)) {
          filePath = snapPath;
          filename = snapName;
        }
      }

      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.setHeader("Content-Type", "application/json");
      res.sendFile(filePath);
    } catch (error) {
      res.status(500).json({ error: "Failed to download backup file" });
    }
  });

  // Database Backup: List historical snapshots for admins
  app.get("/api/admin/backup/snapshots", (req, res) => {
    const requester = (req.query.requester as string)?.toLowerCase()?.trim();
    if (requester !== "james" && requester !== "ash") {
      return res.status(403).json({ error: "Unauthorized. Only admins can view backup snapshots." });
    }
    try {
      const dbPath = getDbFilePath();
      const backupDir = path.join(path.dirname(dbPath), "backups");
      if (!fs.existsSync(backupDir)) {
        return res.json({ snapshots: [] });
      }
      const files = fs.readdirSync(backupDir)
        .filter(f => f.endsWith(".json"))
        .map(f => {
          const stat = fs.statSync(path.join(backupDir, f));
          return {
            filename: f,
            sizeBytes: stat.size,
            mtime: stat.mtime.toISOString()
          };
        })
        .sort((a, b) => new Date(b.mtime).getTime() - new Date(a.mtime).getTime());
      res.json({ snapshots: files });
    } catch (error) {
      res.status(500).json({ error: "Failed to list snapshots" });
    }
  });

  // Auth: Get user avatar image directly as binary stream
  app.get("/api/users/:username/avatar", (req, res) => {
    try {
      const { username } = req.params;
      const db = readDb();
      const user = db.users.find(u => u.username.toLowerCase() === username.toLowerCase());
      if (!user || !user.avatarUrl) {
        return res.status(404).send("Avatar not found");
      }

      // Versioned URLs (?v=<fingerprint> from /api/users) never change, so browsers can keep them;
      // unversioned requests are revalidated each time
      if (sendImage(res, user.avatarUrl, req.query.v ? "public, max-age=31536000, immutable" : "no-cache")) {
        return;
      }

      if (user.avatarUrl.startsWith("http://") || user.avatarUrl.startsWith("https://") || (user.avatarUrl.startsWith("/") && !user.avatarUrl.startsWith("/api/users/"))) {
        return res.redirect(user.avatarUrl);
      }

      res.status(404).send("Invalid avatar format");
    } catch (err) {
      res.status(500).send("Error serving avatar");
    }
  });

  // Auth: Get users (lightweight, safe for mobile & proxies)
  app.get("/api/users", (req, res) => {
    try {
      const db = readDb();
      const safeUsers = db.users.map(({ password, seenPicks, ...u }) => {
        if (u.avatarUrl && (isStoredImage(u.avatarUrl) || isInlineImage(u.avatarUrl))) {
          // Fingerprint changes whenever the photo does, so the URL can be cached
          return {
            ...u,
            avatarUrl: `/api/users/${encodeURIComponent(u.username)}/avatar?v=${imageVersion(u.avatarUrl)}`
          };
        }
        return u;
      });
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      res.json(safeUsers);
    } catch (error) {
      res.status(500).json({ error: "Failed to load users" });
    }
  });

  // Club calendar: members get the private subscription link, calendar apps fetch the feed
  app.get("/api/calendar-link", (req, res) => {
    res.json({ path: `/api/calendar/${calendarKey()}.ics` });
  });

  app.get("/api/calendar/:file", (req, res) => {
    const expected = Buffer.from(`${calendarKey()}.ics`);
    const given = Buffer.from(req.params.file);
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
      return res.status(404).send("Not found");
    }
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.send(buildClubCalendar(readDb().nights, process.env.APP_URL || "https://www.movieclub.co.nz"));
  });

  // The film picks the signed-in member has already seen announced, so the pop-up shows once per pick
  app.get("/api/me/seen-picks", (req, res) => {
    const me = readDb().users.find((u) => u.username.toLowerCase() === req.authUser!.username.toLowerCase());
    res.setHeader("Cache-Control", "no-store");
    res.json(me?.seenPicks || {});
  });

  app.post("/api/me/seen-picks", async (req, res) => {
    const { nightId, title } = req.body || {};
    if (typeof nightId !== "string" || typeof title !== "string" || !nightId || nightId.length > 100 || title.length > 300) {
      return res.status(400).json({ error: "Missing night or film" });
    }
    try {
      const seen = await mutateDb((db) => {
        const me = db.users.find((u) => u.username.toLowerCase() === req.authUser!.username.toLowerCase());
        if (!me) return {};
        me.seenPicks = { ...me.seenPicks, [nightId]: title };
        // Forget nights that no longer exist
        for (const id of Object.keys(me.seenPicks)) if (!db.nights.some((n) => n.id === id)) delete me.seenPicks[id];
        return me.seenPicks;
      });
      res.json(seen);
    } catch (error) {
      res.status(500).json({ error: "Failed to save" });
    }
  });

  // Auth: Update user avatar (manually loaded, no AI processing)
  app.put("/api/users/:username/avatar", async (req, res) => {
    const { username } = req.params;
    const { avatarUrl, requester } = req.body;

    if (!avatarUrl || typeof avatarUrl !== "string") {
      return res.status(400).json({ error: "Missing avatar data" });
    }

    const reqLower = requester?.toLowerCase()?.trim();
    const targetLower = username.toLowerCase().trim();
    const isSelf = !!reqLower && reqLower === targetLower;
    const isAdmin = reqLower === "james" || reqLower === "ash";

    if (!isSelf && !isAdmin) {
      return res.status(403).json({ error: "Unauthorized. You can only update your own profile picture, or administrators can update any member." });
    }

    // A new photo of your own is the reward for finishing Fill in the gaps
    if (isSelf) {
      const db = readDb();
      const me = db.users.find((u) => u.username.toLowerCase() === targetLower);
      if (me && gapFillProgress(db.nights, db.reviews, me.name, DATA_LOSS_DATE).photoLocked) {
        return res.status(403).json({ error: "Finish Fill in the gaps to unlock a new profile picture.", code: "PHOTO_LOCKED" });
      }
    }

    try {
      const stored = storeImage(avatarUrl);
      const storedAvatar = await shrinkAvatar(stored).catch(() => stored);
      const updatedUser = await mutateDb((db) => {
        let user = db.users.find(u => u.username.toLowerCase() === targetLower);
        if (!user) {
          user = {
            username: username,
            name: username,
            isAdmin: targetLower === "james" || targetLower === "ash",
            isAsh: targetLower === "ash",
            avatarUrl: storedAvatar
          };
          db.users.push(user);
        } else {
          user.avatarUrl = storedAvatar;
        }
        return user;
      });

      res.json({ message: "Avatar updated successfully", avatarUrl: `/api/users/${encodeURIComponent(updatedUser.username)}/avatar?v=${imageVersion(updatedUser.avatarUrl || "")}` });
    } catch (error) {
      res.status(500).json({ error: "Failed to update avatar" });
    }
  });

  // 1. Get all movie nights (calendar & landing page)
  app.get("/api/nights", async (req, res) => {
    try {
      const db = readDb();
      const scheduledCount = db.nights.filter((n) => n.status === "scheduled").length;
      if (scheduledCount < 6) {
        await mutateDb((currentDb) => {
          ensureFutureNights(currentDb);
        });
      }
      res.json(db.nights);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch movie nights" });
    }
  });

  // 2. Update a movie night's date (Admin only: James or Ash)
  app.put("/api/nights/:id/date", async (req, res) => {
    const { id } = req.params;
    const { date, requester, pushFollowing } = req.body;

    const reqLower = requester?.toLowerCase();
    if (!requester || (reqLower !== "james" && reqLower !== "ash")) {
      return res.status(403).json({ error: "Unauthorized. Only James or Ash can edit dates." });
    }

    if (!date) {
      return res.status(400).json({ error: "Missing new date" });
    }
    const newDate = typeof date === "string" ? fixZonelessDate(date) || date : "";
    if (Number.isNaN(new Date(newDate).getTime())) {
      return res.status(400).json({ error: "That isn't a valid date" });
    }

    let moved: Push[] = [];
    try {
      const updatedNight = await mutateDb((db) => {
        const nightIndex = db.nights.findIndex((n) => n.id === id);
        if (nightIndex === -1) {
          return null;
        }

        // One night per day (skipped nights don't count). Landing under a week before the next
        // night pushes that night back a week, once the admin has said yes.
        const plan = planReschedule(db.nights, id, newDate);
        if (plan.clash) {
          throw new DateClashError(`${plan.clash.selector.split(" ")[0]}'s night is already on that day. Move that night first, or pick another day.`);
        }
        if (plan.pushes.length && typeof pushFollowing !== "boolean") {
          throw new DateClashError("That's less than a week before the next night. Push it back a week too?", plan.pushes);
        }
        const pushes = pushFollowing ? plan.pushes : [];
        applyReschedule(db.nights, id, newDate, pushes);
        moved = pushes;
        return db.nights[nightIndex];
      });

      if (!updatedNight) {
        return res.status(404).json({ error: "Movie night not found" });
      }

      res.json({ message: "Date updated successfully", night: updatedNight, moved });
    } catch (error) {
      if (error instanceof DateClashError) return res.status(409).json({ error: error.message, confirm: error.confirm });
      res.status(500).json({ error: "Failed to update date" });
    }
  });

  // 2.5. Update a movie night's assigned host/selector (Admin only: James or Ash)
  app.put("/api/nights/:id/selector", async (req, res) => {
    const { id } = req.params;
    const { selector, requester, realignSubsequent } = req.body;

    const reqLower = requester?.toLowerCase();
    if (!requester || (reqLower !== "james" && reqLower !== "ash")) {
      return res.status(403).json({ error: "Unauthorized. Only James or Ash can change assigned session hosts." });
    }

    if (!selector || typeof selector !== "string") {
      return res.status(400).json({ error: "Missing new selector name" });
    }

    const cleanSelector = canonicalizeHostName(selector);

    try {
      const updatedNight = await mutateDb((db) => {
        const nightIndex = db.nights.findIndex((n) => n.id === id);
        if (nightIndex === -1) {
          return null;
        }

        db.nights[nightIndex].selector = cleanSelector;

        // If requested, auto-realign all subsequent scheduled uncompleted sessions
        // to continue the standard cycle: Ash > Madi > Amy > Tom > James > Max
        if (realignSubsequent) {
          db.nights.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
          const targetIndex = db.nights.findIndex((n) => n.id === id);
          if (targetIndex !== -1) {
            let nextRotationIdx = (getRotationIndex(cleanSelector) + 1) % HOST_ROTATION.length;
            for (let i = targetIndex + 1; i < db.nights.length; i++) {
              if (db.nights[i].status === "scheduled" && !db.nights[i].movie) {
                db.nights[i].selector = HOST_ROTATION[nextRotationIdx];
                nextRotationIdx = (nextRotationIdx + 1) % HOST_ROTATION.length;
              }
            }
          }
        }

        return db.nights[nightIndex];
      });

      if (!updatedNight) {
        return res.status(404).json({ error: "Movie night not found" });
      }

      const db = readDb();
      res.json({ 
        message: `Assigned host updated to ${cleanSelector}`, 
        night: updatedNight, 
        nights: db.nights 
      });
    } catch (error) {
      console.error("Failed to update selector:", error);
      res.status(500).json({ error: "Failed to update assigned host" });
    }
  });

  // Put upcoming dates back on a fortnightly Friday rhythm from the next night (admins only, see auth.ts).
  // Without apply: true it only shows what would change.
  app.post("/api/admin/nights/realign-dates", async (req, res) => {
    try {
      const apply = req.body?.apply === true;
      const changes = await mutateDb((db) => {
        const plan = planRealignDates(db.nights);
        if (apply) applyRealignDates(db.nights, plan);
        return plan;
      });
      res.json({ changes, applied: apply });
    } catch (error) {
      console.error("Failed to re-align dates:", error);
      res.status(500).json({ error: "Couldn't re-align the dates" });
    }
  });

  // 3. Select / input movie choice for a night (The selector or admin)
  app.put("/api/nights/:id/movie", async (req, res) => {
    const { id } = req.params;
    const { movieTitle, selector, requester, requesterName } = req.body;

    if (!movieTitle) {
      return res.status(400).json({ error: "Missing movie title" });
    }

    try {
      const dbSnapshot = readDb();
      const night = dbSnapshot.nights.find((n) => n.id === id);
      if (!night) {
        return res.status(404).json({ error: "Movie night not found" });
      }

      // Security check: must be either the assigned selector, or an admin (James/Ash)
      const isSelector = selector && selector.toLowerCase() === requesterName?.toLowerCase();
      const isAdmin = requester?.toLowerCase() === "james" || requester?.toLowerCase() === "ash";

      if (!isSelector && !isAdmin) {
        return res.status(403).json({ 
          error: `Unauthorized. Only the assigned selector (${night.selector}) or an admin can choose the movie.` 
        });
      }

      // Fetch metadata from Gemini SDK
      const metadata = await fetchMovieMetadata(movieTitle, night.selector);

      const updatedNight = await mutateDb((db) => {
        const nightIndex = db.nights.findIndex((n) => n.id === id);
        if (nightIndex === -1) return null;

        db.nights[nightIndex].movie = metadata;
        delete db.nights[nightIndex].sentBack;

        // If date is in the past compared to current time, mark it watched, else scheduled
        const nightDate = new Date(db.nights[nightIndex].date);
        const now = new Date();
        db.nights[nightIndex].status = nightDate < now ? "watched" : "scheduled";

        return db.nights[nightIndex];
      });

      if (!updatedNight) {
        return res.status(404).json({ error: "Movie night not found" });
      }

      // Fire and forget EDM for movie selection: notify club recipients
      const latest = readDb();
      const theme = themeForNight(latest.nights, updatedNight.id, publicRotationThemes(latest));
      sendEdm({
        type: "movie_selection",
        subject: `The Curtain Rises: ${metadata.title} selected by ${night.selector}`,
        html: generateMovieSelectedEmailHtml(updatedNight, theme?.name),
        previewText: `${night.selector} has chosen "${metadata.title}" for Movie Night on ${formatNZTDate(updatedNight.date)}!`
      }).catch((edmErr) => {
        console.error("Async EDM dispatch error on movie selection:", edmErr);
      });

      res.json({ message: "Movie selected and metadata pulled successfully", night: updatedNight });
    } catch (error) {
      console.error("Error choosing movie:", error);
      res.status(500).json({ error: "Failed to pull movie metadata or update selection" });
    }
  });

  // 3.5. Reset a movie night's movie choice (The selector or admin)
  app.post("/api/nights/:id/reset-movie", async (req, res) => {
    const { id } = req.params;
    const { requester, requesterName } = req.body;

    try {
      const updatedNight = await mutateDb((db) => {
        const nightIndex = db.nights.findIndex((n) => n.id === id);
        if (nightIndex === -1) {
          return null;
        }

        const night = db.nights[nightIndex];

        // Security check: must be either the assigned selector, or an admin (James/Ash)
        const isSelector = night.selector && (
          night.selector.toLowerCase() === requesterName?.toLowerCase() ||
          night.selector.toLowerCase() === requester?.toLowerCase()
        );
        const isAdmin = requester?.toLowerCase() === "james" || requester?.toLowerCase() === "ash";

        if (!isSelector && !isAdmin) {
          throw new Error("UNAUTHORIZED");
        }

        db.nights[nightIndex].movie = null;
        db.nights[nightIndex].status = "scheduled"; // revert back to scheduled

        return db.nights[nightIndex];
      });

      if (!updatedNight) {
        return res.status(404).json({ error: "Movie night not found" });
      }

      res.json({ message: "Movie selection reset successfully", night: updatedNight });
    } catch (error: any) {
      if (error?.message === "UNAUTHORIZED") {
        return res.status(403).json({ error: "Unauthorized. Only the assigned selector or an admin can reset this choice." });
      }
      console.error("Error resetting movie selection:", error);
      res.status(500).json({ error: "Failed to reset movie selection" });
    }
  });

  // 4. Force status update (mark watched) - helpful for testing & admin
  app.put("/api/nights/:id/status", async (req, res) => {
    const { id } = req.params;
    const { status, requester } = req.body;

    if (requester?.toLowerCase() !== "james" && requester?.toLowerCase() !== "ash") {
      return res.status(403).json({ error: "Only admins can change event status." });
    }

    try {
      const updatedNight = await mutateDb((db) => {
        const index = db.nights.findIndex(n => n.id === id);
        if (index === -1) return null;

        db.nights[index].status = status;
        ensureFutureNights(db);
        return db.nights[index];
      });

      if (!updatedNight) return res.status(404).json({ error: "Not found" });

      res.json(updatedNight);
    } catch (e) {
      res.status(500).json({ error: "Failed to update status" });
    }
  });

  // 5. Get all reviews
  app.get("/api/reviews", (req, res) => {
    try {
      const db = readDb();
      res.json(db.reviews);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch reviews" });
    }
  });

  // 6. Submit a new review (Concurrency-safe via mutateDb)
  app.post("/api/reviews", async (req, res) => {
    const { movieNightId, user, rating, comment } = req.body;

    if (!movieNightId || !user || rating === undefined || rating === null) {
      return res.status(400).json({ error: "Missing review fields (movieNightId, user, rating)" });
    }
    if (!(Number(rating) >= 0.5 && Number(rating) <= 5)) {
      return res.status(400).json({ error: "Ratings go from half a star to 5 stars." });
    }
    // Nights from before the data loss can be re-rated from memory without words
    const reviewedNight = readDb().nights.find((n) => n.id === movieNightId);
    if (!String(comment || "").trim() && !(reviewedNight && isBeforeDataLoss(reviewedNight.date))) {
      return res.status(400).json({ error: "Add a few words about it." });
    }

    try {
      const result = await mutateDb(async (db) => {
        const numericRating = Number(rating);
        const nowIso = new Date().toISOString();
        const cleanUser = String(user).trim();

        // Check if an existing review exists from this user for this movie night (upsert safety)
        const existingIndex = db.reviews.findIndex(
          (r) => r.movieNightId === movieNightId && r.user.trim().toLowerCase() === cleanUser.toLowerCase()
        );

        let savedReview: Review;

        if (existingIndex !== -1) {
          // Update the user's review in place
          db.reviews[existingIndex].rating = numericRating;
          db.reviews[existingIndex].comment = String(comment || "").trim();
          db.reviews[existingIndex].createdAt = nowIso;
          savedReview = db.reviews[existingIndex];
        } else {
          // Create new review with guaranteed unique cryptographic ID
          savedReview = {
            id: generateUniqueId("rev"),
            movieNightId,
            user: cleanUser,
            rating: numericRating,
            comment: String(comment || "").trim(),
            createdAt: nowIso,
            ...(req.authUser?.guest ? { guestId: req.authUser.guest.id } : {})
          };
          db.reviews.push(savedReview);
        }

        // Auto upgrade movie status to watched when reviewed
        const nightIndex = db.nights.findIndex((n) => n.id === movieNightId);
        if (nightIndex !== -1 && db.nights[nightIndex].status === "scheduled") {
          db.nights[nightIndex].status = "watched";
          ensureFutureNights(db);
        }

        return {
          savedReview,
          reviews: [...db.reviews],
          nights: [...db.nights]
        };
      });

      res.json({
        message: "Review posted successfully",
        review: result.savedReview,
        reviews: result.reviews,
        nights: result.nights
      });
    } catch (error) {
      console.error("Failed to save review:", error);
      res.status(500).json({ error: "Failed to save review" });
    }
  });

  // 7. Edit a review (Author or Admin James/Ash)
  app.put("/api/reviews/:id", async (req, res) => {
    const { id } = req.params;
    const { rating, comment, requester, requesterName } = req.body;

    if (!(Number(rating) >= 0.5 && Number(rating) <= 5)) {
      return res.status(400).json({ error: "Ratings go from half a star to 5 stars." });
    }

    try {
      const result = await mutateDb(async (db) => {
        const index = db.reviews.findIndex((r) => r.id === id);
        if (index === -1) {
          return null;
        }

        const review = db.reviews[index];
        const isAuthor = review.user.trim().toLowerCase() === requesterName?.trim().toLowerCase();
        const isAdmin = requester?.toLowerCase() === "james" || requester?.toLowerCase() === "ash";

        if (!isAuthor && !isAdmin) {
          throw new Error("UNAUTHORIZED");
        }

        const night = db.nights.find((n) => n.id === review.movieNightId);
        if (!String(comment || "").trim() && !(night && isBeforeDataLoss(night.date))) {
          throw new Error("COMMENT_REQUIRED");
        }

        db.reviews[index].rating = Number(rating);
        db.reviews[index].comment = String(comment || "").trim();
        db.reviews[index].createdAt = new Date().toISOString();

        return { review: db.reviews[index], reviews: [...db.reviews] };
      });

      if (!result) {
        return res.status(404).json({ error: "Review not found" });
      }

      res.json({
        message: "Review updated successfully",
        review: result.review,
        reviews: result.reviews
      });
    } catch (error: any) {
      if (error?.message === "UNAUTHORIZED") {
        return res.status(403).json({ error: "Unauthorized. You can only edit your own reviews." });
      }
      if (error?.message === "COMMENT_REQUIRED") {
        return res.status(400).json({ error: "Add a few words about it." });
      }
      res.status(500).json({ error: "Failed to edit review" });
    }
  });

  // Auth: Star a review (Ash Only)
  app.put("/api/reviews/:id/star", async (req, res) => {
    const { id } = req.params;
    const { requester } = req.body;

    const reqLower = requester?.toLowerCase();
    if (reqLower !== "ash") {
      return res.status(403).json({ error: "Unauthorized. Only Ash Macintosh can star reviews." });
    }

    try {
      const result = await mutateDb(async (db) => {
        const reviewIndex = db.reviews.findIndex((r) => r.id === id);
        if (reviewIndex === -1) {
          return null;
        }

        const review = db.reviews[reviewIndex];
        if (review.guestId) throw new Error("GUEST_REVIEW");
        const isCurrentlyStarred = review.isStarred || false;

        // Exclusive star per session (movieNightId)
        db.reviews.forEach((r) => {
          if (r.movieNightId === review.movieNightId) {
            r.isStarred = false;
          }
        });

        // Toggle star status
        db.reviews[reviewIndex].isStarred = !isCurrentlyStarred;

        return { review: db.reviews[reviewIndex], reviews: [...db.reviews] };
      });

      if (!result) {
        return res.status(404).json({ error: "Review not found" });
      }

      res.json({
        message: "Review star status updated successfully",
        review: result.review,
        reviews: result.reviews
      });
    } catch (error: any) {
      if (error?.message === "GUEST_REVIEW") return res.status(400).json({ error: "Favourites are for members' reviews." });
      res.status(500).json({ error: "Failed to update review star status" });
    }
  });

  // React to someone else's review, or take the reaction back. Always as the signed-in member.
  app.put("/api/reviews/:id/reactions", async (req, res) => {
    const member = req.authUser;
    const { emoji } = req.body;
    if (!member) return res.status(401).json({ error: "Please sign in again." });
    if (!isReaction(emoji)) return res.status(400).json({ error: "That isn't one of the club's reactions." });

    try {
      const result = await mutateDb(async (db) => {
        const review = db.reviews.find((r) => r.id === req.params.id);
        if (!review) throw new Error("NOT_FOUND");
        if (review.user.trim().toLowerCase() === member.name.trim().toLowerCase()) throw new Error("OWN_REVIEW");
        // Reviews stay hidden until you've posted yours, so there's nothing to react to yet
        if (getSealedNightIds(db.nights, db.reviews, member.name).has(review.movieNightId)) throw new Error("SEALED");
        review.reactions = toggleReaction(review.reactions, emoji, member.username);
        return { review, reviews: [...db.reviews] };
      });
      res.json(result);
    } catch (error: any) {
      if (error?.message === "NOT_FOUND") return res.status(404).json({ error: "Review not found" });
      if (error?.message === "OWN_REVIEW") return res.status(403).json({ error: "You can't react to your own review." });
      if (error?.message === "SEALED") return res.status(403).json({ error: "Post your review first." });
      console.error("Failed to save reaction:", error);
      res.status(500).json({ error: "Couldn't save your reaction." });
    }
  });

  // 8. Delete a review (Author or Admin James/Ash)
  app.delete("/api/reviews/:id", async (req, res) => {
    const { id } = req.params;
    const { requester, requesterName } = req.body;

    try {
      const result = await mutateDb(async (db) => {
        const index = db.reviews.findIndex((r) => r.id === id);
        if (index === -1) {
          return null;
        }

        const review = db.reviews[index];
        const isAuthor = review.user.trim().toLowerCase() === requesterName?.trim().toLowerCase();
        const isAdmin = requester?.toLowerCase() === "james" || requester?.toLowerCase() === "ash";

        if (!isAuthor && !isAdmin) {
          throw new Error("UNAUTHORIZED");
        }

        db.reviews.splice(index, 1);
        return { success: true, reviews: [...db.reviews] };
      });

      if (!result) {
        return res.status(404).json({ error: "Review not found" });
      }

      res.json({ message: "Review deleted successfully", reviews: result.reviews });
    } catch (error: any) {
      if (error?.message === "UNAUTHORIZED") {
        return res.status(403).json({ error: "Unauthorized. You can only delete your own reviews." });
      }
      res.status(500).json({ error: "Failed to delete review" });
    }
  });

  // Delete a night overview (Admins and Ash Macintosh)
  app.delete("/api/overviews/:id", async (req, res) => {
    const { id } = req.params;
    const { requester } = req.body;

    const reqLower = requester?.toLowerCase();
    if (!requester) {
      return res.status(400).json({ error: "Missing requester username" });
    }

    try {
      const deleted = await mutateDb((db) => {
        const user = db.users.find(u => u.username.toLowerCase() === reqLower);
        const isAuthorized = reqLower === "ash" || reqLower === "james" || user?.isAdmin;

        if (!isAuthorized) {
          throw new Error("UNAUTHORIZED");
        }

        const index = db.overviews.findIndex((ov) => ov.id === id);
        if (index === -1) {
          return false;
        }

        db.overviews.splice(index, 1);
        return true;
      });

      if (!deleted) {
        return res.status(404).json({ error: "Overview not found" });
      }

      res.json({ message: "Overview deleted successfully" });
    } catch (error: any) {
      if (error?.message === "UNAUTHORIZED") {
        return res.status(403).json({ error: "Unauthorized. Only Ash Macintosh or Admins can delete overviews." });
      }
      res.status(500).json({ error: "Failed to delete overview" });
    }
  });

  // Update or upload gathering photo for an existing overview (Ash Macintosh or Admins)
  app.put("/api/overviews/:id/image", async (req, res) => {
    const { id } = req.params;
    const { imageUrl, requester } = req.body;

    const reqLower = requester?.toLowerCase()?.trim();
    if (!reqLower) {
      return res.status(400).json({ error: "Missing requester username" });
    }

    try {
      const storedImage = storeImage(imageUrl || "");
      const updated = await mutateDb((db) => {
        const user = db.users.find(u => u.username.toLowerCase() === reqLower);
        const isAuthorized = reqLower === "ash" || reqLower === "james" || user?.isAdmin;
        if (!isAuthorized) {
          throw new Error("UNAUTHORIZED");
        }

        const ov = (db.overviews || []).find((o) => o.id === id);
        if (!ov) {
          return null;
        }

        ov.imageUrl = storedImage;
        return ov;
      });

      if (!updated) {
        return res.status(404).json({ error: "Overview not found" });
      }

      res.json({
        message: "Gathering photo updated successfully",
        overview: { ...updated, imageUrl: overviewImagePath(updated) }
      });
    } catch (error: any) {
      if (error?.message === "UNAUTHORIZED") {
        return res.status(403).json({ error: "Unauthorized. Only Ash Macintosh or Admins can update gathering photos." });
      }
      res.status(500).json({ error: "Failed to update gathering photo" });
    }
  });

  // Remove photo from an existing overview (Ash Macintosh or Admins)
  app.delete("/api/overviews/:id/image", async (req, res) => {
    const { id } = req.params;
    const { requester } = req.body;

    const reqLower = requester?.toLowerCase()?.trim();
    if (!reqLower) {
      return res.status(400).json({ error: "Missing requester username" });
    }

    try {
      const updated = await mutateDb((db) => {
        const user = db.users.find(u => u.username.toLowerCase() === reqLower);
        const isAuthorized = reqLower === "ash" || reqLower === "james" || user?.isAdmin;
        if (!isAuthorized) {
          throw new Error("UNAUTHORIZED");
        }

        const ov = (db.overviews || []).find((o) => o.id === id);
        if (!ov) {
          return null;
        }

        ov.imageUrl = "";
        return ov;
      });

      if (!updated) {
        return res.status(404).json({ error: "Overview not found" });
      }

      res.json({ message: "Photo removed successfully", overview: updated });
    } catch (error: any) {
      if (error?.message === "UNAUTHORIZED") {
        return res.status(403).json({ error: "Unauthorized. Only Ash Macintosh or Admins can remove gathering photos." });
      }
      res.status(500).json({ error: "Failed to remove gathering photo" });
    }
  });

  // Edit overview text and details without deleting
  app.put("/api/overviews/:id", async (req, res) => {
    const { id } = req.params;
    const { title, content, imageUrl, requester } = req.body;

    const reqLower = requester?.toLowerCase()?.trim();
    if (!reqLower) {
      return res.status(400).json({ error: "Missing requester username" });
    }

    try {
      const storedImage = imageUrl !== undefined ? storeImage(imageUrl) : undefined;
      const updated = await mutateDb((db) => {
        const user = db.users.find(u => u.username.toLowerCase() === reqLower);
        const isAuthorized = reqLower === "ash" || reqLower === "james" || user?.isAdmin;
        if (!isAuthorized) {
          throw new Error("UNAUTHORIZED");
        }

        const ov = (db.overviews || []).find((o) => o.id === id);
        if (!ov) {
          return null;
        }

        if (title !== undefined) ov.title = title.trim();
        if (content !== undefined) ov.content = content.trim();
        if (storedImage !== undefined) ov.imageUrl = storedImage;

        return ov;
      });

      if (!updated) {
        return res.status(404).json({ error: "Overview not found" });
      }

      res.json({
        message: "Overview updated successfully",
        overview: { ...updated, imageUrl: overviewImagePath(updated) }
      });
    } catch (error: any) {
      if (error?.message === "UNAUTHORIZED") {
        return res.status(403).json({ error: "Unauthorized. Only Ash Macintosh or Admins can edit overviews." });
      }
      res.status(500).json({ error: "Failed to edit overview" });
    }
  });

  // 9.5. Get overview memory gathering photo directly as binary image stream
  app.get("/api/overviews/:id/image", (req, res) => {
    try {
      const { id } = req.params;
      const db = readDb();
      const ov = (db.overviews || []).find((o) => o.id === id);
      if (!ov || !ov.imageUrl || ov.imageUrl.includes("unsplash.com")) {
        return res.status(404).send("Image not found");
      }

      if (sendImage(res, ov.imageUrl, req.query.v ? "public, max-age=31536000, immutable" : "no-cache")) {
        return;
      }

      if (ov.imageUrl.startsWith("http://") || ov.imageUrl.startsWith("https://")) {
        return res.redirect(ov.imageUrl);
      }

      res.status(404).send("Invalid image format");
    } catch (err) {
      console.error("Failed to serve overview image:", err);
      res.status(500).send("Error serving image");
    }
  });

  // 9. Get all night overviews (lightweight, safe for mobile & proxies)
  app.get("/api/overviews", (req, res) => {
    try {
      const db = readDb();
      // Transform raw inline data URIs into lightweight /api/overviews/:id/image URLs.
      // This reduces payload from 37.5MB down to ~1.5KB, eliminating Cloud Run 32MB errors,
      // Vercel 4.5MB proxy errors, and mobile browser crashes!
      const safeOverviews = (db.overviews || []).map((ov) => ({ ...ov, imageUrl: overviewImagePath(ov) }));
      res.setHeader("Cache-Control", "no-cache");
      res.json(safeOverviews);
    } catch (error) {
      console.error("Failed to fetch overviews:", error);
      res.status(500).json({ error: "Failed to fetch night overviews" });
    }
  });

  // 10. Post a new night overview (Ash Macintosh or James)
  app.post("/api/overviews", async (req, res) => {
    const { movieNightId, title, content, imageUrl, requester } = req.body;

    const reqLower = requester?.toLowerCase()?.trim();
    const isAuthorized = reqLower === "ash" || reqLower === "james";

    if (!isAuthorized) {
      return res.status(403).json({ error: "Unauthorized. Only Ash Macintosh or James can write night overviews." });
    }

    if (!movieNightId || !title || !content) {
      return res.status(400).json({ error: "Missing required overview fields" });
    }

    try {
      const storedImage = storeImage(imageUrl || "");
      const newOverview = await mutateDb((db) => {
        // Check if night exists
        const nightIndex = db.nights.findIndex((n) => n.id === movieNightId);
        if (nightIndex === -1) {
          return null;
        }

        const overviewObj: NightOverview = {
          id: generateUniqueId("ov"),
          movieNightId,
          title,
          content,
          imageUrl: storedImage, // "img:" file reference, web URL or ""
          author: reqLower === "james" ? "James Macintosh" : "Ash Macintosh",
          createdAt: new Date().toISOString()
        };

        // Ensure that there is only one overview per night
        const existingOvIndex = db.overviews.findIndex((ov) => ov.movieNightId === movieNightId);
        if (existingOvIndex !== -1) {
          db.overviews[existingOvIndex] = overviewObj;
        } else {
          db.overviews.push(overviewObj);
        }

        // Mark the movie night as watched
        db.nights[nightIndex].status = "watched";
        ensureFutureNights(db);

        return overviewObj;
      });

      if (!newOverview) {
        return res.status(404).json({ error: "Movie night not found" });
      }

      // Fire and forget EDM for newly posted Night Overview recap: notify club recipients
      try {
        const dbSnapshot = readDb();
        const night = dbSnapshot.nights.find((n) => n.id === movieNightId);
        if (night) {
          sendEdm({
            type: "overview",
            subject: `Movie Club Recap: ${newOverview.title}`,
            // Emails link to the photo on the site rather than embedding it
            html: generateNightOverviewEmailHtml(
              { ...newOverview, imageUrl: overviewImagePath(newOverview) ? SITE_URL + overviewImagePath(newOverview) : "" },
              night,
              dbSnapshot.reviews || []
            ),
            previewText: `${newOverview.author} has published the official session chronicle: ${newOverview.title}`
          }).catch((edmErr) => {
            console.error("Async EDM dispatch error on overview:", edmErr);
          });
        }
      } catch (err) {
        console.error("Failed to initiate overview EDM:", err);
      }

      res.json({
        message: "Night overview posted successfully",
        overview: { ...newOverview, imageUrl: overviewImagePath(newOverview) }
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to save night overview" });
    }
  });

  // --- EDM API ENDPOINTS ---

  // Get EDM distribution list and history logs (Admins only)
  app.get("/api/edm", (req, res) => {
    try {
      const db = readDb();
      res.json({
        recipients: db.edmRecipients || [],
        logs: db.edmLogs || []
      });
    } catch (error) {
      res.status(500).json({ error: "Couldn't load the club email settings" });
    }
  });

  // Add / Save EDM recipient emails (Admins only: James or Ash)
  app.post("/api/edm/recipients", async (req, res) => {
    const { email, name, requester } = req.body;
    const reqLower = requester?.toLowerCase();
    if (!requester || (reqLower !== "james" && reqLower !== "ash")) {
      return res.status(403).json({ error: "Only admins (James or Ash) can change the mailing list." });
    }

    if (!email || !email.includes("@")) {
      return res.status(400).json({ error: "Please provide a valid email address." });
    }

    const cleanEmail = email.trim().toLowerCase();

    try {
      const updatedRecipients = await mutateDb((db) => {
        if (!db.edmRecipients) db.edmRecipients = [];
        const exists = db.edmRecipients.some((r) => r.email.toLowerCase() === cleanEmail);
        if (!exists) {
          db.edmRecipients.push({
            email: cleanEmail,
            name: name?.trim() || cleanEmail.split("@")[0],
            addedAt: new Date().toISOString()
          });
        }
        return db.edmRecipients;
      });

      res.json({ message: "Recipient added successfully", recipients: updatedRecipients });
    } catch (error) {
      res.status(500).json({ error: "Failed to save recipient" });
    }
  });

  // Delete an EDM recipient email (Admins only)
  app.delete("/api/edm/recipients", async (req, res) => {
    const { email, requester } = req.body;
    const reqLower = requester?.toLowerCase();
    if (!requester || (reqLower !== "james" && reqLower !== "ash")) {
      return res.status(403).json({ error: "Only admins can change the mailing list." });
    }

    if (!email) {
      return res.status(400).json({ error: "Missing email to remove." });
    }

    const cleanEmail = email.trim().toLowerCase();

    try {
      const updatedRecipients = await mutateDb((db) => {
        if (!db.edmRecipients) db.edmRecipients = [];
        db.edmRecipients = db.edmRecipients.filter((r) => r.email.toLowerCase() !== cleanEmail);
        return db.edmRecipients;
      });

      res.json({ message: "Recipient removed successfully", recipients: updatedRecipients });
    } catch (error) {
      res.status(500).json({ error: "Failed to remove recipient" });
    }
  });

  // Send an EDM test transmission to verify dispatching works (Admins only)
  app.post("/api/edm/test", async (req, res) => {
    const { requester } = req.body;
    const reqLower = requester?.toLowerCase();
    if (!requester || (reqLower !== "james" && reqLower !== "ash")) {
      return res.status(403).json({ error: "Only admins can send a test email." });
    }

    try {
      const db = readDb();
      const adminUser = db.users.find(u => u.username.toLowerCase() === reqLower);
      const adminName = adminUser?.name || requester;
      const recipientCount = (db.edmRecipients || []).length;

      const testLog = await sendEdm({
        type: "test",
        subject: `[Test] Movie Club email check from ${adminName}`,
        html: generateTestEmailHtml(adminName, recipientCount),
        previewText: `EDM system check triggered by ${adminName}. Distribution pipeline verified.`
      });

      res.json({
        message: testLog.status === "failed" 
          ? "The test email failed: " + testLog.error
          : "Test email sent.",
        log: testLog,
        logs: readDb().edmLogs || []
      });
    } catch (error: any) {
      console.error("Couldn't send the test email:", error);
      res.status(500).json({ error: error?.message || "Couldn't send the test email" });
    }
  });

  // Rotation themes, the wheel, theme suggestions and sending picks back
  registerThemeRoutes(app);

  // Catch unmatched API routes and return structured JSON (prevents HTML error leakage)
  app.all("/api/*", (req, res) => {
    res.status(404).json({ error: `API route ${req.method} ${req.path} not found.` });
  });

  // --- VITE MIDDLEWARE & STATIC FILE SERVING ---

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Movie Club Server booted and running on http://0.0.0.0:${PORT}`);
    shrinkLargeAvatars().catch((err) => console.error("Could not shrink member photos:", err));
  });
}

// Older member photos were uploaded full size. Shrink them once so every page with photos loads quickly.
async function shrinkLargeAvatars() {
  for (const u of readDb().users) {
    const before = u.avatarUrl || "";
    let after: string;
    try {
      after = await shrinkAvatar(before);
    } catch (err) {
      console.error(`Could not shrink ${u.username}'s photo, keeping it as is:`, err);
      continue;
    }
    if (after === before) continue;
    await mutateDb((db) => {
      const member = db.users.find((m) => m.username === u.username);
      // Only if it hasn't changed in the meantime
      if (member && member.avatarUrl === before) member.avatarUrl = after;
    });
    console.log(`Shrank ${u.username}'s photo`);
  }
}

startServer();
