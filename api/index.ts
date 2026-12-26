// api/index.ts — Full Backend (MongoDB + Telegram Mini App + Bot DM All-in-One Pack + Dual Gmail IMAP + Manual UTR Verify)
import express from 'express';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import crypto from 'crypto';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';

dotenv.config();

// ============================================================
// MONGODB CONNECTION (Cached for serverless with retry)
// ============================================================
let cached = (global as any).mongoose;
if (!cached) {
  cached = (global as any).mongoose = { conn: null, promise: null };
}

async function connectDB() {
  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  if (cached.promise) {
    try {
      cached.conn = await cached.promise;
      if (mongoose.connection.readyState === 1) return cached.conn;
      cached.promise = null;
    } catch {
      cached.promise = null;
      cached.conn = null;
    }
  }

  const MONGODB_URI = process.env.MONGODB_URI;
  if (!MONGODB_URI) throw new Error('MONGODB_URI not set');

  cached.promise = mongoose.connect(MONGODB_URI, {
    bufferCommands: false,
    maxPoolSize: 5,
    minPoolSize: 1,
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 45000,
    connectTimeoutMS: 10000,
    family: 4,
    retryWrites: true,
    retryReads: true,
  });

  try {
    cached.conn = await cached.promise;
    console.log('[DB] MongoDB connected:', mongoose.connection.name);
    return cached.conn;
  } catch (e: any) {
    cached.promise = null;
    cached.conn = null;
    console.error('[DB] Connection failed:', e.message);
    throw e;
  }
}

connectDB().catch((e) => console.error('[DB] Initial connect failed:', e.message));

// ============================================================
// EXPRESS APP
// ============================================================
const app = express();

const BOT_HANDLE = (process.env.TELEGRAM_BOT_USERNAME || 'FlixVaultBot').replace(/^@/, '');
const SUPPORT_BOT_HANDLE = (
  process.env.TELEGRAM_SUPPORT_BOT_USERNAME || 'Premium_MembershipXBot'
).replace(/^@/, '');

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Telegram-Init-Data');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});

app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));
app.use(cookieParser());

// ============================================================
// MODELS
// ============================================================
const BundleFileSchema = new mongoose.Schema(
  {
    quality: { type: String, default: '1080p' },
    language: { type: String, default: 'Hindi + English' },
    label: { type: String, default: '' },
    telegramChatId: { type: String, default: '' },
    telegramMessageId: { type: Number },
    telegramFileId: { type: String, default: '' },
  },
  { _id: false }
);

const MovieSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    title: String,
    mediaType: { type: String, enum: ['movie', 'series'], default: 'movie' },
    year: Number,
    genres: [String],
    duration: String,
    rating: String,
    director: String,
    cast: [String],
    synopsis: String,
    tagline: String,
    priceSample: String,
    priceNumeric: Number,
    scheduledPrice: { type: Number, default: null },
    priceDropAt: { type: Date, default: null },
    priceDropApplied: { type: Boolean, default: false },
    accessType: String,
    accessLabel: String,
    resolution: String,
    audio: String,
    isFeatured: { type: Boolean, default: false },
    heroOrder: { type: Number, default: 0 },
    isEnabled: { type: Boolean, default: true },
    salesCountAll: { type: Number, default: 0 },
    salesCount7d: { type: Number, default: 0 },
    telegramChannelId: String,
    deliveryCode: { type: String, index: true },
    bundleFiles: { type: [BundleFileSchema], default: [] },
    protectContent: { type: Boolean, default: true },
    languages: [String],
    posterAspectRatio: String,
    artwork: mongoose.Schema.Types.Mixed,
    posterStorageId: String,
    customPosterUrl: String,
    posterContentType: String,
    posterSize: Number,
    posterUpdatedAt: Date,
  },
  { timestamps: true, strict: false }
);

const MovieModel = mongoose.models.Movie || mongoose.model('Movie', MovieSchema);

const SettingsSchema = new mongoose.Schema(
  {
    key: { type: String, unique: true, default: 'global' },
    telegramConfig: mongoose.Schema.Types.Mixed,
    upiConfig: mongoose.Schema.Types.Mixed,
    announcement: mongoose.Schema.Types.Mixed,
    featuredMovieId: String,
    storefrontMaxTitles: Number,
  },
  { timestamps: true, strict: false }
);

const SettingsModel =
  mongoose.models.StorefrontSettings || mongoose.model('StorefrontSettings', SettingsSchema);

const OrderSchema = new mongoose.Schema(
  {
    orderId: { type: String, required: true, unique: true, index: true },
    movieId: String,
    movieTitle: String,
    packId: { type: String, default: 'all_in_one_pack' },
    packLabel: { type: String, default: '480p + 720p + 1080p All Languages' },
    originalPrice: Number,
    payableAmount: Number,
    discountAmount: Number,
    creditApplied: { type: Number, default: 0 },
    paidWithWallet: { type: Boolean, default: false },
    status: { type: String, default: 'pending' },
    selectedQrId: String,
    telegramUserId: { type: String, default: '', index: true },
    telegramUsername: { type: String, default: '' },
    deliveryStatus: {
      type: String,
      enum: ['pending', 'delivered', 'pending_claim', 'failed', 'rate_limited'],
      default: 'pending',
    },
    claimToken: { type: String, default: '', index: true },
    claimDeepLink: { type: String, default: '' },
    deliveredAt: Date,
    deliveryError: { type: String, default: '' },
    redeliveryCount: { type: Number, default: 0 },
    lastRedeliveryAt: Date,
    expiresAt: Date,
    matchedUtr: String,
    maskedUtr: String,
    fampayTxnId: String,
    verifiedAt: Date,
    verificationReason: String,
    matchedAmountPaise: Number,
    matchedAmountRupees: Number,
    userUtr: String,
    utrSubmittedAt: Date,
    utrFlag: { type: String, enum: ['none', 'duplicate', 'suspicious'], default: 'none' },
    utrFlagReason: String,
    upiVpa: String,
    payeeName: String,
    qrString: String,
    upiPaymentUri: String,
    upiPayeeName: String,
    telegramInviteLink: String,
    telegramInviteGeneratedAt: Date,
    telegramDeliveredAt: Date,
  },
  { timestamps: true, strict: false }
);

const OrderModel = mongoose.models.Order || mongoose.model('Order', OrderSchema);

const UserProfileSchema = new mongoose.Schema(
  {
    telegramUserId: { type: String, required: true, unique: true, index: true },
    telegramUsername: { type: String, default: '' },
    watchlist: { type: [String], default: [] },
    creditBalance: { type: Number, default: 0 },
    referralCode: { type: String, default: '' },
    referredBy: { type: String, default: '' },
    referralRewarded: { type: Boolean, default: false },
    referralCount: { type: Number, default: 0 },
  },
  { timestamps: true, strict: false }
);

const UserProfileModel =
  mongoose.models.UserProfile || mongoose.model('UserProfile', UserProfileSchema);

const FlixCoinLedgerSchema = new mongoose.Schema(
  {
    telegramUserId: { type: String, required: true, index: true },
    type: {
      type: String,
      enum: ['credit', 'debit', 'referral_bonus', 'order_spend', 'topup'],
      required: true,
    },
    amount: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    refId: { type: String, default: '' },
    note: { type: String, default: '' },
  },
  { timestamps: true }
);

const FlixCoinLedgerModel =
  mongoose.models.FlixCoinLedger || mongoose.model('FlixCoinLedger', FlixCoinLedgerSchema);

const MovieRequestSchema = new mongoose.Schema(
  {
    rawTitle: { type: String, required: true },
    normalizedKey: { type: String, required: true, index: true },
    note: { type: String, default: '' },
    telegramUserId: { type: String, default: '' },
    telegramUsername: { type: String, default: '' },
    status: { type: String, enum: ['open', 'fulfilled'], default: 'open' },
    fulfilledMovieId: { type: String, default: '' },
  },
  { timestamps: true }
);

const MovieRequestModel =
  mongoose.models.MovieRequest || mongoose.model('MovieRequest', MovieRequestSchema);

const FeedbackSchema = new mongoose.Schema(
  {
    orderId: { type: String, required: true, unique: true, index: true },
    movieId: { type: String, default: '' },
    telegramUserId: { type: String, default: '' },
    printRating: { type: Number, min: 1, max: 5, required: true },
    audioOk: { type: Boolean, default: true },
    note: { type: String, default: '' },
  },
  { timestamps: true }
);

const FeedbackModel = mongoose.models.Feedback || mongoose.model('Feedback', FeedbackSchema);

let gridfsBucket: any = null;
function getBucket() {
  if (!gridfsBucket) {
    gridfsBucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, {
      bucketName: 'posters',
    });
  }
  return gridfsBucket;
}

// ============================================================
// HELPERS & UTR RISK / DUPLICATE DETECTION
// ============================================================
function generateFlxCode(): string {
  return `FLX-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

function normalizeMovieKey(title: string): string {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractFixedPrice(movie: any): number {
  if (typeof movie?.priceNumeric === 'number' && movie.priceNumeric > 0) {
    return Number(movie.priceNumeric.toFixed(2));
  }
  if (movie?.priceSample) {
    const cleaned = String(movie.priceSample).replace(/[^0-9.]/g, '');
    const parsed = parseFloat(cleaned);
    if (!isNaN(parsed) && parsed > 0) {
      return Number(parsed.toFixed(2));
    }
  }
  return 19;
}

async function applyScheduledPriceDrops() {
  const now = new Date();
  const dueMovies = await MovieModel.find({
    priceDropApplied: { $ne: true },
    priceDropAt: { $ne: null, $lte: now },
    scheduledPrice: { $gt: 0 },
  });

  for (const m of dueMovies) {
    const nextPrice = Number(m.scheduledPrice);
    m.priceNumeric = nextPrice;
    m.priceSample = `₹${nextPrice}`;
    m.priceDropApplied = true;
    await m.save();
  }
}

async function ensureUserProfile(telegramUserId: string, telegramUsername = '') {
  const cleanId = String(telegramUserId || '').trim();
  if (!cleanId) return null;
  let profile: any = await UserProfileModel.findOne({ telegramUserId: cleanId });
  if (!profile) {
    profile = await UserProfileModel.create({
      telegramUserId: cleanId,
      telegramUsername,
      watchlist: [],
      creditBalance: 0,
      referralCode: `REF${cleanId.slice(-6)}`,
    });
  } else if (telegramUsername && profile.telegramUsername !== telegramUsername) {
    profile.telegramUsername = telegramUsername;
    await profile.save();
  }
  return profile;
}

async function creditFlixCoins(
  telegramUserId: string,
  amount: number,
  type: 'credit' | 'referral_bonus' | 'topup',
  refId: string,
  note: string
) {
  const amt = Math.max(0, Math.round(amount));
  if (!telegramUserId || amt <= 0) return null;
  await ensureUserProfile(telegramUserId);
  const updated: any = await UserProfileModel.findOneAndUpdate(
    { telegramUserId },
    { $inc: { creditBalance: amt } },
    { new: true }
  );
  await FlixCoinLedgerModel.create({
    telegramUserId,
    type,
    amount: amt,
    balanceAfter: Number(updated?.creditBalance || 0),
    refId,
    note,
  });
  return updated;
}

async function debitFlixCoinsAtomic(
  telegramUserId: string,
  amount: number,
  refId: string,
  note: string
) {
  const amt = Math.max(0, Math.round(amount));
  if (!telegramUserId || amt <= 0) return { ok: false, error: 'Invalid coin amount' };
  const updated: any = await UserProfileModel.findOneAndUpdate(
    { telegramUserId, creditBalance: { $gte: amt } },
    { $inc: { creditBalance: -amt } },
    { new: true }
  );
  if (!updated) return { ok: false, error: 'Insufficient Flix Coin balance' };
  await FlixCoinLedgerModel.create({
    telegramUserId,
    type: 'order_spend',
    amount: -amt,
    balanceAfter: Number(updated.creditBalance || 0),
    refId,
    note,
  });
  return { ok: true, profile: updated };
}

async function awardReferralBonusOnce(buyerTelegramUserId: string, orderId: string) {
  if (!buyerTelegramUserId) return;
  const buyer: any = await UserProfileModel.findOne({ telegramUserId: buyerTelegramUserId });
  if (!buyer || !buyer.referredBy || buyer.referralRewarded) return;
  if (buyer.referredBy === buyerTelegramUserId) return;

  const bonusPerSide = Number(process.env.REFERRAL_BONUS_FC || 5);
  await creditFlixCoins(buyer.referredBy, bonusPerSide, 'referral_bonus', orderId, `Referral from ${buyerTelegramUserId}`);
  await creditFlixCoins(buyerTelegramUserId, bonusPerSide, 'referral_bonus', orderId, `Welcome referral bonus`);

  await UserProfileModel.updateOne(
    { telegramUserId: buyer.referredBy },
    { $inc: { referralCount: 1 } }
  );
  buyer.referralRewarded = true;
  await buyer.save();
}

async function onOrderVerifiedSideEffects(order: any) {
  if (order.movieId) {
    await MovieModel.updateOne(
      { id: order.movieId },
      { $inc: { salesCountAll: 1, salesCount7d: 1 } }
    );
  }
  if (order.telegramUserId) {
    await awardReferralBonusOnce(order.telegramUserId, order.orderId);
  }
}

function normalizeUtr(raw: unknown): string {
  return String(raw || '').replace(/[^a-zA-Z0-9]/g, '').trim().toUpperCase();
}

function maskUtrCode(utr?: string): string | undefined {
  const clean = normalizeUtr(utr);
  if (!clean) return undefined;
  if (clean.length <= 4) return '****';
  if (clean.length <= 8) return `${clean.slice(0, 2)}****${clean.slice(-2)}`;
  return `${clean.slice(0, 4)}****${clean.slice(-4)}`;
}

function extractTelegramUser(req: any): { telegramUserId: string; telegramUsername: string } {
  const body = req.body || {};
  let id = String(body.telegramUserId || body.telegramUser?.id || req.query?.telegramUserId || '').trim();
  let username = String(body.telegramUsername || body.telegramUser?.username || '').trim();

  const rawInitData = String(body.initData || req.headers['x-telegram-init-data'] || '').trim();
  if (rawInitData) {
    try {
      const params = new URLSearchParams(rawInitData);
      const userJson = params.get('user');
      if (userJson) {
        const parsed = JSON.parse(userJson);
        if (parsed?.id) id = String(parsed.id);
        if (parsed?.username) username = String(parsed.username);
      }
    } catch {
      // Ignore malformed initData
    }
  }

  return { telegramUserId: id, telegramUsername: username };
}

function sanitizePublicMovie(movie: any) {
  const { deliveryCode: _hidden, ...safe } = movie || {};
  return {
    ...safe,
    priceNumeric: extractFixedPrice(safe),
    languages:
      Array.isArray(safe.languages) && safe.languages.length > 0
        ? safe.languages
        : ['Hindi', 'English'],
  };
}

function sanitizeOrderForPublic(order: any) {
  const obj: any = order?.toObject ? order.toObject() : { ...order };
  obj.upiPaymentUri = obj.upiPaymentUri || obj.qrString;
  obj.upiPayeeName = obj.upiPayeeName || obj.payeeName;
  obj.claimDeepLink =
    obj.claimDeepLink ||
    `https://t.me/${BOT_HANDLE}?start=${encodeURIComponent(obj.claimToken || `claim_${obj.orderId}`)}`;
  if (obj.status !== 'verified') {
    delete obj.telegramInviteLink;
  }
  return obj;
}

function isSuspiciousUtrPattern(utr: string): string | null {
  const clean = normalizeUtr(utr);
  if (!clean) return null;

  if (!/^\d{12}$/.test(clean)) {
    return 'UTR is not a standard 12-digit numeric code';
  }
  if (/^(\d)\1{11}$/.test(clean)) {
    return 'Repeated single-digit pattern detected';
  }
  const isAscending =
    '012345678901'.includes(clean) ||
    clean.split('').every((ch, idx, arr) => idx === 0 || (Number(ch) - Number(arr[idx - 1]) + 10) % 10 === 1);
  const isDescending =
    '987654321098'.includes(clean) ||
    clean.split('').every((ch, idx, arr) => idx === 0 || (Number(arr[idx - 1]) - Number(ch) + 10) % 10 === 1);
  if (isAscending || isDescending) {
    return 'Sequential numeric UTR pattern detected';
  }
  const uniqueDigits = new Set(clean.split(''));
  if (uniqueDigits.size <= 2) {
    return 'Low digit variety suspicious UTR pattern';
  }
  return null;
}

async function computeUtrFlagForOrder(order: any) {
  const utr = normalizeUtr(order?.matchedUtr || order?.userUtr);
  if (!utr) {
    return { utrFlag: 'none' as const, utrFlagReason: '', utrOccurrenceCount: 0 };
  }

  const otherMatches = await OrderModel.find({
    orderId: { $ne: order.orderId },
    $or: [{ matchedUtr: utr }, { userUtr: utr }],
  })
    .select('orderId status')
    .lean();

  const occurrenceCount = otherMatches.length + 1;
  const verifiedConflict = otherMatches.some((o: any) => o.status === 'verified');

  if (verifiedConflict || otherMatches.length > 0) {
    return {
      utrFlag: 'duplicate' as const,
      utrFlagReason: verifiedConflict
        ? `Already used on a verified order (${occurrenceCount} orders share this UTR)`
        : `Submitted across ${occurrenceCount} orders`,
      utrOccurrenceCount: occurrenceCount,
    };
  }

  const suspiciousReason = isSuspiciousUtrPattern(utr);
  if (suspiciousReason) {
    return {
      utrFlag: 'suspicious' as const,
      utrFlagReason: suspiciousReason,
      utrOccurrenceCount: occurrenceCount,
    };
  }

  return { utrFlag: 'none' as const, utrFlagReason: '', utrOccurrenceCount: occurrenceCount };
}

// ============================================================
// TELEGRAM BOT API & ONE-TIME INVITE LINK GENERATOR
// ============================================================
async function callTelegramBotApi(method: string, payload: Record<string, any>) {
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!botToken) {
    throw new Error('TELEGRAM_BOT_TOKEN not configured');
  }

  const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    const err = new Error(data?.description || `Telegram ${method} failed`);
    (err as any).code = data?.error_code;
    throw err;
  }
  return data.result;
}

async function generateTelegramInviteLink(
  channelId: string,
  orderId: string
): Promise<string | null> {
  try {
    const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
    if (!BOT_TOKEN || !channelId) return null;

    let chatId = channelId.trim();
    if (!chatId.startsWith('@') && !chatId.startsWith('-')) {
      chatId = '@' + chatId;
    }

    const response = await fetch(
      `https://api.telegram.org/bot${BOT_TOKEN}/createChatInviteLink`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          member_limit: 1,
          name: `Order ${orderId}`,
        }),
      }
    );

    const data: any = await response.json();
    if (!data.ok) return null;
    return data.result.invite_link;
  } catch {
    return null;
  }
}

async function deliverPackToTelegramDm(
  order: any,
  opts: { isRedelivery?: boolean } = {}
): Promise<{ deliveryStatus: string; claimDeepLink: string; error?: string }> {
  await connectDB();

  const claimToken = order.claimToken || `claim_${order.orderId}`;
  const claimDeepLink = `https://t.me/${BOT_HANDLE}?start=${encodeURIComponent(claimToken)}`;

  if (opts.isRedelivery && order.lastRedeliveryAt) {
    const elapsed = Date.now() - new Date(order.lastRedeliveryAt).getTime();
    if (elapsed < 60_000) {
      return {
        deliveryStatus: 'rate_limited',
        claimDeepLink,
        error: `Please wait ${Math.ceil((60_000 - elapsed) / 1000)}s before re-sending.`,
      };
    }
  }

  const tgUserId = String(order.telegramUserId || '').trim();
  if (!tgUserId) {
    await OrderModel.updateOne(
      { orderId: order.orderId },
      {
        $set: {
          deliveryStatus: 'pending_claim',
          claimToken,
          claimDeepLink,
          deliveryError: 'No Telegram user ID attached; claim via bot.',
          ...(opts.isRedelivery ? { lastRedeliveryAt: new Date() } : {}),
        },
        ...(opts.isRedelivery ? { $inc: { redeliveryCount: 1 } } : {}),
      }
    );
    return { deliveryStatus: 'pending_claim', claimDeepLink };
  }

  const movie: any = await MovieModel.findOne({ id: order.movieId }).lean();
  const bundleFiles: any[] = Array.isArray(movie?.bundleFiles) ? movie.bundleFiles : [];
  const protectContent = movie?.protectContent !== false;

  try {
    await callTelegramBotApi('sendMessage', {
      chat_id: tgUserId,
      protect_content: protectContent,
      text:
        `FlixVault All-in-One Pack Verified!\n` +
        `Movie: ${order.movieTitle}\n` +
        `Order: ${order.orderId}\n` +
        `Pack: 480p • 720p • 1080p (All Languages)\n` +
        `Support: @${SUPPORT_BOT_HANDLE}`,
    });

    let sentCount = 0;
    let lastSendErr = '';

    for (const item of bundleFiles) {
      const caption = `${order.movieTitle} — ${item.label || item.quality || 'HD'} (${item.language || 'Multi'})`;
      try {
        if (item.telegramFileId) {
          await callTelegramBotApi('sendDocument', {
            chat_id: tgUserId,
            document: item.telegramFileId,
            caption,
            protect_content: protectContent,
          });
          sentCount++;
        } else if (item.telegramChatId && item.telegramMessageId) {
          await callTelegramBotApi('copyMessage', {
            chat_id: tgUserId,
            from_chat_id: item.telegramChatId,
            message_id: Number(item.telegramMessageId),
            protect_content: protectContent,
          });
          sentCount++;
        }
      } catch (itemErr: any) {
        lastSendErr = String(itemErr?.message || 'File send failed');
      }
    }

    if (sentCount === 0 && movie?.telegramChannelId) {
      const inviteLink = await generateTelegramInviteLink(movie.telegramChannelId, order.orderId);
      if (inviteLink) {
        await callTelegramBotApi('sendMessage', {
          chat_id: tgUserId,
          text: `One-time access link for ${order.movieTitle}:\n${inviteLink}`,
        });
        await OrderModel.updateOne(
          { orderId: order.orderId },
          {
            $set: {
              telegramInviteLink: inviteLink,
              telegramInviteGeneratedAt: new Date(),
              deliveryStatus: 'delivered',
              deliveredAt: new Date(),
              claimToken,
              claimDeepLink,
              deliveryError: lastSendErr || '',
              ...(opts.isRedelivery ? { lastRedeliveryAt: new Date() } : {}),
            },
            ...(opts.isRedelivery ? { $inc: { redeliveryCount: 1 } } : {}),
          }
        );
        return { deliveryStatus: 'delivered', claimDeepLink };
      }
    }

    if (sentCount === 0) {
      await OrderModel.updateOne(
        { orderId: order.orderId },
        {
          $set: {
            deliveryStatus: 'pending_claim',
            claimToken,
            claimDeepLink,
            deliveryError: lastSendErr || 'No bundleFiles or telegramChannelId configured on movie.',
            ...(opts.isRedelivery ? { lastRedeliveryAt: new Date() } : {}),
          },
          ...(opts.isRedelivery ? { $inc: { redeliveryCount: 1 } } : {}),
        }
      );
      return {
        deliveryStatus: 'pending_claim',
        claimDeepLink,
        error: lastSendErr || 'No bundle files configured on this movie.',
      };
    }

    await OrderModel.updateOne(
      { orderId: order.orderId },
      {
        $set: {
          deliveryStatus: 'delivered',
          deliveredAt: new Date(),
          claimToken,
          claimDeepLink,
          deliveryError: '',
          ...(opts.isRedelivery ? { lastRedeliveryAt: new Date() } : {}),
        },
        ...(opts.isRedelivery ? { $inc: { redeliveryCount: 1 } } : {}),
      }
    );

    return { deliveryStatus: 'delivered', claimDeepLink };
  } catch (err: any) {
    const msg = String(err?.message || 'DM delivery failed');
    const isBlocked = err?.code === 403 || /blocked|forbidden|initiate|chat not found/i.test(msg);
    const nextStatus = isBlocked ? 'pending_claim' : 'failed';

    await OrderModel.updateOne(
      { orderId: order.orderId },
      {
        $set: {
          deliveryStatus: nextStatus,
          claimToken,
          claimDeepLink,
          deliveryError: msg,
          ...(opts.isRedelivery ? { lastRedeliveryAt: new Date() } : {}),
        },
        ...(opts.isRedelivery ? { $inc: { redeliveryCount: 1 } } : {}),
      }
    );

    return { deliveryStatus: nextStatus, claimDeepLink, error: msg };
  }
}

// ============================================================
// ADMIN AUTH
// ============================================================
const SESSION_COOKIE = 'flixvault_admin_session';
const SECRET = process.env.SESSION_SECRET || 'flixvault_default_secret';
const ADMIN_CODE = process.env.ADMIN_ACCESS_CODE || 'flixvault_admin_2026';
const EXPIRY = 24 * 60 * 60 * 1000;

function createToken() {
  const payload = {
    role: 'admin',
    exp: Date.now() + EXPIRY,
    nonce: crypto.randomBytes(8).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifyToken(token: string | undefined): boolean {
  if (!token || !token.includes('.')) return false;
  const [p, s] = token.split('.');
  if (!p || !s) return false;
  const expected = crypto.createHmac('sha256', SECRET).update(p).digest('base64url');
  if (s.length !== expected.length) return false;
  try {
    if (!crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected))) return false;
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
    return payload.role === 'admin' && Date.now() < payload.exp;
  } catch {
    return false;
  }
}

function requireAdmin(req: any, res: any, next: any) {
  const token =
    req.cookies?.[SESSION_COOKIE] || req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!verifyToken(token)) return res.status(401).json({ error: 'Unauthorized' });
  next();
}

// ============================================================
// GMAIL IMAP — Dual Inbox (Slice + FamApp / FamPay) Payment Verification
// ============================================================
interface FamAppParsedAlert {
  isValid: boolean;
  amount?: number;
  utr?: string;
  fampayTxnId?: string;
  sender?: string;
  receivedAt?: Date;
  detectionReason?: string;
  provider?: 'famapp' | 'fampay' | 'slice' | 'unknown';
}

interface GmailAccountConfig {
  label: string;
  user: string;
  appPassword: string;
  host: string;
  port: number;
}

function getGmailAccounts(): GmailAccountConfig[] {
  const host = process.env.GMAIL_IMAP_HOST || 'imap.gmail.com';
  const port = parseInt(process.env.GMAIL_IMAP_PORT || '993', 10);
  const accounts: GmailAccountConfig[] = [];

  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
    accounts.push({
      label: 'Primary (Slice/Main)',
      user: process.env.GMAIL_USER.trim(),
      appPassword: process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, ''),
      host,
      port,
    });
  }

  if (process.env.GMAIL_USER_2 && process.env.GMAIL_APP_PASSWORD_2) {
    accounts.push({
      label: 'Secondary (FamPay)',
      user: process.env.GMAIL_USER_2.trim(),
      appPassword: process.env.GMAIL_APP_PASSWORD_2.replace(/\s+/g, ''),
      host,
      port,
    });
  }

  return accounts;
}

function getGmailConfig() {
  const primary = (process.env.GMAIL_VERIFIED_SENDER || 'no-reply@famapp.in').trim();
  const additionalRaw = (
    process.env.GMAIL_ADDITIONAL_SENDERS ??
    'slice.bank.in,noreply@slice.bank.in,no-reply@famapp.in,no-replay@famapp.in,famapp.in,fampay.in,fampay.club'
  ).trim();
  const additional = additionalRaw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const verifiedSenders = Array.from(new Set([primary.toLowerCase(), ...additional]));
  const accounts = getGmailAccounts();

  return {
    user: accounts[0]?.user || '',
    appPassword: accounts[0]?.appPassword || '',
    host: process.env.GMAIL_IMAP_HOST || 'imap.gmail.com',
    port: parseInt(process.env.GMAIL_IMAP_PORT || '993', 10),
    verifiedSender: primary,
    verifiedSenders,
    accounts,
  };
}

function detectProvider(from: string): 'famapp' | 'fampay' | 'slice' | 'unknown' {
  const s = (from || '').toLowerCase();
  if (s.includes('slice')) return 'slice';
  if (s.includes('famapp')) return 'famapp';
  if (s.includes('fampay')) return 'fampay';
  return 'unknown';
}

function isAllowedSender(rawFrom: string, allowedSenders: string[]): boolean {
  const senderLower = (rawFrom || '').toLowerCase();
  if (!senderLower || !senderLower.includes('@')) return false;
  return allowedSenders.some((allowed) => senderLower.includes(allowed.toLowerCase().trim()));
}

function isGmailConfigured(): boolean {
  return getGmailAccounts().length > 0;
}

function parseFamAppEmail(from: string, subject: string, text: string): FamAppParsedAlert {
  const config = getGmailConfig();
  const result: FamAppParsedAlert = { isValid: false, sender: from };

  if (!isAllowedSender(from, config.verifiedSenders)) {
    result.detectionReason = `Sender mismatch: ${from}`;
    return result;
  }

  const provider = detectProvider(from);
  result.provider = provider;
  const body = text || '';
  const combined = `${subject}\n${body}`;

  if (provider === 'slice') {
    if (
      /debited\s+from\s+your\s+slice\s+account/i.test(combined) ||
      /₹\s*[\d.]+\s*debited/i.test(combined)
    ) {
      result.detectionReason = 'Slice debit (money out) — not a payment';
      return result;
    }

    const amountMatch =
      combined.match(/Received\s+₹\s*([\d,]+(?:\.\d{1,2})?)/i) ||
      combined.match(/₹\s*([\d,]+(?:\.\d{1,2})?)/);
    if (!amountMatch) {
      result.detectionReason = 'Slice amount not found';
      return result;
    }
    const amount = parseFloat(amountMatch[1].replace(/,/g, ''));
    if (isNaN(amount) || amount <= 0) {
      result.detectionReason = 'Slice amount parse failed';
      return result;
    }
    result.amount = amount;

    const utrMatch =
      body.match(/UTR[:\s#-]*(\d{12})/i) ||
      body.match(/(?:Transaction|Txn|Ref|Reference)\s*(?:ID|No|Number)?[:\s#-]*([A-Z0-9]{8,24})/i) ||
      body.match(/\b(\d{12})\b/);
    if (utrMatch) result.utr = normalizeUtr(utrMatch[1]);

    if (/received/i.test(combined)) {
      result.isValid = true;
      return result;
    }
    result.detectionReason = 'Slice: no success keyword';
    return result;
  }

  const amountPatterns = [
    /₹\s*([\d,]+\.?\d*)/,
    /Rs\.?\s*([\d,]+\.?\d*)/i,
    /INR\s*([\d,]+\.?\d*)/i,
  ];
  let amount: number | undefined;
  for (const p of amountPatterns) {
    const m = body.match(p);
    if (m) {
      amount = parseFloat(m[1].replace(/,/g, ''));
      if (!isNaN(amount)) break;
    }
  }
  if (!amount) {
    result.detectionReason = 'Amount not found';
    return result;
  }
  result.amount = amount;

  const utrMatch = body.match(/UTR[:\s]*(\d{12})/i) || body.match(/\b(\d{12})\b/);
  if (utrMatch) result.utr = normalizeUtr(utrMatch[1]);

  const txnMatch = body.match(/transaction\s*id[:\s]*([A-Z0-9]+)/i) || body.match(/\b(FMP[A-Z0-9]+)\b/i);
  if (txnMatch) result.fampayTxnId = txnMatch[1];

  const successKeywords = ['received', 'success', 'credited'];
  const hasSuccess = successKeywords.some(
    (k) => body.toLowerCase().includes(k) || subject.toLowerCase().includes(k)
  );
  if (!hasSuccess) {
    result.detectionReason = 'No success keyword';
    return result;
  }

  result.isValid = true;
  return result;
}

async function fetchEmailsFromSingleAccount(acc: GmailAccountConfig, limit: number = 30) {
  const client = new ImapFlow({
    host: acc.host,
    port: acc.port,
    secure: true,
    auth: { user: acc.user, pass: acc.appPassword },
    logger: false,
  } as any);

  const emails: any[] = [];

  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const total = (client.mailbox as any)?.exists || 0;
      const start = Math.max(1, total - limit + 1);
      for await (const msg of client.fetch(`${start}:*`, { source: true })) {
        try {
          const parsed = await simpleParser((msg as any).source);
          emails.push({
            account: acc.user,
            from: parsed.from?.text || '',
            subject: parsed.subject || '',
            text: parsed.text || '',
            html: typeof parsed.html === 'string' ? parsed.html : '',
            date: parsed.date || new Date(),
            uid: (msg as any).uid,
          });
        } catch {
          // skip bad email
        }
      }
    } finally {
      lock.release();
    }
    await client.logout();
  } catch (err: any) {
    try {
      await client.logout();
    } catch {}
    console.warn(`[IMAP ${acc.user}] Fetch failed:`, err.message);
  }

  return emails.reverse();
}

async function fetchRecentEmails(limit: number = 30) {
  const accounts = getGmailAccounts();
  if (accounts.length === 0) {
    throw new Error('Gmail not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD.');
  }

  const perAccountLimit = accounts.length > 1 ? Math.max(20, Math.ceil(limit * 0.8)) : limit;
  const results = await Promise.all(
    accounts.map((acc) => fetchEmailsFromSingleAccount(acc, perAccountLimit))
  );

  return results
    .flat()
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}

async function testGmailImapConnection() {
  const start = Date.now();
  const accounts = getGmailAccounts();

  if (accounts.length === 0) {
    return {
      success: false,
      message: 'Gmail not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD.',
      durationMs: Date.now() - start,
    };
  }

  const statuses: string[] = [];
  let anyConnected = false;

  for (const acc of accounts) {
    const client = new ImapFlow({
      host: acc.host,
      port: acc.port,
      secure: true,
      auth: { user: acc.user, pass: acc.appPassword },
      logger: false,
    } as any);

    try {
      await client.connect();
      const lock = await client.getMailboxLock('INBOX');
      const exists = (client.mailbox as any)?.exists || 0;
      lock.release();
      await client.logout();
      anyConnected = true;
      statuses.push(`${acc.label} (${acc.user}): ${exists} msgs`);
    } catch (err: any) {
      try {
        await client.logout();
      } catch {}
      statuses.push(`${acc.label} (${acc.user}): FAILED (${err.message})`);
    }
  }

  return {
    success: anyConnected,
    message: statuses.join(' | '),
    durationMs: Date.now() - start,
  };
}

async function verifySingleOrderByUtr(order: any, utr: string) {
  await connectDB();

  const cleanUtr = normalizeUtr(utr);
  if (!/^\d{12}$/.test(cleanUtr)) {
    order.userUtr = cleanUtr;
    order.utrSubmittedAt = new Date();
    order.utrFlag = 'suspicious';
    order.utrFlagReason = 'Invalid UTR format (must be 12 digits)';
    await order.save();

    return {
      status: 400,
      body: {
        success: false,
        verified: false,
        code: 'INVALID_UTR',
        utrFlag: 'suspicious',
        message: 'Kripya sahi 12-digit UPI UTR number enter karein.',
      },
    };
  }

  const existingOrderWithUtr = await OrderModel.findOne({
    orderId: { $ne: order.orderId },
    status: 'verified',
    $or: [{ matchedUtr: cleanUtr }, { userUtr: cleanUtr }],
  }).lean();

  if (existingOrderWithUtr) {
    order.userUtr = cleanUtr;
    order.utrSubmittedAt = new Date();
    order.utrFlag = 'duplicate';
    order.utrFlagReason = `Duplicate UTR already verified on order ${(existingOrderWithUtr as any).orderId}`;
    await order.save();

    return {
      status: 409,
      body: {
        success: false,
        verified: false,
        code: 'DUPLICATE_UTR',
        utrFlag: 'duplicate',
        message: 'Yeh UTR pehle hi kisi order mein use ho chuka hai.',
      },
    };
  }

  const suspiciousPattern = isSuspiciousUtrPattern(cleanUtr);

  if (order.status === 'verified') {
    const delivery =
      order.deliveryStatus === 'delivered'
        ? { deliveryStatus: 'delivered', claimDeepLink: order.claimDeepLink }
        : await deliverPackToTelegramDm(order);

    const refreshed = await OrderModel.findOne({ orderId: order.orderId }).lean();
    return {
      status: 200,
      body: {
        success: true,
        verified: true,
        message:
          delivery.deliveryStatus === 'delivered'
            ? 'Payment verified! All-in-one pack sent to your Telegram DM.'
            : `Payment verified! Open @${BOT_HANDLE} to claim your pack.`,
        deliveryStatus: delivery.deliveryStatus,
        claimDeepLink: delivery.claimDeepLink,
        maskedUtr: order.maskedUtr || maskUtrCode(cleanUtr),
        order: sanitizeOrderForPublic(refreshed || order),
      },
    };
  }

  if (!isGmailConfigured()) {
    return {
      status: 503,
      body: {
        success: false,
        verified: false,
        code: 'IMAP_ERROR',
        message: 'Verification system abhi busy hai. Thodi der baad dubara try karein.',
      },
    };
  }

  const emails = await fetchRecentEmails(30);
  const expectedAmount = Number(order.payableAmount || 0);

  let matchedEmail: any = null;
  let matchedParsed: FamAppParsedAlert | null = null;

  for (const email of emails) {
    const haystack = `${email.from || ''} ${email.subject || ''} ${email.text || ''} ${email.html || ''}`.toUpperCase();
    if (!haystack.includes(cleanUtr)) continue;

    const parsed = parseFamAppEmail(
      email.from || '',
      email.subject || '',
      email.text || email.html || ''
    );

    if (parsed.isValid && parsed.amount !== undefined) {
      if (Math.abs(parsed.amount - expectedAmount) < 0.01) {
        matchedEmail = email;
        matchedParsed = parsed;
        break;
      }
    }
  }

  if (!matchedEmail || !matchedParsed) {
    const repeatAttempts = await OrderModel.countDocuments({
      orderId: { $ne: order.orderId },
      $or: [{ userUtr: cleanUtr }, { matchedUtr: cleanUtr }],
    });

    order.userUtr = cleanUtr;
    order.utrSubmittedAt = new Date();
    if (repeatAttempts > 0) {
      order.utrFlag = 'duplicate';
      order.utrFlagReason = `UTR submitted across ${repeatAttempts + 1} orders without verification`;
    } else if (suspiciousPattern) {
      order.utrFlag = 'suspicious';
      order.utrFlagReason = suspiciousPattern;
    } else {
      order.utrFlag = 'none';
      order.utrFlagReason = '';
    }
    await order.save();

    return {
      status: 400,
      body: {
        success: false,
        verified: false,
        code: 'UTR_NOT_FOUND',
        utrFlag: order.utrFlag,
        message: `UTR ${maskUtrCode(cleanUtr)} (₹${expectedAmount}) match nahi hua.`,
      },
    };
  }

  const now = new Date();
  const claimToken = order.claimToken || `claim_${order.orderId}`;
  const claimDeepLink = `https://t.me/${BOT_HANDLE}?start=${encodeURIComponent(claimToken)}`;

  order.status = 'verified';
  order.userUtr = cleanUtr;
  order.matchedUtr = cleanUtr;
  order.maskedUtr = maskUtrCode(cleanUtr);
  order.utrSubmittedAt = now;
  order.verifiedAt = now;
  order.claimToken = claimToken;
  order.claimDeepLink = claimDeepLink;
  order.utrFlag = suspiciousPattern ? 'suspicious' : 'none';
  order.utrFlagReason = suspiciousPattern || '';
  order.matchedAmountRupees = matchedParsed.amount ?? expectedAmount;
  order.matchedAmountPaise = Math.round((matchedParsed.amount ?? expectedAmount) * 100);
  if (matchedParsed.fampayTxnId) {
    order.fampayTxnId = matchedParsed.fampayTxnId;
  }
  order.verificationReason = `Verified via manual UTR ${maskUtrCode(cleanUtr)} matching ${detectProvider(matchedEmail.from)} alert.`;

  await order.save();

  if (order.packId === 'wallet_topup') {
    await creditFlixCoins(
      order.telegramUserId,
      Number(order.payableAmount || 0),
      'topup',
      order.orderId,
      `Wallet top-up UTR ${maskUtrCode(cleanUtr)}`
    );
  } else {
    await onOrderVerifiedSideEffects(order);
    await deliverPackToTelegramDm(order);
  }

  const refreshed = await OrderModel.findOne({ orderId: order.orderId }).lean();

  return {
    status: 200,
    body: {
      success: true,
      verified: true,
      message:
        order.packId === 'wallet_topup'
          ? `Wallet top-up verified! ${order.payableAmount} Flix Coins (FC) credited.`
          : 'Payment verified! All-in-one pack dispatched to your Telegram DM.',
      deliveryStatus: refreshed?.deliveryStatus || order.deliveryStatus,
      claimDeepLink: order.claimDeepLink,
      maskedUtr: order.maskedUtr,
      order: sanitizeOrderForPublic(refreshed || order),
    },
  };
}

async function runPaymentVerificationScan(limit: number = 20) {
  const start = Date.now();
  const details: any[] = [];
  let ordersVerifiedCount = 0;
  let ordersNeedsReviewCount = 0;
  let duplicatesRejectedCount = 0;

  try {
    await connectDB();
    await applyScheduledPriceDrops();

    if (!isGmailConfigured()) {
      return {
        success: false,
        scannedEmailsCount: 0,
        ordersVerifiedCount: 0,
        ordersNeedsReviewCount: 0,
        duplicatesRejectedCount: 0,
        details: [],
        durationMs: Date.now() - start,
        error: 'Verification mailbox not configured',
      };
    }

    const pendingUtrOrders = await OrderModel.find({
      status: 'pending',
      userUtr: { $regex: /^\d{12}$/ },
    }).sort({ createdAt: -1 });

    if (pendingUtrOrders.length === 0) {
      return {
        success: true,
        scannedEmailsCount: 0,
        ordersVerifiedCount: 0,
        ordersNeedsReviewCount: 0,
        duplicatesRejectedCount: 0,
        details: [],
        durationMs: Date.now() - start,
      };
    }

    const emails = await fetchRecentEmails(limit);

    for (const order of pendingUtrOrders) {
      const outcome = await verifySingleOrderByUtr(order, order.userUtr || '');
      if (outcome.body.verified) {
        ordersVerifiedCount++;
        details.push({ orderId: order.orderId, status: 'verified', reason: outcome.body.message });
      } else if (outcome.body.code === 'DUPLICATE_UTR') {
        duplicatesRejectedCount++;
        details.push({ orderId: order.orderId, status: 'duplicate', reason: outcome.body.message });
      } else {
        ordersNeedsReviewCount++;
        details.push({ orderId: order.orderId, status: 'not_found', reason: outcome.body.message });
      }
    }

    return {
      success: true,
      scannedEmailsCount: emails.length,
      ordersVerifiedCount,
      ordersNeedsReviewCount,
      duplicatesRejectedCount,
      details,
      durationMs: Date.now() - start,
    };
  } catch (err: any) {
    console.error('[PAYMENT SCAN ERROR]', err.message);
    return {
      success: false,
      scannedEmailsCount: 0,
      ordersVerifiedCount,
      ordersNeedsReviewCount,
      duplicatesRejectedCount,
      details,
      durationMs: Date.now() - start,
      error: err.message,
    };
  }
}

// ============================================================
// TELEGRAM BOT WEBHOOK (/start claim_<ORDER_ID>)
// ============================================================
app.post('/api/telegram/webhook', async (req, res) => {
  try {
    const update = req.body || {};
    const msg = update.message;
    if (!msg?.text || !msg?.chat?.id) {
      return res.json({ ok: true });
    }

    const chatId = String(msg.chat.id);
    const text = String(msg.text).trim();

    if (text.startsWith('/start')) {
      const payload = text.replace(/^\/start\s*/i, '').trim();
      if (payload.startsWith('claim_')) {
        await connectDB();
        const rawKey = payload.replace(/^claim_/i, '').trim();
        const candidateOrderId = rawKey.split('_')[0];
        const order = await OrderModel.findOne({
          $or: [
            { claimToken: payload },
            ...(rawKey ? [{ orderId: rawKey }] : []),
            ...(candidateOrderId ? [{ orderId: candidateOrderId }] : []),
          ],
        });

        if (!order || order.status !== 'verified') {
          await callTelegramBotApi('sendMessage', {
            chat_id: chatId,
            text: 'Claim link invalid or order is not verified yet. Check My Orders in FlixVault.',
          });
          return res.json({ ok: true });
        }

        order.telegramUserId = chatId;
        await order.save();
        const delivery = await deliverPackToTelegramDm(order);
        if (delivery.deliveryStatus !== 'delivered') {
          await callTelegramBotApi('sendMessage', {
            chat_id: chatId,
            text:
              `Order ${order.orderId} verified hai, lekin pack files abhi DM mein attach nahi ho paye.\n` +
              `Reason: ${delivery.error || 'Movie bundleFiles missing'}\n` +
              `Support: @${SUPPORT_BOT_HANDLE}`,
          });
        }
        return res.json({ ok: true });
      }

      await callTelegramBotApi('sendMessage', {
        chat_id: chatId,
        text:
          `Welcome to FlixVault!\n` +
          `Open the Mini App to buy ₹19 all-in-one movie packs (480p • 720p • 1080p + all languages).`,
      });
    }

    res.json({ ok: true });
  } catch (err: any) {
    console.error('[TG WEBHOOK]', err.message);
    res.json({ ok: true });
  }
});

// ============================================================
// HEALTH
// ============================================================
app.get('/api/health', async (_req, res) => {
  if (mongoose.connection.readyState !== 1) {
    try {
      await Promise.race([
        connectDB(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 6000)),
      ]);
    } catch {}
  }

  res.json({
    status: 'ok',
    database: {
      connected: mongoose.connection.readyState === 1,
      name: mongoose.connection.name || null,
      readyState: mongoose.connection.readyState,
    },
    telegram: {
      botConfigured: !!process.env.TELEGRAM_BOT_TOKEN,
      botHandle: `@${BOT_HANDLE}`,
      supportBotHandle: `@${SUPPORT_BOT_HANDLE}`,
    },
    gmail: {
      configured: isGmailConfigured(),
      accountsCount: getGmailAccounts().length,
      verifiedSenders: getGmailConfig().verifiedSenders,
    },
    cron: {
      configured: !!process.env.CRON_SECRET,
    },
    timestamp: new Date().toISOString(),
  });
});

// ============================================================
// PUBLIC ROUTES (Strips admin-only deliveryCode)
// ============================================================
app.get('/api/movies', async (req, res) => {
  try {
    await connectDB();
    await applyScheduledPriceDrops();
    const lang = String(req.query?.language || '').trim().toLowerCase();
    const search = String(req.query?.search || '').trim().toLowerCase();
    const trending = String(req.query?.trending || '') === '1';

    const sortQuery: any = trending
      ? { salesCount7d: -1, salesCountAll: -1, createdAt: -1 }
      : { isFeatured: -1, heroOrder: 1, createdAt: -1 };

    const movies = await MovieModel.find({ isEnabled: { $ne: false } })
      .sort(sortQuery)
      .lean();

    const filtered = movies
      .filter((m: any) => {
        if (lang && lang !== 'all') {
          const langs: string[] = Array.isArray(m.languages) ? m.languages : [];
          if (!langs.some((l) => String(l).toLowerCase().includes(lang))) return false;
        }
        if (search) {
          const hay = `${m.title || ''} ${m.tagline || ''} ${(m.genres || []).join(' ')} ${m.year || ''}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .map(sanitizePublicMovie);

    res.json({ movies: filtered, storage: 'mongodb' });
  } catch (err: any) {
    console.error('[MOVIES] Error:', err.message);
    res.status(500).json({ error: 'Failed to load movies' });
  }
});

const AVAILABLE_LANGUAGES = [
  'Hindi', 'English', 'Tamil', 'Telugu', 'Malayalam', 'Kannada',
  'Bengali', 'Marathi', 'Punjabi', 'Gujarati', 'Bhojpuri', 'Urdu',
];

const AVAILABLE_ASPECT_RATIOS = [
  { value: '2:3', label: '2:3 — Classic Movie Poster (Vertical)' },
  { value: '16:9', label: '16:9 — Cinematic Widescreen' },
  { value: '1:1', label: '1:1 — Square (Instagram Style)' },
  { value: '4:5', label: '4:5 — Portrait (Mobile Optimized)' },
];

app.get('/api/languages', (_req, res) => {
  res.json({
    languages: AVAILABLE_LANGUAGES,
    aspectRatios: AVAILABLE_ASPECT_RATIOS,
  });
});

app.get('/api/settings', async (_req, res) => {
  try {
    await connectDB();
    const settings: any = await SettingsModel.findOne({ key: 'global' }).lean();
    res.json({
      ...(settings || { featuredMovieId: '', storefrontMaxTitles: 5 }),
      botHandle: `@${BOT_HANDLE}`,
      supportBotHandle: `@${SUPPORT_BOT_HANDLE}`,
    });
  } catch (err: any) {
    console.error('[SETTINGS] Error:', err.message);
    res.status(500).json({ error: 'Failed to load settings' });
  }
});

app.get('/api/settings/announcement', async (_req, res) => {
  try {
    await connectDB();
    const settings = await SettingsModel.findOne({ key: 'global' }).lean();
    const announcement = (settings as any)?.announcement;
    res.json({
      success: true,
      text:
        announcement?.text ||
        `FlixVault All-in-One Pack ₹19 (480p/720p/1080p + All Languages) · DM Delivery: @${BOT_HANDLE}`,
      enabled: announcement?.enabled !== false,
    });
  } catch {
    res.json({
      success: true,
      text: `FlixVault Instant Telegram DM Delivery · @${BOT_HANDLE}`,
      enabled: true,
    });
  }
});

app.get('/api/movies/:id/poster', async (req, res) => {
  try {
    await connectDB();
    const movie = await MovieModel.findOne({ id: req.params.id }).lean();
    if (!movie?.posterStorageId) return res.status(404).json({ error: 'No poster' });

    const bucket = getBucket();
    const fileId = new mongoose.Types.ObjectId(movie.posterStorageId);
    res.setHeader('Content-Type', movie.posterContentType || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000');
    bucket.openDownloadStream(fileId).pipe(res);
  } catch (err: any) {
    console.error('[POSTER GET] Error:', err.message);
    res.status(500).json({ error: 'Failed to load poster' });
  }
});

// ============================================================
// PROFILE, WATCHLIST, FLIX COIN WALLET & REFERRAL
// ============================================================
app.post('/api/user/watchlist/toggle', async (req, res) => {
  try {
    await connectDB();
    const { telegramUserId, telegramUsername } = extractTelegramUser(req);
    const movieId = String(req.body?.movieId || '').trim();
    if (!telegramUserId || !movieId) {
      return res.json({ success: true, watchlist: [] });
    }

    const profile: any = await ensureUserProfile(telegramUserId, telegramUsername);
    const set = new Set<string>(profile.watchlist || []);
    if (set.has(movieId)) set.delete(movieId);
    else set.add(movieId);
    profile.watchlist = Array.from(set);
    await profile.save();
    res.json({ success: true, watchlist: profile.watchlist });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/user/credits', async (req, res) => {
  try {
    await connectDB();
    const { telegramUserId } = extractTelegramUser(req);
    if (!telegramUserId) {
      return res.json({ success: true, creditBalance: 0, referralCount: 0, referralCode: '' });
    }
    const profile: any = await ensureUserProfile(telegramUserId);
    res.json({
      success: true,
      creditBalance: Number(profile?.creditBalance || 0),
      referralCode: profile?.referralCode || `REF${telegramUserId.slice(-6)}`,
      referralLink: `https://t.me/${BOT_HANDLE}?start=ref_${profile?.referralCode || `REF${telegramUserId.slice(-6)}`}`,
      referralCount: Number(profile?.referralCount || 0),
      watchlist: profile?.watchlist || [],
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/user/wallet/ledger', async (req, res) => {
  try {
    await connectDB();
    const { telegramUserId } = extractTelegramUser(req);
    if (!telegramUserId) return res.json({ success: true, balance: 0, entries: [] });
    const profile: any = await ensureUserProfile(telegramUserId);
    const entries = await FlixCoinLedgerModel.find({ telegramUserId })
      .sort({ createdAt: -1 })
      .limit(25)
      .lean();
    res.json({
      success: true,
      balance: Number(profile?.creditBalance || 0),
      rate: '1 FC = ₹1',
      entries,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/user/wallet/topup', async (req, res) => {
  try {
    await connectDB();
    const { telegramUserId, telegramUsername } = extractTelegramUser(req);
    const amount = Number(req.body?.amount || 0);
    if (!telegramUserId) return res.status(400).json({ error: 'Telegram user ID required' });
    if (![50, 100, 200, 500].includes(amount)) {
      return res.status(400).json({ error: 'Top-up slabs: 50, 100, 200, 500' });
    }
    await ensureUserProfile(telegramUserId, telegramUsername);

    const settings: any = await SettingsModel.findOne({ key: 'global' }).lean();
    const cleanVpa = String(settings?.upiConfig?.upiVpa || process.env.UPI_VPA || 'flixvault@upi').trim();
    const cleanPayee = String(settings?.upiConfig?.payeeName || 'FlixVault Cinema').replace(/\s+/g, '_');
    const orderId = `FC-${Date.now().toString(36).toUpperCase()}`;
    const upiString = `upi://pay?pa=${cleanVpa}&pn=${cleanPayee}&am=${amount.toFixed(2)}&cu=INR&tn=${orderId}`;

    const order = await OrderModel.create({
      orderId,
      movieId: 'wallet_topup',
      movieTitle: `${amount} Flix Coins (FC) Top-Up`,
      packId: 'wallet_topup',
      packLabel: '1 FC = ₹1 Wallet Balance',
      originalPrice: amount,
      payableAmount: amount,
      status: 'pending',
      telegramUserId,
      telegramUsername,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      upiVpa: cleanVpa,
      payeeName: cleanPayee,
      qrString: upiString,
      upiPaymentUri: upiString,
      upiPayeeName: cleanPayee,
    });

    res.json({ success: true, order: sanitizeOrderForPublic(order) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// MOVIE REQUEST QUEUE & QUICK POST-ORDER FEEDBACK
// ============================================================
app.post('/api/requests', async (req, res) => {
  try {
    await connectDB();
    const title = String(req.body?.title || '').trim();
    const note = String(req.body?.note || '').trim().slice(0, 200);
    if (title.length < 2) return res.status(400).json({ error: 'Movie name required' });
    const { telegramUserId, telegramUsername } = extractTelegramUser(req);

    const normalizedKey = normalizeMovieKey(title);
    await MovieRequestModel.create({
      rawTitle: title,
      normalizedKey,
      note,
      telegramUserId,
      telegramUsername,
      status: 'open',
    });

    const totalForKey = await MovieRequestModel.countDocuments({
      normalizedKey,
      status: 'open',
    });
    res.json({ success: true, normalizedKey, count: totalForKey });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/orders/:orderId/feedback', async (req, res) => {
  try {
    await connectDB();
    const printRating = Number(req.body?.printRating || 0);
    const audioOk = req.body?.audioOk !== false;
    const note = String(req.body?.note || '').trim().slice(0, 240);
    if (printRating < 1 || printRating > 5) {
      return res.status(400).json({ error: 'printRating must be 1..5' });
    }

    const order: any = await OrderModel.findOne({ orderId: req.params.orderId }).lean();
    if (!order || order.status !== 'verified') {
      return res.status(400).json({ error: 'Feedback allowed only for verified orders' });
    }

    const fb = await FeedbackModel.findOneAndUpdate(
      { orderId: order.orderId },
      {
        orderId: order.orderId,
        movieId: order.movieId,
        telegramUserId: order.telegramUserId || '',
        printRating,
        audioOk,
        note,
      },
      { upsert: true, new: true }
    );
    res.json({ success: true, feedback: fb });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// ORDER ROUTES (Fixed Pack Amount + Flix Coin Wallet + Dual QR)
// ============================================================
app.post('/api/orders/create', async (req, res) => {
  try {
    await connectDB();
    await applyScheduledPriceDrops();
    const { movieId, qrId, packId, useWallet } = req.body || {};
    const { telegramUserId, telegramUsername } = extractTelegramUser(req);
    if (!movieId) return res.status(400).json({ error: 'movieId is required' });

    const movie = await MovieModel.findOne({ id: movieId }).lean();
    if (!movie) {
      return res.status(404).json({ error: `Movie ${movieId} not found.` });
    }

    const fixedPrice = extractFixedPrice(movie);
    const orderId = `FLX-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;

    if (useWallet && telegramUserId) {
      const debit = await debitFlixCoinsAtomic(
        telegramUserId,
        fixedPrice,
        orderId,
        `Pack: ${movie.title}`
      );
      if (!debit.ok) {
        return res.status(400).json({ error: debit.error || 'Insufficient Flix Coins' });
      }

      const claimToken = `claim_${orderId}`;
      const claimDeepLink = `https://t.me/${BOT_HANDLE}?start=${encodeURIComponent(claimToken)}`;
      const walletOrder = await OrderModel.create({
        orderId,
        movieId: movie.id,
        movieTitle: movie.title,
        packId: packId || 'all_in_one_pack',
        packLabel: '480p + 720p + 1080p All Languages',
        originalPrice: fixedPrice,
        creditApplied: fixedPrice,
        discountAmount: fixedPrice,
        payableAmount: 0,
        paidWithWallet: true,
        status: 'verified',
        verifiedAt: new Date(),
        verificationReason: 'Paid via Flix Coin wallet (1 FC = ₹1)',
        telegramUserId,
        telegramUsername,
        deliveryStatus: 'pending',
        claimToken,
        claimDeepLink,
      });

      await onOrderVerifiedSideEffects(walletOrder);
      await deliverPackToTelegramDm(walletOrder);
      const fresh = await OrderModel.findOne({ orderId }).lean();
      return res.json({ success: true, order: sanitizeOrderForPublic(fresh || walletOrder) });
    }

    const settings: any = await SettingsModel.findOne({ key: 'global' }).lean();
    const configuredQrs = Array.isArray(settings?.upiConfig?.qrOptions)
      ? settings.upiConfig.qrOptions.filter((q: any) => q && q.enabled !== false && q.upiVpa).slice(0, 2)
      : [];

    const chosenQr =
      (qrId && configuredQrs.find((q: any) => q.id === qrId)) ||
      configuredQrs[0] || {
        id: qrId || 'slice',
        label: 'Slice QR',
        upiVpa: settings?.upiConfig?.upiVpa || process.env.UPI_VPA || 'flixvault@upi',
        payeeName: settings?.upiConfig?.payeeName || 'FlixVault Cinema',
      };

    const claimToken = `claim_${orderId}`;
    const claimDeepLink = `https://t.me/${BOT_HANDLE}?start=${encodeURIComponent(claimToken)}`;
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    const amountStr = fixedPrice.toFixed(2);
    const cleanPayeeName = String(chosenQr.payeeName || settings?.upiConfig?.payeeName || 'FlixVault Cinema')
      .trim()
      .replace(/\s+/g, '_');
    const cleanVpa = String(
      chosenQr.upiVpa || settings?.upiConfig?.upiVpa || process.env.UPI_VPA || 'flixvault@upi'
    ).trim();
    const cleanOrderId = orderId.replace(/[^A-Za-z0-9-]/g, '');
    const upiString = `upi://pay?pa=${cleanVpa}&pn=${cleanPayeeName}&am=${amountStr}&cu=INR&tn=${cleanOrderId}`;

    const order = new OrderModel({
      orderId,
      movieId: movie.id,
      movieTitle: movie.title,
      packId: packId || 'all_in_one_pack',
      packLabel: '480p + 720p + 1080p All Languages',
      originalPrice: fixedPrice,
      creditApplied: 0,
      payableAmount: fixedPrice,
      discountAmount: 0,
      status: 'pending',
      selectedQrId: chosenQr.id || 'slice',
      telegramUserId,
      telegramUsername,
      deliveryStatus: 'pending',
      claimToken,
      claimDeepLink,
      expiresAt,
      utrFlag: 'none',
      utrFlagReason: '',
      upiVpa: cleanVpa,
      payeeName: cleanPayeeName,
      qrString: upiString,
      upiPaymentUri: upiString,
      upiPayeeName: cleanPayeeName,
    });
    await order.save();

    res.json({ success: true, order: sanitizeOrderForPublic(order) });
  } catch (err: any) {
    console.error('[ORDER CREATE]', err.message);
    res.status(500).json({ error: err.message || 'Failed to create order' });
  }
});

async function handleVerifyUtrRoute(req: any, res: any) {
  try {
    await connectDB();
    const orderId = String(req.params?.orderId || req.body?.orderId || '').trim();
    const rawUtr = req.body?.utr ?? req.body?.userUtr ?? '';
    const { telegramUserId, telegramUsername } = extractTelegramUser(req);

    if (!orderId) {
      return res.status(400).json({ success: false, verified: false, message: 'orderId is required' });
    }

    const order = await OrderModel.findOne({ orderId });
    if (!order) {
      return res.status(404).json({ success: false, verified: false, message: 'Order not found' });
    }

    if (telegramUserId && !order.telegramUserId) {
      order.telegramUserId = telegramUserId;
      if (telegramUsername) order.telegramUsername = telegramUsername;
      await order.save();
    }

    const outcome = await verifySingleOrderByUtr(order, rawUtr);
    return res.status(outcome.status).json(outcome.body);
  } catch (err: any) {
    console.error('[VERIFY UTR ROUTE]', err.message);
    return res.status(500).json({
      success: false,
      verified: false,
      code: 'IMAP_ERROR',
      message: 'Verification system abhi busy hai. Thodi der baad dubara try karein.',
    });
  }
}

app.post('/api/orders/:orderId/verify-utr', handleVerifyUtrRoute);
app.post('/api/orders/submit-utr', handleVerifyUtrRoute);

app.post('/api/orders/:orderId/redeliver', async (req, res) => {
  try {
    await connectDB();
    const order = await OrderModel.findOne({ orderId: req.params.orderId });
    if (!order) return res.status(404).json({ error: 'Order not found' });
    if (order.status !== 'verified') {
      return res.status(400).json({ error: 'Order is not verified yet' });
    }

    const { telegramUserId } = extractTelegramUser(req);
    if (telegramUserId && !order.telegramUserId) {
      order.telegramUserId = telegramUserId;
      await order.save();
    }

    const result = await deliverPackToTelegramDm(order, { isRedelivery: true });
    res.json({
      success: result.deliveryStatus !== 'rate_limited',
      deliveryStatus: result.deliveryStatus,
      claimUrl: result.claimDeepLink,
      message:
        result.deliveryStatus === 'delivered'
          ? 'All-in-one pack re-sent to your Telegram DM!'
          : result.error || `Open @${BOT_HANDLE} to claim your pack.`,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Redelivery failed' });
  }
});

app.get('/api/orders/:orderId', async (req, res) => {
  try {
    await connectDB();
    const order = await OrderModel.findOne({ orderId: req.params.orderId });
    if (!order) return res.status(404).json({ error: 'Order not found' });

    if (order.status === 'pending' && order.expiresAt && new Date(order.expiresAt) < new Date()) {
      order.status = 'expired';
      await order.save();
    }

    res.json(sanitizeOrderForPublic(order));
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to load order' });
  }
});

// ============================================================
// ORDER RECOVERY (by orderIds, telegramUserId, or 12-digit UTR)
// ============================================================
app.post('/api/orders/recover', async (req, res) => {
  try {
    await connectDB();
    const { orderIds, utr } = req.body || {};
    const { telegramUserId } = extractTelegramUser(req);

    const clauses: any[] = [];
    if (Array.isArray(orderIds) && orderIds.length > 0) {
      clauses.push({ orderId: { $in: orderIds.slice(0, 20) } });
    }
    if (telegramUserId) {
      clauses.push({ telegramUserId });
    }
    const cleanUtr = normalizeUtr(utr);
    if (/^\d{12}$/.test(cleanUtr)) {
      clauses.push({ $or: [{ matchedUtr: cleanUtr }, { userUtr: cleanUtr }] });
    }

    if (clauses.length === 0) {
      return res.json({ success: true, orders: [], count: 0 });
    }

    const orders = await OrderModel.find({ $or: clauses })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();

    const sanitized = orders.map(sanitizeOrderForPublic);
    res.json({ success: true, orders: sanitized, count: sanitized.length });
  } catch (err: any) {
    console.error('[ORDER RECOVER] Error:', err.message);
    res.status(500).json({ error: 'Failed to recover orders' });
  }
});

// ============================================================
// EXTERNAL CRON ENDPOINT
// ============================================================
app.all('/api/cron/verify-payments', async (req, res) => {
  const providedSecret = req.query.secret || req.headers['x-cron-secret'];
  const expectedSecret = process.env.CRON_SECRET;

  if (!expectedSecret) {
    return res.status(500).json({ error: 'CRON_SECRET not configured on server' });
  }
  if (providedSecret !== expectedSecret) {
    return res.status(401).json({ error: 'Unauthorized — invalid cron secret' });
  }

  try {
    const result = await runPaymentVerificationScan(30);
    res.json({
      success: true,
      ...result,
      triggeredBy: 'external-cron',
      triggeredAt: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/cron/ping', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ============================================================
// AUTH ROUTES
// ============================================================
app.post('/api/auth/login', (req, res) => {
  const { accessCode } = req.body || {};
  if (!accessCode || String(accessCode).trim() !== ADMIN_CODE) {
    return res.status(401).json({ error: 'Invalid access code' });
  }
  const token = createToken();
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    maxAge: EXPIRY,
    path: '/',
  });
  res.json({ success: true, token });
});

app.get('/api/auth/me', (req, res) => {
  const token =
    req.cookies?.[SESSION_COOKIE] || req.headers.authorization?.replace(/^Bearer\s+/i, '');
  res.json({ authenticated: verifyToken(token) });
});

app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.json({ success: true });
});

// ============================================================
// ADMIN MOVIES, BULK IMPORT, REQUESTS & FEEDBACK
// ============================================================
app.get('/api/admin/movies', requireAdmin, async (_req, res) => {
  try {
    await connectDB();
    const movies = await MovieModel.find({}).sort({ isFeatured: -1, createdAt: -1 }).lean();
    res.json({ movies, storage: 'mongodb' });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to load admin movies' });
  }
});

app.post('/api/admin/movies/bulk-import', requireAdmin, async (req, res) => {
  try {
    await connectDB();
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length === 0) {
      return res.status(400).json({ error: 'items array is required' });
    }
    if (items.length > 200) {
      return res.status(400).json({ error: 'Max 200 items per batch' });
    }

    let created = 0;
    let updated = 0;
    let failed = 0;
    const warnings: string[] = [];

    for (let i = 0; i < items.length; i++) {
      const raw = items[i] || {};
      const title = String(raw.title || '').trim();
      if (!title) {
        failed++;
        warnings.push(`Row ${i + 1}: missing title`);
        continue;
      }

      const id =
        String(raw.id || '').trim() ||
        `mv-${normalizeMovieKey(title).replace(/\s+/g, '-').slice(0, 24)}-${i + 1}`;
      const existing: any = await MovieModel.findOne({ id }).select('deliveryCode').lean();
      const deliveryCode = existing?.deliveryCode || generateFlxCode();

      const bundleFiles = Array.isArray(raw.bundleFiles)
        ? raw.bundleFiles
            .map((bf: any) => ({
              quality: String(bf?.quality || '1080p').trim(),
              language: String(bf?.language || 'Hindi + English').trim(),
              label: String(bf?.label || '').trim(),
              telegramChatId: String(bf?.telegramChatId || '').trim(),
              telegramMessageId: bf?.telegramMessageId ? Number(bf.telegramMessageId) : undefined,
              telegramFileId: String(bf?.telegramFileId || '').trim(),
            }))
            .filter(
              (bf: any) =>
                bf.telegramFileId || (bf.telegramChatId && bf.telegramMessageId)
            )
        : [];

      const telegramChannelId = String(raw.telegramChannelId || '').trim();
      if (bundleFiles.length === 0 && !telegramChannelId) {
        warnings.push(`${id} (${title}): no bundleFiles or telegramChannelId`);
      }

      const priceNumeric = extractFixedPrice(raw);
      const doc = {
        ...raw,
        id,
        title,
        mediaType: raw.mediaType === 'series' ? 'series' : 'movie',
        synopsis: String(raw.synopsis || raw.tagline || `${title} all-in-one pack.`).trim(),
        year: Number(raw.year) || new Date().getFullYear(),
        genres: Array.isArray(raw.genres) ? raw.genres : ['Action'],
        priceNumeric,
        priceSample: String(raw.priceSample || `₹${priceNumeric}`).trim(),
        resolution: String(raw.resolution || '1080p').trim(),
        languages:
          Array.isArray(raw.languages) && raw.languages.length > 0
            ? raw.languages
            : ['Hindi', 'English'],
        bundleFiles,
        telegramChannelId,
        protectContent: raw.protectContent !== false,
        isEnabled: raw.isEnabled === true,
        deliveryCode,
      };

      await MovieModel.findOneAndUpdate({ id }, doc, {
        upsert: true,
        setDefaultsOnInsert: true,
      });

      if (existing) updated++;
      else created++;
    }

    res.json({
      success: true,
      created,
      updated,
      failed,
      warnings: warnings.slice(0, 50),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Bulk import failed' });
  }
});

app.post('/api/admin/movies', requireAdmin, async (req, res) => {
  try {
    await connectDB();
    const data = req.body;
    if (!data.title?.trim()) return res.status(400).json({ error: 'Title required' });
    if (!data.synopsis?.trim()) return res.status(400).json({ error: 'Synopsis required' });

    const id = data.id || `mv-${Date.now().toString().slice(-6)}`;
    const deliveryCode =
      typeof data.deliveryCode === 'string' && data.deliveryCode.trim()
        ? data.deliveryCode.trim().toUpperCase()
        : generateFlxCode();

    const movie = await MovieModel.findOneAndUpdate(
      { id },
      { ...data, id, deliveryCode },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    res.status(201).json({ success: true, movie });
  } catch (err: any) {
    console.error('[CREATE MOVIE]', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/movies/:id', requireAdmin, async (req, res) => {
  try {
    await connectDB();
    const existing: any = await MovieModel.findOne({ id: req.params.id }).lean();
    const deliveryCode =
      typeof req.body?.deliveryCode === 'string' && req.body.deliveryCode.trim()
        ? req.body.deliveryCode.trim().toUpperCase()
        : existing?.deliveryCode || generateFlxCode();

    const movie = await MovieModel.findOneAndUpdate(
      { id: req.params.id },
      { ...req.body, id: req.params.id, deliveryCode },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    res.json({ success: true, movie });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/movies/:id/regenerate-code', requireAdmin, async (req, res) => {
  try {
    await connectDB();
    const newCode = generateFlxCode();
    const movie = await MovieModel.findOneAndUpdate(
      { id: req.params.id },
      { $set: { deliveryCode: newCode } },
      { new: true }
    );
    if (!movie) return res.status(404).json({ error: 'Movie not found' });
    res.json({ success: true, deliveryCode: newCode, movie });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/movies/:id', requireAdmin, async (req, res) => {
  try {
    await connectDB();
    const movie = await MovieModel.findOne({ id: req.params.id });
    if (!movie) return res.status(404).json({ error: 'Movie not found' });

    if (movie.posterStorageId) {
      try {
        const bucket = getBucket();
        await bucket.delete(new mongoose.Types.ObjectId(movie.posterStorageId));
      } catch {}
    }

    await MovieModel.deleteOne({ id: req.params.id });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/admin/movies/:id/feature', requireAdmin, async (req, res) => {
  try {
    await connectDB();
    await MovieModel.updateMany({}, { isFeatured: false });
    const movie = await MovieModel.findOneAndUpdate(
      { id: req.params.id },
      { isFeatured: true, isEnabled: true },
      { new: true }
    );
    if (!movie) return res.status(404).json({ error: 'Movie not found' });
    res.json({ success: true, movie });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/admin/movies/:id/toggle', requireAdmin, async (req, res) => {
  try {
    await connectDB();
    const movie = await MovieModel.findOne({ id: req.params.id });
    if (!movie) return res.status(404).json({ error: 'Movie not found' });
    movie.isEnabled = !movie.isEnabled;
    await movie.save();
    res.json({ success: true, movie });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/requests', requireAdmin, async (_req, res) => {
  try {
    await connectDB();
    const grouped = await MovieRequestModel.aggregate([
      { $match: { status: 'open' } },
      {
        $group: {
          _id: '$normalizedKey',
          sampleTitle: { $first: '$rawTitle' },
          count: { $sum: 1 },
          lastRequestedAt: { $max: '$createdAt' },
          telegramUserIds: { $addToSet: '$telegramUserId' },
        },
      },
      { $sort: { count: -1, lastRequestedAt: -1 } },
      { $limit: 50 },
    ]);
    res.json({ success: true, requests: grouped });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/requests/:normalizedKey/fulfill', requireAdmin, async (req, res) => {
  try {
    await connectDB();
    const key = decodeURIComponent(req.params.normalizedKey);
    const movieTitle = String(req.body?.movieTitle || key).trim();
    const movieId = String(req.body?.movieId || '').trim();

    const openReqs: any[] = await MovieRequestModel.find({
      normalizedKey: key,
      status: 'open',
    }).lean();

    await MovieRequestModel.updateMany(
      { normalizedKey: key, status: 'open' },
      { $set: { status: 'fulfilled', fulfilledMovieId: movieId } }
    );

    const uniqueChats = Array.from(
      new Set(openReqs.map((r) => String(r.telegramUserId || '').trim()).filter(Boolean))
    );
    let notified = 0;
    for (const chatId of uniqueChats) {
      try {
        await callTelegramBotApi('sendMessage', {
          chat_id: chatId,
          text: `Your requested movie ${movieTitle} is now LIVE on FlixVault!`,
        });
        notified++;
      } catch {}
    }

    res.json({ success: true, fulfilledCount: openReqs.length, notified });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/feedback/summary', requireAdmin, async (_req, res) => {
  try {
    await connectDB();
    const all = await FeedbackModel.find({}).sort({ createdAt: -1 }).limit(100).lean();
    const avgRating = all.length
      ? Number((all.reduce((s: number, f: any) => s + Number(f.printRating || 0), 0) / all.length).toFixed(2))
      : 0;
    const lowAlerts = all.filter((f: any) => Number(f.printRating) <= 2 || f.audioOk === false);
    res.json({ success: true, count: all.length, avgRating, lowAlerts, recent: all.slice(0, 20) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// POSTER UPLOAD
// ============================================================
app.post('/api/admin/movies/:id/poster', requireAdmin, async (req, res) => {
  try {
    await connectDB();

    const { imageBase64, contentType } = req.body || {};
    if (!imageBase64) return res.status(400).json({ error: 'No image data provided' });

    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    const ct = contentType || 'image/jpeg';
    if (!allowed.includes(ct)) return res.status(400).json({ error: 'Only JPG/PNG/WEBP allowed' });

    const base64Data = String(imageBase64).replace(/^data:image\/\w+;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');
    if (buffer.length > 5 * 1024 * 1024) return res.status(400).json({ error: 'Image too large (max 5MB)' });

    let movie = await MovieModel.findOne({ id: req.params.id });
    if (!movie) {
      movie = new MovieModel({
        id: req.params.id,
        title: req.params.id,
        synopsis: 'Auto-created on poster upload.',
        isEnabled: false,
        isFeatured: false,
        deliveryCode: generateFlxCode(),
        bundleFiles: [],
        genres: [],
        cast: [],
        year: new Date().getFullYear(),
        rating: 'U/A 13+',
        director: '',
        priceSample: '₹19',
        priceNumeric: 19,
        resolution: '1080p',
        audio: 'Dolby Atmos',
        languages: ['Hindi', 'English'],
        posterAspectRatio: '2:3',
        accessType: 'pay_per_movie',
        accessLabel: 'All-in-One Pack · ₹19',
        artwork: {
          bgGradient: 'from-violet-950 to-black',
          glowColor: '#a855f7',
          accentColor: '#c084fc',
          motif: 'nebula',
        },
      });
      await movie.save();
    }

    if (movie.posterStorageId) {
      try {
        const bucket = getBucket();
        await bucket.delete(new mongoose.Types.ObjectId(movie.posterStorageId));
      } catch {}
    }

    const bucket = getBucket();
    const uploadStream = bucket.openUploadStream(
      `poster_${req.params.id}_${Date.now()}`,
      { contentType: ct }
    );

    await new Promise<void>((resolve, reject) => {
      uploadStream.on('finish', () => resolve());
      uploadStream.on('error', reject);
      uploadStream.end(buffer);
    });

    movie.posterStorageId = uploadStream.id.toString();
    movie.customPosterUrl = `/api/movies/${req.params.id}/poster?v=${Date.now()}`;
    movie.posterContentType = ct;
    movie.posterSize = buffer.length;
    movie.posterUpdatedAt = new Date();
    await movie.save();

    res.json({
      success: true,
      movie,
      posterUrl: movie.customPosterUrl,
      message: 'Poster uploaded successfully',
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Poster upload failed' });
  }
});

app.delete('/api/admin/movies/:id/poster', requireAdmin, async (req, res) => {
  try {
    await connectDB();
    const movie = await MovieModel.findOne({ id: req.params.id });
    if (!movie) return res.status(404).json({ error: 'Movie not found' });

    if (movie.posterStorageId) {
      try {
        const bucket = getBucket();
        await bucket.delete(new mongoose.Types.ObjectId(movie.posterStorageId));
      } catch {}
    }

    movie.posterStorageId = '';
    movie.customPosterUrl = '';
    movie.posterContentType = '';
    movie.posterSize = 0;
    await movie.save();

    res.json({ success: true, movie });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// ADMIN SETTINGS
// ============================================================
app.get('/api/admin/settings', requireAdmin, async (_req, res) => {
  try {
    await connectDB();
    const settings = await SettingsModel.findOne({ key: 'global' }).lean();
    res.json({ settings, database: { connected: mongoose.connection.readyState === 1 } });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to load settings' });
  }
});

app.put('/api/admin/settings', requireAdmin, async (req, res) => {
  try {
    await connectDB();
    const settings = await SettingsModel.findOneAndUpdate(
      { key: 'global' },
      { ...req.body, key: 'global' },
      { upsert: true, new: true }
    );
    res.json({ success: true, settings });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to save settings' });
  }
});

app.put('/api/admin/settings/announcement', requireAdmin, async (req, res) => {
  try {
    await connectDB();
    const { text, enabled } = req.body || {};
    if (typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'Announcement text is required' });
    }
    const settings = await SettingsModel.findOneAndUpdate(
      { key: 'global' },
      {
        $set: {
          'announcement.text': String(text).trim().slice(0, 250),
          'announcement.enabled': enabled !== false,
          'announcement.updatedAt': new Date(),
        },
      },
      { upsert: true, new: true }
    );
    res.json({ success: true, announcement: (settings as any)?.announcement });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to save announcement' });
  }
});

// ============================================================
// ADMIN ORDERS & MANUAL OVERRIDE + DM DELIVERY
// ============================================================
app.get('/api/admin/orders', requireAdmin, async (_req, res) => {
  try {
    await connectDB();
    const orders = await OrderModel.find({}).sort({ createdAt: -1 }).limit(50).lean();

    const now = new Date();
    const sanitized = await Promise.all(
      orders.map(async (o: any) => {
        if (o.status === 'pending' && o.expiresAt && new Date(o.expiresAt) < now) {
          o.status = 'expired';
        }
        o.upiPaymentUri = o.upiPaymentUri || o.qrString;
        o.upiPayeeName = o.upiPayeeName || o.payeeName;
        const flagInfo = await computeUtrFlagForOrder(o);
        o.utrFlag = o.utrFlag && o.utrFlag !== 'none' ? o.utrFlag : flagInfo.utrFlag;
        o.utrFlagReason = o.utrFlagReason || flagInfo.utrFlagReason;
        o.utrOccurrenceCount = flagInfo.utrOccurrenceCount;
        return o;
      })
    );

    res.json({ orders: sanitized, count: sanitized.length });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to load orders' });
  }
});

app.post('/api/admin/orders/:orderId/verify-and-deliver', requireAdmin, async (req, res) => {
  try {
    await connectDB();
    const { orderId } = req.params;
    const order = await OrderModel.findOne({ orderId });
    if (!order) return res.status(404).json({ error: 'Order not found' });

    const wasVerified = order.status === 'verified';
    const cleanUtr = normalizeUtr(req.body?.utr || order.matchedUtr || order.userUtr) || 'MANUAL-ADMIN';
    order.status = 'verified';
    order.verifiedAt = new Date();
    order.matchedUtr = cleanUtr;
    order.maskedUtr = maskUtrCode(cleanUtr) || 'MANU****DMIN';
    order.verificationReason = `Manually verified & delivered by admin: ${req.body?.note || 'Override'}`;
    if (!order.claimToken) {
      order.claimToken = `claim_${orderId}`;
      order.claimDeepLink = `https://t.me/${BOT_HANDLE}?start=${order.claimToken}`;
    }
    await order.save();

    if (!wasVerified) {
      if (order.packId === 'wallet_topup') {
        await creditFlixCoins(order.telegramUserId, Number(order.payableAmount || 0), 'topup', orderId, 'Admin top-up verify');
      } else {
        await onOrderVerifiedSideEffects(order);
      }
    }

    const delivery = order.packId === 'wallet_topup' ? { deliveryStatus: 'wallet_credited' } : await deliverPackToTelegramDm(order);
    const fresh = await OrderModel.findOne({ orderId }).lean();
    res.json({ success: true, delivery, order: fresh });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/orders/:orderId/verify-manual', requireAdmin, async (req, res) => {
  try {
    await connectDB();
    const { orderId } = req.params;
    const order = await OrderModel.findOne({ orderId });
    if (!order) return res.status(404).json({ error: 'Order not found' });

    const wasVerified = order.status === 'verified';
    const cleanUtr = normalizeUtr(req.body?.utr) || 'MANUAL-ADMIN';
    order.status = 'verified';
    order.verifiedAt = new Date();
    order.verificationReason = 'Manually verified by admin';
    order.matchedUtr = cleanUtr;
    order.maskedUtr = maskUtrCode(cleanUtr) || 'MANU****DMIN';

    if (!order.telegramInviteLink) {
      const movie = await MovieModel.findOne({ id: order.movieId }).lean();
      if (movie?.telegramChannelId) {
        const link = await generateTelegramInviteLink(movie.telegramChannelId, orderId);
        if (link) {
          order.telegramInviteLink = link;
          order.telegramInviteGeneratedAt = new Date();
        }
      }
    }

    await order.save();
    if (!wasVerified) {
      if (order.packId === 'wallet_topup') {
        await creditFlixCoins(order.telegramUserId, Number(order.payableAmount || 0), 'topup', orderId, 'Admin manual top-up');
      } else {
        await onOrderVerifiedSideEffects(order);
      }
    }
    if (order.packId !== 'wallet_topup') {
      await deliverPackToTelegramDm(order);
    }

    const fresh = await OrderModel.findOne({ orderId }).lean();
    res.json({ success: true, order: fresh });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// ADMIN ANALYTICS
// ============================================================
app.get('/api/admin/analytics', requireAdmin, async (_req, res) => {
  try {
    await connectDB();
    const allOrders = await OrderModel.find({}).lean();
    const uniqueMovieIds = Array.from(
      new Set(allOrders.map((o: any) => o.movieId).filter(Boolean))
    ) as string[];
    const currentMovies = await MovieModel.find({ id: { $in: uniqueMovieIds } }).lean();
    const movieTitleMap: Record<string, string> = {};
    currentMovies.forEach((m: any) => {
      movieTitleMap[m.id] = m.title;
    });

    const movieMap: Record<string, any> = {};
    for (const order of allOrders) {
      const mId = order.movieId || 'unknown';
      if (!movieMap[mId]) {
        movieMap[mId] = {
          movieId: mId,
          movieTitle: movieTitleMap[mId] || order.movieTitle || 'Unknown',
          totalOrders: 0,
          verifiedOrders: 0,
          pendingOrders: 0,
          expiredOrders: 0,
          totalRevenue: 0,
          uniqueBuyers: new Set<string>(),
        };
      }
      movieMap[mId].totalOrders++;
      if (order.status === 'verified') {
        movieMap[mId].verifiedOrders++;
        movieMap[mId].totalRevenue += Number(order.payableAmount) || 0;
        if (order.matchedUtr) movieMap[mId].uniqueBuyers.add(order.matchedUtr);
      } else if (order.status === 'pending') {
        movieMap[mId].pendingOrders++;
      } else if (order.status === 'expired') {
        movieMap[mId].expiredOrders++;
      }
    }

    const perMovie = Object.values(movieMap)
      .map((m: any) => ({
        movieId: m.movieId,
        movieTitle: m.movieTitle,
        totalOrders: m.totalOrders,
        verifiedOrders: m.verifiedOrders,
        pendingOrders: m.pendingOrders,
        expiredOrders: m.expiredOrders,
        totalRevenue: Math.round(m.totalRevenue * 100) / 100,
        uniqueBuyers: m.uniqueBuyers.size,
      }))
      .sort((a: any, b: any) => b.totalRevenue - a.totalRevenue);

    res.json({
      success: true,
      totalRevenue: perMovie.reduce((sum: number, m: any) => sum + m.totalRevenue, 0),
      totalOrders: allOrders.length,
      totalVerifiedOrders: allOrders.filter((o: any) => o.status === 'verified').length,
      totalPendingOrders: allOrders.filter((o: any) => o.status === 'pending').length,
      totalExpiredOrders: allOrders.filter((o: any) => o.status === 'expired').length,
      perMovie,
      lastUpdated: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to load analytics' });
  }
});

app.post('/api/admin/orders/verify-payments', requireAdmin, async (req, res) => {
  try {
    const limit = parseInt(req.body?.limit || '20', 10);
    const result = await runPaymentVerificationScan(limit);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err.message,
      scannedEmailsCount: 0,
      ordersVerifiedCount: 0,
      ordersNeedsReviewCount: 0,
      duplicatesRejectedCount: 0,
      details: [],
      durationMs: 0,
    });
  }
});

// ============================================================
// UPI CONFIG (Dual QR: Slice & FamPay)
// ============================================================
app.get('/api/admin/upi-config', requireAdmin, async (_req, res) => {
  try {
    await connectDB();
    const settings = await SettingsModel.findOne({ key: 'global' }).lean();
    const upiConfig = settings?.upiConfig || {
      upiVpa: process.env.UPI_VPA || 'flixvault@upi',
      payeeName: 'FlixVault Cinema',
      qrOptions: [],
    };
    res.json({ upiConfig });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to load UPI config' });
  }
});

app.put('/api/admin/upi-config', requireAdmin, async (req, res) => {
  try {
    await connectDB();
    const { upiVpa, payeeName, qrOptions } = req.body || {};
    if (!upiVpa || !upiVpa.includes('@')) {
      return res.status(400).json({ error: 'Valid UPI VPA required (must contain @)' });
    }

    const upiConfig: any = {
      upiVpa: String(upiVpa).trim(),
      payeeName: String(payeeName || 'FlixVault Cinema').trim(),
      ...(Array.isArray(qrOptions) ? { qrOptions: qrOptions.slice(0, 2) } : {}),
    };

    const settings = await SettingsModel.findOneAndUpdate(
      { key: 'global' },
      { upiConfig, key: 'global' },
      { upsert: true, new: true }
    );

    res.json({ success: true, upiConfig: settings.upiConfig });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to save UPI config' });
  }
});

// ============================================================
// GMAIL ROUTES
// ============================================================
app.get('/api/admin/gmail/status', requireAdmin, (_req, res) => {
  const config = getGmailConfig();
  res.json({
    configured: isGmailConfigured(),
    accountsCount: config.accounts.length,
    user: config.user ? config.user.slice(0, 3) + '***@' + config.user.split('@')[1] : null,
    host: config.host,
    port: config.port,
    verifiedSender: config.verifiedSender,
    verifiedSenders: config.verifiedSenders,
    message: isGmailConfigured()
      ? 'Mailbox IMAP configured.'
      : 'Set GMAIL_USER and GMAIL_APP_PASSWORD.',
  });
});

app.post('/api/admin/gmail/test-connection', requireAdmin, async (_req, res) => {
  try {
    const result = await testGmailImapConnection();
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, message: 'Unexpected error', error: err.message, durationMs: 0 });
  }
});

app.get('/api/admin/gmail/recent-alerts', requireAdmin, async (req, res) => {
  try {
    const limit = parseInt((req.query.limit as string) || '10', 10);
    if (!isGmailConfigured()) {
      return res.json({ success: false, count: 0, emails: [], error: 'Mailbox not configured' });
    }
    const emails = await fetchRecentEmails(limit);
    const summaries = emails.map((e: any) => ({
      from: e.from,
      subject: e.subject,
      date: e.date,
      preview: (e.text || '').slice(0, 120),
    }));
    res.json({ success: true, count: summaries.length, emails: summaries });
  } catch (err: any) {
    res.status(500).json({ success: false, count: 0, emails: [], error: err.message });
  }
});

app.post('/api/admin/gmail/diagnose-parser', requireAdmin, (req, res) => {
  try {
    const { from, subject, text } = req.body || {};
    if (!from && !subject && !text) {
      return res.status(400).json({ error: 'Provide at least one field: from, subject, or text' });
    }
    const result = parseFamAppEmail(from || '', subject || '', text || '');
    res.json({ success: true, result });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// DB STATUS
// ============================================================
app.get('/api/admin/db/status', requireAdmin, async (_req, res) => {
  if (mongoose.connection.readyState !== 1) {
    try {
      await Promise.race([
        connectDB(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000)),
      ]);
    } catch {}
  }
  res.json({
    success: true,
    dbStatus: { connected: mongoose.connection.readyState === 1, name: mongoose.connection.name },
  });
});

app.post('/api/admin/db/retry', requireAdmin, async (_req, res) => {
  try {
    cached.conn = null;
    cached.promise = null;
    await connectDB();
    res.json({
      success: true,
      dbStatus: { connected: mongoose.connection.readyState === 1, name: mongoose.connection.name },
    });
  } catch (err: any) {
    res.json({ success: false, error: err.message, dbStatus: { connected: false } });
  }
});

// ============================================================
// 404 + ERROR HANDLER
// ============================================================
app.all('/api/*', (req, res) => {
  res.status(404).json({ error: `Not found: ${req.method} ${req.originalUrl}` });
});

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[GLOBAL ERROR]', err);
  res.status(err.status || 500).json({ error: err.message || 'Server error' });
});

export default app;
