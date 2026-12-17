import React, { useLayoutEffect, useRef, useState } from "react";

// Long writing, shortened to a few lines with a button to read the rest.
// The button only appears when there really is more to read. Extra buttons can share its row.
export default function ClampedText({ text, lines, more = "Read more", className = "", actions }: { text: string; lines: number; more?: string; className?: string; actions?: React.ReactNode }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 2);
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [text, lines, open]);

  return (
    <>
      <p
        ref={ref}
        className={`whitespace-pre-line break-words ${className}`}
        style={open ? undefined : { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: lines, overflow: "hidden" }}
      >
        {text}
      </p>
      {(long || actions) && (
        <div className="-mb-2 flex items-center justify-between gap-2">
          {long ? (
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="min-h-11 font-semibold text-amber-500 cursor-pointer">
              {open ? "Show less" : more}
            </button>
          ) : (
            <span />
          )}
          {actions}
        </div>
      )}
    </>
  );
}
