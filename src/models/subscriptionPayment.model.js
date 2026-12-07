import mongoose from "mongoose";

const { Schema } = mongoose;

export const SUBSCRIPTION_PAYMENT_STATUSES = [
  "pending",
  "paid",
  "failed",
  "cancelled",
  "expired",
];

const SubscriptionGatewaySchema = new Schema(
  {
    provider: { type: String, default: "razorpay", trim: true },
    order_ref: { type: String, default: null, trim: true },
    payment_ref: { type: String, default: null, trim: true },
    method: { type: String, default: null, trim: true },
    signature: { type: String, default: null, trim: true },
    last_event_id: { type: String, default: null, trim: true },
    error_code: { type: String, default: null, trim: true },
  },
  { _id: false },
);

const SubscriptionPaymentSchema = new Schema(
  {
    user_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    package_id: {
      type: Schema.Types.ObjectId,
      ref: "Package",
      required: true,
      index: true,
    },
    duration_id: {
      type: Schema.Types.ObjectId,
      ref: "PlanDuration",
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    currency: {
      type: String,
      required: true,
      default: "INR",
      trim: true,
      uppercase: true,
    },
    status: {
      type: String,
      enum: SUBSCRIPTION_PAYMENT_STATUSES,
      default: "pending",
      index: true,
    },
    period_start: {
      type: Date,
      default: null,
    },
    period_end: {
      type: Date,
      default: null,
    },
    paid_at: {
      type: Date,
      default: null,
    },
    expires_at: {
      type: Date,
      default: null,
    },
    failure_reason: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500,
    },
    gateway: {
      type: SubscriptionGatewaySchema,
      default: () => ({ provider: "razorpay" }),
    },
  },
  { timestamps: true, versionKey: false },
);

SubscriptionPaymentSchema.index({ user_id: 1, status: 1, createdAt: -1 });
SubscriptionPaymentSchema.index({ status: 1, expires_at: 1 });

SubscriptionPaymentSchema.index(
  { "gateway.order_ref": 1 },
  {
    unique: true,
    partialFilterExpression: { "gateway.order_ref": { $type: "string" } },
    name: "uniq_sub_gateway_order_ref",
  },
);

SubscriptionPaymentSchema.index(
  { "gateway.payment_ref": 1 },
  {
    unique: true,
    partialFilterExpression: { "gateway.payment_ref": { $type: "string" } },
    name: "uniq_sub_gateway_payment_ref",
  },
);

const SubscriptionPayment = mongoose.model(
  "SubscriptionPayment",
  SubscriptionPaymentSchema,
);

export default SubscriptionPayment;
