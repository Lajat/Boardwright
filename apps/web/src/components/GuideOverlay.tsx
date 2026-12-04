"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { apiFetch } from "@/lib/apiClient";
import { useGuide } from "@/context/GuideContext";
import { GUIDES, type GuideBeat } from "@/lib/guides";
import { CheckIcon, XIcon } from "@/components/ui/icons";
import type { Board } from "@boardwright/shared-types";

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const HOLE_PADDING = 6;
const MISSING_AFTER_MS = 3000;

function pageKind(pathname: string): "workspace" | "board" | "other" {
  if (/^\/boards\/[^/]+/.test(pathname)) return "board";
  if (/^\/workspaces\/[^/]+/.test(pathname)) return "workspace";
  return "other";
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

/** Picks a spot for the tooltip beside the highlighted element: the preferred side first, then any side where it fits, else pinned to the bottom of the screen. */
function placeTooltip(hole: Rect, size: { w: number; h: number }, preferred?: GuideBeat["placement"]) {
  const gap = 12;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const order = preferred ? [preferred, "bottom", "top", "right", "left"] : ["bottom", "top", "right", "left"];
  for (const side of order) {
    let top = 0;
    let left = 0;
    if (side === "bottom") {
      top = hole.top + hole.height + gap;
      left = hole.left;
    } else if (side === "top") {
      top = hole.top - size.h - gap;
      left = hole.left;
    } else if (side === "right") {
      top = hole.top;
      left = hole.left + hole.width + gap;
    } else {
      top = hole.top;
      left = hole.left - size.w - gap;
    }
    const sideways = side === "left" || side === "right";
    const fits = top >= 8 && top + size.h <= vh - 8 && (!sideways || (left >= 8 && left + size.w <= vw - 8));
    if (fits) return { top, left: clamp(left, 8, vw - size.w - 8) };
  }
  return { top: vh - size.h - 16, left: clamp(hole.left, 8, vw - size.w - 8) };
}

/**
 * The part of `el` that is actually visible: its box clipped by the viewport
 * AND by every scrolling/clipping ancestor (a modal body, a scrolled list).
 * getBoundingClientRect alone ignores that clipping. That is how the
 * spotlight once landed on a modal's footer: the comment box sat "inside the
 * window" but was scrolled out of its container's view, so its raw position
 * pointed at whatever was drawn on top of that spot.
 *
 * Stops climbing at a position:fixed ancestor, since those aren't clipped by
 * anything above them (a modal rendered inside an overflow:hidden page
 * region must not be cropped to that region).
 */
function visibleArea(el: HTMLElement, r: DOMRect): { rect: Rect | null; full: boolean } {
  let top = Math.max(r.top, 0);
  let left = Math.max(r.left, 0);
  let bottom = Math.min(r.bottom, window.innerHeight);
  let right = Math.min(r.right, window.innerWidth);

  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const style = getComputedStyle(p);
    if (/(auto|scroll|hidden|clip)/.test(style.overflowX + style.overflowY)) {
      const pr = p.getBoundingClientRect();
      top = Math.max(top, pr.top);
      left = Math.max(left, pr.left);
      bottom = Math.min(bottom, pr.bottom);
      right = Math.min(right, pr.right);
    }
    if (style.position === "fixed") break;
  }

  if (bottom <= top || right <= left) return { rect: null, full: false };
  const full = top <= r.top + 2 && left <= r.left + 2 && bottom >= r.bottom - 2 && right >= r.right - 2;
  return { rect: { top, left, width: right - left, height: bottom - top }, full };
}

/** A small looping picture of "pick up a card, drop it in the next list". */
function DragDemo() {
  return (
    <div aria-hidden className="mt-3 flex items-center gap-2 rounded-lg bg-slate-50 p-2">
      <div className="h-14 w-20 rounded-md bg-slate-200/70 p-1.5">
        <div className="h-5 w-full animate-[guide-drag_2.6s_ease-in-out_infinite] rounded bg-white shadow ring-1 ring-slate-300 motion-reduce:animate-none" />
      </div>
      <div className="h-14 w-20 rounded-md bg-slate-200/70" />
      <p className="text-[11px] leading-tight text-slate-400">Hold, drag, let go</p>
    </div>
  );
}

function FloatingCard({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 z-[59] w-[min(92vw,360px)] -translate-x-1/2 animate-[toast-in_0.2s_ease-out_both] rounded-xl bg-white p-4 shadow-2xl ring-1 ring-slate-200 motion-reduce:animate-none"
    >
      {children}
    </div>
  );
}

/**
 * The interactive layer behind the checklist: dims the page, cuts a hole
 * around the one element the user should use, and explains it beside it.
 * The dim is purely visual (pointer-events: none) so the highlighted
 * element, and everything else, stays fully clickable — it guides, it
 * doesn't trap. Mounted once in the (app) layout.
 */
export function GuideOverlay() {
  const { activeStep, beatIndex, phase, onboarding, stop, advanceBeat, retreatBeat } = useGuide();
  const pathname = usePathname();
  const router = useRouter();

  const guide = activeStep ? GUIDES[activeStep] : null;
  const beat = guide ? guide.beats[beatIndex] : null;

  const [rect, setRect] = useState<Rect | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [tipSize, setTipSize] = useState({ w: 300, h: 170 });
  const tipRef = useRef<HTMLDivElement>(null);
  const workspaceIdRef = useRef<string | null>(null);
  const navigatedFor = useRef<string | null>(null);

  const onRightPage = beat ? pageKind(pathname) === beat.where : false;

  /** Where to send the user for a beat: the seeded sample board, or the workspace that contains it. Falls back to the workspace list if the sample board is gone. */
  async function destinationFor(where: GuideBeat["where"]): Promise<string> {
    const boardId = onboarding?.sampleBoardId;
    if (where === "board") return boardId ? `/boards/${boardId}` : "/workspaces";
    if (workspaceIdRef.current) return `/workspaces/${workspaceIdRef.current}`;
    if (boardId) {
      try {
        const board = await apiFetch<Board>(`/boards/${boardId}`);
        workspaceIdRef.current = board.workspaceId;
        return `/workspaces/${board.workspaceId}`;
      } catch {
        // The sample board was deleted; fall through to the list.
      }
    }
    return "/workspaces";
  }

  // When a guide starts on the wrong kind of page, take the user there once.
  // Deliberately NOT repeated when they wander off later — that would fight
  // them; the "take me back" card below handles it instead.
  useEffect(() => {
    if (!activeStep) {
      navigatedFor.current = null;
      return;
    }
    if (navigatedFor.current === activeStep) return;
    navigatedFor.current = activeStep;
    const first = GUIDES[activeStep].beats[0];
    if (pageKind(pathname) !== first.where) {
      destinationFor(first.where).then((dest) => router.push(dest));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStep]);

  // Track the target element's position. Polling (rather than observing)
  // because the target may not exist yet — a modal that's about to open, a
  // form that appears after a click — and its position shifts with layout,
  // scrolling and resizing; one 200ms tick handles all of those.
  useEffect(() => {
    if (!beat) return;
    setRect(null);
    setNotFound(false);
    let missingSince: number | null = null;
    let hiddenSince: number | null = null;
    let scrollAttempts = 0;
    let lastScroll = 0;

    const tick = () => {
      const el = document.querySelector(beat.target) as HTMLElement | null;
      const r = el?.getBoundingClientRect();
      if (!el || !r || (r.width === 0 && r.height === 0)) {
        setRect(null);
        if (missingSince === null) missingSince = Date.now();
        else if (Date.now() - missingSince > MISSING_AFTER_MS && pageKind(window.location.pathname) === beat.where) {
          // The UI moved on (a form was closed, a modal dismissed): step
          // back to the previous beat if there is one, else say we can't find it.
          if (beatIndex > 0) retreatBeat();
          else setNotFound(true);
        }
        return;
      }
      missingSince = null;
      setNotFound(false);

      // If any of it is clipped (by the window or by a scrolling container
      // like the card modal's body), scroll it into view. Retried a few
      // times because the first attempt can run before a modal has finished
      // laying out; capped so a genuinely unreachable element can't make the
      // page jump around forever.
      const vis = visibleArea(el, r);
      if (!vis.full && scrollAttempts < 4 && Date.now() - lastScroll > 700) {
        scrollAttempts++;
        lastScroll = Date.now();
        el.scrollIntoView({ block: "center", behavior: "smooth" });
      }

      const visible = vis.rect;
      if (!visible) {
        setRect(null);
        if (hiddenSince === null) hiddenSince = Date.now();
        else if (Date.now() - hiddenSince > MISSING_AFTER_MS) setNotFound(true);
        return;
      }
      hiddenSince = null;
      setRect((prev) =>
        prev &&
        prev.top === visible.top &&
        prev.left === visible.left &&
        prev.width === visible.width &&
        prev.height === visible.height
          ? prev
          : visible
      );
    };

    tick();
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [beat, beatIndex, retreatBeat]);

  // "click" beats advance when the user actually clicks the highlighted element.
  useEffect(() => {
    if (!beat || beat.advance !== "click") return;
    function onClick(e: MouseEvent) {
      const el = document.querySelector(beat!.target);
      // Slight delay so the UI the click triggers (a modal, a form) can render before the next beat looks for its target.
      if (el && e.target instanceof Node && el.contains(e.target)) setTimeout(advanceBeat, 150);
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [beat, advanceBeat]);

  useLayoutEffect(() => {
    if (!tipRef.current) return;
    const { width, height } = tipRef.current.getBoundingClientRect();
    setTipSize((prev) => (prev.w === width && prev.h === height ? prev : { w: width, h: height }));
  });

  if (!activeStep || !guide || !beat) return null;

  if (phase === "done") {
    return (
      <FloatingCard>
        <div className="flex items-center gap-2.5">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
            <CheckIcon className="h-3.5 w-3.5" />
          </span>
          <div>
            <p className="text-sm font-semibold text-slate-800">Done: {guide.title}</p>
            <p className="text-xs text-slate-400">Nice work.</p>
          </div>
        </div>
      </FloatingCard>
    );
  }

  if (!onRightPage) {
    return (
      <FloatingCard>
        <p className="text-sm font-semibold text-slate-800">{guide.title}</p>
        <p className="mt-1 text-sm text-slate-500">
          This step happens on your {beat.where === "board" ? "sample board" : "workspace"} page.
        </p>
        <div className="mt-3 flex items-center justify-between">
          <button type="button" onClick={stop} className="text-xs text-slate-400 hover:text-slate-600">
            Skip guide
          </button>
          <button
            type="button"
            onClick={async () => router.push(await destinationFor(beat.where))}
            className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700"
          >
            Take me there
          </button>
        </div>
      </FloatingCard>
    );
  }

  if (!rect) {
    if (!notFound) return null;
    return (
      <FloatingCard>
        <p className="text-sm font-semibold text-slate-800">{beat.title}</p>
        <p className="mt-1 text-sm text-slate-500">{beat.body}</p>
        <p className="mt-2 text-xs text-slate-400">
          Can't find it on screen? It may have been deleted or be hidden by your permissions.
        </p>
        <div className="mt-3 text-right">
          <button type="button" onClick={stop} className="text-xs font-medium text-brand-600 hover:text-brand-700">
            Close guide
          </button>
        </div>
      </FloatingCard>
    );
  }

  const hole: Rect = {
    top: rect.top - HOLE_PADDING,
    left: rect.left - HOLE_PADDING,
    width: rect.width + HOLE_PADDING * 2,
    height: rect.height + HOLE_PADDING * 2,
  };
  const pos = placeTooltip(hole, tipSize, beat.placement);

  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none fixed z-[58] rounded-xl ring-2 ring-brand-400 transition-all duration-200 motion-reduce:transition-none"
        style={{
          top: hole.top,
          left: hole.left,
          width: hole.width,
          height: hole.height,
          boxShadow: "0 0 0 9999px rgba(15, 23, 42, 0.55)",
        }}
      >
        <span className="absolute inset-0 animate-[guide-ring_1.6s_ease-out_infinite] rounded-xl ring-2 ring-brand-400 motion-reduce:animate-none" />
      </div>

      <div
        ref={tipRef}
        role="status"
        aria-live="polite"
        className="fixed z-[59] w-[300px] max-w-[calc(100vw-16px)] animate-[toast-in_0.2s_ease-out_both] rounded-xl bg-white p-4 shadow-2xl ring-1 ring-slate-200 motion-reduce:animate-none"
        style={{ top: pos.top, left: pos.left }}
      >
        <div className="flex items-start justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-600">{guide.title}</p>
          <button
            type="button"
            onClick={stop}
            aria-label="Close guide"
            className="-mr-1 -mt-1 rounded p-1 text-slate-300 transition hover:bg-slate-100 hover:text-slate-500"
          >
            <XIcon className="h-3.5 w-3.5" />
          </button>
        </div>
        <p className="mt-1 text-sm font-semibold text-slate-800">{beat.title}</p>
        <p className="mt-1 text-sm leading-relaxed text-slate-600">{beat.body}</p>
        {beat.demo === "drag" && <DragDemo />}
        <div className="mt-3 flex items-center justify-between">
          <div className="flex gap-1" aria-label={`Step ${beatIndex + 1} of ${guide.beats.length}`}>
            {guide.beats.map((_, i) => (
              <span
                key={i}
                className={`h-1.5 w-1.5 rounded-full transition-colors ${i === beatIndex ? "bg-brand-500" : "bg-slate-200"}`}
              />
            ))}
          </div>
          <button type="button" onClick={stop} className="text-xs text-slate-400 hover:text-slate-600">
            Skip guide
          </button>
        </div>
      </div>
    </>
  );
}
