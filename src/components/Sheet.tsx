import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { ChevronLeft, X } from "lucide-react";
import { anySheetOpen, useRegisterSheet } from "../openSheets.ts";

// The club's one pop-up: a card that slides up over the page, dims what's behind it, and can be
// swiped back down. It also closes on the dimmed page, the close button or Escape.
// Put it inside <AnimatePresence> so it can slide away.
//
// Two rules. It takes the colours of the section you're in, so don't give it its own. And never open
// one from inside another: show the next thing in the same card, with onBack, as ClubPages.tsx does.

// Where a page inside the card puts its always-in-reach button
const FooterSlot = createContext<HTMLElement | null>(null);
export function SheetFooter({ children }: { children: React.ReactNode }) {
  const slot = useContext(FooterSlot);
  return slot ? createPortal(children, slot) : null;
}

// The part of the screen the on-screen keyboard leaves free. iPhones shrink only this, not the page.
function useVisibleArea() {
  const read = () => {
    const v = window.visualViewport;
    return v ? { top: v.offsetTop, height: v.height } : { top: 0, height: window.innerHeight };
  };
  const [area, setArea] = useState(read);
  useEffect(() => {
    const v = window.visualViewport;
    if (!v) return;
    const update = () => setArea(read());
    v.addEventListener("resize", update);
    v.addEventListener("scroll", update);
    return () => {
      v.removeEventListener("resize", update);
      v.removeEventListener("scroll", update);
    };
  }, []);
  return area;
}

interface SheetProps {
  // Names the sheet for screen readers: either the id of its heading, or the words themselves
  labelledBy?: string;
  label?: string;
  onClose: () => void;
  children: React.ReactNode;
  // Goes to the previous page inside this card
  onBack?: () => void;
  // Changes when the card shows a different page, so each one keeps its own scroll position.
  // Depth is how many pages in it is.
  page?: string;
  depth?: number;
  // Fills most of the screen however short its content is
  tall?: boolean;
  wide?: boolean;
  // No side padding, for sheets that start with a photo
  flush?: boolean;
}

export default function Sheet({ labelledBy, label, onClose, onBack, page = "", depth = 0, children, tall, wide, flush }: SheetProps) {
  const isTop = useRegisterSheet();
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const scrolled = useRef<Record<string, number>>({});
  const lastDepth = useRef(depth);
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const back = useRef(onBack);
  back.current = onBack;
  const area = useVisibleArea();
  const reduce = useReducedMotion();
  const away = window.innerHeight;
  const y = useMotionValue(reduce ? 0 : away);
  // The page behind brightens as the sheet is pulled down
  const dim = useTransform(y, [0, away], [1, 0]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (!panel.current?.contains(before)) panel.current?.focus({ preventScroll: true });
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isTop()) (back.current || close.current)();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (!anySheetOpen()) {
        document.documentElement.style.overflow = "";
        document.body.style.overflow = "";
      }
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  // Going back returns to where you were; a new page starts at the top
  useLayoutEffect(() => {
    if (depth > lastDepth.current) scrolled.current[page] = 0;
    lastDepth.current = depth;
    if (scroller.current) scroller.current.scrollTop = scrolled.current[page] || 0;
  }, [page, depth]);

  // Swipe down to close. A swipe that starts in something already scrolled scrolls that instead,
  // so in a long sheet you scroll back to the top first, or pull on the handle.
  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    let start: { x: number; y: number } | null = null;
    let dragging = false;
    let last = { y: 0, t: 0 };
    let speed = 0;

    const onStart = (e: TouchEvent) => {
      start = null;
      dragging = false;
      if (e.touches.length !== 1) return;
      const target = e.target as HTMLElement;
      // Leave text selection and the cursor alone while typing
      if (target === document.activeElement && /^(INPUT|TEXTAREA)$/.test(target.tagName)) return;
      for (let node: HTMLElement | null = target; node && node !== el; node = node.parentElement) {
        if (node.scrollTop > 0) return;
      }
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      if (!dragging) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        // Scrolling down the sheet, or sliding along the stars
        if (dy <= 0 || Math.abs(dx) > dy) {
          start = null;
          return;
        }
        dragging = true;
        last = { y: dy, t: e.timeStamp };
      }
      if (e.cancelable) e.preventDefault();
      if (e.timeStamp > last.t) speed = (dy - last.y) / (e.timeStamp - last.t);
      last = { y: dy, t: e.timeStamp };
      y.stop();
      y.set(Math.max(0, dy));
    };
    const onEnd = (e: TouchEvent) => {
      if (!dragging) return;
      dragging = false;
      start = null;
      const pulled = y.get();
      const flicked = speed > 0.5 && e.timeStamp - last.t < 100 && pulled > 24;
      if (e.type === "touchend" && (pulled > Math.min(140, el.offsetHeight * 0.3) || flicked)) close.current();
      // Not far enough, or the owner kept it open: settle back
      else animate(y, 0, { type: "spring", stiffness: 420, damping: 38 });
    };

    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [y]);

  const height = Math.round(area.height * (tall ? 0.92 : 0.88));

  return createPortal(
    <FooterSlot.Provider value={footer}>
      <div className="fixed inset-x-0 z-50 flex items-end sm:items-center justify-center text-zinc-100" style={{ top: area.top, height: area.height }}>
        <motion.div aria-hidden="true" onClick={onClose} style={{ opacity: dim }} className="absolute inset-x-0 -inset-y-96 bg-black/65" />
        <motion.div
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          aria-labelledby={labelledBy}
          tabIndex={-1}
          initial={reduce ? { opacity: 0 } : { y: away }}
          animate={reduce ? { opacity: 1 } : { y: 0 }}
          exit={reduce ? { opacity: 0, transition: { duration: 0.15 } } : { y: away, transition: { duration: 0.26, ease: [0.4, 0, 0.8, 0.4] } }}
          transition={reduce ? { duration: 0.15 } : { duration: 0.34, ease: [0.2, 0.9, 0.25, 1] }}
          style={{ y, maxHeight: height, height: tall ? height : undefined }}
          className={`relative w-full ${wide ? "sm:max-w-3xl" : "sm:max-w-lg"} flex flex-col overflow-hidden rounded-t-[28px] sm:rounded-[28px] ${tall ? "bg-zinc-950" : "bg-zinc-900"} border-t sm:border border-zinc-700 outline-none`}
        >
          <div className="relative shrink-0 h-12 touch-none">
            <span aria-hidden="true" className="sm:hidden absolute top-2.5 left-1/2 -translate-x-1/2 w-10 h-[5px] rounded-full bg-zinc-600" />
            {onBack && (
              <button type="button" onClick={onBack} className="absolute left-2 top-1.5 min-h-11 pl-1 pr-3 rounded-xl text-zinc-200 hover:text-zinc-50 inline-flex items-center gap-1 cursor-pointer">
                <ChevronLeft className="w-5 h-5" aria-hidden="true" />
                Back
              </button>
            )}
            <button type="button" onClick={onClose} aria-label="Close" className="absolute right-2 top-1.5 w-11 h-11 rounded-full text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800 flex items-center justify-center cursor-pointer">
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
          <div
            ref={scroller}
            onScroll={(e) => (scrolled.current[page] = e.currentTarget.scrollTop)}
            className={`min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain pb-[max(1.5rem,env(safe-area-inset-bottom))] ${flush ? "" : "px-5"}`}
          >
            {children}
          </div>
          <div ref={setFooter} className="empty:hidden shrink-0 border-t border-zinc-800 bg-ink-deep px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" />
        </motion.div>
      </div>
    </FooterSlot.Provider>,
    document.body
  );
}
