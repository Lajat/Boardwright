import { Request, Response } from "express";
import { getProvider, takeRateLimitToken, MAX_QUESTION_LENGTH } from "../lib/assistant";

/** GET /assistant/status — lets the palette decide whether to show its "Ask the assistant" row. */
export function getAssistantStatus(_req: Request, res: Response) {
  res.json({ enabled: getProvider() !== null });
}

/**
 * POST /assistant/ask
 * Order of checks matters: cheap input validation first, then "is it even
 * configured", and only then the rate limiter — so rejected requests never
 * burn through a user's allowance. Provider errors are logged but never
 * echoed back; the client only learns "unavailable", not why.
 */
export async function askAssistant(req: Request, res: Response) {
  const raw = req.body?.question;
  if (typeof raw !== "string" || !raw.trim()) {
    return res.status(400).json({ error: "question is required" });
  }
  const question = raw.trim();
  if (question.length > MAX_QUESTION_LENGTH) {
    return res.status(400).json({ error: `question must be ${MAX_QUESTION_LENGTH} characters or fewer` });
  }

  const provider = getProvider();
  if (!provider) {
    return res.status(503).json({ error: "the assistant is not configured" });
  }

  const retryAfter = takeRateLimitToken(req.userId!);
  if (retryAfter > 0) {
    res.setHeader("Retry-After", String(retryAfter));
    return res.status(429).json({ error: "too many questions, try again shortly" });
  }

  try {
    const answer = await provider.answer(question);
    res.json({ answer });
  } catch (err) {
    console.error(`[assistant] ${provider.name} request failed:`, err);
    res.status(502).json({ error: "the assistant is unavailable right now" });
  }
}
