import React, { useEffect, useState } from "react";

// A button that asks "are you sure?" in its own place: the first tap changes its words, the second does it.
// Used inside pop-ups, so nothing has to open on top of them.
export default function ConfirmButton({ label, confirm, onConfirm, disabled, className = "", children }: { label: string; confirm: string; onConfirm: () => void; disabled?: boolean; className?: string; children: React.ReactNode }) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const timer = setTimeout(() => setAsking(false), 4000);
    return () => clearTimeout(timer);
  }, [asking]);
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={asking ? `${confirm} ${label}` : label}
      onClick={() => {
        if (asking) onConfirm();
        setAsking(!asking);
      }}
      className={asking ? "min-h-11 px-3 rounded-xl bg-red-700 text-ticket text-sm font-semibold cursor-pointer disabled:opacity-50" : className}
    >
      {asking ? confirm : children}
    </button>
  );
}
