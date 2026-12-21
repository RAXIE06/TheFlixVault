import React, { useState, useEffect, useMemo } from 'react';
import {
  Film,
  Plus,
  Edit2,
  Trash2,
  ArrowLeft,
  ShieldAlert,
  Star,
  Sliders,
  Send,
  QrCode,
  Smartphone,
  ExternalLink,
  CheckCircle2,
  Clock,
  RefreshCw,
  Mail,
  Zap,
  AlertTriangle,
  LogOut,
  BarChart3,
  Megaphone,
  Save,
  Copy,
  Check,
  Flag,
  Search,
  X,
  KeyRound,
} from 'lucide-react';
import {
  Movie,
  TelegramConfig,
  UpiPaymentOrder,
  UpiConfig,
  UpiQrOption,
  PaymentVerificationScanResponse,
} from '../../types';
import { MoviePosterArt } from '../MoviePosterArt';
import { MovieEditModal } from './MovieEditModal';
import { DeleteConfirmModal } from './DeleteConfirmModal';
import { MobilePreviewModal } from './MobilePreviewModal';
import { TelegramConfigSection } from './TelegramConfigSection';
import { GmailVerificationSection } from './GmailVerificationSection';
import { AdminAnalyticsTab } from './AdminAnalyticsTab';
import { api } from '../../services/api';

interface AdminDashboardProps {
  movies: Movie[];
  onAddMovie: (movie: Movie) => void;
  onUpdateMovie: (movie: Movie) => void;
  onDeleteMovie: (movieId: string) => void;
  onSetFeatured: (movieId: string) => void;
  onToggleEnabled: (movieId: string) => void;
  telegramConfig: TelegramConfig;
  onUpdateTelegramConfig: (updated: Partial<TelegramConfig>) => void;
  currentAnnouncement?: string;
  onAnnouncementSaved?: (text: string, enabled: boolean) => void;
  onExit: () => void;
  onLogout?: () => void;
}

const DEFAULT_QR_DRAFTS: UpiQrOption[] = [
  { id: 'slice', label: 'Slice QR', upiVpa: '', payeeName: 'FlixVault Cinema', qrImageUrl: '', enabled: true },
  { id: 'fampay', label: 'FamPay QR', upiVpa: '', payeeName: 'FlixVault Cinema', qrImageUrl: '', enabled: true },
];

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  movies,
  onAddMovie,
  onUpdateMovie,
  onDeleteMovie,
  onSetFeatured,
  onToggleEnabled,
  telegramConfig,
  onUpdateTelegramConfig,
  currentAnnouncement,
  onAnnouncementSaved,
  onExit,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<
    'analytics' | 'movies' | 'storefront' | 'upi' | 'telegram' | 'gmail'
  >('movies');

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingMovie, setEditingMovie] = useState<Movie | null>(null);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [movieToDelete, setMovieToDelete] = useState<Movie | null>(null);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewMovie, setPreviewMovie] = useState<Movie | null>(null);
  const [notification, setNotification] = useState<string | null>(null);

  const [upiOrders, setUpiOrders] = useState<UpiPaymentOrder[]>([]);
  const [orderSearchQuery, setOrderSearchQuery] = useState('');
  const [upiConfig, setUpiConfig] = useState<UpiConfig>({
    upiVpa: 'flixvault@upi',
    payeeName: 'FlixVault Cinema',
    qrOptions: DEFAULT_QR_DRAFTS,
  });
  const [upiVpaDraft, setUpiVpaDraft] = useState('');
  const [upiPayeeDraft, setUpiPayeeDraft] = useState('');
  const [qrDrafts, setQrDrafts] = useState<UpiQrOption[]>(DEFAULT_QR_DRAFTS);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [overrideBusyId, setOverrideBusyId] = useState<string | null>(null);

  const [announcementDraft, setAnnouncementDraft] = useState(currentAnnouncement || '');
  const [announcementEnabledDraft, setAnnouncementEnabledDraft] = useState(true);
  const [announcementSaving, setAnnouncementSaving] = useState(false);

  const activeEnabledCount = movies.filter((m) => m.isEnabled !== false).length;
  const currentFeaturedMovie =
    movies.find((m) => m.isFeatured && m.isEnabled !== false) ||
    movies.find((m) => m.isEnabled !== false);

  const [dbStatus, setDbStatus] = useState<any>(null);

  useEffect(() => {
    loadDbStatus();
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/settings/announcement');
        if (!res.ok) return;
        const data = await res.json();
        setAnnouncementDraft(data.text || '');
        setAnnouncementEnabledDraft(data.enabled !== false);
      } catch {
        // Ignore
      }
    })();
  }, []);

  const filteredUpiOrders = useMemo(() => {
    const q = orderSearchQuery.trim().toLowerCase();
    if (!q) return upiOrders;

    return upiOrders.filter((order: any) => {
      const fields = [
        order.orderId,
        order.telegramUserId,
        order.userUtr,
        order.matchedUtr,
        order.maskedUtr,
        order.fampayTxnId,
        order.movieTitle,
        order.status,
        order.deliveryStatus,
      ];
      return fields.some((val) => String(val || '').toLowerCase().includes(q));
    });
  }, [upiOrders, orderSearchQuery]);

  const handleCopyText = (key: string, value?: string) => {
    if (!value) return;
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
  };

  const handleSaveAnnouncement = async () => {
    setAnnouncementSaving(true);
    try {
      const res = await fetch('/api/admin/settings/announcement', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          text: announcementDraft,
          enabled: announcementEnabledDraft,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Save failed');

      setNotification('Announcement updated! Refresh storefront to verify.');
      if (onAnnouncementSaved) {
        onAnnouncementSaved(announcementDraft, announcementEnabledDraft);
      }
    } catch (err: any) {
      setNotification(`Failed to save announcement: ${err.message}`);
    } finally {
      setAnnouncementSaving(false);
    }
  };

  const loadDbStatus = async () => {
    try {
      const res = await api.getDbStatus();
      setDbStatus(res.dbStatus);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    if (activeTab === 'upi') {
      loadUpiData();
    }
  }, [activeTab]);

  const loadUpiData = async () => {
    setLoadingOrders(true);
    try {
      const [ordersRes, configRes] = await Promise.all([
        api.getAdminOrders(),
        api.getUpiConfig(),
      ]);
      setUpiOrders(ordersRes.orders || []);
      const cfg = configRes.upiConfig || { upiVpa: 'flixvault@upi', payeeName: 'FlixVault Cinema' };
      setUpiConfig(cfg);
      setUpiVpaDraft(cfg.upiVpa || '');
      setUpiPayeeDraft(cfg.payeeName || 'FlixVault Cinema');

      const mergedQrs = DEFAULT_QR_DRAFTS.map((def, idx) => {
        const found = Array.isArray(cfg.qrOptions)
          ? cfg.qrOptions.find((item) => item.id === def.id) || cfg.qrOptions[idx]
          : undefined;
        return {
          ...def,
          ...(found || {}),
          id: def.id,
          label: def.label,
          upiVpa: found?.upiVpa || cfg.upiVpa || '',
          payeeName: found?.payeeName || cfg.payeeName || 'FlixVault Cinema',
          qrImageUrl: found?.qrImageUrl || '',
          enabled: found?.enabled !== false,
        };
      });
      setQrDrafts(mergedQrs);
    } catch (err) {
      console.error('Failed to load UPI orders/config:', err);
    } finally {
      setLoadingOrders(false);
    }
  };

  const handleQrDraftChange = (index: number, field: keyof UpiQrOption, value: string | boolean) => {
    setQrDrafts((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item))
    );
  };

  const handleSaveUpiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const normalizedQrs = qrDrafts.slice(0, 2).map((q, idx) => ({
        id: idx === 0 ? 'slice' : 'fampay',
        label: idx === 0 ? 'Slice QR' : 'FamPay QR',
        upiVpa: (q.upiVpa || upiVpaDraft).trim(),
        payeeName: (q.payeeName || upiPayeeDraft || 'FlixVault Cinema').trim(),
        qrImageUrl: (q.qrImageUrl || '').trim(),
        enabled: q.enabled !== false,
      }));

      const res = await api.updateUpiConfig({
        upiVpa: upiVpaDraft.trim(),
        payeeName: upiPayeeDraft.trim(),
        qrOptions: normalizedQrs,
      });
      setUpiConfig(res.upiConfig);
      setNotification('Slice & FamPay QR settings updated on server.');
    } catch (err: any) {
      setNotification(`Failed to update UPI settings: ${err.message}`);
    }
  };

  const [verifyingPayments, setVerifyingPayments] = useState(false);
  const [verificationSummary, setVerificationSummary] =
    useState<PaymentVerificationScanResponse | null>(null);

  const handleVerifyPayments = async () => {
    setVerifyingPayments(true);
    try {
      const res = await api.verifyPayments(25);
      setVerificationSummary(res);
      await loadUpiData();
      if (res.ordersVerifiedCount > 0) {
        setNotification(`Verified ${res.ordersVerifiedCount} UTR payment(s) & dispatched DM packs.`);
      } else if (res.ordersNeedsReviewCount > 0) {
        setNotification(`${res.ordersNeedsReviewCount} order(s) flagged for admin review.`);
      } else if (res.duplicatesRejectedCount > 0) {
        setNotification(`Rejected ${res.duplicatesRejectedCount} duplicate UTR transaction(s).`);
      } else {
        setNotification(`UTR scan complete: ${res.scannedEmailsCount} email(s) inspected, no new matches.`);
      }
    } catch (err: any) {
      setNotification(`Verification error: ${err.message || 'Failed to verify payments'}`);
    } finally {
      setVerifyingPayments(false);
    }
  };

  const handleManualVerifyAndDeliver = async (orderId: string) => {
    setOverrideBusyId(orderId);
    try {
      const res: any = await api.manualVerifyAndDeliverOrder(orderId, 'Admin one-click DM delivery');
      await loadUpiData();
      setNotification(
        `Order ${orderId} verified — DM status: ${res?.order?.deliveryStatus || 'delivered'}.`
      );
    } catch (err: any) {
      setNotification(`Override failed: ${err.message}`);
    } finally {
      setOverrideBusyId(null);
    }
  };

  const handleResolveOrderReview = async (orderId: string, action: 'approve' | 'reject') => {
    setOverrideBusyId(orderId);
    try {
      await api.resolveOrderReview(orderId, action, 'Admin flag queue action');
      await loadUpiData();
      setNotification(`Order ${orderId} ${action === 'approve' ? 'approved & queued for DM' : 'rejected'}.`);
    } catch (err: any) {
      setNotification(`Action failed: ${err.message}`);
    } finally {
      setOverrideBusyId(null);
    }
  };

  const handleOpenAdd = () => {
    setEditingMovie(null);
    setEditModalOpen(true);
  };

  const handleOpenEdit = (movie: Movie) => {
    setEditingMovie(movie);
    setEditModalOpen(true);
  };

  const handleOpenDelete = (movie: Movie) => {
    setMovieToDelete(movie);
    setDeleteModalOpen(true);
  };

  const handleConfirmDelete = () => {
    if (movieToDelete) {
      onDeleteMovie(movieToDelete.id);
      setNotification(`"${movieToDelete.title}" was removed from the catalog.`);
      setDeleteModalOpen(false);
      setMovieToDelete(null);
    }
  };

  const handleOpenPreview = (movie: Movie) => {
    setPreviewMovie(movie);
    setPreviewModalOpen(true);
  };

  const handleSaveMovie = (savedMovie: Movie) => {
    if (editingMovie) {
      onUpdateMovie(savedMovie);
      setNotification(`Updated "${savedMovie.title}" (FLX code private & DM pack synced).`);
    } else {
      onAddMovie(savedMovie);
      setNotification(`Published "${savedMovie.title}" to the catalog!`);
    }
  };

  return (
    <div className="min-h-screen bg-[#07060b] text-zinc-100 flex flex-col font-['Plus_Jakarta_Sans']">
      <header className="sticky top-0 z-30 bg-[#0d0917]/95 backdrop-blur-md border-b border-purple-950/60 px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={onExit}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-purple-950/50 transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Storefront</span>
          </button>

          <div className="h-4 w-px bg-purple-950" />

          <div className="flex items-center gap-2">
            <span className="text-lg font-bold text-white font-['Outfit']">
              Flix<span className="text-purple-400">Vault</span>
            </span>
            <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase tracking-wider bg-purple-950/90 border border-purple-800/40 text-purple-300 font-semibold">
              Admin Portal
            </span>
            {dbStatus?.connected ? (
              <span className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-950/80 border border-emerald-800/50 text-emerald-400 font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                MongoDB Atlas Active
              </span>
            ) : (
              <span className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-mono bg-amber-950/80 border border-amber-800/50 text-amber-300 font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                Resilient Fallback Mode
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5">
          <button
            onClick={onExit}
            className="px-3 sm:px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-gradient-to-r from-purple-600 to-violet-700 hover:from-purple-500 hover:to-violet-600 text-white transition-all shadow-md shadow-purple-950 flex items-center gap-1.5 cursor-pointer"
          >
            <span>View Storefront</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>

          {onLogout && (
            <button
              onClick={onLogout}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-zinc-900/90 hover:bg-rose-950/80 border border-zinc-700/60 hover:border-rose-700/80 text-zinc-300 hover:text-rose-200 transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <LogOut className="w-3.5 h-3.5 text-rose-400" />
              <span>Lock &amp; Exit</span>
            </button>
          )}
        </div>
      </header>

      <div className="bg-amber-950/40 border-b border-amber-800/50 px-4 sm:px-8 py-2.5 text-xs text-amber-200 flex items-start sm:items-center gap-2.5 text-left">
        <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
        <div className="flex-1">
          <strong className="font-semibold text-amber-300">Mini App Auto-DM Mode: </strong>
          <span>
            Slice &amp; FamPay QR · 12-digit UTR verification · Admin-only FLX codes · @Premium_MembershipXBot DM pack delivery.
          </span>
        </div>
      </div>

      <main className="flex-1 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 w-full text-left space-y-6">
        {notification && (
          <div className="p-3.5 rounded-xl bg-purple-950/50 border border-purple-700/60 text-xs text-purple-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{notification}</span>
            </div>
            <button
              onClick={() => setNotification(null)}
              className="text-zinc-400 hover:text-white p-1 text-xs cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between border-b border-purple-950/60 pb-4 gap-3">
          <div className="flex items-center gap-1.5 bg-[#120d20] p-1 rounded-xl border border-purple-950/50 overflow-x-auto">
            <button
              onClick={() => setActiveTab('analytics')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'analytics' ? 'bg-purple-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Analytics</span>
            </button>
            <button
              onClick={() => setActiveTab('movies')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'movies' ? 'bg-purple-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              <span>Movie Management ({movies.length})</span>
            </button>
            <button
              onClick={() => setActiveTab('storefront')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'storefront' ? 'bg-purple-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Storefront ({activeEnabledCount} Active)</span>
            </button>
            <button
              onClick={() => setActiveTab('upi')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'upi' ? 'bg-purple-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>UPI &amp; Orders</span>
            </button>
            <button
              onClick={() => setActiveTab('telegram')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'telegram' ? 'bg-purple-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              <span>Telegram Delivery</span>
            </button>
            <button
              onClick={() => setActiveTab('gmail')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'gmail' ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Gmail Verification</span>
            </button>
          </div>

          {activeTab === 'movies' && (
            <button
              onClick={handleOpenAdd}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-violet-700 hover:from-purple-500 hover:to-violet-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-md shadow-purple-950 cursor-pointer self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" />
              <span>Add Movie</span>
            </button>
          )}
        </div>

        {activeTab === 'analytics' && <AdminAnalyticsTab />}

        {activeTab === 'movies' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between text-xs text-zinc-400 gap-2">
              <p>Configure ₹19 all-in-one packs with admin-only FLX codes &amp; DM bundle files.</p>
              <span className="font-mono text-purple-300 shrink-0">
                {activeEnabledCount} of {movies.length} published
              </span>
            </div>

            <div className="space-y-3">
              {movies.map((movie) => {
                const isFeatured = !!movie.isFeatured;
                const isEnabled = movie.isEnabled !== false;
                const bundleCount = Array.isArray(movie.bundleFiles) ? movie.bundleFiles.length : 0;

                return (
                  <div
                    key={movie.id}
                    className={`rounded-2xl p-4 sm:p-5 border transition-all ${
                      isFeatured
                        ? 'bg-purple-950/25 border-purple-600/70'
                        : isEnabled
                        ? 'bg-[#0e0a19] border-purple-950/60 hover:border-purple-800/60'
                        : 'bg-[#090710] border-zinc-900 opacity-60'
                    }`}
                  >
                    <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                      <div className="flex items-center gap-4 min-w-0 flex-1">
                        <div className="w-16 h-20 sm:w-20 sm:h-24 rounded-xl overflow-hidden bg-black shrink-0 border border-purple-900/40">
                          <MoviePosterArt movie={movie} variant="compact" className="w-full h-full object-cover" />
                        </div>

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-bold text-white text-base sm:text-lg font-['Outfit'] truncate">
                              {movie.title}
                            </h3>
                            {isFeatured && (
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-purple-600 text-white flex items-center gap-1">
                                <Star className="w-3 h-3 fill-white" />
                                <span>Hero</span>
                              </span>
                            )}
                            {isEnabled ? (
                              <span className="px-2 py-0.5 rounded text-[10px] font-mono text-emerald-400 bg-emerald-950/60 border border-emerald-800/40">
                                Published
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded text-[10px] font-mono text-zinc-500 bg-zinc-900 border border-zinc-800">
                                Draft
                              </span>
                            )}
                          </div>

                          <div className="text-xs text-zinc-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-medium">
                            <span className="text-purple-300 font-bold tabular-nums">{movie.priceSample}</span>
                            <span>·</span>
                            <span>{movie.year}</span>
                            <span>·</span>
                            <span>{movie.genres.join(', ')}</span>
                            <span>·</span>
                            <span className="font-mono text-zinc-500">{movie.resolution}</span>
                            <span>·</span>
                            <span className="font-mono text-emerald-300">{bundleCount} pack files</span>
                          </div>

                          <p className="text-xs text-zinc-400 line-clamp-1 max-w-xl">{movie.synopsis}</p>

                          {movie.languages && movie.languages.length > 0 && (
                            <div className="text-[11px] text-emerald-300/90 font-mono pt-0.5">
                              Languages: {movie.languages.join(', ')}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400 pt-0.5 font-mono">
                            {movie.deliveryCode && (
                              <button
                                type="button"
                                onClick={() => handleCopyText(`code-${movie.id}`, movie.deliveryCode)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-950/70 border border-purple-700/50 text-emerald-300 cursor-pointer"
                              >
                                <KeyRound className="w-3 h-3" />
                                <span>{movie.deliveryCode}</span>
                                {copiedKey === `code-${movie.id}` ? (
                                  <Check className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            )}
                            <span>Vault: {movie.telegramChannelId || 'None'}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 self-end md:self-auto shrink-0 w-full md:w-auto justify-end border-t md:border-t-0 pt-3 md:pt-0 border-purple-950/40">
                        <button
                          onClick={() => handleOpenPreview(movie)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#140f24] hover:bg-purple-950/60 text-purple-200 border border-purple-900/40 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Smartphone className="w-3.5 h-3.5 text-purple-400" />
                          <span className="hidden sm:inline">Preview</span>
                        </button>

                        <button
                          onClick={() => onToggleEnabled(movie.id)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer border ${
                            isEnabled
                              ? 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800'
                              : 'bg-emerald-950/50 hover:bg-emerald-900/50 text-emerald-300 border-emerald-800/40'
                          }`}
                        >
                          {isEnabled ? 'Hide' : 'Publish'}
                        </button>

                        {!isFeatured && isEnabled && (
                          <button
                            onClick={() => {
                              onSetFeatured(movie.id);
                              setNotification(`"${movie.title}" is now the Primary Featured Hero!`);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-purple-950/80 hover:bg-purple-900 text-purple-200 border border-purple-800/60 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Star className="w-3.5 h-3.5 text-purple-400" />
                            <span>Set Hero</span>
                          </button>
                        )}

                        <button
                          onClick={() => handleOpenEdit(movie)}
                          className="p-2 text-zinc-400 hover:text-purple-300 hover:bg-purple-950/50 rounded-lg cursor-pointer"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>

                        <button
                          onClick={() => handleOpenDelete(movie)}
                          className="p-2 text-zinc-400 hover:text-rose-400 hover:bg-rose-950/40 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'storefront' && (
          <div className="space-y-6">
            <div className="p-5 sm:p-6 rounded-2xl bg-[#0e0a19] border border-purple-950/60 shadow-lg space-y-4">
              <div className="flex items-center gap-2 border-b border-purple-950/50 pb-3">
                <Megaphone className="w-4 h-4 text-purple-400" />
                <h3 className="font-bold text-white text-base font-['Outfit']">
                  Announcement Bar
                </h3>
                <span className="ml-auto text-[10px] text-zinc-500 font-mono">
                  Top marquee text
                </span>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Marquee Message (max 250 characters)
                  </label>
                  <textarea
                    value={announcementDraft}
                    onChange={(e) => setAnnouncementDraft(e.target.value.slice(0, 250))}
                    rows={2}
                    placeholder="Buy any movie pack for ₹19! Instant Telegram DM delivery."
                    className="w-full px-3.5 py-2.5 bg-[#140f24] border border-purple-950/70 focus:border-purple-500 rounded-xl text-xs sm:text-sm text-white placeholder-zinc-500 focus:outline-none resize-none"
                  />
                  <span className="text-[10px] text-zinc-500 mt-1 block">
                    {announcementDraft.length}/250 characters
                  </span>
                </div>

                <div className="flex items-center justify-between p-3 rounded-xl bg-[#140f24] border border-purple-950/50">
                  <div>
                    <span className="text-xs font-semibold text-white block">Show Announcement Bar</span>
                    <span className="text-[10px] text-zinc-400">Toggle visibility on Mini App</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={announcementEnabledDraft}
                    onChange={(e) => setAnnouncementEnabledDraft(e.target.checked)}
                    className="w-4 h-4 accent-purple-600 rounded cursor-pointer"
                  />
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    onClick={handleSaveAnnouncement}
                    disabled={announcementSaving || !announcementDraft.trim()}
                    className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:bg-purple-950 disabled:text-zinc-500 text-white text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    {announcementSaving ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Saving...</span>
                      </>
                    ) : (
                      <>
                        <Save className="w-3.5 h-3.5" />
                        <span>Save Announcement</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div className="p-5 sm:p-6 rounded-2xl bg-[#0e0a19] border border-purple-950/60 shadow-lg space-y-4">
              <h3 className="font-bold text-white text-base font-['Outfit']">Storefront Overview</h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl bg-[#140f24] border border-purple-950/50">
                  <span className="text-zinc-500 text-xs uppercase font-mono block">Published Titles</span>
                  <span className="text-2xl font-extrabold text-white font-['Outfit'] mt-1 block">
                    {activeEnabledCount} Active
                  </span>
                  <span className="text-[11px] text-purple-400 mt-1 block">Live on Mini App</span>
                </div>

                <div className="p-4 rounded-xl bg-[#140f24] border border-purple-950/50">
                  <span className="text-zinc-500 text-xs uppercase font-mono block">Primary Hero Movie</span>
                  <span className="text-base font-bold text-white font-['Outfit'] mt-1 truncate block">
                    {currentFeaturedMovie?.title || 'None'}
                  </span>
                  <span className="text-[11px] text-zinc-400 mt-1 block">
                    {currentFeaturedMovie?.priceSample} · Top Spotlight
                  </span>
                </div>

                <div className="p-4 rounded-xl bg-[#140f24] border border-purple-950/50">
                  <span className="text-zinc-500 text-xs uppercase font-mono block">Delivery Model</span>
                  <span className="text-xs font-semibold text-emerald-400 mt-1 block">
                    Bot DM Pack (@Premium_MembershipXBot)
                  </span>
                  <span className="text-[11px] text-zinc-400 mt-1 block">480p / 720p / 1080p + Multi-Audio</span>
                </div>
              </div>
            </div>

            <div className="p-5 sm:p-6 rounded-2xl bg-[#0e0a19] border border-purple-950/60 shadow-lg space-y-4">
              <div>
                <h3 className="font-bold text-white text-base font-['Outfit']">Choose Primary Hero Movie</h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Hero receives dominant visual presence on mobile storefront.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {movies.filter((m) => m.isEnabled !== false).map((movie) => {
                  const isFeatured = !!movie.isFeatured;
                  return (
                    <button
                      key={movie.id}
                      onClick={() => {
                        onSetFeatured(movie.id);
                        setNotification(`"${movie.title}" selected as Primary Hero.`);
                      }}
                      className={`p-3.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-all cursor-pointer ${
                        isFeatured
                          ? 'bg-purple-950/40 border-purple-600'
                          : 'bg-[#140f22] border-purple-950/60 hover:border-purple-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-white text-sm truncate">{movie.title}</div>
                        <div className="text-xs text-zinc-400 font-mono mt-0.5">
                          {movie.year} · {movie.priceSample}
                        </div>
                      </div>
                      <div className="shrink-0">
                        {isFeatured ? (
                          <div className="w-6 h-6 rounded-full bg-purple-600 text-white flex items-center justify-center">
                            <Star className="w-3.5 h-3.5 fill-white" />
                          </div>
                        ) : (
                          <div className="w-6 h-6 rounded-full border border-zinc-700 hover:border-purple-500" />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'upi' && (
          <div className="space-y-6">
            <div className="p-5 sm:p-6 rounded-2xl bg-[#0e0a19] border border-purple-950/60 shadow-lg space-y-5">
              <div className="flex items-center justify-between border-b border-purple-950/50 pb-3">
                <div className="flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-purple-400" />
                  <h3 className="font-bold text-white text-base font-['Outfit']">
                    UPI &amp; QR Configuration
                  </h3>
                </div>
                <span className="px-2.5 py-0.5 rounded text-[10px] font-mono uppercase bg-emerald-950/80 border border-emerald-800/40 text-emerald-300 font-semibold">
                  FIXED AMOUNT + DUAL QR
                </span>
              </div>

              <form onSubmit={handleSaveUpiConfig} className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-300 mb-1">
                      Default UPI ID / VPA *
                    </label>
                    <input
                      type="text"
                      value={upiVpaDraft}
                      onChange={(e) => setUpiVpaDraft(e.target.value)}
                      placeholder="e.g. business@okhdfcbank"
                      className="w-full px-3.5 py-2.5 bg-[#140f24] border border-purple-950/70 focus:border-purple-500 rounded-xl text-xs sm:text-sm text-white font-mono placeholder-zinc-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-300 mb-1">
                      Payee Display Name
                    </label>
                    <input
                      type="text"
                      value={upiPayeeDraft}
                      onChange={(e) => setUpiPayeeDraft(e.target.value)}
                      placeholder="FlixVault Cinema"
                      className="w-full px-3.5 py-2.5 bg-[#140f24] border border-purple-950/70 focus:border-purple-500 rounded-xl text-xs sm:text-sm text-white placeholder-zinc-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="text-xs font-bold text-purple-300">
                    Active QR Options (Slice &amp; FamPay)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {qrDrafts.map((qrItem, idx) => (
                      <div
                        key={qrItem.id}
                        className="p-3.5 rounded-xl bg-[#140f24] border border-purple-950/70 space-y-2.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-white">
                            {idx === 0 ? 'Slice QR' : 'FamPay QR'}
                          </span>
                          <label className="inline-flex items-center gap-1 text-[11px] text-zinc-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={qrItem.enabled !== false}
                              onChange={(e) => handleQrDraftChange(idx, 'enabled', e.target.checked)}
                              className="accent-purple-500 cursor-pointer"
                            />
                            <span>Active</span>
                          </label>
                        </div>

                        <div>
                          <label className="block text-[10px] text-zinc-400 mb-1">UPI VPA</label>
                          <input
                            type="text"
                            value={qrItem.upiVpa}
                            onChange={(e) => handleQrDraftChange(idx, 'upiVpa', e.target.value)}
                            placeholder="upi@bank"
                            className="w-full px-2.5 py-1.5 bg-[#0b0714] border border-purple-950/80 rounded-lg text-xs text-white font-mono"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] text-zinc-400 mb-1">
                            Custom QR Image URL (Optional)
                          </label>
                          <input
                            type="text"
                            value={qrItem.qrImageUrl || ''}
                            onChange={(e) => handleQrDraftChange(idx, 'qrImageUrl', e.target.value)}
                            placeholder="https
