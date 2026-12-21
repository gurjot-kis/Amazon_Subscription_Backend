import { sendError, sendSuccess } from "../../helpers/response.helper.js";
import OwnerService from "../../services/owner.service.js";

export const OwnerController = {
  getProfile: async (req, res) => {
    try {
      const { _id } = req.user;

      const data = await OwnerService.getProfile({ user_id: _id });

      return sendSuccess(res, {
        code: 200,
        message: "Owner profile fetched successfully",
        data,
      });
    } catch (err) {
      const message = err?.message || "Unable to fetch owner profile";

      if (message === "Owner not found") {
        return sendError(res, {
          code: 404,
          message,
        });
      }

      return sendError(res, {
        code: 500,
        message,
      });
    }
  },

  updateProfile: async (req, res) => {
    try {
      const { user_id } = req.user;

      const {
        fullName,
        email,
        phone,
        countryCode,
        address,
        gst,
        code,
        password,
      } = req.body || {};

      const profilePicture = req.file
        ? `/uploads/owner/${req.file.filename}`
        : undefined;

      const data = await OwnerService.updateProfile({
        user_id,
        name: fullName,
        email,
        phone,
        countryCode,
        address,
        gst,
        code,
        password,
        profilePicture,
      });

      return sendSuccess(res, {
        code: 200,
        message: "Owner profile updated successfully",
        data,
      });
    } catch (err) {
      const message = err?.message || "Owner profile update failed";

      if (message === "Owner not found") {
        return sendError(res, {
          code: 404,
          message,
        });
      }

      if (message === "Email already in use") {
        return sendError(res, {
          code: 409,
          message,
        });
      }

      return sendError(res, {
        code: 400,
        message,
      });
    }
  },

  getOwnerDashboardData: async (req, res) => {
    try {
      const data = await OwnerService.getOwnerDashboardData();

      return sendSuccess(res, {
        message: "Owner dashboard data fetched successfully",
        data,
      });
    } catch (err) {
      const message = err?.message || "Unable to fetch dashboard data";
      return sendError(res, err?.statusCode || 500, message);
    }
  },
};

export default OwnerController;
