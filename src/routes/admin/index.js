import express from "express";
import CategoryRoutes from "./category.routes.js";
// import ProductRoutes from "./product.routes.js";
import VariantTypeRoutes from "./variantType.routes.js";
import VariantOptionRoutes from "./variantOption.routes.js";
import CartSettingsRoutes from "./cart-settings.routes.js";
import PaymentRoutes from "./payment.routes.js";
import VendorRoutes from "./vendor.routes.js";
import StoreRoutes from "./store.routes.js";
import CouponRoutes from "./coupon.routes.js";
import FaqRoutes from "./faq.routes.js";
import WalletSettingsRoutes from "./wallet-settings.routes.js";
import OrderRoutes from "./order.routes.js";
import SubscriptionRoutes from "./subscription.routes.js";
import StoreThems from "./storeTheme.routes.js";

const router = express.Router();

router.use("/category", CategoryRoutes);
// router.use("/product", ProductRoutes);
router.use("/variant-types", VariantTypeRoutes);
router.use("/variant-options", VariantOptionRoutes);
router.use("/cart-settings", CartSettingsRoutes);
router.use("/payment", PaymentRoutes);
router.use("/vendors", VendorRoutes);
router.use("/store", StoreRoutes);
router.use("/coupon", CouponRoutes);
router.use("/faq", FaqRoutes);
router.use("/wallet-settings", WalletSettingsRoutes);
router.use("/order", OrderRoutes);
router.use("/subscription", SubscriptionRoutes);
router.use("/theme", StoreThems);

export default router;
