/**
 * Onboarding: a new signup gets a seeded welcome workspace, and checklist
 * steps tick off only when the real action happens on the server.
 *
 * Marking is deliberately fire-and-forget on the server (it must never
 * slow or fail the action it observes), so these assertions poll briefly
 * instead of expecting the step to be set the instant the request returns.
 */
import assert from "assert";

const BASE = process.env.TEST_BASE_URL || "http://localhost:4000";

let cookieHeader = "";

/** Sends a request with the session cookies from signup. */
async function api(path: string, init: RequestInit = {}) {
  return fetch(`${BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Cookie: cookieHeader, ...(init.headers || {}) },
  });
}

async function waitForStep(step: string, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  let last: any;
  while (Date.now() < deadline) {
    last = await (await api("/onboarding")).json();
    if (last.completedSteps.includes(step)) return last;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`step "${step}" was not marked within ${timeoutMs}ms (state: ${JSON.stringify(last)})`);
}

async function run() {
  console.log("Running onboarding tests against", BASE);

  // SIGNUP — seeds the welcome workspace
  let res = await fetch(`${BASE}/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: `onboarding-${Date.now()}@example.com`,
      password: "test-password-123",
      displayName: "Onboarding Tester",
    }),
  });
  assert.strictEqual(res.status, 201, "expected 201 on signup");
  // getSetCookie() returns each Set-Cookie header separately; the plain
  // .get() joins them with commas, which collides with the commas inside
  // Expires dates.
  cookieHeader = (res.headers as any)
    .getSetCookie()
    .map((c: string) => c.split(";")[0])
    .join("; ");

  // Fresh account: checklist active, nothing ticked, sample board linked
  let state = await (await api("/onboarding")).json();
  assert.strictEqual(state.active, true, "a new account should have the checklist active");
  assert.deepStrictEqual(state.completedSteps, [], "seeding must not tick any step by itself");
  assert.ok(state.sampleBoardId, "state should link the seeded sample board");
  console.log("✓ new signup has an active, empty checklist");

  // Seeded workspace + board
  const workspaces = (await (await api("/workspaces")).json()).items;
  assert.strictEqual(workspaces.length, 1, "a new account should have exactly one seeded workspace");
  assert.strictEqual(workspaces[0].name, "Onboarding's Workspace", "the welcome workspace is named after the person");
  const workspaceId = workspaces[0].id;

  const boards = (await (await api(`/workspaces/${workspaceId}/boards`)).json()).items;
  const sample = boards.find((b: any) => b.id === state.sampleBoardId);
  assert.ok(sample, "the sample board should live in the seeded workspace");

  const lists = (await (await api(`/boards/${sample.id}/lists`)).json()).items;
  assert.deepStrictEqual(
    lists.map((l: any) => l.title),
    ["Start here", "In progress", "Done"]
  );
  const startCards = (await (await api(`/lists/${lists[0].id}/cards`)).json()).items;
  assert.strictEqual(startCards.length, 5, "the first list should hold the 5 teaching cards");
  console.log("✓ welcome workspace seeded with a 3-list board and 5 teaching cards");

  // add_card
  res = await api(`/lists/${lists[0].id}/cards`, { method: "POST", body: JSON.stringify({ title: "My first card" }) });
  assert.strictEqual(res.status, 201);
  await waitForStep("add_card");
  console.log("✓ creating a card ticks add_card");

  // Repeating the action must not double-count
  await api(`/lists/${lists[0].id}/cards`, { method: "POST", body: JSON.stringify({ title: "Another card" }) });
  await new Promise((r) => setTimeout(r, 300));
  state = await (await api("/onboarding")).json();
  assert.strictEqual(state.completedSteps.filter((s: string) => s === "add_card").length, 1);
  console.log("✓ repeating an action doesn't double-count a step");

  // move_card
  res = await api(`/cards/${startCards[0].id}/move`, {
    method: "PATCH",
    body: JSON.stringify({ toListId: lists[2].id, newIndex: 0 }),
  });
  assert.strictEqual(res.status, 200);
  await waitForStep("move_card");
  console.log("✓ moving a card ticks move_card");

  // add_comment
  res = await api(`/cards/${startCards[1].id}/comments`, { method: "POST", body: JSON.stringify({ body: "Hello" }) });
  assert.strictEqual(res.status, 201);
  await waitForStep("add_comment");
  console.log("✓ posting a comment ticks add_comment");

  // create_board
  res = await api(`/workspaces/${workspaceId}/boards`, { method: "POST", body: JSON.stringify({ title: "My own board" }) });
  assert.strictEqual(res.status, 201);
  state = await waitForStep("create_board");
  assert.strictEqual(state.active, true, "checklist stays active until every step is done (invite is still pending)");
  console.log("✓ creating a board ticks create_board; checklist stays active with a step left");

  // dismiss (and idempotent)
  res = await api("/onboarding/dismiss", { method: "POST" });
  assert.strictEqual(res.status, 200);
  state = await res.json();
  assert.strictEqual(state.active, false);
  assert.strictEqual(state.dismissed, true);
  res = await api("/onboarding/dismiss", { method: "POST" });
  assert.strictEqual(res.status, 200, "dismissing twice should be a harmless no-op");
  console.log("✓ dismiss hides the checklist and is idempotent");

  // restore (undo a dismiss): progress is kept
  res = await api("/onboarding/restore", { method: "POST" });
  assert.strictEqual(res.status, 200);
  state = await res.json();
  assert.strictEqual(state.active, true, "restore should bring the checklist back");
  assert.strictEqual(state.dismissed, false);
  assert.strictEqual(state.completedSteps.length, 4, "restore keeps the progress that was made");
  console.log("✓ restore brings a dismissed checklist back with its progress");

  // restart: clears progress, reuses the sample board, and steps can complete again
  res = await api("/onboarding/restart", { method: "POST" });
  assert.strictEqual(res.status, 200);
  state = await res.json();
  assert.deepStrictEqual(state.completedSteps, []);
  assert.strictEqual(state.active, true);
  assert.strictEqual(state.sampleBoardId, sample.id, "the existing sample board is reused");
  await api(`/lists/${lists[0].id}/cards`, { method: "POST", body: JSON.stringify({ title: "Second time around" }) });
  await waitForStep("add_card");
  console.log("✓ restart clears progress, and steps can be completed again");

  // restart recreates a sample board that was deleted
  res = await api(`/boards/${sample.id}`, { method: "DELETE" });
  assert.strictEqual(res.status, 200, "owner can delete the sample board");
  state = await (await api("/onboarding/restart", { method: "POST" })).json();
  assert.ok(state.sampleBoardId && state.sampleBoardId !== sample.id, "a new sample board should be created");
  res = await api(`/boards/${state.sampleBoardId}`);
  assert.strictEqual(res.status, 200, "the new sample board should exist");
  console.log("✓ restart recreates the sample board if it was deleted");

  // restart for someone who owns no workspace at all gets a fresh personal one
  res = await api(`/workspaces/${workspaceId}`, { method: "DELETE" });
  assert.ok(res.ok, `owner can delete their workspace, got ${res.status}`);
  state = await (await api("/onboarding/restart", { method: "POST" })).json();
  const afterWorkspaces = (await (await api("/workspaces")).json()).items;
  assert.strictEqual(afterWorkspaces.length, 1, "a new personal workspace should have been created");
  assert.strictEqual(afterWorkspaces[0].name, "Onboarding's Workspace");
  res = await api(`/boards/${state.sampleBoardId}`);
  assert.strictEqual(res.status, 200, "the sample board should live in the new workspace");
  console.log("✓ restart creates a personal workspace when the user owns none");

  console.log("\nAll onboarding tests passed.");
}

run().catch((err) => {
  console.error("TEST FAILED:", err.message);
  process.exit(1);
});
