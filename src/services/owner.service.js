import bcrypt from "bcrypt";
import User from "../models/user.model.js";
import { mapUserStatus } from "../utils/user-status.js";

const DEFAULT_COUNTRY_CODE = "+91";

const buildOwnerProfileResponse = (owner) => ({
  _id: owner._id,
  fullName: owner.name,
  email: owner.email,
  countryCode: owner.countryCode || DEFAULT_COUNTRY_CODE,
  phone: owner.phone || "",
  address: owner.address || "",
  profilePicture: owner.profilePicture || "",
});

const buildOwnerResponse = (owner) => ({
  _id: owner._id,
  fullName: owner.name,
  email: owner.email,
  countryCode: owner.countryCode || DEFAULT_COUNTRY_CODE,
  phone: owner.phone || "",
  address: owner.address || "",
  profilePicture: owner.profilePicture || "",
  status: mapUserStatus(owner.status),
  isVendorVerified: !!owner.isVendorVerified,
  createdAt: owner.createdAt,
});

const normalizeEmail = (value) => String(value).trim().toLowerCase();
const normalizeName = (value) => String(value).trim();

const normalizeCountryCode = (value) => {
  const s = String(value ?? "").trim();
  if (!s) return DEFAULT_COUNTRY_CODE;
  return s.startsWith("+") ? s : `+${s}`;
};

export const OwnerService = {
  getProfile: async ({ user_id }) => {
    const owner = await User.findOne({
      _id: String(user_id).trim(),
      role: "Owner",
    })
      .select("_id name email countryCode phone address profilePicture")
      .lean()
      .exec();

    if (!owner) {
      throw new Error("Owner not found");
    }

    return buildOwnerProfileResponse(owner);
  },

  updateProfile: async ({
    user_id,
    name,
    email,
    phone,
    countryCode,
    address,
    gst,
    code,
    password,
    profilePicture,
  }) => {
    if (
      !name &&
      !email &&
      countryCode === undefined &&
      phone === undefined &&
      address === undefined &&
      gst === undefined &&
      !password &&
      !profilePicture
    ) {
      throw new Error("At least one field is required to update");
    }

    console.log("name", name);

    const owner = await User.findOne({
      user_id: String(user_id).trim(),
      role: "Owner",
    }).exec();

    if (!owner) {
      throw new Error("Owner not found");
    }

    // Email
    if (email) {
      const normalizedEmail = normalizeEmail(email);

      const duplicate = await User.findOne({
        email: normalizedEmail,
        user_id: {
          $ne: String(user_id).trim(),
        },
      }).exec();

      if (duplicate) {
        throw new Error("Email already in use");
      }

      owner.email = normalizedEmail;
    }

    // Name
    if (name) {
      owner.name = normalizeName(name);
    }

    // Phone
    if (phone !== undefined) {
      owner.phone = String(phone).trim();
    }

    // Address
    if (address !== undefined) {
      owner.address = String(address).trim();
    }

    // GST
    if (gst !== undefined) {
      owner.gst_number = String(gst).trim();
    }

    if (code !== undefined) {
      owner.code = String(code).trim();
    }

    // Password - only update when provided
    if (password) {
      owner.passwordHash = await bcrypt.hash(String(password), 10);
    }

    // Profile picture
    if (profilePicture) {
      owner.profilePicture = profilePicture;
    }

    if (countryCode !== undefined) {
      owner.countryCode = normalizeCountryCode(countryCode);
    }

    await owner.save();

    return buildOwnerResponse(owner);
  },

  getOwnerDashboardData: async () => {
    const now = new Date();
    const adminFilter = { role: "SuperAdmin", isDeleted: { $ne: true } };

    const [totalAdmins, subscribedAdmins] = await Promise.all([
      User.countDocuments(adminFilter),
      User.countDocuments({
        ...adminFilter,
        isSubscribed: true,
        subscriptionExpiresAt: { $gt: now },
      }),
    ]);

    return {
      totalAdmins,
      subscribedAdmins,
      unsubscribedAdmins: totalAdmins - subscribedAdmins,
    };
  },
};

export default OwnerService;
