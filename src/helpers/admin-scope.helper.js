import User from "../models/user.model.js";
import Store from "../models/store.model.js";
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

export const resolveAdminIdForUser = async (user_id) => {
  const user = await User.findById(toObjectId(user_id, "user_id"))
    .select("role admin_id")
    .lean()
    .exec();
  if (!user) throw new AppError(404, "User not found");

  if (user.role === "Vendor") {
    if (!user.admin_id) {
      throw new AppError(400, "No admin is linked to this account");
    }
    return user.admin_id;
  }
  return user._id;
};

export const resolveAdminIdForStore = async (store_id) => {
  const store = await Store.findById(toObjectId(store_id, "store_id"))
    .select("vendor_id")
    .lean()
    .exec();
  if (!store) throw new AppError(404, "Store not found");

  const vendor = await User.findById(store.vendor_id)
    .select("admin_id")
    .lean()
    .exec();
  if (!vendor?.admin_id) throw new AppError(404, "Store is not available");

  return vendor.admin_id;
};

export const resolveAdminIdForCustomer = async (user_id) => {
  const user = await User.findById(toObjectId(user_id, "user_id"))
    .select("active_store_id")
    .lean()
    .exec();
  if (!user) throw new AppError(404, "User not found");
  if (!user.active_store_id) {
    throw new AppError(400, "Please select a store first");
  }
  return resolveAdminIdForStore(user.active_store_id);
};
