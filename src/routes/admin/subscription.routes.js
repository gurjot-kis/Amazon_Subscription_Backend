import express from "express";
import { SubscriptionController } from "../../controllers/admin/index.js";
import { authMiddleware } from "../../middlewares/auth.middleware.js";
import { authorizeRoles, ROLES } from "../../middlewares/role.middleware.js";

const router = express.Router();

router.use(authMiddleware, authorizeRoles(ROLES.SUPER_ADMIN));

// View active admin packages & current subscription status
router.get("/packages", SubscriptionController.getAdminPackages);
router.get("/me", SubscriptionController.getMySubscriptionStatus);
router.get("/payments", SubscriptionController.listMySubscriptionPayments);

// Create Razorpay order & verify checkout payment
router.post("/create-order", SubscriptionController.createSubscriptionOrder);
router.post("/verify", SubscriptionController.verifySubscriptionPayment);

// Activate free trial plan
router.post("/activate-free", SubscriptionController.activateFreeTrial);

export default router;
