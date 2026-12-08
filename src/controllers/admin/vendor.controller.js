import { sendError, sendSuccess } from "../../helpers/response.helper.js";
import VendorService from "../../services/vendor.service.js";
import { resolveAdminId } from "../../helpers/admin-scope.helper.js";

export const VendorController = {
  getVendors: async (req, res) => {
    try {
      const admin_id = resolveAdminId(req, { required: true });
      const result = await VendorService.getVendors({
        ...req.query,
        admin_id,
      });
      return sendSuccess(res, {
        code: 200,
        message: "Vendors fetched successfully",
        data: result.vendors,
        pagination: result.pagination,
      });
    } catch (err) {
      return sendError(res, {
        code: err.message === "admin_id is required" ? 400 : 500,
        message: err.message || "Failed to fetch vendors",
      });
    }
  },

  getActiveVendors: async (req, res) => {
    try {
      const admin_id = resolveAdminId(req);
      const vendors = await VendorService.getActiveVendors({
        ...(admin_id ? { admin_id } : {}),
      });

      return sendSuccess(res, {
        message: "Active vendors fetched successfully",
        data: vendors,
      });
    } catch (error) {
      return sendError(res, {
        code: 500,
        message: error.message || "Failed to fetch vendors",
      });
    }
  },

  getVendorById: async (req, res) => {
    try {
      const admin_id = resolveAdminId(req);
      const vendor = await VendorService.getVendorById({
        user_id: req.params.id,
        ...(admin_id ? { admin_id } : {}),
      });
      return sendSuccess(res, {
        code: 200,
        message: "Vendor fetched successfully",
        data: vendor,
      });
    } catch (err) {
      return sendError(res, {
        code: err.message === "Vendor not found" ? 404 : 400,
        message: err.message,
      });
    }
  },

  addVendor: async (req, res) => {
    try {
      const admin_id = resolveAdminId(req, { required: true });
      const vendor = await VendorService.addVendor({
        ...req.body,
        admin_id,
      });

      return sendSuccess(res, {
        code: 201,
        message: "Vendor added successfully",
        data: vendor,
      });
    } catch (err) {
      return sendError(res, {
        code: 400,
        message: err.message,
      });
    }
  },

  updateVendor: async (req, res) => {
    try {
      const admin_id = resolveAdminId(req);
      const vendor = await VendorService.updateVendor({
        user_id: req.params.id,
        ...req.body,
        ...(admin_id ? { admin_id } : {}),
      });
      return sendSuccess(res, {
        code: 200,
        message: "Vendor updated successfully",
        data: vendor,
      });
    } catch (err) {
      return sendError(res, {
        code: err.message === "Vendor not found" ? 404 : 400,
        message: err.message,
      });
    }
  },

  updateVendorStatus: async (req, res) => {
    try {
      const admin_id = resolveAdminId(req);
      const vendor = await VendorService.updateVendorStatus({
        user_id: req.params.id,
        ...(admin_id ? { admin_id } : {}),
      });
      return sendSuccess(res, {
        code: 200,
        message: "Vendor status updated successfully",
        data: vendor,
      });
    } catch (err) {
      return sendError(res, {
        code: err.message === "Vendor not found" ? 404 : 400,
        message: err.message,
      });
    }
  },

  updateVendorVerification: async (req, res) => {
    try {
      const admin_id = resolveAdminId(req);
      const vendor = await VendorService.updateVendorVerification({
        user_id: req.params.id,
        ...(admin_id ? { admin_id } : {}),
      });
      return sendSuccess(res, {
        code: 200,
        message: "Vendor verification status updated successfully",
        data: vendor,
      });
    } catch (err) {
      return sendError(res, {
        code: err.message === "Vendor not found" ? 404 : 400,
        message: err.message,
      });
    }
  },

  deleteVendor: async (req, res) => {
    try {
      const admin_id = resolveAdminId(req);
      const result = await VendorService.deleteVendor({
        user_id: req.params.id,
        ...(admin_id ? { admin_id } : {}),
      });
      return sendSuccess(res, {
        code: 200,
        message: "Vendor deleted successfully",
        data: result,
      });
    } catch (err) {
      return sendError(res, {
        code: err.message === "Vendor not found" ? 404 : 400,
        message: err.message,
      });
    }
  },
};

export default VendorController;
