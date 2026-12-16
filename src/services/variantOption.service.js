import VariantOption from "../models/variantOption.model.js";
import VariantType from "../models/variantType.model.js";
import { paginateAggregate } from "./pagination.service.js";
import { toObjectId } from "../utils/object-id.js";

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const exactRegex = (v) => new RegExp(`^${escapeRegex(String(v).trim())}$`, "i");

const notFound = () => ({ code: 404, message: "Variant option not found" });
const typeNotFound = () => ({ code: 404, message: "Variant type not found" });

const getOwnedType = async (admin_id, variant_type_id) => {
  const type = await VariantType.findOne({
    _id: toObjectId(variant_type_id, "variant type ID"),
    admin_id: toObjectId(admin_id, "admin_id"),
  });
  if (!type) throw typeNotFound();
  return type;
};

const getAdminTypeIds = (admin_id) =>
  VariantType.find({ admin_id: toObjectId(admin_id, "admin_id") }).distinct(
    "_id",
  );

const ownedOptionFilter = async (admin_id, id) => ({
  _id: toObjectId(id, "variant option ID"),
  variant_type_id: { $in: await getAdminTypeIds(admin_id) },
});

const metaToObject = (meta) =>
  meta instanceof Map
    ? Object.fromEntries(meta)
    : meta && typeof meta === "object"
      ? meta
      : {};

export const VariantOptionService = {
  createVariantOptionService: async (admin_id, data = {}) => {
    const { variant_type_id, value, label, meta } = data;
    if (!value || !String(value).trim()) {
      throw { code: 400, message: "Value is required" };
    }
    const cleanValue = String(value).trim();

    const variantType = await getOwnedType(admin_id, variant_type_id);

    const existing = await VariantOption.exists({
      variant_type_id: variantType._id,
      value: exactRegex(cleanValue),
    });
    if (existing) {
      throw {
        code: 409,
        message: `Option "${cleanValue}" already exists under this variant type`,
      };
    }

    const last = await VariantOption.findOne({
      variant_type_id: variantType._id,
    })
      .sort({ display_order: -1 })
      .select("display_order")
      .lean();

    const variantOption = await VariantOption.create({
      variant_type_id: variantType._id,
      value: cleanValue,
      label: label || cleanValue,
      display_order: last ? last.display_order + 1 : 1,
      meta:
        meta && typeof meta === "object"
          ? new Map(Object.entries(meta))
          : new Map(),
    });

    await variantOption.populate("variant_type_id", "name slug");

    const result = variantOption.toObject();
    result.meta = metaToObject(variantOption.meta);
    return result;
  },

  getAllVariantOptionsService: async (admin_id, query = {}) => {
    const { page = 1, limit = 10, status, search, variant_type_id } = query;

    const adminTypeIds = await getAdminTypeIds(admin_id);
    const filter = { variant_type_id: { $in: adminTypeIds } };

    if (variant_type_id) {
      const requested = toObjectId(variant_type_id, "variant type ID");
      if (!adminTypeIds.some((t) => t.equals(requested))) throw typeNotFound();
      filter.variant_type_id = requested;
    }
    if (status) filter.status = status;
    if (search) {
      const rx = { $regex: escapeRegex(search), $options: "i" };
      filter.$or = [{ value: rx }, { label: rx }];
    }

    const pipeline = [
      { $match: filter },
      {
        $lookup: {
          from: "varianttypes",
          localField: "variant_type_id",
          foreignField: "_id",
          as: "variant_type_id",
        },
      },
      {
        $unwind: { path: "$variant_type_id", preserveNullAndEmptyArrays: true },
      },
      {
        $project: {
          value: 1,
          label: 1,
          slug: 1,
          display_order: 1,
          status: 1,
          meta: 1,
          variant_type_id: {
            _id: "$variant_type_id._id",
            name: "$variant_type_id.name",
            slug: "$variant_type_id.slug",
          },
          createdAt: 1,
          updatedAt: 1,
        },
      },
      { $sort: { createdAt: -1 } },
    ];

    const result = await paginateAggregate(VariantOption, pipeline, {
      page: Number(page),
      limit: Number(limit),
    });

    result.data = result.data.map((item) => ({
      ...item,
      meta: metaToObject(item.meta),
    }));
    return result;
  },

  getVariantOptionByIdService: async (admin_id, id) => {
    const variantOption = await VariantOption.findOne(
      await ownedOptionFilter(admin_id, id),
    ).populate("variant_type_id", "name slug");
    if (!variantOption) throw notFound();
    return variantOption;
  },

  getVariantOptionsByTypeService: async (
    admin_id,
    variantTypeId,
    query = {},
  ) => {
    const variantType = await getOwnedType(admin_id, variantTypeId);

    const filter = { variant_type_id: variantType._id };
    if (query.status) filter.status = query.status;

    const variantOptions = await VariantOption.find(filter)
      .sort({ display_order: 1 })
      .populate("variant_type_id", "name slug");

    return { variantType, variantOptions };
  },

  updateVariantOptionService: async (admin_id, id, data = {}) => {
    const { value, label, display_order, meta } = data;
    const filter = await ownedOptionFilter(admin_id, id);

    const existing = await VariantOption.findOne(filter);
    if (!existing) throw notFound();

    const updateFields = {};

    if (value) {
      const cleanValue = String(value).trim();
      const dup = await VariantOption.exists({
        _id: { $ne: existing._id },
        variant_type_id: existing.variant_type_id,
        value: exactRegex(cleanValue),
      });
      if (dup) {
        throw {
          code: 409,
          message: `Option "${cleanValue}" already exists under this variant type`,
        };
      }
      updateFields.value = cleanValue;
    }
    if (label) updateFields.label = label;
    if (display_order) updateFields.display_order = display_order;
    if (meta && typeof meta === "object") {
      updateFields.meta = new Map(Object.entries(meta));
    }

    const updated = await VariantOption.findOneAndUpdate(
      { _id: existing._id },
      { $set: updateFields },
      { new: true, runValidators: true },
    ).populate("variant_type_id", "name slug");

    const result = updated.toObject();
    result.meta = metaToObject(updated.meta);
    return result;
  },

  updateVariantOptionStatusService: async (admin_id, id) => {
    const existing = await VariantOption.findOne(
      await ownedOptionFilter(admin_id, id),
    ).select("status");
    if (!existing) throw notFound();

    return VariantOption.findByIdAndUpdate(
      existing._id,
      {
        $set: { status: existing.status === "active" ? "inactive" : "active" },
      },
      { new: true },
    ).populate("variant_type_id", "name slug");
  },

  deleteVariantOptionService: async (admin_id, id) => {
    const result = await VariantOption.deleteOne(
      await ownedOptionFilter(admin_id, id),
    );
    if (result.deletedCount === 0) throw notFound();
    return true;
  },
};

export default VariantOptionService;
