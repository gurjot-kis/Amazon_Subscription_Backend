import { sendError, sendSuccess } from "../../helpers/response.helper.js";
import AdminService from "../../services/admin.service.js";

const handleAdminError = (res, err, fallback) => {
  const message = err?.message || fallback;

  if (message === "Admin not found")
    return sendError(res, {
      code: 404,
      message: message,
    });

  if (message === "Email already in use")
    return sendError(res, {
      code: 409,
      message: message,
    });
  return sendError(res, {
    code: 400,
    message: message,
  });
};

export const AdminController = {
  getAdmins: async (req, res) => {
    try {
      const { page, limit, search, status } = req.query;
      const data = await AdminService.getAdmins({
        page,
        limit,
        search,
        status,
      });
      return sendSuccess(res, {
        message: "Admins fetched successfully",
        data,
      });
    } catch (err) {
      return handleAdminError(res, err, "Unable to fetch admins");
    }
  },

  getAdminById: async (req, res) => {
    try {
      const data = await AdminService.getAdminById({
        user_id: req.params._id,
      });

      return sendSuccess(res, {
        message: "Admin fetched successfully",
        data,
      });
    } catch (err) {
      return handleAdminError(res, err, "Unable to fetch admin");
    }
  },

  createAdmin: async (req, res) => {
    try {
      const { fullName, email, password, phone, countryCode, address, status } =
        req.body || {};
      const profilePicture = req.file
        ? `/uploads/admin/${req.file.filename}`
        : undefined;

      const data = await AdminService.createAdmin({
        fullName,
        email,
        password,
        phone,
        countryCode,
        address,
        profilePicture,
        status,
      });

      return sendSuccess(res, {
        message: "Admin created successfully",
        data,
      });
    } catch (err) {
      return handleAdminError(res, err, "Admin creation failed");
    }
  },

  updateAdmin: async (req, res) => {
    try {
      const { fullName, email, password, phone, countryCode, address, status } =
        req.body || {};
      const profilePicture = req.file
        ? `/uploads/admin/${req.file.filename}`
        : undefined;

      const data = await AdminService.updateAdmin({
        user_id: req.params._id,
        fullName,
        email,
        password,
        phone,
        countryCode,
        address,
        profilePicture,
        status,
      });

      return sendSuccess(res, {
        message: "Admin updated successfully",
        data,
      });
    } catch (err) {
      return handleAdminError(res, err, "Admin update failed");
    }
  },

  toggleAdminStatus: async (req, res) => {
    try {
      const data = await AdminService.toggleAdminStatus({
        user_id: req.params._id,
      });

      return sendSuccess(res, {
        message: "Admin status updated successfully",
        data,
      });
    } catch (err) {
      return handleAdminError(res, err, "Status update failed");
    }
  },

  deleteAdmin: async (req, res) => {
    try {
      const data = await AdminService.deleteAdmin({
        user_id: req.params._id,
      });

      return sendSuccess(res, {
        message: "Admin deleted successfully",
        data,
      });
    } catch (err) {
      return handleAdminError(res, err, "Admin deletion failed");
    }
  },
};

export default AdminController;
