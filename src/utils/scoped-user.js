import User from "../models/user.model.js";
import { AppError } from "./AppError.js";
import { toObjectId } from "./object-id.js";

export const findScopedUser = async ({
  user_id,
  role,
  admin_id,
  lean = false,
  select = null,
  notFoundMessage,
}) => {
  const filter = {
    _id: toObjectId(user_id, "user_id"),
  };
  if (role) filter.role = role;
  if (admin_id) filter.admin_id = toObjectId(admin_id, "admin_id");

  let query = User.findOne(filter);
  if (select) query = query.select(select);
  if (lean) query = query.lean();

  const user = await query.exec();
  if (!user)
    throw new AppError(404, notFoundMessage || `${role || "User"} not found`);
  return user;
};

export const findScopedVendor = ({ user_id, admin_id, ...rest }) => {
  if (!admin_id) throw new AppError(400, "admin_id is required");
  return findScopedUser({
    user_id,
    role: "Vendor",
    admin_id,
    ...rest,
    notFoundMessage: "Vendor not found",
  });
};
