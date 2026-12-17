import mongoose from "mongoose";
import WalletSettings from "../models/walletSettings.model.js";
import { paginateAggregate } from "./pagination.service.js";
import { toObjectId } from "../utils/object-id.js";

const ALLOWED_FIELDS = [
  "enabled",
  "min_topup",
  "max_topup",
  "max_balance",
  "quick_topup_amounts",
];

const pickFields = (payload = {}) => {
  const out = {};
  for (const f of ALLOWED_FIELDS) {
    if (payload[f] !== undefined) out[f] = payload[f];
  }
  return out;
};

const ownedFilter = (admin_id, id) => ({
  _id: toObjectId(id, "wallet settings ID"),
  admin_id: toObjectId(admin_id, "admin_id"),
});

const notFound = () => new AppError(404, "Wallet settings not found");

const validateAmounts = (data) => {
  const min = data.min_topup;
  const max = data.max_topup;

  if (min !== undefined && max !== undefined && min > max) {
    throw new AppError(
      400,
      "Minimum top-up amount cannot be greater than maximum top-up amount",
    );
  }

  if (
    data.quick_topup_amounts &&
    data.quick_topup_amounts.some(
      (amount) =>
        !Number.isInteger(amount) ||
        amount < (min ?? 100) ||
        amount > (max ?? 1000000),
    )
  ) {
    throw new AppError(
      400,
      "Quick top-up amounts must be integers within the allowed top-up range",
    );
  }
};

const rethrowDuplicate = (err) => {
  if (err?.code === 11000) {
    throw new AppError(
      409,
      "Another setting was set as default at the same time. Please try again",
    );
  }
  throw err;
};

export const WalletSettingsService = {
  getWalletSettings: async (admin_id) => {
    const adminId = toObjectId(admin_id);
    const filter = { admin_id: adminId, is_default: true };

    try {
      return await WalletSettings.findOneAndUpdate(
        filter,
        { $setOnInsert: { key: "default" } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      )
        .lean()
        .exec();
    } catch (error) {
      if (err?.code === 11000) {
        return WalletSettings.findOne({ key: "default" }).lean().exec();
      }
      throw err;
    }
  },

  //Admin panel functions
  createWalletSettings: async (admin_id, payload) => {
    const adminId = toObjectId(admin_id, "admin_id");
    const fields = pickFields(payload);
    validateAmounts(payload);

    const hasDefault = await WalletSettings.exists({
      admin_id: adminId,
      is_default: true,
    });

    try {
      const settings = await WalletSettings.create({
        ...fields,
        admin_id: adminId,
        is_default: !hasDefault,
      });
      return settings.toObject();
    } catch (err) {
      return rethrowDuplicate(err);
    }
  },

  getAllWalletSettings: async (admin_id, { page = 1, limit = 10 } = {}) => {
    const pipeline = [
      { $match: { admin_id: toObjectId(admin_id, "admin_id") } },
      { $sort: { is_default: -1, createdAt: -1 } },
    ];

    return await paginateAggregate(WalletSettings, pipeline, {
      page: Math.max(1, Number(page) || 1),
      limit: Math.max(1, Math.min(100, Number(limit) || 10)),
    });
  },

  getWalletSettingsById: async (admin_id, id) => {
    const settings = await WalletSettings.findOne(ownedFilter(admin_id, id))
      .lean()
      .exec();
    if (!settings) throw notFound();
    return settings;
  },

  updateWalletSettings: async (admin_id, id, payload = {}) => {
    const filter = ownedFilter(admin_id, id);
    const updateData = pickFields(payload);

    if (!Object.keys(updateData).length) {
      throw new AppError(400, "No valid fields provided for update");
    }

    const existing = await WalletSettings.findOne(filter).lean().exec();
    if (!existing) throw notFound();

    validateAmounts({
      min_topup: updateData.min_topup ?? existing.min_topup,
      max_topup: updateData.max_topup ?? existing.max_topup,
      quick_topup_amounts:
        updateData.quick_topup_amounts ?? existing.quick_topup_amounts,
    });

    return WalletSettings.findOneAndUpdate(
      filter,
      { $set: updateData },
      { new: true, runValidators: true },
    )
      .lean()
      .exec();
  },

  deleteWalletSettings: async (admin_id, id) => {
    const filter = ownedFilter(admin_id, id);
    const settings = await WalletSettings.findOne(filter).lean().exec();
    if (!settings) throw notFound();

    if (settings.is_default) {
      throw new AppError(
        400,
        "Default wallet settings cannot be deleted. Set another configuration as default first.",
      );
    }

    await WalletSettings.deleteOne(filter);
    return true;
  },

  setDefaultWalletSettings: async (admin_id, id) => {
    const filter = ownedFilter(admin_id, id);
    const settings = await WalletSettings.findOne(filter).lean().exec();
    if (!settings) throw notFound();
    if (settings.is_default) return settings;

    // Unset the current default first, then set the new one
    // (the unique index allows only one default per admin)
    await WalletSettings.updateMany(
      { admin_id: filter.admin_id, is_default: true },
      { $set: { is_default: false } },
    );

    try {
      return await WalletSettings.findOneAndUpdate(
        filter,
        { $set: { is_default: true } },
        { new: true, runValidators: true },
      )
        .lean()
        .exec();
    } catch (err) {
      return rethrowDuplicate(err);
    }
  },

  toggleWalletSettingsStatus: async (admin_id, id) => {
    const settings = await WalletSettings.findOne(ownedFilter(admin_id, id));
    if (!settings) throw notFound();

    settings.enabled = !settings.enabled;
    await settings.save();
    return settings.toObject();
  },
};

export default WalletSettingsService;
