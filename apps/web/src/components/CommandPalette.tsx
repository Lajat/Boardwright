"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getSocket } from "@/lib/socket";
import { useAuth } from "@/context/AuthContext";
import { apiFetch, ApiError } from "@/lib/apiClient";
import { useToast } from "@/components/ui/Toast";
import { SearchIcon } from "@/components/ui/icons";
import { looksLikeQuestion, rank, type PaletteItem } from "@/lib/commandPalette";
import { sharedBy, workspaceTitle } from "@/lib/workspaceLabel";
import { useGuide } from "@/context/GuideContext";
import {
  HELP_ARTICLES,
  SocketEvents,
  type AssistantAnswer,
  type AssistantStatus,
  type Board,
  type Workspace,
} from "@boardwright/shared-types";

/** What the panel is currently showing in place of the result list. */
type View =
  | { kind: "list" }
  | { kind: "prompt"; mode: "workspace" | "board"; workspaceId?: string; workspaceName?: string }
  | { kind: "answer"; title: string; body: string; source: "help" | "assistant"; loading?: boolean };

const DATA_TTL_MS = 60_000;

/**
 * The Ctrl/Cmd+K palette: jump to a workspace or board, run a few actions
 * (create a workspace or board, log out), search the help guide, and — if
 * the server has an AI provider configured — ask the assistant a question.
 *
 * Actions are deliberate, deterministic commands, NOT things an AI decides
 * to do on your behalf: the assistant only answers questions and has no
 * ability to change data. Mounted once in the (app) layout.
 */
export function CommandPalette() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const { showToast } = useToast();
  const { showChecklist } = useGuide();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>({ kind: "list" });
  const [activeIndex, setActiveIndex] = useState(0);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [boards, setBoards] = useState<Board[]>([]);
  const [assistantEnabled, setAssistantEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const loadedAt = useRef(0);
  const statusLoaded = useRef(false);
  // A ref, not just state: two quick Enter presses would both read isBusy
  // as false before the first re-render, so state alone can't prevent a
  // double submit.
  const busy = useRef(false);

  const close = useCallback(() => {
    setOpen(false);
    previouslyFocused.current?.focus?.();
  }, []);

  // Global shortcut, plus a custom event so the sidebar button (a different
  // component) can open the palette without sharing state with it.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    }
    function onOpenEvent() {
      setOpen(true);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("open-command-palette", onOpenEvent);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("open-command-palette", onOpenEvent);
    };
  }, []);

  // The workspace and board names it offers are cached between opens; any
  // live change (a board created, renamed or deleted, a workspace renamed,
  // access granted or lost) throws that cache away so the next open
  // refetches instead of offering something stale or already deleted.
  useEffect(() => {
    const socket = getSocket();
    const invalidate = () => {
      loadedAt.current = 0;
    };
    const events = [
      SocketEvents.BOARD_CREATED,
      SocketEvents.BOARD_UPDATED,
      SocketEvents.BOARD_DELETED,
      SocketEvents.WORKSPACE_UPDATED,
      SocketEvents.WORKSPACE_DELETED,
      SocketEvents.MEMBER_ADDED,
      SocketEvents.ACCESS_REVOKED,
      SocketEvents.ACCESS_GRANTED,
    ];
    events.forEach((e) => socket.on(e, invalidate));
    return () => events.forEach((e) => socket.off(e, invalidate));
  }, []);

  // On open: reset, remember where focus was, focus the input, and (re)load
  // the workspace/board names to jump to.
  useEffect(() => {
    if (!open || !user) return;
    previouslyFocused.current = document.activeElement as HTMLElement | null;
    setQuery("");
    setView({ kind: "list" });
    setError(null);
    setActiveIndex(0);
    setTimeout(() => inputRef.current?.focus(), 0);

    if (Date.now() - loadedAt.current > DATA_TTL_MS) {
      loadedAt.current = Date.now();
      (async () => {
        try {
          const ws = (await apiFetch<{ items: Workspace[] }>("/workspaces")).items;
          setWorkspaces(ws);
          // Capped: this is one request per workspace, so a very large
          // account shouldn't fire dozens on every open.
          const results = await Promise.allSettled(
            ws.slice(0, 12).map((w) => apiFetch<{ items: Board[] }>(`/workspaces/${w.id}/boards`))
          );
          setBoards(results.flatMap((r) => (r.status === "fulfilled" ? r.value.items : [])));
        } catch {
          loadedAt.current = 0; // allow a retry next time it opens
        }
      })();
    }
    if (!statusLoaded.current) {
      statusLoaded.current = true;
      apiFetch<AssistantStatus>("/assistant/status")
        .then((s) => setAssistantEnabled(s.enabled))
        .catch(() => setAssistantEnabled(false));
    }
  }, [open, user]);

  const go = useCallback(
    (href: string) => {
      close();
      router.push(href);
    },
    [close, router]
  );

  const workspaceName = useCallback(
    (id: string) => {
      const w = workspaces.find((x) => x.id === id);
      if (!w) return undefined;
      const owner = sharedBy(w, user?.id);
      return owner ? `${w.name} · ${owner}` : w.name;
    },
    [workspaces, user?.id]
  );

  const ask = useCallback(async (question: string) => {
    if (busy.current) return;
    busy.current = true;
    setIsBusy(true);
    setView({ kind: "answer", title: question, body: "", source: "assistant", loading: true });
    try {
      const res = await apiFetch<AssistantAnswer>("/assistant/ask", { method: "POST", body: { question } });
      setView({ kind: "answer", title: question, body: res.answer, source: "assistant" });
    } catch (err) {
      const body =
        err instanceof ApiError && err.status === 429
          ? "You're asking quickly. Give it a moment and try again."
          : "The assistant isn't available right now. The help topics may still cover it.";
      setView({ kind: "answer", title: question, body, source: "assistant" });
    } finally {
      busy.current = false;
      setIsBusy(false);
    }
  }, []);

  const items = useMemo<PaletteItem[]>(() => {
    if (view.kind !== "list") return [];
    const q = query.trim();

    const actions: PaletteItem[] = [
      {
        id: "a-new-workspace",
        group: "Actions",
        title: "Create a workspace",
        keywords: "new add team",
        run: () => {
          setView({ kind: "prompt", mode: "workspace" });
          setQuery("");
        },
      },
      // Only workspaces where creating a board is allowed: a Contributor or
      // guest would otherwise be offered an action the server then refuses.
      ...workspaces
        .filter((w) => w.myPermissions?.canAddBoards !== false)
        .slice(0, 8)
        .map<PaletteItem>((w) => ({
        id: `a-new-board-${w.id}`,
        group: "Actions",
        title: `Create a board in ${workspaceTitle(w, user?.id)}`,
        keywords: "new add board",
        run: () => {
          setView({ kind: "prompt", mode: "board", workspaceId: w.id, workspaceName: workspaceTitle(w, user?.id) });
          setQuery("");
        },
      })),
      {
        id: "a-guide",
        group: "Actions",
        title: "Show the getting started guide",
        keywords: "tutorial onboarding checklist help walkthrough replay tour learn",
        run: () => {
          close();
          showChecklist();
        },
      },
      {
        id: "a-logout",
        group: "Actions",
        title: "Log out",
        keywords: "sign out logout",
        run: () => {
          close();
          logout();
        },
      },
    ];

    const nav: PaletteItem[] = [
      { id: "n-all", group: "Go to", title: "All workspaces", run: () => go("/workspaces") },
      ...workspaces.map<PaletteItem>((w) => ({
        id: `n-ws-${w.id}`,
        group: "Go to",
        title: w.name,
        subtitle: sharedBy(w, user?.id) ? `Shared by ${sharedBy(w, user?.id)}` : "Workspace",
        keywords: w.ownerName,
        run: () => go(`/workspaces/${w.id}`),
      })),
      ...boards.map<PaletteItem>((b) => ({
        id: `n-b-${b.id}`,
        group: "Go to",
        title: b.title,
        subtitle: workspaceName(b.workspaceId) ?? "Board",
        run: () => go(`/boards/${b.id}`),
      })),
    ];

    const help: PaletteItem[] = HELP_ARTICLES.map((a) => ({
      id: `h-${a.id}`,
      group: "Help",
      title: a.title,
      subtitle: "Help topic",
      keywords: a.keywords.join(" "),
      run: () => setView({ kind: "answer", title: a.title, body: a.answer, source: "help" }),
    }));

    const assistant: PaletteItem[] =
      assistantEnabled && q.length >= 3
        ? [{ id: "ai-ask", group: "Assistant", title: "Ask the assistant", subtitle: `"${q}"`, run: () => ask(q) }]
        : [];

    // Empty query: a short, balanced menu. Typing: matching only, with the
    // help guide matched loosely because people phrase questions freely.
    const a = q ? rank(actions, q, "all", 5) : actions.slice(0, 4);
    const n = q ? rank(nav, q, "all", 6) : nav.slice(0, 6);
    const h = q ? rank(help, q, "any", 4) : help.slice(0, 4);

    // Question-shaped input puts help and the assistant first.
    return q && looksLikeQuestion(q) ? [...h, ...assistant, ...a, ...n] : [...a, ...n, ...h, ...assistant];
  }, [view, query, workspaces, boards, assistantEnabled, close, go, logout, workspaceName, ask, user?.id, showChecklist]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, view.kind]);

  useEffect(() => {
    if (open) document.getElementById(`cp-item-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  async function submitPrompt() {
    if (view.kind !== "prompt" || busy.current) return;
    const value = query.trim();
    if (!value) return;
    busy.current = true;
    setIsBusy(true);
    setError(null);
    try {
      if (view.mode === "workspace") {
        const ws = await apiFetch<Workspace>("/workspaces", { method: "POST", body: { name: value } });
        close();
        showToast(`Created "${ws.name}"`, "success");
        loadedAt.current = 0;
        router.push(`/workspaces/${ws.id}`);
      } else {
        const board = await apiFetch<Board>(`/workspaces/${view.workspaceId}/boards`, {
          method: "POST",
          body: { title: value },
        });
        close();
        showToast(`Created "${board.title}"`, "success");
        loadedAt.current = 0;
        router.push(`/boards/${board.id}`);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      busy.current = false;
      setIsBusy(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      // Esc backs out one level at a time: answer/prompt -> list -> closed.
      if (view.kind !== "list") {
        setView({ kind: "list" });
        setQuery("");
        setError(null);
      } else {
        close();
      }
      return;
    }
    if (view.kind === "prompt") {
      if (e.key === "Enter") {
        e.preventDefault();
        submitPrompt();
      }
      return;
    }
    if (view.kind !== "list") return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (items.length ? (i + 1) % items.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      items[activeIndex]?.run();
    }
  }

  if (!open || !user) return null;

  const placeholder =
    view.kind === "prompt"
      ? view.mode === "workspace"
        ? "Name your workspace, then press Enter"
        : `Name your board in ${view.workspaceName}, then press Enter`
      : view.kind === "answer"
        ? "Press Esc to go back"
        : "Search, run a command, or ask a question…";

  return (
    <div
      className="fixed inset-0 z-[55] flex items-start justify-center bg-slate-900/40 px-4 pt-[12vh] backdrop-blur-sm sm:pt-[15vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="w-full max-w-xl animate-[modal-in_0.15s_ease-out] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl motion-reduce:animate-none"
      >
        <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3">
          <SearchIcon className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            value={view.kind === "answer" ? "" : query}
            onChange={(e) => {
              setQuery(e.target.value);
              setError(null);
            }}
            onKeyDown={handleKeyDown}
            readOnly={view.kind === "answer"}
            placeholder={placeholder}
            maxLength={view.kind === "prompt" ? 80 : 300}
            role="combobox"
            aria-expanded={view.kind === "list"}
            aria-controls="cp-listbox"
            aria-activedescendant={view.kind === "list" && items.length ? `cp-item-${activeIndex}` : undefined}
            className="min-w-0 flex-1 bg-transparent text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
          />
          <kbd className="hidden rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-400 sm:block">Esc</kbd>
        </div>

        {error && <p className="px-4 pt-3 text-sm text-red-600">{error}</p>}

        {view.kind === "answer" && (
          <div className="px-4 py-4">
            <p className="text-sm font-semibold text-slate-800">{view.title}</p>
            {view.loading ? (
              <p className="mt-2 text-sm text-slate-400">Thinking…</p>
            ) : (
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-600">{view.body}</p>
            )}
            <div className="mt-3 flex items-center justify-between">
              <span className="text-[11px] text-slate-400">
                {view.source === "assistant" ? "AI assistant · can be wrong, double-check anything important" : "From the help guide"}
              </span>
              <button
                type="button"
                onClick={() => {
                  setView({ kind: "list" });
                  setQuery("");
                }}
                className="text-xs font-medium text-brand-600 hover:text-brand-700"
              >
                Back
              </button>
            </div>
          </div>
        )}

        {view.kind === "prompt" && (
          <p className="px-4 py-4 text-xs text-slate-400">
            {isBusy ? "Creating…" : "Press Enter to create it, or Esc to go back."}
          </p>
        )}

        {view.kind === "list" && (
          <div id="cp-listbox" role="listbox" className="max-h-80 overflow-y-auto py-1.5">
            {items.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-slate-400">
                No matches. Try different words{assistantEnabled ? ", or add a few more so you can ask the assistant" : ""}.
              </p>
            ) : (
              items.map((item, i) => (
                <div key={item.id}>
                  {(i === 0 || items[i - 1].group !== item.group) && (
                    <p className="px-4 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-slate-300">
                      {item.group}
                    </p>
                  )}
                  <button
                    type="button"
                    id={`cp-item-${i}`}
                    role="option"
                    aria-selected={i === activeIndex}
                    onMouseMove={() => setActiveIndex(i)}
                    onClick={() => item.run()}
                    className={`flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-sm transition-colors ${
                      i === activeIndex ? "bg-brand-50 text-brand-700" : "text-slate-700"
                    }`}
                  >
                    <span className="truncate">{item.title}</span>
                    {item.subtitle && <span className="shrink-0 truncate text-xs text-slate-400">{item.subtitle}</span>}
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        <div className="hidden items-center gap-3 border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400 sm:flex">
          <span>↑↓ navigate</span>
          <span>↵ select</span>
          <span>esc back</span>
        </div>
      </div>
    </div>
  );
}
