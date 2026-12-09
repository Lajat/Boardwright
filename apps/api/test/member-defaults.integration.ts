/**
 * New workspace members start as Contributors, not Full access: through an
 * accepted invitation link AND through the legacy /invites/:token/join
 * route. The owner stays at full access, and the server (not just the
 * badge in the UI) actually enforces the lower level.
 */
import assert from "assert";

const BASE = process.env.TEST_BASE_URL || "http://localhost:4000";

async function signup(label: string): Promise<string> {
  const res = await fetch(`${BASE}/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: `${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`,
      password: "test-password-123",
      displayName: `${label} tester`,
    }),
  });
  assert.strictEqual(res.status, 201, `signup failed for ${label}`);
  return (res.headers as any)
    .getSetCookie()
    .map((c: string) => c.split(";")[0])
    .join("; ");
}

function api(cookie: string, path: string, init: RequestInit = {}) {
  return fetch(`${BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Cookie: cookie, ...(init.headers || {}) },
  });
}

const CONTRIBUTOR = {
  canAddBoards: false,
  canEditBoards: false,
  canDeleteBoards: false,
  canAddCards: true,
  canEditCards: true,
  canDeleteCards: false,
};

function assertContributor(perms: any, who: string) {
  for (const [key, expected] of Object.entries(CONTRIBUTOR)) {
    assert.strictEqual(perms[key], expected, `${who}: expected ${key}=${expected}, got ${perms[key]}`);
  }
}

async function run() {
  console.log("Running new-member default tests against", BASE);

  const owner = await signup("owner");
  const workspaceId = (await (await api(owner, "/workspaces")).json()).items[0].id;
  const { token } = await (await api(owner, `/workspaces/${workspaceId}/invite-link`)).json();
  assert.ok(token, "owner should be able to get an invite link");

  // Joining by accepting an invite
  const joinerA = await signup("accepted");
  let res = await api(joinerA, `/invites/${token}/respond`, { method: "POST", body: JSON.stringify({ action: "accept" }) });
  assert.ok(res.ok, `accepting the invite should succeed, got ${res.status}`);
  let ws = await (await api(joinerA, `/workspaces/${workspaceId}`)).json();
  assertContributor(ws.myPermissions, "member who accepted");
  console.log("✓ accepting an invite makes someone a Contributor");

  // Same-named workspaces must be distinguishable: the invitee's list says whose it is
  const sharedList = (await (await api(joinerA, "/workspaces")).json()).items;
  const shared = sharedList.find((w: any) => w.id === workspaceId);
  assert.strictEqual(shared.ownerName, "owner tester", "the list should say who owns a workspace shared with you");
  assert.strictEqual(shared.name, "owner's Workspace", "welcome workspaces are named after their owner");
  console.log("✓ a shared workspace carries its owner's name, and welcome workspaces are named after their owner");

  // The owner is unaffected and sees the same level in the members list
  const ownerWs = await (await api(owner, `/workspaces/${workspaceId}`)).json();
  assert.strictEqual(ownerWs.myPermissions.canDeleteBoards, true, "the owner keeps full access");
  assert.strictEqual(ownerWs.myPermissions.canDeleteCards, true, "the owner keeps full access");
  const members = (await (await api(owner, `/workspaces/${workspaceId}/members`)).json()).items;
  const row = members.find((m: any) => m.displayName === "accepted tester");
  assert.ok(row, "the new member should be listed");
  assert.strictEqual(row.role, "member");
  assertContributor(row.permissions, "members list row");
  console.log("✓ owner keeps full access; the members list reports the real level");

  // Enforced by the server, not just labelled in the UI
  res = await api(joinerA, `/workspaces/${workspaceId}/boards`, { method: "POST", body: JSON.stringify({ title: "Nope" }) });
  assert.strictEqual(res.status, 403, "a Contributor must not be able to create boards");
  const boards = (await (await api(joinerA, `/workspaces/${workspaceId}/boards`)).json()).items;
  const lists = (await (await api(joinerA, `/boards/${boards[0].id}/lists`)).json()).items;
  res = await api(joinerA, `/lists/${lists[0].id}/cards`, { method: "POST", body: JSON.stringify({ title: "Added by contributor" }) });
  assert.strictEqual(res.status, 201, "a Contributor can add cards");
  const card = await res.json();
  res = await api(joinerA, `/cards/${card.id}`, { method: "DELETE" });
  assert.strictEqual(res.status, 403, "a Contributor must not be able to delete cards");
  console.log("✓ the server blocks board creation and card deletion, and allows adding cards");

  // Legacy join route behaves the same
  const joinerB = await signup("linkjoin");
  res = await api(joinerB, `/invites/${token}/join`, { method: "POST" });
  assert.ok(res.ok, `joining via the link route should succeed, got ${res.status}`);
  ws = await (await api(joinerB, `/workspaces/${workspaceId}`)).json();
  assertContributor(ws.myPermissions, "member who used the link route");
  console.log("✓ the invite-link join route also starts people as Contributors");

  console.log("\nAll new-member default tests passed.");
}

run().catch((err) => {
  console.error("TEST FAILED:", err.message);
  process.exit(1);
});
