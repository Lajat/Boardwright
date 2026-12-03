import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth";
import { getAssistantStatus, askAssistant } from "../controllers/assistantController";

const router: Router = Router();

router.use(requireAuth);

router.get("/assistant/status", getAssistantStatus);
router.post("/assistant/ask", askAssistant);

export default router;
