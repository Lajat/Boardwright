import { UserModel } from "../models/User";
import { WorkspaceModel } from "../models/Workspace";
import { BoardModel } from "../models/Board";
import { ListModel } from "../models/List";
import { CardModel } from "../models/Card";
import { generateKeyPrefix } from "./taskId";
import { SocketEvents, ONBOARDING_STEPS } from "@boardwright/shared-types";
import type { OnboardingState, OnboardingStep } from "@boardwright/shared-types";

/** Converts a User document's onboarding sub-document into the shared OnboardingState shape. */
export function toOnboardingState(user: any): OnboardingState {
  const o = user?.onboarding;
  if (!o) return { active: false, dismissed: false, completedSteps: [] };
  return {
    active: !!o.active,
    dismissed: !!o.dismissed,
    completedSteps: (o.completedSteps ?? []).filter((s: string) =>
      (ONBOARDING_STEPS as readonly string[]).includes(s)
    ) as OnboardingStep[],
    sampleBoardId: o.sampleBoardId,
  };
}

/**
 * Marks one checklist step done for a user and pushes the new state to
 * their personal room so an open checklist updates live.
 *
 * Called from the controllers that perform the real action (create board,
 * add card, ...) — the client never reports its own progress, so a step
 * can't be ticked without the action truly having happened. Deliberately
 * fire-and-forget and swallow-all-errors: onboarding bookkeeping must never
 * be able to fail or slow down the action it's observing.
 *
 * The update is conditional and atomic (`$addToSet` filtered on "not
 * already completed"), so repeating an action — or two requests racing —
 * can't double-count a step or emit a redundant event.
 */
export function markOnboardingStep(io: any, userId: string, step: OnboardingStep): void {
  (async () => {
    const res = await UserModel.updateOne(
      {
        _id: userId,
        "onboarding.active": true,
        "onboarding.completedSteps": { $ne: step },
      },
      { $addToSet: { "onboarding.completedSteps": step } }
    );
    if (res.modifiedCount === 0) return;

    const user = await UserModel.findById(userId);
    if (!user) return;
    const state = toOnboardingState(user);
    // Once every step is done the checklist has served its purpose.
    if (ONBOARDING_STEPS.every((s) => state.completedSteps.includes(s))) {
      await UserModel.updateOne({ _id: userId }, { $set: { "onboarding.active": false } });
      state.active = false;
    }
    io.to(`user:${userId}`).emit(SocketEvents.ONBOARDING_UPDATED, state);
  })().catch((err) => console.error("[onboarding] failed to mark step:", err));
}

/**
 * Creates a personal workspace holding a "Welcome" board whose cards teach
 * the app by being used (move this card, open this card, ...), and turns
 * the onboarding checklist on for the account. Seeds data directly rather
 * than through the controllers on purpose, so seeding doesn't itself tick
 * any checklist step.
 */
/**
 * "Priya's Workspace": named after the person so it can be told apart from
 * every other account's welcome workspace once several of them end up in
 * one sidebar (a generic "My Workspace" for everyone made that the default).
 * Falls back to "My Workspace" if there's no usable name.
 */
export function personalWorkspaceName(displayName?: string): string {
  const first = (displayName ?? "").trim().split(/\s+/)[0]?.slice(0, 24);
  return first ? `${first}'s Workspace` : "My Workspace";
}

export async function seedWelcomeWorkspace(userId: string, displayName?: string): Promise<void> {
  const workspace = await WorkspaceModel.create({
    name: personalWorkspaceName(displayName),
    ownerId: userId,
    memberIds: [userId],
  });

  const title = "Welcome to Boardwright";
  const board = await BoardModel.create({
    workspaceId: workspace._id,
    title,
    listOrder: [],
    keyPrefix: generateKeyPrefix(title),
    cardCounter: 0,
  });

  const lists = {
    start: await ListModel.create({ boardId: board._id, title: "Start here", cardOrder: [] }),
    doing: await ListModel.create({ boardId: board._id, title: "In progress", cardOrder: [] }),
    done: await ListModel.create({ boardId: board._id, title: "Done", cardOrder: [] }),
  };
  board.listOrder = [lists.start._id, lists.doing._id, lists.done._id];

  const cards: { title: string; description: string; labels?: string[]; priority?: "low" | "medium" | "high" }[] = [
    {
      title: "Drag this card to Done",
      description:
        "Press and hold a card, then drop it in another list or reorder it within its list. On a touchscreen, hold for a moment first so it doesn't scroll instead.",
    },
    {
      title: "Open this card",
      description:
        "Click a card to open its details: a description, due date, priority, color labels and an assignee. Everything here is optional.",
      labels: ["blue"],
      priority: "medium",
    },
    {
      title: "Leave a comment on a card",
      description: "Open any card and use the comment box. Teammates see new comments live, without refreshing.",
    },
    {
      title: "Invite a teammate",
      description:
        "Open your workspace and choose Members. You can add someone to the whole workspace, or give them access to a single board, and control exactly what they can add, edit or delete.",
    },
    {
      title: "Create your own board",
      description: "Go back to your workspace and add a board of your own. This sample one is yours to delete whenever you like.",
    },
  ];

  for (const [i, c] of cards.entries()) {
    const card = await CardModel.create({
      listId: lists.start._id,
      title: c.title,
      description: c.description,
      labels: c.labels,
      priority: c.priority,
      taskId: `${board.keyPrefix}-${i + 1}`,
      createdBy: userId,
      updatedBy: userId,
    });
    lists.start.cardOrder.push(card._id);
  }
  board.cardCounter = cards.length;

  await Promise.all([lists.start.save(), board.save()]);

  await UserModel.updateOne(
    { _id: userId },
    {
      $set: {
        onboarding: { active: true, dismissed: false, completedSteps: [], sampleBoardId: board._id.toString() },
      },
    }
  );
}
