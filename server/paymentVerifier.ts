/**
 * FlixVault Payment Verification Engine (Manual UTR + One-Time Use Enforcement)
 * Supports FamApp, FamPay, and Slice Bank senders.
 */

import { OrderModel } from './models/Order';
import { memoryStore, getDBStatus } from './db';
import {
  parsePaymentAlert,
  FamPayDiagnosticResult,
  EmailPayload,
} from './fampayParser';
import { getGmailConfig, createImapClient } from './gmail';
import { simpleParser } from 'mailparser';

export interface VerificationResult {
  success: boolean;
  orderId: string;
  status: 'verified' | 'needs_review' | 'expired' | 'failed' | 'pending';
  reason: string;
  matchedAmountPaise?: number;
  expectedAmountPaise?: number;
  utr?: string;
  maskedUtr?: string;
  fampayTxnId?: string;
  paymentTimestamp?: string;
  isDuplicateUtr?: boolean;
  isDuplicateTxnId?: boolean;
  isExpired?: boolean;
  isAmbiguous?: boolean;
  isIdempotent?: boolean;
  matchedSender?: string;
  verificationMethod?: 'utr_match';
}

export interface VerificationScanSummary {
  success: boolean;
  scannedEmailsCount: number;
  ordersVerifiedCount: number;
  ordersNeedsReviewCount: number;
  duplicatesRejectedCount: number;
  details: VerificationResult[];
  durationMs: number;
  error?: string;
}

const ALLOWED_SENDER_DOMAINS = ['famapp.in', 'fampay.in', 'slice.bank.in'];

function isAllowedSenderDomain(fromAddress: string): boolean {
  const f = (fromAddress || '').toLowerCase();
  return ALLOWED_SENDER_DOMAINS.some((d) => f.includes(d));
}

export function normalizeUtr(utr?: string | null): string {
  return String(utr || '').replace(/[^a-zA-Z0-9]/g, '').trim().toUpperCase();
}

export function isValidTwelveDigitUtr(utr?: string | null): boolean {
  return /^\d{12}$/.test(normalizeUtr(utr));
}

export function maskUtr(utr?: string | null): string {
  const clean = normalizeUtr(utr);
  if (!clean) return '—';
  if (clean.length <= 4) return clean;
  if (clean.length <= 8) return `${clean.slice(0, 2)}****${clean.slice(-2)}`;
  return `${clean.slice(0, 4)}****${clean.slice(-4)}`;
}

export function getOrderExpectedPaise(order: any): number {
  if (order.expectedAmountPaise && Number.isInteger(order.expectedAmountPaise)) {
    return order.expectedAmountPaise;
  }
  if (typeof order.payableAmount === 'number') {
    return Math.round(order.payableAmount * 100);
  }
  return 0;
}

export async function findOrderById(orderId: string): Promise<any | null> {
  const dbStatus = getDBStatus();
  if (dbStatus.connected) return await OrderModel.findOne({ orderId }).lean();
  return memoryStore.orders.find((o: any) => o.orderId === orderId) || null;
}

export async function findOrderByUtr(utr: string, excludeOrderId?: string): Promise<any | null> {
  const cleanUtr = normalizeUtr(utr);
  if (!cleanUtr) return null;
  const dbStatus = getDBStatus();

  if (dbStatus.connected) {
    const query: any = {
      ...(excludeOrderId ? { orderId: { $ne: excludeOrderId } } : {}),
      $or: [{ matchedUtr: cleanUtr }, { userUtr: cleanUtr }],
    };
    return await OrderModel.findOne(query).lean();
  }

  return (
    memoryStore.orders.find(
      (o: any) =>
        (!excludeOrderId || o.orderId !== excludeOrderId) &&
        (normalizeUtr(o.matchedUtr) === cleanUtr || normalizeUtr(o.userUtr) === cleanUtr)
    ) || null
  );
}

export async function findOrderByFamPayTxnId(fampayTxnId: string, excludeOrderId?: string): Promise<any | null> {
  if (!fampayTxnId) return null;
  const dbStatus = getDBStatus();
  if (dbStatus.connected) {
    const query: any = { fampayTxnId, ...(excludeOrderId ? { orderId: { $ne: excludeOrderId } } : {}) };
    return await OrderModel.findOne(query).lean();
  }
  return (
    memoryStore.orders.find(
      (o: any) => o.fampayTxnId === fampayTxnId && (!excludeOrderId || o.orderId !== excludeOrderId)
    ) || null
  );
}

export async function updateOrderVerification(
  orderId: string,
  updates: {
    status: 'verified' | 'needs_review' | 'expired' | 'failed' | 'pending';
    matchedAmountPaise?: number;
    matchedAmountRupees?: number;
    matchedUtr?: string;
    maskedUtr?: string;
    fampayTxnId?: string;
    paymentTimestamp?: Date;
    verifiedAt?: Date;
    verificationReason: string;
    matchedEmailUid?: number;
    verificationMethod?: 'utr_match';
  }
): Promise<boolean> {
  const dbStatus = getDBStatus();
  const cleanUtr = updates.matchedUtr ? normalizeUtr(updates.matchedUtr) : undefined;

  if (dbStatus.connected) {
    const filter: any = { orderId };
    if (updates.status === 'verified') {
      filter.$or = [
        { status: 'pending' },
        { status: 'needs_review' },
        { matchedUtr: cleanUtr },
      ];
    }
    const res = await OrderModel.updateOne(filter, {
      $set: {
        status: updates.status,
        ...(updates.matchedAmountPaise !== undefined ? { matchedAmountPaise: updates.matchedAmountPaise } : {}),
        ...(updates.matchedAmountRupees !== undefined ? { matchedAmountRupees: updates.matchedAmountRupees } : {}),
        ...(cleanUtr ? { matchedUtr: cleanUtr, userUtr: cleanUtr } : {}),
        ...(updates.maskedUtr ? { maskedUtr: updates.maskedUtr } : {}),
        ...(updates.fampayTxnId ? { fampayTxnId: updates.fampayTxnId } : {}),
        ...(updates.paymentTimestamp ? { paymentTimestamp: updates.paymentTimestamp } : {}),
        ...(updates.verifiedAt ? { verifiedAt: updates.verifiedAt } : {}),
        verificationReason: updates.verificationReason,
        verificationSource: 'manual_utr_gmail',
        ...(updates.verificationMethod ? { verificationMethod: updates.verificationMethod } : {}),
        ...(updates.matchedEmailUid ? { matchedEmailUid: updates.matchedEmailUid } : {}),
      },
    });
    return res.modifiedCount > 0 || res.matchedCount > 0;
  } else {
    const idx = memoryStore.orders.findIndex((o: any) => o.orderId === orderId);
    if (idx === -1) return false;
    const existing = memoryStore.orders[idx];
    Object.assign(existing, {
      status: updates.status,
      ...(updates.matchedAmountPaise !== undefined ? { matchedAmountPaise: updates.matchedAmountPaise } : {}),
      ...(updates.matchedAmountRupees !== undefined ? { matchedAmountRupees: updates.matchedAmountRupees } : {}),
      ...(cleanUtr ? { matchedUtr: cleanUtr, userUtr: cleanUtr } : {}),
      ...(updates.maskedUtr ? { maskedUtr: updates.maskedUtr } : {}),
      ...(updates.fampayTxnId ? { fampayTxnId: updates.fampayTxnId } : {}),
      ...(updates.paymentTimestamp ? { paymentTimestamp: updates.paymentTimestamp } : {}),
      ...(updates.verifiedAt ? { verifiedAt: updates.verifiedAt } : {}),
      verificationReason: updates.verificationReason,
      verificationSource: 'manual_utr_gmail',
      ...(updates.verificationMethod ? { verificationMethod: updates.verificationMethod } : {}),
      ...(updates.matchedEmailUid ? { matchedEmailUid: updates.matchedEmailUid } : {}),
      updatedAt: new Date(),
    });
    return true;
  }
}

export async function verifyOrderWithAlert(
  order: any,
  alert: FamPayDiagnosticResult,
  options: {
    emailDate?: Date | string;
    emailUid?: number;
    allowDirectIdMatch?: boolean;
    requiredUtr?: string;
  } = {}
): Promise<VerificationResult> {
  const orderId = order.orderId;
  const expectedPaise = getOrderExpectedPaise(order);

  const senderAddr = alert.senderAddress || '';
  if (!isAllowedSenderDomain(senderAddr) && !alert.isVerifiedSender) {
    return {
      success: false,
      orderId,
      status: 'needs_review',
      reason: `Rejected: Alert sender "${senderAddr || 'unknown'}" is not in the verified sender allowlist.`,
    };
  }

  if (alert.detectedStatus !== 'SUCCESS') {
    return {
      success: false,
      orderId,
      status: alert.detectedStatus === 'FAILED' ? 'failed' : 'needs_review',
      reason: `Rejected: Alert status is ${alert.detectedStatus}, not a verified successful payment credit.`,
    };
  }

  const targetUtr = normalizeUtr(options.requiredUtr || alert.detectedUtr);
  if (!isValidTwelveDigitUtr(targetUtr)) {
    return {
      success: false,
      orderId,
      status: 'needs_review',
      reason: 'Rejected: Valid 12-digit UPI UTR is required for verification.',
    };
  }

  const alertUtr = normalizeUtr(alert.detectedUtr);
  if (alertUtr && alertUtr !== targetUtr) {
    return {
      success: false,
      orderId,
      status: 'needs_review',
      reason: `UTR mismatch: Email UTR (${maskUtr(alertUtr)}) does not match submitted UTR (${maskUtr(targetUtr)}).`,
    };
  }

  if (!alert.detectedAmount) {
    return {
      success: false,
      orderId,
      status: 'needs_review',
      reason: 'Rejected: Missing required amount in payment alert email.',
    };
  }

  const actualPaise = alert.detectedAmount.amountInPaise;
  const maskedUtrStr = maskUtr(targetUtr);
  const fampayTxnId = alert.fampayTxnId || undefined;

  if (order.status === 'verified' && normalizeUtr(order.matchedUtr) === targetUtr) {
    return {
      success: true,
      orderId,
      status: 'verified',
      reason: `Order already verified with UTR ${maskedUtrStr} (idempotent).`,
      matchedAmountPaise: actualPaise,
      expectedAmountPaise: expectedPaise,
      utr: targetUtr,
      maskedUtr: maskedUtrStr,
      fampayTxnId,
      isIdempotent: true,
    };
  }

  const existingWithUtr = await findOrderByUtr(targetUtr, orderId);
  if (existingWithUtr) {
    return {
      success: false,
      orderId,
      status: 'needs_review',
      reason: `Duplicate UTR: ${maskedUtrStr} was already used on order ${existingWithUtr.orderId}.`,
      isDuplicateUtr: true,
      utr: targetUtr,
      maskedUtr: maskedUtrStr,
    };
  }

  if (actualPaise !== expectedPaise) {
    return {
      success: false,
      orderId,
      status: 'needs_review',
      reason: `Amount mismatch: Order requires fixed ₹${(expectedPaise / 100).toFixed(2)}, alert shows ₹${(actualPaise / 100).toFixed(2)}.`,
      expectedAmountPaise: expectedPaise,
      matchedAmountPaise: actualPaise,
      utr: targetUtr,
      maskedUtr: maskedUtrStr,
    };
  }

  const paymentTimestamp = alert.detectedTimestamp
    ? new Date(alert.detectedTimestamp)
    : options.emailDate
      ? new Date(options.emailDate)
      : new Date();

  const verifiedAt = new Date();
  const successReason = `Payment verified via manual UTR ${maskedUtrStr} for fixed amount ₹${(actualPaise / 100).toFixed(2)}.`;

  const updated = await updateOrderVerification(orderId, {
    status: 'verified',
    matchedAmountPaise: actualPaise,
    matchedAmountRupees: actualPaise / 100,
    matchedUtr: targetUtr,
    maskedUtr: maskedUtrStr,
    fampayTxnId,
    paymentTimestamp,
    verifiedAt,
    verificationReason: successReason,
    matchedEmailUid: options.emailUid,
    verificationMethod: 'utr_match',
  });

  if (!updated) {
    return {
      success: false,
      orderId,
      status: 'needs_review',
      reason: 'Failed to atomically update order (concurrent state conflict).',
    };
  }

  return {
    success: true,
    orderId,
    status: 'verified',
    reason: successReason,
    matchedAmountPaise: actualPaise,
    expectedAmountPaise: expectedPaise,
    utr: targetUtr,
    maskedUtr: maskedUtrStr,
    fampayTxnId,
    paymentTimestamp: paymentTimestamp.toISOString(),
    matchedSender: senderAddr,
    verificationMethod: 'utr_match',
  };
}

/**
 * Manual-UTR-only scan helper: checks orders that have a submitted `userUtr`
 * against matching payment emails, without running background auto-verification.
 */
export async function runPaymentVerificationScan(limit: number = 20): Promise<VerificationScanSummary> {
  const startTime = Date.now();
  const config = getGmailConfig();

  if (!config.user || !config.appPassword) {
    return {
      success: false,
      scannedEmailsCount: 0,
      ordersVerifiedCount: 0,
      ordersNeedsReviewCount: 0,
      duplicatesRejectedCount: 0,
      details: [],
      durationMs: 0,
      error: 'Gmail IMAP credentials not configured.',
    };
  }

  const dbStatus = getDBStatus();
  const ordersWithUtr = dbStatus.connected
    ? await OrderModel.find({
        status: { $in: ['pending', 'needs_review'] },
        userUtr: { $exists: true, $ne: '' },
      }).lean()
    : memoryStore.orders.filter(
        (o: any) =>
          ['pending', 'needs_review'].includes(o.status) && isValidTwelveDigitUtr(o.userUtr)
      );

  if (ordersWithUtr.length === 0) {
    return {
      success: true,
      scannedEmailsCount: 0,
      ordersVerifiedCount: 0,
      ordersNeedsReviewCount: 0,
      duplicatesRejectedCount: 0,
      details: [],
      durationMs: Date.now() - startTime,
    };
  }

  const client = createImapClient(config);
  const results: VerificationResult[] = [];
  let verifiedCount = 0;
  let reviewCount = 0;
  let duplicatesCount = 0;
  let scannedCount = 0;

  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');

    try {
      const status = await client.status('INBOX', { messages: true });
      const total = status && typeof status === 'object' && status.messages ? status.messages : 0;

      if (total > 0) {
        const boundedLimit = Math.max(1, Math.min(limit, 30));
        const startSeq = Math.max(1, total - boundedLimit + 1);
        const range = `${startSeq}:${total}`;

        for await (const message of client.fetch(range, {
          envelope: true,
          source: true,
          uid: true,
        })) {
          scannedCount++;
          if (!message.source) continue;

          const parsed: any = await (simpleParser as any)(message.source);
          const senderText = parsed?.from?.text || message.envelope?.from?.[0]?.address || '';
          const payload: EmailPayload = {
            from: senderText,
            subject: parsed?.subject || message.envelope?.subject || '',
            date: parsed?.date || message.envelope?.date,
            text: parsed?.text || '',
            html: typeof parsed?.html === 'string' ? parsed.html : undefined,
            messageId: parsed?.messageId,
          };

          const rawBodyUpper = `${senderText} ${payload.subject} ${payload.text || ''} ${payload.html || ''}`.toUpperCase();
          const diagResult = parsePaymentAlert(payload, senderText);

          for (const order of ordersWithUtr) {
            if (order.status === 'verified') continue;
            const submittedUtr = normalizeUtr(order.userUtr);
            if (!isValidTwelveDigitUtr(submittedUtr)) continue;

            const parsedUtr = normalizeUtr(diagResult.detectedUtr);
            if (parsedUtr === submittedUtr || rawBodyUpper.includes(submittedUtr)) {
              const resItem = await verifyOrderWithAlert(order, diagResult, {
                emailDate: payload.date,
                emailUid: message.uid,
                allowDirectIdMatch: true,
                requiredUtr: submittedUtr,
              });
              results.push(resItem);
              if (resItem.success && resItem.status === 'verified') {
                verifiedCount++;
                order.status = 'verified';
              } else if (resItem.isDuplicateUtr) {
                duplicatesCount++;
              } else if (resItem.status === 'needs_review') {
                reviewCount++;
              }
            }
          }
        }
      }
    } finally {
      lock.release();
    }

    await client.logout();

    return {
      success: true,
      scannedEmailsCount: scannedCount,
      ordersVerifiedCount: verifiedCount,
      ordersNeedsReviewCount: reviewCount,
      duplicatesRejectedCount: duplicatesCount,
      details: results,
      durationMs: Date.now() - startTime,
    };
  } catch (err: any) {
    try {
      await client.logout().catch(() => {});
      client.close();
    } catch {}
    return {
      success: false,
      scannedEmailsCount: scannedCount,
      ordersVerifiedCount: verifiedCount,
      ordersNeedsReviewCount: reviewCount,
      duplicatesRejectedCount: duplicatesCount,
      details: results,
      durationMs: Date.now() - startTime,
      error: typeof err === 'string' ? err : err.message || 'IMAP Scan Failed',
    };
  }
}
