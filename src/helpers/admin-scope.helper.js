import User from "../models/user.model.js";
import { toObjectId } from "../utils/object-id.js";

export const resolveAdminId = (req, { required = false } = {}) => {
  const adminId = req.user?._id || req.body?.admin_id || req.query?.admin_id;
  if (!adminId && required) {
    throw new Error("admin_id is required");
  }
  return adminId;
};

export const resolveAdminScope = async ({
  admin_id,
  required = false,
} = {}) => {
  if (!admin_id) {
    if (required) throw new Error("admin_id is required");
    return { adminObjectId: null, adminUser: null };
  }

  const adminObjectId = toObjectId(admin_id);
  const adminUser = await User.findById(adminObjectId)
    .select("_id name")
    .lean()
    .exec();

  if (!adminUser) {
    throw new Error("Admin not found");
  }

  return { adminObjectId, adminUser };
};
