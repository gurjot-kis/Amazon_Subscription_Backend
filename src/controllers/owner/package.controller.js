import { sendError, sendSuccess } from "../../helpers/response.helper.js";
import PackageService from "../../services/package.service.js";

const handlePackageError = (res, err, fallback) => {
  const message = err?.message || fallback;

  if (
    message === "Package not found" ||
    message === "Plan duration not found"
  ) {
    return sendError(res, {
      code: 404,
      message,
    });
  }

  if (message === "Package plan identifier already exists") {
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

const parseContentWithFiles = (rawContent, files = []) => {
  if (rawContent === undefined) return undefined;

  let parsed = rawContent;
  if (typeof rawContent === "string") {
    try {
      parsed = JSON.parse(rawContent);
    } catch {
      throw new Error("content must be a valid JSON array");
    }
  }

  if (!Array.isArray(parsed)) {
    throw new Error("content must be an array");
  }

  // Map uploaded files by index: supports "content[0][icon]", "content[0][iconUrl]", or "content_icon_0"
  const fileMap = new Map();
  for (const file of files) {
    const match =
      file.fieldname.match(/^content\[(\d+)\]\[(?:icon|iconUrl)\]$/) ||
      file.fieldname.match(/^content_icon_(\d+)$/);

    if (match) {
      fileMap.set(Number(match[1]), `/uploads/packages/${file.filename}`);
    }
  }

  return parsed.map((item, idx) => {
    const uploadedPath = fileMap.get(idx);
    return {
      label: item?.label,
      iconUrl: uploadedPath || item?.iconUrl || "",
      info: item?.info || "",
    };
  });
};

export const PackageController = {
  getPackages: async (req, res) => {
    try {
      const {
        page,
        limit,
        search,
        packageType,
        duration,
        status,
        isRecommended,
      } = req.query;

      const data = await PackageService.getPackages({
        page,
        limit,
        search,
        packageType,
        duration,
        status,
        isRecommended,
      });

      return sendSuccess(res, {
        message: "Packages fetched successfully",
        data,
      });
    } catch (err) {
      return handlePackageError(res, err, "Unable to fetch packages");
    }
  },

  getPackageById: async (req, res) => {
    try {
      const data = await PackageService.getPackageById({
        package_id: req.params._id,
      });

      return sendSuccess(res, {
        message: "Package fetched successfully",
        data,
      });
    } catch (err) {
      return handlePackageError(res, err, "Unable to fetch package");
    }
  },

  createPackage: async (req, res) => {
    try {
      const {
        name,
        plan,
        price,
        compareAtPrice,
        duration,
        packageType,
        isRecommended,
        content,
        status,
      } = req.body || {};

      const resolvedContent = parseContentWithFiles(content, req.files);

      const data = await PackageService.createPackage({
        name,
        plan,
        price,
        compareAtPrice,
        duration,
        packageType,
        isRecommended,
        content: resolvedContent,
        status,
      });

      return sendSuccess(res, {
        message: "Package created successfully",
        data,
      });
    } catch (err) {
      return handlePackageError(res, err, "Package creation failed");
    }
  },

  updatePackage: async (req, res) => {
    try {
      const {
        name,
        plan,
        price,
        compareAtPrice,
        duration,
        packageType,
        isRecommended,
        content,
        status,
      } = req.body || {};

      const resolvedContent = parseContentWithFiles(content, req.files);

      const data = await PackageService.updatePackage({
        package_id: req.params._id,
        name,
        plan,
        price,
        compareAtPrice,
        duration,
        packageType,
        isRecommended,
        content: resolvedContent,
        status,
      });

      return sendSuccess(res, {
        message: "Package updated successfully",
        data,
      });
    } catch (err) {
      return handlePackageError(res, err, "Package update failed");
    }
  },

  togglePackageStatus: async (req, res) => {
    try {
      const data = await PackageService.togglePackageStatus({
        package_id: req.params._id,
      });

      return sendSuccess(res, {
        message: "Package status updated successfully",
        data,
      });
    } catch (err) {
      return handlePackageError(res, err, "Status update failed");
    }
  },

  deletePackage: async (req, res) => {
    try {
      const data = await PackageService.deletePackage({
        package_id: req.params._id,
      });

      return sendSuccess(res, {
        message: "Package deleted successfully",
        data,
      });
    } catch (err) {
      return handlePackageError(res, err, "Package deletion failed");
    }
  },
};

export default PackageController;
