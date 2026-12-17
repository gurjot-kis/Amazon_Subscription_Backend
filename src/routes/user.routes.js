import express from "express";
import { UserController } from "../controllers/user.controller.js";
import { authMiddleware } from "../middlewares/auth.middleware.js";
import { authorizeRoles, ROLES } from "../middlewares/role.middleware.js";

const router = express.Router();

router.patch(
  "/user/location",
  authMiddleware,
  authorizeRoles(ROLES.USER),
  UserController.updateUserLocation,
);

router.get(
  "/users",
  authMiddleware,
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.VENDOR),
  UserController.getUsers,
);

router.get("/users/superadmins", authMiddleware, UserController.getSuperadmins);

router.post(
  "/users",
  authMiddleware,
  authorizeRoles(ROLES.SUPER_ADMIN),
  UserController.addUser,
);

router.get(
  "/users/:user_id",
  authMiddleware,
  authorizeRoles(ROLES.SUPER_ADMIN),
  UserController.getUserById,
);

router.patch(
  "/users/:user_id/status",
  authMiddleware,
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.VENDOR),
  UserController.updateUserStatus,
);

router.put(
  "/users/:user_id",
  authMiddleware,
  authorizeRoles(ROLES.SUPER_ADMIN),
  UserController.updateUser,
);

router.patch(
  "/users/:user_id",
  authMiddleware,
  authorizeRoles(ROLES.SUPER_ADMIN),
  UserController.editUser,
);

router.delete(
  "/users/:user_id",
  authMiddleware,
  authorizeRoles(ROLES.SUPER_ADMIN),
  UserController.deleteUser,
);

router.delete(
  "/user/me",
  authMiddleware,
  authorizeRoles(ROLES.USER),
  UserController.deleteMyAccount,
);

export default router;
