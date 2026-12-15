import mongoose from "mongoose";
import { STATUS_TYPE, STATUS_TYPE_VALUES } from "../constants/index.js";

const { Schema, model } = mongoose;

const helpSchema = new Schema(
  {
    question: {
      type: String,
      required: true,
      trim: true,
    },
    answer: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      enum: STATUS_TYPE_VALUES,
      default: STATUS_TYPE.ACTIVE,
    },
    admin_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
  },
  { timestamps: true, versionKey: false },
);

helpSchema.index({ admin_id: 1, status: 1, createdAt: -1 });

const Help = model("Help", helpSchema);

export default Help;
