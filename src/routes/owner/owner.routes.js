import express from "express";
import authorizeRoles, { ROLES } from "../../middlewares/role.middleware.js";
import { authMiddleware } from "../../middlewares/auth.middleware.js";
import { uploadOwnerProfilePicture } from "../../middlewares/upload.middleware.js";
import { OwnerController } from "../../controllers/owner/index.js";

const router = express.Router();
router.use(authMiddleware, authorizeRoles(ROLES.OWNER));

router
  .route("/profile")
  .get(OwnerController.getProfile)
  .patch(uploadOwnerProfilePicture, OwnerController.updateProfile);

export default router;
