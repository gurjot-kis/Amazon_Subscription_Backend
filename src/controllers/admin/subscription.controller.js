import { sendSuccess, sendError } from "../../helpers/response.helper.js";
import SubscriptionService from "../../services/subscription.service.js";

const handleSubscriptionError = (res, err, fallback) => {
  const code = err?.statusCode || 400;
  const message = err?.message || fallback;

  return sendError(res, {
    code,
    message,
  });
};

export const SubscriptionController = {
  getAdminPackages: async (_req, res) => {
    try {
      const data = await SubscriptionService.getAdminPackages();

      return sendSuccess(res, {
        message: "Admin packages fetched successfully",
        data,
      });
    } catch (err) {
      return handleSubscriptionError(
        res,
        err,
        "Unable to fetch admin packages",
      );
    }
  },

  getMySubscriptionStatus: async (req, res) => {
    try {
      const data = await SubscriptionService.getMySubscriptionStatus({
        user_id: req.user._id,
      });

      return sendSuccess(res, {
        message: "Subscription status fetched successfully",
        data,
      });
    } catch (err) {
      return handleSubscriptionError(
        res,
        err,
        "Unable to fetch subscription status",
      );
    }
  },

  createSubscriptionOrder: async (req, res) => {
    try {
      const { package_id } = req.body || {};
      const data = await SubscriptionService.createSubscriptionOrder({
        user_id: req.user._id,
        package_id,
      });

      return sendSuccess(res, {
        message: "Subscription order created successfully",
        data,
      });
    } catch (err) {
      return handleSubscriptionError(
        res,
        err,
        "Unable to create subscription order",
      );
    }
  },

  verifySubscriptionPayment: async (req, res) => {
    try {
      const { razorpay_order_id, razorpay_payment_id, razorpay_signature } =
        req.body || {};

      const data = await SubscriptionService.verifySubscriptionPayment({
        user_id: req.user._id,
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
      });

      return sendSuccess(res, {
        message: "Subscription payment verified successfully",
        data,
      });
    } catch (err) {
      return handleSubscriptionError(
        res,
        err,
        "Subscription payment verification failed",
      );
    }
  },

  listMySubscriptionPayments: async (req, res) => {
    try {
      const { status, page, limit } = req.query;
      const data = await SubscriptionService.listMySubscriptionPayments({
        user_id: req.user._id,
        status,
        page,
        limit,
      });

      return sendSuccess(res, {
        message: "Subscription payments fetched successfully",
        data,
      });
    } catch (err) {
      return handleSubscriptionError(
        res,
        err,
        "Unable to fetch subscription payments",
      );
    }
  },

  activateFreeTrial: async (req, res) => {
    try {
      const { package_id } = req.body || {};
      const data = await SubscriptionService.activateFreeTrial({
        user_id: req.user._id,
        package_id,
      });

      return sendSuccess(res, {
        message: "Free trial activated successfully",
        data,
      });
    } catch (err) {
      return handleSubscriptionError(res, err, "Unable to activate free trial");
    }
  },
};

export default SubscriptionController;
