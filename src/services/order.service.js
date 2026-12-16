import mongoose from "mongoose";
import Order from "../models/order.model.js";
import Cart from "../models/cart.model.js";
import Product from "../models/product.model.js";
import ProductVariant from "../models/productVariant.model.js";
import Address from "../models/address.model.js";
import User from "../models/user.model.js";
import Store from "../models/store.model.js";
import Payment from "../models/payment.model.js";
import { AppError } from "../utils/AppError.js";
import { toObjectId, isObjectIdLike } from "../utils/object-id.js";
import { getCartSettings } from "./cart.service.js";
import { computeCartSummary } from "./cart-settings.service.js";
import PaymentService from "./payment.service.js";
import { notifyStatusChange } from "./order-notification.service.js";
import WalletService from "./wallet.service.js";
import CouponService from "./coupon.service.js";
import NotificationService from "./notification.service.js";
import RazorpayService from "./razorpay.service.js";

const ORDER_STATUSES = [
  "payment_pending",
  "placed",
  "confirmed",
  "packed",
  "shipped",
  "delivered",
  "cancelled",
];
const USER_CANCELLABLE_STATUSES = ["payment_pending", "placed", "confirmed"];
const VENDOR_ALLOWED_STATUSES = [
  "confirmed",
  "packed",
  "shipped",
  "delivered",
  "cancelled",
];
const STATUS_TRANSITIONS = {
  payment_pending: ["cancelled"],
  placed: ["confirmed", "cancelled"],
  confirmed: ["packed", "cancelled"],
  packed: ["shipped", "cancelled"],
  shipped: ["delivered", "cancelled"],
  delivered: [],
  cancelled: [],
};
const ALLOWED_PAYMENT_METHODS = ["COD", "ONLINE", "WALLET"];

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 100;
const PREVIEW_IMAGES = 4;

const USER_LIST_FIELDS =
  "store_id status totalItems grandTotal paymentMethod paymentReceived createdAt items.name items.mainImage";

/* -------------------------------------------------------------------------- */
/*                                   Helpers                                  */
/* -------------------------------------------------------------------------- */
const normalizeString = (value) => String(value ?? "").trim();
const idToString = (value) => (value == null ? null : String(value));
const finiteOrNull = (value) =>
  value != null && Number.isFinite(value) ? value : null;
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const runInTransaction = async (work) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};

const parsePagination = ({ page, limit } = {}) => {
  const parsedPage = Math.max(1, parseInt(page, 10) || 1);
  const parsedLimit = Math.min(
    MAX_LIMIT,
    Math.max(1, parseInt(limit, 10) || DEFAULT_LIMIT),
  );
  return {
    page: parsedPage,
    limit: parsedLimit,
    skip: (parsedPage - 1) * parsedLimit,
  };
};

const buildPagination = (total, { page, limit }) => {
  const totalPages = Math.ceil(total / limit);
  return {
    total,
    page,
    limit,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1,
  };
};

const findPaginated = async (filter, pagination, select) => {
  let query = Order.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .skip(pagination.skip)
    .limit(pagination.limit);
  if (select) query = query.select(select);

  const [orders, total] = await Promise.all([
    query.lean().exec(),
    Order.countDocuments(filter).exec(),
  ]);
  return { orders, pagination: buildPagination(total, pagination) };
};

const shortId = (id) =>
  id == null ? null : String(id).slice(-6).toUpperCase();

/* -------------------------------------------------------------------------- */
/*                                   Mappers                                  */
/* -------------------------------------------------------------------------- */

const mapItem = (item) => ({
  product_id: idToString(item.product_id),
  variant_id: idToString(item.variant_id),
  variant: item.variant || null,
  name: item.name,
  slug: item.slug || "",
  mainImage: item.mainImage || "",
  currency: item.currency,
  price: item.price,
  sellingPrice: item.sellingPrice,
  quantity: item.quantity,
  itemTotal: item.itemTotal,
});

const mapShippingAddress = (address) =>
  address
    ? {
        address_id: idToString(address.address_id),
        fullName: address.fullName,
        phone: address.phone,
        addressLine1: address.addressLine1,
        addressLine2: address.addressLine2 || "",
        label: address.label || "home",
        landmark: address.landmark || "",
        city: address.city,
        state: address.state,
        country: address.country,
        pincode: address.pincode,
        latitude: finiteOrNull(address.latitude),
        longitude: finiteOrNull(address.longitude),
      }
    : null;

const mapSummary = (order) => {
  const summary = {
    items_total: Number(order.items_total || 0),
    price_total: Number(order.price_total || 0),
    discount: Number(order.discount || 0),
    grandTotal: Number(order.grandTotal || 0),
  };

  const handling = Number(order.handling_charge || 0);
  if (handling > 0) summary.handling_charge = handling;

  if (order.delivery_waived) {
    summary.delivery_waived = true;
  } else {
    const delivery = Number(order.delivery_charge || 0);
    if (delivery > 0) summary.delivery_charge = delivery;
  }

  const smallCart = Number(order.small_cart_charge || 0);
  if (smallCart > 0) summary.small_cart_charge = smallCart;

  const couponDiscount = Number(order.coupon_discount || 0);
  if (couponDiscount > 0) summary.coupon_discount = couponDiscount;

  return summary;
};

const mapOrder = (order) => ({
  _id: idToString(order._id),
  orderId: shortId(order._id),
  user_id: idToString(order.user_id),
  store_id: idToString(order.store_id),
  items: (order.items || []).map(mapItem),
  shippingAddress: mapShippingAddress(order.shippingAddress),
  totalItems: Number(order.totalItems || 0),
  grandTotal: Number(order.grandTotal || 0),
  summary: mapSummary(order),
  paymentMethod: order.paymentMethod,
  coupon_code: order.coupon_code || "",
  paymentReceived: Number(order.paymentReceived || 0),
  status: order.status,
  createdAt: order.createdAt,
  updatedAt: order.updatedAt,
});

const mapVendorOrder = (order, storeMap) => {
  const items = order.items || [];
  return {
    _id: idToString(order._id),
    orderId: shortId(order._id),
    store: storeMap.get(idToString(order.store_id)) || null,
    items: items.map(mapItem),
    totalItems: items.reduce((acc, i) => acc + Number(i.quantity || 0), 0),
    vendorTotal: items.reduce((acc, i) => acc + Number(i.itemTotal || 0), 0),
    billBreakdown: mapVendorBillBreakdown(order),
    grandTotal: Number(order.grandTotal || 0),
    shippingAddress: mapShippingAddress(order.shippingAddress),
    paymentMethod: order.paymentMethod,
    paymentReceived: Number(order.paymentReceived || 0),
    status: order.status,
    nextStatuses: getVendorNextStatuses(order.status),
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
};
const getUserNameMap = async (orders) => {
  const ids = [
    ...new Set(orders.map((o) => idToString(o.user_id)).filter(Boolean)),
  ];
  if (ids.length === 0) return new Map();
  const users = await User.find({ _id: { $in: ids } })
    .select("name")
    .lean()
    .exec();
  return new Map(users.map((u) => [idToString(u._id), u.name]));
};

const mapOrderListItem = (order) => {
  const items = order.items || [];
  return {
    _id: idToString(order._id),
    orderId: shortId(order._id),
    store_id: idToString(order.store_id),
    status: order.status,
    totalItems: Number(order.totalItems || 0),
    grandTotal: Number(order.grandTotal || 0),
    paymentMethod: order.paymentMethod,
    paymentReceived: Number(order.paymentReceived || 0),
    createdAt: order.createdAt,
    itemNames: items.slice(0, 2).map((i) => i.name),
    previewImages: items
      .slice(0, PREVIEW_IMAGES)
      .map((i) => i.mainImage || "")
      .filter(Boolean),
    moreItems: Math.max(0, items.length - 2),
  };
};

const VENDOR_LIST_FIELDS =
  "store_id status grandTotal paymentMethod paymentReceived createdAt " +
  "shippingAddress.fullName shippingAddress.phone shippingAddress.city " +
  "items.name items.mainImage items.quantity items.itemTotal";

const mapVendorOrderListItem = (order, storeMap) => {
  const items = order.items || [];
  return {
    _id: idToString(order._id),
    store: storeMap.get(idToString(order.store_id)) || null,
    customerName: order.shippingAddress?.fullName || "",
    phone: order.shippingAddress?.phone || "",
    city: order.shippingAddress?.city || "",
    totalItems: items.reduce((acc, i) => acc + Number(i.quantity || 0), 0),
    vendorTotal: items.reduce((acc, i) => acc + Number(i.itemTotal || 0), 0),
    grandTotal: Number(order.grandTotal || 0),
    paymentMethod: order.paymentMethod,
    paymentReceived: Number(order.paymentReceived || 0),
    status: order.status,
    nextStatuses: getVendorNextStatuses(order.status),
    createdAt: order.createdAt,
    itemNames: items.slice(0, 2).map((i) => i.name),
    previewImage: items[0]?.mainImage || "",
    moreItems: Math.max(0, items.length - 2),
  };
};

const mapVendorBillBreakdown = (order) => {
  const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;
  const couponDiscount = round2(order.coupon_discount);

  return {
    price_total: round2(order.price_total), // MRP total
    discount: round2(order.discount), // MRP - selling price
    items_total: round2(order.items_total), // sum of selling prices
    handling_charge: round2(order.handling_charge), // platform fee
    delivery_charge: round2(order.delivery_charge),
    delivery_waived: Boolean(order.delivery_waived),
    small_cart_charge: round2(order.small_cart_charge),
    coupon: {
      applied: couponDiscount > 0 || Boolean(order.coupon_code),
      code: order.coupon_code || "",
      discount: couponDiscount,
    },
    grandTotal: round2(order.grandTotal), // final payable amount
  };
};

/* -------------------------------------------------------------------------- */
/*                                Stock helpers                               */
/* -------------------------------------------------------------------------- */

const stockPipeline = (delta) => [
  {
    $set: {
      stock: { $add: ["$stock", delta] },
      stockStatus: {
        $cond: [
          { $gt: [{ $add: ["$stock", delta] }, 0] },
          "in_stock",
          "out_of_stock",
        ],
      },
      updatedAt: "$$NOW",
    },
  },
];

const stockBulkOps = (lines, sign) =>
  lines.map(({ id, quantity }) => ({
    updateOne: {
      filter: sign < 0 ? { _id: id, stock: { $gte: quantity } } : { _id: id },
      update: stockPipeline(sign * quantity),
    },
  }));

const adjustStock = async (items, sign, session) => {
  const run = async (Model, lines) => {
    if (lines.length === 0) return;
    const res = await Model.collection.bulkWrite(stockBulkOps(lines, sign), {
      session,
      ordered: true,
    });
    if (sign < 0 && res.modifiedCount !== lines.length) {
      throw new AppError(
        409,
        "Stock changed while placing the order, please try again",
      );
    }
  };

  await run(
    Product,
    items
      .filter((i) => !i.variant_id)
      .map((i) => ({ id: i.product_id, quantity: i.quantity })),
  );
  await run(
    ProductVariant,
    items
      .filter((i) => i.variant_id)
      .map((i) => ({ id: i.variant_id, quantity: i.quantity })),
  );
};

const restoreStock = (items, session) => adjustStock(items, 1, session);

const getVendorNextStatuses = (status) =>
  (STATUS_TRANSITIONS[status] || []).filter((s) =>
    VENDOR_ALLOWED_STATUSES.includes(s),
  );

const getVendorStores = async (vendorId) => {
  const stores = await Store.find({ vendor_id: vendorId })
    .select("_id store_name store_logo")
    .lean()
    .exec();
  return {
    storeIds: stores.map((s) => s._id),
    storeMap: new Map(
      stores.map((s) => [
        idToString(s._id),
        {
          _id: idToString(s._id),
          name: s.store_name,
          logo: s.store_logo || "",
        },
      ]),
    ),
  };
};

const assertVendorOfAdmin = async (admin_id, vendor_id) => {
  const adminId = toObjectId(admin_id, "admin_id");
  const vendorId = toObjectId(vendor_id, "vendor_id");

  const vendor = await User.findOne({
    _id: vendorId,
    role: "Vendor",
    admin_id: adminId,
  })
    .select("name profilePicture")
    .lean()
    .exec();
  if (!vendor) throw new AppError(404, "Vendor not found");
  return vendor;
};

const buildVendorOrderFilter = ({ scopedStoreIds, status, search }) => {
  const filter = {
    store_id: { $in: scopedStoreIds },
    status: { $ne: "payment_pending" },
  };

  if (status) {
    const s = normalizeString(status).toLowerCase();
    if (!ORDER_STATUSES.includes(s) || s === "payment_pending") {
      throw new AppError(400, "Invalid order status");
    }
    filter.status = s;
  }

  const term = normalizeString(search);
  if (term) {
    const regex = new RegExp(escapeRegex(term), "i");
    const or = [
      { "shippingAddress.fullName": regex },
      { "shippingAddress.city": regex },
      { "items.name": regex },
    ];
    if (isObjectIdLike(term)) {
      or.push({ _id: toObjectId(term, "order_id") });
    } else if (/^[a-f0-9]{4,23}$/i.test(term)) {
      or.push({
        $expr: {
          $regexMatch: {
            input: { $toString: "$_id" },
            regex: `${escapeRegex(term)}$`,
            options: "i",
          },
        },
      });
    }
    filter.$or = or;
  }

  return filter;
};

const resolveScopedStoreIds = (storeIds, storeMap, store_id) => {
  if (!normalizeString(store_id)) return storeIds;
  const requested = toObjectId(store_id, "store_id");
  if (!storeMap.has(String(requested))) {
    throw new AppError(404, "Store not found");
  }
  return [requested];
};

const notifyOrder = (order, status) => {
  void notifyStatusChange(order, status); // email
  void NotificationService.orderStatusChanged(order, status); // push
};

export const OrderService = {
  /* ------------------------------- Customer ------------------------------- */

  placeOrder: async ({
    user_id,
    store_id,
    address_id,
    paymentMethod,
    coupon_code,
  }) => {
    const userId = toObjectId(user_id, "user_id");
    const storeId = toObjectId(store_id, "store_id");
    const addressId = toObjectId(address_id, "address_id");
    console.log("addressId", addressId);

    const method = normalizeString(paymentMethod).toUpperCase() || "COD";
    if (!ALLOWED_PAYMENT_METHODS.includes(method)) {
      throw new AppError(400, "Unsupported payment method");
    }

    const settings = await getCartSettings(storeId);

    const order = await runInTransaction(async (session) => {
      const [store, address, cart] = await Promise.all([
        Store.findOne({
          _id: storeId,
          status: "active",
          verification_status: "verified",
        })
          .select("_id")
          .session(session)
          .lean()
          .exec(),
        Address.findOne({ _id: addressId, user_id: userId })
          .session(session)
          .lean()
          .exec(),
        Cart.findOne({ user_id: userId, store_id: storeId })
          .session(session)
          .lean()
          .exec(),
      ]);

      if (!store) throw new AppError(404, "Store not available");
      if (!address) throw new AppError(404, "Address not found");
      if (!cart || cart.items.length === 0) {
        throw new AppError(400, "Cart is empty");
      }

      const lines = new Map();
      for (const item of cart.items) {
        const quantity = Number(item.quantity);
        if (!Number.isInteger(quantity) || quantity < 1) {
          throw new AppError(400, "Cart contains an invalid item");
        }
        const key = `${item.product_id}:${item.variant_id || ""}`;
        const existing = lines.get(key);
        if (existing) existing.quantity += quantity;
        else {
          lines.set(key, {
            product_id: item.product_id,
            variant_id: item.variant_id || null,
            quantity,
          });
        }
      }
      const lineList = [...lines.values()];

      const productIds = [
        ...new Set(lineList.map((l) => String(l.product_id))),
      ];
      const variantIds = lineList
        .filter((l) => l.variant_id)
        .map((l) => l.variant_id);

      const [products, variants] = await Promise.all([
        Product.find({ _id: { $in: productIds } })
          .session(session)
          .lean()
          .exec(),
        variantIds.length
          ? ProductVariant.find({ _id: { $in: variantIds } })
              .populate("combination.variant_type_id", "name")
              .populate("combination.variant_option_id", "value label")
              .session(session)
              .lean()
              .exec()
          : [],
      ]);
      const productMap = new Map(products.map((p) => [String(p._id), p]));
      const variantMap = new Map(variants.map((v) => [String(v._id), v]));

      const items = lineList.map(({ product_id, variant_id, quantity }) => {
        const product = productMap.get(String(product_id));
        if (!product || product.status !== "active") {
          throw new AppError(
            409,
            "Some products in your cart are no longer available",
          );
        }

        if (String(product.store_id) !== String(storeId)) {
          throw new AppError(
            409,
            `"${product.name}" is not available in this store`,
          );
        }

        let variant = null;
        if (product.hasVariants) {
          variant = variant_id ? variantMap.get(String(variant_id)) : null;
          if (
            !variant ||
            variant.status !== "active" ||
            String(variant.product_id) !== String(product._id)
          ) {
            throw new AppError(
              409,
              `"${product.name}" variant is no longer available`,
            );
          }
        } else if (variant_id) {
          throw new AppError(409, `"${product.name}" has no variants`);
        }

        const source = variant || product;
        const availableStock = Number(source.stock || 0);
        if (source.stockStatus !== "in_stock" || availableStock < quantity) {
          throw new AppError(
            409,
            `Insufficient stock for "${product.name}". Available: ${availableStock}, Requested: ${quantity}`,
          );
        }

        // Customer pays sellingPrice; price is the original (MRP).
        const price = Number(variant?.price || product.price || 0);
        const sellingPrice = Number(
          variant?.sellingPrice || product.sellingPrice || 0,
        );

        return {
          product_id: product._id,
          variant_id: variant?._id ?? null,
          vendor_id:
            product.role === "Vendor" ? (product.user_id ?? null) : null,
          variant: variant
            ? {
                sku: variant.sku || "",
                options: (variant.combination || []).map((c) => ({
                  name: c.variant_type_id?.name || "",
                  value:
                    c.variant_option_id?.label ||
                    c.variant_option_id?.value ||
                    "",
                })),
              }
            : null,
          name: product.name,
          slug: product.slug || "",
          mainImage: variant?.images?.[0] || product.mainImage || "",
          currency: product.currency,
          price,
          sellingPrice,
          quantity,
          itemTotal: sellingPrice * quantity,
        };
      });

      const totalItems = items.reduce((acc, i) => acc + i.quantity, 0);
      const summary = computeCartSummary(items, settings);

      const orderId = new mongoose.Types.ObjectId();
      let couponDiscount = 0;
      let couponId = null;
      let couponCode = "";

      if (normalizeString(coupon_code)) {
        const applied = await CouponService.applyCoupon({
          code: coupon_code,
          user_id: userId,
          order_amount: summary.items_total,
          store_id: storeId,
          order_id: orderId,
          session,
        });
        couponDiscount = applied.discount_amount;
        couponId = applied.coupon_id;
        couponCode = applied.code;
      }

      const grandTotal =
        Math.round(Math.max(0, summary.grandTotal - couponDiscount) * 100) /
        100;

      // Atomic, guarded stock reservation (products and variants).
      await adjustStock(items, -1, session);

      const [created] = await Order.create(
        [
          {
            _id: orderId,
            user_id: userId,
            store_id: storeId,
            items,
            shippingAddress: {
              address_id: address._id,
              fullName: address.fullName,
              phone: address.phone,
              addressLine1: address.addressLine1,
              addressLine2: address.addressLine2 || "",
              label: address.label || "home",
              landmark: address.landmark || "",
              city: address.city,
              state: address.state,
              country: address.country,
              pincode: address.pincode,
              latitude: finiteOrNull(address.latitude),
              longitude: finiteOrNull(address.longitude),
            },
            totalItems,
            grandTotal: grandTotal,
            coupon_id: couponId, // add
            coupon_code: couponCode, // add
            coupon_discount: couponDiscount, // add
            items_total: summary.items_total,
            price_total: summary.price_total,
            discount: summary.discount,
            handling_charge: summary.handling_charge || 0,
            delivery_charge: summary.delivery_charge || 0,
            delivery_waived: Boolean(summary.delivery_waived),
            small_cart_charge: summary.small_cart_charge || 0,
            paymentMethod: method,
            paymentReceived: method === "WALLET" ? 1 : 0,
            status: method === "ONLINE" ? "payment_pending" : "placed",
          },
        ],
        { session },
      );

      if (method === "WALLET") {
        await WalletService.debit({
          user_id: userId,
          amount: Math.round(grandTotal * 100), // rupees to paise
          source: "order_payment",
          reference: { type: "Order", id: created._id },
          idempotency_key: `order:${created._id}`,
          session,
        });
      }

      await PaymentService.createPendingPayment({ order: created, session });

      await Cart.updateOne(
        { user_id: userId, store_id: storeId },
        { $set: { items: [] } },
        { session },
      );

      return created.toObject();
    });
    if (order.status === "placed") notifyOrder(order, "placed");

    return mapOrder(order);
  },

  listUserOrders: async ({ user_id, store_id, page, limit }) => {
    const userId = toObjectId(user_id, "user_id");
    const storeId = toObjectId(store_id, "store_id");

    const { orders, pagination } = await findPaginated(
      { user_id: userId, store_id: storeId },
      parsePagination({ page, limit }),
      USER_LIST_FIELDS,
    );
    return { orders: orders.map(mapOrderListItem), pagination };
  },

  getUserOrderById: async ({ user_id, order_id }) => {
    const userId = toObjectId(user_id, "user_id");
    const orderId = toObjectId(order_id, "order_id");

    const order = await Order.findOne({ _id: orderId, user_id: userId })
      .lean()
      .exec();
    if (!order) throw new AppError(404, "Order not found");

    return mapOrder(order);
  },

  cancelUserOrder: async ({ user_id, order_id }) => {
    const userId = toObjectId(user_id, "user_id");
    const orderId = toObjectId(order_id, "order_id");

    const order = await runInTransaction(async (session) => {
      const cancelled = await Order.findOneAndUpdate(
        {
          _id: orderId,
          user_id: userId,
          status: { $in: USER_CANCELLABLE_STATUSES },
        },
        { $set: { status: "cancelled" } },
        { new: true, session },
      ).exec();

      if (!cancelled) {
        const exists = await Order.exists({
          _id: orderId,
          user_id: userId,
        }).session(session);
        throw exists
          ? new AppError(409, "Order cannot be cancelled")
          : new AppError(404, "Order not found");
      }

      await PaymentService.handleOrderCancellation({
        order_id: cancelled._id,
        session,
      });
      await restoreStock(cancelled.items, session);
      await CouponService.releaseCoupon({ order_id: cancelled._id, session });
      return cancelled.toObject();
    });
    notifyOrder(order, "cancelled");

    return mapOrder(order);
  },

  cancelExpiredOrder: async ({ order_id }) => {
    const orderId = toObjectId(order_id, "order_id");

    const result = await runInTransaction(async (session) => {
      const cancelled = await Order.findOneAndUpdate(
        { _id: orderId, status: "payment_pending" },
        { $set: { status: "cancelled" } },
        { new: true, session },
      ).exec();

      // Already paid, cancelled or moved on: nothing to do.
      if (!cancelled) return null;

      await PaymentService.handleOrderCancellation({
        order_id: cancelled._id,
        session,
      });
      await restoreStock(cancelled.items, session);
      await CouponService.releaseCoupon({ order_id: cancelled._id, session });
      return cancelled.toObject();
    });

    if (result) notifyOrder(result, "cancelled");
    return Boolean(result);
  },

  cancelPendingOrderOnCartChange: async ({ user_id, store_id, order_id }) => {
    const userId = toObjectId(user_id, "user_id");
    const storeId = toObjectId(store_id, "store_id");
    const orderId = toObjectId(order_id, "order_id");

    // 1. Order must exist and belong to this user/store.
    const existing = await Order.findOne({
      _id: orderId,
      user_id: userId,
      store_id: storeId,
    })
      .select("status")
      .lean()
      .exec();
    if (!existing) throw new AppError(404, "Order not found");

    if (existing.status === "cancelled") {
      return {
        cancelled: false,
        reason: "ALREADY_CANCELLED",
        order_id: String(orderId),
      };
    }
    if (existing.status !== "payment_pending") {
      throw new AppError(409, "Order is no longer awaiting payment");
    }

    // 2. Cart must have items, otherwise the user changed nothing.
    const cart = await Cart.findOne({ user_id: userId, store_id: storeId })
      .select("items")
      .lean()
      .exec();
    if (!cart || !cart.items?.length) {
      return {
        cancelled: false,
        reason: "CART_UNCHANGED",
        order_id: String(orderId),
      };
    }

    // 3. Make sure the customer did not actually pay (verify may not have
    //    reached us). Done outside the transaction (network call).
    const payment = await Payment.findOne({
      order_id: orderId,
      status: "pending",
    })
      .sort({ createdAt: -1 })
      .lean()
      .exec();

    if (payment?.gateway?.order_ref) {
      let attempts;
      try {
        attempts = await RazorpayService.fetchOrderPayments(
          payment.gateway.order_ref,
        );
      } catch (err) {
        console.error(
          "[order] cancel-pending razorpay check failed:",
          err?.message,
        );
        throw new AppError(
          503,
          "Unable to verify payment status, please try again",
        );
      }

      const captured = attempts.find(
        (a) =>
          a.status === "captured" &&
          Number(a.amount) === RazorpayService.toMinorUnit(payment.amount),
      );
      if (captured) {
        await PaymentService.markPaid({
          payment_id: payment._id,
          gateway_payment_id: captured.id,
          method: captured.method,
        });
        throw new AppError(409, "Payment for this order was already received");
      }
    }

    // 4. Cancel order + payment + stock + coupon atomically.
    const cancelledOrder = await runInTransaction(async (session) => {
      const cancelled = await Order.findOneAndUpdate(
        { _id: orderId, user_id: userId, status: "payment_pending" },
        { $set: { status: "cancelled" } },
        { new: true, session },
      ).exec();

      // Cron / webhook got there first.
      if (!cancelled) return null;

      await PaymentService.handleOrderCancellation({
        order_id: cancelled._id,
        session,
      });
      await restoreStock(cancelled.items, session);
      await CouponService.releaseCoupon({ order_id: cancelled._id, session });
      return cancelled.toObject();
    });

    if (!cancelledOrder) {
      const latest = await Order.findById(orderId)
        .select("status")
        .lean()
        .exec();
      if (latest?.status === "cancelled") {
        return {
          cancelled: false,
          reason: "ALREADY_CANCELLED",
          order_id: String(orderId),
        };
      }
      throw new AppError(409, "Order is no longer awaiting payment");
    }

    // No notification: this is a silent system cancel, not a user-visible one.
    return {
      cancelled: true,
      reason: "CART_UPDATED",
      order_id: String(orderId),
    };
  },

  /* --------------------------------- Admin -------------------------------- */

  listAdminOrders: async ({ status, search, page, limit, user_id }) => {
    const filter = {};

    if (user_id) filter.user_id = toObjectId(user_id, "user_id");

    if (status) {
      const normalizedStatus = normalizeString(status).toLowerCase();
      if (!ORDER_STATUSES.includes(normalizedStatus)) {
        throw new AppError(400, "Invalid order status");
      }
      filter.status = normalizedStatus;
    }

    const term = normalizeString(search);
    if (term) {
      const regex = new RegExp(escapeRegex(term), "i");
      const matchedUsers = await User.find({ name: regex })
        .select("_id")
        .limit(100)
        .lean()
        .exec();

      const or = [
        { "shippingAddress.city": regex },
        { "shippingAddress.state": regex },
        { status: regex },
      ];
      if (matchedUsers.length > 0) {
        or.push({ user_id: { $in: matchedUsers.map((u) => u._id) } });
      }
      if (isObjectIdLike(term)) or.push({ _id: term });

      filter.$or = or;
    }

    const { orders, pagination } = await findPaginated(
      filter,
      parsePagination({ page, limit }),
    );
    const userMap = await getUserNameMap(orders);

    return {
      orders: orders.map((order) => ({
        ...mapOrder(order),
        user_name: userMap.get(idToString(order.user_id)) || null,
      })),
      pagination,
    };
  },

  getAdminOrderById: async ({ order_id }) => {
    const orderId = toObjectId(order_id, "order_id");

    const order = await Order.findById(orderId).lean().exec();
    if (!order) throw new AppError(404, "Order not found");

    const userMap = await getUserNameMap([order]);
    return {
      ...mapOrder(order),
      user_name: userMap.get(idToString(order.user_id)) || null,
    };
  },

  updateOrderStatus: async ({ order_id, status }) => {
    const orderId = toObjectId(order_id, "order_id");
    const nextStatus = normalizeString(status).toLowerCase();

    if (!nextStatus) throw new AppError(400, "status is required");
    if (!ORDER_STATUSES.includes(nextStatus)) {
      throw new AppError(400, "Invalid order status");
    }

    const order = await runInTransaction(async (session) => {
      const doc = await Order.findById(orderId).session(session).exec();
      if (!doc) throw new AppError(404, "Order not found");

      const previousStatus = doc.status;
      if (nextStatus === previousStatus) {
        return { data: doc.toObject(), statusChanged: false };
      }

      if (!STATUS_TRANSITIONS[previousStatus]?.includes(nextStatus)) {
        throw new AppError(
          409,
          `Cannot change order status from ${previousStatus} to ${nextStatus}`,
        );
      }

      doc.status = nextStatus;
      await doc.save({ session });

      if (nextStatus === "cancelled") {
        await PaymentService.handleOrderCancellation({
          order_id: doc._id,
          session,
        });
        await restoreStock(doc.items, session);
        await CouponService.releaseCoupon({ order_id: doc._id, session });
      }

      return { data: doc.toObject(), statusChanged: true };
    });

    if (order.statusChanged) notifyOrder(order.data, nextStatus);
    return mapOrder(order.data);
  },

  getStoreOrderCounts: async (admin_id, { search, vendor_id, page, limit }) => {
    const pagination = parsePagination({ page, limit });
    const adminId = toObjectId(admin_id, "admin_id");

    const adminVendorIds = await User.find({
      admin_id: adminId,
      role: "Vendor",
    }).distinct("_id");

    const storeFilter = { vendor_id: { $in: adminVendorIds } };

    if (normalizeString(vendor_id)) {
      const requested = toObjectId(vendor_id, "vendor_id");
      if (!adminVendorIds.some((v) => v.equals(requested))) {
        throw new AppError(404, "Vendor not found");
      }
      storeFilter.vendor_id = requested;
    }

    const term = normalizeString(search);
    if (term) storeFilter.store_name = new RegExp(escapeRegex(term), "i");

    const [stores, total] = await Promise.all([
      Store.find(storeFilter)
        .select("_id vendor_id store_name store_logo")
        .sort({ createdAt: -1, _id: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .lean()
        .exec(),
      Store.countDocuments(storeFilter).exec(),
    ]);

    if (stores.length === 0) {
      return { stores: [], pagination: buildPagination(total, pagination) };
    }

    const vendorIds = [
      ...new Set(stores.map((s) => idToString(s.vendor_id)).filter(Boolean)),
    ];

    const [counts, vendors] = await Promise.all([
      Order.aggregate([
        {
          $match: {
            store_id: { $in: stores.map((s) => s._id) },
            paymentReceived: 1,
          },
        },
        {
          $group: {
            _id: "$store_id",
            orderCount: { $sum: 1 },
            orderAmount: { $sum: "$grandTotal" },
            itemsAmount: { $sum: "$items_total" },
          },
        },
      ]).exec(),
      User.find({ _id: { $in: vendorIds } })
        .select("name profilePicture")
        .lean()
        .exec(),
    ]);

    const countMap = new Map(counts.map((c) => [idToString(c._id), c]));
    const vendorMap = new Map(vendors.map((v) => [idToString(v._id), v]));

    return {
      stores: stores.map((s) => {
        const v = vendorMap.get(idToString(s.vendor_id));
        const c = countMap.get(idToString(s._id));
        return {
          store_id: idToString(s._id),
          store_name: s.store_name,
          store_logo: s.store_logo || "",
          vendor_id: idToString(s.vendor_id),
          vendor_name: v?.name || null,
          vendor_image: v?.profilePicture || "",
          orderCount: c?.orderCount || 0,
          orderAmount: Math.round((c?.orderAmount || 0) * 100) / 100,
          itemsAmount: Math.round((c?.itemsAmount || 0) * 100) / 100,
        };
      }),
      pagination: buildPagination(total, pagination),
    };
  },

  listOrdersByVendorForAdmin: async (
    admin_id,
    { vendor_id, store_id, status, search, page, limit },
  ) => {
    if (!normalizeString(vendor_id)) {
      throw new AppError(400, "vendor_id is required");
    }
    const vendorId = toObjectId(vendor_id, "vendor_id");
    const pagination = parsePagination({ page, limit });

    const vendor = await assertVendorOfAdmin(admin_id, vendorId);

    const vendorInfo = {
      _id: idToString(vendor._id),
      name: vendor.name,
      image: vendor.profilePicture || "",
    };

    const { storeIds, storeMap } = await getVendorStores(vendorId);
    if (storeIds.length === 0) {
      return {
        vendor: vendorInfo,
        orders: [],
        pagination: buildPagination(0, pagination),
      };
    }

    const filter = buildVendorOrderFilter({
      scopedStoreIds: resolveScopedStoreIds(storeIds, storeMap, store_id),
      status,
      search,
    });

    // Only the fields the table needs (same as the vendor list)
    const result = await findPaginated(filter, pagination, VENDOR_LIST_FIELDS);

    return {
      vendor: vendorInfo,
      orders: result.orders.map((o) => mapVendorOrderListItem(o, storeMap)),
      pagination: result.pagination,
    };
  },

  getVendorOrderByIdForAdmin: async ({ admin_id, vendor_id, order_id }) => {
    await assertVendorOfAdmin(admin_id, vendor_id);
    return OrderService.getVendorOrderById({ vendor_id, order_id });
  },

  /* --------------------------------- Vendor -------------------------------- */

  listVendorOrders: async ({
    vendor_id,
    store_id,
    status,
    search,
    page,
    limit,
  }) => {
    const vendorId = toObjectId(vendor_id, "vendor_id");
    const pagination = parsePagination({ page, limit });

    const { storeIds, storeMap } = await getVendorStores(vendorId);
    if (storeIds.length === 0) {
      return { orders: [], pagination: buildPagination(0, pagination) };
    }

    const filter = buildVendorOrderFilter({
      scopedStoreIds: resolveScopedStoreIds(storeIds, storeMap, store_id),
      status,
      search,
    });

    const result = await findPaginated(filter, pagination, VENDOR_LIST_FIELDS);
    return {
      orders: result.orders.map((o) => mapVendorOrderListItem(o, storeMap)),
      pagination: result.pagination,
    };
  },

  getVendorOrderById: async ({ vendor_id, order_id }) => {
    const vendorId = toObjectId(vendor_id, "vendor_id");
    const orderId = toObjectId(order_id, "order_id");

    const { storeIds, storeMap } = await getVendorStores(vendorId);
    if (storeIds.length === 0) throw new AppError(404, "Order not found");

    const order = await Order.findOne({
      _id: orderId,
      store_id: { $in: storeIds },
      status: { $ne: "payment_pending" },
    })
      .lean()
      .exec();
    if (!order) throw new AppError(404, "Order not found");

    return mapVendorOrder(order, storeMap);
  },

  updateVendorOrderStatus: async ({ vendor_id, order_id, status }) => {
    const vendorId = toObjectId(vendor_id, "vendor_id");
    const orderId = toObjectId(order_id, "order_id");
    const nextStatus = normalizeString(status).toLowerCase();

    if (!nextStatus) throw new AppError(400, "status is required");
    if (!VENDOR_ALLOWED_STATUSES.includes(nextStatus)) {
      throw new AppError(400, "Invalid order status");
    }

    const { storeIds, storeMap } = await getVendorStores(vendorId);
    if (storeIds.length === 0) throw new AppError(404, "Order not found");

    const result = await runInTransaction(async (session) => {
      const doc = await Order.findOne({
        _id: orderId,
        store_id: { $in: storeIds },
        status: { $ne: "payment_pending" },
      })
        .session(session)
        .exec();
      if (!doc) throw new AppError(404, "Order not found");

      const previousStatus = doc.status;
      if (nextStatus === previousStatus) {
        return { data: doc.toObject(), statusChanged: false };
      }
      if (!STATUS_TRANSITIONS[previousStatus]?.includes(nextStatus)) {
        throw new AppError(
          409,
          `Cannot change order status from ${previousStatus} to ${nextStatus}`,
        );
      }

      doc.status = nextStatus;
      if (nextStatus === "delivered" && doc.paymentMethod === "COD") {
        doc.paymentReceived = 1;
      }
      await doc.save({ session });

      if (nextStatus === "cancelled") {
        await PaymentService.handleOrderCancellation({
          order_id: doc._id,
          session,
        });
        await restoreStock(doc.items, session);
        await CouponService.releaseCoupon({ order_id: doc._id, session });
      }

      return { data: doc.toObject(), statusChanged: true };
    });

    if (result.statusChanged) notifyOrder(result.data, nextStatus);
    return mapVendorOrder(result.data, storeMap);
  },
};

export default OrderService;
