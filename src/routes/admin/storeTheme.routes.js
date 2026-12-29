import express from "express";
import { authMiddleware } from "../../middlewares/auth.middleware.js";
import { authorizeRoles, ROLES } from "../../middlewares/role.middleware.js";
import { uploadThemeImages } from "../../middlewares/upload.middleware.js";
import { StoreThemeController } from "../../controllers/admin/index.js";

const router = express.Router();

router.use(authMiddleware, authorizeRoles(ROLES.SUPER_ADMIN));

router.get("/list", StoreThemeController.getAllThemes);
router.post("/create", uploadThemeImages, StoreThemeController.createTheme);
router.get("/:id", StoreThemeController.getThemeById);
router.put("/:id/update", uploadThemeImages, StoreThemeController.updateTheme);
router.patch("/:id/status", StoreThemeController.toggleStatus);
router.delete("/:id", StoreThemeController.deleteTheme);

export default router;
