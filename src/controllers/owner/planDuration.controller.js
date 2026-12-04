import { sendError, sendSuccess } from "../../helpers/response.helper.js";
import PlanDurationService from "../../services/planDuration.service.js";

const handlePlanDurationError = (res, err, fallback) => {
  const message = err?.message || fallback;

  if (message === "Plan duration not found") {
    return sendError(res, {
      code: 404,
      message,
    });
  }

  if (message === "Plan duration already exists") {
    return sendError(res, {
      code: 409,
      message,
    });
  }

  return sendError(res, {
    code: 400,
    message,
  });
};

export const PlanDurationController = {
  getPlanDurations: async (req, res) => {
    try {
      const { page, limit, search, type, isActive } = req.query;
      const data = await PlanDurationService.getPlanDurations({
        page,
        limit,
        search,
        type,
        isActive,
      });

      return sendSuccess(res, {
        message: "Plan durations fetched successfully",
        data,
      });
    } catch (err) {
      return handlePlanDurationError(
        res,
        err,
        "Unable to fetch plan durations",
      );
    }
  },

  getPlanDurationById: async (req, res) => {
    try {
      const data = await PlanDurationService.getPlanDurationById({
        duration_id: req.params._id,
      });

      return sendSuccess(res, {
        message: "Plan duration fetched successfully",
        data,
      });
    } catch (err) {
      return handlePlanDurationError(res, err, "Unable to fetch plan duration");
    }
  },

  createPlanDuration: async (req, res) => {
    try {
      const { label, type, years, months, days, isActive } = req.body || {};
      const data = await PlanDurationService.createPlanDuration({
        label,
        type,
        years,
        months,
        days,
        isActive,
      });

      return sendSuccess(res, {
        message: "Plan duration created successfully",
        data,
      });
    } catch (err) {
      console.log("error", err);
      return handlePlanDurationError(res, err, "Plan duration creation failed");
    }
  },

  updatePlanDuration: async (req, res) => {
    try {
      const { label, type, years, months, days, isActive } = req.body || {};
      const data = await PlanDurationService.updatePlanDuration({
        duration_id: req.params._id,
        label,
        type,
        years,
        months,
        days,
        isActive,
      });

      return sendSuccess(res, {
        message: "Plan duration updated successfully",
        data,
      });
    } catch (err) {
      return handlePlanDurationError(res, err, "Plan duration update failed");
    }
  },

  togglePlanDurationStatus: async (req, res) => {
    try {
      const data = await PlanDurationService.togglePlanDurationStatus({
        duration_id: req.params._id,
      });

      return sendSuccess(res, {
        message: "Plan duration status updated successfully",
        data,
      });
    } catch (err) {
      return handlePlanDurationError(res, err, "Status update failed");
    }
  },

  deletePlanDuration: async (req, res) => {
    try {
      const data = await PlanDurationService.deletePlanDuration({
        duration_id: req.params._id,
      });

      return sendSuccess(res, {
        message: "Plan duration deleted successfully",
        data,
      });
    } catch (err) {
      return handlePlanDurationError(res, err, "Plan duration deletion failed");
    }
  },
};

export default PlanDurationController;
