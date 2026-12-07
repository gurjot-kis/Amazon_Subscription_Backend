import Package from "../models/package.model.js";
import PlanDuration from "../models/planDuration.model.js";
import { toObjectId } from "../utils/object-id.js";

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const normalizePlanSlug = (value) =>
  String(value).trim().toLowerCase().replace(/\s+/g, "_");

const parseBoolean = (value) => {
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

const normalizeContentItems = (content) => {
  if (!Array.isArray(content)) {
    throw new Error("content must be an array");
  }

  return content.map((item, idx) => {
    const label = item?.label !== undefined ? String(item.label).trim() : "";
    if (!label) {
      throw new Error(`content[${idx}].label is required`);
    }

    return {
      label,
      iconUrl: item?.iconUrl ? String(item.iconUrl).trim() : "",
      info: item?.info ? String(item.info).trim() : "",
    };
  });
};

const DURATION_POPULATE_FIELDS =
  "label type years months days totalMonths totalDays isActive";

export const PackageService = {
  getPackages: async ({
    page = 1,
    limit = 10,
    search = "",
    packageType,
    duration,
    status,
    isRecommended,
  } = {}) => {
    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
    const skip = (parsedPage - 1) * parsedLimit;

    const filter = {};

    if (search && String(search).trim()) {
      const regex = new RegExp(escapeRegex(String(search).trim()), "i");
      filter.$or = [{ name: regex }, { plan: regex }];
    }

    if (packageType && String(packageType).trim()) {
      filter.packageType = String(packageType).trim().toLowerCase();
    }

    if (duration && String(duration).trim()) {
      toObjectId(duration);
      filter.duration = duration;
    }

    if (status && String(status).trim()) {
      filter.status = String(status).trim().toLowerCase();
    }

    const parsedRecommended = parseBoolean(isRecommended);
    if (parsedRecommended !== undefined) {
      filter.isRecommended = parsedRecommended;
    }

    const [packages, total] = await Promise.all([
      Package.find(filter)
        .populate("duration", DURATION_POPULATE_FIELDS)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parsedLimit)
        .lean()
        .exec(),
      Package.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / parsedLimit);

    return {
      packages,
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

  getPackageById: async ({ package_id }) => {
    if (!package_id) throw new Error("package_id is required");
    toObjectId(package_id);

    const pkg = await Package.findById(package_id)
      .populate("duration", DURATION_POPULATE_FIELDS)
      .lean()
      .exec();

    if (!pkg) {
      throw new Error("Package not found");
    }

    return pkg;
  },

  createPackage: async ({
    name,
    plan,
    price,
    compareAtPrice = null,
    duration,
    packageType,
    isRecommended = false,
    content = [],
    status = "active",
  }) => {
    if (!name || !plan || price === undefined || !duration || !packageType) {
      throw new Error(
        "name, plan, price, duration, and packageType are required",
      );
    }

    toObjectId(duration);
    const durationDoc = await PlanDuration.findById(duration).lean().exec();
    if (!durationDoc) {
      throw new Error("Plan duration not found");
    }

    const normalizedPlan = normalizePlanSlug(plan);
    const existingPlan = await Package.findOne({ plan: normalizedPlan }).exec();
    if (existingPlan) {
      throw new Error("Package plan identifier already exists");
    }

    const normalizedPackageType = String(packageType).trim().toLowerCase();
    if (!["admin", "vendor"].includes(normalizedPackageType)) {
      throw new Error("packageType must be either admin or vendor");
    }

    const normalizedStatus = String(status).trim().toLowerCase();
    if (!["active", "inactive"].includes(normalizedStatus)) {
      throw new Error("status must be either active or inactive");
    }

    const parsedPrice = parseNonNegativeNumber(price, "price");
    const parsedCompareAtPrice =
      compareAtPrice !== null &&
      compareAtPrice !== undefined &&
      String(compareAtPrice).trim() !== ""
        ? parseNonNegativeNumber(compareAtPrice, "compareAtPrice")
        : null;

    if (parsedCompareAtPrice !== null && parsedCompareAtPrice < parsedPrice) {
      throw new Error("compareAtPrice must be greater than or equal to price");
    }

    const parsedRecommended = parseBoolean(isRecommended);
    const nextRecommended =
      parsedRecommended !== undefined ? parsedRecommended : false;
    const normalizedContent = normalizeContentItems(content);

    if (nextRecommended) {
      await Package.updateMany(
        { packageType: normalizedPackageType, isRecommended: true },
        { $set: { isRecommended: false } },
      ).exec();
    }

    const created = await Package.create({
      name: String(name).trim(),
      plan: normalizedPlan,
      price: parsedPrice,
      compareAtPrice: parsedCompareAtPrice,
      duration,
      packageType: normalizedPackageType,
      isRecommended: nextRecommended,
      content: normalizedContent,
      status: normalizedStatus,
    });

    return Package.findById(created._id)
      .populate("duration", DURATION_POPULATE_FIELDS)
      .lean()
      .exec();
  },

  updatePackage: async ({
    package_id,
    name,
    plan,
    price,
    compareAtPrice,
    duration,
    packageType,
    isRecommended,
    content,
    status,
  }) => {
    if (!package_id) throw new Error("package_id is required");
    toObjectId(package_id);

    if (
      name === undefined &&
      plan === undefined &&
      price === undefined &&
      compareAtPrice === undefined &&
      duration === undefined &&
      packageType === undefined &&
      isRecommended === undefined &&
      content === undefined &&
      status === undefined
    ) {
      throw new Error("At least one field is required to update");
    }

    const pkg = await Package.findById(package_id).exec();
    if (!pkg) {
      throw new Error("Package not found");
    }

    if (name !== undefined) {
      const trimmedName = String(name).trim();
      if (!trimmedName) throw new Error("name cannot be empty");
      pkg.name = trimmedName;
    }

    if (plan !== undefined) {
      const normalizedPlan = normalizePlanSlug(plan);
      if (!normalizedPlan) throw new Error("plan cannot be empty");

      const duplicate = await Package.findOne({
        _id: { $ne: package_id },
        plan: normalizedPlan,
      }).exec();
      if (duplicate) {
        throw new Error("Package plan identifier already exists");
      }
      pkg.plan = normalizedPlan;
    }

    if (duration !== undefined) {
      toObjectId(duration);
      const durationDoc = await PlanDuration.findById(duration).lean().exec();
      if (!durationDoc) {
        throw new Error("Plan duration not found");
      }
      pkg.duration = duration;
    }

    if (packageType !== undefined) {
      const normalizedPackageType = String(packageType).trim().toLowerCase();
      if (!["admin", "vendor"].includes(normalizedPackageType)) {
        throw new Error("packageType must be either admin or vendor");
      }
      pkg.packageType = normalizedPackageType;
    }

    if (price !== undefined) {
      pkg.price = parseNonNegativeNumber(price, "price");
    }

    if (compareAtPrice !== undefined) {
      pkg.compareAtPrice =
        compareAtPrice === null || String(compareAtPrice).trim() === ""
          ? null
          : parseNonNegativeNumber(compareAtPrice, "compareAtPrice");
    }

    if (pkg.compareAtPrice !== null && pkg.compareAtPrice < pkg.price) {
      throw new Error("compareAtPrice must be greater than or equal to price");
    }
    if (isRecommended !== undefined) {
      const parsedRecommended = parseBoolean(isRecommended);
      if (parsedRecommended === undefined) {
        throw new Error("isRecommended must be a boolean");
      }

      if (parsedRecommended) {
        await Package.updateMany(
          {
            _id: { $ne: pkg._id },
            packageType: pkg.packageType,
            isRecommended: true,
          },
          { $set: { isRecommended: false } },
        ).exec();
      }

      pkg.isRecommended = parsedRecommended;
    }

    if (content !== undefined) {
      pkg.content = normalizeContentItems(content);
    }

    if (status !== undefined) {
      const normalizedStatus = String(status).trim().toLowerCase();
      if (!["active", "inactive"].includes(normalizedStatus)) {
        throw new Error("status must be either active or inactive");
      }
      pkg.status = normalizedStatus;
    }

    await pkg.save();

    return Package.findById(pkg._id)
      .populate("duration", DURATION_POPULATE_FIELDS)
      .lean()
      .exec();
  },

  togglePackageStatus: async ({ package_id }) => {
    if (!package_id) throw new Error("package_id is required");
    toObjectId(package_id);

    const pkg = await Package.findById(package_id).exec();
    if (!pkg) {
      throw new Error("Package not found");
    }

    pkg.status = pkg.status === "active" ? "inactive" : "active";
    await pkg.save();

    return Package.findById(pkg._id)
      .populate("duration", DURATION_POPULATE_FIELDS)
      .lean()
      .exec();
  },

  deletePackage: async ({ package_id }) => {
    if (!package_id) throw new Error("package_id is required");
    toObjectId(package_id);

    const pkg = await Package.findById(package_id).exec();
    if (!pkg) {
      throw new Error("Package not found");
    }

    await Package.deleteOne({ _id: package_id }).exec();
    return { package_id };
  },
};

export default PackageService;
