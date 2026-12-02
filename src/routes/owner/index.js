import express from "express";
import OwnerRoutes from "./owner.routes.js";

const router = express.Router();
router.use(OwnerRoutes);

export default router;
