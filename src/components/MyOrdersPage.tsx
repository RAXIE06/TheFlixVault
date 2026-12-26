import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  ExternalLink,
  Send,
  Search,
  Loader2,
  AlertCircle,
  Package,
  RefreshCw,
  ShieldCheck,
  XCircle,
  LifeBuoy,
  Star,
} from 'lucide-react';
import { UserOrderRecord } from '../types';
import { api, getTelegramInitData } from '../services/api';

interface MyOrdersPageProps {
  onBack: () => void;
}

const STORAGE_KEY = 'flixvault_my_orders';
const BOT_HANDLE = 'FlixVaultBot';
const SUPPORT_BOT_HANDLE = 'Premium_MembershipXBot';

function getMiniAppUserId(): string {
  try {
    const id = (window as any)?.Telegram?.WebApp?.initDataUnsafe?.user?.id;
    return id ? String(id) : '';
  } catch {
    return '';
  }
}

function getOrderTimestamp(order: UserOrderRecord): number {
  const created = order.createdAt ? new Date(order.createdAt).getTime() : 0;
  if (Number.isFinite(created) && created > 0) return created;
  return Number(order.savedAt || 0);
}

function sortOrdersNewestFirst(list: UserOrderRecord[]): UserOrderRecord[] {
  return [...list].sort((a, b) => getOrderTimestamp(b) - getOrderTimestamp(a));
}

function loadOrdersFromStorage(): UserOrderRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? sortOrdersNewestFirst(parsed) : [];
  } catch {
    return [];
  }
}

function saveOrdersToStorage(orders: UserOrderRecord[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sortOrdersNewestFirst(orders)));
  } catch {
    // Ignore
  }
}

function mapServerOrderToRecord(o: any, prev?: UserOrderRecord): UserOrderRecord {
  const claimLink =
    o.claimDeepLink ||
    prev?.claimDeepLink ||
    `https://t.me/${BOT_HANDLE}?start=claim_${o.orderId}`;

  return {
    orderId: o.orderId,
    movieId: o.movieId || prev?.movieId || '',
    movieTitle: o.movieTitle || prev?.movieTitle || 'Movie Order',
    payableAmount: Number(o.payableAmount ?? prev?.payableAmount ?? 0),
    status: o.status || prev?.status || 'pending',
    deliveryStatus: o.deliveryStatus || prev?.deliveryStatus || 'pending',
    claimDeepLink: claimLink,
    telegramInviteLink: o.telegramInviteLink || prev?.telegramInviteLink,
    verifiedAt: o.verifiedAt || prev?.verifiedAt,
    createdAt: o.createdAt || prev?.createdAt || new Date().toISOString(),
    savedAt: prev?.savedAt || Date.now(),
  };
}

async function fetchSingleOrderFallback(orderId: string): Promise<UserOrderRecord | null> {
  try {
    const found = await api.getOrderStatus(orderId);
    if (!found?.orderId) return null;
    return mapServerOrderToRecord(found);
  } catch {
    return null;
  }
}

export const MyOrdersPage: React.FC<MyOrdersPageProps> = ({ onBack }) => {
  const [orders, setOrders] = useState<UserOrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [redeliveringId, setRedeliveringId] = useState<string | null>(null);
  const [searchOrderId, setSearchOrderId] = useState('');
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);

  // Quick post-order rating per orderId
  const [feedbackOrderId, setFeedbackOrderId] = useState<string | null>(null);
  const [printRating, setPrintRating] = useState<number>(5);
  const [audioOk, setAudioOk] = useState<boolean>(true);
  const [feedbackNote, setFeedbackNote] = useState<string>('');
  const [feedbackSaving, setFeedbackSaving] = useState<boolean>(false);
  const [ratedOrderIds, setRatedOrderIds] = useState<Record<string, boolean>>({});

  const tgUserId = getMiniAppUserId();

  useEffect(() => {
    const localOrders = loadOrdersFromStorage();
    setOrders(localOrders);
    setLoading(false);

    refreshFromServer(localOrders);
  }, []);

  const refreshFromServer = async (localOrders: UserOrderRecord[]) => {
    try {
      setRefreshing(true);
      const orderIds = localOrders.map((o) => o.orderId);
      const data = await api.recoverOrders({
        orderIds,
        ...(tgUserId ? { telegramUserId: tgUserId } : {}),
      });

      if (data.success && Array.isArray(data.orders)) {
        const localMap = new Map(localOrders.map((item) => [item.orderId, item]));
        const updated: UserOrderRecord[] = data.orders.map((o: any) =>
          mapServerOrderToRecord(o, localMap.get(o.orderId))
        );

        const serverIds = new Set(updated.map((o) => o.orderId));
        const stillLocal = localOrders.filter((o) => !serverIds.has(o.orderId));
        const merged = sortOrdersNewestFirst([...updated, ...stillLocal]);

        setOrders(merged);
        saveOrdersToStorage(merged);
        return;
      }

      if (localOrders.length > 0) {
        const checked = sortOrdersNewestFirst(
          await Promise.all(
            localOrders.map(async (item) => {
              const fetched = await fetchSingleOrderFallback(item.orderId);
              return fetched ? { ...fetched, savedAt: item.savedAt } : item;
            })
          )
        );
        setOrders(checked);
        saveOrdersToStorage(checked);
      }
    } catch (err) {
      console.warn('Server refresh failed:', err);
    } finally {
      setRefreshing(false);
    }
  };

  const handleManualRefresh = () => {
    refreshFromServer(orders);
  };

  const handleSearchByOrderId = async (e: React.FormEvent) => {
    e.preventDefault();
    setSearchError(null);
    setSearchNotice(null);

    const rawInput = searchOrderId.trim().toUpperCase();
    if (!rawInput) {
      setSearchError('Please enter an Order ID or 12-digit UTR');
      return;
    }

    if (orders.some((o) => o.orderId === rawInput)) {
      setSearchError('This order is already in your list');
      return;
    }

    setSearchLoading(true);
    try {
      const isUtr = /^\d{12}$/.test(rawInput);
      const data = await api.recoverOrders({
        ...(isUtr ? { utr: rawInput } : { orderIds: [rawInput] }),
        ...(tgUserId ? { telegramUserId: tgUserId } : {}),
      });

      const serverMatches: UserOrderRecord[] = Array.isArray(data?.orders)
        ? data.orders.map((o: any) => mapServerOrderToRecord(o))
        : [];

      if (serverMatches.length > 0) {
        const existingMap = new Map(orders.map((o) => [o.orderId, o]));
        for (const m of serverMatches) {
          existingMap.set(m.orderId, { ...existingMap.get(m.orderId), ...m });
        }
        const merged = sortOrdersNewestFirst(Array.from(existingMap.values()));
        setOrders(merged);
        saveOrdersToStorage(merged);
        setSearchOrderId('');
        setSearchNotice(`Recovered ${serverMatches.length} order(s).`);
        return;
      }

      if (!isUtr) {
        const fallback = await fetchSingleOrderFallback(rawInput);
        if (fallback) {
          const updated = sortOrdersNewestFirst([fallback, ...orders]);
          setOrders(updated);
          saveOrdersToStorage(updated);
          setSearchOrderId('');
          return;
        }
      }

      throw new Error('No order found with this Order ID or UTR');
    } catch (err: any) {
      setSearchError(err.message || 'Could not find order');
    } finally {
      setSearchLoading(false);
    }
  };

  const handleRedeliverOrder = async (order: UserOrderRecord) => {
    setRedeliveringId(order.orderId);
    setSearchError(null);
    setSearchNotice(null);
    try {
      const res = await api.requestRedelivery(order.orderId);
      const updated = orders.map((item) =>
        item.orderId === order.orderId
          ? {
              ...item,
              deliveryStatus: (res.deliveryStatus as any) || item.deliveryStatus,
              claimDeepLink: res.claimUrl || item.claimDeepLink,
            }
          : item
      );
      setOrders(updated);
      saveOrdersToStorage(updated);
      setSearchNotice(res.message || `Pack delivery request sent to @${BOT_HANDLE}.`);
    } catch (err: any) {
      setSearchError(err.message || 'Could not trigger DM redelivery.');
    } finally {
      setRedeliveringId(null);
    }
  };

  const handleSubmitFeedback = async (orderId: string) => {
    if (feedbackSaving) return;
    setFeedbackSaving(true);
    setSearchError(null);
    try {
      await api.submitOrderFeedback(orderId, {
        printRating,
        audioOk,
        note: feedbackNote.trim(),
      });
      setRatedOrderIds((prev) => ({ ...prev, [orderId]: true }));
      setFeedbackOrderId(null);
      setFeedbackNote('');
      setSearchNotice(`Feedback saved for ${orderId}.`);
    } catch (err: any) {
      setSearchError(err?.message || 'Failed to save feedback.');
    } finally {
      setFeedbackSaving(false);
    }
  };

  const handleRemoveOrder = (orderId: string) => {
    const updated = sortOrdersNewestFirst(orders.filter((o) => o.orderId !== orderId));
    setOrders(updated);
    saveOrdersToStorage(updated);
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'verified':
        return (
          <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase tracking-wide bg-emerald-950/90 border border-emerald-700/60 text-emerald-300 flex items-center gap-1">
            <Check className="w-3 h-3" />
            Verified
          </span>
        );
      case 'pending':
        return (
          <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase tracking-wide bg-blue-950/80 border border-blue-800/50 text-blue-300 flex items-center gap-1">
            <Clock className="w-3 h-3" />
            Pending
          </span>
        );
      case 'expired':
        return (
          <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase tracking-wide bg-zinc-900 border border-zinc-700/60 text-zinc-400 flex items-center gap-1">
            <Clock className="w-3 h-3" />
            Expired
          </span>
        );
      case 'needs_review':
        return (
          <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase tracking-wide bg-amber-950/90 border border-amber-700/60 text-amber-300 flex items-center gap-1">
            <AlertCircle className="w-3 h-3" />
            Review
          </span>
        );
      case 'failed':
        return (
          <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase tracking-wide bg-rose-950/90 border border-rose-700/60 text-rose-300 flex items-center gap-1">
            <XCircle className="w-3 h-3" />
            Failed
          </span>
        );
      default:
        return null;
    }
  };

  const getDeliveryBadge = (order: UserOrderRecord) => {
    if (order.status !== 'verified') return null;
    const d = order.deliveryStatus || 'pending';
    if (d === 'delivered') {
      return (
        <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-purple-950/90 border border-purple-600/60 text-purple-200">
          Delivered in Bot DM
        </span>
      );
    }
    if (d === 'pending_claim') {
      return (
        <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-amber-950/90 border border-amber-600/60 text-amber-200">
          Pending Claim in Bot
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded-md text-[10px] font-mono bg-zinc-900 border border-zinc-700 text-zinc-300">
        DM Queue: {d}
      </span>
    );
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6 text-left">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400 hover:text-white transition-colors cursor-pointer px-3 py-2 rounded-lg hover:bg-purple-950/40"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Home</span>
        </button>

        <div className="flex items-center gap-2">
          <a
            href={`https://t.me/${SUPPORT_BOT_HANDLE}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300 hover:text-emerald-200 transition-colors px-3 py-2 rounded-lg bg-emerald-950/40 border border-emerald-700/50"
          >
            <LifeBuoy className="w-3.5 h-3.5" />
            <span>Support (@{SUPPORT_BOT_HANDLE})</span>
          </a>

          <button
            onClick={handleManualRefresh}
            disabled={refreshing}
            className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400 hover:text-white transition-colors cursor-pointer px-3 py-2 rounded-lg hover:bg-purple-950/40 disabled:opacity-40"
            title="Refresh order & DM delivery status"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-purple-400' : ''}`} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Header */}
      <div className="space-y-2">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-purple-400">
          <Package className="w-4 h-4" />
          <span>My Purchase History · All-in-One DM Pack</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold text-white font-['Outfit']">
          My Orders
        </h1>
        <p className="text-xs sm:text-sm text-zinc-400">
          Verified orders automatically deliver 480p, 720p &amp; 1080p multi-language files in{' '}
          <strong className="text-purple-200">@{BOT_HANDLE}</strong> DM.
          {tgUserId ? ` Synced with TG #${tgUserId}.` : ''}
        </p>
      </div>

      {/* Search by Order ID or 12-Digit UTR */}
      <div className="p-4 rounded-xl bg-[#0e0a19] border border-purple-950/60 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span className="text-xs font-semibold text-white">Recover an order by Order ID or 12-digit UTR</span>
        </div>
        <form onSubmit={handleSearchByOrderId} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={searchOrderId}
            onChange={(e) => {
              setSearchOrderId(e.target.value);
              if (searchError) setSearchError(null);
            }}
            placeholder="e.g. FLX-MV9HMH-LKXM or 12-digit UTR"
            className="flex-1 px-3 py-2.5 bg-[#140f24] border border-purple-950/70 focus:border-purple-500 rounded-xl text-xs sm:text-sm text-white placeholder-zinc-500 font-mono focus:outline-none"
          />
          <button
            type="submit"
            disabled={searchLoading}
            className="px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:bg-purple-950 disabled:text-zinc-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {searchLoading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Searching...</span>
              </>
            ) : (
              <>
                <Search className="w-3.5 h-3.5" />
                <span>Find Order</span>
              </>
            )}
          </button>
        </form>
        {searchNotice && (
          <div className="flex items-center gap-2 text-[11px] text-emerald-200 bg-emerald-950/40 border border-emerald-700/60 px-3 py-2 rounded-lg">
            <Check className="w-3.5 h-3.5 shrink-0" />
            <span>{searchNotice}</span>
          </div>
        )}
        {searchError && (
          <div className="flex items-center gap-2 text-[11px] text-rose-300 bg-rose-950/40 border border-rose-800/60 px-3 py-2 rounded-lg">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{searchError}</span>
          </div>
        )}
      </div>

      {/* Orders list */}
      {loading ? (
        <div className="py-16 text-center space-y-3">
          <Loader2 className="w-8 h-8 text-purple-500 animate-spin mx-auto" />
          <p className="text-xs text-zinc-400 font-mono">Loading your orders...</p>
        </div>
      ) : orders.length === 0 ? (
        <div className="py-16 text-center space-y-3 p-6 rounded-2xl bg-[#0e0a19] border border-purple-950/60">
          <Package className="w-12 h-12 text-zinc-600 mx-auto" />
          <h3 className="text-base font-bold text-white font-['Outfit']">
            No Orders Yet
          </h3>
          <p className="text-xs text-zinc-400 max-w-sm mx-auto leading-relaxed">
            You haven&apos;t purchased any movies yet. Buy one to receive the 480p/720p/1080p pack in @{BOT_HANDLE}.
          </p>
          <button
            onClick={onBack}
            className="mt-2 px-4 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-violet-700 hover:from-purple-500 hover:to-violet-600 text-white text-xs font-semibold cursor-pointer transition-colors"
          >
            Browse Movies
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order, index) => {
            const isVerified = order.status === 'verified';
            const claimUrl =
              order.claimDeepLink || `https://t.me/${BOT_HANDLE}?start=claim_${order.orderId}`;
            const orderNumber = orders.length - index;
            const isRedelivering = redeliveringId === order.orderId;
            const isFeedbackOpen = feedbackOrderId === order.orderId;
            const isRated = !!ratedOrderIds[order.orderId];

            return (
              <div
                key={order.orderId}
                className={`rounded-2xl p-4 sm:p-5 border transition-all ${
                  isVerified
                    ? 'bg-gradient-to-br from-emerald-950/20 to-[#0e0a19] border-emerald-800/50'
                    : 'bg-[#0e0a19] border-purple-950/60'
                }`}
              >
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-purple-950/90 border border-purple-700/60 text-purple-200">
                        #{orderNumber}
                      </span>
                      <h3 className="font-bold text-white text-base font-['Outfit'] truncate">
                        {order.movieTitle}
                      </h3>
                      {getStatusBadge(order.status)}
                      {getDeliveryBadge(order)}
                    </div>
                    <div className="text-[11px] text-zinc-400 font-mono flex flex-wrap items-center gap-x-2">
                      <span>
                        Order: <strong className="text-purple-300">{order.orderId}</strong>
                      </span>
                      <span>·</span>
                      <span className="text-white font-bold">
                        ₹{Number(order.payableAmount || 0).toFixed(2)}
                      </span>
                      {(order.verifiedAt || order.createdAt) && (
                        <>
                          <span>·</span>
                          <span>
                            {new Date(order.verifiedAt || order.createdAt).toLocaleDateString()}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 self-end sm:self-auto shrink-0">
                    {isVerified ? (
                      <>
                        <a
                          href={claimUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-2 rounded-lg bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-500 hover:to-emerald-600 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>
                            {order.deliveryStatus === 'pending_claim'
                              ? 'Open Bot & Claim'
                              : 'Open Bot DM'}
                          </span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <button
                          type="button"
                          disabled={isRedelivering}
                          onClick={() => handleRedeliverOrder(order)}
                          className="px-2.5 py-2 rounded-lg bg-[#160f29] hover:bg-purple-950/80 border border-purple-700/60 text-purple-200 text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          title="Rate-limited DM re-delivery"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isRedelivering ? 'animate-spin' : ''}`} />
                          <span>{isRedelivering ? 'Sending...' : 'Re-send'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isRated}
                          onClick={() => {
                            setFeedbackOrderId(isFeedbackOpen ? null : order.orderId);
                            setPrintRating(5);
                            setAudioOk(true);
                            setFeedbackNote('');
                          }}
                          className="px-2.5 py-2 rounded-lg bg-amber-950/40 hover:bg-amber-900/50 border border-amber-700/50 text-amber-200 text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                        >
                          <Star className="w-3.5 h-3.5" />
                          <span>{isRated ? 'Rated' : 'Rate'}</span>
                        </button>
                      </>
                    ) : (
                      <span className="text-[10px] text-zinc-500 font-mono px-2 py-1 rounded-md bg-zinc-900/60 border border-zinc-800">
                        Payment pending
                      </span>
                    )}

                    <button
                      onClick={() => handleRemoveOrder(order.orderId)}
                      className="p-2 text-zinc-500 hover:text-rose-400 hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                      title="Remove from my list"
                    >
                      <XCircle className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {isVerified && isFeedbackOpen && !isRated && (
                  <div className="mt-3 pt-3 border-t border-purple-900/50 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-300 font-semibold">Print Quality</span>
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
                      <span>Audio &amp; subtitles OK</span>
                    </label>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={feedbackNote}
                        onChange={(e) => setFeedbackNote(e.target.value)}
                        placeholder="Optional 1-line note..."
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-black/50 border border-purple-900/60 text-white"
                      />
                      <button
                        type="button"
                        disabled={feedbackSaving}
                        onClick={() => handleSubmitFeedback(order.orderId)}
                        className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {feedbackSaving ? 'Saving...' : 'Submit'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {orders.length > 0 && (
        <div className="p-3.5 rounded-xl bg-purple-950/20 border border-purple-900/40 text-[11px] text-zinc-400 leading-relaxed text-center">
          Orders auto-sync via Telegram Mini App ID &amp; browser storage (initData header attached: {getTelegramInitData() ? 'active' : 'browser'}).
        </div>
      )}
    </div>
  );
};
