import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import path from "path";
import { fileURLToPath } from "url";
import indexRoutes from "./routes/index.js";
import AdminRoutes from "./routes/admin/index.js";
import MobileRoutes from "./routes/mobile/index.js";
import VendorRoutes from "./routes/vendor/index.js";
import webhookRoutes from "./routes/webhook.routes.js";
import OwnerRoutes from "./routes/owner/index.js";

import { errorHandler } from "./middlewares/error.middleware.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

app.use("/api/webhooks", webhookRoutes);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const allowedOrigins = [
        process.env.ADMIN_PANEL_BASE_URL,
        process.env.FRONTEND_BASE_URL,
        "http://localhost:5173",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:3000",
      ];
      if (
        allowedOrigins.includes(origin) ||
        process.env.NODE_ENV === "development"
      ) {
        return callback(null, true);
      }
      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
  }),
);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);
app.use(morgan("dev"));

// Serve uploaded product images as static files
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

app.use("/api", indexRoutes);
app.use("/api/owner", OwnerRoutes);
app.use("/api/admin", AdminRoutes);
app.use("/api/mobile", MobileRoutes);
app.use("/api/vendor", VendorRoutes);

app.use(errorHandler);

export default app;
