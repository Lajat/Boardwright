"use client";

import { useState } from "react";
import { useGuide } from "@/context/GuideContext";
import { CheckIcon, XIcon, ChevronDownIcon } from "@/components/ui/icons";
import { ONBOARDING_STEPS, type OnboardingStep } from "@boardwright/shared-types";

const STEP_LABELS: Record<OnboardingStep, string> = {
  create_board: "Create a board",
  add_card: "Add a card",
  move_card: "Drag a card to another list",
  add_comment: "Leave a comment on a card",
  invite_teammate: "Invite a teammate",
};

interface OnboardingChecklistProps {
  /** True when the sidebar is the narrow icon rail — there's no room for the checklist there, so it renders nothing. */
  collapsed: boolean;
  /** Called when a guide starts, so the mobile drawer can close and reveal the page behind it. */
  onNavigate?: () => void;
}

/**
 * The "Getting started" checklist at the bottom of the sidebar. Purely a
 * view: progress comes from the server via GuideContext, and clicking an
 * unfinished step starts an interactive guide for it (see GuideOverlay)
 * rather than just navigating somewhere.
 */
export function OnboardingChecklist({ collapsed, onNavigate }: OnboardingChecklistProps) {
  const {
    onboarding: state,
    isCelebrating,
    recentlyDismissed,
    activeStep,
    start,
    startNext,
    dismissChecklist,
    restoreChecklist,
    showChecklist,
  } = useGuide();
  const [isExpanded, setIsExpanded] = useState(true);

  if (collapsed || !state) return null;

  if (!state.active && !isCelebrating) {
    // Dismissed by mistake? Undo is right here for a few seconds.
    if (recentlyDismissed) {
      return (
        <div
          role="status"
          className="mx-2 mb-2 flex items-center justify-between gap-2 rounded-lg bg-slate-800 px-3 py-2 text-xs text-white"
        >
          <span>Checklist hidden</span>
          <button
            type="button"
            onClick={restoreChecklist}
            className="font-medium text-brand-200 transition hover:text-white"
          >
            Undo
          </button>
        </div>
      );
    }

    // After that, a quiet link stays so the guide is never gone for good:
    // it restores a checklist you dismissed part-way, replays one you
    // finished, and starts one for an account that never had it.
    const neverStarted = !state.dismissed && !state.sampleBoardId && state.completedSteps.length === 0;
    const finished = state.completedSteps.length >= ONBOARDING_STEPS.length;
    return (
      <button
        type="button"
        onClick={() => {
          onNavigate?.();
          showChecklist();
        }}
        className="mx-2 mb-2 rounded-lg px-2 py-1.5 text-left text-xs text-slate-400 transition hover:bg-slate-50 hover:text-slate-600"
      >
        {neverStarted ? "Take the getting started guide" : finished ? "Replay the getting started guide" : "Show getting started guide"}
      </button>
    );
  }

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
          onClick={dismissChecklist}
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
        <>
          <ul className="mt-2.5 space-y-0.5">
            {ONBOARDING_STEPS.map((step) => {
              const isDone = state.completedSteps.includes(step);
              const isActive = activeStep === step;
              const mark = (
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    isDone ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300 text-transparent"
                  }`}
                >
                  <CheckIcon className="h-2.5 w-2.5" />
                </span>
              );
              return (
                <li key={step}>
                  {isDone ? (
                    <div className="flex items-center gap-2 px-1 py-1 text-xs">
                      {mark}
                      <span className="text-slate-400 line-through">{STEP_LABELS[step]}</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onNavigate?.();
                        start(step);
                      }}
                      className={`flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-xs transition hover:bg-slate-50 ${
                        isActive ? "bg-brand-50" : ""
                      }`}
                    >
                      {mark}
                      <span className="flex-1 text-slate-600">{STEP_LABELS[step]}</span>
                      <span className="text-[10px] font-medium text-brand-600">{isActive ? "Guiding…" : "Show me"}</span>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {done < total && (
            <button
              type="button"
              onClick={() => {
                onNavigate?.();
                startNext();
              }}
              className="mt-2 w-full rounded-lg bg-brand-50 px-2 py-1.5 text-xs font-medium text-brand-700 transition hover:bg-brand-100"
            >
              Guide me through it
            </button>
          )}
        </>
      )}
    </div>
  );
}
