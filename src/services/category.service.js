import mongoose from "mongoose";
import Category from "../models/category.model.js";
import { paginateAggregate } from "./pagination.service.js";
import Product from "../models/product.model.js";
import Store from "../models/store.model.js";
import User from "../models/user.model.js";

const normalizeName = (value) => String(value).trim();

const toId = (id, label = "ID") => {
  if (!mongoose.Types.ObjectId.isValid(id)) throw new Error(`Invalid ${label}`);
  return new mongoose.Types.ObjectId(id);
};

const resolveAdminIdForUser = async (user_id) => {
  const user = await User.findById(toId(user_id, "user ID"))
    .select("role admin_id")
    .lean();
  if (!user) throw new Error("User not found");

  if (user.role === "Vendor") {
    if (!user.admin_id) throw new Error("No admin is linked to this account");
    return user.admin_id;
  }
  return user._id;
};

export const CategoryService = {
  createCategory: async (
    admin_id,
    {
      name,
      category_type = "standard_commerce",
      description,
      category_image,
      parent_id,
    },
  ) => {
    if (!name) throw new Error("Category name is required");
    const adminId = toId(admin_id, "admin ID");
    const normalizedName = normalizeName(name);

    let level = 1;
    let resolvedType = category_type;

    if (parent_id) {
      const parent = await Category.findOne({
        _id: toId(parent_id, "parent ID"),
        admin_id: adminId,
      });
      if (!parent) throw new Error("Parent category not found");
      level = parent.level + 1;
      resolvedType = category_type || parent.category_type;
    }

    const lastCategory = await Category.findOne({
      admin_id: adminId,
      parent_id: parent_id || null,
    })
      .sort({ display_order: -1 })
      .select("display_order")
      .lean();
    const display_order = lastCategory ? lastCategory.display_order + 1 : 1;

    const existing = await Category.findOne({
      admin_id: adminId,
      parent_id: parent_id || null,
      name: normalizedName,
    }).lean();
    if (existing)
      throw new Error(
        "Category with this name already exists under the same parent",
      );

    return Category.create({
      admin_id: adminId,
      name: normalizedName,
      category_type: resolvedType,
      description: description ? String(description).trim() : "",
      category_image: category_image || "",
      parent_id: parent_id || null,
      level,
      display_order,
    });
  },

  getAllCategoriesForAdmin: async (
    admin_id,
    {
      page = 1,
      limit = 10,
      search = "",
      filter_status = "",
      filter_level = "",
      filter_type = "",
    } = {},
  ) => {
    const adminId = toId(admin_id, "admin ID");

    const baseMatch = { admin_id: adminId };
    if (search) baseMatch.name = { $regex: search, $options: "i" };
    if (filter_status) baseMatch.status = filter_status;
    if (filter_type) baseMatch.category_type = filter_type;
    if (filter_level !== "") baseMatch.level = Number(filter_level);

    const maxLevelDoc = await Category.findOne({ admin_id: adminId })
      .sort({ level: -1 })
      .select("level")
      .lean();
    const maxLevel = maxLevelDoc?.level ?? 1;

    // ─── FLAT MODE: Activate when search, level filter, OR type filter is set ───
    if (search || filter_level || filter_type) {
      const { data, pagination } = await paginateAggregate(
        Category,
        [
          { $match: baseMatch },
          { $sort: { display_order: 1 } },
          {
            $project: {
              _id: 1,
              name: 1,
              category_type: 1,
              parent_id: 1,
              category_image: 1,
              description: 1,
              level: 1,
              status: 1,
            },
          },
        ],
        { page: Number(page), limit: Number(limit) },
      );

      return { data, pagination, maxLevel };
    }

    // ─── TREE MODE (normal browse without filters) ───────────────────
    const rootMatch = { admin_id: adminId, parent_id: null };
    if (filter_status) rootMatch.status = filter_status;

    const { data: roots, pagination } = await paginateAggregate(
      Category,
      [
        { $match: rootMatch },
        { $sort: { display_order: 1 } },
        {
          $project: {
            _id: 1,
            name: 1,
            category_type: 1,
            parent_id: 1,
            category_image: 1,
            description: 1,
            level: 1,
            status: 1,
          },
        },
      ],
      { page: Number(page), limit: Number(limit) },
    );

    if (!roots.length) {
      return { data: [], pagination, maxLevel };
    }

    const allCategories = await Category.find(
      filter_status
        ? { admin_id: adminId, status: filter_status }
        : { admin_id: adminId },
    )
      .select(
        "_id name category_type parent_id category_image description level status display_order",
      )
      .sort({ display_order: 1 })
      .lean();

    const buildTree = (parentId) => {
      return allCategories
        .filter((c) =>
          parentId === null
            ? c.parent_id === null
            : c.parent_id?.toString() === parentId.toString(),
        )
        .map((c) => ({
          _id: c._id,
          name: c.name,
          category_type: c.category_type,
          parent_id: c.parent_id,
          category_image: c.category_image,
          description: c.description,
          level: c.level,
          status: c.status,
          children: buildTree(c._id),
        }));
    };

    const tree = roots.map((c) => ({
      _id: c._id,
      name: c.name,
      category_type: c.category_type,
      parent_id: c.parent_id,
      category_image: c.category_image,
      description: c.description,
      level: c.level,
      status: c.status,
      children: buildTree(c._id),
    }));

    return { data: tree, pagination, maxLevel };
  },

  getCategoryById: async (admin_id, id) => {
    const category = await Category.findOne({
      _id: toId(id, "category ID"),
      admin_id,
    })
      .select(
        "_id name category_type parent_id category_image description level",
      )
      .lean();
    if (!category) throw new Error("Category not found");
    return category;
  },

  updateCategory: async (
    admin_id,
    id,
    {
      name,
      category_type,
      description,
      category_image,
      parent_id,
      is_featured,
      metadata,
    },
  ) => {
    const category = await Category.findOne({
      _id: toId(id, "category ID"),
      admin_id,
    }).lean();
    if (!category) throw new Error("Category not found");

    const updateFields = {};

    if (category_type !== undefined) {
      updateFields.category_type = category_type;
    }

    const newParentId =
      parent_id !== undefined
        ? parent_id === ""
          ? null
          : parent_id
        : category.parent_id;

    if (
      newParentId !== null &&
      newParentId !== undefined &&
      !mongoose.Types.ObjectId.isValid(newParentId)
    ) {
      throw new Error("Invalid parent category ID");
    }

    // Name
    if (name !== undefined) {
      const normalizedName = normalizeName(name);

      const existing = await Category.findOne({
        _id: { $ne: id },
        admin_id,
        parent_id: newParentId || null,
        name: normalizedName,
      }).lean();

      if (existing) {
        throw new Error(
          "Category with this name already exists under the same parent",
        );
      }

      updateFields.name = normalizedName;
    }

    // Description
    if (description !== undefined) {
      updateFields.description = String(description).trim();
    }

    // Image
    if (category_image) {
      updateFields.category_image = category_image;
    }

    // Featured
    if (is_featured !== undefined) {
      updateFields.is_featured = is_featured === "true" || is_featured === true;
    }

    // Metadata
    if (metadata) {
      updateFields.metadata = new Map(Object.entries(metadata));
    }

    // Parent category change
    if (parent_id !== undefined) {
      const currentParentId = category.parent_id
        ? category.parent_id.toString()
        : null;

      const normalizedNewParentId = newParentId ? newParentId.toString() : null;

      if (normalizedNewParentId !== currentParentId) {
        // Move to top-level
        if (!normalizedNewParentId) {
          updateFields.parent_id = null;
          updateFields.level = 1;
        } else {
          // Prevent self-parent
          if (normalizedNewParentId === id.toString()) {
            throw new Error("A category cannot be its own parent");
          }

          const newParent = await Category.findOne({
            _id: normalizedNewParentId,
            admin_id,
          })
            .select("_id level")
            .lean();

          if (!newParent) {
            throw new Error("Parent category not found");
          }

          updateFields.parent_id = newParent._id;
          updateFields.level = newParent.level + 1;
        }
      }
    }

    const updated = await Category.findOneAndUpdate(
      { _id: id, admin_id },
      { $set: updateFields },
      { new: true, runValidators: true },
    ).lean();

    return updated;
  },

  toggleCategoryStatus: async (admin_id, id) => {
    const category = await Category.findOne({
      _id: toId(id, "category ID"),
      admin_id,
    })
      .select("status")
      .lean();
    if (!category) throw new Error("Category not found");
    const newStatus = category.status === "active" ? "inactive" : "active";
    return Category.findOneAndUpdate(
      { _id: id, admin_id },
      { $set: { status: newStatus } },
      { new: true },
    ).lean();
  },

  deleteCategory: async (admin_id, id) => {
    const category = await Category.findOne({
      _id: toId(id, "category ID"),
      admin_id,
    }).lean();
    if (!category) throw new Error("Category not found");

    const hasChildren = await Category.exists({ admin_id, parent_id: id });
    if (hasChildren)
      throw new Error(
        "Cannot delete category with subcategories. Delete subcategories first.",
      );

    await Category.deleteOne({ _id: id, admin_id });
  },

  getAllCategoriesForUser: async ({ store_id, page = 1, limit = 10 } = {}) => {
    if (!store_id || !mongoose.Types.ObjectId.isValid(store_id)) {
      throw new Error("Valid store ID is required");
    }

    const store = await Store.findById(store_id).select("vendor_id").lean();
    if (!store) throw new Error("Store not found");
    const vendor = await User.findById(store.vendor_id)
      .select("admin_id")
      .lean();
    const adminId = vendor?.admin_id;
    if (!adminId) throw new Error("Store is not available");

    const activeCategoryIds = await Product.distinct("category_id", {
      store_id: new mongoose.Types.ObjectId(store_id),
      status: "active",
    });

    if (!activeCategoryIds.length) {
      return {
        data: [],
        pagination: {
          total: 0,
          page: Number(page),
          limit: Number(limit),
          totalPages: 0,
          hasNextPage: false,
          hasPrevPage: false,
        },
      };
    }

    const allCategories = await Category.find({
      admin_id: adminId,
      status: "active",
    })
      .select("_id parent_id")
      .lean();

    const idSet = new Set(activeCategoryIds.map(String));

    const addAncestors = (id) => {
      const cat = allCategories.find((c) => c._id.toString() === id);
      if (!cat || !cat.parent_id) return;
      const parentStr = cat.parent_id.toString();
      if (!idSet.has(parentStr)) {
        idSet.add(parentStr);
        addAncestors(parentStr);
      }
    };

    activeCategoryIds.forEach((id) => addAncestors(id.toString()));

    const relevantIds = [...idSet].map((id) => new mongoose.Types.ObjectId(id));

    const { data: roots, pagination } = await paginateAggregate(
      Category,
      [
        {
          $match: {
            _id: { $in: relevantIds },
            admin_id: adminId,
            parent_id: null,
            status: "active",
          },
        },

        { $sort: { display_order: 1 } },
        {
          $project: {
            _id: 1,
            name: 1,
            parent_id: 1,
            category_image: 1,
            description: 1,
          },
        },
      ],
      { page: Number(page), limit: Number(limit) },
    );

    if (!roots.length) {
      return { data: [], pagination };
    }

    const allRelevant = await Category.find({
      _id: { $in: relevantIds },
      admin_id: adminId,
      status: "active",
    })
      .select("_id name parent_id category_image description display_order")
      .sort({ display_order: 1 })
      .lean();

    const buildTree = (parentId) => {
      return allRelevant
        .filter((c) =>
          parentId === null
            ? c.parent_id === null
            : c.parent_id?.toString() === parentId.toString(),
        )
        .map((c) => ({
          _id: c._id,
          name: c.name,
          parent_id: c.parent_id,
          category_image: c.category_image,
          description: c.description,
          children: buildTree(c._id),
        }));
    };

    const tree = roots.map((c) => ({
      _id: c._id,
      name: c.name,
      parent_id: c.parent_id,
      category_image: c.category_image,
      description: c.description,
      children: buildTree(c._id),
    }));

    return { data: tree, pagination };
  },

  getLeafCategories: async (user_id, { search = "" } = {}) => {
    const adminId = await resolveAdminIdForUser(user_id);
    const filter = { admin_id: adminId, status: "active" };

    if (search?.trim()) {
      filter.name = {
        $regex: search.trim(),
        $options: "i",
      };
    }

    const allCategories = await Category.find(filter)
      .select("_id name parent_id")
      .sort({ name: 1 })
      .lean();

    const parentIds = new Set(
      allCategories
        .filter((c) => c.parent_id)
        .map((c) => c.parent_id.toString()),
    );

    const leafCategories = allCategories.filter(
      (c) => !parentIds.has(c._id.toString()),
    );

    leafCategories.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, {
        sensitivity: "base",
      }),
    );

    return leafCategories;
  },

  getAllCategoriesSelectList: async (admin_id) => {
    const allCategories = await Category.find({
      admin_id: toId(admin_id, "admin ID"),
      status: "active",
    });

    const flatten = (parentId = null, depth = 0) => {
      return allCategories
        .filter((c) =>
          parentId === null
            ? c.parent_id === null
            : c.parent_id?.toString() === parentId.toString(),
        )
        .flatMap((c) => [
          {
            _id: c._id,
            name: c.name,
            level: c.level,
            depth,
            category_type: c.category_type,
            parent_id: c.parent_id,
          },
          ...flatten(c._id, depth + 1),
        ]);
    };

    return flatten();
  },

  getActiveQuickCommerceCategories: async () => {
    const categories = await Category.find({
      category_type: "quick_commerce",
      status: "active",
    })
      .select(
        "_id name category_type parent_id category_image description level display_order",
      )
      .sort({ display_order: 1 })
      .lean();

    // Nested tree builder (Top-level roots with subcategories attached)
    const buildTree = (parentId = null) => {
      return categories
        .filter((c) =>
          parentId === null
            ? c.parent_id === null
            : c.parent_id?.toString() === parentId.toString(),
        )
        .map((c) => ({
          _id: c._id,
          name: c.name,
          category_type: c.category_type,
          parent_id: c.parent_id,
          category_image: c.category_image,
          description: c.description,
          level: c.level,
          display_order: c.display_order,
          children: buildTree(c._id),
        }));
    };

    return {
      tree: buildTree(null),
      flat: categories, // returned so consumers can pick either flat or tree structure
    };
  },
};

export default CategoryService;
