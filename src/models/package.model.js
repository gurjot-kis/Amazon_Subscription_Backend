import mongoose from "mongoose";
import {
  PACKAGE_TYPE_VALUES,
  STATUS_TYPE,
  STATUS_TYPE_VALUES,
} from "../constants/index.js";

const { Schema, model } = mongoose;

const packageContentSchema = new Schema(
  {
    label: {
      type: String,
      required: true,
      trim: true,
    },
    iconUrl: {
      type: String,
      trim: true,
      default: "",
    },
    info: {
      type: String,
      trim: true,
      default: "",
    },
  },
  { _id: false },
);

const packageSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true, // Shown on frontend plan card, e.g., "Growth Plan"
    },
    plan: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true, // Internal identifier, e.g., "vendor_growth_monthly"
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    compareAtPrice: {
      type: Number,
      min: 0,
      default: null, // Strikethrough / discount cut price on card
    },
    duration: {
      type: Schema.Types.ObjectId,
      ref: "PlanDuration",
      required: true,
    },
    packageType: {
      type: String,
      enum: PACKAGE_TYPE_VALUES,
      required: true,
    },
    isRecommended: {
      type: Boolean,
      default: false,
    },
    content: {
      type: [packageContentSchema],
      default: [],
    },
    status: {
      type: String,
      enum: STATUS_TYPE_VALUES,
      default: STATUS_TYPE.ACTIVE,
    },
  },
  { timestamps: true, versionKey: false },
);

const Package = model("Package", packageSchema);

export default Package;
