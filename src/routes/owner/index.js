import express from "express";
import OwnerRoutes from "./owner.routes.js";
import AdminRoutes from "./admin.routes.js";
import PlanDurationRoutes from "./planDuration.routes.js";
import PackageRoutes from "./package.routes.js";

const router = express.Router();
router.use(OwnerRoutes);
router.use("/admins", AdminRoutes);
router.use("/plan-durations", PlanDurationRoutes);
router.use("/packages", PackageRoutes);

export default router;
