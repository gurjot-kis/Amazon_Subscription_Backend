import VariantType from "../models/variantType.model.js";
import { toObjectId } from "../utils/object-id.js";
import { paginateAggregate } from "./pagination.service.js";

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const nameRegex = (name) =>
  new RegExp(`^${escapeRegex(String(name).trim())}$`, "i");

const makeSlug = (name) =>
  String(name)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-");

const pickFields = ({ name, status, display_order } = {}) => {
  const out = {};
  if (name !== undefined) out.name = String(name).trim();
  if (status !== undefined) out.status = status;
  if (display_order !== undefined) out.display_order = display_order;
  return out;
};

const ownedFilter = (admin_id, id) => ({
  _id: toObjectId(id, "variant type ID"),
  admin_id: toObjectId(admin_id, "admin_id"),
});

const notFound = () => ({ code: 404, message: "Variant type not found" });
const duplicate = () => ({
  code: 409,
  message: "Variant type with this name already exists",
});

export const VariantTypeService = {
  createVariantTypeService: async (admin_id, data = {}) => {
    const adminId = toObjectId(admin_id, "admin_id");
    const fields = pickFields(data);
    if (!fields.name) throw { code: 400, message: "Name is required" };

    const existing = await VariantType.exists({
      admin_id: adminId,
      name: nameRegex(fields.name),
    });
    if (existing) throw duplicate();

    const last = await VariantType.findOne({ admin_id: adminId })
      .sort({ display_order: -1 })
      .select("display_order")
      .lean();

    return VariantType.create({
      ...fields,
      admin_id: adminId,
      display_order: last ? last.display_order + 1 : 1,
    });
  },

  getAllVariantTypesService: async (admin_id, query = {}) => {
    const {
      page = 1,
      limit = 10,
      status,
      search,
      sortBy = "display_order",
      sortOrder = "asc",
    } = query;

    const filter = { admin_id: toObjectId(admin_id, "admin_id") };
    if (status) filter.status = status;
    if (search) filter.name = { $regex: escapeRegex(search), $options: "i" };

    const allowedSort = ["display_order", "name", "createdAt"];
    const sortField = allowedSort.includes(sortBy) ? sortBy : "display_order";

    return paginateAggregate(
      VariantType,
      [
        { $match: filter },
        { $sort: { [sortField]: sortOrder === "asc" ? 1 : -1 } },
      ],
      { page: Number(page), limit: Number(limit) },
    );
  },

  getVariantTypeByIdService: async (admin_id, id) => {
    const variantType = await VariantType.findOne(ownedFilter(admin_id, id));
    if (!variantType) throw notFound();
    return variantType;
  },

  updateVariantTypeService: async (admin_id, id, data = {}) => {
    const filter = ownedFilter(admin_id, id);
    const existing = await VariantType.findOne(filter).select("_id").lean();
    if (!existing) throw notFound();

    const fields = pickFields(data);

    if (fields.name) {
      const dup = await VariantType.exists({
        _id: { $ne: filter._id },
        admin_id: filter.admin_id,
        name: nameRegex(fields.name),
      });
      if (dup) throw duplicate();
      fields.slug = makeSlug(fields.name);
    }

    return VariantType.findOneAndUpdate(
      filter,
      { $set: fields },
      { new: true, runValidators: true },
    );
  },

  updateVariantTypeStatusService: async (admin_id, id) => {
    const filter = ownedFilter(admin_id, id);
    const existing = await VariantType.findOne(filter).select("status").lean();
    if (!existing) throw notFound();

    return VariantType.findOneAndUpdate(
      filter,
      {
        $set: { status: existing.status === "active" ? "inactive" : "active" },
      },
      { new: true },
    );
  },

  deleteVariantTypeService: async (admin_id, id) => {
    const result = await VariantType.deleteOne(ownedFilter(admin_id, id));
    if (result.deletedCount === 0) throw notFound();
    return true;
  },
};

export default VariantTypeService;
