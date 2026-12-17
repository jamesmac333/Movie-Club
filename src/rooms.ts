import { useLayoutEffect } from "react";

// Each section of the site has its own colours, set in index.css under [data-room].
// The tab you're on colours the page and any card that slides up over it.
export type Room = "home" | "schedule" | "memories" | "you";

export function useTabRoom(room: Room) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.room = room;
    // Match the phone's status bar to the page
    const header = getComputedStyle(root).getPropertyValue("--color-ink-deep").trim();
    if (header) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", header);
  }, [room]);
}
