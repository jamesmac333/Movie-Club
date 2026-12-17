import React, { useEffect, useState } from "react";
import { Mail, Send, Share2, Ticket } from "lucide-react";
import type { GuestPass } from "../guestPass.ts";
import { MovieNight } from "../types.ts";
import { nextClubNight } from "../clubStats.ts";
import ConfirmButton from "./ConfirmButton.tsx";

const day = (d: string) => new Date(d).toLocaleDateString("en-NZ", { weekday: "long", day: "numeric", month: "long" }).replace(",", "");

async function request(path: string, method = "GET", body?: object) {
  const res = await fetch(path, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong. Try again.");
  return data;
}

// Admins: make a pass for a friend joining one night, then share or email it
export default function GuestPasses({ nights }: { nights: MovieNight[] }) {
  const [passes, setPasses] = useState<GuestPass[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const next = nextClubNight(nights);

  useEffect(() => {
    const load = () => request("/api/admin/guests").then(setPasses).catch((e) => setError(e.message));
    load();
    // Shows when a guest signs in or posts their review
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, []);

  const update = (pass: GuestPass) => setPasses((prev) => (prev?.some((p) => p.id === pass.id) ? prev.map((p) => (p.id === pass.id ? pass : p)) : [pass, ...(prev || [])]));
  const run = async (action: () => Promise<GuestPass>) => {
    setBusy(true);
    setError("");
    try {
      update(await action());
      return true;
    } catch (e: any) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const current = (passes || []).filter((p) => p.status === "waiting" || p.status === "active");
  const over = (passes || []).filter((p) => p.status === "ended" || p.status === "cancelled");

  return (
    <div className="flex flex-col gap-4">
      <p className="text-zinc-300">A guest can look around as soon as you make their pass, and review one film night. The pass ends a week after it. One pass per person.</p>
      {next && (
        <button type="button" disabled={busy} onClick={() => run(() => request("/api/admin/guests", "POST", {}))} className="min-h-12 px-4 py-2 rounded-2xl bg-red-700 hover:bg-red-600 disabled:opacity-60 text-ticket font-semibold flex items-center justify-center gap-2 cursor-pointer">
          <Ticket className="w-5 h-5 shrink-0" aria-hidden="true" />
          New pass for {next.movie?.title || day(next.date)}
        </button>
      )}
      {error && <p role="alert" className="text-red-300">{error}</p>}
      {current.length > 0 && (
        <ul className="flex flex-col gap-3">
          {current.map((p) => <PassCard key={p.id} pass={p} busy={busy} run={run} />)}
        </ul>
      )}
      {over.length > 0 && (
        <div className="text-sm text-zinc-400">
          <p className="font-semibold text-zinc-300">Past guests</p>
          <ul>
            {over.slice(0, 8).map((p) => <li key={p.id}>{p.name || "Never used"}, {p.filmTitle || "film night"}{p.status === "cancelled" ? ", cancelled" : ""}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}

function PassCard({ pass, busy, run }: { key?: string; pass: GuestPass; busy: boolean; run: (action: () => Promise<GuestPass>) => Promise<boolean> }) {
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  // After the #, so the code never reaches web logs or analytics
  const link = `${window.location.origin}/#guest=${pass.code}`;
  const film = pass.filmTitle ? ` for ${pass.filmTitle}` : "";
  const message = `You're invited to Movie Club${film}${pass.nightDate ? `, ${day(pass.nightDate)} at 7 pm` : ""}. Sign in as our guest here: ${link} (code ${pass.code})`;

  const share = async () => {
    setNote("");
    try {
      if (navigator.share) await navigator.share({ text: message });
      else {
        await navigator.clipboard.writeText(message);
        setNote("Invite copied. Paste it into a message.");
      }
    } catch (e: any) {
      if (e?.name !== "AbortError") setNote("Couldn't open sharing. Copy the code above instead.");
    }
  };
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setNote("");
    const to = email.trim();
    if (await run(() => request(`/api/admin/guests/${pass.id}/email`, "POST", { email: to }))) {
      setNote(`Sent to ${to}.`);
      setEmail("");
    }
  };

  return (
    <li className="rounded-2xl bg-zinc-950 p-4 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xl font-semibold tracking-wide text-zinc-50 select-all break-all">{pass.code}</p>
          <p className="text-sm text-zinc-300">
            {pass.name ? `${pass.name} is signed in${pass.reviewed ? " and has posted a review" : ""}` : pass.emailedAt ? "Emailed, not used yet" : "Not used yet"}
          </p>
          <p className="text-sm text-zinc-400">{pass.filmTitle || "Film not chosen yet"}. Ends {day(pass.endsAt)}</p>
        </div>
        <ConfirmButton label={`Cancel pass ${pass.code}`} confirm="End it?" disabled={busy} onConfirm={() => run(() => request(`/api/admin/guests/${pass.id}`, "DELETE"))} className="min-h-11 px-2 -mt-1 text-sm font-medium text-zinc-400 hover:text-zinc-100 cursor-pointer">
          Cancel
        </ConfirmButton>
      </div>
      <button type="button" onClick={share} className="min-h-12 rounded-xl border border-zinc-600 hover:border-amber-500 text-zinc-100 font-semibold flex items-center justify-center gap-2 cursor-pointer">
        <Share2 className="w-4 h-4" aria-hidden="true" />
        Share the invite
      </button>
      <form onSubmit={send} className="flex gap-2">
        <label className="flex-1 min-w-0 relative">
          <span className="sr-only">Guest's email address</span>
          <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" aria-hidden="true" />
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Or email it to them" className="w-full h-12 rounded-xl border border-zinc-700 bg-zinc-900 pl-9 pr-3 text-base text-zinc-100 placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-amber-500" />
        </label>
        <button type="submit" disabled={busy} aria-label="Send the email" className="w-12 h-12 shrink-0 rounded-xl bg-red-700 hover:bg-red-600 disabled:opacity-60 text-ticket flex items-center justify-center cursor-pointer">
          <Send className="w-4 h-4" aria-hidden="true" />
        </button>
      </form>
      {note && <p role="status" className="text-sm text-zinc-200">{note}</p>}
    </li>
  );
}
