import type { OnboardingStep } from "@boardwright/shared-types";

/** One moment in a guide: a single element to point at and what to tell the user about it. */
export interface GuideBeat {
  /** CSS selector of the element to spotlight. Elements opt in with a `data-guide="..."` attribute. */
  target: string;
  title: string;
  body: string;
  /** Which kind of page this beat happens on; the overlay takes the user there if they're elsewhere. */
  where: "workspace" | "board";
  /**
   * "click": moves to the next beat when the user clicks the target.
   * "action": waits for the real action to finish — the guide closes when the
   * server confirms the checklist step, not when we merely guess the user clicked.
   */
  advance: "click" | "action";
  placement?: "top" | "bottom" | "left" | "right";
  /** Optional looping illustration shown in the tooltip. */
  demo?: "drag";
}

export interface Guide {
  title: string;
  beats: GuideBeat[];
}

/**
 * The guide for each onboarding step. Wording only describes things the UI
 * is known to have — if a button is renamed or removed, update its beat too
 * (and the matching `data-guide` attribute, which is what the overlay finds).
 */
export const GUIDES: Record<OnboardingStep, Guide> = {
  create_board: {
    title: "Create a board",
    beats: [
      {
        target: '[data-guide="new-board"]',
        where: "workspace",
        advance: "click",
        title: "Click “New board”",
        body: "Boards hold your lists and cards. Start a new one here.",
      },
      {
        target: '[data-guide="new-board-input"]',
        where: "workspace",
        advance: "action",
        title: "Give it a name",
        body: "Type any name, like “My first board”, then press Enter.",
      },
    ],
  },
  add_card: {
    title: "Add a card",
    beats: [
      {
        target: '[data-guide="add-card"]',
        where: "board",
        advance: "click",
        title: "Add a card to this list",
        body: "Click here to start a new card in the list.",
      },
      {
        target: '[data-guide="new-card-input"]',
        where: "board",
        advance: "action",
        title: "Give the card a title",
        body: "Type a title, then choose Add card.",
      },
    ],
  },
  move_card: {
    title: "Drag a card",
    beats: [
      {
        target: '[data-guide="card"]',
        where: "board",
        advance: "action",
        placement: "right",
        demo: "drag",
        title: "Drag this card to another list",
        body: "Press and hold the card, move it over a different list, then let go. On a touchscreen, hold for a moment first so the page doesn't scroll instead.",
      },
    ],
  },
  add_comment: {
    title: "Leave a comment",
    beats: [
      {
        target: '[data-guide="card"]',
        where: "board",
        advance: "click",
        placement: "right",
        title: "Open a card",
        body: "Click any card to open its details.",
      },
      {
        target: '[data-guide="comment-input"]',
        where: "board",
        advance: "action",
        title: "Write a comment",
        body: "Type something, then press Enter to post it. Teammates see it live.",
      },
    ],
  },
  invite_teammate: {
    title: "Invite a teammate",
    beats: [
      {
        target: '[data-guide="members"]',
        where: "workspace",
        advance: "click",
        title: "Open the members panel",
        body: "This is where you manage who has access to the workspace.",
      },
      {
        target: '[data-guide="invite-email"]',
        where: "workspace",
        advance: "action",
        title: "Invite by email",
        body: "Type your teammate's email and press Enter. They need an existing Boardwright account and join as a Contributor, which you can change later in this panel. No one to invite yet? Close this guide and come back any time.",
      },
    ],
  },
};
