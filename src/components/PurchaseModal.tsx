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
} from 'lucide-react';
import QRCode from 'qrcode';
import { Movie, UpiPaymentOrder, UserOrderRecord, UpiQrOption } from '../types';
import { api } from '../services/api';
import { AppLanguage, TRANSLATIONS } from '../i18n/translations';

interface PurchaseModalProps {
  movie: Movie | null;
  onClose: () => void;
  language?: AppLanguage;
}

const RECOVERY_STORAGE_KEY = 'flixvault_my_orders';
const PAYMENT_TIMER_SECONDS = 10 * 60;

const DEFAULT_QR_OPTIONS: UpiQrOption[] = [
  { id: 'qr-1', label: 'Payment QR 1', upiVpa: '', payeeName: 'FlixVault Cinema', enabled: true },
  { id: 'qr-2', label: 'Payment QR 2', upiVpa: '', payeeName: 'FlixVault Cinema', enabled: true },
];

function sanitizeQrOptions(options: UpiQrOption[] | undefined): UpiQrOption[] {
  if (!Array.isArray(options) || options.length === 0) return DEFAULT_QR_OPTIONS;
  const filtered = options
    .filter((q) => {
      if (!q || q.enabled === false) return false;
      const combined = `${q.id || ''} ${q.label || ''}`.toLowerCase();
      if (combined.includes('qr-3') || combined.includes('qr 3') || combined.includes('bharatpe') || combined.includes('bhim')) {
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
    return `Payment QR ${idx + 1}`;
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
  const [selectedQrId, setSelectedQrId] = useState<string>('qr-1');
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

  const [secondsLeft, setSecondsLeft] = useState<number>(PAYMENT_TIMER_SECONDS);
  const [utrInput, setUtrInput] = useState('');
  const [verifyingUtr, setVerifyingUtr] = useState(false);
  const [utrError, setUtrError] = useState<string | null>(null);
  const [utrSuccessMsg, setUtrSuccessMsg] = useState<string | null>(null);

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
        setSecondsLeft(PAYMENT_TIMER_SECONDS);
        return;
      }

      setLoading(true);
      setError(null);
      setUtrInput('');
      setUtrError(null);
      setUtrSuccessMsg(null);
      setSecondsLeft(PAYMENT_TIMER_SECONDS);

      try {
        let initialQrId: string | undefined;
        try {
          const settingsRes: any = await api.getPublicSettings();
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

        const res = await api.createUpiOrder(movie.id, initialQrId);
        if (!isMounted) return;

        const createdOrder = res.order;
        const resolvedOptions = sanitizeQrOptions(createdOrder.qrOptions);

        setQrOptions(resolvedOptions);
        const activeId =
          createdOrder.selectedQrId && resolvedOptions.some((q) => q.id === createdOrder.selectedQrId)
            ? createdOrder.selectedQrId
            : resolvedOptions[0]?.id || 'qr-1';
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
  }, [movie]);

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
      `Hello Support (@Premium_MembershipXBot),`,
      `Order ID: ${order.orderId}`,
      `Movie: ${order.movieTitle}`,
      `Amount: ₹${Number(order.payableAmount || 0).toFixed(2)}`,
      `UTR: ${utrInput.trim() || 'Not entered yet'}`,
    ].join('\n');
  }, [order, utrInput]);

  if (!movie) return null;

  const isTimerExpired = order?.status === 'expired' || secondsLeft <= 0;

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
      const res = await api.createUpiOrder(movie.id, qrOption.id);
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
      const response = await api.verifyOrderUtr(order.orderId, cleanedUtr);

      if (response.verified && response.order) {
        const verifiedOrder: UpiPaymentOrder = {
          ...order,
          ...response.order,
          status: 'verified',
          telegramInviteLink: response.telegramInviteLink || response.order.telegramInviteLink,
        };
        setOrder(verifiedOrder);
        saveOrderToLocalStorage(verifiedOrder);
        setUtrSuccessMsg(cleanUserText(response.message, t.verifiedSuccessMsg));
      } else {
        setUtrError(cleanUserText(response.message, t.utrNotFoundError));
      }
    } catch (err: any) {
      setUtrError(cleanUserText(err.message, t.utrNotFoundError));
    } finally {
      setVerifyingUtr(false);
    }
  };

  const activeQrLabel =
    qrOptions.find((q, idx) => q.id === selectedQrId)?.label ||
    formatQrLabel(qrOptions[0] || DEFAULT_QR_OPTIONS[0], 0);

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
              {t.checkoutBadge}
            </span>
            <h2 className="text-lg sm:text-xl font-bold text-white font-['Outfit']">
              {order?.status === 'verified' ? t.purchaseComplete : t.payAndVerify}
            </h2>
          </div>
        </div>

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
            href="https://t.me/Premium_MembershipXBot"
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
                  <span className="text-emerald-200 font-semibold">{t.instantLinkBadge}</span>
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
            {/* VERIFIED STATE */}
            {order.status === 'verified' && order.telegramInviteLink && (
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
                  ₹<strong className="text-white">{Number(order.payableAmount).toFixed(2)}</strong> — {t.verifiedSuccessMsg}
                </p>

                <a
                  href={order.telegramInviteLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-500 hover:to-emerald-600 text-white font-bold text-sm shadow-lg shadow-emerald-950 transition-all flex items-center justify-center gap-2"
                >
                  <Send className="w-4 h-4" />
                  <span>{t.joinTelegramChannel}</span>
                  <ExternalLink className="w-4 h-4" />
                </a>

                <p className="text-[10px] text-emerald-300/70 text-center">
                  {t.oneTimeLinkWarning}
                </p>
              </div>
            )}

            {/* PENDING / AWAITING UTR STATE */}
            {order.status !== 'verified' && (
              <>
                <div className="p-3 rounded-xl bg-[#130d22] border border-purple-950/60 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 pr-1">
                    <div className="font-bold text-white truncate font-['Outfit'] text-sm">
                      {order.movieTitle}
                    </div>
                    <div className="text-[10px] text-zinc-400 font-mono">
                      Order ID: <span className="text-purple-300 font-semibold">{order.orderId}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div
                      className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] font-bold flex items-center gap-1 ${
                        isTimerExpired
                          ? 'bg-rose-950/70 border-rose-800/60 text-rose-300'
                          : 'bg-purple-950/70 border-purple-700/60 text-purple-200'
                      }`}
                      title="QR payment window timer"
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

                {/* QR Option Selector (2 QRs) */}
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

                {/* QR & Fixed Amount Card */}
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

                {/* Manual 12-Digit UTR Submission Form */}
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
                        <span>{t.verifyAndGetLink}</span>
                      </>
                    )}
                  </button>

                  {/* Pre-filled Support Message Helper */}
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

                {/* Diagnostics */}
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

            {order.status === 'verified' && !order.telegramInviteLink && (
              <div className="p-4 rounded-xl bg-purple-950/40 border border-purple-800/60 text-center space-y-2">
                <Check className="w-8 h-8 text-emerald-400 mx-auto" />
                <p className="text-sm font-semibold text-white">{t.purchaseComplete}</p>
                <p className="text-xs text-zinc-400">
                  Your Telegram link is being generated. Please wait a moment or refresh the page.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
