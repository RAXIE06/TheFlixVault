import mongoose, { Schema, Document } from 'mongoose';

export type OrderDeliveryStatus =
  | 'pending'
  | 'delivered'
  | 'pending_claim'
  | 'failed'
  | 'rate_limited';

export interface IOrderDoc extends Document {
  orderId: string;
  movieId: string;
  movieTitle: string;
  packId?: string;
  packLabel?: string;
  originalPrice: number;
  creditApplied?: number;
  payableAmount: number; // Fixed amount in INR
  expectedAmountPaise?: number; // Integer paise e.g. 1900
  currency: string;
  status: 'pending' | 'verified' | 'expired' | 'failed' | 'needs_review';
  selectedQrId?: string;
  // Telegram Mini App buyer binding
  telegramUserId?: string;
  telegramUsername?: string;
  // Delivery code is resolved internally on backend; never exposed to public API
  deliveryCode?: string;
  deliveryStatus: OrderDeliveryStatus;
  claimToken?: string;
  claimDeepLink?: string;
  deliveredAt?: Date;
  deliveryError?: string;
  redeliveryCount?: number;
  lastRedeliveryAt?: Date;
  // Legacy / backup channel fields
  telegramChannelId?: string;
  telegramInviteLink?: string;
  upiVpa: string;
  upiPayeeName: string;
  upiPaymentUri: string;
  userUtr?: string;
  utrSubmittedAt?: Date;
  matchedUtr?: string;
  maskedUtr?: string;
  fampayTxnId?: string;
  matchedAmountPaise?: number;
  matchedAmountRupees?: number;
  paymentTimestamp?: Date;
  verifiedAt?: Date;
  expiresAt: Date;
  verificationSource?: string;
  verificationReason?: string;
  matchedEmailUid?: number;
  createdAt: Date;
  updatedAt: Date;
}

const OrderSchema = new Schema<IOrderDoc>(
  {
    orderId: { type: String, required: true, unique: true, index: true },
    movieId: { type: String, required: true, index: true },
    movieTitle: { type: String, required: true },
    packId: { type: String, default: 'all_in_one_pack' },
    packLabel: { type: String, default: '480p + 720p + 1080p All Languages' },
    originalPrice: { type: Number, required: true },
    creditApplied: { type: Number, default: 0 },
    payableAmount: { type: Number, required: true },
    expectedAmountPaise: { type: Number },
    currency: { type: String, default: 'INR' },
    status: {
      type: String,
      enum: ['pending', 'verified', 'expired', 'failed', 'needs_review'],
      default: 'pending',
      index: true,
    },
    selectedQrId: { type: String, default: 'slice' },
    telegramUserId: { type: String, default: '', index: true },
    telegramUsername: { type: String, default: '' },
    deliveryCode: { type: String, default: '', select: false },
    deliveryStatus: {
      type: String,
      enum: ['pending', 'delivered', 'pending_claim', 'failed', 'rate_limited'],
      default: 'pending',
      index: true,
    },
    claimToken: { type: String, default: '', index: true },
    claimDeepLink: { type: String, default: '' },
    deliveredAt: { type: Date },
    deliveryError: { type: String, default: '' },
    redeliveryCount: { type: Number, default: 0 },
    lastRedeliveryAt: { type: Date },
    telegramChannelId: { type: String, default: '' },
    telegramInviteLink: { type: String, default: '' },
    upiVpa: { type: String, required: true },
    upiPayeeName: { type: String, required: true },
    upiPaymentUri: { type: String, required: true },
    userUtr: { type: String, index: true },
    utrSubmittedAt: { type: Date },
    matchedUtr: { type: String, sparse: true, index: { unique: true, sparse: true } },
    maskedUtr: { type: String },
    fampayTxnId: { type: String, sparse: true, index: { unique: true, sparse: true } },
    matchedAmountPaise: { type: Number },
    matchedAmountRupees: { type: Number },
    paymentTimestamp: { type: Date },
    verifiedAt: { type: Date },
    expiresAt: { type: Date, required: true },
    verificationSource: { type: String },
    verificationReason: { type: String },
    matchedEmailUid: { type: Number },
  },
  {
    timestamps: true,
  }
);

export const OrderModel =
  mongoose.models.Order || mongoose.model<IOrderDoc>('Order', OrderSchema);
