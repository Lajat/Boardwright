"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/apiClient";
import { getSocket } from "@/lib/socket";
import { useToast } from "@/components/ui/Toast";
import { GUIDES } from "@/lib/guides";
import {
  ONBOARDING_STEPS,
  SocketEvents,
  type OnboardingState,
  type OnboardingStep,
} from "@boardwright/shared-types";

interface GuideContextValue {
  /** Server-side checklist state; null until loaded. */
  onboarding: OnboardingState | null;
  /** True for a few seconds after the last step lands, so the checklist can say "all set". */
  isCelebrating: boolean;
  activeStep: OnboardingStep | null;
  beatIndex: number;
  /** "done" briefly after the server confirms the guided step, before the guide closes or moves on. */
  phase: "guiding" | "done";
  start: (step: OnboardingStep, opts?: { chain?: boolean }) => void;
  /** Starts the first incomplete step and keeps going to the next one as each finishes. */
  startNext: () => void;
  stop: () => void;
  advanceBeat: () => void;
  retreatBeat: () => void;
  dismissChecklist: () => Promise<void>;
}

const GuideContext = createContext<GuideContextValue | null>(null);

/**
 * Owns two related things so they can't disagree: the onboarding checklist
 * state (loaded once, kept live over the socket) and the interactive guide
 * that walks a user through one step. A guide finishes when the SERVER
 * reports its step complete — never because the UI guessed the user clicked
 * the right thing — which is why this lives next to the checklist state.
 */
export function GuideProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [onboarding, setOnboarding] = useState<OnboardingState | null>(null);
  const [activeStep, setActiveStep] = useState<OnboardingStep | null>(null);
  const [beatIndex, setBeatIndex] = useState(0);
  const [phase, setPhase] = useState<"guiding" | "done">("guiding");
  const [isCelebrating, setIsCelebrating] = useState(false);

  // Mirrors of state for the one-time socket subscription below, which
  // would otherwise close over stale values.
  const onboardingRef = useRef<OnboardingState | null>(null);
  const activeRef = useRef<OnboardingStep | null>(null);
  const chainRef = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const showToastRef = useRef(showToast);
  const isDismissing = useRef(false);
  // Separate from `timers` on purpose: stop() and start() clear `timers`,
  // and when they shared one list, closing a finished guide also cancelled
  // the timer that ends the "You're all set" state, leaving it stuck on
  // screen with no way to dismiss it.
  const celebrateTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  activeRef.current = activeStep;
  onboardingRef.current = onboarding;
  useEffect(() => {
    showToastRef.current = showToast;
  });

  const clearTimers = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);

  const stop = useCallback(() => {
    clearTimers();
    chainRef.current = false;
    setActiveStep(null);
    setBeatIndex(0);
    setPhase("guiding");
  }, [clearTimers]);

  const start = useCallback(
    (step: OnboardingStep, opts?: { chain?: boolean }) => {
      clearTimers();
      chainRef.current = !!opts?.chain;
      setActiveStep(step);
      setBeatIndex(0);
      setPhase("guiding");
    },
    [clearTimers]
  );

  const startNext = useCallback(() => {
    const done = onboardingRef.current?.completedSteps ?? [];
    const next = ONBOARDING_STEPS.find((s) => !done.includes(s));
    if (next) start(next, { chain: true });
  }, [start]);

  const advanceBeat = useCallback(() => {
    const step = activeRef.current;
    if (!step) return;
    setBeatIndex((i) => Math.min(i + 1, GUIDES[step].beats.length - 1));
  }, []);

  const retreatBeat = useCallback(() => setBeatIndex((i) => Math.max(i - 1, 0)), []);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    apiFetch<OnboardingState>("/onboarding")
      .then((res) => {
        if (!cancelled) setOnboarding(res);
      })
      .catch(() => {
        // No checklist is a perfectly fine fallback; not worth an error toast.
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  useEffect(() => {
    const socket = getSocket();

    function handleUpdated(next: OnboardingState) {
      const prevDone = onboardingRef.current?.completedSteps ?? [];
      onboardingRef.current = next;
      setOnboarding(next);

      // The step being guided just completed on the server: show "done",
      // then either move to the next step (chain mode) or close.
      const current = activeRef.current;
      if (current && next.completedSteps.includes(current) && !prevDone.includes(current)) {
        setPhase("done");
        timers.current.push(
          setTimeout(() => {
            const nextStep = chainRef.current
              ? ONBOARDING_STEPS.find((s) => !next.completedSteps.includes(s))
              : undefined;
            if (nextStep) start(nextStep, { chain: true });
            else stop();
          }, 1800)
        );
      }

      // The server flips `active` off the moment the last step lands. Hold
      // the checklist on screen briefly as a "done" state instead of having
      // it vanish with no acknowledgement.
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
      clearTimers();
      if (celebrateTimer.current) clearTimeout(celebrateTimer.current);
    };
  }, [start, stop, clearTimers]);

  const dismissChecklist = useCallback(async () => {
    if (isDismissing.current) return;
    isDismissing.current = true;
    stop();
    // Dismissing during the "all set" state has to end it too, otherwise
    // the card stays up for as long as isCelebrating does.
    setIsCelebrating(false);
    if (celebrateTimer.current) clearTimeout(celebrateTimer.current);
    setOnboarding((prev) => (prev ? { ...prev, active: false, dismissed: true } : prev));
    try {
      await apiFetch("/onboarding/dismiss", { method: "POST" });
    } catch {
      // Worst case it reappears on next load; nothing worth interrupting for.
    } finally {
      isDismissing.current = false;
    }
  }, [stop]);

  return (
    <GuideContext.Provider
      value={{
        onboarding,
        isCelebrating,
        activeStep,
        beatIndex,
        phase,
        start,
        startNext,
        stop,
        advanceBeat,
        retreatBeat,
        dismissChecklist,
      }}
    >
      {children}
    </GuideContext.Provider>
  );
}

export function useGuide(): GuideContextValue {
  const ctx = useContext(GuideContext);
  if (!ctx) throw new Error("useGuide must be used within a <GuideProvider>");
  return ctx;
}
