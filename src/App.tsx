import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Movie, TelegramConfig, InfoModalContent } from './types';
import {
INITIAL_TELEGRAM_CONFIG,
resolveFeaturedMovie,
resolveSecondaryMovies,
} from './data/movies';
import { api } from './services/api';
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
const handleHashChange = () =>
setCurrentRoute(window.location.hash.replace('#', '') || '/');
window.addEventListener('hashchange', handleHashChange);
return () => window.removeEventListener('hashchange', handleHashChange);
}, []);

const navigateTo = useCallback((route: string) => {
window.location.hash = route;
window.scrollTo({ top: 0, behavior: 'smooth' });
}, []);

// LOAD STOREFRONT
const loadPublicStorefront = useCallback(async () => {
const fetchWithRetry = async (attempt: number): Promise<any> => {
try {
const [moviesRes, healthRes] = await Promise.all([
api.getPublicMovies(),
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
} catch (err: any) {
console.warn('[FlixVault] Server unavailable after retries');
setMovies((prev) => (prev.length > 0 ? prev : LOCAL_FALLBACK_MOVIES));
setStorageSource('offline');
setDbStatus({ connected: false, fallback: true });
}
}, []);

// LOAD ANNOUNCEMENT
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
} catch {
// Ignore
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
api.checkAdminSession().then(setIsAdminAuthenticated).catch(() => {});
}, [loadPublicStorefront, loadAnnouncement]);

useEffect(() => {
if (adminPanelOpen) loadAdminData();
}, [adminPanelOpen, loadAdminData]);

const primaryFeaturedMovie = useMemo(() => resolveFeaturedMovie(movies), [movies]);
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

// ROUTE: / (Home)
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

<main className="flex-1 flex flex-col">
{/* FEATURED HERO */}
{primaryFeaturedMovie ? (
<FeaturedHero
movie={primaryFeaturedMovie}
onBuyNow={(movie) => setPurchaseMovie(movie)}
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

{/* PREMIUM RELEASES — Landscape Grid */}
{secondaryMovies.length > 0 && (
<div id="secondary-collection" className="w-full py-8 sm:py-12 bg-[#08070d]">
<div className="max-w-6xl mx-auto px-3 sm:px-6">
{/* Heading */}
<div className="mb-5 sm:mb-6 px-1">
<h2 className="text-xl sm:text-2xl font-bold text-white font-['Outfit']">
Premium Releases
</h2>
<p className="text-xs text-zinc-500 mt-0.5">
{secondaryMovies.length} titles in the vault
</p>
</div>

{/* Grid: 2 mobile, 3 tablet, 4 desktop, 5 XL — LANDSCAPE posters */}
<div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
{secondaryMovies.map((movie) => (
<button
key={movie.id}
onClick={() => setDetailsMovie(movie)}
className="group relative rounded-xl overflow-hidden bg-[#0c0915] border border-purple-950/60 hover:border-purple-600/70 transition-all duration-300 hover:shadow-lg hover:shadow-purple-950/50 text-left cursor-pointer flex flex-col"
>
{/* Poster Container — LANDSCAPE 16:9 */}
<div className="relative w-full aspect-video overflow-hidden bg-black">
<MoviePosterArt
movie={movie}
variant="backdrop"
className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
/>

{/* Dark gradient at bottom for readability */}
<div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent opacity-90 pointer-events-none" />

{/* Resolution Badge (Top Right) */}
<div className="absolute top-1.5 right-1.5 sm:top-2 sm:right-2">
<span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-black/70 backdrop-blur-sm border border-purple-500/30 text-purple-200">
{movie.resolution}
</span>
</div>

{/* Rating & Price on Poster (Bottom) */}
<div className="absolute bottom-1.5 left-1.5 right-1.5 sm:bottom-2 sm:left-2 sm:right-2 flex items-center justify-between">
<span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-600 text-white shadow-md">
{movie.priceSample}
</span>
<span className="px-1 py-0.5 rounded text-[9px] font-mono bg-black/60 text-zinc-300 border border-zinc-700">
{movie.rating}
</span>
</div>
</div>

{/* Title below poster */}
<div className="p-2 sm:p-2.5 bg-[#0c0915]">
<h3 className="text-[11px] sm:text-xs font-bold text-white truncate leading-tight font-['Outfit'] group-hover:text-purple-300 transition-colors">
{movie.title}
</h3>
</div>
</button>
))}
</div>
</div>
</div>
)}
</main>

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
