import SubscriptionPayment, {
  SUBSCRIPTION_PAYMENT_STATUSES,
} from "../models/subscriptionPayment.model.js";
import Package from "../models/package.model.js";
import PlanDuration from "../models/planDuration.model.js";
import User from "../models/user.model.js";
import { AppError } from "../utils/AppError.js";
import { toObjectId } from "../utils/object-id.js";
import { runInTransaction } from "../utils/transaction.js";
import { buildPagination, parsePagination } from "./pagination.service.js";
import { RazorpayService } from "./razorpay.service.js";

const calculatePeriodEnd = (startDate, durationDoc) => {
  const end = new Date(startDate.getTime());
  const years = Number(durationDoc?.years) || 0;
  const months = Number(durationDoc?.months) || 0;
  const days = Number(durationDoc?.days) || 0;

  if (years > 0) {
    end.setFullYear(end.getFullYear() + years);
  }
  if (months > 0) {
    end.setMonth(end.getMonth() + months);
  }
  if (days > 0) {
    end.setDate(end.getDate() + days);
  }

  // Fallback if duration only populated totalDays or totalMonths
  if (end.getTime() === startDate.getTime()) {
    const fallbackDays =
      Number(durationDoc?.totalDays) ||
      Math.round((Number(durationDoc?.totalMonths) || 0) * 30);
    if (fallbackDays > 0) {
      end.setDate(end.getDate() + fallbackDays);
    }
  }

  return end;
};

const mapSubscriptionPayment = (doc) => ({
  _id: String(doc._id),
  user_id: String(doc.user_id),
  package_id: doc.package_id?._id
    ? {
        _id: String(doc.package_id._id),
        name: doc.package_id.name,
        plan: doc.package_id.plan,
        price: doc.package_id.price,
        packageType: doc.package_id.packageType,
      }
    : String(doc.package_id),
  duration_id: doc.duration_id?._id
    ? {
        _id: String(doc.duration_id._id),
        label: doc.duration_id.label,
        type: doc.duration_id.type,
        totalMonths: doc.duration_id.totalMonths,
        totalDays: doc.duration_id.totalDays,
      }
    : String(doc.duration_id),
  amount: doc.amount,
  currency: doc.currency,
  status: doc.status,
  period_start: doc.period_start || null,
  period_end: doc.period_end || null,
  paid_at: doc.paid_at || null,
  expires_at: doc.expires_at || null,
  failure_reason: doc.failure_reason || "",
  gateway: doc.gateway || null,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
});

const markSubscriptionPaid = async ({
  subscription_payment_id,
  gateway_payment_id,
  method,
  signature,
  eventId,
}) => {
  return runInTransaction(async (session) => {
    const subPayment = await SubscriptionPayment.findOne({
      _id: subscription_payment_id,
    })
      .session(session)
      .exec();

    if (!subPayment) {
      throw new AppError(404, "Subscription payment not found");
    }

    if (subPayment.status === "paid") {
      const populatedPaid = await SubscriptionPayment.findById(subPayment._id)
        .populate("package_id", "name plan price packageType")
        .populate(
          "duration_id",
          "label type years months days totalMonths totalDays",
        )
        .session(session)
        .lean()
        .exec();

      return { payment: populatedPaid, changed: false };
    }

    if (subPayment.status !== "pending") {
      throw new AppError(409, `Subscription payment is ${subPayment.status}`);
    }

    const durationDoc = await PlanDuration.findById(subPayment.duration_id)
      .session(session)
      .lean()
      .exec();

    const userDoc = await User.findById(subPayment.user_id)
      .session(session)
      .exec();

    if (!userDoc) {
      throw new AppError(404, "Admin user not found");
    }

    const now = new Date();
    // Extend from current future expiry if already active, otherwise start from now
    const baseStart =
      userDoc.isSubscribed &&
      userDoc.subscriptionExpiresAt &&
      new Date(userDoc.subscriptionExpiresAt) > now
        ? new Date(userDoc.subscriptionExpiresAt)
        : now;

    const periodEnd = calculatePeriodEnd(baseStart, durationDoc);

    subPayment.status = "paid";
    subPayment.paid_at = now;
    subPayment.period_start = baseStart;
    subPayment.period_end = periodEnd;
    subPayment.gateway = {
      ...(subPayment.gateway?.toObject?.() || subPayment.gateway || {}),
      provider: "razorpay",
      payment_ref: gateway_payment_id,
      method: method || null,
      signature: signature || subPayment.gateway?.signature || null,
      last_event_id: eventId || subPayment.gateway?.last_event_id || null,
    };

    await subPayment.save({ session });

    userDoc.isSubscribed = true;
    userDoc.subscriptionExpiresAt = periodEnd;
    userDoc.activePackageId = subPayment.package_id;
    userDoc.activeSubscriptionPaymentId = subPayment._id;
    await userDoc.save({ session });

    const populated = await SubscriptionPayment.findById(subPayment._id)
      .populate("package_id", "name plan price packageType")
      .populate(
        "duration_id",
        "label type years months days totalMonths totalDays",
      )
      .session(session)
      .lean()
      .exec();

    return { payment: populated, changed: true };
  });
};

export const SubscriptionService = {
  getAdminPackages: async () => {
    const packages = await Package.find({
      packageType: "admin",
      status: "active",
    })
      .populate(
        "duration",
        "label type years months days totalMonths totalDays isActive",
      )
      .sort({ price: 1, createdAt: -1 })
      .lean()
      .exec();

    return packages;
  },

  getMySubscriptionStatus: async ({ user_id }) => {
    const userId = toObjectId(user_id, "user_id");

    const user = await User.findById(userId)
      .select(
        "user_id name email role isSubscribed subscriptionExpiresAt activePackageId activeSubscriptionPaymentId",
      )
      .populate(
        "activePackageId",
        "name plan price compareAtPrice packageType isRecommended content",
      )
      .populate(
        "activeSubscriptionPaymentId",
        "amount currency status period_start period_end paid_at",
      )
      .lean()
      .exec();

    if (!user) {
      throw new AppError(404, "Admin user not found");
    }

    const now = new Date();
    const isExpired =
      user.subscriptionExpiresAt && new Date(user.subscriptionExpiresAt) <= now;

    if (user.isSubscribed && isExpired) {
      await User.updateOne(
        { _id: userId },
        { $set: { isSubscribed: false } },
      ).exec();
      user.isSubscribed = false;
    }

    return {
      isSubscribed: Boolean(user.isSubscribed),
      subscriptionExpiresAt: user.subscriptionExpiresAt || null,
      activePackage: user.activePackageId || null,
      latestPayment: user.activeSubscriptionPaymentId || null,
    };
  },

  createSubscriptionOrder: async ({ user_id, package_id }) => {
    const userId = toObjectId(user_id, "user_id");
    const packageId = toObjectId(package_id, "package_id");

    const user = await User.findById(userId)
      .select("_id role status")
      .lean()
      .exec();
    if (!user) {
      throw new AppError(404, "Admin user not found");
    }

    const pkg = await Package.findOne({
      _id: packageId,
      packageType: "admin",
      status: "active",
    })
      .populate("duration")
      .lean()
      .exec();

    if (!pkg) {
      throw new AppError(404, "Active admin package not found");
    }

    if (!pkg.duration) {
      throw new AppError(400, "Package duration is missing");
    }

    const expiryMinutes = Number(process.env.SUBSCRIPTION_EXPIRY_MINUTES) || 30;
    const expiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000);
    const currency = "INR";

    const subPayment = await SubscriptionPayment.create({
      user_id: userId,
      package_id: pkg._id,
      duration_id: pkg.duration._id,
      amount: pkg.price,
      currency,
      status: "pending",
      expires_at: expiresAt,
      gateway: { provider: "razorpay" },
    });

    const rzpOrder = await RazorpayService.createOrder({
      amount: pkg.price,
      currency,
      receipt: `sub_${String(subPayment._id).slice(-24)}`,
      notes: {
        subscription_payment_id: String(subPayment._id),
        package_id: String(pkg._id),
        user_id: String(userId),
      },
    });

    const updated = await SubscriptionPayment.findByIdAndUpdate(
      subPayment._id,
      {
        $set: {
          "gateway.provider": "razorpay",
          "gateway.order_ref": rzpOrder.id,
        },
      },
      { new: true },
    )
      .lean()
      .exec();

    return {
      key_id: RazorpayService.getKeyId(),
      subscription_payment_id: String(updated._id),
      package_id: String(pkg._id),
      package_name: pkg.name,
      duration_label: pkg.duration.label,
      razorpay_order_id: rzpOrder.id,
      amount: updated.amount,
      amount_minor: RazorpayService.toMinorUnit(updated.amount),
      currency: updated.currency,
      expires_at: updated.expires_at,
    };
  },

  verifySubscriptionPayment: async ({
    user_id,
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature,
  }) => {
    const userId = toObjectId(user_id, "user_id");

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      throw new AppError(
        400,
        "razorpay_order_id, razorpay_payment_id, and razorpay_signature are required",
      );
    }

    const isValidSignature = RazorpayService.verifyCheckoutSignature({
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
    });

    if (!isValidSignature) {
      throw new AppError(400, "Invalid payment signature");
    }

    const subPayment = await SubscriptionPayment.findOne({
      "gateway.order_ref": razorpay_order_id,
      user_id: userId,
    })
      .lean()
      .exec();

    if (!subPayment) {
      throw new AppError(404, "Subscription payment not found");
    }

    if (subPayment.status === "paid") {
      const existingPaid = await SubscriptionPayment.findById(subPayment._id)
        .populate("package_id", "name plan price packageType")
        .populate(
          "duration_id",
          "label type years months days totalMonths totalDays",
        )
        .lean()
        .exec();

      return {
        payment: mapSubscriptionPayment(existingPaid),
        isSubscribed: true,
      };
    }

    if (subPayment.status !== "pending") {
      throw new AppError(409, `Subscription payment is ${subPayment.status}`);
    }

    const rzpPayment = await RazorpayService.fetchPayment(razorpay_payment_id);

    if (
      rzpPayment.order_id !== razorpay_order_id ||
      Number(rzpPayment.amount) !==
        RazorpayService.toMinorUnit(subPayment.amount)
    ) {
      throw new AppError(
        400,
        "Payment details do not match the subscription order",
      );
    }

    if (rzpPayment.status !== "captured") {
      throw new AppError(
        409,
        "Payment is not captured yet. Please wait or try again",
      );
    }

    const result = await markSubscriptionPaid({
      subscription_payment_id: subPayment._id,
      gateway_payment_id: razorpay_payment_id,
      method: rzpPayment.method,
      signature: razorpay_signature,
    });

    return {
      payment: mapSubscriptionPayment(result.payment),
      isSubscribed: true,
    };
  },

  handleRazorpayCaptured: async ({ rzpPayment, eventId }) => {
    const subPayment = await SubscriptionPayment.findOne({
      "gateway.order_ref": rzpPayment.order_id,
    })
      .lean()
      .exec();

    if (!subPayment) return "unknown_subscription_order";

    if (eventId && subPayment.gateway?.last_event_id === eventId) {
      return "duplicate";
    }

    if (subPayment.status === "paid") {
      return "already_paid";
    }

    if (
      Number(rzpPayment.amount) !==
      RazorpayService.toMinorUnit(subPayment.amount)
    ) {
      console.error(
        "[subscription-webhook] amount mismatch",
        String(subPayment._id),
      );
      return "amount_mismatch";
    }

    if (subPayment.status === "pending") {
      await markSubscriptionPaid({
        subscription_payment_id: subPayment._id,
        gateway_payment_id: rzpPayment.id,
        method: rzpPayment.method,
        eventId,
      });
      return "paid";
    }

    return "ignored_status";
  },

  handleRazorpayFailed: async ({ rzpPayment }) => {
    await SubscriptionPayment.updateOne(
      { "gateway.order_ref": rzpPayment.order_id, status: "pending" },
      {
        $set: {
          status: "failed",
          failure_reason: String(
            rzpPayment.error_description || "Payment failed",
          ).slice(0, 500),
          "gateway.error_code": rzpPayment.error_code || null,
        },
      },
    );
    return "failed_recorded";
  },

  listMySubscriptionPayments: async ({ user_id, status, page, limit }) => {
    const userId = toObjectId(user_id, "user_id");
    const filter = { user_id: userId };

    if (status && String(status).trim()) {
      const normalizedStatus = String(status).trim().toLowerCase();
      if (!SUBSCRIPTION_PAYMENT_STATUSES.includes(normalizedStatus)) {
        throw new AppError(400, "Invalid subscription payment status");
      }
      filter.status = normalizedStatus;
    }

    const pagination = parsePagination({ page, limit });
    const [payments, total] = await Promise.all([
      SubscriptionPayment.find(filter)
        .populate("package_id", "name plan price packageType")
        .populate(
          "duration_id",
          "label type years months days totalMonths totalDays",
        )
        .sort({ createdAt: -1, _id: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .lean()
        .exec(),
      SubscriptionPayment.countDocuments(filter).exec(),
    ]);

    return {
      payments: payments.map(mapSubscriptionPayment),
      pagination: buildPagination(total, pagination),
    };
  },

  activateFreeTrial: async ({ user_id, package_id }) => {
    const userId = toObjectId(user_id, "user_id");
    const packageId = toObjectId(package_id, "package_id");

    const pkg = await Package.findOne({
      _id: packageId,
      packageType: "admin",
      status: "active",
    })
      .populate("duration")
      .lean()
      .exec();

    if (!pkg) {
      throw new AppError(404, "Active admin package not found");
    }

    if (!pkg.duration) {
      throw new AppError(400, "Package duration is missing");
    }

    if (Number(pkg.price) > 0) {
      throw new AppError(400, "Selected package is not a free trial plan");
    }

    return runInTransaction(async (session) => {
      const userDoc = await User.findById(userId).session(session).exec();

      if (!userDoc) {
        throw new AppError(404, "Admin user not found");
      }

      const now = new Date();
      const baseStart =
        userDoc.isSubscribed &&
        userDoc.subscriptionExpiresAt &&
        new Date(userDoc.subscriptionExpiresAt) > now
          ? new Date(userDoc.subscriptionExpiresAt)
          : now;

      const periodEnd = calculatePeriodEnd(baseStart, pkg.duration);

      const [subPayment] = await SubscriptionPayment.create(
        [
          {
            user_id: userId,
            package_id: pkg._id,
            duration_id: pkg.duration._id,
            amount: 0,
            currency: "INR",
            status: "paid",
            period_start: baseStart,
            period_end: periodEnd,
            paid_at: now,
            expires_at: periodEnd,
            gateway: {
              provider: "free_trial",
              order_ref: null,
              payment_ref: null,
              method: "free_trial",
              signature: null,
              last_event_id: null,
              error_code: null,
            },
          },
        ],
        { session },
      );

      userDoc.isSubscribed = true;
      userDoc.subscriptionExpiresAt = periodEnd;
      userDoc.activePackageId = pkg._id;
      userDoc.activeSubscriptionPaymentId = subPayment._id;
      await userDoc.save({ session });

      const populatedPayment = await SubscriptionPayment.findById(
        subPayment._id,
      )
        .populate("package_id", "name plan price packageType")
        .populate(
          "duration_id",
          "label type years months days totalMonths totalDays",
        )
        .session(session)
        .lean()
        .exec();

      return {
        payment: mapSubscriptionPayment(populatedPayment),
        isSubscribed: true,
        subscriptionExpiresAt: periodEnd,
      };
    });
  },
};

export default SubscriptionService;
