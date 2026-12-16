import mongoose from "mongoose";
import CartSettings from "../models/cart-settings.model.js";
import { AppError } from "../utils/AppError.js";
import { toObjectId } from "../utils/object-id.js";
import { paginateAggregate, parsePagination } from "./pagination.service.js";

const { Types } = mongoose;

const createError = (message, statusCode = 400) =>
  new AppError(statusCode, message);

const normalizeId = (value) =>
  String(value || "")
    .trim()
    .replace(/^:/, "");

const parseNonNegativeNumber = (
  value,
  fieldName,
  { required = false } = {},
) => {
  if (value === undefined || value === null || value === "") {
    if (required) throw createError(`${fieldName} is required`, 400);
    return undefined;
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) {
    throw createError(
      `${fieldName} must be a number greater than or equal to 0`,
      400,
    );
  }
  return n;
};

const VALID_STATUSES = ["active", "inactive"];

const parseStatus = (value) => {
  if (value === undefined || value === null || value === "") return undefined;
  const s = String(value).trim().toLowerCase();
  if (!VALID_STATUSES.includes(s)) {
    throw createError(
      `status must be one of: ${VALID_STATUSES.join(", ")}`,
      400,
    );
  }
  return s;
};

const NUMERIC_FIELDS = [
  "handling_charge",
  "delivery_charge",
  "free_delivery_min_amount",
  "small_cart_charge",
  "small_cart_max_amount",
];

const DEFAULT_SETTINGS = {
  handling_charge: 0,
  delivery_charge: 0,
  free_delivery_min_amount: 0,
  small_cart_charge: 0,
  small_cart_max_amount: 0,
};

const selectPublicFields =
  "cart_settings_id handling_charge delivery_charge free_delivery_min_amount small_cart_charge small_cart_max_amount admin_id status _id createdAt updatedAt";

const mapCartSettings = (doc) => ({
  _id: doc._id,
  cart_settings_id: doc.cart_settings_id,
  handling_charge: Number(doc.handling_charge || 0),
  delivery_charge: Number(doc.delivery_charge || 0),
  free_delivery_min_amount: Number(doc.free_delivery_min_amount || 0),
  small_cart_charge: Number(doc.small_cart_charge || 0),
  small_cart_max_amount: Number(doc.small_cart_max_amount || 0),
  admin_id: String(doc.admin_id || ""),
  status: doc.status || "active",
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
});

const ownedFilter = (admin_id, _id) => {
  const id = normalizeId(_id);
  if (!id) throw createError("_id is required", 400);
  return {
    _id: toObjectId(id, "_id"),
    admin_id: toObjectId(admin_id, "admin_id"),
  };
};

const deactivateOthers = (adminId, exceptId) => {
  const filter = { admin_id: adminId, status: "active" };
  if (exceptId) filter._id = { $ne: exceptId };
  return CartSettings.updateMany(filter, { $set: { status: "inactive" } });
};

export const getActiveCartSettings = async (admin_id) => {
  if (!admin_id) return { ...DEFAULT_SETTINGS };

  const doc = await CartSettings.findOne({
    admin_id: toObjectId(admin_id, "admin_id"),
    status: "active",
  })
    .sort({ updatedAt: -1 })
    .select(selectPublicFields)
    .lean()
    .exec();

  return doc ? mapCartSettings(doc) : { ...DEFAULT_SETTINGS };
};

export const computeCartSummary = (items, settings) => {
  const items_total = items.reduce(
    (acc, item) => acc + Number(item.itemTotal || 0),
    0,
  );

  const price_total = items.reduce((acc, item) => {
    const unitPrice = item.product?.price ?? item.price ?? 0;
    return acc + Number(unitPrice) * Number(item.quantity || 0);
  }, 0);

  const discount = Math.max(0, price_total - items_total);
  const handling = Number(settings.handling_charge || 0);
  const deliveryBase = Number(settings.delivery_charge || 0);
  const freeDeliveryMin = Number(settings.free_delivery_min_amount || 0);
  const smallCartCharge = Number(settings.small_cart_charge || 0);
  const smallCartMax = Number(settings.small_cart_max_amount || 0);

  const delivery_waived = items_total >= freeDeliveryMin;
  const delivery_charge = delivery_waived ? 0 : deliveryBase;

  const applySmallCart =
    smallCartCharge > 0 && smallCartMax > 0 && items_total < smallCartMax;

  const small_cart_charge = applySmallCart ? smallCartCharge : 0;
  const handling_charge = handling > 0 ? handling : 0;

  let grandTotal = items_total;
  if (handling_charge > 0) grandTotal += handling_charge;
  if (delivery_charge > 0) grandTotal += delivery_charge;
  if (small_cart_charge > 0) grandTotal += small_cart_charge;

  const summary = { items_total, price_total, discount, grandTotal };

  if (handling_charge > 0) summary.handling_charge = handling_charge;

  if (delivery_waived) {
    summary.delivery_waived = true;
  } else if (delivery_charge > 0) {
    summary.delivery_charge = delivery_charge;
  }

  if (small_cart_charge > 0) summary.small_cart_charge = small_cart_charge;

  return summary;
};

const rethrowDuplicate = (err) => {
  if (err?.code === 11000) {
    throw createError(
      "Another setting was activated at the same time. Please try again",
      409,
    );
  }
  throw err;
};

export const CartSettingsService = {
  createCartSettings: async (admin_id, body = {}) => {
    const adminId = toObjectId(admin_id, "admin_id");
    const requestedStatus = parseStatus(body.status);

    const payload = {};

    for (const f of NUMERIC_FIELDS) {
      payload[f] = parseNonNegativeNumber(body[f], f, { required: true });
    }

    let finalStatus = requestedStatus;
    if (!finalStatus) {
      const hasActive = await CartSettings.exists({
        admin_id: adminId,
        status: "active",
      });
      finalStatus = hasActive ? "inactive" : "active";
    }

    if (finalStatus === "active") await deactivateOthers(adminId);

    let doc;

    try {
      doc = await CartSettings.create({
        ...payload,
        admin_id: adminId,
        status: finalStatus,
      });
    } catch (error) {
      rethrowDuplicate(err);
    }

    return mapCartSettings(doc.toObject());
  },

  listCartSettings: async (admin_id, { page = 1, limit = 10, status } = {}) => {
    const pagination = parsePagination({ page, limit });

    const filter = { admin_id: toObjectId(admin_id, "admin_id") };

    const parsedStatus = parseStatus(status);
    if (parsedStatus) filter.status = parsedStatus;

    const pipeline = [{ $match: filter }, { $sort: { updatedAt: -1 } }];

    const result = await paginateAggregate(CartSettings, pipeline, {
      page: pagination.page,
      limit: pagination.limit,
      withTotal: true,
    });

    return {
      items: result.data.map(mapCartSettings),
      pagination: result.pagination,
    };
  },

  getCartSettingsById: async (admin_id, _id) => {
    const doc = await CartSettings.findOne(ownedFilter(admin_id, _id))
      .select(selectPublicFields)
      .lean()
      .exec();
    if (!doc) throw createError("Cart settings not found", 404);
    return mapCartSettings(doc);
  },

  updateCartSettings: async (admin_id, _id, body = {}) => {
    const filter = ownedFilter(admin_id, _id);
    const parsedStatus = parseStatus(body.status);

    const hasAnyUpdate =
      NUMERIC_FIELDS.some((f) => body[f] !== undefined) ||
      parsedStatus !== undefined;
    if (!hasAnyUpdate) {
      throw createError("At least one cart setting field is required", 400);
    }

    const doc = await CartSettings.findOne(filter).exec();
    if (!doc) throw createError("Cart settings not found", 404);

    for (const f of NUMERIC_FIELDS) {
      if (body[f] !== undefined) {
        doc[f] = parseNonNegativeNumber(body[f], f, { required: true });
      }
    }

    if (parsedStatus !== undefined) {
      if (parsedStatus === "active") {
        await deactivateOthers(filter.admin_id, doc._id);
      }
      doc.status = parsedStatus;
    }

    try {
      await doc.save();
    } catch (err) {
      rethrowDuplicate(err);
    }
    return mapCartSettings(doc.toObject());
  },

  toggleCartSettingsStatus: async (admin_id, _id) => {
    const filter = ownedFilter(admin_id, _id);
    const doc = await CartSettings.findOne(filter).exec();
    if (!doc) throw createError("Cart settings not found", 404);

    const nextStatus = doc.status === "active" ? "inactive" : "active";
    if (nextStatus === "active") {
      await deactivateOthers(filter.admin_id, doc._id);
    }

    doc.status = nextStatus;
    try {
      await doc.save();
    } catch (err) {
      rethrowDuplicate(err);
    }
    return mapCartSettings(doc.toObject());
  },

  deleteCartSettings: async (admin_id, _id) => {
    const filter = ownedFilter(admin_id, _id);
    const result = await CartSettings.deleteOne(filter);
    if (result.deletedCount === 0) {
      throw createError("Cart settings not found", 404);
    }
    return { _id: String(filter._id) };
  },
};

export default CartSettingsService;
