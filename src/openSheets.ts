import { useEffect, useId, useState, useSyncExternalStore } from "react";

// Keeps track of which pop-ups are open, so there's only ever one at a time.
let open: string[] = [];
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

// Every pop-up calls this. Returns a check for whether it's the top one.
export function useRegisterSheet(): () => boolean {
  const id = useId();
  useEffect(() => {
    open = [...open, id];
    changed();
    return () => {
      open = open.filter((o) => o !== id);
      changed();
    };
  }, [id]);
  return () => open[open.length - 1] === id;
}

export const anySheetOpen = () => open.length > 0;

// For pop-ups the site opens by itself (a new film, the spin reminder): true once nothing else is
// open, so they never land on top of a review someone is writing. Pass null when there's nothing to show.
export function usePromptTurn(prompt: string | null, delay = 250): boolean {
  const busy = useSyncExternalStore(subscribe, anySheetOpen);
  const [turn, setTurn] = useState<string | null>(null);
  useEffect(() => {
    if (!prompt) {
      setTurn(null);
      return;
    }
    if (busy || turn === prompt) return;
    const timer = setTimeout(() => !anySheetOpen() && setTurn(prompt), delay);
    return () => clearTimeout(timer);
  }, [prompt, busy, turn, delay]);
  return prompt !== null && turn === prompt;
}
