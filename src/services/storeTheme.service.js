import mongoose from "mongoose";
import StoreTheme from "../models/storeTheme.model.js";
import Store from "../models/store.model.js";
import User from "../models/user.model.js";
import { paginateAggregate } from "./pagination.service.js";

const PROTECTED = [
  "_id",
  "admin_id",
  "store_id",
  "updated_by",
  "createdAt",
  "updatedAt",
];

const toId = (id, label = "ID") => {
  if (!mongoose.Types.ObjectId.isValid(id)) throw new Error(`Invalid ${label}`);
  return new mongoose.Types.ObjectId(id);
};

// Who is calling: admin (vendorId = null) or vendor
const getScope = async (user_id) => {
  const user = await User.findById(toId(user_id, "user ID"))
    .select("role admin_id")
    .lean();

  if (user?.role === "SuperAdmin") {
    return { userId: user._id, adminId: user._id, vendorId: null };
  }
  if (user?.role === "Vendor" && user.admin_id) {
    return { userId: user._id, adminId: user.admin_id, vendorId: user._id };
  }
  throw new Error("Not allowed to access themes");
};

const assertStoreAccess = async ({ adminId, vendorId }, storeId) => {
  const store = await Store.findById(storeId).select("vendor_id").lean();
  const allowed =
    store &&
    (vendorId
      ? store.vendor_id.equals(vendorId)
      : await User.exists({
          _id: store.vendor_id,
          role: "Vendor",
          admin_id: adminId,
        }));
  if (!allowed) throw new Error("Store not found");
};

const findTheme = async (scope, id, { write = false } = {}) => {
  const theme = await StoreTheme.findOne({
    _id: toId(id, "theme ID"),
    admin_id: scope.adminId,
  });
  if (!theme) throw new Error("Theme not found");

  if (theme.store_id) {
    await assertStoreAccess(scope, theme.store_id);
  } else if (write && scope.vendorId) {
    throw new Error("Only admin can change the default theme");
  }
  return theme;
};

// { colors: { primary: "#000000" } } -> [["colors.primary", "#000000"]]
const flatten = (obj, prefix = "") =>
  Object.entries(obj).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return value && typeof value === "object" && !Array.isArray(value)
      ? flatten(value, path)
      : [[path, value]];
  });

const applyChanges = (theme, payload = {}, files = {}) => {
  for (const [path, value] of flatten(payload)) {
    if (PROTECTED.includes(path)) continue;
    if (!StoreTheme.schema.path(path))
      throw new Error(`Unknown field: ${path}`);
    // Images come from file upload; the body can only clear them
    if (path.startsWith("branding.") && value !== "") {
      throw new Error(`Upload a file to change ${path}`);
    }
    theme.set(path, value);
  }

  for (const field of ["logo", "login_banner"]) {
    const file = files[field]?.[0];
    if (file)
      theme.set(`branding.${field}`, `/uploads/themes/${file.filename}`);
  }
};

export const StoreThemeService = {
  createTheme: async (user_id, body = {}, files) => {
    const scope = await getScope(user_id);
    const { store_id, ...payload } = body;

    let storeId = null;
    if (store_id) {
      storeId = toId(store_id, "store ID");
      await assertStoreAccess(scope, storeId);
    } else if (scope.vendorId) {
      throw new Error("Store ID is required");
    }

    const filter = { admin_id: scope.adminId, store_id: storeId };
    if (await StoreTheme.exists(filter)) {
      throw new Error("Theme already exists, please update it");
    }

    const theme = new StoreTheme({ ...filter, updated_by: scope.userId });
    applyChanges(theme, payload, files);
    return theme.save();
  },

  updateTheme: async (user_id, id, body, files) => {
    const scope = await getScope(user_id);
    const theme = await findTheme(scope, id, { write: true });
    applyChanges(theme, body, files);
    theme.updated_by = scope.userId;
    return theme.save();
  },

  getAllThemes: async (
    user_id,
    { page = 1, limit = 10, vendor_id, is_active } = {},
  ) => {
    const scope = await getScope(user_id);

    let vendorIds;
    if (scope.vendorId) {
      vendorIds = [scope.vendorId];
    } else {
      const filter = { role: "Vendor", admin_id: scope.adminId };
      if (vendor_id) filter._id = toId(vendor_id, "vendor ID");
      vendorIds = await User.distinct("_id", filter);
    }
    const storeIds = await Store.distinct("_id", {
      vendor_id: { $in: vendorIds },
    });

    const match = {
      admin_id: scope.adminId,
      store_id: { $in: [null, ...storeIds] },
    };
    if (is_active !== undefined) match.is_active = is_active === "true";

    return paginateAggregate(
      StoreTheme,
      [
        { $match: match },
        { $sort: { store_id: 1 } }, // default theme comes first
        {
          $lookup: {
            from: Store.collection.name,
            localField: "store_id",
            foreignField: "_id",
            as: "store",
          },
        },
        { $unwind: { path: "$store", preserveNullAndEmptyArrays: true } },
        {
          $project: {
            store_id: 1,
            store_name: "$store.store_name",
            vendor_id: "$store.vendor_id",
            is_default: { $eq: ["$store_id", null] },
            is_active: 1,
            branding: 1,
            colors: 1,
            updatedAt: 1,
          },
        },
      ],
      { page: Number(page), limit: Number(limit) },
    );
  },

  getThemeById: async (user_id, id) => {
    const scope = await getScope(user_id);
    const theme = await findTheme(scope, id);
    const resolved = await StoreTheme.resolveTheme({
      adminId: scope.adminId,
      storeId: theme.store_id,
    });
    return { theme, resolved };
  },

  toggleStatus: async (user_id, id) => {
    const scope = await getScope(user_id);
    const theme = await findTheme(scope, id, { write: true });
    theme.is_active = !theme.is_active;
    theme.updated_by = scope.userId;
    return theme.save();
  },

  deleteTheme: async (user_id, id) => {
    const scope = await getScope(user_id);
    const theme = await findTheme(scope, id, { write: true });
    await theme.deleteOne();
  },

  getAppTheme: async (store_id) => {
    const theme = await StoreTheme.resolveTheme({
      storeId: toId(store_id, "store ID"),
    });
    if (!theme) throw new Error("Store not found");
    return theme;
  },
};

export default StoreThemeService;
