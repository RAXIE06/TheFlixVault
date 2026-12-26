import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  QrCode,
  Copy,
  Check,
  Loader2,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Code2,
  AlertCircle,
  Send,
  Download,
  HelpCircle,
  KeyRound,
  LifeBuoy,
  Smartphone,
  ClipboardCheck,
  Sparkles,
  Timer,
  Film,
  RefreshCw,
  Star,
  Wallet,
} from 'lucide-react';
import QRCode from 'qrcode';
import { Movie, UpiPaymentOrder, UserOrderRecord, UpiQrOption } from '../types';
import { api, getTelegramInitData } from '../services/api';
import { AppLanguage, TRANSLATIONS } from '../i18n/translations';

interface PurchaseModalProps {
  movie: Movie | null;
  onClose: () => void;
  language?: AppLanguage;
}

const RECOVERY_STORAGE_KEY = 'flixvault_my_orders';
const PAYMENT_TIMER_SECONDS = 10 * 60;
const DELIVERY_BOT_HANDLE = 'FlixVaultBot';
const SUPPORT_BOT_HANDLE = 'Premium_MembershipXBot';

const DEFAULT_QR_OPTIONS: UpiQrOption[] = [
  { id: 'slice', label: 'Slice QR', upiVpa: '', payeeName: 'FlixVault Cinema', enabled: true },
  { id: 'fampay', label: 'FamPay QR', upiVpa: '', payeeName: 'FlixVault Cinema', enabled: true },
];

function sanitizeQrOptions(options: UpiQrOption[] | undefined): UpiQrOption[] {
  if (!Array.isArray(options) || options.length === 0) return DEFAULT_QR_OPTIONS;
  const filtered = options
    .filter((q) => {
      if (!q || q.enabled === false) return false;
      const combined = `${q.id || ''} ${q.label || ''}`.toLowerCase();
      if (
        combined.includes('qr-3') ||
        combined.includes('qr 3') ||
        combined.includes('bharatpe') ||
        combined.includes('bhim')
      ) {
        return false;
      }
      return true;
    })
    .slice(0, 2)
    .map((q, idx) => ({
      ...q,
      label: formatQrLabel(q, idx),
    }));

  return filtered.length > 0 ? filtered : DEFAULT_QR_OPTIONS;
}

function formatQrLabel(qr: UpiQrOption, idx: number): string {
  const raw = (qr.label || '').trim();
  if (!raw || /bharatpe|bhim/i.test(raw)) {
    return idx === 0 ? 'Slice QR' : 'FamPay QR';
  }
  return raw;
}

function cleanUserText(msg: string | undefined, fallbackMsg: string): string {
  const text = String(msg || '').trim();
  if (!text || /email\s*alert/i.test(text)) {
    return fallbackMsg;
  }
  return text;
}

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getMiniAppBuyerInfo(): {
  telegramUserId?: string;
  telegramUsername?: string;
} {
  try {
    const user = (window as any)?.Telegram?.WebApp?.initDataUnsafe?.user;
    if (user?.id) {
      return {
        telegramUserId: String(user.id),
        telegramUsername: user.username ? String(user.username) : '',
      };
    }
  } catch {
    // Ignore outside Telegram Mini App
  }
  return {};
}

function saveOrderToLocalStorage(order: UpiPaymentOrder) {
  try {
    const raw = localStorage.getItem(RECOVERY_STORAGE_KEY);
    const existing: UserOrderRecord[] = raw ? JSON.parse(raw) : [];

    const record: UserOrderRecord = {
      orderId: order.orderId,
      movieId: order.movieId,
      movieTitle: order.movieTitle,
      payableAmount: order.payableAmount,
      status: order.status,
      deliveryStatus: order.deliveryStatus,
      claimDeepLink: order.claimDeepLink,
      telegramInviteLink: order.telegramInviteLink,
      verifiedAt: order.verifiedAt,
      createdAt: order.createdAt,
      savedAt: Date.now(),
    };

    const filtered = existing.filter((o) => o.orderId !== order.orderId);
    const updated = [record, ...filtered].slice(0, 20);

    localStorage.setItem(RECOVERY_STORAGE_KEY, JSON.stringify(updated));
  } catch (e) {
    console.warn('[localStorage] Failed to save order:', e);
  }
}

export const PurchaseModal: React.FC<PurchaseModalProps> = ({
  movie,
  onClose,
  language = 'hinglish',
}) => {
  const t = TRANSLATIONS[language] || TRANSLATIONS.hinglish;

  const [order, setOrder] = useState<UpiPaymentOrder | null>(null);
  const [qrOptions, setQrOptions] = useState<UpiQrOption[]>(DEFAULT_QR_OPTIONS);
  const [selectedQrId, setSelectedQrId] = useState<string>('slice');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [guideImageUrl, setGuideImageUrl] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [switchingQr, setSwitchingQr] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedVpa, setCopiedVpa] = useState(false);
  const [copiedAmount, setCopiedAmount] = useState(false);
  const [copiedSupportMsg, setCopiedSupportMsg] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [showHowToBuy, setShowHowToBuy] = useState(false);
  const [qrHint, setQrHint] = useState<string | null>(null);

  // Flix Coin (1 FC = ₹1) Wallet Checkout State
  const [creditBalance, setCreditBalance] = useState<number>(0);
  const [walletPaying, setWalletPaying] = useState<boolean>(false);
  const [redelivering, setRedelivering] = useState<boolean>(false);

  // Quick Post-Order Feedback State
  const [printRating, setPrintRating] = useState<number>(5);
  const [audioOk, setAudioOk] = useState<boolean>(true);
  const [feedbackNote, setFeedbackNote] = useState<string>('');
  const [feedbackSubmitted, setFeedbackSubmitted] = useState<boolean>(false);
  const [feedbackSubmitting, setFeedbackSubmitting] = useState<boolean>(false);

  const [secondsLeft, setSecondsLeft] = useState<number>(PAYMENT_TIMER_SECONDS);
  const [utrInput, setUtrInput] = useState('');
  const [verifyingUtr, setVerifyingUtr] = useState(false);
  const [utrError, setUtrError] = useState<string | null>(null);
  const [utrSuccessMsg, setUtrSuccessMsg] = useState<string | null>(null);

  const buyerInfo = useMemo(() => getMiniAppBuyerInfo(), [movie?.id]);

  const moviePriceNumeric = useMemo(() => {
    if (!movie) return 19;
    if (typeof movie.priceNumeric === 'number' && movie.priceNumeric > 0) return movie.priceNumeric;
    const parsed = parseFloat(String(movie.priceSample || '').replace(/[^0-9.]/g, ''));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 19;
  }, [movie]);

  const canPayWithFlixCoins = Boolean(
    buyerInfo.telegramUserId && creditBalance >= moviePriceNumeric
  );

  const renderQrFromOrder = async (targetOrder: UpiPaymentOrder, activeQr?: UpiQrOption) => {
    if (activeQr?.qrImageUrl) {
      setQrDataUrl(activeQr.qrImageUrl);
      return;
    }

    const qrUrl = await QRCode.toDataURL(targetOrder.upiPaymentUri, {
      width: 320,
      margin: 4,
      color: { dark: '#000000', light: '#ffffff' },
      errorCorrectionLevel: 'M',
    });
    setQrDataUrl(qrUrl);
  };

  useEffect(() => {
    let isMounted = true;

    async function initOrder() {
      if (!movie) {
        setOrder(null);
        setQrDataUrl(null);
        setError(null);
        setUtrInput('');
        setUtrError(null);
        setUtrSuccessMsg(null);
        setFeedbackSubmitted(false);
        setFeedbackNote('');
        setSecondsLeft(PAYMENT_TIMER_SECONDS);
        return;
      }

      setLoading(true);
      setError(null);
      setUtrInput('');
      setUtrError(null);
      setUtrSuccessMsg(null);
      setFeedbackSubmitted(false);
      setFeedbackNote('');
      setSecondsLeft(PAYMENT_TIMER_SECONDS);

      try {
        let initialQrId: string | undefined;
        try {
          const [settingsRes, creditRes] = await Promise.all([
            api.getPublicSettings() as Promise<any>,
            api.getUserCredits().catch(() => null),
          ]);
          if (creditRes && isMounted) {
            setCreditBalance(Number(creditRes.creditBalance) || 0);
          }
          if (settingsRes?.howToBuyImageUrl && isMounted) {
            setGuideImageUrl(settingsRes.howToBuyImageUrl);
          }
          const configuredOptions = settingsRes?.upiConfig?.qrOptions;
          if (Array.isArray(configuredOptions) && configuredOptions.length > 0) {
            const activeOpts = sanitizeQrOptions(configuredOptions);
            if (activeOpts.length > 0 && isMounted) {
              setQrOptions(activeOpts);
              initialQrId = activeOpts[0].id;
              setSelectedQrId(activeOpts[0].id);
            }
          }
        } catch {
          // Fallback to backend default option
        }

        const res = await api.createUpiOrder({
          movieId: movie.id,
          qrId: initialQrId,
          packId: 'all_in_one_pack',
          telegramUserId: buyerInfo.telegramUserId,
          telegramUsername: buyerInfo.telegramUsername,
          initData: getTelegramInitData(),
          useWallet: false,
        });
        if (!isMounted) return;

        const createdOrder = res.order;
        const resolvedOptions = sanitizeQrOptions(createdOrder.qrOptions);

        setQrOptions(resolvedOptions);
        const activeId =
          createdOrder.selectedQrId && resolvedOptions.some((q) => q.id === createdOrder.selectedQrId)
            ? createdOrder.selectedQrId
            : resolvedOptions[0]?.id || 'slice';
        setSelectedQrId(activeId);
        setOrder(createdOrder);
        saveOrderToLocalStorage(createdOrder);

        const activeQrObj = resolvedOptions.find((q) => q.id === activeId);
        await renderQrFromOrder(createdOrder, activeQrObj);

        if (isMounted) {
          setLoading(false);
        }
      } catch (err: any) {
        if (isMounted) {
          setError(err.message || 'Failed to generate UPI payment order.');
          setLoading(false);
        }
      }
    }

    initOrder();

    return () => {
      isMounted = false;
    };
  }, [movie?.id, buyerInfo.telegramUserId, buyerInfo.telegramUsername]);

  useEffect(() => {
    if (!order || order.status === 'verified' || order.status === 'expired' || loading) {
      return;
    }

    const interval = setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    return () => clearInterval(interval);
  }, [order, loading]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (movie) window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [movie, onClose]);

  const supportPrefilledMessage = useMemo(() => {
    if (!order) return '';
    return [
      `Hello Support (@${SUPPORT_BOT_HANDLE}),`,
      `Order ID: ${order.orderId}`,
      `Movie: ${order.movieTitle} (All-in-One Pack)`,
      `TG ID: ${buyerInfo.telegramUserId || 'Not detected'}`,
      `Amount: ₹${Number(order.payableAmount || 0).toFixed(2)}`,
      `UTR: ${utrInput.trim() || 'Not entered yet'}`,
    ].join('\n');
  }, [order, utrInput, buyerInfo.telegramUserId]);

  if (!movie) return null;

  const isTimerExpired = order?.status === 'expired' || secondsLeft <= 0;
  const movieLanguages =
    Array.isArray(movie.languages) && movie.languages.length > 0
      ? movie.languages.join(' • ')
      : 'Hindi • English • Multi-Audio';

  const handlePayWithFlixCoins = async () => {
    if (!movie || !canPayWithFlixCoins || walletPaying) return;
    setWalletPaying(true);
    setUtrError(null);
    try {
      const res = await api.createUpiOrder({
        movieId: movie.id,
        packId: 'all_in_one_pack',
        telegramUserId: buyerInfo.telegramUserId,
        telegramUsername: buyerInfo.telegramUsername,
        initData: getTelegramInitData(),
        useWallet: true,
      });
      const verifiedOrder = res.order;
      setOrder(verifiedOrder);
      saveOrderToLocalStorage(verifiedOrder);
      setCreditBalance((prev) => Math.max(0, prev - moviePriceNumeric));
      setUtrSuccessMsg(
        verifiedOrder.deliveryStatus === 'delivered'
          ? `Paid ${moviePriceNumeric} Flix Coins (1 FC = ₹1)! Pack dispatched to @${DELIVERY_BOT_HANDLE} DM.`
          : `Paid ${moviePriceNumeric} Flix Coins! Open @${DELIVERY_BOT_HANDLE} to claim your pack.`
      );
    } catch (err: any) {
      setUtrError(err?.message || 'Flix Coin wallet checkout failed.');
    } finally {
      setWalletPaying(false);
    }
  };

  const handleSelectQrOption = async (qrOption: UpiQrOption) => {
    if (!movie || switchingQr || order?.status === 'verified') return;
    setSelectedQrId(qrOption.id);
    setQrHint(null);
    setUtrError(null);
    setSecondsLeft(PAYMENT_TIMER_SECONDS);

    if (qrOption.qrImageUrl) {
      setQrDataUrl(qrOption.qrImageUrl);
    }

    setSwitchingQr(true);
    try {
      const res = await api.createUpiOrder({
        movieId: movie.id,
        qrId: qrOption.id,
        packId: 'all_in_one_pack',
        telegramUserId: buyerInfo.telegramUserId,
        telegramUsername: buyerInfo.telegramUsername,
        initData: getTelegramInitData(),
        useWallet: false,
      });
      setOrder(res.order);
      saveOrderToLocalStorage(res.order);
      await renderQrFromOrder(res.order, qrOption);
    } catch (err: any) {
      setUtrError(cleanUserText(err.message, t.utrNotFoundError));
    } finally {
      setSwitchingQr(false);
    }
  };

  const handleCopyVpa = () => {
    if (order?.upiVpa) {
      navigator.clipboard.writeText(order.upiVpa);
      setCopiedVpa(true);
      setTimeout(() => setCopiedVpa(false), 2000);
    }
  };

  const handleCopyAmount = () => {
    if (order?.payableAmount) {
      navigator.clipboard.writeText(order.payableAmount.toFixed(2));
      setCopiedAmount(true);
      setTimeout(() => setCopiedAmount(false), 2000);
    }
  };

  const handleCopySupportMessage = () => {
    if (!supportPrefilledMessage) return;
    navigator.clipboard.writeText(supportPrefilledMessage);
    setCopiedSupportMsg(true);
    setTimeout(() => setCopiedSupportMsg(false), 2500);
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl || !order) return;
    try {
      const link = document.createElement('a');
      link.href = qrDataUrl;
      link.download = `FlixVault-${order.orderId}-QR.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setQrHint(t.qrDownloadedHint);
      setTimeout(() => setQrHint(null), 5000);
    } catch {
      setQrHint(t.qrDownloadErrorHint);
      setTimeout(() => setQrHint(null), 5000);
    }
  };

  const handleVerifyUtrSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order || verifyingUtr) return;

    const cleanedUtr = utrInput.replace(/\D/g, '').trim();
    setUtrError(null);
    setUtrSuccessMsg(null);

    if (!/^\d{12}$/.test(cleanedUtr)) {
      setUtrError(t.invalidUtrError);
      return;
    }

    setVerifyingUtr(true);
    try {
      const response: any = await api.verifyOrderUtr(
        order.orderId,
        cleanedUtr,
        buyerInfo.telegramUserId
      );

      if (response.verified && response.order) {
        const nextDeliveryStatus = response.deliveryStatus || response.order.deliveryStatus;
        const verifiedOrder: UpiPaymentOrder = {
          ...order,
          ...response.order,
          status: 'verified',
          deliveryStatus: nextDeliveryStatus,
          claimDeepLink: response.claimDeepLink || response.order.claimDeepLink,
          telegramInviteLink: response.telegramInviteLink || response.order.telegramInviteLink,
        };
        setOrder(verifiedOrder);
        saveOrderToLocalStorage(verifiedOrder);
        setUtrSuccessMsg(
          cleanUserText(
            response.message,
            nextDeliveryStatus === 'delivered'
              ? 'Payment verified! All-in-one pack dispatched to your Telegram DM.'
              : `Payment verified! Open @${DELIVERY_BOT_HANDLE} to claim your pack.`
          )
        );
      } else {
        setUtrError(cleanUserText(response.message, t.utrNotFoundError));
      }
    } catch (err: any) {
      setUtrError(cleanUserText(err.message, t.utrNotFoundError));
    } finally {
      setVerifyingUtr(false);
    }
  };

  const handleRedeliverToDm = async () => {
    if (!order || redelivering) return;
    setRedelivering(true);
    setUtrError(null);
    try {
      const res = await api.requestRedelivery(order.orderId);
      setOrder((prev) => {
        if (!prev) return prev;
        const updated = {
          ...prev,
          deliveryStatus: (res.deliveryStatus as any) || prev.deliveryStatus,
          claimDeepLink: res.claimUrl || prev.claimDeepLink,
        };
        saveOrderToLocalStorage(updated);
        return updated;
      });
      if (res.message) setUtrSuccessMsg(res.message);
    } catch (err: any) {
      setUtrError(err.message || 'Could not trigger DM redelivery.');
    } finally {
      setRedelivering(false);
    }
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order || feedbackSubmitting || feedbackSubmitted) return;
    setFeedbackSubmitting(true);
    try {
      await api.submitOrderFeedback(order.orderId, {
        printRating,
        audioOk,
        note: feedbackNote.trim(),
      });
      setFeedbackSubmitted(true);
    } catch {
      // Ignore
    } finally {
      setFeedbackSubmitting(false);
    }
  };

  const activeQrLabel =
    qrOptions.find((q, idx) => q.id === selectedQrId)?.label ||
    formatQrLabel(qrOptions[0] || DEFAULT_QR_OPTIONS[0], 0);

  const botClaimUrl =
    order?.claimDeepLink ||
    `https://t.me/${DELIVERY_BOT_HANDLE}?start=claim_${order?.orderId || ''}`;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div
        className="relative w-full max-w-lg bg-[#0e0a19] border-t sm:border border-purple-900/70 rounded-t-3xl sm:rounded-3xl p-5 sm:p-7 shadow-2xl shadow-purple-950/90 text-left max-h-[92vh] overflow-y-auto"
        role="dialog"
        aria-modal="true"
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-2 text-zinc-400 hover:text-white rounded-full bg-zinc-900/70 hover:bg-zinc-800 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header */}
        <div className="flex items-center gap-2.5 mb-3">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-purple-600 to-violet-800 flex items-center justify-center shadow-md text-white">
            <QrCode className="w-4 h-4" />
          </div>
          <div>
            <span className="text-[10px] uppercase font-mono tracking-wider text-purple-400 font-semibold block">
              {t.checkoutBadge} · Bot DM Auto-Delivery
            </span>
            <h2 className="text-lg sm:text-xl font-bold text-white font-['Outfit']">
              {order?.status === 'verified' ? t.purchaseComplete : t.payAndVerify}
            </h2>
          </div>
        </div>

        {/* All-in-One Pack Summary Banner */}
        <div className="mb-3 px-3 py-2 rounded-xl bg-purple-950/40 border border-purple-700/40 flex items-center gap-2 text-[11px] text-purple-100">
          <Film className="w-4 h-4 text-purple-300 shrink-0" />
          <span>
            <strong>All-in-One Pack:</strong> 480p + 720p + 1080p ({movieLanguages}) delivered directly in{' '}
            <strong>@{DELIVERY_BOT_HANDLE}</strong> DM.
          </span>
        </div>

        {!buyerInfo.telegramUserId && (
          <div className="mb-3 px-3 py-2 rounded-xl bg-amber-950/40 border border-amber-700/40 text-[11px] text-amber-200">
            Browser mode detected: verification ke baad <strong>Open Bot &amp; Claim</strong> se pack DM mein claim karna hoga.
          </div>
        )}

        {/* Quick Actions: Buy Kaise Karein Guide + Support Team */}
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <button
            type="button"
            onClick={() => setShowHowToBuy((prev) => !prev)}
            className="flex-1 min-w-[140px] py-2 px-3 rounded-xl bg-[#160f29] hover:bg-purple-950/70 border border-purple-800/50 text-purple-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5 text-purple-400" />
            <span>{t.howToBuy}</span>
            {showHowToBuy ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          <a
            href={`https://t.me/${SUPPORT_BOT_HANDLE}`}
            target="_blank"
            rel="noopener noreferrer"
            className="py-2 px-3 rounded-xl bg-emerald-950/50 hover:bg-emerald-900/60 border border-emerald-700/50 text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
          >
            <LifeBuoy className="w-3.5 h-3.5" />
            <span>{t.supportTeam}</span>
          </a>
        </div>

        {/* Visual Infographic Guide */}
        {showHowToBuy && (
          <div className="mb-4 rounded-2xl overflow-hidden bg-gradient-to-b from-[#1a1033] via-[#120b24] to-[#0b0716] border border-purple-600/50 shadow-xl">
            {guideImageUrl ? (
              <img
                src={guideImageUrl}
                alt={t.howToBuy}
                className="w-full h-auto object-contain"
              />
            ) : (
              <div className="p-4 space-y-3">
                <div className="text-center space-y-1">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-purple-600/30 border border-purple-400/40 text-purple-200">
                    <Sparkles className="w-3 h-3 text-purple-300" />
                    FlixVault Quick Guide
                  </span>
                  <h3 className="text-sm sm:text-base font-extrabold text-white font-['Outfit']">
                    {t.guideTitle}
                  </h3>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="p-2.5 rounded-xl bg-[#0b0716]/90 border border-purple-700/40 flex flex-col items-center text-center space-y-1">
                    <span className="w-6 h-6 rounded-full bg-purple-600 text-white font-bold text-xs flex items-center justify-center">
                      1
                    </span>
                    <Smartphone className="w-4 h-4 text-purple-300" />
                    <div className="text-[11px] font-bold text-white leading-tight">
                      {t.step1Title}
                    </div>
                    <p className="text-[9.5px] text-zinc-400 leading-snug">
                      {t.step1Desc}
                    </p>
                  </div>

                  <div className="p-2.5 rounded-xl bg-[#0b0716]/90 border border-purple-700/40 flex flex-col items-center text-center space-y-1">
                    <span className="w-6 h-6 rounded-full bg-purple-600 text-white font-bold text-xs flex items-center justify-center">
                      2
                    </span>
                    <ClipboardCheck className="w-4 h-4 text-amber-300" />
                    <div className="text-[11px] font-bold text-white leading-tight">
                      {t.step2Title}
                    </div>
                    <p className="text-[9.5px] text-zinc-400 leading-snug">
                      {t.step2Desc}
                    </p>
                  </div>

                  <div className="p-2.5 rounded-xl bg-[#0b0716]/90 border border-purple-700/40 flex flex-col items-center text-center space-y-1">
                    <span className="w-6 h-6 rounded-full bg-emerald-600 text-white font-bold text-xs flex items-center justify-center">
                      3
                    </span>
                    <Send className="w-4 h-4 text-emerald-300" />
                    <div className="text-[11px] font-bold text-white leading-tight">
                      {t.step3Title}
                    </div>
                    <p className="text-[9.5px] text-zinc-400 leading-snug">
                      {t.step3Desc}
                    </p>
                  </div>
                </div>

                <div className="px-3 py-2 rounded-xl bg-emerald-950/40 border border-emerald-700/40 flex items-center justify-between text-[10.5px]">
                  <span className="text-emerald-200 font-semibold">Auto DM Pack Delivery</span>
                  <span className="text-zinc-400">{t.oneTimeRuleBadge}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {loading && (
          <div className="py-16 text-center space-y-3">
            <Loader2 className="w-8 h-8 text-purple-500 animate-spin mx-auto" />
            <p className="text-xs text-zinc-300 font-mono">
              Generating fixed-amount UPI payment order...
            </p>
          </div>
        )}

        {error && (
          <div className="p-4 rounded-xl bg-rose-950/40 border border-rose-800/60 text-xs text-rose-300 space-y-2 mb-4">
            <div className="flex items-center gap-2 font-semibold text-rose-200">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>Checkout Configuration Error</span>
            </div>
            <p className="leading-relaxed">{error}</p>
            <div className="pt-1">
              <button
                onClick={onClose}
                className="px-3 py-1.5 bg-rose-900/60 hover:bg-rose-800 text-white rounded-lg text-xs cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        )}

        {order && !loading && (
          <div className="space-y-4">
            {order.status === 'verified' && (
              <div className="space-y-3">
                <div className="p-4 rounded-xl bg-gradient-to-br from-emerald-950/60 to-purple-950/40 border-2 border-emerald-600/70 space-y-3">
                  <div className="flex items-center gap-2 text-emerald-300 font-bold text-base">
                    <Check className="w-5 h-5" />
                    <span>{t.purchaseComplete}</span>
                  </div>

                  {utrSuccessMsg && (
                    <p className="text-xs text-emerald-200 bg-emerald-950/60 border border-emerald-800/50 rounded-lg p-2">
                      {utrSuccessMsg}
                    </p>
                  )}

                  <p className="text-xs text-emerald-200/90 leading-relaxed">
                    ₹<strong className="text-white">{Number(order.payableAmount).toFixed(2)}</strong> —{' '}
                    {order.deliveryStatus === 'delivered'
                      ? '480p, 720p & 1080p multi-language files have been sent directly to your Telegram DM.'
                      : `Open @${DELIVERY_BOT_HANDLE} to claim your all-in-one movie pack.`}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <a
                      href={botClaimUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-500 hover:to-emerald-600 text-white font-bold text-xs sm:text-sm shadow-lg shadow-emerald-950 transition-all flex items-center justify-center gap-2"
                    >
                      <Send className="w-4 h-4" />
                      <span>
                        {order.deliveryStatus === 'delivered' ? 'Open Bot DM' : 'Open Bot & Claim'}
                      </span>
                      <ExternalLink className="w-4 h-4" />
                    </a>

                    <button
                      type="button"
                      disabled={redelivering}
                      onClick={handleRedeliverToDm}
                      className="py-3 px-3 rounded-xl bg-[#160f29] hover:bg-purple-950/80 border border-purple-700/60 text-purple-200 font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${redelivering ? 'animate-spin' : ''}`} />
                      <span>{redelivering ? 'Sending...' : 'Re-send Pack to DM'}</span>
                    </button>
                  </div>
                </div>

                <form
                  onSubmit={handleSubmitFeedback}
                  className="p-3.5 rounded-xl bg-[#130d22] border border-purple-800/50 space-y-2.5 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white">Quick Print Rating</span>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setPrintRating(star)}
                          className="p-0.5 cursor-pointer"
                        >
                          <Star
                            className={`w-4 h-4 ${
                              star <= printRating
                                ? 'text-amber-400 fill-amber-400'
                                : 'text-zinc-600'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={audioOk}
                      onChange={(e) => setAudioOk(e.target.checked)}
                    />
                    <span>Audio &amp; subtitles are clear</span>
                  </label>

                  {!feedbackSubmitted ? (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={feedbackNote}
                        onChange={(e) => setFeedbackNote(e.target.value)}
                        placeholder="Optional 1-line note..."
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-black/50 border border-purple-900/60 text-white"
                      />
                      <button
                        type="submit"
                        disabled={feedbackSubmitting}
                        className="px-3 py-1.5 rounded-lg bg-purple-600 text-white font-semibold cursor-pointer"
                      >
                        {feedbackSubmitting ? '...' : 'Send'}
                      </button>
                    </div>
                  ) : (
                    <p className="text-emerald-300 font-medium">Thanks for rating this pack!</p>
                  )}
                </form>
              </div>
            )}

            {order.status !== 'verified' && (
              <>
                <div className="p-3 rounded-xl bg-[#130d22] border border-purple-950/60 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 pr-1">
                    <div className="font-bold text-white truncate font-['Outfit'] text-sm">
                      {order.movieTitle}
                    </div>
                    <div className="text-[10px] text-zinc-400 font-mono">
                      Order ID: <span className="text-purple-300 font-semibold">{order.orderId}</span>
                      {buyerInfo.telegramUserId ? ` · TG #${buyerInfo.telegramUserId}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div
                      className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] font-bold flex items-center gap-1 ${
                        isTimerExpired
                          ? 'bg-rose-950/70 border-rose-800/60 text-rose-300'
                          : 'bg-purple-950/70 border-purple-700/60 text-purple-200'
                      }`}
                    >
                      <Timer className="w-3.5 h-3.5" />
                      <span>{formatCountdown(secondsLeft)}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-zinc-500 block uppercase font-mono">Status</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-amber-950/60 border border-amber-800/50 text-amber-300 font-semibold">
                        {isTimerExpired ? t.statusExpired : t.statusEnterUtr}
                      </span>
                    </div>
                  </div>
                </div>

                {canPayWithFlixCoins && (
                  <button
                    type="button"
                    disabled={walletPaying}
                    onClick={handlePayWithFlixCoins}
                    className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 text-white font-bold text-xs sm:text-sm shadow-lg shadow-purple-950/70 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Wallet className="w-4 h-4" />
                    <span>
                      {walletPaying
                        ? 'Dispatching Pack...'
                        : `Pay ${moviePriceNumeric} Flix Coins (Balance: ${creditBalance} FC)`}
                    </span>
                  </button>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-purple-300">
                      {t.selectQrOption}
                    </span>
                    <span className="text-[10px] text-purple-300/80">{t.anyUpiHint}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {qrOptions.map((qr, idx) => {
                      const isSelected = qr.id === selectedQrId;
                      return (
                        <button
                          key={qr.id}
                          type="button"
                          disabled={switchingQr}
                          onClick={() => handleSelectQrOption(qr)}
                          className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer truncate ${
                            isSelected
                              ? 'bg-purple-600/30 border-purple-400 text-white shadow-sm shadow-purple-900'
                              : 'bg-[#130d22] border-purple-950/80 text-zinc-400 hover:text-white hover:border-purple-800'
                          }`}
                        >
                          {formatQrLabel(qr, idx)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-gradient-to-b from-[#160f29] to-[#0c0816] border border-purple-900/50 flex flex-col items-center text-center relative">
                  {switchingQr && (
                    <div className="absolute inset-0 z-10 rounded-2xl bg-black/70 backdrop-blur-xs flex items-center justify-center">
                      <Loader2 className="w-6 h-6 text-purple-400 animate-spin" />
                    </div>
                  )}

                  {qrDataUrl && (
                    <div className="p-4 bg-white rounded-2xl shadow-xl shadow-purple-950/80 mb-3 border border-purple-300/40 flex flex-col items-center">
                      <img
                        src={qrDataUrl}
                        alt={`${activeQrLabel} for ${order.movieTitle}`}
                        className="w-48 h-48 sm:w-52 sm:h-52 object-contain"
                      />
                      <div className="text-[10px] text-zinc-700 font-semibold font-mono text-center mt-1">
                        {activeQrLabel} · {t.scanWithAnyUpi}
                      </div>
                    </div>
                  )}

                  <div className="space-y-0.5 mb-2">
                    <span className="text-[11px] text-zinc-400 block font-medium">
                      {t.fixedAmountToPay}
                    </span>
                    <div className="flex items-center justify-center gap-2">
                      <span className="text-3xl sm:text-4xl font-extrabold text-white font-['Outfit'] tabular-nums tracking-tight">
                        ₹{Number(order.payableAmount).toFixed(2)}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyAmount}
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-white bg-[#1f1538] hover:bg-purple-950 transition-colors cursor-pointer"
                      >
                        {copiedAmount ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 p-2 rounded-lg bg-[#0e0919] border border-purple-950/70 text-xs text-zinc-300 mb-3">
                    <span className="text-zinc-500 font-mono text-[11px]">{t.upiVpaLabel}</span>
                    <span className="font-mono text-purple-300 font-semibold">{order.upiVpa}</span>
                    <button
                      type="button"
                      onClick={handleCopyVpa}
                      className="p-1 rounded text-zinc-400 hover:text-white transition-colors cursor-pointer"
                    >
                      {copiedVpa ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  <div className="w-full">
                    <button
                      type="button"
                      onClick={handleDownloadQr}
                      className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-gradient-to-r from-purple-600 to-violet-700 hover:from-purple-500 hover:to-violet-600 text-white font-bold text-xs sm:text-sm shadow-md shadow-purple-950 transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98]"
                    >
                      <Download className="w-4 h-4" />
                      <span>{t.downloadQr}</span>
                    </button>
                  </div>

                  {qrHint && (
                    <div className="w-full mt-2 p-2.5 rounded-lg bg-emerald-950/50 border border-emerald-800/60 text-[11px] text-emerald-200 text-left leading-relaxed">
                      {qrHint}
                    </div>
                  )}
                </div>

                <form
                  onSubmit={handleVerifyUtrSubmit}
                  className="p-4 rounded-2xl bg-[#130d22] border border-purple-800/50 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="manual-utr-input"
                      className="text-xs font-bold text-white flex items-center gap-1.5"
                    >
                      <KeyRound className="w-4 h-4 text-purple-400" />
                      <span>{t.enterUtrLabel}</span>
                    </label>
                    <span className="text-[10px] font-mono text-purple-300">{t.oneTimeUse}</span>
                  </div>

                  <input
                    id="manual-utr-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={16}
                    value={utrInput}
                    onChange={(e) => {
                      setUtrInput(e.target.value.replace(/\D/g, ''));
                      if (utrError) setUtrError(null);
                    }}
                    placeholder={t.utrPlaceholder}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b0714] border border-purple-900/80 focus:border-purple-400 focus:outline-none text-white font-mono text-sm tracking-wider"
                  />

                  {utrError && (
                    <div className="p-2.5 rounded-lg bg-rose-950/60 border border-rose-800/70 text-xs text-rose-200 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      <span>{utrError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={verifyingUtr}
                    className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-500 hover:to-teal-600 disabled:opacity-50 text-white font-bold text-xs sm:text-sm shadow-lg shadow-emerald-950/60 transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {verifyingUtr ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{t.verifyingUtr}</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4" />
                        <span>Verify &amp; Deliver Pack in DM</span>
                      </>
                    )}
                  </button>

                  <div className="p-2.5 rounded-xl bg-[#0c0817] border border-purple-950/70 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                        Pre-filled Support Message
                      </span>
                      <button
                        type="button"
                        onClick={handleCopySupportMessage}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-600/25 hover:bg-purple-600/40 text-purple-200 border border-purple-500/40 text-[10px] font-semibold cursor-pointer transition-colors"
                      >
                        {copiedSupportMsg ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy Details</span>
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="text-[10px] font-mono text-zinc-300 whitespace-pre-wrap leading-relaxed bg-black/40 p-2 rounded-lg border border-purple-950/50">
                      {supportPrefilledMessage}
                    </pre>
                  </div>

                  <p className="text-[10px] text-zinc-400 leading-relaxed">
                    {t.utrFooterNote}
                  </p>
                </form>

                <div className="rounded-xl border border-purple-950/60 bg-[#100b1e] overflow-hidden text-xs">
                  <button
                    type="button"
                    onClick={() => setShowDiagnostics((prev) => !prev)}
                    className="w-full p-3 flex items-center justify-between text-zinc-300 hover:text-white transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2 text-[11px] font-mono text-purple-300">
                      <Code2 className="w-3.5 h-3.5" />
                      <span>UPI Payment Diagnostics</span>
                    </div>
                    {showDiagnostics ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>

                  {showDiagnostics && (
                    <div className="p-3 pt-0 border-t border-purple-950/40 space-y-2.5 text-[11px]">
                      <div className="p-2 rounded bg-black/60 border border-purple-950 text-zinc-300 font-mono text-[10px] break-all">
                        {order.upiPaymentUri}
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
