import { sendError, sendSuccess } from "../../helpers/response.helper.js";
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
  listAdminSubscriptions: async (req, res) => {
    try {
      const { search, page, limit } = req.query;

      const data = await SubscriptionService.listAdminSubscriptions({
        search,
        page,
        limit,
      });

      return sendSuccess(res, {
        message: "Admin subscriptions fetched successfully",
        data,
      });
    } catch (error) {
      return handleSubscriptionError(
        res,
        err,
        "Unable to fetch admin subscriptions",
      );
    }
  },

  activateManualSubscription: async (req, res) => {
    try {
      const { admin_id, package_id, transaction_id, method } = req.body;

      const data = await SubscriptionService.activateManualSubscription({
        admin_id,
        package_id,
        transaction_id,
        method,
      });

      return sendSuccess(res, {
        message: "Subscription activated successfully",
        data,
      });
    } catch (error) {
      return handleSubscriptionError(
        res,
        err,
        "Unable to activate admin subscription",
      );
    }
  },

  updateManualTransactionId: async (req, res) => {
    try {
      const { payment_id } = req.params;
      const { transaction_id } = req.body;

      const data = await SubscriptionService.updateManualTransactionId({
        payment_id,
        transaction_id,
      });

      return sendSuccess(res, {
        message: "Transaction id updated successfully",
        data,
      });
    } catch (error) {
      return handleSubscriptionError(
        res,
        err,
        "Unable to update transaction id",
      );
    }
  },
};

export default SubscriptionController;
