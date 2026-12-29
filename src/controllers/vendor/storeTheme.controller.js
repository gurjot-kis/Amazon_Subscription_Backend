import { StoreThemeService } from "../../services/storeTheme.service.js";
import { sendSuccess } from "../../helpers/response.helper.js";

export const StoreThemeController = {
  createTheme: async (req, res, next) => {
    try {
      const data = await StoreThemeService.createTheme(
        req.user._id,
        req.body,
        req.files,
      );
      return sendSuccess(res, {
        code: 201,
        message: "Theme created successfully",
        data,
      });
    } catch (error) {
      next(error);
    }
  },

  updateTheme: async (req, res, next) => {
    try {
      const data = await StoreThemeService.updateTheme(
        req.user._id,
        req.params.id,
        req.body,
        req.files,
      );
      return sendSuccess(res, { message: "Theme updated successfully", data });
    } catch (error) {
      next(error);
    }
  },

  getAllThemes: async (req, res, next) => {
    try {
      const { data, pagination } = await StoreThemeService.getAllThemes(
        req.user._id,
        req.query,
      );
      return sendSuccess(res, {
        message: "Themes fetched successfully",
        data,
        pagination,
      });
    } catch (error) {
      next(error);
    }
  },

  getThemeById: async (req, res, next) => {
    try {
      const data = await StoreThemeService.getThemeById(
        req.user._id,
        req.params.id,
      );
      return sendSuccess(res, { message: "Theme fetched successfully", data });
    } catch (error) {
      next(error);
    }
  },

  toggleStatus: async (req, res, next) => {
    try {
      const data = await StoreThemeService.toggleStatus(
        req.user._id,
        req.params.id,
      );
      return sendSuccess(res, {
        message: `Theme ${data.is_active ? "activated" : "deactivated"} successfully`,
        data,
      });
    } catch (error) {
      next(error);
    }
  },

  deleteTheme: async (req, res, next) => {
    try {
      await StoreThemeService.deleteTheme(req.user._id, req.params.id);
      return sendSuccess(res, {
        message: "Theme deleted successfully",
        data: null,
      });
    } catch (error) {
      next(error);
    }
  },
};

export default StoreThemeController;
