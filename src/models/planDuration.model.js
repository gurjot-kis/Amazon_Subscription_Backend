import mongoose from "mongoose";
import { PLAN_DURATION_TYPE_VALUES } from "../constants/index.js";

const { Schema, model } = mongoose;

const planDurationSchema = new Schema(
  {
    label: {
      type: String,
      required: true,
      trim: true, // e.g., "7 Days", "1 Month", "6 Months", "1 Year", "1 Year 6 Months"
    },
    type: {
      type: String,
      enum: PLAN_DURATION_TYPE_VALUES,
      required: true,
    },
    years: {
      type: Number,
      default: 0,
      min: 0,
    },
    months: {
      type: Number,
      default: 0,
      min: 0,
    },
    days: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalMonths: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalDays: {
      type: Number,
      default: 0,
      min: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true, versionKey: false },
);

planDurationSchema.pre("save", function () {
  const years = this.years || 0;
  const months = this.months || 0;
  const days = this.days || 0;

  // Compute total months (includes fractional months from days when needed)
  this.totalMonths = Number((years * 12 + months + days / 30).toFixed(2));

  // Compute approximate total days for quick expiration math
  this.totalDays = years * 365 + months * 30 + days;
});

const PlanDuration = model("PlanDuration", planDurationSchema);

export default PlanDuration;
