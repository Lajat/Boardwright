import { Request, Response } from "express";
import { UserModel } from "../models/User";
import { toOnboardingState } from "../lib/onboarding";

/**
 * GET /onboarding
 * The caller's onboarding checklist state. For accounts that predate
 * onboarding this returns `{ active: false, ... }`, which the frontend
 * treats as "render nothing" — no special-casing needed on its side.
 */
export async function getOnboarding(req: Request, res: Response) {
  const user = await UserModel.findById(req.userId);
  if (!user) {
    return res.status(404).json({ error: "user not found" });
  }
  res.json(toOnboardingState(user));
}

/**
 * POST /onboarding/dismiss
 * Hides the checklist for good. Conditional on it still being active so
 * calling this twice (or on an account that never had onboarding) is a
 * harmless no-op rather than an error.
 */
export async function dismissOnboarding(req: Request, res: Response) {
  await UserModel.updateOne(
    { _id: req.userId, "onboarding.active": true },
    { $set: { "onboarding.active": false, "onboarding.dismissed": true } }
  );
  const user = await UserModel.findById(req.userId);
  res.json(toOnboardingState(user));
}
