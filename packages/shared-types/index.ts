/**
 * Shared domain types for boardwright.
 *
 * Both `apps/web` (Next.js frontend) and `apps/api` (Express backend) import
 * from this package instead of each defining their own copy of these shapes.
 * This is the main reason boardwright is a monorepo rather than two separate
 * repos: a `Card` on the backend and a `Card` on the frontend are always
 * guaranteed to match, because they're literally the same type definition.
 *
 * If you add a new field to a type here, TypeScript will flag every place
 * in both apps that now needs to handle it — that's the safety net this
 * package buys you.
 */

/** A registered user of boardwright. */
export interface User {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  createdAt: string; // ISO 8601 timestamp
}

/** A team workspace that owns one or more boards. */
export interface Workspace {
  id: string;
  name: string;
  ownerId: string; // User.id of the workspace creator
  /**
   * The owner's display name, so a workspace you were invited to can be
   * told apart from others with the same name ("Shared by Priya"). Omitted
   * for a board-only guest, same as ownerId is blanked for them: a guest
   * doesn't get to learn who owns the workspace.
   */
  ownerName?: string;
  memberIds: string[]; // User.id[] of everyone with access — stripped to [] for a caller who's only a board guest, see isBoardGuest below
  /**
   * The real member count, always — even for a board-guest caller who gets
   * memberIds stripped to []. A bare count isn't the privacy-sensitive part
   * (who's in the roster is); showing "0 members" to someone who can see
   * with their own eyes that other people are active on the board is just
   * wrong, not private.
   */
  memberCount: number;
  createdAt: string;
  /** Lightweight profiles included by the workspace list endpoint for its member-avatar summary. */
  memberPreview?: WorkspaceMemberPreview[];
  /**
   * The CALLING user's own resolved permissions in this workspace —
   * populated by workspace list and detail endpoints. This lets a member
   * see their own access level without a separate endpoint and lets the
   * UI gate workspace-level actions consistently.
   */
  myPermissions?: WorkspacePermissions;
  /** True when the caller has access to one or more boards, but not the workspace membership itself. */
  isBoardGuest?: boolean;
}

export interface WorkspaceMemberPreview {
  id: string;
  displayName: string;
  avatarUrl?: string;
}

/** Card-level permissions — add/edit/delete lists, cards, and comments. Shared by workspace members and single-board guests alike, since a guest's access is card-level only. */
export interface CardPermissions {
  canAdd: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

/**
 * A workspace member's full permission set — workspace rename,
 * board-level (create/rename/delete boards), and card-level (see
 * CardPermissions). Workspace and board-level rights exist ONLY for
 * workspace members — a single-board guest (BoardGuest, below) never
 * has them, by design.
 *
 * Dependency rule enforced both in the permission-settings UI and on the
 * server (apps/api's updateMemberPermissions): Delete requires Add AND
 * Edit already granted, on each axis independently — you can't hand
 * someone delete rights without also giving them the lesser rights that
 * delete implies.
 */
export interface WorkspacePermissions extends CardPermissions {
  canEditWorkspace: boolean;
  canAddBoards: boolean;
  canEditBoards: boolean;
  canDeleteBoards: boolean;
  canAddCards: boolean;
  canEditCards: boolean;
  canDeleteCards: boolean;
}

/** @deprecated Use CardPermissions (card-level) or WorkspacePermissions (full). Kept only so any code that hasn't migrated yet still compiles. */
export type MemberPermissions = CardPermissions;

/**
 * A workspace member with enough profile info to render an avatar/name —
 * returned by GET /workspaces/:id/members, which enriches Workspace.memberIds
 * with the member profiles needed by the members UI.
 */
export interface WorkspaceMember {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  role: "owner" | "member";
  permissions: WorkspacePermissions;
}

/**
 * A single-board guest — someone with card-level access to exactly ONE
 * board, who is NOT a member of that board's workspace at all. Modeled
 * after Trello's guest concept: they see this one board and nothing else
 * about the workspace (not its name, not its other boards, not its
 * member list) — see Board.guestPermissions on the API side.
 */
/**
 * A person a card on this board could be assigned to — workspace members
 * and other board guests alike, trimmed to just the fields an assignee
 * picker needs. Deliberately not WorkspaceMember or BoardGuest themselves:
 * those carry email, role and permission data that a guest caller isn't
 * allowed to see (the same privacy rule that keeps a guest from opening
 * the full Board access list) — this is the one piece of "who else is on
 * this board" that's safe and necessary to expose to every caller with any
 * access at all, member or guest.
 */
export interface AssignableBoardPerson {
  id: string;
  displayName: string;
  avatarUrl?: string;
}

export interface BoardGuest {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  permissions: CardPermissions;
}

/** A single Kanban board that lives inside a workspace. */
export interface Board {
  id: string;
  workspaceId: string;
  title: string;
  /** Ordered list of List.id — defines left-to-right column order on screen. */
  listOrder: string[];
  createdAt: string;
  /**
   * The calling user's own resolved card-level permissions on this
   * board — populated by GET /boards/:id for both workspace members and
   * single-board guests, same "see your own access" purpose as
   * Workspace.myPermissions above. Never includes board-level rights
   * even for a member, since this is specifically about what you can do
   * to the board's CONTENTS — check Workspace.myPermissions for whether
   * you can edit/delete the board itself.
   */
  myPermissions?: CardPermissions;
}

/** A column on a board (e.g. "To Do", "In Progress", "Done"). */
export interface List {
  id: string;
  boardId: string;
  title: string;
  /** Ordered list of Card.id — defines top-to-bottom card order in this column. */
  cardOrder: string[];
}

/** A single task card that lives inside exactly one List at a time. */
export interface Card {
  id: string;
  listId: string;
  title: string;
  description?: string;
  assigneeId?: string; // User.id, if assigned
  dueDate?: string; // ISO 8601 timestamp, if set
  labels?: string[]; // color keywords, e.g. ["green", "red"]
  priority?: Priority;
  taskId?: string; // human-readable board-scoped id, e.g. "BT-7"
  // Optional like taskId above, for the same reason: cards created before
  // this field existed don't have one, and it's never backfilled. Raw User
  // ids, not denormalized names — resolved on the client the same way
  // assigneeId already is, against the assignable-people list it already
  // has in state.
  createdBy?: string;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export type Priority = "low" | "medium" | "high";

/** Display metadata for each priority level, in severity order (lowest first) — one place both the card badge and the picker UI pull from, so they can never disagree on label text or color. */
export const PRIORITY_META: Record<Priority, { label: string }> = {
  low: { label: "Low" },
  medium: { label: "Medium" },
  high: { label: "High" },
};

/** Color keywords available for card labels, in display order. */
export const LABEL_COLORS = [
  "gray",
  "red",
  "orange",
  "yellow",
  "green",
  "teal",
  "blue",
  "purple",
  "pink",
] as const;
export type LabelColor = (typeof LABEL_COLORS)[number];

/** A comment left on a card, used for the activity/discussion trail. */
export interface Comment {
  id: string;
  cardId: string;
  authorId: string; // User.id
  body: string;
  createdAt: string;
  /** Denormalized at read-time by the API so the frontend doesn't need a
   *  separate lookup per comment — not stored on the Comment document itself. */
  authorName?: string;
  authorAvatarUrl?: string;
}

/**
 * Real-time event names shared between the Socket.io server (apps/api) and
 * client (apps/web). Keeping these as a const object — not just strings
 * scattered in each codebase — means a typo in an event name fails at
 * compile time instead of silently never firing at runtime.
 */
export const SocketEvents = {
  CARD_MOVED: "card:moved",
  CARD_CREATED: "card:created",
  CARD_UPDATED: "card:updated",
  CARD_DELETED: "card:deleted",
  LIST_CREATED: "list:created",
  LIST_UPDATED: "list:updated",
  LIST_DELETED: "list:deleted",
  LIST_REORDERED: "list:reordered",
  BOARD_CREATED: "board:created",
  BOARD_UPDATED: "board:updated",
  BOARD_DELETED: "board:deleted",
  WORKSPACE_UPDATED: "workspace:updated",
  WORKSPACE_DELETED: "workspace:deleted",
  MEMBER_ADDED: "workspace:member-added",
  MEMBER_REMOVED: "workspace:member-removed",
  MEMBER_PERMISSIONS_UPDATED: "workspace:member-permissions-updated",
  // Sent to the removed user's personal room so active clients can leave
  // the workspace immediately instead of waiting for a failed API request.
  ACCESS_REVOKED: "workspace:access-revoked",
  ACCESS_GRANTED: "workspace:access-granted",
  // Sent to the board:<id> room (everyone currently on that board — see
  // "join-board") when a single-board guest accepts an invite or is
  // removed, so BoardMembersModal/AvatarStack update live instead of only
  // catching up on the next full page load. Unlike MEMBER_ADDED/REMOVED,
  // these are board-scoped, not workspace-scoped: a board guest is never a
  // workspace member.
  BOARD_GUEST_ADDED: "board:guest-added",
  BOARD_GUEST_REMOVED: "board:guest-removed",
  COMMENT_ADDED: "comment:added",
  NOTIFICATION_CREATED: "notification:created",
  ONBOARDING_UPDATED: "onboarding:updated",
  NOTIFICATION_UPDATED: "notification:updated",
  BOARD_PRESENCE_UPDATED: "board:presence-updated",
} as const;

/** Active signed-in users currently viewing a board, deduplicated across tabs. */
export interface BoardPresencePayload {
  boardId: string;
  userIds: string[];
}

/** Payload shape for the `card:moved` real-time event. */
export interface CardMovedPayload {
  cardId: string;
  fromListId: string;
  toListId: string;
  newIndex: number; // position within the destination list's cardOrder
  movedBy: string; // User.id of who made the change
}

/** Payload for `workspace:member-added`, including the member's profile. */
export interface WorkspaceMembershipPayload {
  workspaceId: string;
  member: WorkspaceMember;
}

/** Payload for `workspace:member-removed`. */
export interface WorkspaceMemberRemovedPayload {
  workspaceId: string;
  userId: string;
}

/** Payload for `workspace:member-permissions-updated`. */
export interface MemberPermissionsUpdatedPayload {
  workspaceId: string;
  member: WorkspaceMember;
}

/** Payload for `board:guest-added`. */
export interface BoardGuestAddedPayload {
  boardId: string;
  guest: BoardGuest;
}

/** Payload for `board:guest-removed`. */
export interface BoardGuestRemovedPayload {
  boardId: string;
  userId: string;
}

/** Payload for `workspace:access-revoked`, sent to the affected user. */
export interface AccessRevokedPayload {
  workspaceId: string;
  workspaceName: string;
  resourceType: "workspace" | "board";
  resourceId: string;
  resourceName: string;
}

/**
 * A persisted notification — stored so it's still there when a user next
 * logs in, not just an ephemeral toast that's missed if they were
 * offline at the time. `link` is where clicking the notification should
 * navigate to; `type` exists mainly for future icon/grouping purposes,
 * not for any logic that currently branches on it.
 */
export type NotificationType =
  | "workspace_invite"
  | "board_invite"
  | "workspace_removed"
  | "board_removed"
  | "invitation_response";

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string;
  isRead: boolean;
  isResolved?: boolean;
  snoozedUntil?: string;
  createdAt: string;
}

export interface InvitePreview {
  token: string;
  scope: "workspace" | "board";
  workspaceName: string;
  boardName?: string;
  resourceLink: string;
  inviterName: string;
  status: "pending" | "snoozed" | "accepted" | "declined" | "closed" | "already_has_access";
  snoozedUntil?: string;
  isDirectInvite: boolean;
  permissions?: CardPermissions;
}

/**
 * The onboarding checklist's steps, in display order. Each one is marked
 * complete SERVER-SIDE by the controller that performs the real action
 * (see apps/api/src/lib/onboarding.ts) — never by the client claiming it
 * did something — so a step can only tick off if the action truly happened.
 */
export const ONBOARDING_STEPS = [
  "create_board",
  "add_card",
  "move_card",
  "add_comment",
  "invite_teammate",
] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/**
 * `active` is false for accounts that predate onboarding (nothing is shown
 * to them) and stays true for new accounts until every step is done or the
 * user dismisses the checklist.
 */
export interface OnboardingState {
  active: boolean;
  dismissed: boolean;
  completedSteps: OnboardingStep[];
  /** Board id of the seeded "Welcome" board, so the checklist can link to it. */
  sampleBoardId?: string;
}

/** One topic in the in-app help guide — used by the command palette's search and as the only source the AI assistant is allowed to answer from. */
export interface HelpArticle {
  id: string;
  title: string;
  /** Extra search terms and synonyms so "share" or "teammate" finds the invite topic. */
  keywords: string[];
  answer: string;
}

/**
 * The help guide. Kept here (not in the web app) so the palette and the
 * assistant's system prompt are built from the exact same text and can't
 * drift apart. Every claim below should describe what the app actually
 * does — if behavior changes, change it here too.
 */
export const HELP_ARTICLES: HelpArticle[] = [
  {
    id: "invite-teammate",
    title: "Invite someone to a workspace",
    keywords: ["invite", "add", "share", "teammate", "member", "collaborator", "email", "link", "join"],
    answer:
      "Open the workspace's Members panel. You can copy the invite link and send it (anyone who opens it can join, and Regenerate link invalidates the old one), or type their email under Invite by email. They get a notification. Workspace members can see every board in the workspace. New members join as a Contributor (they can add and edit cards but not delete, and they can't manage boards); you can change anyone's level any time in the Members panel.",
  },
  {
    id: "board-guest",
    title: "Give someone access to just one board",
    keywords: ["guest", "single", "one", "board", "limited", "viewer", "contributor", "external", "client", "share"],
    answer:
      "Open the board's members panel and invite them by email. They become a guest who can see only that board and nothing else in the workspace. A guest can be set to Viewer or Contributor (never Full access), and you can remove them at any time.",
  },
  {
    id: "permissions",
    title: "What do Add, Edit and Delete permissions mean?",
    keywords: ["permission", "permissions", "access", "role", "restrict", "allow", "owner", "delete", "edit", "add"],
    answer:
      "Workspace permissions cover two things separately. Boards: creating, renaming and deleting boards. Cards: adding, editing and deleting lists, cards and comments. Delete can only be switched on when Add and Edit are both on for that group. The workspace owner always has full access.",
  },
  {
    id: "move-cards",
    title: "Move a card between lists",
    keywords: ["move", "drag", "drop", "reorder", "list", "column", "card", "touch", "mobile"],
    answer:
      "Drag a card to another list or to a new position in its own list. On a touchscreen, press and hold for a moment before dragging so the page doesn't scroll instead. While a move is saving the card is briefly dimmed and can't be dragged again.",
  },
  {
    id: "card-details",
    title: "Labels, due dates and priority",
    keywords: ["label", "labels", "color", "due", "date", "deadline", "priority", "assignee", "description", "details"],
    answer:
      "Click a card to open it. You can set a description, due date, priority, color labels and an assignee. Due dates can't be set in the past.",
  },
  {
    id: "comments",
    title: "Comment on a card",
    keywords: ["comment", "comments", "discuss", "reply", "message", "conversation"],
    answer: "Open a card and use the comment box. Everyone with the board open sees new comments live, without refreshing.",
  },
  {
    id: "notifications",
    title: "Notifications",
    keywords: ["notification", "notifications", "bell", "alert", "invitation", "accept", "decline"],
    answer:
      "The bell shows invitations and replies to them. Click a notification to go straight to it, and use Mark all read to clear the list.",
  },
  {
    id: "realtime",
    title: "Do changes show up live?",
    keywords: ["live", "real", "time", "realtime", "sync", "refresh", "update", "collaborate"],
    answer:
      "Yes. Cards, lists, comments, boards and membership changes appear for everyone who has them open, without refreshing the page.",
  },
  {
    id: "delete-things",
    title: "Delete a board or workspace",
    keywords: ["delete", "remove", "board", "workspace", "trash", "destroy"],
    answer:
      "Deleting a board needs the Delete boards permission. Deleting a workspace permanently removes the boards, lists and cards inside it, so only do it when you're sure.",
  },
  {
    id: "onboarding",
    title: "The Getting started checklist",
    keywords: ["getting", "started", "checklist", "tutorial", "onboarding", "welcome", "sample", "tour", "guide"],
    answer:
      "New accounts get a welcome workspace and a Getting started checklist at the bottom of the sidebar. Click any step and Boardwright highlights exactly where to click, or choose Guide me through it to be walked through every step. Steps tick off when you actually do them, and you can dismiss the checklist with the X. If you dismiss it by mistake, choose Undo right away. Later, use the Show getting started guide link at the bottom of the sidebar (or search for it with Ctrl+K) to bring it back, or to start over once you've finished.",
  },
  {
    id: "same-name",
    title: "Two workspaces have the same name",
    keywords: ["same", "name", "duplicate", "identical", "confusing", "which", "owner", "shared", "rename", "workspace"],
    answer:
      "Workspaces you were invited to show who shared them (\"Shared by Priya\") in the sidebar, on the Workspaces page and in this palette, and you can search by the owner's name. If you own a workspace, you can rename it from its card on the Workspaces page.",
  },
  {
    id: "shortcuts",
    title: "Keyboard shortcuts",
    keywords: ["keyboard", "shortcut", "shortcuts", "hotkey", "search", "command", "palette", "ctrl", "cmd"],
    answer: "Press Ctrl+K (Cmd+K on Mac) anywhere to open this palette. Use the arrow keys to move, Enter to choose, and Esc to go back or close.",
  },
];

/** Response of GET /assistant/status — whether an AI backend is configured on the server. */
export interface AssistantStatus {
  enabled: boolean;
}

/** Response of POST /assistant/ask. Plain text, never HTML. */
export interface AssistantAnswer {
  answer: string;
}
