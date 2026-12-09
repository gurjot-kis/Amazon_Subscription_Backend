import express from "express";
import { authMiddleware } from "../../middlewares/auth.middleware.js";
import { authorizeRoles, ROLES } from "../../middlewares/role.middleware.js";
import { SubscriptionController } from "../../controllers/owner/index.js";

const router = express.Router();
router.use(authMiddleware, authorizeRoles(ROLES.OWNER));

router.get(
  "/admin-subscriptions",
  SubscriptionController.listAdminSubscriptions,
);

router.post(
  "/admin-subscriptions/manual-activate",
  SubscriptionController.activateManualSubscription,
);

router.patch(
  "/admin-subscriptions/payments/:payment_id/transaction-id",
  SubscriptionController.updateManualTransactionId,
);

export default router;
