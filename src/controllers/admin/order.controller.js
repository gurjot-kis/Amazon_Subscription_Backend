import OrderService from "../../services/order.service.js";
import { sendSuccess } from "../../helpers/response.helper.js";

export const OrderController = {
  getStoreOrderCounts: async (req, res, next) => {
    try {
      const data = await OrderService.getStoreOrderCounts(req.user._id, {
        search: req.query.search,
        vendor_id: req.query.vendor_id,
        page: req.query.page,
        limit: req.query.limit,
      });
      return sendSuccess(res, { message: "Fetched successfully", data });
    } catch (err) {
      next(err);
    }
  },

  getVendorOrders: async (req, res, next) => {
    try {
      const data = await OrderService.listOrdersByVendorForAdmin(req.user._id, {
        vendor_id: req.params.vendor_id,
        store_id: req.query.store_id,
        status: req.query.status,
        search: req.query.search,
        page: req.query.page,
        limit: req.query.limit,
      });
      return sendSuccess(res, { message: "Fetched successfully", data });
    } catch (err) {
      next(err);
    }
  },

  getVendorOrderById: async (req, res, next) => {
    try {
      const data = await OrderService.getVendorOrderByIdForAdmin({
        admin_id: req.user._id,
        vendor_id: req.params.vendor_id,
        order_id: req.params.order_id,
      });
      return sendSuccess(res, { message: "Fetched successfully", data });
    } catch (err) {
      next(err);
    }
  },
};

export default OrderController;
