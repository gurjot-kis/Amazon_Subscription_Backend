import { CartSettingsService } from "../../services/cart-settings.service.js";
import { ROLES } from "../../middlewares/role.middleware.js";
import { sendSuccess, sendError } from "../../helpers/response.helper.js";
import { resolveAdminId } from "../../helpers/admin-scope.helper.js";

const handleError = (res, err, fallbackMessage) =>
  sendError(res, {
    code: err?.statusCode || 400,
    message: err?.message || fallbackMessage,
  });

export const CartSettingsController = {
  createCartSettings: async (req, res) => {
    try {
      const adminId = resolveAdminId(req);
      const data = await CartSettingsService.createCartSettings(
        adminId,
        req.body,
      );

      return sendSuccess(res, {
        code: 201,
        message: "Cart settings created successfully",
        data,
      });
    } catch (err) {
      return handleError(res, err, "Cart settings creation failed");
    }
  },

  listCartSettings: async (req, res) => {
    try {
      const adminId = resolveAdminId(req);
      const { page, limit, status } = req.query || {};
      const { items, pagination } = await CartSettingsService.listCartSettings(
        adminId,
        { page, limit, status },
      );

      return sendSuccess(res, {
        code: 200,
        message: "Cart settings fetched successfully",
        data: items,
        pagination,
      });
    } catch (err) {
      console.error("listCartSettings error:", err);
      return sendError(res, {
        code: 500,
        message: "Unable to fetch cart settings",
      });
    }
  },

  getCartSettingsById: async (req, res) => {
    try {
      const adminId = resolveAdminId(req);
      const data = await CartSettingsService.getCartSettingsById(
        adminId,
        req.params.id,
      );

      return sendSuccess(res, {
        code: 200,
        message: "Cart settings fetched successfully",
        data,
      });
    } catch (err) {
      return handleError(res, err, "Unable to fetch cart settings");
    }
  },

  updateCartSettings: async (req, res) => {
    try {
      const adminId = resolveAdminId(req);
      const data = await CartSettingsService.updateCartSettings(
        adminId,
        req.params.id,
        req.body,
      );

      return sendSuccess(res, {
        code: 200,
        message: "Cart settings updated successfully",
        data,
      });
    } catch (err) {
      return handleError(res, err, "Cart settings update failed");
    }
  },

  toggleCartSettingsStatus: async (req, res) => {
    try {
      const adminId = resolveAdminId(req);
      const data = await CartSettingsService.toggleCartSettingsStatus(
        adminId,
        req.params.id,
      );
      return sendSuccess(res, {
        code: 200,
        message: `Cart settings ${data.status === "active" ? "activated" : "deactivated"} successfully`,
        data,
      });
    } catch (err) {
      return handleError(res, err, "Cart settings status toggle failed");
    }
  },

  deleteCartSettings: async (req, res) => {
    try {
      const adminId = resolveAdminId(req);
      const data = await CartSettingsService.deleteCartSettings(
        adminId,
        req.params.id,
      );

      return sendSuccess(res, {
        code: 200,
        message: "Cart settings deleted successfully",
        data,
      });
    } catch (err) {
      return handleError(res, err, "Cart settings deletion failed");
    }
  },
};

export default CartSettingsController;
