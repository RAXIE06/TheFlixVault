import { Router, Request, Response } from 'express';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import crypto from 'crypto';
import { MovieModel } from '../models/Movie';
import { StorefrontSettingsModel } from '../models/StorefrontSettings';
import { OrderModel } from '../models/Order';
import { memoryStore, getDBStatus, DEFAULT_UPI_CONFIG } from '../db';
import {
  buildUpiPaymentUri,
  validateUpiVpa,
  resolveUpiConfig,
  maskUpiVpa,
  maskUpiUri,
} from '../upi';
import { getGmailConfig } from '../gmail';
import { parsePaymentAlert } from '../fampayParser';
import { deliverOrderPackToTelegramDm } from '../paymentVerifier';
import {
  getAdminAccessCode,
  createSessionToken,
  setAdminSessionCookie,
  clearAdminSessionCookie,
  verifySessionToken,
  loginRateLimiter,
  requireAdminAuth,
} from '../auth';
import multer from 'multer';
import {
  getPosterStreamFromGridFS,
  storePosterInGridFS,
  deletePosterFromGridFS,
  validateImageBuffer,
} from '../posterStorage';
import type { UpiQrOption } from '../../src/types';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
});

export const publicRouter = Router();

const BOT_HANDLE = (process.env.TELEGRAM_BOT_USERNAME || 'FlixVaultBot').replace(/^@/, '');
const SUPPORT_BOT_HANDLE = (
  process.env.TELEGRAM_SUPPORT_BOT_USERNAME || 'Premium_MembershipXBot'
).replace(/^@/, '');

function normalizeUtr(raw: unknown): string {
  return String(raw || '').replace(/[^a-zA-Z0-9]/g, '').trim().toUpperCase();
}

function maskUtrCode(utr?: string): string | undefined {
  if (!utr) return undefined;
  const clean = utr.trim();
  if (clean.length <= 4) return '****';
  if (clean.length <= 8) return `${clean.slice(0, 2)}****${clean.slice(-2)}`;
  return `${clean.slice(0, 4)}****${clean.slice(-4)}`;
}

function extractTelegramUserId(req: Request): {
  telegramUserId: string;
  telegramUsername: string;
} {
  const body = req.body || {};
  let id = String(body.telegramUserId || body.telegramUser?.id || '').trim();
  let username = String(body.telegramUsername || body.telegramUser?.username || '').trim();

  const rawInitData = String(
    body.initData || req.headers['x-telegram-init-data'] || ''
  ).trim();

  if (rawInitData) {
    try {
      const params = new URLSearchParams(rawInitData);
      const userJson = params.get('user');
      if (userJson) {
        const parsedUser = JSON.parse(userJson);
        if (parsedUser?.id) id = String(parsedUser.id);
        if (parsedUser?.username) username = String(parsedUser.username);
      }
    } catch {
      // Ignore malformed initData in fallback parsing
    }
  }

  return { telegramUserId: id, telegramUsername: username };
}

function resolveQrOptions(settingsUpi: any, fallbackVpa: string, fallbackPayee: string): UpiQrOption[] {
  const configured: UpiQrOption[] = Array.isArray(settingsUpi?.qrOptions)
    ? settingsUpi.qrOptions.filter((q: any) => q && q.enabled !== false && q.upiVpa)
    : [];

  if (configured.length > 0) {
    return configured.slice(0, 2).map((q: any, idx: number) => ({
      id: String(q.id || (idx === 0 ? 'slice' : 'fampay')),
      label: String(q.label || (idx === 0 ? 'Slice QR' : 'FamPay QR')),
      upiVpa: String(q.upiVpa).trim(),
      payeeName: String(q.payeeName || fallbackPayee).trim(),
      qrImageUrl: q.qrImageUrl ? String(q.qrImageUrl).trim() : undefined,
      enabled: q.enabled !== false,
    }));
  }

  // Dual active UPI QR options (Slice & FamPay)
  return [
    {
      id: 'slice',
      label: 'Slice QR',
      upiVpa: fallbackVpa,
      payeeName: fallbackPayee,
      enabled: true,
    },
    {
      id: 'fampay',
      label: 'FamPay QR',
      upiVpa: fallbackVpa,
      payeeName: fallbackPayee,
      enabled: true,
    },
  ];
}

async function isUtrAlreadyUsed(utr: string, currentOrderId: string): Promise<boolean> {
  const dbStatus = getDBStatus();
  if (dbStatus.connected) {
    const existing = await OrderModel.findOne({
      orderId: { $ne: currentOrderId },
      $or: [
        { matchedUtr: utr, status: { $in: ['verified', 'needs_review'] } },
        { userUtr: utr, status: { $in: ['verified', 'needs_review'] } },
      ],
    }).lean();
    return Boolean(existing);
  }

  return memoryStore.orders.some(
    (o: any) =>
      o.orderId !== currentOrderId &&
      ['verified', 'needs_review'].includes(o.status) &&
      (o.matchedUtr === utr || o.userUtr === utr)
  );
}

async function matchUtrInGmailImap(
  utr: string,
  expectedAmountRupees: number,
  maxMessages = 30
): Promise<{ matched: boolean; reason: string; matchedAmountRupees?: number; fampayTxnId?: string }> {
  const gmailConfig: any = getGmailConfig();
  const host = gmailConfig?.host || process.env.IMAP_HOST || 'imap.gmail.com';
  const port = Number(gmailConfig?.port || process.env.IMAP_PORT || 993);
  const user = gmailConfig?.user || process.env.IMAP_EMAIL || process.env.GMAIL_USER || '';
  const pass = gmailConfig?.pass || process.env.IMAP_PASSWORD || process.env.GMAIL_APP_PASSWORD || '';
  const verifiedSender = gmailConfig?.verifiedSender || process.env.VERIFIED_PAYMENT_SENDER || '';

  if (!user || !pass) {
    return {
      matched: false,
      reason: 'Gmail IMAP credentials are not configured on the server.',
    };
  }

  const client = new ImapFlow({
    host,
    port,
    secure: port === 993,
    auth: { user, pass },
    logger: false,
  });

  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const totalMessages = client.mailbox?.exists || 0;
      if (totalMessages === 0) {
        return { matched: false, reason: 'No emails found in inbox.' };
      }

      const startSeq = Math.max(1, totalMessages - maxMessages + 1);
      const range = `${startSeq}:${totalMessages}`;

      for await (const msg of client.fetch(range, { envelope: true, source: true })) {
        const parsedMail = await simpleParser(msg.source as Buffer);
        const fromText =
          parsedMail.from?.text ||
          msg.envelope?.from?.map((f: any) => f.address).filter(Boolean).join(', ') ||
          '';
        const subjectText = parsedMail.subject || msg.envelope?.subject || '';
        const textBody = parsedMail.text || '';
        const htmlBody = typeof parsedMail.html === 'string' ? parsedMail.html : '';
        const combinedHaystack = `${fromText} ${subjectText} ${textBody} ${htmlBody}`.toUpperCase();

        if (!combinedHaystack.includes(utr)) {
          continue;
        }

        const parsedAlert: any = parsePaymentAlert(
          {
            from: fromText,
            subject: subjectText,
            text: textBody,
            html: htmlBody,
            date: parsedMail.date ? parsedMail.date.toISOString() : new Date().toISOString(),
          },
          verifiedSender
        );

        const alertUtr = normalizeUtr(parsedAlert?.detectedUtr || parsedAlert?.utr);
        const utrMatches = alertUtr === utr || combinedHaystack.includes(utr);

        if (!utrMatches) {
          continue;
        }

        const parsedAmount =
          typeof parsedAlert?.detectedAmount?.amountInRupees === 'number'
            ? parsedAlert.detectedAmount.amountInRupees
            : typeof parsedAlert?.transactionAmount?.amountInRupees === 'number'
              ? parsedAlert.transactionAmount.amountInRupees
              : undefined;

        const amountMatches =
          parsedAmount === undefined
            ? true
            : Math.abs(parsedAmount - expectedAmountRupees) < 0.01;

        if (!amountMatches) {
          return {
            matched: false,
            reason: `UTR matched email, but amount ₹${parsedAmount} does not match order amount ₹${expectedAmountRupees}.`,
          };
        }

        return {
          matched: true,
          reason: `Verified via Gmail IMAP matching UTR ${maskUtrCode(utr)} and amount ₹${expectedAmountRupees}.`,
          matchedAmountRupees: parsedAmount ?? expectedAmountRupees,
          fampayTxnId: parsedAlert?.fampayTxnId || parsedAlert?.transactionId || undefined,
        };
      }

      return {
        matched: false,
        reason: `No payment confirmation email found matching UTR ${maskUtrCode(utr)}.`,
      };
    } finally {
      lock.release();
    }
  } catch (err: any) {
    console.error('IMAP UTR verification error:', err);
    return {
      matched: false,
      reason: `Unable to verify UTR via Gmail IMAP right now (${err?.message || 'connection error'}).`,
    };
  } finally {
    try {
      await client.logout();
    } catch {
      // Ignore logout errors
    }
  }
}

function serializeOrderForClient(order: any) {
  const { deliveryCode: _hiddenDeliveryCode, ...safeOrder } = order || {};
  return {
    orderId: safeOrder.orderId,
    movieId: safeOrder.movieId,
    movieTitle: safeOrder.movieTitle,
    packId: safeOrder.packId || 'all_in_one_pack',
    packLabel: safeOrder.packLabel || '480p + 720p + 1080p All Languages',
    originalPrice: safeOrder.originalPrice,
    creditApplied: safeOrder.creditApplied || 0,
    payableAmount: safeOrder.payableAmount,
    currency: safeOrder.currency || 'INR',
    status: safeOrder.status,
    selectedQrId: safeOrder.selectedQrId,
    telegramUserId: safeOrder.telegramUserId || '',
    deliveryStatus: safeOrder.deliveryStatus || 'pending',
    claimDeepLink:
      safeOrder.claimDeepLink ||
      `https://t.me/${BOT_HANDLE}?start=${encodeURIComponent(safeOrder.claimToken || `claim_${safeOrder.orderId}`)}`,
    deliveredAt: safeOrder.deliveredAt,
    deliveryError: safeOrder.deliveryError || '',
    upiVpa: safeOrder.upiVpa,
    upiPayeeName: safeOrder.upiPayeeName,
    upiPaymentUri: safeOrder.upiPaymentUri,
    expiresAt: safeOrder.expiresAt,
    createdAt: safeOrder.createdAt,
    maskedUtr: safeOrder.maskedUtr || maskUtrCode(safeOrder.matchedUtr || safeOrder.userUtr),
    verifiedAt: safeOrder.verifiedAt,
    verificationReason: safeOrder.verificationReason,
    telegramInviteLink: safeOrder.telegramInviteLink,
  };
}

// Public: Health and Database connection status
publicRouter.get('/health', (_req: Request, res: Response) => {
  const dbStatus = getDBStatus();
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    database: dbStatus,
    paymentMode: 'UPI_FIXED_MANUAL_UTR',
    deliveryMode: 'TELEGRAM_BOT_DM_ALL_IN_ONE_PACK',
    botHandle: `@${BOT_HANDLE}`,
    supportBotHandle: `@${SUPPORT_BOT_HANDLE}`,
  });
});

// Public: Fetch enabled movies for public storefront (No Auth Required; strips admin-only deliveryCode)
publicRouter.get('/movies', async (req: Request, res: Response) => {
  try {
    const dbStatus = getDBStatus();
    let movies: any[] = [];

    if (dbStatus.connected) {
      movies = await MovieModel.find({ isEnabled: { $ne: false } })
        .sort({ isFeatured: -1, createdAt: -1 })
        .lean();
    } else {
      movies = memoryStore.movies.filter((m: any) => m.isEnabled !== false);
    }

    const langFilter = String(req.query?.language || '').trim().toLowerCase();
    const searchFilter = String(req.query?.search || '').trim().toLowerCase();

    const sanitized = movies
      .filter((m) => {
        if (langFilter && langFilter !== 'all') {
          const langs: string[] = Array.isArray(m.languages) ? m.languages : [];
          if (!langs.some((l) => String(l).toLowerCase().includes(langFilter))) {
            return false;
          }
        }
        if (searchFilter) {
          const hay = `${m.title || ''} ${m.tagline || ''} ${(m.genres || []).join(' ')}`.toLowerCase();
          if (!hay.includes(searchFilter)) return false;
        }
        return true;
      })
      .map((m) => ({
        id: m.id,
        title: m.title,
        tagline: m.tagline,
        synopsis: m.synopsis,
        year: m.year,
        duration: m.duration,
        rating: m.rating,
        genres: m.genres,
        languages: Array.isArray(m.languages) && m.languages.length ? m.languages : ['Hindi', 'English'],
        priceSample: m.priceSample,
        accessType: 'pay_per_movie',
        accessLabel: `All-in-One Pack · ${m.priceSample}`,
        resolution: m.resolution,
        audio: m.audio,
        director: m.director,
        cast: m.cast,
        isFeatured: !!m.isFeatured,
        isEnabled: m.isEnabled !== false,
        artwork: m.artwork,
        customPosterUrl: m.customPosterUrl,
        posterStorageId: m.posterStorageId,
        posterContentType: m.posterContentType,
        posterUpdatedAt: m.posterUpdatedAt,
      }));

    res.json({
      movies: sanitized,
      count: sanitized.length,
      storage: dbStatus.connected ? 'mongodb' : 'memory-fallback',
    });
  } catch (err: any) {
    console.error('Error fetching public movies:', err);
    res.status(500).json({ error: 'Failed to retrieve movies from catalog.' });
  }
});

// Public: Fetch general storefront settings
publicRouter.get('/settings', async (_req: Request, res: Response) => {
  try {
    const dbStatus = getDBStatus();
    let settings: any = null;

    if (dbStatus.connected) {
      settings = await StorefrontSettingsModel.findOne({ key: 'global' }).lean();
    } else {
      settings = memoryStore.settings;
    }

    const rawVpa = settings?.upiConfig?.upiVpa || DEFAULT_UPI_CONFIG.upiVpa;
    const rawPayee = settings?.upiConfig?.payeeName || DEFAULT_UPI_CONFIG.payeeName;
    const resolvedUpi = resolveUpiConfig(rawVpa, rawPayee);
    const qrOptions = resolveQrOptions(settings?.upiConfig, resolvedUpi.upiVpa, resolvedUpi.payeeName);

    res.json({
      featuredMovieId: settings?.featuredMovieId || 'mv-001',
      storefrontMaxTitles: settings?.storefrontMaxTitles || 5,
      botHandle: `@${BOT_HANDLE}`,
      supportBotHandle: `@${SUPPORT_BOT_HANDLE}`,
      upiConfig: {
        upiVpa: resolvedUpi.upiVpa,
        payeeName: resolvedUpi.payeeName,
        qrOptions,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to retrieve storefront settings.' });
  }
});

// ============================================================================
// UPI ORDER PREPARATION (FIXED AMOUNT + DUAL QR + TELEGRAM DM AUTO-DELIVERY)
// ============================================================================

function extractNumericPrice(priceStr: string): number {
  if (!priceStr) return 19;
  const cleaned = priceStr.replace(/[^0-9.]/g, '');
  const parsed = parseFloat(cleaned);
  return isNaN(parsed) || parsed <= 0 ? 19 : Math.floor(parsed);
}

// POST /api/orders/create: Generate server-validated fixed-amount UPI Payment Order
publicRouter.post('/orders/create', async (req: Request, res: Response) => {
  try {
    const { movieId, qrId, packId, creditApplied } = req.body || {};
    const { telegramUserId, telegramUsername } = extractTelegramUserId(req);

    if (!movieId || typeof movieId !== 'string') {
      res.status(400).json({ error: 'movieId is required to generate a payment order.' });
      return;
    }

    const dbStatus = getDBStatus();
    let movie: any = null;
    let upiConfig: any = DEFAULT_UPI_CONFIG;

    if (dbStatus.connected) {
      movie = await MovieModel.findOne({ id: movieId, isEnabled: { $ne: false } })
        .select('+deliveryCode')
        .lean();
      const settings = await StorefrontSettingsModel.findOne({ key: 'global' }).lean();
      if (settings?.upiConfig) {
        upiConfig = settings.upiConfig;
      }
    } else {
      movie = memoryStore.movies.find((m: any) => m.id === movieId && m.isEnabled !== false);
      if (memoryStore.settings?.upiConfig) {
        upiConfig = memoryStore.settings.upiConfig;
      }
    }

    if (!movie) {
      res.status(404).json({ error: 'Movie not found or not currently available for purchase.' });
      return;
    }

    const basePrice = extractNumericPrice(movie.priceSample);
    const safeCredit = Math.max(0, Math.min(Number(creditApplied || 0), Math.max(0, basePrice - 1)));
    const payableAmount = Number(Math.max(1, basePrice - safeCredit).toFixed(2));

    const timestampPart = Date.now().toString(36).toUpperCase();
    const randomPart = Math.floor(1000 + Math.random() * 9000);
    const orderId = `FLX-${timestampPart}-${randomPart}`;
    const claimToken = `claim_${orderId}_${crypto.randomBytes(2).toString('hex')}`;
    const claimDeepLink = `https://t.me/${BOT_HANDLE}?start=${encodeURIComponent(claimToken)}`;

    const resolvedDefaultUpi = resolveUpiConfig(upiConfig?.upiVpa, upiConfig?.payeeName);
    const qrOptions = resolveQrOptions(
      upiConfig,
      resolvedDefaultUpi.upiVpa,
      resolvedDefaultUpi.payeeName
    );

    const chosenQr =
      (qrId && qrOptions.find((q) => q.id === qrId)) ||
      qrOptions[0] || {
        id: 'slice',
        label: 'Slice QR',
        upiVpa: resolvedDefaultUpi.upiVpa,
        payeeName: resolvedDefaultUpi.payeeName,
      };

    const resolvedUpi = resolveUpiConfig(chosenQr.upiVpa, chosenQr.payeeName || resolvedDefaultUpi.payeeName);
    const vpaValidation = validateUpiVpa(resolvedUpi.upiVpa);
    if (!vpaValidation.isValid || !vpaValidation.vpa) {
      res.status(400).json({
        error: vpaValidation.error || 'UPI payments are not configured on this server.',
        code: 'UPI_VPA_CONFIG_REQUIRED',
      });
      return;
    }

    const upiVpa = vpaValidation.vpa;
    const upiPayeeName = (resolvedUpi.payeeName || 'FlixVault Cinema').trim();

    const upiPaymentUri = buildUpiPaymentUri({
      pa: upiVpa,
      pn: upiPayeeName,
      am: payableAmount,
      cu: 'INR',
      tn: `FlixVault Order ${orderId}`,
      tr: orderId,
    });

    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    const orderData: any = {
      orderId,
      movieId: movie.id,
      movieTitle: movie.title,
      packId: packId || 'all_in_one_pack',
      packLabel: '480p + 720p + 1080p All Languages',
      originalPrice: basePrice,
      creditApplied: safeCredit,
      payableAmount,
      expectedAmountPaise: Math.round(payableAmount * 100),
      currency: 'INR',
      status: 'pending' as const,
      telegramUserId,
      telegramUsername,
      deliveryCode: movie.deliveryCode || '',
      deliveryStatus: 'pending' as const,
      claimToken,
      claimDeepLink,
      telegramChannelId: movie.telegramChannelId || '',
      selectedQrId: chosenQr.id,
      upiVpa,
      upiPayeeName,
      upiPaymentUri,
      expiresAt,
      createdAt: new Date(),
    };

    if (dbStatus.connected) {
      await OrderModel.create(orderData);
    } else {
      memoryStore.orders.push(orderData);
    }

    res.status(201).json({
      success: true,
      order: {
        ...serializeOrderForClient(orderData),
        qrOptions,
      },
    });
  } catch (err: any) {
    console.error('Order creation error:', err);
    res.status(500).json({ error: 'Failed to generate payment order.' });
  }
});

// Helper handler for manual UTR verification + automatic Telegram DM pack delivery
async function handleManualUtrVerification(req: Request, res: Response) {
  try {
    const orderId = String(req.params?.orderId || req.body?.orderId || '').trim();
    const rawUtr = req.body?.utr ?? req.body?.userUtr ?? '';
    const utr = normalizeUtr(rawUtr);
    const { telegramUserId, telegramUsername } = extractTelegramUserId(req);

    if (!orderId) {
      res.status(400).json({ success: false, verified: false, message: 'orderId is required.' });
      return;
    }

    if (!/^\d{12}$/.test(utr)) {
      res.status(400).json({
        success: false,
        verified: false,
        code: 'INVALID_UTR',
        message: 'Please enter a valid 12-digit UPI UTR number.',
      });
      return;
    }

    const dbStatus = getDBStatus();
    let order: any = null;

    if (dbStatus.connected) {
      order = await OrderModel.findOne({ orderId }).lean();
    } else {
      order = memoryStore.orders.find((o: any) => o.orderId === orderId);
    }

    if (!order) {
      res.status(404).json({ success: false, verified: false, message: 'Order not found.' });
      return;
    }

    if (telegramUserId && !order.telegramUserId) {
      if (dbStatus.connected) {
        await OrderModel.updateOne(
          { orderId },
          { $set: { telegramUserId, ...(telegramUsername ? { telegramUsername } : {}) } }
        );
      } else {
        order.telegramUserId = telegramUserId;
        if (telegramUsername) order.telegramUsername = telegramUsername;
      }
      order.telegramUserId = telegramUserId;
    }

    if (order.status === 'verified') {
      const delivery =
        order.deliveryStatus === 'delivered'
          ? { deliveryStatus: 'delivered', claimDeepLink: order.claimDeepLink }
          : await deliverOrderPackToTelegramDm(order);

      const refreshed = dbStatus.connected ? await OrderModel.findOne({ orderId }).lean() : order;
      res.json({
        success: true,
        verified: true,
        message: 'Order is already verified.',
        deliveryStatus: delivery.deliveryStatus,
        claimDeepLink: delivery.claimDeepLink,
        maskedUtr: order.maskedUtr || maskUtrCode(order.matchedUtr || order.userUtr),
        order: serializeOrderForClient(refreshed || order),
      });
      return;
    }

    if (new Date() > new Date(order.expiresAt)) {
      if (dbStatus.connected) {
        await OrderModel.updateOne({ orderId }, { $set: { status: 'expired' } });
      } else {
        order.status = 'expired';
      }
      res.status(400).json({
        success: false,
        verified: false,
        code: 'ORDER_EXPIRED',
        message: 'This order has expired. Please generate a new QR code.',
      });
      return;
    }

    const duplicate = await isUtrAlreadyUsed(utr, orderId);
    if (duplicate) {
      res.status(409).json({
        success: false,
        verified: false,
        code: 'DUPLICATE_UTR',
        message: 'This UTR has already been used for another order. One UTR can only be verified once.',
      });
      return;
    }

    const matchResult = await matchUtrInGmailImap(utr, Number(order.payableAmount || 0));

    if (!matchResult.matched) {
      res.status(400).json({
        success: false,
        verified: false,
        code: 'UTR_NOT_FOUND',
        message: matchResult.reason || 'Payment with this UTR was not found in email alerts yet.',
      });
      return;
    }

    const now = new Date();
    const masked = maskUtrCode(utr);
    const claimToken = order.claimToken || `claim_${orderId}_${crypto.randomBytes(2).toString('hex')}`;
    const claimDeepLink = `https://t.me/${BOT_HANDLE}?start=${encodeURIComponent(claimToken)}`;

    const updateFields: any = {
      status: 'verified',
      userUtr: utr,
      matchedUtr: utr,
      maskedUtr: masked,
      utrSubmittedAt: now,
      verifiedAt: now,
      claimToken,
      claimDeepLink,
      verificationSource: 'manual_utr_gmail',
      verificationReason: matchResult.reason,
      matchedAmountRupees: matchResult.matchedAmountRupees ?? order.payableAmount,
      matchedAmountPaise: Math.round((matchResult.matchedAmountRupees ?? order.payableAmount) * 100),
      ...(matchResult.fampayTxnId ? { fampayTxnId: matchResult.fampayTxnId } : {}),
    };

    if (dbStatus.connected) {
      await OrderModel.updateOne({ orderId }, { $set: updateFields });
      order = await OrderModel.findOne({ orderId }).lean();
    } else {
      Object.assign(order, updateFields);
    }

    const delivery = await deliverOrderPackToTelegramDm(order);
    const finalOrder = dbStatus.connected ? await OrderModel.findOne({ orderId }).lean() : order;

    res.json({
      success: true,
      verified: true,
      message:
        delivery.deliveryStatus === 'delivered'
          ? 'Payment verified! All-in-one movie pack sent to your Telegram DM.'
          : `Payment verified! Open @${BOT_HANDLE} to claim your pack.`,
      deliveryStatus: delivery.deliveryStatus,
      claimDeepLink: delivery.claimDeepLink,
      maskedUtr: masked,
      order: serializeOrderForClient(finalOrder || order),
    });
  } catch (err: any) {
    console.error('Manual UTR verification route error:', err);
    res.status(500).json({
      success: false,
      verified: false,
      code: 'IMAP_ERROR',
      message: 'Failed to verify UTR right now. Please try again.',
    });
  }
}

publicRouter.post('/orders/:orderId/verify-utr', handleManualUtrVerification);
publicRouter.post('/orders/submit-utr', handleManualUtrVerification);

// POST /api/orders/recover: Recover orders by telegramUserId, orderIds, or UTR
publicRouter.post('/orders/recover', async (req: Request, res: Response) => {
  try {
    const { telegramUserId } = extractTelegramUserId(req);
    const orderIds: string[] = Array.isArray(req.body?.orderIds)
      ? req.body.orderIds.map((x: any) => String(x).trim()).filter(Boolean)
      : [];
    const utr = normalizeUtr(req.body?.utr);

    const dbStatus = getDBStatus();
    let matches: any[] = [];

    if (dbStatus.connected) {
      const clauses: any[] = [];
      if (telegramUserId) clauses.push({ telegramUserId });
      if (orderIds.length) clauses.push({ orderId: { $in: orderIds } });
      if (/^\d{12}$/.test(utr)) clauses.push({ $or: [{ matchedUtr: utr }, { userUtr: utr }] });

      if (clauses.length > 0) {
        matches = await OrderModel.find({ $or: clauses })
          .sort({ createdAt: -1 })
          .limit(30)
          .lean();
      }
    } else {
      matches = memoryStore.orders.filter((o: any) => {
        if (telegramUserId && String(o.telegramUserId) === telegramUserId) return true;
        if (orderIds.includes(o.orderId)) return true;
        if (/^\d{12}$/.test(utr) && (o.matchedUtr === utr || o.userUtr === utr)) return true;
        return false;
      });
    }

    res.json({
      success: true,
      orders: matches.map(serializeOrderForClient),
    });
  } catch (err: any) {
    console.error('Order recovery error:', err);
    res.status(500).json({ error: 'Failed to recover orders.' });
  }
});

// POST /api/orders/:orderId/redeliver: Rate-limited Telegram DM redelivery / claim link
publicRouter.post('/orders/:orderId/redeliver', async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const { telegramUserId } = extractTelegramUserId(req);
    const dbStatus = getDBStatus();

    const order: any = dbStatus.connected
      ? await OrderModel.findOne({ orderId }).lean()
      : memoryStore.orders.find((o: any) => o.orderId === orderId);

    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    if (order.status !== 'verified') {
      res.status(400).json({ error: 'Only verified orders can be delivered to Telegram DM.' });
      return;
    }

    const effectiveOrder = {
      ...order,
      telegramUserId: order.telegramUserId || telegramUserId,
    };

    const result = await deliverOrderPackToTelegramDm(effectiveOrder, { isRedelivery: true });
    res.json({
      success: result.deliveryStatus !== 'rate_limited',
      deliveryStatus: result.deliveryStatus,
      claimUrl: result.claimDeepLink,
      message:
        result.deliveryStatus === 'delivered'
          ? 'Pack re-sent to your Telegram DM!'
          : result.error || `Open @${BOT_HANDLE} to claim your pack.`,
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to trigger DM redelivery.' });
  }
});

// GET /api/orders/:orderId: Fetch order status (never leaks admin deliveryCode)
publicRouter.get('/orders/:orderId', async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const dbStatus = getDBStatus();
    let order: any = null;

    if (dbStatus.connected) {
      order = await OrderModel.findOne({ orderId }).lean();
    } else {
      order = memoryStore.orders.find((o: any) => o.orderId === orderId);
    }

    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    let currentStatus = order.status;
    if (currentStatus === 'pending' && new Date() > new Date(order.expiresAt)) {
      currentStatus = 'expired';
      if (dbStatus.connected) {
        await OrderModel.updateOne({ orderId }, { $set: { status: 'expired' } });
      } else {
        order.status = 'expired';
      }
    }

    res.json(serializeOrderForClient({ ...order, status: currentStatus }));
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to retrieve order status.' });
  }
});

// ============================================================================
// ADMIN AUTHENTICATION
// ============================================================================

publicRouter.post('/auth/login', loginRateLimiter, (req: Request, res: Response) => {
  const { accessCode } = req.body || {};

  if (!accessCode || typeof accessCode !== 'string') {
    res.status(400).json({ error: 'Access code is required.' });
    return;
  }

  const validCode = getAdminAccessCode();

  if (accessCode.trim() !== validCode.trim()) {
    res.status(401).json({
      error: 'Invalid access code. Please verify credentials.',
      code: 'INVALID_CREDENTIALS',
    });
    return;
  }

  const token = createSessionToken();
  setAdminSessionCookie(res, token, req);

  res.json({
    success: true,
    message: 'Admin authentication verified successfully.',
    token,
  });
});

publicRouter.post('/auth/logout', (req: Request, res: Response) => {
  clearAdminSessionCookie(res, req);
  res.json({ success: true, message: 'Logged out successfully.' });
});

publicRouter.get('/auth/me', (req: Request, res: Response) => {
  const token =
    req.cookies?.flixvault_admin_session ||
    req.headers.authorization?.replace(/^Bearer\s+/i, '');

  const isAuthenticated = !!token && verifySessionToken(token);

  res.json({
    authenticated: isAuthenticated,
    role: isAuthenticated ? 'admin' : 'visitor',
  });
});

// Public: Stream movie poster image directly from MongoDB GridFS
publicRouter.get('/movies/:id/poster', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const dbStatus = getDBStatus();
    let movie: any = null;

    if (dbStatus.connected) {
      movie = await MovieModel.findOne({ id }).lean();
    } else {
      movie = memoryStore.movies.find((m: any) => m.id === id);
    }

    if (!movie) {
      res.status(404).json({ error: 'Movie not found.' });
      return;
    }

    if (movie.posterStorageId) {
      const result = await getPosterStreamFromGridFS(movie.posterStorageId);
      if (!result) {
        res.status(404).json({ error: 'Poster image file not found in storage.' });
        return;
      }

      const { stream, file } = result;
      const etag = `"${file._id}-${file.uploadDate ? new Date(file.uploadDate).getTime() : '1'}"`;

      if (req.headers['if-none-match'] === etag) {
        res.status(304).end();
        return;
      }

      res.setHeader('Content-Type', file.contentType || 'image/jpeg');
      if (file.length) {
        res.setHeader('Content-Length', file.length);
      }
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=3600');

      stream.on('error', (err) => {
        console.error('Error streaming poster from GridFS:', err);
        if (!res.headersSent) {
          res.status(500).json({ error: 'Failed to stream poster image.' });
        }
      });

      stream.pipe(res);
      return;
    }

    if (movie.customPosterUrl && movie.customPosterUrl.startsWith('http')) {
      res.redirect(302, movie.customPosterUrl);
      return;
    }

    res.status(404).json({ error: 'No poster image configured for this movie.' });
  } catch (err: any) {
    console.error('Error retrieving movie poster:', err);
    res.status(500).json({ error: 'Internal server error retrieving poster.' });
  }
});

const streamPosterHandler = async (req: Request, res: Response) => {
  try {
    const { fileId } = req.params;

    if (!fileId || !/^[0-9a-fA-F]{24}$/.test(fileId)) {
      res.status(400).json({
        error: 'Invalid poster reference ID format. Must be a 24-character hexadecimal ObjectId.',
      });
      return;
    }

    const result = await getPosterStreamFromGridFS(fileId);

    if (!result) {
      res.status(404).json({ error: 'Poster image file not found in storage.' });
      return;
    }

    const { stream, file } = result;
    const etag = `"${file._id}-${file.uploadDate ? new Date(file.uploadDate).getTime() : '1'}"`;

    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }

    res.setHeader('Content-Type', file.contentType || 'image/jpeg');
    if (file.length) {
      res.setHeader('Content-Length', file.length);
    }
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=3600');

    stream.on('error', (err) => {
      console.error('Error streaming poster by fileId from GridFS:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to stream poster image.' });
      }
    });

    stream.pipe(res);
  } catch (err: any) {
    console.error('Error in poster retrieval endpoint:', err);
    res.status(500).json({ error: 'Internal server error retrieving poster.' });
  }
};

publicRouter.get('/posters/:fileId', streamPosterHandler);
publicRouter.get('/images/posters/:fileId', streamPosterHandler);

publicRouter.post(
  '/posters/upload',
  requireAdminAuth,
  (req: Request, res: Response, next) => {
    upload.single('poster')(req, res, (err: any) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          res.status(400).json({
            error: 'File size exceeds maximum limit of 5MB.',
            code: 'FILE_TOO_LARGE',
          });
          return;
        }
        res.status(400).json({ error: err.message || 'File upload failed.' });
        return;
      }
      next();
    });
  },
  async (req: Request, res: Response) => {
    try {
      const dbStatus = getDBStatus();

      if (!dbStatus.connected) {
        res.status(503).json({
          error: 'MongoDB connection required. Movie posters must be stored persistently in MongoDB GridFS.',
          code: 'DATABASE_DISCONNECTED',
        });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'No poster image file provided in request.' });
        return;
      }

      const validation = validateImageBuffer(file.buffer, file.mimetype);
      if (!validation.valid) {
        res.status(400).json({ error: validation.error });
        return;
      }

      const result = await storePosterInGridFS({
        buffer: file.buffer,
        originalFilename: file.originalname,
        declaredContentType: file.mimetype,
      });

      res.status(201).json({
        success: true,
        fileId: result.fileId,
        posterUrl: result.posterUrl,
        contentType: result.contentType,
        size: result.size,
        filename: result.filename,
        message: 'Movie poster uploaded and stored in MongoDB GridFS successfully.',
      });
    } catch (err: any) {
      console.error('Error uploading poster to GridFS:', err);
      res.status(500).json({
        error: err.message || 'Failed to upload movie poster to MongoDB GridFS.',
      });
    }
  }
);

publicRouter.post(
  '/movies/:id/poster',
  requireAdminAuth,
  (req: Request, res: Response, next) => {
    upload.single('poster')(req, res, (err: any) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          res.status(400).json({
            error: 'File size exceeds maximum limit of 5MB.',
            code: 'FILE_TOO_LARGE',
          });
          return;
        }
        res.status(400).json({ error: err.message || 'File upload failed.' });
        return;
      }
      next();
    });
  },
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const dbStatus = getDBStatus();

      if (!dbStatus.connected) {
        res.status(503).json({
          error: 'MongoDB connection required. Movie posters must be stored persistently in MongoDB GridFS.',
          code: 'DATABASE_DISCONNECTED',
        });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'No poster image file provided.' });
        return;
      }

      const validation = validateImageBuffer(file.buffer, file.mimetype);
      if (!validation.valid) {
        res.status(400).json({ error: validation.error });
        return;
      }

      const movie = await MovieModel.findOne({ id });
      if (!movie) {
        res.status(404).json({ error: 'Movie not found.' });
        return;
      }

      if (movie.posterStorageId) {
        try {
          await deletePosterFromGridFS(movie.posterStorageId);
        } catch (oldErr) {
          console.warn('Could not delete prior poster from GridFS:', oldErr);
        }
      }

      const result = await storePosterInGridFS({
        buffer: file.buffer,
        originalFilename: file.originalname,
        declaredContentType: file.mimetype,
        movieId: id,
      });

      movie.posterStorageId = result.fileId;
      movie.customPosterUrl = result.posterUrl;
      movie.posterContentType = result.contentType;
      movie.posterSize = result.size;
      movie.posterUpdatedAt = new Date();
      await movie.save();

      res.status(200).json({
        success: true,
        movie,
        poster: result,
        message: 'Poster uploaded and linked to movie in MongoDB successfully.',
      });
    } catch (err: any) {
      console.error('Error linking poster to movie:', err);
      res.status(500).json({ error: 'Failed to upload and attach poster to movie.' });
    }
  }
);

publicRouter.delete('/movies/:id/poster', requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const dbStatus = getDBStatus();

    if (!dbStatus.connected) {
      res.status(503).json({
        error: 'MongoDB connection required to modify poster storage.',
        code: 'DATABASE_DISCONNECTED',
      });
      return;
    }

    const movie = await MovieModel.findOne({ id });
    if (!movie) {
      res.status(404).json({ error: 'Movie not found.' });
      return;
    }

    if (movie.posterStorageId) {
      await deletePosterFromGridFS(movie.posterStorageId);
    }

    movie.posterStorageId = '';
    movie.customPosterUrl = '';
    movie.posterContentType = '';
    movie.posterSize = 0;
    movie.posterUpdatedAt = undefined;
    await movie.save();

    res.json({
      success: true,
      movie,
      message: 'Movie poster removed successfully from MongoDB GridFS.',
    });
  } catch (err: any) {
    console.error('Error deleting movie poster:', err);
    res.status(500).json({ error: 'Failed to remove movie poster.' });
  }
});
