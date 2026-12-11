import { Request, Response } from "express";
import { UserModel } from "../models/User";
import { BoardModel } from "../models/Board";
import { SocketEvents } from "@boardwright/shared-types";
import { toOnboardingState, restartOnboarding } from "../lib/onboarding";
import { toBoardResponse } from "./boardController";
import { announceNewOwnedWorkspace } from "./workspaceController";

/**
 * GET /onboarding
 * The caller's onboarding checklist state. For accounts that predate
 * onboarding this returns `{ active: false, ... }`, which the frontend
 * treats as "nothing started yet" — no special-casing needed on its side.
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
 * Hides the checklist. Conditional on it still being active so calling
 * this twice (or on an account that never had onboarding) is a harmless
 * no-op rather than an error. Reversible: see restore and restart below.
 */
export async function dismissOnboarding(req: Request, res: Response) {
  await UserModel.updateOne(
    { _id: req.userId, "onboarding.active": true },
    { $set: { "onboarding.active": false, "onboarding.dismissed": true } }
  );
  const state = toOnboardingState(await UserModel.findById(req.userId));
  // Dismissing in one tab should hide the checklist in every other open tab
  // and device too, not leave it showing until their next reload.
  req.app.get("io").to(`user:${req.userId}`).emit(SocketEvents.ONBOARDING_UPDATED, state);
  res.json(state);
}

/**
 * POST /onboarding/restore
 * Undoes a dismiss: the checklist comes back with its progress intact.
 * Only acts on a checklist that was actually dismissed, so it can't
 * resurrect one that finished normally (that's what restart is for).
 */
export async function restoreOnboarding(req: Request, res: Response) {
  await UserModel.updateOne(
    { _id: req.userId, "onboarding.dismissed": true },
    { $set: { "onboarding.active": true, "onboarding.dismissed": false } }
  );
  const state = toOnboardingState(await UserModel.findById(req.userId));
  // Other open tabs and devices should reflect it too.
  req.app.get("io").to(`user:${req.userId}`).emit(SocketEvents.ONBOARDING_UPDATED, state);
  res.json(state);
}

/**
 * POST /onboarding/restart
 * Starts over with no progress (see restartOnboarding), for replaying the
 * guide after finishing it, or for an account that never had it.
 */
export async function restartOnboardingHandler(req: Request, res: Response) {
  const io = req.app.get("io");
  const { state, createdBoardId, createdWorkspaceId } = await restartOnboarding(req.userId!);
  io.to(`user:${req.userId}`).emit(SocketEvents.ONBOARDING_UPDATED, state);

  // A workspace created just now (the user owned none) has to reach the
  // sidebar before its board can: same event the normal create-workspace
  // request uses.
  if (createdWorkspaceId) await announceNewOwnedWorkspace(io, createdWorkspaceId, req.userId!);

  // A recreated sample board should show up in the sidebar without a reload.
  if (createdBoardId) {
    const board = await BoardModel.findById(createdBoardId);
    if (board) io.to(`workspace:${board.workspaceId}`).emit(SocketEvents.BOARD_CREATED, toBoardResponse(board));
  }
  res.json(state);
}
