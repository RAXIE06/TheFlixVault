import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Home,
  LayoutGrid,
  Package,
  User,
  Search,
  Play,
  Headphones,
  Globe,
  ChevronRight,
  Crown,
  Sparkles,
  X,
} from 'lucide-react';
import { Movie, TelegramConfig, InfoModalContent, TelegramMiniAppUser } from './types';
import {
  INITIAL_TELEGRAM_CONFIG,
  resolveFeaturedMovie,
  resolveSecondaryMovies,
} from './data/movies';
import { api, setTelegramInitData, FlixCoinLedgerEntry } from './services/api';
import { MovieDetailsModal } from './components/MovieDetailsModal';
import { PurchaseModal } from './components/PurchaseModal';
import { AdminAccessModal } from './components/AdminAccessModal';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { InfoModal } from './components/InfoModal';
import { Footer } from './components/Footer';
import { MyOrdersPage } from './components/MyOrdersPage';
import { SplashScreen } from './components/SplashScreen';
import { MoviePosterArt } from './components/MoviePosterArt';
import {
  AppLanguage,
  getSavedLanguage,
  saveLanguagePreference,
} from './i18n/translations';

const LOCAL_FALLBACK_MOVIES: Movie[] = [];

function initTelegramWebApp(): {
  isMiniApp: boolean;
  tgUser: TelegramMiniAppUser | null;
  startParam: string;
} {
  const tg = (window as any)?.Telegram?.WebApp;
  if (!tg) {
    return { isMiniApp: false, tgUser: null, startParam: '' };
  }

  try {
    tg.ready();
    tg.expand();
    if (typeof tg.setHeaderColor === 'function') tg.setHeaderColor('#08070d');
    if (typeof tg.setBackgroundColor === 'function') tg.setBackgroundColor('#08070d');
  } catch {
    // Ignore SDK methods unsupported in older clients
  }

  const rawInitData = typeof tg.initData === 'string' ? tg.initData : '';
  if (rawInitData) {
    setTelegramInitData(rawInitData);
  }

  const unsafeUser = tg.initDataUnsafe?.user || null;
  const tgUser: TelegramMiniAppUser | null = unsafeUser?.id
    ? {
        id: Number(unsafeUser.id),
        first_name: unsafeUser.first_name || '',
        last_name: unsafeUser.last_name || '',
        username: unsafeUser.username || '',
        language_code: unsafeUser.language_code || '',
      }
    : null;

  const startParam = String(tg.initDataUnsafe?.start_param || '').trim();
  return { isMiniApp: Boolean(rawInitData || tgUser), tgUser, startParam };
}

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [language, setLanguage] = useState<AppLanguage>(() => getSavedLanguage());
  const [movies, setMovies] = useState<Movie[]>([]);
  const [adminMovies, setAdminMovies] = useState<Movie[]>([]);
  const [telegramConfig, setTelegramConfig] = useState<TelegramConfig>(INITIAL_TELEGRAM_CONFIG);
  const [announcement, setAnnouncement] = useState<string | undefined>(undefined);
  const [announcementEnabled, setAnnouncementEnabled] = useState(true);
  const [storageSource, setStorageSource] = useState<string>('loading');
  const [dbStatus, setDbStatus] = useState<any>(null);

  const [selectedLanguageFilter, setSelectedLanguageFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [trendingOnly, setTrendingOnly] = useState<boolean>(false);
  const [showAllMovies, setShowAllMovies] = useState<boolean>(false);
  const [watchlistIds, setWatchlistIds] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('flixvault_watchlist') || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });

  // Flix Coin (1 FC = ₹1) Wallet & Referral State
  const [flixCoinBalance, setFlixCoinBalance] = useState<number>(0);
  const [referralLink, setReferralLink] = useState<string>('');
  const [referralCount, setReferralCount] = useState<number>(0);
  const [walletOpen, setWalletOpen] = useState<boolean>(false);
  const [walletLedger, setWalletLedger] = useState<FlixCoinLedgerEntry[]>([]);
  const [topupLoading, setTopupLoading] = useState<boolean>(false);
  const [walletMessage, setWalletMessage] = useState<string>('');

  // Movie Request Modal State
  const [requestOpen, setRequestOpen] = useState<boolean>(false);
  const [requestTitle, setRequestTitle] = useState<string>('');
  const [requestNote, setRequestNote] = useState<string>('');
  const [requestStatus, setRequestStatus] = useState<string>('');

  // Auto-Swipe Hero Index (2–3 featured movies)
  const [heroIndex, setHeroIndex] = useState<number>(0);
  const [heroPaused, setHeroPaused] = useState<boolean>(false);

  const [tgContext, setTgContext] = useState<{
    isMiniApp: boolean;
    tgUser: TelegramMiniAppUser | null;
    startParam: string;
  }>({ isMiniApp: false, tgUser: null, startParam: '' });

  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [adminPanelOpen, setAdminPanelOpen] = useState(false);
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false);

  const [detailsMovie, setDetailsMovie] = useState<Movie | null>(null);
  const [purchaseMovie, setPurchaseMovie] = useState<Movie | null>(null);
  const [infoModalContent, setInfoModalContent] = useState<InfoModalContent | null>(null);

  const handleChangeLanguage = useCallback((nextLang: AppLanguage) => {
    setLanguage(nextLang);
    saveLanguagePreference(nextLang);
  }, []);

  // ROUTING
  const [currentRoute, setCurrentRoute] = useState<string>(() =>
    window.location.hash.replace('#', '') || '/'
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchQuery.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const ctx = initTelegramWebApp();
    setTgContext(ctx);

    if (ctx.startParam === 'orders' || ctx.startParam === 'my-orders') {
      window.location.hash = '/my-orders';
      setCurrentRoute('/my-orders');
    }
  }, []);

  useEffect(() => {
    const handleHashChange = () =>
      setCurrentRoute(window.location.hash.replace('#', '') || '/');
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const navigateTo = useCallback((route: string) => {
    window.location.hash = route;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const triggerHaptic = useCallback((style: 'light' | 'medium' = 'light') => {
    try {
      (window as any)?.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.(style);
    } catch {
      // Ignore outside Telegram WebView
    }
  }, []);

  // LOAD STOREFRONT
  const loadPublicStorefront = useCallback(async () => {
    const fetchWithRetry = async (attempt: number): Promise<any> => {
      try {
        const [moviesRes, healthRes] = await Promise.all([
          api.getPublicMovies({
            language: selectedLanguageFilter !== 'all' ? selectedLanguageFilter : undefined,
            search: debouncedSearch || undefined,
            trending: trendingOnly,
          }),
          api.checkHealth(),
        ]);
        return { moviesRes, healthRes };
      } catch (err) {
        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, 1500));
          return fetchWithRetry(attempt + 1);
        }
        throw err;
      }
    };

    try {
      const { moviesRes, healthRes } = await fetchWithRetry(1);

      if (moviesRes?.movies) {
        setMovies((prev) => (moviesRes.movies.length > 0 ? moviesRes.movies : prev));
        setStorageSource(moviesRes.storage || 'mongodb');
      }
      if (healthRes?.database) setDbStatus(healthRes.database);
    } catch {
      setMovies((prev) => (prev.length > 0 ? prev : LOCAL_FALLBACK_MOVIES));
      setStorageSource('offline');
      setDbStatus({ connected: false, fallback: true });
    }
  }, [selectedLanguageFilter, debouncedSearch, trendingOnly]);

  // LOAD ANNOUNCEMENT & BOT HANDLE
  const loadAnnouncement = useCallback(async () => {
    try {
      const res = await fetch('/api/settings/announcement');
      if (res.ok) {
        const data = await res.json();
        if (data.text) setAnnouncement(data.text);
        if (typeof data.enabled === 'boolean') setAnnouncementEnabled(data.enabled);
        return;
      }
    } catch {
      // Fallback below
    }

    try {
      const settingsRes: any = await api.getPublicSettings();
      if (settingsRes?.announcementText) {
        setAnnouncement(settingsRes.announcementText);
      }
      if (typeof settingsRes?.announcementEnabled === 'boolean') {
        setAnnouncementEnabled(settingsRes.announcementEnabled);
      }
      if (settingsRes?.botHandle) {
        setTelegramConfig((prev) => ({
          ...prev,
          botUsername: settingsRes.botHandle,
        }));
      }
    } catch {
      // Ignore
    }
  }, []);

  const loadWalletAndProfile = useCallback(async () => {
    try {
      const credits = await api.getUserCredits();
      setFlixCoinBalance(Number(credits?.creditBalance || 0));
      if (credits?.referralLink) setReferralLink(credits.referralLink);
      setReferralCount(Number(credits?.referralCount || 0));
      if (Array.isArray(credits?.watchlist) && credits.watchlist.length > 0) {
        setWatchlistIds(credits.watchlist);
      }
    } catch {
      // Ignore outside Telegram context
    }
  }, []);

  const loadAdminData = useCallback(async () => {
    try {
      const [adminMoviesRes, settingsRes] = await Promise.all([
        api.getAdminMovies(),
        api.getAdminSettings(),
      ]);
      if (adminMoviesRes?.movies) setAdminMovies(adminMoviesRes.movies);
      if (settingsRes?.settings?.telegramConfig) {
        setTelegramConfig(settingsRes.settings.telegramConfig);
      }
    } catch (err) {
      console.warn('[FlixVault] Admin data unavailable:', err);
    }
  }, []);

  useEffect(() => {
    loadPublicStorefront();
    loadAnnouncement();
    loadWalletAndProfile();
    api.checkAdminSession().then(setIsAdminAuthenticated).catch(() => {});
  }, [loadPublicStorefront, loadAnnouncement, loadWalletAndProfile]);

  useEffect(() => {
    if (adminPanelOpen) loadAdminData();
  }, [adminPanelOpen, loadAdminData]);

  // Hero slides (top 3 featured/enabled movies) + auto-swipe
  const heroMovies = useMemo(() => {
    const featured = movies.filter((m: any) => m.isFeatured || (m as any).heroOrder > 0);
    const ordered = [...featured].sort(
      (a: any, b: any) => (a.heroOrder || 99) - (b.heroOrder || 99)
    );
    if (ordered.length >= 2) return ordered.slice(0, 3);
    const primary = resolveFeaturedMovie(movies);
    const fallback = movies.filter((m) => m.id !== primary?.id).slice(0, 2);
    return primary ? [primary, ...fallback] : [];
  }, [movies]);

  useEffect(() => {
    if (heroMovies.length <= 1 || heroPaused || currentRoute !== '/') return;
    const timer = window.setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % heroMovies.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [heroMovies.length, heroPaused, currentRoute]);

  const activeHeroMovie = heroMovies[heroIndex % Math.max(1, heroMovies.length)] || null;
  const primaryFeaturedMovie = activeHeroMovie || resolveFeaturedMovie(movies);

  const secondaryMovies = useMemo(() => {
    if (currentRoute === '/library') {
      return movies.filter((m) => watchlistIds.includes(m.id));
    }
    if (showAllMovies) return movies;
    return resolveSecondaryMovies(movies, primaryFeaturedMovie?.id);
  }, [movies, primaryFeaturedMovie, currentRoute, watchlistIds, showAllMovies]);

  const handleToggleWatchlist = useCallback(
    async (e: React.MouseEvent, movieId: string) => {
      e.stopPropagation();
      triggerHaptic('light');
      setWatchlistIds((prev) => {
        const next = prev.includes(movieId)
          ? prev.filter((id) => id !== movieId)
          : [...prev, movieId];
        try {
          localStorage.setItem('flixvault_watchlist', JSON.stringify(next));
        } catch {
          // Ignore
        }
        return next;
      });
      try {
        const res = await api.toggleWatchlist(movieId);
        if (Array.isArray(res?.watchlist)) {
          setWatchlistIds(res.watchlist);
        }
      } catch {
        // Keep optimistic local state
      }
    },
    [triggerHaptic]
  );

  const openWalletSheet = async () => {
    triggerHaptic('light');
    setWalletOpen(true);
    setWalletMessage('');
    try {
      const ledger = await api.getWalletLedger();
      setFlixCoinBalance(Number(ledger?.balance || 0));
      setWalletLedger(Array.isArray(ledger?.entries) ? ledger.entries : []);
    } catch {
      // Ignore
    }
  };

  const handleWalletTopup = async (amount: 50 | 100 | 200 | 500) => {
    setTopupLoading(true);
    setWalletMessage('');
    try {
      const res = await api.createWalletTopup(amount);
      const uri = res?.order?.upiPaymentUri || res?.order?.qrString || '';
      setWalletMessage(
        `Order ${res?.order?.orderId} created for ${amount} FC. Pay UPI & submit UTR in My Orders.`
      );
      if (uri) {
        try {
          await navigator.clipboard?.writeText(uri);
        } catch {}
      }
    } catch (err: any) {
      setWalletMessage(err?.message || 'Top-up failed');
    } finally {
      setTopupLoading(false);
    }
  };

  const handleSubmitMovieRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestTitle.trim()) return;
    setRequestStatus('Submitting...');
    try {
      const res = await api.submitMovieRequest(requestTitle.trim(), requestNote.trim());
      setRequestStatus(`Request recorded! Total demand for "${requestTitle.trim()}": ×${res.count}`);
      setRequestTitle('');
      setRequestNote('');
    } catch (err: any) {
      setRequestStatus(err?.message || 'Could not submit request');
    }
  };

  const handleAddMovie = async (newMovie: Movie) => {
    try {
      await api.createMovie(newMovie);
      await Promise.all([loadAdminData(), loadPublicStorefront()]);
    } catch (err: any) {
      console.error('Add movie failed:', err);
      setAdminMovies((prev) => [newMovie, ...prev]);
    }
  };

  const handleUpdateMovie = async (updatedMovie: Movie) => {
    try {
      await api.updateMovie(updatedMovie.id, updatedMovie);
      await Promise.all([loadAdminData(), loadPublicStorefront()]);
    } catch (err: any) {
      console.error('Update movie failed:', err);
      setAdminMovies((prev) => prev.map((m) => (m.id === updatedMovie.id ? updatedMovie : m)));
    }
  };

  const handleDeleteMovie = async (movieId: string) => {
    try {
      await api.deleteMovie(movieId);
      await Promise.all([loadAdminData(), loadPublicStorefront()]);
    } catch (err: any) {
      console.error('Delete movie failed:', err);
      setAdminMovies((prev) => prev.filter((m) => m.id !== movieId));
    }
  };

  const handleSetFeatured = async (movieId: string) => {
    try {
      await api.setFeaturedMovie(movieId);
      await Promise.all([loadAdminData(), loadPublicStorefront()]);
    } catch (err: any) {
      console.error('Set featured failed:', err);
      setAdminMovies((prev) => prev.map((m) => ({ ...m, isFeatured: m.id === movieId })));
    }
  };

  const handleToggleEnabled = async (movieId: string) => {
    try {
      await api.toggleMovieStatus(movieId);
      await Promise.all([loadAdminData(), loadPublicStorefront()]);
    } catch (err: any) {
      console.error('Toggle failed:', err);
      setAdminMovies((prev) =>
        prev.map((m) => (m.id === movieId ? { ...m, isEnabled: !m.isEnabled } : m))
      );
    }
  };

  const handleUpdateTelegramConfig = async (updated: Partial<TelegramConfig>) => {
    const newConfig = { ...telegramConfig, ...updated };
    setTelegramConfig(newConfig);
    try {
      await api.updateAdminSettings({ telegramConfig: newConfig });
    } catch (err) {
      console.warn('Settings save failed:', err);
    }
  };

  const handleAnnouncementSaved = (text: string, enabled: boolean) => {
    setAnnouncement(text);
    setAnnouncementEnabled(enabled);
  };

  const handleAdminAuthenticated = () => {
    setIsAdminAuthenticated(true);
    setAdminModalOpen(false);
    setAdminPanelOpen(true);
  };

  const handleOpenAdminAccess = useCallback(() => setAdminModalOpen(true), []);

  const handleAdminLogout = async () => {
    try {
      await api.logoutAdmin();
    } catch {
      // Ignore
    }
    setIsAdminAuthenticated(false);
    setAdminPanelOpen(false);
  };

  // SPLASH SCREEN
  if (showSplash) {
    return <SplashScreen onFinish={() => setShowSplash(false)} />;
  }

  // ADMIN PANEL
  if (adminPanelOpen) {
    return (
      <AdminDashboard
        movies={adminMovies.length > 0 ? adminMovies : movies}
        onAddMovie={handleAddMovie}
        onUpdateMovie={handleUpdateMovie}
        onDeleteMovie={handleDeleteMovie}
        onSetFeatured={handleSetFeatured}
        onToggleEnabled={handleToggleEnabled}
        telegramConfig={telegramConfig}
        onUpdateTelegramConfig={handleUpdateTelegramConfig}
        currentAnnouncement={announcement}
        onAnnouncementSaved={handleAnnouncementSaved}
        onExit={() => setAdminPanelOpen(false)}
        onLogout={handleAdminLogout}
      />
    );
  }

  const displayName =
    [tgContext.tgUser?.first_name, tgContext.tgUser?.last_name].filter(Boolean).join(' ') ||
    'Guest Viewer';
  const displayHandle = tgContext.tgUser?.username
    ? `@${tgContext.tgUser.username}`
    : 'Telegram Mini App';
  const supportBotHandle = (telegramConfig.botUsername || 'Premium_MembershipXBot').replace(/^@/, '');

  return (
    <div className="min-h-screen bg-[#08070d] text-zinc-100 flex flex-col pb-20 selection:bg-purple-600 selection:text-white">
      {/* TOP BAR */}
      <header className="sticky top-0 z-30 bg-[#08070d]/92 backdrop-blur-md border-b border-purple-950/60 px-3.5 py-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigateTo('/')}
          className="text-xl font-extrabold tracking-tight font-['Outfit'] cursor-pointer"
        >
          <span className="text-white">Flix</span>
          <span className="text-purple-400">Vault</span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const next: AppLanguage =
                language === 'hinglish' ? 'en' : language === 'en' ? 'hi' : 'hinglish';
              handleChangeLanguage(next);
            }}
            className="px-2.5 py-1.5 rounded-full bg-[#150d28] border border-purple-700/50 text-[11px] font-semibold text-purple-100 flex items-center gap-1 cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5 text-purple-300" />
            <span>{language.toUpperCase()}</span>
          </button>

          <button
            type="button"
            onClick={() => navigateTo('/my-orders')}
            className="px-2.5 py-1.5 rounded-full bg-[#150d28] border border-purple-700/50 text-[11px] font-semibold text-white flex items-center gap-1 cursor-pointer"
          >
            <Package className="w-3.5 h-3.5 text-purple-300" />
            <span>My Orders</span>
          </button>

          <button
            type="button"
            onClick={openProfileSheet}
            aria-label="Profile"
            className="w-8 h-8 rounded-full bg-purple-600/35 border border-purple-400/55 flex items-center justify-center text-purple-100 cursor-pointer"
          >
            <User className="w-4 h-4" />
          </button>
        </div>
      </header>

      {announcementEnabled && announcement && (
        <div className="px-3.5 py-1.5 text-[11px] text-purple-200 bg-purple-950/40 border-b border-purple-900/40 truncate">
          {announcement}
        </div>
      )}

      {currentRoute === '/my-orders' ? (
        <main className="flex-1">
          <MyOrdersPage onBack={() => navigateTo('/')} />
        </main>
      ) : (
        <main className="flex-1 max-w-2xl w-full mx-auto px-3.5 pt-3.5 space-y-4">
          {/* WELCOME / PROFILE CARD */}
          <section className="rounded-2xl bg-gradient-to-r from-[#221242] via-[#190e30] to-[#120b22] border border-purple-700/45 p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative w-12 h-12 rounded-full bg-purple-500/20 border border-purple-400/50 flex items-center justify-center text-purple-200 shrink-0">
                <User className="w-6 h-6" />
                <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-purple-500 border border-[#190e30] flex items-center justify-center">
                  <Crown className="w-2.5 h-2.5 text-white" />
                </span>
              </div>
              <div className="min-w-0">
                <span className="text-[10px] text-purple-300/85 block">Welcome back</span>
                <div className="text-base font-extrabold text-white truncate font-['Outfit']">
                  {displayName}
                </div>
                <div className="text-[11px] text-zinc-400 truncate">
                  {displayHandle} · <span className="text-purple-300 font-semibold">{flixCoinBalance} FC</span>
                </div>
                <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 border border-amber-400/35 text-amber-300">
                  <Crown className="w-2.5 h-2.5" />
                  <span>VIP Member</span>
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={openWalletSheet}
              className="px-3 py-2 rounded-full bg-[#241446] hover:bg-purple-700/50 border border-purple-400/50 text-xs font-semibold text-white flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <User className="w-3.5 h-3.5" />
              <span>View Profile</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </section>

          {/* 3 QUICK ACTION PILLS */}
          <section className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => navigateTo('/library')}
              className="py-2.5 px-2 rounded-xl bg-[#140d24] border border-purple-800/45 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 text-purple-400 fill-purple-400" />
              <span>My Library</span>
            </button>
            <button
              type="button"
              onClick={() => navigateTo('/my-orders')}
              className="py-2.5 px-2 rounded-xl bg-[#140d24] border border-purple-800/45 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Package className="w-3.5 h-3.5 text-fuchsia-400" />
              <span>My Orders</span>
            </button>
            <a
              href={`https://t.me/${supportBotHandle}`}
              target="_blank"
              rel="noopener noreferrer"
              className="py-2.5 px-2 rounded-xl bg-[#0b241c] border border-emerald-600/40 text-xs font-semibold text-emerald-300 flex items-center justify-center gap-1.5"
            >
              <Headphones className="w-3.5 h-3.5" />
              <span>Support</span>
            </a>
          </section>

          {/* AUTO-SWIPE HERO BANNER (2–3 Movies) */}
          {primaryFeaturedMovie && (
            <section
              onMouseEnter={() => setHeroPaused(true)}
              onMouseLeave={() => setHeroPaused(false)}
              onTouchStart={() => setHeroPaused(true)}
              onTouchEnd={() => setHeroPaused(false)}
              className="relative rounded-2xl overflow-hidden border border-purple-700/45 aspect-[16/10] bg-black"
            >
              <MoviePosterArt
                movie={primaryFeaturedMovie}
                variant="backdrop"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black via-black/45 to-transparent" />
              <div className="absolute bottom-3.5 left-3.5 right-3.5 space-y-2">
                <h1 className="text-2xl font-black tracking-wide text-white font-['Outfit'] line-clamp-1">
                  {primaryFeaturedMovie.title}
                </h1>
                <div className="text-xs text-zinc-300">
                  {primaryFeaturedMovie.year} • {primaryFeaturedMovie.genres?.[0] || 'Action'} •{' '}
                  {primaryFeaturedMovie.resolution}
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-2xl font-extrabold text-white">
                    {primaryFeaturedMovie.priceSample}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('medium');
                      setPurchaseMovie(primaryFeaturedMovie);
                    }}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-lg shadow-purple-950/60"
                  >
                    <Play className="w-3.5 h-3.5 fill-white" />
                    <span>Get Movie</span>
                  </button>
                </div>

                {heroMovies.length > 1 && (
                  <div className="flex items-center justify-center gap-1.5 pt-1">
                    {heroMovies.map((m, idx) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setHeroIndex(idx)}
                        aria-label={`Slide ${idx + 1}`}
                        className={`h-1.5 rounded-full transition-all cursor-pointer ${
                          idx === heroIndex % heroMovies.length
                            ? 'w-5 bg-purple-400'
                            : 'w-1.5 bg-white/35 hover:bg-white/60'
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* BROWSE MOVIES + SEARCH + LANGUAGE CHIPS */}
          <section id="secondary-collection" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-extrabold text-white flex items-center gap-2 font-['Outfit']">
                <span className="w-1 h-5 rounded-full bg-purple-500" />
                <span>
                  {currentRoute === '/library'
                    ? 'My Library'
                    : trendingOnly
                    ? '🔥 Trending Now'
                    : 'Browse Movies'}
                </span>
              </h2>
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setRequestStatus('');
                    setRequestOpen(true);
                  }}
                  className="text-purple-300 hover:text-white cursor-pointer"
                >
                  + Request
                </button>
                <button
                  type="button"
                  onClick={() => setShowAllMovies((v) => !v)}
                  className="text-purple-300 font-semibold flex items-center gap-0.5 cursor-pointer"
                >
                  <span>{showAllMovies ? 'Less' : 'See All'}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search movies..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#120c21] border border-purple-900/60 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-purple-500"
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setTrendingOnly((prev) => !prev)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 cursor-pointer ${
                  trendingOnly
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'bg-[#140d24] text-zinc-300 border border-purple-900/50'
                }`}
              >
                🔥 Trending
              </button>
              {(['all', 'Hindi', 'English', 'Tamil', 'Telugu'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setSelectedLanguageFilter(lang);
                  }}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 cursor-pointer ${
                    selectedLanguageFilter === lang
                      ? 'bg-purple-600 text-white'
                      : 'bg-[#140d24] text-zinc-300 border border-purple-900/50'
                  }`}
                >
                  {lang === 'all' ? 'All' : lang}
                </button>
              ))}
            </div>

            {storageSource === 'loading' ? (
              <div className="py-10 text-center text-xs text-zinc-400">Loading movies...</div>
            ) : secondaryMovies.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-400">
                {currentRoute === '/library'
                  ? 'Your library is empty. Save movies with + List!'
                  : 'No movies found.'}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {secondaryMovies.map((movie: any, idx: number) => {
                  const isSaved = watchlistIds.includes(movie.id);
                  const isTopSeller = (movie.salesCount7d || 0) > 0 || (trendingOnly && idx < 2);
                  return (
                    <button
                      key={movie.id}
                      type="button"
                      onClick={() => setDetailsMovie(movie)}
                      className="rounded-2xl overflow-hidden bg-[#120b20] border border-purple-900/55 hover:border-purple-500/70 transition-all text-left cursor-pointer flex flex-col"
                    >
                      <div className="relative aspect-video w-full bg-black overflow-hidden">
                        <MoviePosterArt
                          movie={movie}
                          variant="backdrop"
                          className="w-full h-full object-cover"
                        />

                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => handleToggleWatchlist(e, movie.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              handleToggleWatchlist(e as any, movie.id);
                            }
                          }}
                          className={`absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded text-[9px] font-mono border backdrop-blur-sm ${
                            isSaved
                              ? 'bg-purple-600/90 border-purple-300/60 text-white'
                              : 'bg-black/70 border-white/15 text-zinc-200'
                          }`}
                        >
                          {isSaved ? '★ Saved' : '+ List'}
                        </span>

                        <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                          {isTopSeller && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-500 text-slate-950">
                              🔥 Top
                            </span>
                          )}
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-black/75 text-zinc-100 border border-white/10">
                            {movie.resolution}
                          </span>
                        </div>
                      </div>

                      <div className="p-2.5 flex items-end justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-white truncate">{movie.title}</div>
                          <div className="text-[11px] text-purple-300 truncate">
                            {movie.languages?.[0] || 'Hindi'}
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-purple-600 text-white text-xs font-bold shrink-0">
                          {movie.priceSample}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      )}

      {/* Flix Coin Wallet & Referral Sheet */}
      {walletOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-3">
          <div className="w-full max-w-md rounded-2xl bg-[#110c21] border border-purple-700/50 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-purple-400" />
                <h3 className="text-base font-bold text-white">Flix Coin Wallet (1 FC = ₹1)</h3>
              </div>
              <button
                type="button"
                onClick={() => setWalletOpen(false)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-baseline justify-between">
              <div className="text-2xl font-black text-purple-300">{flixCoinBalance} FC</div>
              <span className="text-[11px] text-zinc-400">Referrals: {referralCount}</span>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {([50, 100, 200, 500] as const).map((amt) => (
                <button
                  key={amt}
                  type="button"
                  disabled={topupLoading}
                  onClick={() => handleWalletTopup(amt)}
                  className="py-2 rounded-lg text-xs font-semibold bg-purple-600/30 border border-purple-400/40 text-purple-100 hover:bg-purple-600/50 cursor-pointer"
                >
                  +{amt} FC
                </button>
              ))}
            </div>

            {referralLink && (
              <div className="rounded-xl bg-black/40 border border-purple-900/60 p-3 flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-zinc-300">{referralLink}</span>
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(referralLink)}
                  className="px-2.5 py-1 rounded bg-purple-600 text-white shrink-0 cursor-pointer"
                >
                  Copy
                </button>
              </div>
            )}

            {walletMessage && <p className="text-xs text-purple-200">{walletMessage}</p>}

            <div className="max-h-36 overflow-y-auto space-y-1.5 text-xs">
              {walletLedger.map((e, i) => (
                <div
                  key={e._id || i}
                  className="flex justify-between text-zinc-300 border-b border-white/5 pb-1"
                >
                  <span>{e.note || e.type}</span>
                  <span className={e.amount >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                    {e.amount >= 0 ? `+${e.amount}` : e.amount} FC
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Movie Request Modal */}
      {requestOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3">
          <form
            onSubmit={handleSubmitMovieRequest}
            className="w-full max-w-md rounded-2xl bg-[#110c21] border border-purple-700/50 p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Request a Movie</h3>
              <button
                type="button"
                onClick={() => setRequestOpen(false)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              value={requestTitle}
              onChange={(e) => setRequestTitle(e.target.value)}
              placeholder="e.g. KGF Chapter 2"
              className="w-full px-3 py-2 rounded-lg text-sm bg-black/50 border border-purple-800/60 text-white"
            />
            <input
              type="text"
              value={requestNote}
              onChange={(e) => setRequestNote(e.target.value)}
              placeholder="Preferred quality / language (optional)"
              className="w-full px-3 py-2 rounded-lg text-sm bg-black/50 border border-purple-800/60 text-white"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-lg text-sm font-semibold bg-purple-600 hover:bg-purple-500 text-white cursor-pointer"
            >
              Submit Request
            </button>
            {requestStatus && <p className="text-xs text-purple-200">{requestStatus}</p>}
          </form>
        </div>
      )}

      {/* STICKY BOTTOM NAVIGATION */}
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-[#0b0714]/95 backdrop-blur-md border-t border-purple-950/70 grid grid-cols-4 py-2 text-[11px]">
        <button
          type="button"
          onClick={() => navigateTo('/')}
          className={`flex flex-col items-center gap-0.5 cursor-pointer ${
            currentRoute === '/' ? 'text-purple-400 font-semibold' : 'text-zinc-400'
          }`}
        >
          <Home className="w-4 h-4" />
          <span>Home</span>
        </button>
        <button
          type="button"
          onClick={() => navigateTo('/library')}
          className={`flex flex-col items-center gap-0.5 cursor-pointer ${
            currentRoute === '/library' ? 'text-purple-400 font-semibold' : 'text-zinc-400'
          }`}
        >
          <LayoutGrid className="w-4 h-4" />
          <span>Library</span>
        </button>
        <button
          type="button"
          onClick={() => navigateTo('/my-orders')}
          className={`flex flex-col items-center gap-0.5 cursor-pointer ${
            currentRoute === '/my-orders' ? 'text-purple-400 font-semibold' : 'text-zinc-400'
          }`}
        >
          <Package className="w-4 h-4" />
          <span>Orders</span>
        </button>
        <button
          type="button"
          onClick={openWalletSheet}
          className="flex flex-col items-center gap-0.5 text-zinc-400 hover:text-purple-300 cursor-pointer"
        >
          <User className="w-4 h-4" />
          <span>Profile</span>
        </button>
      </nav>

      <Footer
        onOpenInfo={setInfoModalContent}
        onOpenAdminAccess={handleOpenAdminAccess}
        onOpenMyOrders={() => navigateTo('/my-orders')}
      />

      <PurchaseModal
        movie={purchaseMovie}
        onClose={() => setPurchaseMovie(null)}
        language={language}
      />

      <MovieDetailsModal
        movie={detailsMovie}
        onClose={() => setDetailsMovie(null)}
        onBuyNow={(movie) => {
          setDetailsMovie(null);
          triggerHaptic('medium');
          setPurchaseMovie(movie);
        }}
      />

      <AdminAccessModal
        isOpen={adminModalOpen}
        onClose={() => setAdminModalOpen(false)}
        onAuthenticated={handleAdminAuthenticated}
      />

      <InfoModal
        content={infoModalContent}
        onClose={() => setInfoModalContent(null)}
      />
    </div>
  );
}
