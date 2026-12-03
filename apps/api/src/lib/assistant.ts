import { HELP_ARTICLES } from "@boardwright/shared-types";

/**
 * The "AI slot" behind the command palette's Ask row. Anything that can
 * turn a question into a short plain-text answer can be plugged in by
 * implementing this and returning it from getProvider(). It can only talk —
 * there is deliberately no tool use or write access, so a wrong or
 * manipulated answer can mislead but can never change anyone's data.
 */
export interface AssistantProvider {
  name: string;
  answer(question: string): Promise<string>;
}

export const MAX_QUESTION_LENGTH = 300;

/** The model is only allowed to answer from the shared help guide, and the guide is the whole prompt — no user data (names, boards, cards) is ever sent. */
function buildSystemPrompt(): string {
  const guide = HELP_ARTICLES.map((a) => `Topic: ${a.title}\n${a.answer}`).join("\n\n");
  return [
    "You are the help assistant inside Boardwright, a collaborative Kanban board app.",
    "Answer using ONLY the help guide below. If the guide doesn't cover the question, say you're not sure and suggest asking the workspace owner.",
    "Be concise: under 80 words, plain text, no markdown, no lists unless necessary.",
    "You cannot perform actions or see anyone's data. Never claim you did something; only explain how the user can do it themselves.",
    "",
    "HELP GUIDE",
    guide,
  ].join("\n");
}

/** Anthropic Messages API provider. Needs ANTHROPIC_API_KEY; model is configurable via ASSISTANT_MODEL. */
function anthropicProvider(apiKey: string): AssistantProvider {
  const model = process.env.ASSISTANT_MODEL || "claude-haiku-5-5";
  return {
    name: "anthropic",
    async answer(question: string): Promise<string> {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: 300,
          system: buildSystemPrompt(),
          messages: [{ role: "user", content: question }],
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`anthropic responded ${res.status}`);
      const data: any = await res.json();
      const text = Array.isArray(data.content)
        ? data.content
            .filter((b: any) => b.type === "text")
            .map((b: any) => b.text)
            .join("")
            .trim()
        : "";
      if (!text) throw new Error("anthropic returned no text");
      return text;
    },
  };
}

/**
 * The configured provider, or null when the assistant is switched off.
 * Read from the environment on every call so enabling it is just setting
 * env vars and restarting — and the palette hides the Ask row entirely
 * when this is null instead of showing a feature that can't work.
 */
export function getProvider(): AssistantProvider | null {
  if (process.env.ASSISTANT_PROVIDER === "anthropic" && process.env.ANTHROPIC_API_KEY) {
    return anthropicProvider(process.env.ANTHROPIC_API_KEY);
  }
  return null;
}

const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 8;
const hits = new Map<string, number[]>();

/**
 * Per-user sliding-window limiter so one account can't run up the model
 * bill. Returns 0 if the request may proceed, otherwise the seconds to
 * wait. In-memory, so it's per server process — fine as a cost guard, but
 * move it to shared storage if the API ever runs on several instances and
 * the limit needs to be exact.
 */
export function takeRateLimitToken(userId: string, now: number = Date.now()): number {
  const recent = (hits.get(userId) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_REQUESTS_PER_WINDOW) {
    hits.set(userId, recent);
    return Math.max(1, Math.ceil((WINDOW_MS - (now - recent[0])) / 1000));
  }
  recent.push(now);
  hits.set(userId, recent);

  if (hits.size > 5000) {
    for (const [id, times] of hits) {
      if (now - times[times.length - 1] >= WINDOW_MS) hits.delete(id);
    }
  }
  return 0;
}
