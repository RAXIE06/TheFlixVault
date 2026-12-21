// api/index.ts — Full Backend (MongoDB + Telegram + Dual Gmail IMAP [Slice & FamPay] + Manual UTR Verify)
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

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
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
const MovieSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true, index: true },
  title: String,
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
  accessType: String,
  accessLabel: String,
  resolution: String,
  audio: String,
  isFeatured: { type: Boolean, default: false },
  isEnabled: { type: Boolean, default: true },
  telegramChannelId: String,
  languages: [String],
  posterAspectRatio: String,
  artwork: mongoose.Schema.Types.Mixed,
  posterStorageId: String,
  customPosterUrl: String,
  posterContentType: String,
  posterSize: Number,
  posterUpdatedAt: Date,
}, { timestamps: true, strict: false });

const MovieModel = mongoose.models.Movie || mongoose.model('Movie', MovieSchema);

const SettingsSchema = new mongoose.Schema({
  key: { type: String, unique: true, default: 'global' },
  telegramConfig: mongoose.Schema.Types.Mixed,
  upiConfig: mongoose.Schema.Types.Mixed,
  announcement: mongoose.Schema.Types.Mixed,
  featuredMovieId: String,
  storefrontMaxTitles: Number,
}, { timestamps: true, strict: false });

const SettingsModel = mongoose.models.StorefrontSettings || mongoose.model('StorefrontSettings', SettingsSchema);

const OrderSchema = new mongoose.Schema({
  orderId: { type: String, required: true, unique: true, index: true },
  movieId: String,
  movieTitle: String,
  originalPrice: Number,
  payableAmount: Number,
  discountAmount: Number,
  status: { type: String, default: 'pending' },
  selectedQrId: String,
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
}, { timestamps: true, strict: false });

const OrderModel = mongoose.models.Order || mongoose.model('Order', OrderSchema);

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
function extractFixedPrice(movie: any): number {
  if (movie?.priceSample) {
    const cleaned = String(movie.priceSample).replace(/[^0-9.]/g, '');
    const parsed = parseFloat(cleaned);
    if (!isNaN(parsed) && parsed > 0) {
      return Number(parsed.toFixed(2));
    }
  }
  if (typeof movie?.priceNumeric === 'number' && movie.priceNumeric > 0) {
    return Number(movie.priceNumeric.toFixed(2));
  }
  return 19;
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

function isSuspiciousUtrPattern(utr: string): string | null {
  const clean = normalizeUtr(utr);
  if (!clean) return null;

  if (!/^\d{12}$/.test(clean)) {
    return 'UTR is not a standard 12-digit numeric code';
  }

  // All identical digits (e.g. 000000000000, 111111111111)
  if (/^(\d)\1{11}$/.test(clean)) {
    return 'Repeated single-digit pattern detected';
  }

  // Strictly ascending or descending digits
  const isAscending = '012345678901'.includes(clean) || clean.split('').every((ch, idx, arr) =>
    idx === 0 || (Number(ch) - Number(arr[idx - 1]) + 10) % 10 === 1
  );
  const isDescending = '987654321098'.includes(clean) || clean.split('').every((ch, idx, arr) =>
    idx === 0 || (Number(arr[idx - 1]) - Number(ch) + 10) % 10 === 1
  );
  if (isAscending || isDescending) {
    return 'Sequential numeric UTR pattern detected';
  }

  // Low digit diversity (e.g. only 1 or 2 distinct digits across 12 digits)
  const uniqueDigits = new Set(clean.split(''));
  if (uniqueDigits.size <= 2) {
    return 'Low digit variety suspicious UTR pattern';
  }

  return null;
}

async function computeUtrFlagForOrder(order: any) {
  const utr = normalizeUtr(order?.matchedUtr || order?.userUtr);
  if (!utr) {
    return {
      utrFlag: 'none' as const,
      utrFlagReason: '',
      utrOccurrenceCount: 0,
    };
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

  return {
    utrFlag: 'none' as const,
    utrFlagReason: '',
    utrOccurrenceCount: occurrenceCount,
  };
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
  } catch { return false; }
}

function requireAdmin(req: any, res: any, next: any) {
  const token = req.cookies?.[SESSION_COOKIE] || req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!verifyToken(token)) return res.status(401).json({ error: 'Unauthorized' });
  next();
}

// ============================================================
// TELEGRAM ONE-TIME INVITE LINK GENERATOR
// ============================================================
async function generateTelegramInviteLink(
  channelId: string,
  orderId: string
): Promise<string | null> {
  try {
    const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
    if (!BOT_TOKEN) {
      console.error('[TELEGRAM] TELEGRAM_BOT_TOKEN not configured');
      return null;
    }

    if (!channelId) {
      console.error('[TELEGRAM] Channel ID is empty');
      return null;
    }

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

    if (!data.ok) {
      console.error('[TELEGRAM] API error:', data.description);
      return null;
    }

    console.log('[TELEGRAM] One-time link created for', orderId, ':', data.result.invite_link);
    return data.result.invite_link;
  } catch (err: any) {
    console.error('[TELEGRAM] Invite generation failed:', err.message);
    return null;
  }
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
  for (const allowed of allowedSenders) {
    const al = (allowed || '').toLowerCase().trim();
    if (al && senderLower.includes(al)) return true;
  }
  return false;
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
        } catch { /* skip bad email */ }
      }
    } finally {
      lock.release();
    }
    await client.logout();
  } catch (err: any) {
    try { await client.logout(); } catch {}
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
      try { await client.logout(); } catch {}
      statuses.push(`${acc.label} (${acc.user}): FAILED (${err.message})`);
    }
  }

  return {
    success: anyConnected,
    message: statuses.join(' | '),
    durationMs: Date.now() - start,
  };
}

// Manual-UTR verification helper: verifies a single 12-digit UTR against alerts + blocks duplicates + flags risk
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

  // One-time use enforcement: check if this UTR is already verified on any other order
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
        message: 'Yeh UTR pehle hi kisi order mein use ho chuka hai. Ek UTR se sirf ek baar link ban sakta hai.',
      },
    };
  }

  const suspiciousPattern = isSuspiciousUtrPattern(cleanUtr);

  if (order.status === 'verified') {
    let inviteLink = order.telegramInviteLink;
    if (!inviteLink) {
      const movie = await MovieModel.findOne({ id: order.movieId }).lean();
      if (movie?.telegramChannelId) {
        inviteLink = (await generateTelegramInviteLink(movie.telegramChannelId, order.orderId)) || undefined;
        if (inviteLink) {
          order.telegramInviteLink = inviteLink;
          order.telegramInviteGeneratedAt = new Date();
          await order.save();
        }
      }
    }
    return {
      status: 200,
      body: {
        success: true,
        verified: true,
        message: 'Payment verify ho gaya! Aapka Telegram channel link taiyar hai.',
        telegramInviteLink: inviteLink,
        maskedUtr: order.maskedUtr || maskUtrCode(cleanUtr),
        order: order.toObject ? order.toObject() : order,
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
        message: 'Verification system abhi busy hai. Thodi der baad dubara try karein ya Support Team se contact karein.',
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
        message: `UTR ${maskUtrCode(cleanUtr)} (₹${expectedAmount}) match nahi hua. Payment complete karke sahi 12-digit UTR dubara enter karein.`,
      },
    };
  }

  let inviteLink = order.telegramInviteLink;
  if (!inviteLink) {
    const movie = await MovieModel.findOne({ id: order.movieId }).lean();
    if (movie?.telegramChannelId) {
      inviteLink = (await generateTelegramInviteLink(movie.telegramChannelId, order.orderId)) || undefined;
    }
  }

  const now = new Date();
  order.status = 'verified';
  order.userUtr = cleanUtr;
  order.matchedUtr = cleanUtr;
  order.maskedUtr = maskUtrCode(cleanUtr);
  order.utrSubmittedAt = now;
  order.verifiedAt = now;
  order.utrFlag = suspiciousPattern ? 'suspicious' : 'none';
  order.utrFlagReason = suspiciousPattern || '';
  order.matchedAmountRupees = matchedParsed.amount ?? expectedAmount;
  order.matchedAmountPaise = Math.round((matchedParsed.amount ?? expectedAmount) * 100);
  if (matchedParsed.fampayTxnId) {
    order.fampayTxnId = matchedParsed.fampayTxnId;
  }
  order.verificationReason = `Verified via manual UTR ${maskUtrCode(cleanUtr)} matching ${detectProvider(matchedEmail.from)} alert.`;
  if (inviteLink) {
    order.telegramInviteLink = inviteLink;
    order.telegramInviteGeneratedAt = now;
  }

  await order.save();

  return {
    status: 200,
    body: {
      success: true,
      verified: true,
      message: 'Payment verify ho gaya! Aapka Telegram channel link taiyar hai.',
      telegramInviteLink: order.telegramInviteLink,
      maskedUtr: order.maskedUtr,
      order: order.toObject(),
    },
  };
}

// Scan helper for orders that already have a submitted 12-digit userUtr
async function runPaymentVerificationScan(limit: number = 20) {
  const start = Date.now();
  const details: any[] = [];
  let ordersVerifiedCount = 0;
  let ordersNeedsReviewCount = 0;
  let duplicatesRejectedCount = 0;

  try {
    await connectDB();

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
// PUBLIC ROUTES
// ============================================================
app.get('/api/movies', async (_req, res) => {
  try {
    await connectDB();
    const movies = await MovieModel.find({ isEnabled: { $ne: false } })
      .sort({ isFeatured: -1, createdAt: -1 })
      .lean();
    res.json({ movies, storage: 'mongodb' });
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
    const settings = await SettingsModel.findOne({ key: 'global' }).lean();
    res.json(settings || { featuredMovieId: '', storefrontMaxTitles: 5 });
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
      text: announcement?.text || '📢 Welcome to FlixVault — Buy any movie for just ₹19! Instant Telegram delivery. Support: @Owner_helpbot',
      enabled: announcement?.enabled !== false,
    });
  } catch (err: any) {
    res.json({
      success: true,
      text: '📢 Welcome to FlixVault — Instant Telegram delivery. Support: @Owner_helpbot',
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
// ORDER ROUTES (Fixed Amount + Multi-QR + Manual UTR Verify)
// ============================================================
app.post('/api/orders/create', async (req, res) => {
  try {
    await connectDB();
    const { movieId, qrId } = req.body || {};
    if (!movieId) return res.status(400).json({ error: 'movieId is required' });

    const movie = await MovieModel.findOne({ id: movieId }).lean();
    if (!movie) {
      return res.status(404).json({ error: `Movie ${movieId} not found. Please save movies from admin panel first.` });
    }

    const settings: any = await SettingsModel.findOne({ key: 'global' }).lean();
    const configuredQrs = Array.isArray(settings?.upiConfig?.qrOptions)
      ? settings.upiConfig.qrOptions.filter((q: any) => q && q.enabled !== false && q.upiVpa)
      : [];

    const chosenQr =
      (qrId && configuredQrs.find((q: any) => q.id === qrId)) ||
      configuredQrs[0] || {
        id: qrId || 'qr-1',
        label: 'Payment QR 1',
        upiVpa: settings?.upiConfig?.upiVpa || process.env.UPI_VPA || 'flixvault@upi',
        payeeName: settings?.upiConfig?.payeeName || 'FlixVault Cinema',
      };

    // STRICT FIXED AMOUNT (no random paise adjustment)
    const fixedPrice = extractFixedPrice(movie);
    const payableAmount = fixedPrice;

    const orderId = `FLX-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    const amountStr = payableAmount.toFixed(2);
    const cleanPayeeName = String(chosenQr.payeeName || settings?.upiConfig?.payeeName || 'FlixVault Cinema')
      .trim()
      .replace(/\s+/g, '_');
    const cleanVpa = String(chosenQr.upiVpa || settings?.upiConfig?.upiVpa || process.env.UPI_VPA || 'flixvault@upi').trim();
    const cleanOrderId = orderId.replace(/[^A-Za-z0-9-]/g, '');
    const upiString = `upi://pay?pa=${cleanVpa}&pn=${cleanPayeeName}&am=${amountStr}&cu=INR&tn=${cleanOrderId}`;

    let telegramInviteLink: string | undefined;
    if (movie.telegramChannelId) {
      const link = await generateTelegramInviteLink(movie.telegramChannelId, orderId);
      if (link) {
        telegramInviteLink = link;
        console.log('[ORDER] Telegram link pre-generated for', orderId);
      }
    }

    const order = new OrderModel({
      orderId,
      movieId: movie.id,
      movieTitle: movie.title,
      originalPrice: fixedPrice,
      payableAmount,
      discountAmount: 0,
      status: 'pending',
      selectedQrId: chosenQr.id || 'qr-1',
      expiresAt,
      utrFlag: 'none',
      utrFlagReason: '',
      upiVpa: cleanVpa,
      payeeName: cleanPayeeName,
      qrString: upiString,
      upiPaymentUri: upiString,
      upiPayeeName: cleanPayeeName,
      telegramInviteLink,
      telegramInviteGeneratedAt: telegramInviteLink ? new Date() : undefined,
    });
    await order.save();

    const orderPayload: any = order.toObject();
    delete orderPayload.telegramInviteLink;

    res.json({ success: true, order: orderPayload });
  } catch (err: any) {
    console.error('[ORDER CREATE]', err.message);
    res.status(500).json({ error: err.message || 'Failed to create order' });
  }
});

// Manual UTR verification endpoint (supports both /orders/:orderId/verify-utr and /orders/submit-utr)
async function handleVerifyUtrRoute(req: any, res: any) {
  try {
    await connectDB();
    const orderId = String(req.params?.orderId || req.body?.orderId || '').trim();
    const rawUtr = req.body?.utr ?? req.body?.userUtr ?? '';

    if (!orderId) {
      return res.status(400).json({ success: false, verified: false, message: 'orderId is required' });
    }

    const order = await OrderModel.findOne({ orderId });
    if (!order) {
      return res.status(404).json({ success: false, verified: false, message: 'Order not found' });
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

app.get('/api/orders/:orderId', async (req, res) => {
  try {
    await connectDB();
    const order = await OrderModel.findOne({ orderId: req.params.orderId });
    if (!order) return res.status(404).json({ error: 'Order not found' });

    if (order.status === 'pending' && order.expiresAt && new Date(order.expiresAt) < new Date()) {
      order.status = 'expired';
      await order.save();
    }

    const orderObj: any = order.toObject();
    orderObj.upiPaymentUri = orderObj.upiPaymentUri || orderObj.qrString;
    orderObj.upiPayeeName = orderObj.upiPayeeName || orderObj.payeeName;

    if (orderObj.status !== 'verified') {
      delete orderObj.telegramInviteLink;
    }

    res.json(orderObj);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to load order' });
  }
});

// ============================================================
// ORDER RECOVERY
// ============================================================
app.post('/api/orders/recover', async (req, res) => {
  try {
    await connectDB();
    const { orderIds } = req.body || {};

    if (!Array.isArray(orderIds) || orderIds.length === 0) {
      return res.status(400).json({ error: 'orderIds array is required' });
    }

    const limitedIds = orderIds.slice(0, 20);

    const orders = await OrderModel.find({
      orderId: { $in: limitedIds },
    }).lean();

    const sanitized = orders.map((o: any) => {
      const obj: any = { ...o };
      obj.upiPaymentUri = obj.upiPaymentUri || obj.qrString;
      obj.upiPayeeName = obj.upiPayeeName || obj.payeeName;
      if (obj.status !== 'verified') {
        delete obj.telegramInviteLink;
      }
      return obj;
    });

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
  const secretFromQuery = req.query.secret;
  const secretFromHeader = req.headers['x-cron-secret'];
  const providedSecret = secretFromQuery || secretFromHeader;
  const expectedSecret = process.env.CRON_SECRET;

  if (!expectedSecret) {
    return res.status(500).json({ error: 'CRON_SECRET not configured on server' });
  }

  if (providedSecret !== expectedSecret) {
    return res.status(401).json({ error: 'Unauthorized — invalid cron secret' });
  }

  try {
    console.log('[CRON] Triggered by external service');
    const result = await runPaymentVerificationScan(30);
    res.json({
      success: true,
      ...result,
      triggeredBy: 'external-cron',
      triggeredAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('[CRON] Verify failed:', err.message);
    res.status(500).json({
      success: false,
      error: err.message,
      triggeredBy: 'external-cron',
    });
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
  const token = req.cookies?.[SESSION_COOKIE] || req.headers.authorization?.replace(/^Bearer\s+/i, '');
  res.json({ authenticated: verifyToken(token) });
});

app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.json({ success: true });
});

// ============================================================
// ADMIN MOVIES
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

app.post('/api/admin/movies', requireAdmin, async (req, res) => {
  try {
    await connectDB();
    const data = req.body;
    if (!data.title?.trim()) return res.status(400).json({ error: 'Title required' });
    if (!data.synopsis?.trim()) return res.status(400).json({ error: 'Synopsis required' });

    const id = data.id || `mv-${Date.now().toString().slice(-6)}`;

    const movie = await MovieModel.findOneAndUpdate(
      { id },
      { ...data, id },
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
    const movie = await MovieModel.findOneAndUpdate(
      { id: req.params.id },
      { ...req.body, id: req.params.id },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    res.json({ success: true, movie });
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
      } catch (e) { /* ignore */ }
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

// ============================================================
// POSTER UPLOAD
// ============================================================
app.post('/api/admin/movies/:id/poster', requireAdmin, async (req, res) => {
  try {
    await connectDB();

    const { imageBase64, filename, contentType } = req.body || {};
    if (!imageBase64) {
      return res.status(400).json({ error: 'No image data provided' });
    }

    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    const ct = contentType || 'image/jpeg';
    if (!allowed.includes(ct)) {
      return res.status(400).json({ error: 'Only JPG/PNG/WEBP allowed' });
    }

    const base64Data = String(imageBase64).replace(/^data:image\/\w+;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');

    if (buffer.length > 5 * 1024 * 1024) {
      return res.status(400).json({ error: 'Image too large (max 5MB)' });
    }

    let movie = await MovieModel.findOne({ id: req.params.id });
    if (!movie) {
      console.log(`[POSTER] Auto-creating movie: ${req.params.id}`);
      movie = new MovieModel({
        id: req.params.id,
        title: req.params.id,
        synopsis: 'Auto-created on poster upload.',
        isEnabled: false,
        isFeatured: false,
        genres: [],
        cast: [],
        year: new Date().getFullYear(),
        rating: 'U/A 13+',
        director: '',
        priceSample: '₹149',
        priceNumeric: 149,
        resolution: '4K IMAX',
        audio: 'Dolby Atmos',
        languages: [],
        posterAspectRatio: '2:3',
        accessType: 'pay_per_movie',
        accessLabel: 'Pay per Movie',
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
      } catch (e) { /* ignore */ }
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
    console.error('[POSTER UPLOAD]', err.message);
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
      } catch (e) { /* ignore */ }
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
    console.error('[ANNOUNCEMENT SAVE]', err.message);
    res.status(500).json({ error: 'Failed to save announcement' });
  }
});

// ============================================================
// ADMIN ORDERS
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

app.post('/api/admin/orders/:orderId/verify-manual', requireAdmin, async (req, res) => {
  try {
    await connectDB();
    const { orderId } = req.params;
    const order = await OrderModel.findOne({ orderId });
    if (!order) return res.status(404).json({ error: 'Order not found' });

    const cleanUtr = normalizeUtr(req.body?.utr) || 'MANUAL-ADMIN';
    if (cleanUtr !== 'MANUAL-ADMIN') {
      const dup = await OrderModel.findOne({
        orderId: { $ne: orderId },
        status: 'verified',
        $or: [{ matchedUtr: cleanUtr }, { userUtr: cleanUtr }],
      }).lean();
      if (dup) {
        return res.status(409).json({ error: 'Duplicate UTR already used on another order' });
      }
    }

    order.status = 'verified';
    order.verifiedAt = new Date();
    order.verificationReason = 'Manually verified by admin';
    order.matchedUtr = cleanUtr;
    order.maskedUtr = maskUtrCode(cleanUtr) || 'MANU****DMIN';
    order.utrFlag = cleanUtr !== 'MANUAL-ADMIN' && isSuspiciousUtrPattern(cleanUtr) ? 'suspicious' : 'none';
    order.utrFlagReason = order.utrFlag === 'suspicious' ? (isSuspiciousUtrPattern(cleanUtr) || '') : '';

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

    res.json({
      success: true,
      order: {
        ...order.toObject(),
        upiPaymentUri: order.qrString,
        upiPayeeName: order.payeeName,
      },
    });
  } catch (err: any) {
    console.error('[MANUAL VERIFY]', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/orders/:orderId/telegram-link', requireAdmin, async (req, res) => {
  try {
    await connectDB();
    const order = await OrderModel.findOne({ orderId: req.params.orderId }).lean();
    if (!order) return res.status(404).json({ error: 'Order not found' });

    res.json({
      success: true,
      orderId: order.orderId,
      status: order.status,
      telegramInviteLink: (order as any).telegramInviteLink || null,
      hasLink: !!(order as any).telegramInviteLink,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/orders/:orderId/generate-telegram-link', requireAdmin, async (req, res) => {
  try {
    await connectDB();
    const order = await OrderModel.findOne({ orderId: req.params.orderId });
    if (!order) return res.status(404).json({ error: 'Order not found' });

    if (order.telegramInviteLink) {
      return res.json({ success: true, telegramInviteLink: order.telegramInviteLink });
    }

    const movie = await MovieModel.findOne({ id: order.movieId }).lean();
    if (!movie?.telegramChannelId) {
      return res.status(400).json({ error: 'No Telegram channel configured for this movie' });
    }

    const link = await generateTelegramInviteLink(movie.telegramChannelId, order.orderId);
    if (!link) {
      return res.status(500).json({ error: 'Telegram API failed. Check TELEGRAM_BOT_TOKEN and bot admin permissions.' });
    }

    order.telegramInviteLink = link;
    order.telegramInviteGeneratedAt = new Date();
    await order.save();

    res.json({ success: true, telegramInviteLink: link });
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
    const currentMovies = await MovieModel.find({
      id: { $in: uniqueMovieIds },
    }).lean();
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
        if (order.matchedUtr) {
          movieMap[mId].uniqueBuyers.add(order.matchedUtr);
        }
      } else if (order.status === 'pending') {
        movieMap[mId].pendingOrders++;
      } else if (order.status === 'expired') {
        movieMap[mId].expiredOrders++;
      }
    }

    const perMovie = Object.values(movieMap).map((m: any) => ({
      movieId: m.movieId,
      movieTitle: m.movieTitle,
      totalOrders: m.totalOrders,
      verifiedOrders: m.verifiedOrders,
      pendingOrders: m.pendingOrders,
      expiredOrders: m.expiredOrders,
      totalRevenue: Math.round(m.totalRevenue * 100) / 100,
      uniqueBuyers: m.uniqueBuyers.size,
    }));

    perMovie.sort((a: any, b: any) => b.totalRevenue - a.totalRevenue);

    const summary = {
      totalRevenue: perMovie.reduce((sum: number, m: any) => sum + m.totalRevenue, 0),
      totalOrders: allOrders.length,
      totalVerifiedOrders: allOrders.filter((o: any) => o.status === 'verified').length,
      totalPendingOrders: allOrders.filter((o: any) => o.status === 'pending').length,
      totalExpiredOrders: allOrders.filter((o: any) => o.status === 'expired').length,
      perMovie,
      lastUpdated: new Date().toISOString(),
    };

    res.json({ success: true, ...summary });
  } catch (err: any) {
    console.error('[ANALYTICS] Error:', err.message);
    res.status(500).json({ error: 'Failed to load analytics' });
  }
});

// ============================================================
// MANUAL PAYMENT VERIFICATION (from admin panel button)
// ============================================================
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
// UPI CONFIG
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
      ...(Array.isArray(qrOptions) ? { qrOptions } : {}),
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
    message: isGmailConfigured() ? 'Mailbox IMAP configured.' : 'Set GMAIL_USER and GMAIL_APP_PASSWORD.',
  });
});

app.post('/api/admin/gmail/test-connection', requireAdmin, async (_req, res) => {
  try {
    const result = await testGmailImapConnection();
    res.json(result);
  } catch (err: any) {
    res.status(500).json({
      success: false,
      message: 'Unexpected error',
      error: err.message,
      durationMs: 0,
    });
  }
});

app.get('/api/admin/gmail/recent-alerts', requireAdmin, async (req, res) => {
  try {
    const limit = parseInt((req.query.limit as string) || '10', 10);

    if (!isGmailConfigured()) {
      return res.json({
        success: false,
        count: 0,
        emails: [],
        error: 'Mailbox not configured',
      });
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
    res.status(500).json({
      success: false,
      count: 0,
      emails: [],
      error: err.message,
    });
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
    } catch { /* ignore */ }
  }

  res.json({
    success: true,
    dbStatus: {
      connected: mongoose.connection.readyState === 1,
      name: mongoose.connection.name,
    },
  });
});

app.post('/api/admin/db/retry', requireAdmin, async (_req, res) => {
  try {
    cached.conn = null;
    cached.promise = null;
    await connectDB();
    res.json({
      success: true,
      dbStatus: {
        connected: mongoose.connection.readyState === 1,
        name: mongoose.connection.name,
      },
    });
  } catch (err: any) {
    res.json({
      success: false,
      error: err.message,
      dbStatus: { connected: false },
    });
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
