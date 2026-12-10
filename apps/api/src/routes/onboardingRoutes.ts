import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth";
import {
  getOnboarding,
  dismissOnboarding,
  restoreOnboarding,
  restartOnboardingHandler,
} from "../controllers/onboardingController";

const router: Router = Router();

router.use(requireAuth);

router.get("/onboarding", getOnboarding);
router.post("/onboarding/dismiss", dismissOnboarding);
router.post("/onboarding/restore", restoreOnboarding);
router.post("/onboarding/restart", restartOnboardingHandler);

export default router;
