"use client";

import { useEffect, useState } from "react";
import { SearchIcon } from "@/components/ui/icons";
import { openCommandPalette } from "@/lib/commandPalette";

/**
 * The visible entry point to the command palette (Ctrl/Cmd+K is the other).
 * This is what makes the palette discoverable and what touch users tap,
 * since they have no keyboard shortcut. The shortcut hint is chosen after
 * mount: reading navigator during render would differ between server and
 * client and cause a hydration mismatch.
 */
export function CommandPaletteTrigger({ collapsed }: { collapsed: boolean }) {
  const [hint, setHint] = useState("Ctrl K");
  useEffect(() => {
    if (/mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent)) setHint("⌘K");
  }, []);

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={openCommandPalette}
        aria-label="Search or ask"
        title={`Search or ask (${hint})`}
        className="flex h-9 w-full items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
      >
        <SearchIcon className="h-4 w-4" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={openCommandPalette}
      className="flex w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-xs text-slate-400 transition hover:border-slate-300 hover:bg-white hover:text-slate-500"
    >
      <SearchIcon className="h-3.5 w-3.5 shrink-0" />
      <span className="flex-1 truncate">Search or ask…</span>
      <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-sans text-[10px] text-slate-400">{hint}</kbd>
    </button>
  );
}
