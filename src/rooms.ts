import { useLayoutEffect } from "react";

// Each section of the site has its own colours, set in index.css under :root[data-room].
// Film and member pages slide over a tab, so they take over its colours while they're open.
export type Room = "home" | "schedule" | "memories" | "you" | "film";

const stack: Room[] = ["home"];

function paint() {
  const root = document.documentElement;
  root.dataset.room = stack[stack.length - 1];
  // Match the phone's status bar to the page
  const header = getComputedStyle(root).getPropertyValue("--color-ink-deep").trim();
  if (header) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", header);
}

export function useTabRoom(room: Room) {
  useLayoutEffect(() => {
    stack[0] = room;
    paint();
  }, [room]);
}

export function useOverlayRoom(room: Room) {
  useLayoutEffect(() => {
    stack.push(room);
    paint();
    return () => {
      stack.splice(stack.lastIndexOf(room), 1);
      paint();
    };
  }, [room]);
}
