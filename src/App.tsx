import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Movie, TelegramConfig, InfoModalContent, TelegramMiniAppUser } from './types';
import {
  INITIAL_TELEGRAM_CONFIG,
  resolveFeaturedMovie,
  resolveSecondaryMovies,
} from './data/movies';
import { api, setTelegramInitData, FlixCoinLedgerEntry } from './services/api';
import { Header } from './components/Header';
import { FeaturedHero } from './components/FeaturedHero';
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
  const [trendingOnly, setTrendingOnly] = useState<boolean>(false);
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
            search: searchQuery.trim() || undefined,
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
  }, [selectedLanguageFilter, searchQuery, trendingOnly]);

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

  const primaryFeaturedMovie = activeHeroMovie || resolveFeaturedMovie(movies);
  const secondaryMovies = useMemo(
    () => resolveSecondaryMovies(movies, primaryFeaturedMovie?.id),
    [movies, primaryFeaturedMovie]
  );

  // HANDLERS
  const handleNavigate = useCallback(
    (sectionId: string) => {
      if (currentRoute === '/my-orders') {
        navigateTo('/');
        setTimeout(() => {
          document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
        }, 200);
        return;
      }
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
    },
    [currentRoute, navigateTo]
  );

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

  // ROUTE: /my-orders
  if (currentRoute === '/my-orders') {
    return (
      <div className="min-h-screen bg-[#08070d] text-zinc-100 flex flex-col">
        <Header
          hasSecondaryMovies={secondaryMovies.length > 0}
          onNavigate={handleNavigate}
          onOpenAdminAccess={handleOpenAdminAccess}
          onOpenMyOrders={() => navigateTo('/my-orders')}
          announcementText={announcement}
          announcementEnabled={announcementEnabled}
          language={language}
          onChangeLanguage={handleChangeLanguage}
        />

        <main className="flex-1">
          <MyOrdersPage onBack={() => navigateTo('/')} />
        </main>

        <Footer
          onOpenInfo={setInfoModalContent}
          onOpenAdminAccess={handleOpenAdminAccess}
          onOpenMyOrders={() => navigateTo('/my-orders')}
        />

        <InfoModal
          content={infoModalContent}
          onClose={() => setInfoModalContent(null)}
        />
      </div>
    );
  }

  // ROUTE: / (Home — Telegram Mini App Storefront)
  return (
    <div className="min-h-screen bg-[#08070d] text-zinc-100 flex flex-col selection:bg-purple-600 selection:text-white">
      <Header
        hasSecondaryMovies={secondaryMovies.length > 0}
        onNavigate={handleNavigate}
        onOpenAdminAccess={handleOpenAdminAccess}
        onOpenMyOrders={() => navigateTo('/my-orders')}
        announcementText={announcement}
        announcementEnabled={announcementEnabled}
        language={language}
        onChangeLanguage={handleChangeLanguage}
      />

      {/* Compact Profile / Flix Coin Strip */}
      <div className="max-w-6xl w-full mx-auto px-3 sm:px-6 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openWalletSheet}
            className="inline-flex items-center gap-1.5 rounded-full border border-purple-400/35 bg-purple-950/60 px-3 py-1 font-semibold text-purple-100 hover:border-purple-400 cursor-pointer"
          >
            <span className="grid h-4 w-4 place-items-center rounded-full bg-gradient-to-br from-purple-300 via-violet-500 to-fuchsia-700 text-[10px] font-black text-slate-950">
              F
            </span>
            <span>{flixCoinBalance} FC</span>
            <span className="text-[10px] text-purple-300/80">1 FC = ₹1</span>
          </button>
          <span className="text-zinc-500 hidden sm:inline">
            Referrals: {referralCount}
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            setRequestStatus('');
            setRequestOpen(true);
          }}
          className="px-3 py-1 rounded-full bg-[#140f24] border border-purple-700/50 text-purple-200 hover:bg-purple-900/40 cursor-pointer"
        >
          + Request Movie
        </button>
      </div>

      <main className="flex-1 flex flex-col">
        {/* AUTO-SWIPE FEATURED HERO (2–3 Movies) */}
        <div
          onMouseEnter={() => setHeroPaused(true)}
          onMouseLeave={() => setHeroPaused(false)}
          onTouchStart={() => setHeroPaused(true)}
          onTouchEnd={() => setHeroPaused(false)}
          className="relative"
        >
          {primaryFeaturedMovie ? (
            <FeaturedHero
              movie={primaryFeaturedMovie}
              onBuyNow={(movie) => {
                triggerHaptic('medium');
                setPurchaseMovie(movie);
              }}
              onViewDetails={(movie) => setDetailsMovie(movie)}
            />
          ) : (
            <div className="py-20 text-center text-zinc-400">
              {storageSource === 'loading' ? (
                <p>Loading movies...</p>
              ) : (
                <p>No movies available right now.</p>
              )}
            </div>
          )}

          {heroMovies.length > 1 && (
            <div className="max-w-6xl mx-auto px-4 -mt-6 relative z-10 flex items-center justify-center gap-2 pb-2">
              {heroMovies.map((m, idx) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setHeroIndex(idx)}
                  aria-label={`Slide ${idx + 1}`}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    idx === heroIndex % heroMovies.length
                      ? 'w-7 bg-purple-400'
                      : 'w-2 bg-white/35 hover:bg-white/60'
                  }`}
                />
              ))}
            </div>
          )}
        </div>

        {/* WATCHLIST, SEARCH, TRENDING & LANGUAGE FILTER + PREMIUM RELEASES */}
        {secondaryMovies.length > 0 && (
          <div id="secondary-collection" className="w-full py-8 sm:py-12 bg-[#08070d]">
            <div className="max-w-6xl mx-auto px-3 sm:px-6">
              <div className="mb-5 sm:mb-6 px-1 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold text-white font-['Outfit']">
                    {trendingOnly ? '🔥 Trending Best-Sellers' : 'Premium Releases'}
                  </h2>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    {secondaryMovies.length} titles · 480p/720p/1080p All Languages in DM
                    {tgContext.tgUser?.id ? ` · TG #${tgContext.tgUser.id}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search title..."
                    className="px-3 py-1.5 rounded-lg text-xs bg-[#120e1f] border border-purple-900/60 text-white placeholder:text-zinc-500 focus:outline-none focus:border-purple-500"
                  />
                  <button
                    type="button"
                    onClick={() => setTrendingOnly((prev) => !prev)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      trendingOnly
                        ? 'bg-amber-500 text-slate-950 font-bold'
                        : 'bg-[#120e1f] text-zinc-300 border border-purple-950/70 hover:text-white'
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
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        selectedLanguageFilter === lang
                          ? 'bg-purple-600 text-white'
                          : 'bg-[#120e1f] text-zinc-400 border border-purple-950/70 hover:text-white'
                      }`}
                    >
                      {lang === 'all' ? 'All Lang' : lang}
                    </button>
                  ))}
                </div>
              </div>

              {/* Grid: 2 mobile, 3 tablet, 4 desktop, 5 XL — LANDSCAPE posters */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                {secondaryMovies.map((movie: any, idx: number) => {
                  const isSaved = watchlistIds.includes(movie.id);
                  const isTopSeller = (movie.salesCount7d || 0) > 0 || (trendingOnly && idx < 3);
                  return (
                    <button
                      key={movie.id}
                      onClick={() => setDetailsMovie(movie)}
                      className="group relative rounded-xl overflow-hidden bg-[#0c0915] border border-purple-950/60 hover:border-purple-600/70 transition-all duration-300 hover:shadow-lg hover:shadow-purple-950/50 text-left cursor-pointer flex flex-col"
                    >
                      <div className="relative w-full aspect-video overflow-hidden bg-black">
                        <MoviePosterArt
                          movie={movie}
                          variant="backdrop"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        />

                        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent opacity-90 pointer-events-none" />

                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => handleToggleWatchlist(e, movie.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              handleToggleWatchlist(e as any, movie.id);
                            }
                          }}
                          title={isSaved ? 'Remove from Watchlist' : 'Save to Watchlist'}
                          className={`absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded text-[9px] font-mono border backdrop-blur-sm ${
                            isSaved
                              ? 'bg-purple-600/90 border-purple-300/60 text-white'
                              : 'bg-black/70 border-zinc-700/80 text-zinc-300'
                          }`}
                        >
                          {isSaved ? '★ Saved' : '+ List'}
                        </span>

                        <div className="absolute top-1.5 right-1.5 sm:top-2 sm:right-2 flex items-center gap-1">
                          {isTopSeller && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-500/90 text-slate-950">
                              🔥 Top
                            </span>
                          )}
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-black/70 backdrop-blur-sm border border-purple-500/30 text-purple-200">
                            {movie.resolution}
                          </span>
                        </div>

                        <div className="absolute bottom-1.5 left-1.5 right-1.5 sm:bottom-2 sm:left-2 sm:right-2 flex items-center justify-between">
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-600 text-white shadow-md">
                            {movie.priceSample}
                          </span>
                          <span className="px-1 py-0.5 rounded text-[9px] font-mono bg-black/60 text-zinc-300 border border-zinc-700">
                            {movie.rating}
                          </span>
                        </div>
                      </div>

                      <div className="p-2 sm:p-2.5 bg-[#0c0915]">
                        <h3 className="text-[11px] sm:text-xs font-bold text-white truncate leading-tight font-['Outfit'] group-hover:text-purple-300 transition-colors">
                          {movie.title}
                        </h3>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Flix Coin Wallet & Referral Sheet */}
      {walletOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-3">
          <div className="w-full max-w-md rounded-2xl bg-[#110c21] border border-purple-700/50 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Flix Coin Wallet (1 FC = ₹1)</h3>
              <button
                type="button"
                onClick={() => setWalletOpen(false)}
                className="text-zinc-400 hover:text-white text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="text-2xl font-black text-purple-300">{flixCoinBalance} FC</div>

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
                <div key={e._id || i} className="flex justify-between text-zinc-300 border-b border-white/5 pb-1">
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
                className="text-zinc-400 hover:text-white text-sm cursor-pointer"
              >
                ✕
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
