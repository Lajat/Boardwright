import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth";
import { getOnboarding, dismissOnboarding } from "../controllers/onboardingController";

const router: Router = Router();

router.use(requireAuth);

router.get("/onboarding", getOnboarding);
router.post("/onboarding/dismiss", dismissOnboarding);

export default router;
