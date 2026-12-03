import express from "express";
import OwnerRoutes from "./owner.routes.js";
import AdminRoutes from "./admin.routes.js";

const router = express.Router();
router.use(OwnerRoutes);
router.use("/admins", AdminRoutes);

export default router;
