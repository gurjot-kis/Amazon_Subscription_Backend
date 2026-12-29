import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;

const emptyToUndefined = (v) => (v === "" || v === null ? undefined : v);

const color = {
  type: String,
  trim: true,
  lowercase: true,
  set: emptyToUndefined,
  match: [/^#([0-9a-f]{6}|[0-9a-f]{8})$/i, "{PATH} must be a hex color"],
};

const text = { type: String, trim: true, set: emptyToUndefined };

const button = {
  background: color,
  text: color,
  pressed_background: color,
};

const StoreThemeSchema = new mongoose.Schema(
  {
    admin_id: { type: ObjectId, ref: "User", required: true },
    // null = the admin's global theme
    store_id: { type: ObjectId, ref: "Store", default: null },

    branding: {
      logo: text,
      login_banner: text,
    },

    colors: {
      primary: color,
      secondary: color,
      accent: color,
      border: color,
      input_focus: color,
    },

    backgrounds: {
      page: color,
      light: color,
      card: color,
      header: color,
      tab_bar: color,
    },

    text_colors: {
      heading: color,
      body: color,
      muted: color,
      link: color,
      header: color,
    },

    tab_bar: {
      active: color,
      inactive: color,
    },

    status_bar_style: {
      type: String,
      enum: ["light", "dark"],
      set: emptyToUndefined,
    },

    buttons: {
      primary: button,
      secondary: button,
      add_to_cart: button,
      buy_now: button,
      disabled: { background: color, text: color },
    },

    status_colors: {
      success: color,
      error: color,
      warning: color,
      info: color,
    },

    commerce: {
      price: color,
      discount_badge_background: color,
      discount_badge_text: color,
      out_of_stock: color,
      rating_star: color,
    },

    layout: {
      border_radius: { type: Number, min: 0, max: 32 },
    },

    // false = ignore this theme without deleting it
    is_active: { type: Boolean, default: true },
    updated_by: { type: ObjectId, ref: "User", required: true },
  },
  { timestamps: true, versionKey: false },
);

// One global theme per admin, one theme per store
StoreThemeSchema.index({ admin_id: 1, store_id: 1 }, { unique: true });

// An admin can only theme stores owned by their own vendors
StoreThemeSchema.pre("validate", async function () {
  if (!this.store_id) return;

  const store = await this.model("Store")
    .findById(this.store_id)
    .select("vendor_id")
    .lean();

  const owned =
    store &&
    (await this.model("User").exists({
      _id: store.vendor_id,
      role: "Vendor",
      admin_id: this.admin_id,
    }));

  if (!owned) {
    this.invalidate("store_id", "Store does not belong to this admin");
  }
});

const btn = (background, textColor, pressed) => ({
  background,
  text: textColor,
  pressed_background: pressed,
});

export const SYSTEM_DEFAULT_THEME = {
  branding: { logo: "", login_banner: "" },
  colors: {
    primary: "#2563eb",
    secondary: "#475569",
    accent: "#f59e0b",
    border: "#e2e8f0",
    input_focus: "#2563eb",
  },
  backgrounds: {
    page: "#ffffff",
    light: "#f8fafc",
    card: "#ffffff",
    header: "#ffffff",
    tab_bar: "#ffffff",
  },
  text_colors: {
    heading: "#0f172a",
    body: "#334155",
    muted: "#64748b",
    link: "#2563eb",
    header: "#0f172a",
  },
  tab_bar: { active: "#2563eb", inactive: "#94a3b8" },
  status_bar_style: "dark",
  buttons: {
    primary: btn("#2563eb", "#ffffff", "#1d4ed8"),
    secondary: btn("#e2e8f0", "#0f172a", "#cbd5e1"),
    add_to_cart: btn("#f59e0b", "#111827", "#d97706"),
    buy_now: btn("#ea580c", "#ffffff", "#c2410c"),
    disabled: { background: "#e5e7eb", text: "#9ca3af" },
  },
  status_colors: {
    success: "#16a34a",
    error: "#dc2626",
    warning: "#d97706",
    info: "#0284c7",
  },
  commerce: {
    price: "#0f172a",
    discount_badge_background: "#dc2626",
    discount_badge_text: "#ffffff",
    out_of_stock: "#9ca3af",
    rating_star: "#facc15",
  },
  layout: { border_radius: 8 },
};

// Field-by-field merge: values in "override" win, missing ones are inherited
const merge = (base, override = {}) =>
  Object.fromEntries(
    Object.entries(base).map(([key, value]) => {
      const next = override?.[key];
      if (value && typeof value === "object") {
        return [key, merge(value, next)];
      }
      return [key, next ?? value];
    }),
  );

// Pass storeId for a store, or only adminId for the global theme
StoreThemeSchema.statics.resolveTheme = async function ({ adminId, storeId }) {
  let store = null;

  if (storeId) {
    store = await this.db
      .model("Store")
      .findById(storeId)
      .select("vendor_id store_logo")
      .lean();
    if (!store) return null;

    const vendor = await this.db
      .model("User")
      .findById(store.vendor_id)
      .select("admin_id")
      .lean();
    adminId = vendor?.admin_id;
  }

  const themes = adminId
    ? await this.find({
        admin_id: adminId,
        store_id: { $in: storeId ? [null, storeId] : [null] },
        is_active: true,
      }).lean()
    : [];

  const globalTheme = themes.find((t) => !t.store_id);
  const storeTheme = themes.find((t) => t.store_id);

  const theme = merge(merge(SYSTEM_DEFAULT_THEME, globalTheme), storeTheme);

  // Logo order: store theme > store's own logo > global theme
  theme.branding.logo =
    storeTheme?.branding?.logo || store?.store_logo || theme.branding.logo;

  return theme;
};

const StoreTheme = mongoose.model("StoreTheme", StoreThemeSchema);

export default StoreTheme;
