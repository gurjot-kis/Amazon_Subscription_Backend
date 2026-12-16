import { sendError, sendSuccess } from "../../helpers/response.helper.js";
import { VariantOptionService } from "../../services/variantOption.service.js";
import {
  resolveAdminId,
  resolveAdminIdForUser,
} from "../../helpers/admin-scope.helper.js";

const errCode = (err) => {
  const c = err?.statusCode || err?.code;
  return Number.isInteger(c) && c >= 400 && c < 600 ? c : 500;
};

const fail = (res, err, fallback) =>
  sendError(res, {
    code: errCode(err),
    message: err?.message || fallback,
    error: err,
  });

export const VariantOptionController = {
  createVariantOption: async (req, res) => {
    try {
      const adminId = resolveAdminId(req);
      const data = await VariantOptionService.createVariantOptionService(
        adminId,
        req.body,
      );
      return sendSuccess(res, {
        code: 201,
        message: "Variant option created successfully",
        data,
      });
    } catch (err) {
      return fail(res, err, "Failed to create variant option");
    }
  },

  getAllVariantOptions: async (req, res) => {
    try {
      const adminId = resolveAdminId(req);
      const { data, pagination } =
        await VariantOptionService.getAllVariantOptionsService(
          adminId,
          req.query,
        );
      return sendSuccess(res, {
        message: "Variant options fetched successfully",
        data,
        pagination,
      });
    } catch (err) {
      return fail(res, err, "Failed to fetch variant options");
    }
  },

  getVariantOptionById: async (req, res) => {
    try {
      const adminId = resolveAdminId(req);
      const data = await VariantOptionService.getVariantOptionByIdService(
        adminId,
        req.params.id,
      );
      return sendSuccess(res, {
        message: "Variant option fetched successfully",
        data,
      });
    } catch (err) {
      return fail(res, err, "Failed to fetch variant option");
    }
  },

  getVariantOptionsByType: async (req, res) => {
    try {
      const adminId = await resolveAdminIdForUser(req.user._id); // vendor or admin
      const { variantType, variantOptions } =
        await VariantOptionService.getVariantOptionsByTypeService(
          adminId,
          req.params.variantTypeId,
          req.query,
        );
      return sendSuccess(res, {
        message: "Variant options fetched successfully",
        data: { variantType, variantOptions },
      });
    } catch (err) {
      return fail(res, err, "Failed to fetch variant options by type");
    }
  },

  updateVariantOption: async (req, res) => {
    try {
      const adminId = resolveAdminId(req);
      const data = await VariantOptionService.updateVariantOptionService(
        adminId,
        req.params.id,
        req.body,
      );
      return sendSuccess(res, {
        message: "Variant option updated successfully",
        data,
      });
    } catch (err) {
      return fail(res, err, "Failed to update variant option");
    }
  },

  updateVariantOptionStatus: async (req, res) => {
    try {
      const adminId = resolveAdminId(req);
      const updated =
        await VariantOptionService.updateVariantOptionStatusService(
          adminId,
          req.params.id,
        );
      return sendSuccess(res, {
        message: `Variant option status updated to ${updated.status} successfully`,
        data: updated,
      });
    } catch (err) {
      return fail(res, err, "Failed to update variant option status");
    }
  },

  deleteVariantOption: async (req, res) => {
    try {
      const adminId = resolveAdminId(req);
      await VariantOptionService.deleteVariantOptionService(
        adminId,
        req.params.id,
      );
      return sendSuccess(res, {
        message: "Variant option deleted successfully",
        data: null,
      });
    } catch (err) {
      return fail(res, err, "Failed to delete variant option");
    }
  },
};

export default VariantOptionController;
