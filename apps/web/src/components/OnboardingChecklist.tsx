"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/apiClient";
import { getSocket } from "@/lib/socket";
import { useToast } from "@/components/ui/Toast";
import { CheckIcon, XIcon, ChevronDownIcon } from "@/components/ui/icons";
import {
  ONBOARDING_STEPS,
  SocketEvents,
  type OnboardingState,
  type OnboardingStep,
} from "@boardwright/shared-types";

/** Copy and destination for each checklist step. Steps that happen on a board link to the seeded sample board, since that's where the cards explaining them live. */
const STEP_META: Record<OnboardingStep, { label: string; href: (s: OnboardingState) => string }> = {
  create_board: { label: "Create a board", href: () => "/workspaces" },
  add_card: { label: "Add a card", href: (s) => (s.sampleBoardId ? `/boards/${s.sampleBoardId}` : "/workspaces") },
  move_card: { label: "Drag a card to another list", href: (s) => (s.sampleBoardId ? `/boards/${s.sampleBoardId}` : "/workspaces") },
  add_comment: { label: "Leave a comment on a card", href: (s) => (s.sampleBoardId ? `/boards/${s.sampleBoardId}` : "/workspaces") },
  invite_teammate: { label: "Invite a teammate", href: () => "/workspaces" },
};

interface OnboardingChecklistProps {
  /** True when the sidebar is the narrow icon rail — there's no room for the checklist there, so it renders nothing. */
  collapsed: boolean;
  /** Called when a step link is followed, so the mobile drawer can close behind the navigation. */
  onNavigate?: () => void;
}

/**
 * The "Getting started" checklist, shown at the bottom of the sidebar for
 * new accounts. Progress is tracked and stored server-side (see
 * lib/onboarding.ts in the API): a step ticks off only when the
 * controller performing the real action marks it, then arrives here as an
 * ONBOARDING_UPDATED socket event — so it works across tabs and devices
 * and can't be faked from the client. Accounts that predate onboarding
 * get `active: false` and see nothing.
 */
export function OnboardingChecklist({ collapsed, onNavigate }: OnboardingChecklistProps) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [state, setState] = useState<OnboardingState | null>(null);
  const [isExpanded, setIsExpanded] = useState(true);
  const [isCelebrating, setIsCelebrating] = useState(false);
  const isDismissing = useRef(false);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    apiFetch<OnboardingState>("/onboarding")
      .then((res) => {
        if (!cancelled) setState(res);
      })
      .catch(() => {
        // No checklist is a perfectly fine fallback; not worth an error toast.
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // Held in refs so the subscription effect below can run exactly once.
  // If showToast's identity changed and it were an effect dependency, the
  // effect would re-run (and its cleanup fire) every time a toast appears,
  // which would cancel the "all set" timer mid-countdown and leave the
  // card stuck on screen.
  const showToastRef = useRef(showToast);
  const celebrateTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    showToastRef.current = showToast;
  });

  useEffect(() => {
    const socket = getSocket();

    function handleUpdated(next: OnboardingState) {
      setState(next);
      // The server flips `active` off the moment the last step lands.
      // Hold the card on screen briefly as a "done" state instead of
      // having it vanish mid-click with no acknowledgement.
      if (!next.active && !next.dismissed) {
        setIsCelebrating(true);
        showToastRef.current("Checklist complete. You're all set.", "success");
        if (celebrateTimer.current) clearTimeout(celebrateTimer.current);
        celebrateTimer.current = setTimeout(() => setIsCelebrating(false), 6000);
      }
    }

    socket.on(SocketEvents.ONBOARDING_UPDATED, handleUpdated);
    return () => {
      socket.off(SocketEvents.ONBOARDING_UPDATED, handleUpdated);
      if (celebrateTimer.current) clearTimeout(celebrateTimer.current);
    };
  }, []);

  async function handleDismiss() {
    if (isDismissing.current) return;
    isDismissing.current = true;
    setState((prev) => (prev ? { ...prev, active: false, dismissed: true } : prev));
    try {
      await apiFetch("/onboarding/dismiss", { method: "POST" });
    } catch {
      // Worst case it reappears on next load; nothing worth interrupting for.
    } finally {
      isDismissing.current = false;
    }
  }

  if (collapsed || !state || (!state.active && !isCelebrating)) return null;

  const done = state.completedSteps.length;
  const total = ONBOARDING_STEPS.length;
  const percent = Math.round((done / total) * 100);

  return (
    <div className="mx-2 mb-2 animate-[toast-in_0.3s_ease-out_both] rounded-xl border border-slate-200 bg-white p-3 shadow-sm motion-reduce:animate-none">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => setIsExpanded((v) => !v)}
          aria-expanded={isExpanded}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          <span className="truncate text-sm font-semibold text-slate-800">
            {isCelebrating ? "You're all set" : "Getting started"}
          </span>
          <span className="text-xs text-slate-400">
            {done}/{total}
          </span>
          <ChevronDownIcon
            className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 motion-reduce:transition-none ${
              isExpanded ? "rotate-180" : ""
            }`}
          />
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss checklist"
          title="Dismiss"
          className="rounded p-0.5 text-slate-300 transition hover:bg-slate-100 hover:text-slate-500"
        >
          <XIcon className="h-3.5 w-3.5" />
        </button>
      </div>

      <div
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-label="Getting started progress"
      >
        <div
          className="h-full rounded-full bg-brand-500 transition-all duration-500 motion-reduce:transition-none"
          style={{ width: `${percent}%` }}
        />
      </div>

      {isExpanded && !isCelebrating && (
        <ul className="mt-2.5 space-y-1">
          {ONBOARDING_STEPS.map((step) => {
            const isDone = state.completedSteps.includes(step);
            const meta = STEP_META[step];
            return (
              <li key={step}>
                <Link
                  href={meta.href(state)}
                  onClick={onNavigate}
                  className="flex items-center gap-2 rounded-md px-1 py-1 text-xs transition hover:bg-slate-50"
                >
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors ${
                      isDone ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300 text-transparent"
                    }`}
                  >
                    <CheckIcon className="h-2.5 w-2.5" />
                  </span>
                  <span className={isDone ? "text-slate-400 line-through" : "text-slate-600"}>{meta.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
