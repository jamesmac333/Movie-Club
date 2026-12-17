// End-to-end checks against the production build (run "npm run build" first).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { spawn, ChildProcess } from "child_process";
import { makeSampleDb, fakePhoto, testPassword } from "./fixtures/sample-db.ts";

const PORT = 3000 + Math.floor(Math.random() * 1000) + 100;
const BASE = `http://127.0.0.1:${PORT}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mc-api-"));
const dbFile = path.join(dir, "server-db.json");
let server: ChildProcess;

before(async () => {
  fs.writeFileSync(dbFile, JSON.stringify(makeSampleDb()));
  server = spawn(process.execPath, [path.join(import.meta.dirname, "..", "dist", "server.cjs")], {
    env: { ...process.env, NODE_ENV: "production", PORT: String(PORT), DB_PATH: dbFile, SESSION_SECRET: "test-secret", SMTP_HOST: "" },
    stdio: "ignore"
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${BASE}/api/nights`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("server did not start");
});

after(() => server?.kill());

const json = (body: unknown, token?: string) => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body)
});

async function login(username: string) {
  const res = await fetch(`${BASE}/api/auth/login`, json({ username, password: testPassword(username) }));
  assert.equal(res.status, 200);
  return (await res.json()).token as string;
}

test("public pages load", async () => {
  for (const p of ["/", "/api/users", "/api/nights", "/api/reviews", "/api/overviews"]) {
    assert.equal((await fetch(BASE + p)).status, 200, p);
  }
});

test("security headers are sent", async () => {
  const res = await fetch(`${BASE}/`);
  assert.match(res.headers.get("content-security-policy") || "", /default-src 'self'/);
  assert.equal(res.headers.get("x-frame-options"), "DENY");
});

test("strangers cannot change data or read admin data", async () => {
  assert.equal((await fetch(`${BASE}/api/edm`)).status, 401);
  assert.equal((await fetch(`${BASE}/api/admin/backup/download?requester=james`)).status, 401);
  assert.equal((await fetch(`${BASE}/api/auth/change-password`, json({ username: "James", newPassword: "x" }))).status, 401);
  assert.equal((await fetch(`${BASE}/api/reviews`, json({ movieNightId: "night-1", user: "Tom Sakai", rating: 1, comment: "x" }))).status, 401);
});

test("members cannot use admin features by claiming to be James", async () => {
  const tom = await login("Tom");
  const res = await fetch(`${BASE}/api/edm`, { headers: { Authorization: `Bearer ${tom}` } });
  assert.equal(res.status, 403);
  const reset = await fetch(`${BASE}/api/auth/admin-set-password`, json({ adminUsername: "james", targetUsername: "James", newPassword: "x" }, tom));
  assert.equal(reset.status, 403);
});

test("a review is always saved under the signed-in member's name", async () => {
  const max = await login("Max");
  const res = await fetch(`${BASE}/api/reviews`, json({ movieNightId: "night-1", user: "Ash Macintosh", rating: 4, comment: "mine" }, max));
  assert.equal(res.status, 200);
  const reviews = await (await fetch(`${BASE}/api/reviews`)).json();
  assert.ok(reviews.some((r: { user: string; comment: string }) => r.user === "Max Smith" && r.comment === "mine"));
});

test("films from before the data loss can be rated with stars only; newer ones need words", async () => {
  const amy = await login("Amy");
  assert.equal((await fetch(`${BASE}/api/reviews`, json({ movieNightId: "night-2", rating: 3.5, comment: "" }, amy))).status, 200);
  const saved = (await (await fetch(`${BASE}/api/reviews`)).json()).find((r: { user: string; movieNightId: string }) => r.user === "Amy Walsh" && r.movieNightId === "night-2");
  assert.equal(saved.rating, 3.5);
  assert.equal(saved.comment, "");
  assert.equal((await fetch(`${BASE}/api/reviews`, json({ movieNightId: "night-3", rating: 4, comment: "" }, amy))).status, 400);
  assert.equal((await fetch(`${BASE}/api/reviews`, json({ movieNightId: "night-2", rating: 9, comment: "x" }, amy))).status, 400);
});

test("repeated wrong passwords are blocked", async () => {
  for (let i = 0; i < 5; i++) {
    assert.equal((await fetch(`${BASE}/api/auth/login`, json({ username: "Amy", password: "wrong" }))).status, 401);
  }
  const blocked = await fetch(`${BASE}/api/auth/login`, json({ username: "Amy", password: testPassword("Amy") }));
  assert.equal(blocked.status, 429);
});

test("a member's own photo stays locked until they've filled in the gaps", async () => {
  const madison = await login("Madison");
  const locked = await fetch(`${BASE}/api/users/Madison/avatar`, { ...json({ avatarUrl: fakePhoto(0.2) }, madison), method: "PUT" });
  assert.equal(locked.status, 403);
  assert.equal((await locked.json()).code, "PHOTO_LOCKED");

  // Admins can still set someone else's photo
  const ash = await login("Ash");
  const byAdmin = await fetch(`${BASE}/api/users/Tom/avatar`, { ...json({ avatarUrl: fakePhoto(0.2) }, ash), method: "PUT" });
  assert.equal(byAdmin.status, 200);
});

test("profile photos are stored as files and cached by browsers", async () => {
  const madison = await login("Madison");
  // Both lost nights reviewed with words, so Madison's photo is unlocked
  for (const night of ["night-1", "night-2"]) {
    const saved = await fetch(`${BASE}/api/reviews`, json({ movieNightId: night, user: "Madison Hill", rating: 4, comment: "Loved it." }, madison));
    assert.equal(saved.status, 200);
  }
  const upload = await fetch(`${BASE}/api/users/Madison/avatar`, { ...json({ avatarUrl: fakePhoto(0.2) }, madison), method: "PUT" });
  assert.equal(upload.status, 200);
  const users = await (await fetch(`${BASE}/api/users`)).json();
  const url = users.find((u: { username: string }) => u.username === "Madison").avatarUrl as string;
  assert.match(url, /\?v=/);
  const img = await fetch(BASE + url);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get("content-type"), "image/jpeg");
  assert.match(img.headers.get("cache-control") || "", /immutable/);
  assert.ok(fs.readdirSync(path.join(dir, "images")).length > 0);
});

test("a recap with a large photo saves without bloating the database", async () => {
  const ash = await login("Ash");
  const res = await fetch(`${BASE}/api/overviews`, json({ movieNightId: "night-1", title: "Photo night", content: "Recap", imageUrl: fakePhoto(9) }, ash));
  assert.equal(res.status, 200);
  const overview = (await res.json()).overview;
  assert.match(overview.imageUrl, /^\/api\/overviews\/.+\/image\?v=/);
  assert.equal((await fetch(BASE + overview.imageUrl)).status, 200);
  await new Promise((r) => setTimeout(r, 500)); // email log is written in the background
  assert.ok(fs.statSync(dbFile).size < 200_000, "photo is not stored inside the database");
});

const authed = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });
const send = (method: string, body: unknown, token: string) => ({ ...json(body, token), method });

test("only admins can manage themes and spin the wheel", async () => {
  const tom = await login("Tom");
  assert.equal((await fetch(`${BASE}/api/admin/themes`, authed(tom))).status, 403);
  assert.equal((await fetch(`${BASE}/api/admin/themes`, json({ name: "Sneaky" }, tom))).status, 403);
  assert.equal((await fetch(`${BASE}/api/admin/themes/spin`, json({}, tom))).status, 403);
});

test("members suggest themes and admins add them with their own wording", async () => {
  const tom = await login("Tom");
  const james = await login("James");
  assert.equal((await fetch(`${BASE}/api/theme-suggestions`, json({ name: "Heists", description: "Robberies and cons" }, tom))).status, 200);
  assert.equal((await fetch(`${BASE}/api/theme-suggestions`, json({ name: "heists" }, tom))).status, 409, "duplicates are refused");
  const mine = await (await fetch(`${BASE}/api/theme-suggestions/mine`, authed(tom))).json();
  assert.equal(mine.length, 1);

  const state = await (await fetch(`${BASE}/api/admin/themes`, authed(james))).json();
  const res = await fetch(`${BASE}/api/admin/theme-suggestions/${state.suggestions[0].id}/accept`, json({ name: "Heists & Cons", description: "Robberies and cons" }, james));
  const after = await res.json();
  assert.equal(res.status, 200);
  assert.equal(after.suggestions.length, 0);
  assert.equal(after.themes[0].name, "Heists & Cons");
  assert.equal(after.themes[0].suggestedBy, "Tom Sakai");
});

test("the wheel: one veto, then the next spin is final and the theme never comes round again", async () => {
  const james = await login("James");
  for (const name of ["Space", "Musicals", "Debuts"]) {
    assert.equal((await fetch(`${BASE}/api/admin/themes`, json({ name }, james))).status, 200);
  }

  // A round starts with Ash, so Ash's night is the one (and only) rotation to spin for
  const before = await (await fetch(`${BASE}/api/admin/themes`, authed(james))).json();
  assert.deepEqual(before.startOptions.map((o: { startNightId: string }) => o.startNightId), ["night-3"]);
  assert.equal(before.startOptions[0].partial, false, "Ash's night starts a whole rotation");
  assert.equal((await fetch(`${BASE}/api/admin/themes/spin`, json({ startNightId: "night-1" }, james))).status, 409, "a past night can't start a theme");

  const first = await (await fetch(`${BASE}/api/admin/themes/spin`, json({}, james))).json();
  assert.equal(first.final, false);
  assert.equal(first.wheel.length, 4);
  assert.equal((await fetch(`${BASE}/api/admin/themes/spin`, json({}, james))).status, 409, "can't re-roll without deciding");

  assert.equal((await fetch(`${BASE}/api/admin/themes/spin/veto`, json({ removeForGood: true }, james))).status, 200);
  assert.equal((await fetch(`${BASE}/api/admin/themes/spin/veto`, json({}, james))).status, 409, "only one veto");

  const second = await (await fetch(`${BASE}/api/admin/themes/spin`, json({}, james))).json();
  assert.equal(second.final, true);
  assert.equal(second.wheel.length, 3);
  assert.notEqual(second.winner.id, first.winner.id);
  assert.ok(!second.themes.some((t: { id: string }) => t.id === first.winner.id), "vetoed for good");
  assert.equal(second.themes.find((t: { id: string }) => t.id === second.winner.id).status, "used");

  const publicThemes = await (await fetch(`${BASE}/api/rotation-themes`)).json();
  assert.equal(publicThemes.length, 1);
  assert.equal(publicThemes[0].number, 1, "the first themed rotation is Rotation 1");
  assert.equal(publicThemes[0].length, 6, "Ash through to Max");
  assert.equal(publicThemes[0].name, second.winner.name);
  const nights = await (await fetch(`${BASE}/api/nights`)).json();
  assert.match(nights.find((n: { id: string }) => n.id === publicThemes[0].startNightId).selector, /^Ash/);

  // Nothing else is waiting for a theme, so there's nothing to spin for
  const state = await (await fetch(`${BASE}/api/admin/themes`, authed(james))).json();
  assert.deepEqual(state.startOptions, []);
  assert.equal((await fetch(`${BASE}/api/admin/themes/spin`, json({}, james))).status, 409);

  // Clearing a rotation that hasn't started puts its theme back on the wheel
  assert.equal((await fetch(`${BASE}/api/admin/rotation-themes/night-3`, { ...authed(james), method: "DELETE" })).status, 200);
  const cleared = await (await fetch(`${BASE}/api/admin/themes`, authed(james))).json();
  assert.equal(cleared.themes.find((t: { id: string }) => t.id === second.winner.id).status, "available");

  // A spin pressed by mistake can be cancelled, and the veto comes back
  const oops = await (await fetch(`${BASE}/api/admin/themes/spin`, json({}, james))).json();
  assert.equal(oops.final, false);
  const cancelled = await (await fetch(`${BASE}/api/admin/themes/spin/cancel`, json({}, james))).json();
  assert.equal(cancelled.spin, null);
  assert.equal((await fetch(`${BASE}/api/admin/themes/spin/cancel`, json({}, james))).status, 409);

  const third = await (await fetch(`${BASE}/api/admin/themes/spin`, json({}, james))).json();
  assert.equal(third.spin.startNightId, "night-3");
  assert.equal(third.spin.vetoed, false);
  assert.equal((await fetch(`${BASE}/api/admin/themes/spin/lock`, json({}, james))).status, 200);
  const after = await (await fetch(`${BASE}/api/rotation-themes`)).json();
  assert.equal(after.length, 1);
  assert.equal(after[0].startNightId, "night-3");
  assert.equal(after[0].number, 1);
  assert.equal(after[0].length, 6);
});

test("an admin can send a pick back to the host", async () => {
  const tom = await login("Tom");
  const ash = await login("Ash");
  assert.equal((await fetch(`${BASE}/api/nights/night-1/send-back`, json({ note: "x" }, tom))).status, 403);
  // A night that has already happened keeps its pick
  assert.equal((await fetch(`${BASE}/api/nights/night-1/send-back`, json({ note: "x" }, ash))).status, 409);
  const reopen = await fetch(`${BASE}/api/nights/night-1/status`, { ...json({ status: "scheduled", requester: "Ash" }, ash), method: "PUT" });
  assert.equal(reopen.status, 200);
  const res = await fetch(`${BASE}/api/nights/night-1/send-back`, json({ note: "Not a heist" }, ash));
  assert.equal(res.status, 200);
  const { night } = await res.json();
  assert.equal(night.movie, null);
  assert.equal(night.sentBack.title, "Parasite");
  assert.equal(night.sentBack.note, "Not a heist");
});

test("admins see how many theme suggestions are waiting", async () => {
  const madison = await login("Madison");
  const james = await login("James");
  assert.equal((await fetch(`${BASE}/api/admin/themes/summary`, authed(madison))).status, 403);
  assert.equal((await fetch(`${BASE}/api/theme-suggestions`, json({ name: "Road trips" }, madison))).status, 200);
  const summary = await (await fetch(`${BASE}/api/admin/themes/summary`, authed(james))).json();
  assert.equal(summary.suggestions, 1);
});

test("a night can't be moved onto a day that already has one", async () => {
  const james = await login("James");
  const move = (date: string) => fetch(`${BASE}/api/nights/night-3/date`, { ...json({ date, requester: "James" }, james), method: "PUT" });
  // 8:30 pm on 9 Oct in NZ, the same day as Max's night
  const clash = await move("2026-10-09T07:30:00.000Z");
  assert.equal(clash.status, 409);
  assert.match((await clash.json()).error, /Max's night is already on that day/);
  assert.equal((await move("not a date")).status, 400);
  const nights = await (await fetch(`${BASE}/api/nights`, { headers: { Authorization: `Bearer ${james}` } })).json();
  assert.equal(nights.find((n: { id: string }) => n.id === "night-3").date, "2099-01-01T06:00:00.000Z", "the night didn't move (and its old zoneless date now reads as 7 pm NZ)");
});

test("moving a night under a week before the next asks before pushing it", async () => {
  const james = await login("James");
  const nights = await (await fetch(`${BASE}/api/nights`, { headers: { Authorization: `Bearer ${james}` } })).json();
  const upcoming = nights.filter((n: { status: string }) => n.status === "scheduled").sort((a: { date: string }, b: { date: string }) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const [first, second] = upcoming;
  const sixDaysBefore = new Date(new Date(second.date).getTime() - 6 * 24 * 3600 * 1000).toISOString();
  const move = (body: object) => fetch(`${BASE}/api/nights/${first.id}/date`, { ...json({ date: sixDaysBefore, requester: "James", ...body }, james), method: "PUT" });

  const ask = await move({});
  assert.equal(ask.status, 409);
  const { confirm } = await ask.json();
  assert.deepEqual(confirm.map((p: { id: string }) => p.id), [second.id]);

  const res = await move({ pushFollowing: true });
  assert.equal(res.status, 200);
  const { moved } = await res.json();
  assert.equal(moved[0].id, second.id);
  const after = await (await fetch(`${BASE}/api/nights`, { headers: { Authorization: `Bearer ${james}` } })).json();
  const pushed = after.find((n: { id: string }) => n.id === second.id);
  assert.equal(new Date(pushed.date).getTime() - new Date(second.date).getTime(), 7 * 24 * 3600 * 1000);
});

test("only admins can re-align dates, and it shows the changes before making them", async () => {
  const tom = await login("Tom");
  const james = await login("James");
  assert.equal((await fetch(`${BASE}/api/admin/nights/realign-dates`, json({}, tom))).status, 403);
  const preview = await (await fetch(`${BASE}/api/admin/nights/realign-dates`, json({}, james))).json();
  assert.equal(preview.applied, false);
  const applied = await (await fetch(`${BASE}/api/admin/nights/realign-dates`, json({ apply: true }, james))).json();
  assert.deepEqual(applied.changes, preview.changes);
  const again = await (await fetch(`${BASE}/api/admin/nights/realign-dates`, json({}, james))).json();
  assert.deepEqual(again.changes, [], "already on track after re-aligning");
});

test("members can react to each other's reviews, and only as themselves", async () => {
  const [james, tom] = [await login("James"), await login("Tom")];
  const react = (id: string, body: unknown, token?: string) =>
    fetch(`${BASE}/api/reviews/${id}/reactions`, { ...json(body, token), method: "PUT" });
  // Both have reviewed the night, so both can see each other's
  for (const [who, token] of [["James Macintosh", james], ["Tom Sakai", tom]] as const) {
    assert.equal((await fetch(`${BASE}/api/reviews`, json({ movieNightId: "night-1", user: who, rating: 4, comment: "reaction test" }, token))).status, 200);
  }
  const all = await (await fetch(`${BASE}/api/reviews`)).json();
  const toms = all.find((r: any) => r.movieNightId === "night-1" && r.user === "Tom Sakai");

  assert.equal((await react(toms.id, { emoji: "😂" })).status, 401, "signed out");
  assert.equal((await react(toms.id, { emoji: "<b>" }, james)).status, 400, "not one of ours");
  assert.equal((await react(toms.id, { emoji: "😂" }, tom)).status, 403, "own review");
  assert.equal((await react("nope", { emoji: "😂" }, james)).status, 404);

  const added = await react(toms.id, { emoji: "😂", username: "Max" }, james);
  assert.equal(added.status, 200);
  assert.deepEqual((await added.json()).review.reactions, { "😂": ["James"] });
  assert.deepEqual((await (await react(toms.id, { emoji: "😂" }, james)).json()).review.reactions, {}, "a second tap takes it back");
});

test("a guest pass lets one person in to review one night, and nothing else", async () => {
  const [james, tom] = [await login("James"), await login("Tom")];
  const call = (method: string, path: string, token?: string, body: unknown = {}) =>
    fetch(`${BASE}${path}`, method === "GET" ? { headers: token ? { Authorization: `Bearer ${token}` } : {} } : { ...json(body, token), method });
  const enter = (code: string, name: string) => call("POST", "/api/auth/guest", undefined, { code, name });

  assert.equal((await call("POST", "/api/admin/guests", tom)).status, 403, "only admins make passes");
  const nights = await (await call("GET", "/api/nights")).json();
  const next = nights.filter((n: any) => n.status === "scheduled").sort((a: any, b: any) => +new Date(a.date) - +new Date(b.date))[0];
  assert.equal((await call("PUT", `/api/nights/${next.id}/movie`, james, { movieTitle: "Tomb Raider", selector: next.selector })).status, 200);
  const pass = await (await call("POST", "/api/admin/guests", james)).json();
  assert.equal(pass.nightId, next.id);
  assert.equal(+new Date(pass.endsAt) - +new Date(next.date), 7 * 86400000, "a week from the night");

  assert.equal((await enter("CLUB-WRONG2", "Sam")).status, 401);
  const signIn = await enter(pass.code.toLowerCase().replace("-", " "), "  Sam   Lee ");
  assert.equal(signIn.status, 200, "spaces and capitals don't matter");
  const { token: sam, user } = await signIn.json();
  assert.equal(user.name, "Sam Lee (Guest)");
  assert.equal(user.isAdmin, false);
  assert.equal((await enter(pass.code, "Someone Else")).status, 409, "one pass, one person");
  assert.equal((await enter(pass.code, "sam lee")).status, 200, "the same person can come back");

  const review = { movieNightId: next.id, user: "Ash Macintosh", rating: 4, comment: "Great night" };
  assert.equal((await call("GET", "/api/reviews", sam)).status, 200);
  assert.equal((await call("POST", "/api/reviews", sam, review)).status, 403, "not before the film");
  assert.equal((await call("POST", "/api/reviews", sam, { ...review, movieNightId: "night-1" })).status, 403, "not another night");
  for (const [method, path] of [
    ["PUT", `/api/nights/${next.id}/movie`], ["POST", `/api/nights/${next.id}/reset-movie`], ["PUT", `/api/nights/${next.id}/date`], ["PUT", `/api/nights/${next.id}/status`],
    ["PUT", "/api/reviews/rev-1"], ["DELETE", "/api/reviews/rev-1"], ["PUT", "/api/reviews/rev-1/reactions"], ["PUT", "/api/reviews/rev-1/star"],
    ["POST", "/api/auth/change-password"], ["PUT", "/api/users/James/avatar"], ["POST", "/api/theme-suggestions"], ["GET", "/api/calendar-link"],
    ["GET", "/api/admin/guests"], ["POST", "/api/admin/guests"], ["GET", "/api/edm"], ["GET", "/api/admin/backup/download"]
  ]) assert.equal((await call(method, path, sam, { emoji: "😂", requester: "James", requesterName: "James Macintosh" })).status, 403, `${method} ${path}`);

  // The film starts
  const started = new Date(Date.now() - 3600000).toISOString();
  assert.equal((await call("PUT", `/api/nights/${next.id}/date`, james, { date: started, pushFollowing: false })).status, 200);
  const posted = await call("POST", "/api/reviews", sam, review);
  assert.equal(posted.status, 200);
  const mine = (await posted.json()).review;
  assert.equal(mine.user, "Sam Lee (Guest)", "saved under the name they gave, not one they claim");
  assert.equal(mine.guestId, pass.id);
  assert.equal((await call("PUT", `/api/reviews/${mine.id}`, sam, { rating: 4.5, comment: "Even better" })).status, 200);
  assert.equal((await call("PUT", `/api/reviews/${mine.id}/star`, await login("Ash"))).status, 400, "not up for Ash's favourite");

  const listed = await (await call("GET", "/api/admin/guests", james)).json();
  assert.deepEqual([listed[0].status, listed[0].name, listed[0].reviewed], ["active", "Sam Lee", true]);
  assert.equal((await call("POST", `/api/admin/guests/${pass.id}/email`, james, { email: "not an address" })).status, 400);

  // Just over a week later
  await call("PUT", `/api/nights/${next.id}/date`, james, { date: new Date(Date.now() - 7.1 * 86400000).toISOString(), pushFollowing: false });
  const ended = await call("GET", "/api/reviews", sam);
  assert.equal(ended.status, 401, "signed out everywhere once it ends");
  assert.equal((await ended.json()).code, "AUTH_REQUIRED");
  assert.equal((await enter(pass.code, "Sam Lee")).status, 410);
  assert.ok((await (await call("GET", "/api/reviews")).json()).some((r: any) => r.id === mine.id), "the review stays");
});

test("cancelling a guest pass signs the guest out straight away", async () => {
  const james = await login("James");
  const pass = await (await fetch(`${BASE}/api/admin/guests`, json({}, james))).json();
  // Sharing a member's name doesn't give them that member's access
  const { token, user } = await (await fetch(`${BASE}/api/auth/guest`, json({ code: pass.code, name: "James Macintosh" }))).json();
  assert.equal(user.name, "James Macintosh (Guest)");
  assert.equal((await fetch(`${BASE}/api/admin/guests`, { headers: { Authorization: `Bearer ${token}` } })).status, 403);
  const look = () => fetch(`${BASE}/api/nights`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal((await look()).status, 200);
  assert.equal((await fetch(`${BASE}/api/admin/guests/${pass.id}`, { ...json({}, james), method: "DELETE" })).status, 200);
  assert.equal((await look()).status, 401);
});
