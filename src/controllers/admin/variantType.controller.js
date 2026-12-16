import {
  resolveAdminId,
  resolveAdminIdForUser,
} from "../../helpers/admin-scope.helper.js";
import { sendError, sendSuccess } from "../../helpers/response.helper.js";
import { VariantTypeService } from "../../services/variantType.service.js";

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

export const VariantTypeController = {
  createVariantType: async (req, res) => {
    try {
      const adminId = resolveAdminId(req);
      const data = await VariantTypeService.createVariantTypeService(
        adminId,
        req.body,
      );
      return sendSuccess(res, {
        code: 201,
        message: "Variant type created successfully",
        data,
      });
    } catch (err) {
      return fail(res, err, "Failed to create variant type");
    }
  },

  getAllVariantTypes: async (req, res) => {
    try {
      const adminId = await resolveAdminIdForUser(req.user._id);
      const { data, pagination } =
        await VariantTypeService.getAllVariantTypesService(adminId, req.query);
      return sendSuccess(res, {
        message: "Variant types fetched successfully",
        data,
        pagination,
      });
    } catch (err) {
      return fail(res, err, "Failed to fetch variant types");
    }
  },

  getVariantTypeById: async (req, res) => {
    try {
      const adminId = resolveAdminId(req);
      const data = await VariantTypeService.getVariantTypeByIdService(
        adminId,
        req.params.id,
      );
      return sendSuccess(res, {
        code: 200,
        message: "Variant type fetched successfully",
        data,
      });
    } catch (err) {
      return fail(res, err, "Failed to fetch variant type");
    }
  },

  updateVariantType: async (req, res) => {
    try {
      const adminId = resolveAdminId(req);
      const data = await VariantTypeService.updateVariantTypeService(
        adminId,
        req.params.id,
        req.body,
      );
      return sendSuccess(res, {
        code: 200,
        message: "Variant type updated successfully",
        data,
      });
    } catch (err) {
      return fail(res, err, "Failed to update variant type");
    }
  },

  updateVariantTypeStatus: async (req, res) => {
    try {
      const adminId = resolveAdminId(req);
      const updated = await VariantTypeService.updateVariantTypeStatusService(
        adminId,
        req.params.id,
      );
      return sendSuccess(res, {
        code: 200,
        message: `Variant type status updated to ${updated.status} successfully`,
        data: updated,
      });
    } catch (err) {
      return fail(res, err, "Failed to update variant type status");
    }
  },

  deleteVariantType: async (req, res) => {
    try {
      const adminId = resolveAdminId(req);
      await VariantTypeService.deleteVariantTypeService(adminId, req.params.id);
      return sendSuccess(res, {
        code: 200,
        message: "Variant type deleted successfully",
        data: null,
      });
    } catch (err) {
      return fail(res, err, "Failed to delete variant type");
    }
  },
};

export default VariantTypeController;
