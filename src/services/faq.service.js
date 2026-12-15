import mongoose from "mongoose";
import Help from "../models/help.model.js";
import Store from "../models/store.model.js";
import User from "../models/user.model.js";
import { paginateAggregate } from "./pagination.service.js";

const validateFaq = ({ question, answer }) => {
  if (typeof question !== "string" || !question.trim()) {
    const error = new Error("Question is required");
    error.statusCode = 400;
    throw error;
  }

  if (typeof answer !== "string" || !answer.trim()) {
    const error = new Error("Answer is required");
    error.statusCode = 400;
    throw error;
  }

  return {
    question: question.trim(),
    answer: answer.trim(),
  };
};

const validateFaqId = (faqId) => {
  if (!mongoose.isValidObjectId(faqId)) {
    const error = new Error("Invalid FAQ ID");
    error.statusCode = 400;
    throw error;
  }
};

const toAdminId = (admin_id) => {
  if (!mongoose.isValidObjectId(admin_id)) {
    const error = new Error("Invalid admin ID");
    error.statusCode = 400;
    throw error;
  }
  return new mongoose.Types.ObjectId(admin_id);
};

export const HelpService = {
  createFaq: async (admin_id, faqData) => {
    const adminId = toAdminId(admin_id);
    const faq = validateFaq(faqData ?? {});
    return await Help.create({ ...faq, admin_id: adminId });
  },
  getAllFaqs: async (admin_id, { page = 1, limit = 10 } = {}) => {
    const adminId = toAdminId(admin_id);

    page = Number(page);
    limit = Number(limit);

    if (
      !Number.isInteger(page) ||
      !Number.isInteger(limit) ||
      page < 1 ||
      limit < 1
    ) {
      const error = new Error("Page and limit must be positive integers");
      error.statusCode = 400;
      throw error;
    }

    limit = Math.min(limit, 100);

    const pipeline = [
      {
        $match: {
          admin_id: adminId,
        },
      },
      {
        $sort: {
          createdAt: -1,
          _id: -1,
        },
      },
    ];

    return await paginateAggregate(Help, pipeline, {
      page,
      limit,
    });
  },

  getFaqById: async (admin_id, faqId) => {
    validateFaqId(faqId);

    const faq = await Help.findOne({
      _id: faqId,
      admin_id: toAdminId(admin_id),
    }).lean();

    if (!faq) {
      const error = new Error("FAQ not found");
      error.statusCode = 404;
      throw error;
    }

    return faq;
  },

  updateFaq: async (admin_id, faqId, faqData) => {
    validateFaqId(faqId);
    const faqFields = validateFaq(faqData ?? {});

    const faq = await Help.findOneAndUpdate(
      { _id: faqId, admin_id: toAdminId(admin_id) },
      { $set: faqFields },
      { new: true, runValidators: true },
    );

    if (!faq) {
      const error = new Error("FAQ not found");
      error.statusCode = 404;
      throw error;
    }

    return faq;
  },

  toggleFaqStatus: async (admin_id, faqId) => {
    validateFaqId(faqId);

    const faq = await Help.findOne({
      _id: faqId,
      admin_id: toAdminId(admin_id),
    });

    if (!faq) {
      const error = new Error("FAQ not found");
      error.statusCode = 404;
      throw error;
    }

    faq.status = faq.status === "active" ? "inactive" : "active";

    await faq.save();

    return faq;
  },

  deleteFaq: async (admin_id, faqId) => {
    validateFaqId(faqId);

    const faq = await Help.findOneAndDelete({
      _id: faqId,
      admin_id: toAdminId(admin_id),
    });

    if (!faq) {
      const error = new Error("FAQ not found");
      error.statusCode = 404;
      throw error;
    }

    return faq;
  },

  getActiveFaqsForMobile: async ({ store_id } = {}) => {
    if (!mongoose.isValidObjectId(store_id)) {
      const error = new Error("Valid store ID is required");
      error.statusCode = 400;
      throw error;
    }

    const store = await Store.findById(store_id).select("vendor_id").lean();
    const vendor =
      store && (await User.findById(store.vendor_id).select("admin_id").lean());
    if (!vendor?.admin_id) {
      const error = new Error("Store is not available");
      error.statusCode = 404;
      throw error;
    }

    return await Help.find({ admin_id: vendor.admin_id, status: "active" })
      .select("question answer")
      .sort({ createdAt: -1, _id: -1 })
      .lean();
  },
};

export default HelpService;
