import express from "express";
import PlanDurationController from "../../controllers/owner/planDuration.controller.js";
import { authMiddleware } from "../../middlewares/auth.middleware.js";
import { authorizeRoles, ROLES } from "../../middlewares/role.middleware.js";

const router = express.Router();
router.use(authMiddleware, authorizeRoles(ROLES.OWNER));

router
  .route("/")
  .get(PlanDurationController.getPlanDurations)
  .post(PlanDurationController.createPlanDuration);

router
  .route("/:_id")
  .get(PlanDurationController.getPlanDurationById)
  .put(PlanDurationController.updatePlanDuration)
  .delete(PlanDurationController.deletePlanDuration);

router.patch("/:_id/status", PlanDurationController.togglePlanDurationStatus);

export default router;
