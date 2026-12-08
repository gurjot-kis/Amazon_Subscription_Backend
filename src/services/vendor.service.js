import bcrypt from "bcrypt";
import User from "../models/user.model.js";
import { mapUserStatus, parseUserStatus } from "../utils/user-status.js";
import validateObjectId from "../utils/validate-object-id.js";
import { toObjectId } from "../utils/object-id.js";
import sendEmail from "../utils/email.js";
import { resolveAdminScope } from "../helpers/admin-scope.helper.js";
import { findScopedVendor } from "../utils/scoped-user.js";

const DEFAULT_COUNTRY_CODE = "+91";

const normalizeName = (value) => String(value).trim();
const normalizeEmail = (value) => String(value).trim().toLowerCase();

const normalizeCountryCode = (value) => {
  const s = String(value ?? "").trim();
  if (!s) return DEFAULT_COUNTRY_CODE;
  return s.startsWith("+") ? s : `+${s}`;
};

const escapeHtml = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );

const getSuperAdminEmails = async () => {
  const admins = await User.find({ role: "SuperAdmin" })
    .select("email")
    .lean()
    .exec();
  const emails = admins.map((a) => a.email).filter(Boolean);
  if (process.env.SUPERADMIN_EMAIL) emails.push(process.env.SUPERADMIN_EMAIL);
  return [...new Set(emails)];
};

const sendVendorRegisteredEmail = async ({
  vendor,
  plainPassword,
  addedBy,
}) => {
  try {
    const bcc = await getSuperAdminEmails();
    const name = escapeHtml(vendor.name);
    const email = escapeHtml(vendor.email);
    const phone = vendor.phone
      ? `${escapeHtml(vendor.countryCode || DEFAULT_COUNTRY_CODE)} ${escapeHtml(vendor.phone)}`
      : "-";
    const addedByText = addedBy?.name ? addedBy.name : null;
    const addedByHtml = addedByText ? escapeHtml(addedByText) : null;

    await sendEmail({
      to: vendor.email,
      bcc,
      subject: "Vendor account created",
      text:
        `Hello ${vendor.name},\n\n` +
        `Your vendor account has been created by the administrator.\n\n` +
        `Email: ${vendor.email}\nPassword: ${plainPassword}\n` +
        (addedByText ? `Added By: ${addedByText}\n\n` : `\n`) +
        `Please log in and change your password.`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:560px">
          <h2>Welcome, ${name}</h2>
          <p>Your vendor account has been created by the administrator.</p>
          <table cellpadding="6">
            <tr><td><b>Email</b></td><td>${email}</td></tr>
            <tr><td><b>Phone</b></td><td>${phone}</td></tr>
            <tr><td><b>Password</b></td><td>${escapeHtml(plainPassword)}</td></tr>
            ${addedByHtml ? `<tr><td><b>Added By</b></td><td>${addedByHtml}</td></tr>` : ""}
          </table>
          <p>Please log in and change your password immediately.</p>
        </div>`,
    });
  } catch (err) {
    console.error("Vendor registration email failed:", err.message);
  }
};

const buildVendorResponse = (v) => ({
  _id: v._id,
  admin_id: v.admin_id || null,
  fullName: v.name,
  email: v.email,
  countryCode: v.countryCode || DEFAULT_COUNTRY_CODE,
  phone: v.phone || "",
  address: v.address || "",
  profilePicture: v.profilePicture || "",
  status: mapUserStatus(v.status),
  isVendorVerified: !!v.isVendorVerified,
  createdAt: v.createdAt,
});

const buildVendorProfileResponse = (vendor) => ({
  _id: vendor._id,
  fullName: vendor.name,
  email: vendor.email,
  countryCode: vendor.countryCode || DEFAULT_COUNTRY_CODE,
  phone: vendor.phone || "",
  address: vendor.address || "",
  profilePicture: vendor.profilePicture || "",
});

export const VendorService = {
  getVendors: async ({
    page = 1,
    limit = 10,
    search = "",
    status,
    category,
    isVendorVerified,
    admin_id,
    sortBy = "createdAt",
    sortOrder = "desc",
  } = {}) => {
    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
    const skip = (parsedPage - 1) * parsedLimit;

    const { adminObjectId } = await resolveAdminScope({
      admin_id,
      required: true,
    });

    const filter = {
      role: "Vendor",
      admin_id: adminObjectId,
    };

    if (search && String(search).trim()) {
      const regex = new RegExp(String(search).trim(), "i");
      filter.$or = [{ name: regex }, { email: regex }];
    }

    if (
      status !== undefined &&
      status !== null &&
      String(status).trim() !== ""
    ) {
      filter.status = parseUserStatus(status);
    }

    if (category) {
      filter.vendorCategories = category;
    }

    if (
      isVendorVerified !== undefined &&
      String(isVendorVerified).trim() !== ""
    ) {
      filter.isVendorVerified = String(isVendorVerified) === "true";
    }

    const allowedSortFields = ["createdAt", "name", "email", "status"];
    const sortField = allowedSortFields.includes(sortBy) ? sortBy : "createdAt";
    const sortDir = sortOrder === "asc" ? 1 : -1;

    const [vendors, total] = await Promise.all([
      User.aggregate([
        { $match: filter },
        { $sort: { [sortField]: sortDir } },
        { $skip: skip },
        { $limit: parsedLimit },
        {
          $project: {
            passwordHash: 0,
            resetOtp: 0,
            resetOtpExpiry: 0,
            resetToken: 0,
            resetTokenExpiry: 0,
            loginTwilioOtp: 0,
            loginTwilioOtpExpiry: 0,
          },
        },
      ]),
      User.countDocuments(filter),
    ]);

    return {
      vendors: vendors.map(buildVendorResponse),
      pagination: {
        total,
        page: parsedPage,
        limit: parsedLimit,
        totalPages: Math.ceil(total / parsedLimit),
        hasNextPage: parsedPage < Math.ceil(total / parsedLimit),
        hasPrevPage: parsedPage > 1,
      },
    };
  },

  getVendorById: async ({ user_id, admin_id }) => {
    const vendor = await findScopedVendor({
      user_id,
      admin_id,
      lean: true,
      select: "user_id name email countryCode phone address admin_id createdAt",
    });

    return {
      _id: vendor._id,
      admin_id: vendor.admin_id || null,
      fullName: vendor.name,
      email: vendor.email,
      countryCode: vendor.countryCode || DEFAULT_COUNTRY_CODE,
      phone: vendor.phone,
      address: vendor.address,
      createdAt: vendor.createdAt,
    };
  },

  addVendor: async ({
    fullName,
    email,
    password,
    countryCode,
    phone,
    address,
    admin_id,
  }) => {
    if (!fullName || !email || !password) {
      throw new Error("fullName, email, and password are required");
    }

    const normalizedEmail = normalizeEmail(email);
    const existing = await User.findOne({ email: normalizedEmail }).exec();
    if (existing) throw new Error("User already exists with this email");

    const { adminObjectId, adminUser } = await resolveAdminScope({
      admin_id,
      required: true,
    });

    const passwordHash = await bcrypt.hash(String(password), 10);

    const vendor = await User.create({
      name: normalizeName(fullName),
      email: normalizedEmail,
      countryCode: normalizeCountryCode(countryCode),
      phone: phone ? String(phone).trim() : "",
      address: address ? String(address).trim() : "",
      role: "Vendor",
      admin_id: adminObjectId,
      passwordHash,
      isVendorVerified: false,
    });

    sendVendorRegisteredEmail({
      vendor,
      plainPassword: String(password),
      addedBy: adminUser ? { _id: adminUser._id, name: adminUser.name } : null,
    });

    return buildVendorResponse(vendor);
  },

  updateVendor: async ({
    user_id,
    fullName,
    email,
    password,
    countryCode,
    phone,
    address,
    admin_id,
  }) => {
    validateObjectId(user_id);
    if (!fullName || !email) throw new Error("fullName and email are required");

    const vendor = await findScopedVendor({ user_id, admin_id });

    const normalizedEmail = normalizeEmail(email);
    const duplicate = await User.findOne({
      email: normalizedEmail,
      _id: { $ne: vendor._id },
    }).exec();
    if (duplicate) throw new Error("Email already in use");

    vendor.name = normalizeName(fullName);
    vendor.email = normalizedEmail;

    if (password) vendor.passwordHash = await bcrypt.hash(String(password), 10);
    if (countryCode !== undefined)
      vendor.countryCode = normalizeCountryCode(countryCode);
    if (phone !== undefined) vendor.phone = String(phone).trim();
    if (address !== undefined) vendor.address = String(address).trim();

    await vendor.save();
    return buildVendorResponse(vendor);
  },

  updateVendorStatus: async ({ user_id, admin_id }) => {
    const vendor = await findScopedVendor({ user_id, admin_id });
    vendor.status = Number(vendor.status) === 0 ? 1 : 0;
    await vendor.save();
    return buildVendorResponse(vendor);
  },

  updateVendorVerification: async ({ user_id, admin_id }) => {
    const vendor = await findScopedVendor({ user_id, admin_id });
    vendor.isVendorVerified = !vendor.isVendorVerified;
    await vendor.save();
    return buildVendorResponse(vendor);
  },

  deleteVendor: async ({ user_id, admin_id }) => {
    const vendor = await findScopedVendor({ user_id, admin_id });
    await User.deleteOne({ _id: vendor._id });
    return { _id: vendor._id };
  },

  getActiveVendors: async ({ admin_id } = {}) => {
    const filter = {
      role: "Vendor",
      status: 1,
    };

    if (admin_id) {
      filter.admin_id = toObjectId(admin_id);
    }

    return User.find(filter).select("_id name").sort({ name: 1 }).lean().exec();
  },

  getProfile: async ({ user_id }) => {
    const vendor = await User.findOne({
      _id: String(user_id).trim(),
      role: "Vendor",
    })
      .select("_id name email countryCode phone address profilePicture")
      .lean()
      .exec();

    if (!vendor) {
      throw new Error("Vendor not found");
    }

    return buildVendorProfileResponse(vendor);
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

    const vendor = await User.findOne({
      user_id: String(user_id).trim(),
      role: "Vendor",
    }).exec();

    if (!vendor) {
      throw new Error("Vendor not found");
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

      vendor.email = normalizedEmail;
    }

    // Name
    if (name) {
      vendor.name = normalizeName(name);
    }

    // Phone
    if (phone !== undefined) {
      vendor.phone = String(phone).trim();
    }

    // Address
    if (address !== undefined) {
      vendor.address = String(address).trim();
    }

    // GST
    if (gst !== undefined) {
      vendor.gst_number = String(gst).trim();
    }

    if (code !== undefined) {
      vendor.code = String(code).trim();
    }

    // Password - only update when provided
    if (password) {
      vendor.passwordHash = await bcrypt.hash(String(password), 10);
    }

    // Profile picture
    if (profilePicture) {
      vendor.profilePicture = profilePicture;
    }

    if (countryCode !== undefined) {
      vendor.countryCode = normalizeCountryCode(countryCode);
    }

    await vendor.save();

    return buildVendorResponse(vendor);
  },
};

export default VendorService;
