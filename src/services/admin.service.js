import bcrypt from "bcryptjs";
import User from "../models/user.model.js";
import Product from "../models/product.model.js";
import Order from "../models/order.model.js";
import Store from "../models/store.model.js";
import { mapUserStatus, parseUserStatus } from "../utils/user-status.js";
import { toObjectId } from "../utils/object-id.js";

const normalizeEmail = (value) => String(value).trim().toLowerCase();
const normalizeName = (value) => String(value).trim();
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const DEFAULT_COUNTRY_CODE = "+91";

const normalizeCountryCode = (value) => {
  const s = String(value ?? "").trim();
  if (!s) return DEFAULT_COUNTRY_CODE;
  return s.startsWith("+") ? s : `+${s}`;
};

const buildAdminResponse = (user) => ({
  _id: user._id,
  user_id: user.user_id,
  fullName: user.name,
  email: user.email,
  countryCode: user.countryCode || DEFAULT_COUNTRY_CODE,
  phone: user.phone || "",
  address: user.address || "",
  profilePicture: user.profilePicture || "",
  status: mapUserStatus(user.status),
});

export const AdminService = {
  //For Admin Routes
  getProfile: async ({ user_id }) => {
    const admin = await User.findOne({
      user_id: String(user_id).trim(),
      role: "SuperAdmin",
    })
      .select("user_id name email countryCode phone address profilePicture")
      .lean()
      .exec();

    if (!admin) {
      throw new Error("Admin not found");
    }

    return buildAdminResponse(admin);
  },

  updateProfile: async ({
    user_id,
    fullName,
    email,
    countryCode,
    phone,
    address,
    password,
    profilePicture,
  }) => {
    if (
      !fullName &&
      !email &&
      !phone &&
      countryCode === undefined &&
      address === undefined &&
      !password &&
      !profilePicture
    ) {
      throw new Error("At least one field is required to update");
    }

    const admin = await User.findOne({
      user_id: String(user_id).trim(),
      role: "SuperAdmin",
    }).exec();

    if (!admin) {
      throw new Error("Admin not found");
    }

    if (email) {
      const normalizedEmail = normalizeEmail(email);
      const duplicate = await User.findOne({
        email: normalizedEmail,
        user_id: { $ne: String(user_id).trim() },
      }).exec();

      if (duplicate) {
        throw new Error("Email already in use");
      }

      admin.email = normalizedEmail;
    }

    if (fullName) {
      admin.name = normalizeName(fullName);
    }

    if (phone !== undefined) {
      admin.phone = String(phone).trim();
    }

    if (address !== undefined) {
      admin.address = String(address).trim();
    }

    if (password) {
      admin.passwordHash = await bcrypt.hash(String(password), 10);
    }

    if (profilePicture) {
      admin.profilePicture = profilePicture;
    }

    if (countryCode !== undefined) {
      admin.countryCode = normalizeCountryCode(countryCode);
    }

    await admin.save();

    return buildAdminResponse(admin);
  },

  getDashboardData: async (admin_id) => {
    const adminId = toObjectId(admin_id, "admin_id");

    // This admin's stores: admin -> vendors -> stores
    const vendorIds = await User.find({
      admin_id: adminId,
      role: "Vendor",
    }).distinct("_id");
    const storeIds = await Store.find({
      vendor_id: { $in: vendorIds },
    }).distinct("_id");

    // aggregate does not auto-cast, but storeIds are already real ObjectIds
    const [totalUsers, totalProducts, totalOrders, earningResult] =
      await Promise.all([
        User.countDocuments({
          role: "User",
          "stores.store_id": { $in: storeIds },
        }),

        Product.countDocuments({ store_id: { $in: storeIds } }),
        Order.countDocuments({ store_id: { $in: storeIds } }),

        Order.aggregate([
          {
            $match: {
              store_id: { $in: storeIds },
              paymentReceived: 1,
              status: { $ne: "cancelled" },
            },
          },
          {
            $group: {
              _id: null,
              totalEarning: { $sum: "$grandTotal" },
            },
          },
        ]),
      ]);

    const totalEarning = earningResult[0]?.totalEarning || 0;

    return {
      totalUsers,
      totalProducts,
      totalOrders,
      totalEarning,
    };
  },

  // For Owner Routes (ADMIN MANAGEMENT)
  getAdmins: async ({ page = 1, limit = 10, search = "", status } = {}) => {
    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
    const skip = (parsedPage - 1) * parsedLimit;

    const filter = { role: "SuperAdmin" };

    if (search && String(search).trim()) {
      const regex = new RegExp(escapeRegex(String(search).trim()), "i");
      filter.$or = [{ name: regex }, { email: regex }];
    }

    if (
      status !== undefined &&
      status !== null &&
      String(status).trim() !== ""
    ) {
      filter.status = parseUserStatus(status);
    }

    const [admins, total] = await Promise.all([
      User.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parsedLimit)
        .select(
          "user_id name email countryCode phone address profilePicture status",
        )
        .lean()
        .exec(),
      User.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / parsedLimit);

    return {
      admins: admins.map(buildAdminResponse),
      pagination: {
        total,
        page: parsedPage,
        limit: parsedLimit,
        totalPages,
        hasNextPage: parsedPage < totalPages,
        hasPrevPage: parsedPage > 1,
      },
    };
  },

  getAdminById: async ({ user_id }) => {
    toObjectId(user_id);
    if (!user_id) throw new Error("user_id is required");

    const admin = await User.findOne({
      _id: user_id,
      role: "SuperAdmin",
    })
      .select(
        "user_id name email countryCode phone address profilePicture status",
      )
      .lean()
      .exec();

    if (!admin) throw new Error("Admin not found");
    return buildAdminResponse(admin);
  },

  createAdmin: async ({
    fullName,
    email,
    password,
    phone,
    countryCode,
    address,
    profilePicture,
    status,
  }) => {
    if (!fullName || !email || !password) {
      throw new Error("fullName, email, and password are required");
    }

    const normalizedEmail = normalizeEmail(email);

    const existing = await User.findOne({ email: normalizedEmail }).exec();
    if (existing) throw new Error("Email already in use");

    const passwordHash = await bcrypt.hash(String(password), 10);

    const admin = await User.create({
      name: normalizeName(fullName),
      email: normalizedEmail,
      passwordHash,
      phone: phone ? String(phone).trim() : "",
      countryCode: normalizeCountryCode(countryCode),
      address: address ? String(address).trim() : "",
      profilePicture: profilePicture || "",
      role: "SuperAdmin",
      status: parseUserStatus(status),
    });

    return buildAdminResponse(admin);
  },

  updateAdmin: async ({
    user_id,
    fullName,
    email,
    password,
    phone,
    countryCode,
    address,
    profilePicture,
    status,
  }) => {
    toObjectId(user_id);
    if (!user_id) throw new Error("user_id is required");

    if (
      !fullName &&
      !email &&
      !password &&
      !profilePicture &&
      phone === undefined &&
      countryCode === undefined &&
      address === undefined &&
      status === undefined
    ) {
      throw new Error("At least one field is required to update");
    }

    const admin = await User.findOne({
      _id: user_id,
      role: "SuperAdmin",
    }).exec();
    if (!admin) throw new Error("Admin not found");

    if (email) {
      const normalizedEmail = normalizeEmail(email);
      const duplicate = await User.findOne({
        email: normalizedEmail,
        _id: { $ne: user_id },
      }).exec();
      if (duplicate) throw new Error("Email already in use");
      admin.email = normalizedEmail;
    }

    if (fullName) admin.name = normalizeName(fullName);
    if (password) admin.passwordHash = await bcrypt.hash(String(password), 10);
    if (phone !== undefined) admin.phone = String(phone).trim();
    if (countryCode !== undefined)
      admin.countryCode = normalizeCountryCode(countryCode);
    if (address !== undefined) admin.address = String(address).trim();
    if (profilePicture) admin.profilePicture = profilePicture;
    if (status !== undefined) admin.status = parseUserStatus(status);

    await admin.save();
    return buildAdminResponse(admin);
  },

  toggleAdminStatus: async ({ user_id }) => {
    toObjectId(user_id);
    if (!user_id) throw new Error("user_id is required");

    const admin = await User.findOne({
      _id: user_id,
      role: "SuperAdmin",
    }).exec();
    if (!admin) throw new Error("Admin not found");

    admin.status = admin.status === 1 ? 0 : 1;

    await admin.save();
    return buildAdminResponse(admin);
  },

  deleteAdmin: async ({ user_id }) => {
    toObjectId(user_id);
    if (!user_id) throw new Error("user_id is required");

    const admin = await User.findOne({
      _id: user_id,
      role: "SuperAdmin",
    }).exec();
    if (!admin) throw new Error("Admin not found");

    await User.deleteOne({ _id: user_id });
    return { user_id };
  },
};

export default AdminService;
