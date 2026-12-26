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
  Eye,
  EyeOff,
  MessageSquarePlus,
  Upload,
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
import { api, GroupedMovieRequest, BulkImportMovieItem } from '../../services/api';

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

class AdminErrorBoundary extends React.Component<
  { children: React.ReactNode; onExit: () => void },
  { hasError: boolean; message: string }
> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: any) {
    return { hasError: true, message: error?.message || 'Admin render error' };
  }

  componentDidCatch(error: any) {
    console.error('[ADMIN CRASH]', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#07060b] text-zinc-100 p-6 flex items-center justify-center font-['Plus_Jakarta_Sans']">
          <div className="max-w-lg w-full rounded-2xl bg-[#120c22] border border-rose-800/60 p-6 space-y-4">
            <div className="flex items-center gap-2 text-rose-400 font-bold text-sm">
              <AlertTriangle className="w-4 h-4" />
              <span>Admin Panel Render Error Caught</span>
            </div>
            <p className="text-xs text-zinc-300 font-mono bg-black/50 p-3 rounded-xl break-all">
              {this.state.message}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold cursor-pointer"
              >
                Retry Render
              </button>
              <button
                type="button"
                onClick={this.props.onExit}
                className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs font-semibold cursor-pointer"
              >
                Back to Storefront
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

const DEFAULT_QR_DRAFTS: UpiQrOption[] = [
  { id: 'slice', label: 'Slice QR', upiVpa: '', payeeName: 'FlixVault Cinema', qrImageUrl: '', enabled: true },
  { id: 'fampay', label: 'FamPay QR', upiVpa: '', payeeName: 'FlixVault Cinema', qrImageUrl: '', enabled: true },
];

const SAMPLE_BULK_JSON = `[
  {
    "id": "mv-demo-1",
    "title": "Demo Movie Pack",
    "mediaType": "movie",
    "year": 2025,
    "priceNumeric": 19,
    "languages": ["Hindi", "English"],
    "resolution": "1080p",
    "isEnabled": false,
    "bundleFiles": [
      { "quality": "480p", "language": "Hindi", "telegramChatId": "-1001234567890", "telegramMessageId": 101 },
      { "quality": "1080p", "language": "Hindi + English", "telegramChatId": "-1001234567890", "telegramMessageId": 102 }
    ]
  },
  {
    "id": "sr-demo-1",
    "title": "Demo Web Series S01",
    "mediaType": "series",
    "year": 2025,
    "priceNumeric": 29,
    "languages": ["Hindi"],
    "resolution": "720p",
    "isEnabled": false,
    "bundleFiles": [
      { "quality": "Ep 01 - 720p", "language": "Hindi", "telegramChatId": "-1001234567890", "telegramMessageId": 201 },
      { "quality": "Ep 02 - 720p", "language": "Hindi", "telegramChatId": "-1001234567890", "telegramMessageId": 202 }
    ]
  }
]`;

function parseBulkInput(raw: string): BulkImportMovieItem[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const firstLower = lines[0].toLowerCase();
  const dataLines = firstLower.startsWith('title,') ? lines.slice(1) : lines;

  return dataLines.map((line, idx) => {
    const parts = line.split(',').map((p) => p.trim());
    const [title, yearStr, priceStr, langsStr, chatId, msgIdStr, quality, mediaType] = parts;
    const priceNum = Number(priceStr) || 19;
    const msgId = Number(msgIdStr);
    const langs = (langsStr || 'Hindi')
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);

    return {
      id: `bulk-${Date.now().toString(36)}-${idx + 1}`,
      title,
      mediaType: mediaType === 'series' ? 'series' : 'movie',
      year: Number(yearStr) || new Date().getFullYear(),
      priceNumeric: priceNum,
      priceSample: `₹${priceNum}`,
      languages: langs.length > 0 ? langs : ['Hindi'],
      resolution: quality || '1080p',
      isEnabled: false,
      bundleFiles:
        chatId && msgId
          ? [
              {
                quality: quality || '1080p',
                language: langs.join(' + ') || 'Hindi',
                telegramChatId: chatId,
                telegramMessageId: msgId,
              },
            ]
          : [],
    };
  });
}

const AdminDashboardContent: React.FC<AdminDashboardProps> = ({
  movies: rawMovies,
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
  const movies = Array.isArray(rawMovies) ? rawMovies : [];

  const [activeTab, setActiveTab] = useState<
    'analytics' | 'movies' | 'storefront' | 'upi' | 'telegram' | 'gmail' | 'requests'
  >('movies');

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingMovie, setEditingMovie] = useState<Movie | null>(null);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkText, setBulkText] = useState(SAMPLE_BULK_JSON);
  const [bulkImporting, setBulkImporting] = useState(false);
  const [bulkResultMsg, setBulkResultMsg] = useState<string | null>(null);

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [movieToDelete, setMovieToDelete] = useState<Movie | null>(null);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewMovie, setPreviewMovie] = useState<Movie | null>(null);
  const [notification, setNotification] = useState<string | null>(null);

  const [revealedCodeIds, setRevealedCodeIds] = useState<Record<string, boolean>>({});
  const [overridingOrderId, setOverridingOrderId] = useState<string | null>(null);

  const [groupedRequests, setGroupedRequests] = useState<GroupedMovieRequest[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);
  const [fulfillingKey, setFulfillingKey] = useState<string | null>(null);
  const [feedbackSummary, setFeedbackSummary] = useState<{
    count: number;
    avgRating: number;
    lowAlerts: any[];
    recent: any[];
  }>({ count: 0, avgRating: 0, lowAlerts: [], recent: [] });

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

  const [announcementDraft, setAnnouncementDraft] = useState(currentAnnouncement || '');
  const [announcementEnabledDraft, setAnnouncementEnabledDraft] = useState(true);
  const [announcementSaving, setAnnouncementSaving] = useState(false);

  const activeEnabledCount = movies.filter((m) => m && m.isEnabled !== false).length;
  const currentFeaturedMovie =
    movies.find((m) => m && m.isFeatured && m.isEnabled !== false) ||
    movies.find((m) => m && m.isEnabled !== false);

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
        order?.orderId,
        order?.userUtr,
        order?.matchedUtr,
        order?.maskedUtr,
        order?.fampayTxnId,
        order?.movieTitle,
        order?.status,
        order?.telegramUserId,
        order?.deliveryStatus,
      ];
      return fields.some((val) => String(val || '').toLowerCase().includes(q));
    });
  }, [upiOrders, orderSearchQuery]);

  const handleCopyText = (key: string, value?: string) => {
    if (!value) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
  };

  const toggleRevealDeliveryCode = (movieId: string) => {
    setRevealedCodeIds((prev) => ({ ...prev, [movieId]: !prev[movieId] }));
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

      setNotification('✅ Announcement updated! Website pe refresh karke dekho.');
      if (onAnnouncementSaved) {
        onAnnouncementSaved(announcementDraft, announcementEnabledDraft);
      }
    } catch (err: any) {
      setNotification(`❌ Failed to save announcement: ${err.message}`);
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

  const loadRequestsAndFeedback = async () => {
    setLoadingRequests(true);
    try {
      const [reqRes, fbRes] = await Promise.all([
        api.getAdminMovieRequests().catch(() => ({ requests: [] })),
        api.getAdminFeedbackSummary().catch(() => ({
          count: 0,
          avgRating: 0,
          lowAlerts: [],
          recent: [],
        })),
      ]);
      setGroupedRequests(Array.isArray(reqRes?.requests) ? reqRes.requests : []);
      setFeedbackSummary({
        count: Number(fbRes?.count || 0),
        avgRating: Number(fbRes?.avgRating || 0),
        lowAlerts: Array.isArray(fbRes?.lowAlerts) ? fbRes.lowAlerts : [],
        recent: Array.isArray(fbRes?.recent) ? fbRes.recent : [],
      });
    } finally {
      setLoadingRequests(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'upi') {
      loadUpiData();
    } else if (activeTab === 'requests') {
      loadRequestsAndFeedback();
    }
  }, [activeTab]);

  const handleFulfillRequest = async (item: GroupedMovieRequest) => {
    setFulfillingKey(item._id);
    try {
      const res = await api.fulfillMovieRequest(item._id, {
        movieTitle: item.sampleTitle,
      });
      setNotification(
        `✅ Fulfilled "${item.sampleTitle}" (×${item.count}) — notified ${res.notified} user(s) via DM.`
      );
      await loadRequestsAndFeedback();
    } catch (err: any) {
      setNotification(`❌ Fulfill failed: ${err.message}`);
    } finally {
      setFulfillingKey(null);
    }
  };

  const loadUpiData = async () => {
    setLoadingOrders(true);
    try {
      const [ordersRes, configRes] = await Promise.all([
        api.getAdminOrders(),
        api.getUpiConfig(),
      ]);
      setUpiOrders(Array.isArray(ordersRes?.orders) ? ordersRes.orders : []);
      const cfg = configRes?.upiConfig || { upiVpa: 'flixvault@upi', payeeName: 'FlixVault Cinema' };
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
          label: idx === 0 ? 'Slice QR' : 'FamPay QR',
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
      setNotification('Slice & FamPay QR options updated successfully on server.');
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
        setNotification(`✅ Verified ${res.ordersVerifiedCount} UTR payment(s) & triggered DM delivery.`);
      } else if (res.ordersNeedsReviewCount > 0) {
        setNotification(`⚠️ ${res.ordersNeedsReviewCount} order(s) flagged for admin review.`);
      } else if (res.duplicatesRejectedCount > 0) {
        setNotification(`⚠️ Rejected ${res.duplicatesRejectedCount} duplicate UTR transaction(s).`);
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
    setOverridingOrderId(orderId);
    try {
      const res: any = await api.manualVerifyAndDeliverOrder(orderId, 'Admin override');
      await loadUpiData();
      setNotification(
        `✅ Order ${orderId} verified — DM delivery status: ${res?.order?.deliveryStatus || 'updated'}.`
      );
    } catch (err: any) {
      setNotification(`❌ Override failed for ${orderId}: ${err.message}`);
    } finally {
      setOverridingOrderId(null);
    }
  };

  const handleBulkImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bulkImporting) return;
    setBulkResultMsg(null);
    setBulkImporting(true);
    try {
      const items = parseBulkInput(bulkText);
      if (items.length === 0) {
        setBulkResultMsg('No valid rows found. Paste JSON array or CSV lines.');
        return;
      }
      const res = await api.bulkImportMovies(items);
      const warnText =
        res.warnings && res.warnings.length > 0
          ? ` Warnings: ${res.warnings.slice(0, 3).join('; ')}`
          : '';
      setBulkResultMsg(
        `Imported: ${res.created} created, ${res.updated} updated, ${res.failed} failed.${warnText}`
      );
      setNotification(
        `✅ Bulk import complete (${res.created} new, ${res.updated} updated). Refresh storefront to sync list.`
      );
    } catch (err: any) {
      setBulkResultMsg(`Error: ${err?.message || 'Bulk import failed'}`);
    } finally {
      setBulkImporting(false);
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
      setNotification(`Updated "${savedMovie.title}". Changes are live!`);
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
          <strong className="font-semibold text-amber-300">Bot DM All-in-One Pack Mode: </strong>
          <span>
            Flix Coin wallet (1 FC = ₹1), Slice &amp; FamPay dual QR, bulk movie/series import, and one-time UTR verification.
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
              onClick={() => setActiveTab('requests')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'requests' ? 'bg-purple-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>Requests &amp; Ratings</span>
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
            <div className="flex items-center gap-2 self-start sm:self-auto">
              <button
                onClick={() => {
                  setBulkResultMsg(null);
                  setBulkModalOpen(true);
                }}
                className="px-3.5 py-2 rounded-xl bg-[#160f29] hover:bg-purple-950/80 border border-purple-700/60 text-purple-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>Bulk Import</span>
              </button>
              <button
                onClick={handleOpenAdd}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-violet-700 hover:from-purple-500 hover:to-violet-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-md shadow-purple-950 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Movie</span>
              </button>
            </div>
          )}
        </div>

        {activeTab === 'analytics' && <AdminAnalyticsTab />}

        {activeTab === 'requests' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-2xl bg-[#0e0a19] border border-purple-950/60">
                <span className="text-[10px] font-mono uppercase text-zinc-400 block">Avg Print Rating</span>
                <span className="text-2xl font-extrabold text-amber-400 mt-1 block">
                  {feedbackSummary.avgRating || '—'} / 5
                </span>
              </div>
              <div className="p-4 rounded-2xl bg-[#0e0a19] border border-purple-950/60">
                <span className="text-[10px] font-mono uppercase text-zinc-400 block">Total Ratings</span>
                <span className="text-2xl font-extrabold text-white mt-1 block">
                  {feedbackSummary.count}
                </span>
              </div>
              <div className="p-4 rounded-2xl bg-[#0e0a19] border border-purple-950/60">
                <span className="text-[10px] font-mono uppercase text-zinc-400 block">Low-Rating Alerts</span>
                <span className="text-2xl font-extrabold text-rose-400 mt-1 block">
                  {feedbackSummary.lowAlerts.length}
                </span>
              </div>
            </div>

            <div className="p-5 sm:p-6 rounded-2xl bg-[#0e0a19] border border-purple-950/60 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-white text-base font-['Outfit']">
                    Movie Request Queue (Grouped Demand)
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Normalized requests with one-tap Fulfill &amp; Notify bot DM alert.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadRequestsAndFeedback}
                  disabled={loadingRequests}
                  className="p-2 rounded-xl text-zinc-400 hover:text-white bg-[#140f24] border border-purple-950/70 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingRequests ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {groupedRequests.length === 0 ? (
                <div className="p-6 text-center text-xs text-zinc-500 rounded-xl bg-[#120d20] border border-purple-950/40">
                  No open movie requests right now.
                </div>
              ) : (
                <div className="divide-y divide-purple-950/40 border border-purple-950/50 rounded-xl overflow-hidden bg-[#120d20]">
                  {groupedRequests.map((item) => (
                    <div
                      key={item._id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-white text-sm">{item.sampleTitle}</span>
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-purple-600/30 border border-purple-400/50 text-purple-200">
                            ×{item.count}
                          </span>
                        </div>
                        <div className="text-[11px] text-zinc-400 font-mono mt-0.5">
                          Key: {item._id} · Last:{' '}
                          {item.lastRequestedAt ? new Date(item.lastRequestedAt).toLocaleString() : '—'}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={fulfillingKey === item._id}
                        onClick={() => handleFulfillRequest(item)}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        {fulfillingKey === item._id ? 'Notifying...' : 'Fulfill & Notify'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'movies' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between text-xs text-zinc-400 gap-2">
              <p>Configure all-in-one movie/series packs, private FLX codes, and Telegram DM bundle mappings.</p>
              <span className="font-mono text-purple-300 shrink-0">
                {activeEnabledCount} of {movies.length} published
              </span>
            </div>

            <div className="space-y-3">
              {movies.filter(Boolean).map((movie) => {
                const isFeatured = !!movie.isFeatured;
                const isEnabled = movie.isEnabled !== false;
                const isCodeVisible = !!revealedCodeIds[movie.id];
                const bundleCount = Array.isArray(movie.bundleFiles) ? movie.bundleFiles.length : 0;
                const genreList = Array.isArray(movie.genres) ? movie.genres : [];
                const langList = Array.isArray(movie.languages) ? movie.languages : [];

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
                              {movie.title || 'Untitled'}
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
                            <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-purple-950/70 border border-purple-700/50 text-purple-200">
                              {bundleCount} DM files
                            </span>
                          </div>

                          <div className="text-xs text-zinc-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-medium">
                            <span className="text-purple-300 font-bold tabular-nums">
                              {movie.priceSample || '₹19'}
                            </span>
                            {movie.year && (
                              <>
                                <span>·</span>
                                <span>{movie.year}</span>
                              </>
                            )}
                            <span>·</span>
                            <span>{genreList.length > 0 ? genreList.join(', ') : 'General'}</span>
                            <span>·</span>
                            <span className="font-mono text-zinc-500">{movie.resolution || '1080p'}</span>
                          </div>

                          <p className="text-xs text-zinc-400 line-clamp-1 max-w-xl">
                            {movie.synopsis || ''}
                          </p>

                          {langList.length > 0 && (
                            <div className="text-[11px] text-emerald-300/90 font-mono pt-0.5">
                              Languages: {langList.join(', ')}
                            </div>
                          )}

                          {movie.deliveryCode && (
                            <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-mono">
                              <span className="inline-flex items-center gap-1 text-purple-300">
                                <KeyRound className="w-3 h-3" />
                                <span>
                                  FLX Key: <strong>{isCodeVisible ? movie.deliveryCode : 'FLX-••••••••••'}</strong>
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={() => toggleRevealDeliveryCode(movie.id)}
                                className="px-1.5 py-0.5 rounded bg-purple-950/70 border border-purple-800/50 text-purple-200 text-[10px] flex items-center gap-1 cursor-pointer"
                              >
                                {isCodeVisible ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                                <span>{isCodeVisible ? 'Hide' : 'Reveal'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCopyText(`code-${movie.id}`, movie.deliveryCode)}
                                className="px-1.5 py-0.5 rounded bg-purple-950/70 border border-purple-800/50 text-purple-200 text-[10px] flex items-center gap-1 cursor-pointer"
                              >
                                {copiedKey === `code-${movie.id}` ? (
                                  <Check className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                <span>{copiedKey === `code-${movie.id}` ? 'Copied' : 'Copy'}</span>
                              </button>
                            </div>
                          )}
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
                    placeholder="📢 Buy any all-in-one movie pack for ₹19! Instant Telegram DM delivery."
                    className="w-full px-3.5 py-2.5 bg-[#140f24] border border-purple-950/70 focus:border-purple-500 rounded-xl text-xs sm:text-sm text-white placeholder-zinc-500 focus:outline-none resize-none"
                  />
                  <span className="text-[10px] text-zinc-500 mt-1 block">
                    {announcementDraft.length}/250 characters
                  </span>
                </div>

                <div className="flex items-center justify-between p-3 rounded-xl bg-[#140f24] border border-purple-950/50">
                  <div>
                    <span className="text-xs font-semibold text-white block">Show Announcement Bar</span>
                    <span className="text-[10px] text-zinc-400">Toggle visibility on website</span>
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
                    {currentFeaturedMovie?.priceSample || '₹19'} · Top Spotlight
                  </span>
                </div>

                <div className="p-4 rounded-xl bg-[#140f24] border border-purple-950/50">
                  <span className="text-zinc-500 text-xs uppercase font-mono block">Delivery Model</span>
                  <span className="text-xs font-semibold text-emerald-400 mt-1 block">
                    Bot DM Pack (@Premium_MembershipXBot)
                  </span>
                  <span className="text-[11px] text-zinc-400 mt-1 block">480p/720p/1080p + Multi-Lang</span>
                </div>
              </div>
            </div>

            <div className="p-5 sm:p-6 rounded-2xl bg-[#0e0a19] border border-purple-950/60 shadow-lg space-y-4">
              <div>
                <h3 className="font-bold text-white text-base font-['Outfit']">Choose Primary Hero Movie</h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Hero receives dominant visual presence on mobile Mini App.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {movies.filter((m) => m && m.isEnabled !== false).map((movie) => {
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
                          {movie.year} · {movie.priceSample || '₹19'}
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
                    UPI &amp; Dual QR Configuration
                  </h3>
                </div>
                <span className="px-2.5 py-0.5 rounded text-[10px] font-mono uppercase bg-emerald-950/80 border border-emerald-800/40 text-emerald-300 font-semibold">
                  SLICE &amp; FAMPAY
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
                    QR Options (Slice &amp; FamPay)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {qrDrafts.map((qrItem, idx) => (
                      <div
                        key={qrItem.id}
                        className="p-3.5 rounded-xl bg-[#140f24] border border-purple-950/70 space-y-2.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-white">{qrItem.label}</span>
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
                            placeholder="https://... or blank for auto QR"
                            className="w-full px-2.5 py-1.5 bg-[#0b0714] border border-purple-950/80 rounded-lg text-xs text-white font-mono"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    Save UPI &amp; QR Settings
                  </button>
                </div>
              </form>
            </div>

            <div className="p-5 sm:p-6 rounded-2xl bg-[#0e0a19] border border-purple-950/60 shadow-lg space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold text-white text-base font-['Outfit']">
                    Pay-Per-Movie UPI Orders ({filteredUpiOrders.length}
                    {orderSearchQuery.trim() ? ` / ${upiOrders.length}` : ''})
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Verified via submitted 12-digit UTR with automatic Bot DM pack delivery &amp; manual override.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={handleVerifyPayments}
                    disabled={verifyingPayments}
                    className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:bg-purple-950 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
                  >
                    <Zap className={`w-3.5 h-3.5 ${verifyingPayments ? 'animate-spin' : ''}`} />
                    <span>{verifyingPayments ? 'Checking UTRs...' : 'Check Submitted UTRs'}</span>
                  </button>
                  <button
                    onClick={loadUpiData}
                    disabled={loadingOrders}
                    className="p-2 rounded-xl text-zinc-400 hover:text-white bg-[#140f24] border border-purple-950/70 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingOrders ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={orderSearchQuery}
                  onChange={(e) => setOrderSearchQuery(e.target.value)}
                  placeholder="Search by Order ID (FLX-...), 12-digit UTR, or TG ID..."
                  className="w-full pl-9 pr-9 py-2.5 bg-[#140f24] border border-purple-950/80 focus:border-purple-500 rounded-xl text-xs sm:text-sm text-white placeholder-zinc-500 font-mono focus:outline-none"
                />
                {orderSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setOrderSearchQuery('')}
                    className="p-1 text-zinc-400 hover:text-white rounded-md absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                    title="Clear search"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {verificationSummary && (
                <div className="p-3.5 rounded-xl bg-purple-950/30 border border-purple-800/40 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="px-2 py-0.5 rounded bg-emerald-950/80 border border-emerald-800/40 text-emerald-300 font-semibold">
                      {verificationSummary.ordersVerifiedCount} Verified
                    </span>
                    <span className="px-2 py-0.5 rounded bg-amber-950/80 border border-amber-800/40 text-amber-300 font-semibold">
                      {verificationSummary.ordersNeedsReviewCount} Needs Review
                    </span>
                    <span className="text-zinc-400 font-mono text-[11px]">
                      {verificationSummary.scannedEmailsCount} records inspected
                    </span>
                  </div>
                </div>
              )}

              {filteredUpiOrders.length === 0 ? (
                <div className="p-8 text-center text-xs text-zinc-500 rounded-xl bg-[#120d20] border border-purple-950/40 space-y-2">
                  <p>
                    {orderSearchQuery.trim()
                      ? `No matching order found for "${orderSearchQuery.trim()}".`
                      : 'No orders yet.'}
                  </p>
                  {orderSearchQuery.trim() && (
                    <button
                      type="button"
                      onClick={() => setOrderSearchQuery('')}
                      className="px-3 py-1.5 rounded-lg bg-purple-950/70 hover:bg-purple-900 text-purple-200 text-xs font-semibold cursor-pointer"
                    >
                      Clear Filter
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-purple-950/40 border border-purple-950/50 rounded-xl overflow-hidden bg-[#120d20]">
                  {filteredUpiOrders.map((order: any) => {
                    const isVerified = order.status === 'verified';
                    const isNeedsReview = order.status === 'needs_review';
                    const isExpired = order.status === 'expired';
                    const isPending = order.status === 'pending';

                    const fullUtrValue = order.userUtr || order.matchedUtr || '';
                    const displayUtrValue = fullUtrValue || order.maskedUtr || '';
                    const utrFlag: 'none' | 'duplicate' | 'suspicious' = order.utrFlag || 'none';

                    const orderCopyKey = `order-${order.orderId}`;
                    const utrCopyKey = `utr-${order.orderId}`;

                    return (
                      <div key={order.orderId} className="p-3.5 sm:p-4 flex flex-col gap-2.5 text-xs hover:bg-purple-950/10">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="space-y-1">
                            <div className="font-semibold text-white flex flex-wrap items-center gap-2">
                              <span>{order.movieTitle}</span>
                              <span className="font-mono text-purple-300 font-bold">
                                ₹{Number(order.payableAmount || 0).toFixed(2)}
                              </span>
                              {order.deliveryStatus && (
                                <span className="px-2 py-0.5 rounded-md text-[10px] font-mono bg-purple-950/80 border border-purple-700/50 text-purple-200">
                                  DM: {order.deliveryStatus}
                                </span>
                              )}
                              {utrFlag === 'duplicate' && (
                                <span
                                  className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase bg-rose-950/90 border border-rose-700/70 text-rose-300 flex items-center gap-1"
                                  title={order.utrFlagReason || 'Duplicate UTR'}
                                >
                                  <Flag className="w-3 h-3" /> Duplicate UTR
                                </span>
                              )}
                              {utrFlag === 'suspicious' && (
                                <span
                                  className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase bg-amber-950/90 border border-amber-700/70 text-amber-300 flex items-center gap-1"
                                  title={order.utrFlagReason || 'Suspicious UTR'}
                                >
                                  <AlertTriangle className="w-3 h-3" /> Suspicious UTR
                                </span>
                              )}
                            </div>

                            <div className="text-[11px] text-zinc-400 font-mono flex flex-wrap items-center gap-2">
                              <span>
                                Order: <strong className="text-zinc-200">{order.orderId}</strong>
                              </span>
                              {order.telegramUserId && (
                                <span>· TG #{order.telegramUserId}</span>
                              )}
                              <button
                                type="button"
                                onClick={() => handleCopyText(orderCopyKey, order.orderId)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-950/70 hover:bg-purple-900/80 border border-purple-800/50 text-purple-200 text-[10px] font-sans font-semibold cursor-pointer transition-colors"
                                title="Copy Order ID"
                              >
                                {copiedKey === orderCopyKey ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-400" />
                                    <span>Order Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>Copy Order ID</span>
                                  </>
                                )}
                              </button>
                              <span>
                                · {order.createdAt ? new Date(order.createdAt).toLocaleTimeString() : '—'}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                            {(!isVerified || order.deliveryStatus !== 'delivered') && (
                              <button
                                type="button"
                                disabled={overridingOrderId === order.orderId}
                                onClick={() => handleManualVerifyAndDeliver(order.orderId)}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/50 text-emerald-200 text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {overridingOrderId === order.orderId
                                  ? 'Delivering...'
                                  : 'Verify & Deliver DM'}
                              </button>
                            )}
                            {isVerified && (
                              <span className="px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold uppercase bg-emerald-950/90 border border-emerald-700/60 text-emerald-300 flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3" /> Verified
                              </span>
                            )}
                            {isNeedsReview && (
                              <span className="px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold uppercase bg-amber-950/90 border border-amber-700/60 text-amber-300 flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3" /> Review
                              </span>
                            )}
                            {isExpired && (
                              <span className="px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold uppercase bg-zinc-900 border border-zinc-700/60 text-zinc-400 flex items-center gap-1">
                                <Clock className="w-3 h-3" /> Expired
                              </span>
                            )}
                            {isPending && (
                              <span className="px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold uppercase bg-blue-950/80 border border-blue-800/50 text-blue-300 flex items-center gap-1">
                                <Clock className="w-3 h-3" /> Pending
                              </span>
                            )}
                          </div>
                        </div>

                        {(displayUtrValue || order.fampayTxnId || utrFlag !== 'none') && (
                          <div
                            className={`p-2.5 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${
                              utrFlag === 'duplicate'
                                ? 'bg-rose-950/25 border-rose-800/50 text-rose-200'
                                : utrFlag === 'suspicious'
                                ? 'bg-amber-950/25 border-amber-800/50 text-amber-200'
                                : isVerified
                                ? 'bg-emerald-950/20 border-emerald-900/30 text-emerald-300/90'
                                : 'bg-[#0b0714] border-purple-950/60 text-zinc-300'
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span>
                                UTR: <strong>{displayUtrValue || '—'}</strong>
                              </span>
                              {order.fampayTxnId && (
                                <span>
                                  Txn: <strong>{order.fampayTxnId}</strong>
                                </span>
                              )}
                              {order.utrFlagReason && (
                                <span className="font-sans text-[10px] opacity-90">
                                  ({order.utrFlagReason})
                                </span>
                              )}
                            </div>

                            {displayUtrValue && (
                              <button
                                type="button"
                                onClick={() => handleCopyText(utrCopyKey, displayUtrValue)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-black/40 hover:bg-black/60 border border-white/15 text-white text-[10px] font-sans font-semibold cursor-pointer transition-colors"
                                title="Copy UTR"
                              >
                                {copiedKey === utrCopyKey ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-400" />
                                    <span>UTR Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>Copy UTR</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'telegram' && (
          <TelegramConfigSection
            movies={movies}
            config={telegramConfig}
            onUpdateConfig={onUpdateTelegramConfig}
            onUpdateMovieChannel={(movieId, channelId) => {
              const movie = movies.find((m) => m.id === movieId);
              if (movie) {
                onUpdateMovie({ ...movie, telegramChannelId: channelId });
              }
            }}
          />
        )}

        {activeTab === 'gmail' && <GmailVerificationSection />}
      </main>

      {bulkModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3">
          <form
            onSubmit={handleBulkImportSubmit}
            className="w-full max-w-2xl rounded-2xl bg-[#110c21] border border-purple-700/60 p-5 space-y-3 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-white font-['Outfit']">
                  Bulk Import Movies &amp; Web Series
                </h3>
                <p className="text-[11px] text-zinc-400">
                  JSON array paste karo ya CSV format: <code>title,year,price,languages,chatId,messageId,quality,mediaType</code>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkModalOpen(false)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <textarea
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              rows={12}
              className="w-full p-3 rounded-xl bg-[#090613] border border-purple-900/70 text-xs text-purple-100 font-mono focus:outline-none focus:border-purple-400"
            />

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setBulkText(SAMPLE_BULK_JSON)}
                className="px-3 py-1.5 rounded-lg bg-purple-950/70 border border-purple-800/50 text-purple-200 text-xs cursor-pointer"
              >
                Load Sample JSON
              </button>

              <button
                type="submit"
                disabled={bulkImporting}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {bulkImporting ? 'Importing...' : 'Import as Drafts'}
              </button>
            </div>

            {bulkResultMsg && (
              <div className="p-3 rounded-xl bg-purple-950/50 border border-purple-700/50 text-xs text-purple-100">
                {bulkResultMsg}
              </div>
            )}
          </form>
        </div>
      )}

      <MovieEditModal
        isOpen={editModalOpen}
        movie={editingMovie}
        onSave={handleSaveMovie}
        onClose={() => {
          setEditModalOpen(false);
          setEditingMovie(null);
        }}
      />

      <DeleteConfirmModal
        movie={movieToDelete}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          setDeleteModalOpen(false);
          setMovieToDelete(null);
        }}
      />

      <MobilePreviewModal
        movie={previewMovie}
        onClose={() => {
          setPreviewModalOpen(false);
          setPreviewMovie(null);
        }}
      />
    </div>
  );
};

export const AdminDashboard: React.FC<AdminDashboardProps> = (props) => (
  <AdminErrorBoundary onExit={props.onExit}>
    <AdminDashboardContent {...props} />
  </AdminErrorBoundary>
);
