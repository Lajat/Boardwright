import type { Workspace } from "@boardwright/shared-types";

/**
 * The owner's name for a workspace the current user does NOT own, or null
 * when it's their own or the owner isn't known (a board-only guest never
 * receives it). Workspace names aren't unique, and every account's welcome
 * workspace starts out similar, so "who shared this with me" is what tells
 * two same-named workspaces apart.
 */
export function sharedBy(ws: Pick<Workspace, "ownerId" | "ownerName">, userId?: string): string | null {
  if (!ws.ownerName || !ws.ownerId || ws.ownerId === userId) return null;
  return ws.ownerName;
}

/** "Name (shared by Priya)" for tooltips, aria-labels and palette rows; just the name when it's yours. */
export function workspaceTitle(ws: Pick<Workspace, "name" | "ownerId" | "ownerName">, userId?: string): string {
  const owner = sharedBy(ws, userId);
  return owner ? `${ws.name} (shared by ${owner})` : ws.name;
}
