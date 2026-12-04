import express from "express";
import PackageController from "../../controllers/owner/package.controller.js";
import { authMiddleware } from "../../middlewares/auth.middleware.js";
import { authorizeRoles, ROLES } from "../../middlewares/role.middleware.js";
import { uploadPackageIcons } from "../../middlewares/upload.middleware.js";

const router = express.Router();

router.use(authMiddleware, authorizeRoles(ROLES.OWNER));

router
  .route("/")
  .get(PackageController.getPackages)
  .post(uploadPackageIcons, PackageController.createPackage);

router
  .route("/:_id")
  .get(PackageController.getPackageById)
  .put(uploadPackageIcons, PackageController.updatePackage)
  .delete(PackageController.deletePackage);

router.patch("/:_id/status", PackageController.togglePackageStatus);

export default router;
