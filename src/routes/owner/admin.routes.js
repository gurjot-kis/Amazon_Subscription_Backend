import express from "express";
import { AdminController } from "../../controllers/owner/index.js";
import { authMiddleware } from "../../middlewares/auth.middleware.js";
import { authorizeRoles, ROLES } from "../../middlewares/role.middleware.js";
import { uploadAdminProfilePicture } from "../../middlewares/upload.middleware.js";

const router = express.Router();
router.use(authMiddleware, authorizeRoles(ROLES.OWNER));

router
  .route("/")
  .get(AdminController.getAdmins)
  .post(uploadAdminProfilePicture, AdminController.createAdmin);
router
  .route("/:_id")
  .get(AdminController.getAdminById)
  .put(uploadAdminProfilePicture, AdminController.updateAdmin)
  .delete(AdminController.deleteAdmin);

router.patch("/:_id/status", AdminController.toggleAdminStatus);

export default router;
