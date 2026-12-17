import { useLayoutEffect } from "react";

// Each section of the site has its own colours, set in index.css under [data-room].
// The tab you're on colours the page; a sheet can carry its own colours without changing the page behind it.
export type Room = "home" | "schedule" | "memories" | "you" | "film";

export function useTabRoom(room: Room) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.room = room;
    // Match the phone's status bar to the page
    const header = getComputedStyle(root).getPropertyValue("--color-ink-deep").trim();
    if (header) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", header);
  }, [room]);
}
