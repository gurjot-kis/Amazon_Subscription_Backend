import mongoose from "mongoose";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import Store from "../models/store.model.js";
import { paginateAggregate } from "./pagination.service.js";
import User from "../models/user.model.js";
import Address from "../models/address.model.js";
import { findScopedVendor } from "../utils/scoped-user.js";

const DEFAULT_COUNTRY_CODE = "+91";
const DEFAULT_DELIVERY_TIME = 30;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS_ROOT = path.join(__dirname, "../uploads");
const TEXT_FIELDS = [
  "store_name",
  "store_description",
  "email",
  "phone",
  "address",
  "country",
  "state",
  "city",
  "postal_code",
  "gst_number",
];

const VALID_DAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const clean = (v) => String(v ?? "").trim();
const toBool = (v) => v === true || v === "true";
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const assertObjectId = (id, label = "ID") => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new Error(`Invalid ${label}`);
  }
};

const normalizeCountryCode = (value) => {
  const s = String(value ?? "").trim();
  if (!s) return DEFAULT_COUNTRY_CODE;
  return s.startsWith("+") ? s : `+${s}`;
};

const isBlank = (v) => v === undefined || v === null || clean(v) === "";

const parseDeliveryTime = (value, { required = false } = {}) => {
  if (isBlank(value) || typeof value === "boolean") {
    if (required) {
      throw new Error("Delivery time is required");
    }
    return DEFAULT_DELIVERY_TIME;
  }

  const minutes = Number(value);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
    throw new Error(
      "Delivery time must be a whole number between 1 and 1440 minutes",
    );
  }

  return minutes;
};

const withStoreDefaults = (store) =>
  store
    ? {
        ...store,
        countryCode: store.countryCode || DEFAULT_COUNTRY_CODE,
        delivery_time: store.delivery_time ?? DEFAULT_DELIVERY_TIME,
      }
    : store;

// For aggregation pipelines
const STORE_DEFAULTS_STAGE = {
  $addFields: {
    countryCode: {
      $cond: [
        { $gt: [{ $strLenCP: { $ifNull: ["$countryCode", ""] } }, 0] },
        "$countryCode",
        DEFAULT_COUNTRY_CODE,
      ],
    },
    delivery_time: {
      $ifNull: ["$delivery_time", DEFAULT_DELIVERY_TIME],
    },
  },
};

const removeFile = (fileUrl) => {
  if (!fileUrl) return;
  const relative = fileUrl.replace(/^\/?uploads\//, "");
  const fullPath = path.resolve(UPLOADS_ROOT, relative);
  if (!fullPath.startsWith(UPLOADS_ROOT)) return;
  fs.unlink(fullPath, () => {});
};

const parseLocation = (latitude, longitude, { required = false } = {}) => {
  const hasLat = !isBlank(latitude);
  const hasLng = !isBlank(longitude);

  if (!hasLat && !hasLng) {
    if (required) throw new Error("Latitude and longitude are required");
    return null;
  }
  if (hasLat !== hasLng) {
    throw new Error("Both latitude and longitude are required");
  }

  const lat = Number(latitude);
  const lng = Number(longitude);

  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new Error("Latitude must be between -90 and 90");
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new Error("Longitude must be between -180 and 180");
  }

  return { type: "Point", coordinates: [lng, lat] };
};

const assertUniqueName = async (vendor_id, name, excludeId = null) => {
  const query = { vendor_id, store_name: name };
  if (excludeId) query._id = { $ne: excludeId };

  const existing = await Store.findOne(query)
    .collation({ locale: "en", strength: 2 })
    .select("_id")
    .lean();

  if (existing) {
    throw new Error("You already have a store with this name");
  }
};

const getOwnedStore = async (vendor_id, id) => {
  assertObjectId(id, "store ID");
  const store = await Store.findOne({ _id: id, vendor_id }).lean();
  if (!store) throw new Error("Store not found");
  return withStoreDefaults(store);
};

const normalizePagination = (page, limit) => ({
  page: Math.max(Number(page) || 1, 1),
  limit: Math.min(Math.max(Number(limit) || 10, 1), 100),
});

const parseTimings = (raw) => {
  // Accept either a JSON string (multipart) or a parsed array
  let arr;
  if (typeof raw === "string") {
    try {
      arr = JSON.parse(raw);
    } catch {
      throw new Error("timings must be valid JSON");
    }
  } else {
    arr = raw;
  }

  if (!Array.isArray(arr)) throw new Error("timings must be an array");

  const seen = new Set();
  return arr.map((entry, i) => {
    const day = String(entry.day ?? "")
      .toLowerCase()
      .trim();
    if (!VALID_DAYS.includes(day)) {
      throw new Error(
        `timings[${i}].day must be one of: ${VALID_DAYS.join(", ")}`,
      );
    }
    if (seen.has(day)) throw new Error(`Duplicate day in timings: ${day}`);
    seen.add(day);

    const is_closed = toBool(entry.is_closed);

    if (!is_closed) {
      const open_time = String(entry.open_time ?? "").trim();
      const close_time = String(entry.close_time ?? "").trim();

      if (!TIME_RE.test(open_time))
        throw new Error(`timings[${i}].open_time must be HH:MM (24h)`);
      if (!TIME_RE.test(close_time))
        throw new Error(`timings[${i}].close_time must be HH:MM (24h)`);
      if (open_time >= close_time)
        throw new Error(`timings[${i}]: close_time must be after open_time`);

      return { day, is_closed, open_time, close_time };
    }

    return { day, is_closed, open_time: "", close_time: "" };
  });
};

// All vendor ids that belong to this admin
const getAdminVendorIds = async (admin_id) => {
  assertObjectId(admin_id, "admin ID");
  return User.find({ admin_id, role: "Vendor", isDeleted: false }).distinct(
    "_id",
  );
};

// Throws "Store not found" if this store's vendor is not under this admin
const assertStoreBelongsToAdmin = async (admin_id, storeId) => {
  assertObjectId(storeId, "store ID");

  const store = await Store.findById(storeId).select("vendor_id").lean();
  if (!store) throw new Error("Store not found");

  try {
    await findScopedVendor({
      user_id: store.vendor_id,
      admin_id,
      lean: true,
      select: "_id",
    });
  } catch {
    throw new Error("Store not found");
  }
};

const paginate = (pipeline, { page, limit } = {}) =>
  paginateAggregate(Store, pipeline, normalizePagination(page, limit));

export const StoreService = {
  // ═════════════════════════ VENDOR ═════════════════════════

  createStore: async (vendor_id, body = {}, images = {}) => {
    const store_name = clean(body.store_name);
    if (!store_name) throw new Error("Store name is required");
    if (isBlank(body.address)) throw new Error("Address is required");

    const location = parseLocation(body.latitude, body.longitude, {
      required: true,
    });
    await assertUniqueName(vendor_id, store_name);

    const timings =
      body.timings !== undefined ? parseTimings(body.timings) : undefined;

    const storeCount = await Store.countDocuments({ vendor_id });
    const makeDefault = storeCount === 0 || toBool(body.is_default);

    const doc = { vendor_id, store_name, is_default: makeDefault };

    for (const field of TEXT_FIELDS) {
      if (field !== "store_name" && body[field] !== undefined) {
        doc[field] = clean(body[field]);
      }
    }
    doc.location = location;
    doc.countryCode = normalizeCountryCode(body.countryCode);
    doc.delivery_time = parseDeliveryTime(body.delivery_time);

    if (timings) doc.timings = timings;
    if (images.store_logo) doc.store_logo = images.store_logo;
    if (images.store_banner) doc.store_banner = images.store_banner;

    if (makeDefault) {
      await Store.updateMany(
        { vendor_id, is_default: true },
        { $set: { is_default: false } },
      );
    }
    const created = await Store.create(doc);
    return withStoreDefaults(created.toObject());
  },

  getMyStores: async (
    vendor_id,
    { page, limit, search = "", status = "", verification_status = "" } = {},
  ) => {
    const match = { vendor_id: new mongoose.Types.ObjectId(vendor_id) };
    if (search.trim()) {
      match.store_name = { $regex: escapeRegex(search.trim()), $options: "i" };
    }
    if (status) match.status = status;
    if (verification_status) match.verification_status = verification_status;

    return paginate(
      [
        { $match: match },
        { $sort: { is_default: -1, createdAt: -1 } },
        STORE_DEFAULTS_STAGE,
        { $limit: 1 },
      ],
      { page, limit },
    );
  },

  getMyStoreById: async (vendor_id, id) => getOwnedStore(vendor_id, id),

  updateStore: async (vendor_id, id, body = {}, images = {}) => {
    const store = await getOwnedStore(vendor_id, id);

    const $set = {};
    const $unset = {};
    const filesToDelete = [];

    // Text fields
    for (const field of TEXT_FIELDS) {
      if (body[field] === undefined) continue;
      const value = clean(body[field]);

      if ((field === "store_name" || field === "address") && !value) {
        throw new Error(
          `${field === "store_name" ? "Store name" : "Address"} cannot be empty`,
        );
      }
      if (field === "store_name" && value !== store.store_name) {
        await assertUniqueName(vendor_id, value, store._id);
      }
      $set[field] = value;
    }

    // Changing GST on a verified store requires re-verification
    if (
      $set.gst_number !== undefined &&
      $set.gst_number !== store.gst_number &&
      store.verification_status === "verified"
    ) {
      $set.verification_status = "pending";
      $set.verified_at = null;
    }

    if (body.latitude !== undefined || body.longitude !== undefined) {
      $set.location = parseLocation(body.latitude, body.longitude, {
        required: true,
      });
    }

    // Images: new upload replaces old; remove_* flags clear it
    if (images.store_logo) {
      $set.store_logo = images.store_logo;
      filesToDelete.push(store.store_logo);
    } else if (toBool(body.remove_logo)) {
      $set.store_logo = "";
      filesToDelete.push(store.store_logo);
    }

    if (images.store_banner) {
      $set.store_banner = images.store_banner;
      filesToDelete.push(store.store_banner);
    } else if (toBool(body.remove_banner)) {
      $set.store_banner = "";
      filesToDelete.push(store.store_banner);
    }

    if (body.timings !== undefined) {
      if (body.timings === null || body.timings === "") {
        $unset.timings = ""; // clear timings
      } else {
        $set.timings = parseTimings(body.timings);
      }
    }

    if (body.countryCode !== undefined) {
      $set.countryCode = normalizeCountryCode(body.countryCode);
    }

    if (body.delivery_time !== undefined) {
      $set.delivery_time = parseDeliveryTime(body.delivery_time, {
        required: true,
      });
    }

    // Default flag
    if (body.is_default !== undefined) {
      const wantsDefault = toBool(body.is_default);
      if (!wantsDefault && store.is_default) {
        throw new Error(
          "A default store cannot be unset. Make another store the default instead",
        );
      }
      if (wantsDefault && !store.is_default) {
        await Store.updateMany(
          { vendor_id, is_default: true },
          { $set: { is_default: false } },
        );
        $set.is_default = true;
      }
    }

    const update = {};
    if (Object.keys($set).length) update.$set = $set;
    if (Object.keys($unset).length) update.$unset = $unset;
    if (!Object.keys(update).length) return store;

    const updated = await Store.findOneAndUpdate(
      { _id: id, vendor_id },
      update,
      { new: true, runValidators: true },
    ).lean();

    // Delete replaced files only after the DB update succeeded
    filesToDelete.forEach(removeFile);
    return withStoreDefaults(updated);
  },

  setDefaultStore: async (vendor_id, id) => {
    const store = await getOwnedStore(vendor_id, id);

    if (store.status !== "active") {
      throw new Error("Only an active store can be the default");
    }
    if (store.is_default) return store;

    await Store.updateMany(
      { vendor_id, is_default: true },
      { $set: { is_default: false } },
    );
    const updatedStore = await Store.findByIdAndUpdate(
      id,
      { $set: { is_default: true } },
      { new: true },
    ).lean();
    return withStoreDefaults(updatedStore);
  },

  toggleStoreStatus: async (vendor_id, id) => {
    const store = await getOwnedStore(vendor_id, id);

    if (store.status === "suspended") {
      throw new Error("This store is suspended. Please contact support");
    }

    const status = store.status === "active" ? "inactive" : "active";
    const updatedStore = await Store.findByIdAndUpdate(
      id,
      { $set: { status } },
      { new: true },
    ).lean();
    return withStoreDefaults(updatedStore);
  },

  deleteStore: async (vendor_id, id) => {
    const store = await getOwnedStore(vendor_id, id);

    // TODO: block deletion if products/orders reference this store
    await Store.deleteOne({ _id: id, vendor_id });

    if (store.is_default) {
      const next = await Store.findOne({ vendor_id, status: "active" })
        .sort({ createdAt: 1 })
        .select("_id")
        .lean();
      if (next) {
        await Store.updateOne(
          { _id: next._id },
          { $set: { is_default: true } },
        );
      }
    }

    removeFile(store.store_logo);
    removeFile(store.store_banner);
  },

  getMyActiveStoresList: async (vendor_id) => {
    const store = await Store.findOne({ vendor_id, status: "active" })
      .select("_id store_name store_logo delivery_time")
      .sort({ is_default: -1, store_name: 1 })
      .collation({ locale: "en", strength: 2 })
      .lean();

    return store ? [withStoreDefaults(store)] : [];
  },

  // ═════════════════════════ ADMIN ═════════════════════════

  getAllStoresForAdmin: async (
    admin_id,
    {
      page,
      limit,
      search = "",
      status = "",
      verification_status = "",
      vendor_id = "",
    } = {},
  ) => {
    const vendorIds = await getAdminVendorIds(admin_id);
    const match = { vendor_id: { $in: vendorIds } };

    if (vendor_id) {
      assertObjectId(vendor_id, "vendor ID");
      if (!vendorIds.some((v) => v.equals(vendor_id)))
        throw new Error("Vendor not found");
      match.vendor_id = new mongoose.Types.ObjectId(vendor_id);
    }

    if (search.trim()) {
      match.store_name = { $regex: escapeRegex(search.trim()), $options: "i" };
    }
    if (status) match.status = status;
    if (verification_status) match.verification_status = verification_status;

    return paginate(
      [
        { $match: match },
        { $sort: { createdAt: -1 } },
        STORE_DEFAULTS_STAGE,
        {
          $lookup: {
            from: "users",
            localField: "vendor_id",
            foreignField: "_id",
            as: "vendor",
            pipeline: [
              {
                $project: {
                  name: 1,
                  email: 1,
                  countryCode: 1,
                  phone: 1,
                  profilePicture: 1,
                },
              },
              {
                $addFields: {
                  countryCode: {
                    $cond: [
                      {
                        $gt: [
                          { $strLenCP: { $ifNull: ["$countryCode", ""] } },
                          0,
                        ],
                      },
                      "$countryCode",
                      DEFAULT_COUNTRY_CODE,
                    ],
                  },
                },
              },
            ],
          },
        },
        { $unwind: { path: "$vendor", preserveNullAndEmptyArrays: true } },
      ],
      { page, limit },
    );
  },

  getVendorStoresForAdmin: async (admin_id, vendor_id) => {
    await findScopedVendor({
      user_id: vendor_id,
      admin_id,
      lean: true,
      select: "_id",
    });

    const stores = await Store.find({ vendor_id })
      .select("_id store_name store_logo delivery_time status")
      .sort({ is_default: -1, store_name: 1 })
      .collation({ locale: "en", strength: 2 })
      .lean();

    return stores.map(withStoreDefaults);
  },

  getStoreByIdForAdmin: async (admin_id, id) => {
    await assertStoreBelongsToAdmin(admin_id, id);
    const store = await Store.findById(id)
      .populate("vendor_id", "name email countryCode phone profilePicture")
      .lean();
    if (!store) throw new Error("Store not found");

    if (store.vendor_id) {
      store.vendor_id.countryCode =
        store.vendor_id.countryCode || DEFAULT_COUNTRY_CODE;
    }
    return withStoreDefaults(store);
  },

  updateVerificationStatus: async (
    admin_id,
    id,
    { verification_status, rejection_reason },
  ) => {
    await assertStoreBelongsToAdmin(admin_id, id);

    if (!["verified", "rejected", "pending"].includes(verification_status)) {
      throw new Error(
        "Verification status must be verified, rejected or pending",
      );
    }
    if (verification_status === "rejected" && isBlank(rejection_reason)) {
      throw new Error("Rejection reason is required");
    }

    const $set = {
      verification_status,
      verified_at: verification_status === "verified" ? new Date() : null,
      rejection_reason:
        verification_status === "rejected" ? clean(rejection_reason) : "",
    };

    const store = await Store.findByIdAndUpdate(
      id,
      { $set },
      { new: true, runValidators: true },
    ).lean();
    if (!store) throw new Error("Store not found");
    return withStoreDefaults(store);
  },

  updateStoreStatusByAdmin: async (admin_id, id, status) => {
    await assertStoreBelongsToAdmin(admin_id, id);
    if (!["active", "inactive", "suspended"].includes(status)) {
      throw new Error("Status must be active, inactive or suspended");
    }

    const store = await Store.findByIdAndUpdate(
      id,
      { $set: { status } },
      { new: true },
    ).lean();
    if (!store) throw new Error("Store not found");
    return withStoreDefaults(store);
  },

  // ═════════════════════════ PUBLIC / CUSTOMER ═════════════════════════

  getNearbyStores: async ({
    latitude,
    longitude,
    radius_km = 5,
    page,
    limit,
  }) => {
    const location = parseLocation(latitude, longitude, { required: true });

    const radius = Number(radius_km);
    if (!Number.isFinite(radius) || radius <= 0 || radius > 100) {
      throw new Error("Radius must be between 0 and 100 km");
    }

    return paginate(
      [
        {
          // Must be the first stage
          $geoNear: {
            near: location,
            distanceField: "distance_m",
            maxDistance: radius * 1000,
            spherical: true,
            query: { status: "active", verification_status: "verified" },
          },
        },
        {
          $project: {
            store_name: 1,
            store_description: 1,
            store_logo: 1,
            store_banner: 1,
            delivery_time: {
              $ifNull: ["$delivery_time", DEFAULT_DELIVERY_TIME],
            },
            address: 1,
            city: 1,
            state: 1,
            location: 1,
            distance_km: { $round: [{ $divide: ["$distance_m", 1000] }, 1] },
          },
        },
      ],
      { page, limit },
    );
  },

  setActiveStore: async (userId, storeId) => {
    assertObjectId(userId, "user ID");
    assertObjectId(storeId, "store ID");

    const user = await User.findById(userId).select("_id").lean();

    if (!user) {
      throw new Error("User not found");
    }

    const store = await Store.findOne({
      _id: storeId,
      status: "active",
      verification_status: "verified",
    })
      .select("_id store_name delivery_time")
      .lean();

    if (!store) {
      throw new Error("Store not found or is not available");
    }

    await User.updateOne(
      { _id: userId, role: "User", "stores.store_id": { $ne: store._id } },
      { $push: { stores: { store_id: store._id, joined_at: new Date() } } },
    );

    const updatedUser = await User.findByIdAndUpdate(
      userId,
      {
        $set: {
          active_store_id: store._id,
        },
      },
      {
        new: true,
        runValidators: true,
      },
    )
      .select("_id user_id name active_store_id")
      .populate(
        "active_store_id",
        "store_name store_logo address city delivery_time",
      )
      .lean();

    return updatedUser;
  },

  getStoreAndUserAddress: async (userId, storeId) => {
    assertObjectId(userId, "user ID");
    assertObjectId(storeId, "store ID");

    const store_details = await Store.findById(storeId)
      .select(
        "store_name store_description store_logo store_banner countryCode phone address state city location delivery_time",
      )
      .lean();

    if (!store_details) {
      throw new Error("Store not found");
    }

    const user_address = await Address.find({
      user_id: userId,
      isDefault: true,
    }).lean();

    const updated_user_address = user_address.map((address) => ({
      ...address,
      countryCode: address.countryCode || "+91",
    }));

    return {
      store_details: withStoreDefaults(store_details),
      user_address: updated_user_address,
    };
  },
};

export default StoreService;
