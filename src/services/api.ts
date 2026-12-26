import {
  Movie,
  TelegramConfig,
  UpiPaymentOrder,
  UpiConfig,
  UtrVerificationResponse,
  GmailConfigStatus,
  GmailConnectionTestResult,
  FamPayDiagnosticResult,
  DiagnosticEmailSummary,
  PaymentVerificationScanResponse,
  PosterUploadResponse,
  TelegramMiniAppUser,
} from '../types';

const TOKEN_KEY = 'flixvault_admin_token';
const TG_INIT_DATA_KEY = 'flixvault_tg_init_data';

let runtimeInitData = '';

export function setTelegramInitData(initData: string | null | undefined) {
  const clean = (initData || '').trim();
  runtimeInitData = clean;
  try {
    if (clean) {
      sessionStorage.setItem(TG_INIT_DATA_KEY, clean);
    } else {
      sessionStorage.removeItem(TG_INIT_DATA_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getTelegramInitData(): string {
  if (runtimeInitData) return runtimeInitData;
  try {
    const fromSession = sessionStorage.getItem(TG_INIT_DATA_KEY);
    if (fromSession) {
      runtimeInitData = fromSession;
      return fromSession;
    }
  } catch {
    // Ignore storage errors
  }
  const sdkInitData = (window as any)?.Telegram?.WebApp?.initData;
  if (typeof sdkInitData === 'string' && sdkInitData.trim()) {
    runtimeInitData = sdkInitData.trim();
    return runtimeInitData;
  }
  return '';
}

function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function setStoredToken(token: string | null) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // Ignore
  }
}

function attachTelegramHeaders(headers: Headers) {
  const initData = getTelegramInitData();
  if (initData && !headers.has('X-Telegram-Init-Data')) {
    headers.set('X-Telegram-Init-Data', initData);
  }
}

async function fetchWithAuth(url: string, options: RequestInit = {}): Promise<Response> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});

  if (!(options.body instanceof FormData)) {
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
  }

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  attachTelegramHeaders(headers);

  return fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });
}

async function fetchWithMiniAppContext(url: string, options: RequestInit = {}): Promise<Response> {
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  attachTelegramHeaders(headers);

  return fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });
}

async function parseResponse<T = any>(res: Response, defaultError: string): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');

  if (isJson) {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err: any = new Error(data.error || data.message || `${defaultError} (HTTP ${res.status})`);
      if (data.code) err.code = data.code;
      if (data.order) err.order = data.order;
      throw err;
    }
    return data;
  }

  const rawText = await res.text().catch(() => '');
  const cleanSnippet = rawText
    ? rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150)
    : res.statusText || 'Unexpected non-JSON response';

  if (!res.ok) {
    throw new Error(`${defaultError} (HTTP ${res.status}: ${cleanSnippet})`);
  }

  return { success: true, text: rawText } as unknown as T;
}

export interface CreateOrderPayload {
  movieId: string;
  qrId?: string;
  packId?: string;
  telegramUserId?: string | number;
  telegramUsername?: string;
  telegramUser?: TelegramMiniAppUser | null;
  initData?: string;
  referralCode?: string;
  creditApplied?: number;
  useWallet?: boolean;
}

export interface FlixCoinLedgerEntry {
  _id?: string;
  type: 'credit' | 'debit' | 'referral_bonus' | 'order_spend' | 'topup';
  amount: number;
  balanceAfter: number;
  refId?: string;
  note?: string;
  createdAt?: string;
}

export interface GroupedMovieRequest {
  _id: string;
  sampleTitle: string;
  count: number;
  lastRequestedAt: string;
  telegramUserIds?: string[];
}

export interface BulkImportMovieItem extends Partial<Movie> {
  mediaType?: 'movie' | 'series';
}

export interface BulkImportResult {
  success: boolean;
  created: number;
  updated: number;
  failed: number;
  warnings: string[];
}

export const api = {
  // ========== TELEGRAM MINI APP CONTEXT ==========
  setTelegramInitData,
  getTelegramInitData,

  // ========== PUBLIC ==========
  async getPublicMovies(params?: {
    language?: string;
    search?: string;
    trending?: boolean;
  }): Promise<{ movies: Movie[]; storage: string }> {
    const qs = new URLSearchParams();
    if (params?.language) qs.set('language', params.language);
    if (params?.search) qs.set('search', params.search);
    if (params?.trending) qs.set('trending', '1');
    const query = qs.toString() ? `?${qs.toString()}` : '';
    const res = await fetchWithMiniAppContext(`/api/movies${query}`);
    return parseResponse(res, 'Failed to load movies');
  },

  async getPublicSettings(): Promise<{
    featuredMovieId: string;
    storefrontMaxTitles: number;
    upiConfig?: UpiConfig;
    announcementText?: string;
    announcementEnabled?: boolean;
    botHandle?: string;
  }> {
    const res = await fetchWithMiniAppContext('/api/settings');
    return parseResponse(res, 'Failed to load storefront settings');
  },

  async checkHealth(): Promise<{ status: string; database: any; paymentMode?: string }> {
    const res = await fetchWithMiniAppContext('/api/health');
    return parseResponse(res, 'Health check failed');
  },

  // ========== UPI ORDERS, WALLET CHECKOUT, DM DELIVERY & RECOVERY ==========
  async createUpiOrder(
    movieIdOrPayload: string | CreateOrderPayload,
    qrId?: string
  ): Promise<{ success: boolean; order: UpiPaymentOrder }> {
    const payload: CreateOrderPayload =
      typeof movieIdOrPayload === 'string'
        ? { movieId: movieIdOrPayload, ...(qrId ? { qrId } : {}) }
        : movieIdOrPayload;

    const initData = payload.initData || getTelegramInitData();

    const res = await fetchWithMiniAppContext('/api/orders/create', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        ...(initData ? { initData } : {}),
      }),
    });
    return parseResponse(res, 'Failed to generate UPI payment order');
  },

  async verifyOrderUtr(
    orderId: string,
    utr: string,
    telegramUserId?: string | number
  ): Promise<UtrVerificationResponse> {
    const initData = getTelegramInitData();
    const res = await fetchWithMiniAppContext(
      `/api/orders/${encodeURIComponent(orderId)}/verify-utr`,
      {
        method: 'POST',
        body: JSON.stringify({
          utr,
          ...(telegramUserId ? { telegramUserId } : {}),
          ...(initData ? { initData } : {}),
        }),
      }
    );
    return parseResponse<UtrVerificationResponse>(res, 'Failed to verify UTR');
  },

  async getOrderStatus(orderId: string): Promise<UpiPaymentOrder> {
    const res = await fetchWithMiniAppContext(`/api/orders/${encodeURIComponent(orderId)}`);
    return parseResponse(res, 'Failed to retrieve order status');
  },

  async recoverOrders(payload: {
    orderIds?: string[];
    utr?: string;
    telegramUserId?: string | number;
  }): Promise<{ success: boolean; orders: UpiPaymentOrder[] }> {
    const initData = getTelegramInitData();
    const res = await fetchWithMiniAppContext('/api/orders/recover', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        ...(initData ? { initData } : {}),
      }),
    });
    return parseResponse(res, 'Failed to recover orders');
  },

  async requestRedelivery(orderId: string): Promise<{
    success: boolean;
    deliveryStatus?: string;
    claimUrl?: string;
    cooldownRemainingSec?: number;
    message?: string;
  }> {
    const initData = getTelegramInitData();
    const res = await fetchWithMiniAppContext(
      `/api/orders/${encodeURIComponent(orderId)}/redeliver`,
      {
        method: 'POST',
        body: JSON.stringify({ ...(initData ? { initData } : {}) }),
      }
    );
    return parseResponse(res, 'Failed to request DM redelivery');
  },

  // ========== PROFILE, FLIX COIN WALLET, WATCHLIST & REFERRAL ==========
  async toggleWatchlist(movieId: string): Promise<{
    success: boolean;
    watchlist: string[];
    notifyEnabled?: boolean;
  }> {
    const initData = getTelegramInitData();
    const res = await fetchWithMiniAppContext('/api/user/watchlist/toggle', {
      method: 'POST',
      body: JSON.stringify({ movieId, ...(initData ? { initData } : {}) }),
    });
    return parseResponse(res, 'Failed to update watchlist');
  },

  async getUserCredits(): Promise<{
    success: boolean;
    creditBalance: number;
    referralCode?: string;
    referralLink?: string;
    referralCount?: number;
    watchlist?: string[];
  }> {
    const initData = getTelegramInitData();
    const qs = initData ? `?initData=${encodeURIComponent(initData)}` : '';
    const res = await fetchWithMiniAppContext(`/api/user/credits${qs}`);
    return parseResponse(res, 'Failed to load referral credits');
  },

  async getWalletLedger(): Promise<{
    success: boolean;
    balance: number;
    rate: string;
    entries: FlixCoinLedgerEntry[];
  }> {
    const initData = getTelegramInitData();
    const qs = initData ? `?initData=${encodeURIComponent(initData)}` : '';
    const res = await fetchWithMiniAppContext(`/api/user/wallet/ledger${qs}`);
    return parseResponse(res, 'Failed to load Flix Coin ledger');
  },

  async createWalletTopup(amount: 50 | 100 | 200 | 500): Promise<{
    success: boolean;
    order: UpiPaymentOrder;
  }> {
    const initData = getTelegramInitData();
    const res = await fetchWithMiniAppContext('/api/user/wallet/topup', {
      method: 'POST',
      body: JSON.stringify({ amount, ...(initData ? { initData } : {}) }),
    });
    return parseResponse(res, 'Failed to create Flix Coin top-up');
  },

  // ========== MOVIE REQUESTS & QUICK FEEDBACK ==========
  async submitMovieRequest(
    title: string,
    note?: string
  ): Promise<{ success: boolean; normalizedKey: string; count: number }> {
    const initData = getTelegramInitData();
    const res = await fetchWithMiniAppContext('/api/requests', {
      method: 'POST',
      body: JSON.stringify({ title, note, ...(initData ? { initData } : {}) }),
    });
    return parseResponse(res, 'Failed to submit movie request');
  },

  async submitOrderFeedback(
    orderId: string,
    payload: { printRating: number; audioOk: boolean; note?: string }
  ): Promise<{ success: boolean; feedback: any }> {
    const initData = getTelegramInitData();
    const res = await fetchWithMiniAppContext(
      `/api/orders/${encodeURIComponent(orderId)}/feedback`,
      {
        method: 'POST',
        body: JSON.stringify({ ...payload, ...(initData ? { initData } : {}) }),
      }
    );
    return parseResponse(res, 'Failed to submit feedback');
  },

  // ========== ADMIN AUTH ==========
  async loginAdmin(accessCode: string): Promise<{ success: boolean; token?: string }> {
    const res = await fetchWithAuth('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ accessCode }),
    });

    const data = await parseResponse<{ success: boolean; token?: string }>(
      res,
      'Invalid access code'
    );

    if (data.token) setStoredToken(data.token);
    return data;
  },

  async logoutAdmin(): Promise<void> {
    setStoredToken(null);
    try {
      await fetchWithAuth('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore
    }
  },

  async checkAdminSession(): Promise<boolean> {
    try {
      const res = await fetchWithAuth('/api/auth/me');
      if (!res.ok) return false;
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) return false;
      const data = await res.json();
      return !!data.authenticated;
    } catch {
      return false;
    }
  },

  // ========== ADMIN DB ==========
  async getDbStatus(): Promise<{ success: boolean; dbStatus: any }> {
    const res = await fetchWithAuth('/api/admin/db/status');
    return parseResponse(res, 'Failed to retrieve database status');
  },

  async retryDbConnection(): Promise<{ success: boolean; dbStatus: any; error?: string }> {
    const res = await fetchWithAuth('/api/admin/db/retry', { method: 'POST' });
    return parseResponse(res, 'Failed to retry database connection');
  },

  // ========== ADMIN MOVIES & BULK IMPORT ==========
  async getAdminMovies(): Promise<{ movies: Movie[]; storage: string }> {
    const res = await fetchWithAuth('/api/admin/movies');
    return parseResponse(res, 'Failed to fetch admin movies');
  },

  async bulkImportMovies(items: BulkImportMovieItem[]): Promise<BulkImportResult> {
    const res = await fetchWithAuth('/api/admin/movies/bulk-import', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
    return parseResponse<BulkImportResult>(res, 'Failed to bulk import movies');
  },

  async createMovie(movie: Partial<Movie>): Promise<Movie> {
    const res = await fetchWithAuth('/api/admin/movies', {
      method: 'POST',
      body: JSON.stringify(movie),
    });
    const data = await parseResponse<{ movie: Movie }>(res, 'Failed to create movie');
    return data.movie;
  },

  async updateMovie(id: string, movie: Partial<Movie>): Promise<Movie> {
    const res = await fetchWithAuth(`/api/admin/movies/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(movie),
    });
    const data = await parseResponse<{ movie: Movie }>(res, 'Failed to update movie');
    return data.movie;
  },

  async regenerateMovieDeliveryCode(id: string): Promise<{ success: boolean; deliveryCode: string; movie?: Movie }> {
    const res = await fetchWithAuth(
      `/api/admin/movies/${encodeURIComponent(id)}/regenerate-code`,
      { method: 'POST' }
    );
    return parseResponse(res, 'Failed to regenerate FLX delivery code');
  },

  async deleteMovie(id: string): Promise<void> {
    const res = await fetchWithAuth(`/api/admin/movies/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    await parseResponse(res, 'Failed to delete movie');
  },

  async setFeaturedMovie(id: string): Promise<Movie> {
    const res = await fetchWithAuth(`/api/admin/movies/${encodeURIComponent(id)}/feature`, {
      method: 'PATCH',
    });
    const data = await parseResponse<{ movie: Movie }>(res, 'Failed to set featured movie');
    return data.movie;
  },

  async toggleMovieStatus(id: string): Promise<Movie> {
    const res = await fetchWithAuth(`/api/admin/movies/${encodeURIComponent(id)}/toggle`, {
      method: 'PATCH',
    });
    const data = await parseResponse<{ movie: Movie }>(res, 'Failed to toggle movie status');
    return data.movie;
  },

  // ========== ADMIN REQUESTS & FEEDBACK ==========
  async getAdminMovieRequests(): Promise<{ success: boolean; requests: GroupedMovieRequest[] }> {
    const res = await fetchWithAuth('/api/admin/requests');
    return parseResponse(res, 'Failed to load movie requests');
  },

  async fulfillMovieRequest(
    normalizedKey: string,
    payload: { movieTitle: string; movieId?: string }
  ): Promise<{ success: boolean; fulfilledCount: number; notified: number }> {
    const res = await fetchWithAuth(
      `/api/admin/requests/${encodeURIComponent(normalizedKey)}/fulfill`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return parseResponse(res, 'Failed to fulfill movie request');
  },

  async getAdminFeedbackSummary(): Promise<{
    success: boolean;
    count: number;
    avgRating: number;
    lowAlerts: any[];
    recent: any[];
  }> {
    const res = await fetchWithAuth('/api/admin/feedback/summary');
    return parseResponse(res, 'Failed to load feedback summary');
  },

  // ========== ADMIN SETTINGS ==========
  async getAdminSettings(): Promise<{ settings: any; database: any }> {
    const res = await fetchWithAuth('/api/admin/settings');
    return parseResponse(res, 'Failed to load admin settings');
  },

  async updateAdminSettings(settings: Partial<TelegramConfig> | any): Promise<any> {
    const res = await fetchWithAuth('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
    const data = await parseResponse<{ settings: any }>(res, 'Failed to update settings');
    return data.settings;
  },

  // ========== ADMIN ORDERS & MANUAL OVERRIDE ==========
  async getAdminOrders(): Promise<{ orders: UpiPaymentOrder[]; count: number }> {
    const res = await fetchWithAuth('/api/admin/orders');
    return parseResponse(res, 'Failed to load orders');
  },

  async manualVerifyAndDeliverOrder(
    orderId: string,
    note?: string
  ): Promise<{ success: boolean; order: UpiPaymentOrder }> {
    const res = await fetchWithAuth(
      `/api/admin/orders/${encodeURIComponent(orderId)}/verify-and-deliver`,
      {
        method: 'POST',
        body: JSON.stringify({ note }),
      }
    );
    return parseResponse(res, 'Failed to verify and deliver order');
  },

  // ========== UPI CONFIG ==========
  async getUpiConfig(): Promise<{ upiConfig: UpiConfig }> {
    const res = await fetchWithAuth('/api/admin/upi-config');
    return parseResponse(res, 'Failed to load UPI configuration');
  },

  async updateUpiConfig(upiConfig: Partial<UpiConfig>): Promise<{ success: boolean; upiConfig: UpiConfig }> {
    const res = await fetchWithAuth('/api/admin/upi-config', {
      method: 'PUT',
      body: JSON.stringify(upiConfig),
    });
    return parseResponse(res, 'Failed to update UPI configuration');
  },

  // ========== GMAIL ==========
  async getGmailStatus(): Promise<GmailConfigStatus> {
    const res = await fetchWithAuth('/api/admin/gmail/status');
    return parseResponse(res, 'Failed to load Gmail status');
  },

  async testGmailConnection(): Promise<GmailConnectionTestResult> {
    const res = await fetchWithAuth('/api/admin/gmail/test-connection', { method: 'POST' });
    return parseResponse(res, 'Gmail connection test failed');
  },

  async diagnoseGmailParser(payload: {
    from?: string;
    subject?: string;
    text?: string;
    html?: string;
    date?: string;
  }): Promise<{ success: boolean; result: FamPayDiagnosticResult }> {
    const res = await fetchWithAuth('/api/admin/gmail/diagnose-parser', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseResponse(res, 'Diagnostic parse failed');
  },

  async getRecentEmailAlerts(limit: number = 10): Promise<{
    success: boolean;
    count: number;
    emails: DiagnosticEmailSummary[];
    error?: string;
  }> {
    const res = await fetchWithAuth(`/api/admin/gmail/recent-alerts?limit=${limit}`);
    return parseResponse(res, 'Failed to load email alerts');
  },

  // ========== PAYMENT VERIFICATION ==========
  async verifyPayments(limit: number = 20): Promise<PaymentVerificationScanResponse> {
    const res = await fetchWithAuth('/api/admin/orders/verify-payments', {
      method: 'POST',
      body: JSON.stringify({ limit }),
    });
    return parseResponse(res, 'Payment verification failed');
  },

  async verifySpecificOrder(orderId: string): Promise<{
    success: boolean;
    order: UpiPaymentOrder | null;
    scanResult: PaymentVerificationScanResponse;
  }> {
    const res = await fetchWithAuth(`/api/admin/orders/${encodeURIComponent(orderId)}/verify`, {
      method: 'POST',
    });
    return parseResponse(res, 'Order verification failed');
  },

  async resolveOrderReview(
    orderId: string,
    action: 'approve' | 'reject',
    note?: string,
    utr?: string
  ): Promise<{ success: boolean; order: UpiPaymentOrder }> {
    const res = await fetchWithAuth(
      `/api/admin/orders/${encodeURIComponent(orderId)}/resolve-review`,
      {
        method: 'POST',
        body: JSON.stringify({ action, note, utr }),
      }
    );
    return parseResponse(res, 'Failed to update review status');
  },

  async simulateAlertVerification(payload: {
    from?: string;
    subject?: string;
    text?: string;
    html?: string;
    date?: string;
    orderId?: string;
  }): Promise<{
    success: boolean;
    parsedAlert: FamPayDiagnosticResult;
    verificationResult: any;
    order: UpiPaymentOrder;
  }> {
    const res = await fetchWithAuth('/api/admin/orders/simulate-alert-verification', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseResponse(res, 'Simulation failed');
  },

  // ========== POSTER UPLOAD (Base64) ==========
  async uploadMoviePoster(
    movieId: string,
    file: File
  ): Promise<{
    success: boolean;
    movie: Movie;
    posterUrl: string;
    message: string;
  }> {
    const imageBase64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });

    const res = await fetchWithAuth(
      `/api/admin/movies/${encodeURIComponent(movieId)}/poster`,
      {
        method: 'POST',
        body: JSON.stringify({
          imageBase64,
          filename: file.name,
          contentType: file.type || 'image/jpeg',
        }),
      }
    );

    return parseResponse(res, 'Failed to upload poster');
  },

  // Legacy method — kept for compatibility
  async uploadPoster(file: File): Promise<PosterUploadResponse> {
    throw new Error('Use uploadMoviePoster(movieId, file) instead');
  },

  async removeMoviePoster(
    movieId: string
  ): Promise<{ success: boolean; movie: Movie; message: string }> {
    const res = await fetchWithAuth(
      `/api/admin/movies/${encodeURIComponent(movieId)}/poster`,
      { method: 'DELETE' }
    );
    return parseResponse(res, 'Failed to remove poster');
  },
};
