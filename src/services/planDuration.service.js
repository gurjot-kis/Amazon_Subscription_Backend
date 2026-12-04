import PlanDuration from "../models/planDuration.model.js";
import Package from "../models/package.model.js";
import { toObjectId } from "../utils/object-id.js";

const normalizeLabel = (value) => String(value).trim();
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parseBooleanFilter = (value) => {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === "1" || value === 1) return true;
  if (value === "false" || value === "0" || value === 0) return false;
  return undefined;
};

const parseNonNegativeNumber = (value, fieldName) => {
  const num = Number(value);
  if (Number.isNaN(num) || num < 0) {
    throw new Error(`${fieldName} must be a non-negative number`);
  }
  return num;
};

export const PlanDurationService = {
  getPlanDurations: async ({
    page = 1,
    limit = 10,
    search = "",
    type,
    isActive,
  } = {}) => {
    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
    const skip = (parsedPage - 1) * parsedLimit;

    const filter = {};

    if (search && String(search).trim()) {
      const regex = new RegExp(escapeRegex(String(search).trim()), "i");
      filter.$or = [{ label: regex }, { type: regex }];
    }

    if (type && String(type).trim()) {
      filter.type = String(type).trim().toLowerCase();
    }

    const parsedActive = parseBooleanFilter(isActive);
    if (parsedActive !== undefined) {
      filter.isActive = parsedActive;
    }

    const [durations, total] = await Promise.all([
      PlanDuration.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parsedLimit)
        .lean()
        .exec(),
      PlanDuration.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / parsedLimit);

    return {
      durations,
      pagination: {
        total,
        page: parsedPage,
        limit: parsedLimit,
        totalPages,
        hasNextPage: parsedPage < totalPages,
        hasPrevPage: parsedPage > 1,
      },
    };
  },

  getPlanDurationById: async ({ duration_id }) => {
    if (!duration_id) throw new Error("duration_id is required");
    toObjectId(duration_id);

    const duration = await PlanDuration.findById(duration_id).lean().exec();
    if (!duration) {
      throw new Error("Plan duration not found");
    }

    return duration;
  },

  createPlanDuration: async ({
    label,
    type,
    years = 0,
    months = 0,
    days = 0,
    isActive = true,
  }) => {
    if (!label || !type) {
      throw new Error("label and type are required");
    }

    const normalizedLabel = normalizeLabel(label);
    const normalizedType = String(type).trim().toLowerCase();

    if (!["day", "month", "year"].includes(normalizedType)) {
      throw new Error("type must be one of: day, month, year");
    }

    const existing = await PlanDuration.findOne({
      label: new RegExp(`^${escapeRegex(normalizedLabel)}$`, "i"),
      type: normalizedType,
    }).exec();

    if (existing) {
      throw new Error("Plan duration already exists");
    }

    const parsedYears = parseNonNegativeNumber(years, "years");
    const parsedMonths = parseNonNegativeNumber(months, "months");
    const parsedDays = parseNonNegativeNumber(days, "days");
    const parsedActive = parseBooleanFilter(isActive);

    const duration = await PlanDuration.create({
      label: normalizedLabel,
      type: normalizedType,
      years: parsedYears,
      months: parsedMonths,
      days: parsedDays,
      isActive: parsedActive !== undefined ? parsedActive : true,
    });

    return duration.toObject();
  },

  updatePlanDuration: async ({
    duration_id,
    label,
    type,
    years,
    months,
    days,
    isActive,
  }) => {
    if (!duration_id) throw new Error("duration_id is required");
    toObjectId(duration_id);

    if (
      label === undefined &&
      type === undefined &&
      years === undefined &&
      months === undefined &&
      days === undefined &&
      isActive === undefined
    ) {
      throw new Error("At least one field is required to update");
    }

    const duration = await PlanDuration.findById(duration_id).exec();
    if (!duration) {
      throw new Error("Plan duration not found");
    }

    const nextLabel =
      label !== undefined ? normalizeLabel(label) : duration.label;
    const nextType =
      type !== undefined ? String(type).trim().toLowerCase() : duration.type;

    if (!["day", "month", "year"].includes(nextType)) {
      throw new Error("type must be one of: day, month, year");
    }

    if (label !== undefined || type !== undefined) {
      const duplicate = await PlanDuration.findOne({
        _id: { $ne: duration_id },
        label: new RegExp(`^${escapeRegex(nextLabel)}$`, "i"),
        type: nextType,
      }).exec();

      if (duplicate) {
        throw new Error("Plan duration already exists");
      }
    }

    duration.label = nextLabel;
    duration.type = nextType;

    if (years !== undefined) {
      duration.years = parseNonNegativeNumber(years, "years");
    }
    if (months !== undefined) {
      duration.months = parseNonNegativeNumber(months, "months");
    }
    if (days !== undefined) {
      duration.days = parseNonNegativeNumber(days, "days");
    }
    if (isActive !== undefined) {
      const parsedActive = parseBooleanFilter(isActive);
      if (parsedActive === undefined) {
        throw new Error("isActive must be a boolean");
      }
      duration.isActive = parsedActive;
    }

    // Uses .save() so pre("save") recalculates totalMonths and totalDays
    await duration.save();

    return duration.toObject();
  },

  togglePlanDurationStatus: async ({ duration_id }) => {
    if (!duration_id) throw new Error("duration_id is required");
    toObjectId(duration_id);

    const duration = await PlanDuration.findById(duration_id).exec();
    if (!duration) {
      throw new Error("Plan duration not found");
    }

    duration.isActive = !duration.isActive;
    await duration.save();

    return duration.toObject();
  },

  deletePlanDuration: async ({ duration_id }) => {
    if (!duration_id) throw new Error("duration_id is required");
    toObjectId(duration_id);

    const duration = await PlanDuration.findById(duration_id).exec();
    if (!duration) {
      throw new Error("Plan duration not found");
    }

    const inUse = await Package.exists({ duration: duration_id });
    if (inUse) {
      throw new Error("Cannot delete plan duration assigned to a package");
    }

    await PlanDuration.deleteOne({ _id: duration_id }).exec();
    return { duration_id };
  },
};

export default PlanDurationService;
