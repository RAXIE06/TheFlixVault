import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Film,
  Upload,
  Image as ImageIcon,
  AlertCircle,
  Trash2,
  RefreshCw,
  Loader2,
  KeyRound,
  Copy,
  Check,
  Plus,
  ShieldCheck,
  Clock,
} from 'lucide-react';
import { Movie, MovieBundleFile } from '../../types';
import { GENRES, AVAILABLE_LANGUAGES, AVAILABLE_ASPECT_RATIOS } from '../../data/movies';
import { MoviePosterArt } from '../MoviePosterArt';
import { api } from '../../services/api';

interface MovieEditModalProps {
  isOpen: boolean;
  movie: Movie | null;
  onSave: (movie: Movie) => void;
  onClose: () => void;
}

function createFlxCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let token = '';
  for (let i = 0; i < 10; i++) {
    token += chars[Math.floor(Math.random() * chars.length)];
  }
  return `FLX-${token}`;
}

const DEFAULT_BUNDLE_FILES: MovieBundleFile[] = [
  { quality: '480p', language: 'Hindi + English', label: '480p Pack' },
  { quality: '720p', language: 'Hindi + English', label: '720p Pack' },
  { quality: '1080p', language: 'Hindi + English', label: '1080p Pack' },
];

export const MovieEditModal: React.FC<MovieEditModalProps> = ({
  isOpen,
  movie,
  onSave,
  onClose,
}) => {
  const isEditing = !!movie;
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [mediaType, setMediaType] = useState<'movie' | 'series'>('movie');
  const [title, setTitle] = useState('');
  const [tagline, setTagline] = useState('');
  const [synopsis, setSynopsis] = useState('');
  const [year, setYear] = useState<number>(2025);
  const [duration, setDuration] = useState('2h 10m');
  const [rating, setRating] = useState('U/A 13+');
  const [selectedGenres, setSelectedGenres] = useState<string[]>(['Sci-Fi']);
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>(['Hindi', 'English']);
  const [posterAspectRatio, setPosterAspectRatio] = useState<'2:3' | '16:9' | '1:1' | '4:5'>('2:3');
  const [priceSample, setPriceSample] = useState('₹19');

  // Scheduled Price Drop (e.g. ₹19 -> ₹5 after 7 days)
  const [scheduledPrice, setScheduledPrice] = useState<string>('');
  const [priceDropDays, setPriceDropDays] = useState<string>('7');

  const [director, setDirector] = useState('');
  const [cast, setCast] = useState('');
  const [resolution, setResolution] = useState<'480p' | '720p' | '1080p' | '2K' | '4K' | '8K'>('1080p');
  const [audio, setAudio] = useState<'Dolby Atmos' | '5.1 Surround'>('Dolby Atmos');
  const [motif, setMotif] = useState<Movie['artwork']['motif']>('nebula');
  const [telegramChannelId, setTelegramChannelId] = useState('');
  const [isFeatured, setIsFeatured] = useState(false);
  const [heroOrder, setHeroOrder] = useState<number>(0);
  const [isEnabled, setIsEnabled] = useState(true);

  // Admin-only private FLX-... delivery code + All-in-One bundle mapping
  const [deliveryCode, setDeliveryCode] = useState<string>(() => createFlxCode());
  const [copiedCode, setCopiedCode] = useState(false);
  const [rotatingCode, setRotatingCode] = useState(false);
  const [protectContent, setProtectContent] = useState(true);
  const [bundleFiles, setBundleFiles] = useState<MovieBundleFile[]>(DEFAULT_BUNDLE_FILES);

  const [customPosterUrl, setCustomPosterUrl] = useState('');
  const [posterStorageId, setPosterStorageId] = useState('');
  const [selectedPosterFile, setSelectedPosterFile] = useState<File | null>(null);
  const [posterPreviewUrl, setPosterPreviewUrl] = useState('');
  const [posterFileDetails, setPosterFileDetails] = useState<{ name: string; size: string } | null>(null);
  const [isUploadingPoster, setIsUploadingPoster] = useState(false);
  const [posterError, setPosterError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (movie) {
      const mAny = movie as any;
      setMediaType(mAny.mediaType === 'series' ? 'series' : 'movie');
      setTitle(movie.title);
      setTagline(movie.tagline || '');
      setSynopsis(movie.synopsis);
      setYear(movie.year);
      setDuration(movie.duration);
      setRating(movie.rating);
      setSelectedGenres(movie.genres);
      setSelectedLanguages(
        movie.languages && movie.languages.length > 0 ? movie.languages : ['Hindi', 'English']
      );
      setPosterAspectRatio((movie.posterAspectRatio as any) || '2:3');
      setPriceSample(movie.priceSample || '₹19');
      setScheduledPrice(mAny.scheduledPrice ? String(mAny.scheduledPrice) : '');
      setPriceDropDays('7');
      setDirector(movie.director);
      setCast(movie.cast.join(', '));
      setResolution((movie.resolution as any) || '1080p');
      setAudio(movie.audio);
      setMotif(movie.artwork.motif);
      setTelegramChannelId(movie.telegramChannelId || '');
      setIsFeatured(!!movie.isFeatured);
      setHeroOrder(Number(mAny.heroOrder || 0));
      setIsEnabled(movie.isEnabled !== false);

      setDeliveryCode(movie.deliveryCode || createFlxCode());
      setProtectContent(movie.protectContent !== false);
      setBundleFiles(
        Array.isArray(movie.bundleFiles) && movie.bundleFiles.length > 0
          ? movie.bundleFiles
          : DEFAULT_BUNDLE_FILES
      );

      setCustomPosterUrl(movie.customPosterUrl || '');
      setPosterStorageId(movie.posterStorageId || '');
      setPosterPreviewUrl(movie.customPosterUrl || '');
      setSelectedPosterFile(null);
      if (movie.customPosterUrl) {
        setPosterFileDetails({
          name: `${movie.title} Poster`,
          size: movie.posterSize ? `${(movie.posterSize / 1024).toFixed(1)} KB` : 'MongoDB GridFS',
        });
      } else {
        setPosterFileDetails(null);
      }
    } else {
      setMediaType('movie');
      setTitle('');
      setTagline('');
      setSynopsis('');
      setYear(2025);
      setDuration('2h 00m');
      setRating('U/A 13+');
      setSelectedGenres(['Sci-Fi', 'Mystery']);
      setSelectedLanguages(['Hindi', 'English']);
      setPosterAspectRatio('2:3');
      setPriceSample('₹19');
      setScheduledPrice('');
      setPriceDropDays('7');
      setDirector('Elena Vance');
      setCast('Lead Actor, Supporting Actor');
      setResolution('1080p');
      setAudio('Dolby Atmos');
      setMotif('nebula');
      setTelegramChannelId('@flixvault_vault_storage');
      setIsFeatured(false);
      setHeroOrder(0);
      setIsEnabled(true);

      setDeliveryCode(createFlxCode());
      setProtectContent(true);
      setBundleFiles(DEFAULT_BUNDLE_FILES);

      setCustomPosterUrl('');
      setPosterStorageId('');
      setPosterPreviewUrl('');
      setSelectedPosterFile(null);
      setPosterFileDetails(null);
    }
    setCopiedCode(false);
    setPosterError(null);
    setError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [movie, isOpen]);

  if (!isOpen) return null;

  const handleCopyDeliveryCode = () => {
    navigator.clipboard.writeText(deliveryCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleRotateDeliveryCode = async () => {
    if (movie?.id) {
      setRotatingCode(true);
      try {
        const res = await api.regenerateMovieDeliveryCode(movie.id);
        setDeliveryCode(res.deliveryCode);
      } catch {
        setDeliveryCode(createFlxCode());
      } finally {
        setRotatingCode(false);
      }
    } else {
      setDeliveryCode(createFlxCode());
    }
  };

  const handleBundleRowChange = (
    idx: number,
    field: keyof MovieBundleFile,
    value: string | number | undefined
  ) => {
    setBundleFiles((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row))
    );
  };

  const handleAddBundleRow = () => {
    const nextNum = bundleFiles.length + 1;
    setBundleFiles((prev) => [
      ...prev,
      mediaType === 'series'
        ? { quality: `Ep ${String(nextNum).padStart(2, '0')} - 720p`, language: 'Hindi', label: `Episode ${nextNum}` }
        : { quality: '4K', language: 'Hindi + English + Tamil', label: 'Extra Pack' },
    ]);
  };

  const handleRemoveBundleRow = (idx: number) => {
    setBundleFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleGenreToggle = (genre: string) => {
    if (genre === 'All') return;
    if (selectedGenres.includes(genre)) {
      if (selectedGenres.length > 1) {
        setSelectedGenres(selectedGenres.filter((g) => g !== genre));
      }
    } else {
      setSelectedGenres([...selectedGenres, genre]);
    }
  };

  const handleLanguageToggle = (lang: string) => {
    if (selectedLanguages.includes(lang)) {
      if (selectedLanguages.length > 1) {
        setSelectedLanguages(selectedLanguages.filter((l) => l !== lang));
      }
    } else {
      setSelectedLanguages([...selectedLanguages, lang]);
    }
  };

  const handlePosterFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setPosterError(
        `File is too large (${(file.size / (1024 * 1024)).toFixed(2)} MB). Maximum allowed size is 5MB.`
      );
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml'];
    if (!allowed.includes(file.type.toLowerCase())) {
      setPosterError('Invalid file type. Please upload a JPG, PNG, WEBP, GIF, or SVG image.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setPosterError(null);
    setSelectedPosterFile(file);

    const localUrl = URL.createObjectURL(file);
    setPosterPreviewUrl(localUrl);
    setCustomPosterUrl(localUrl);
    setPosterFileDetails({
      name: file.name,
      size: `${(file.size / 1024).toFixed(1)} KB`,
    });
  };

  const handleReplacePosterClick = () => {
    fileInputRef.current?.click();
  };

  const handleRemovePosterClick = async () => {
    setSelectedPosterFile(null);
    setPosterPreviewUrl('');
    setCustomPosterUrl('');
    setPosterStorageId('');
    setPosterFileDetails(null);
    setPosterError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';

    if (movie?.id && (movie.posterStorageId || movie.customPosterUrl?.startsWith('/api/'))) {
      try {
        await api.removeMoviePoster(movie.id);
      } catch (err) {
        console.warn('Poster server cleanup will be finalized on save:', err);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Movie title is required.');
      return;
    }
    if (!synopsis.trim()) {
      setError('Description is required.');
      return;
    }
    if (!priceSample.trim()) {
      setError('Price is required.');
      return;
    }

    let finalPosterStorageId = posterStorageId;
    let finalCustomPosterUrl = customPosterUrl;
    let finalPosterContentType = movie?.posterContentType;
    let finalPosterSize = movie?.posterSize;

    if (selectedPosterFile) {
      if (movie) {
        try {
          setIsUploadingPoster(true);
          setPosterError(null);

          const uploadRes = await api.uploadMoviePoster(movie.id, selectedPosterFile);
          finalPosterStorageId = uploadRes.movie?.posterStorageId || '';
          finalCustomPosterUrl = uploadRes.posterUrl || uploadRes.movie?.customPosterUrl || '';
          finalPosterContentType = uploadRes.movie?.posterContentType || '';
          finalPosterSize = uploadRes.movie?.posterSize || 0;
        } catch (uploadErr: any) {
          setIsUploadingPoster(false);
          setPosterError(`Upload failed: ${uploadErr.message || 'Could not store poster.'}`);
          return;
        } finally {
          setIsUploadingPoster(false);
        }
      } else {
        setPosterError(
          'Poster upload is only available in edit mode. Please save the movie first, then edit it to add a poster.'
        );
        setIsUploadingPoster(false);
        return;
      }
    } else if (!posterPreviewUrl && movie) {
      finalPosterStorageId = '';
      finalCustomPosterUrl = '';
      finalPosterContentType = '';
      finalPosterSize = 0;
    }

    const motifColors: Record<
      Movie['artwork']['motif'],
      { bgGradient: string; glowColor: string; accentColor: string }
    > = {
      nebula: {
        bgGradient: 'from-violet-950 via-purple-900 to-black',
        glowColor: '#a855f7',
        accentColor: '#c084fc',
      },
      cyberpunk: {
        bgGradient: 'from-fuchsia-950 via-purple-900 to-black',
        glowColor: '#e879f9',
        accentColor: '#f43f5e',
      },
      noir: {
        bgGradient: 'from-slate-950 via-purple-950 to-black',
        glowColor: '#9333ea',
        accentColor: '#a855f7',
      },
      solaris: {
        bgGradient: 'from-amber-950 via-purple-950 to-black',
        glowColor: '#c084fc',
        accentColor: '#e879f9',
      },
      deepsea: {
        bgGradient: 'from-indigo-950 via-violet-950 to-black',
        glowColor: '#6366f1',
        accentColor: '#818cf8',
      },
      monolith: {
        bgGradient: 'from-purple-950 via-slate-950 to-black',
        glowColor: '#9333ea',
        accentColor: '#d8b4fe',
      },
      quantum: {
        bgGradient: 'from-violet-950 via-indigo-950 to-black',
        glowColor: '#8b5cf6',
        accentColor: '#a78bfa',
      },
      archive: {
        bgGradient: 'from-neutral-950 via-purple-950 to-black',
        glowColor: '#a855f7',
        accentColor: '#e9d5ff',
      },
    };

    const formattedPrice = priceSample.startsWith('₹')
      ? priceSample.trim()
      : `₹${priceSample.replace(/^[$₹]\s*/, '').trim()}`;
    const numericPrice = parseFloat(formattedPrice.replace(/[^0-9.]/g, '')) || 19;

    const parsedScheduled = parseFloat(scheduledPrice);
    const hasScheduledDrop = Number.isFinite(parsedScheduled) && parsedScheduled > 0;
    const dropDaysNum = Math.max(1, Number(priceDropDays) || 7);

    const cleanBundleFiles = bundleFiles
      .filter((b) => b.telegramFileId || (b.telegramChatId && b.telegramMessageId) || b.quality)
      .map((b) => ({
        quality: String(b.quality || '1080p').trim(),
        language: String(b.language || 'Hindi + English').trim(),
        label: String(b.label || `${b.quality} Pack`).trim(),
        telegramChatId: String(b.telegramChatId || '').trim(),
        telegramMessageId: b.telegramMessageId ? Number(b.telegramMessageId) : undefined,
        telegramFileId: String(b.telegramFileId || '').trim(),
      }));

    const savedMovie: any = {
      id: movie ? movie.id : `mv-${Date.now().toString().slice(-4)}`,
      mediaType,
      title: title.trim(),
      tagline: tagline.trim(),
      synopsis: synopsis.trim(),
      year: Number(year) || 2025,
      duration: duration.trim() || '2h 00m',
      rating,
      genres: selectedGenres,
      languages: selectedLanguages,
      posterAspectRatio,
      priceSample: formattedPrice,
      priceNumeric: numericPrice,
      scheduledPrice: hasScheduledDrop ? parsedScheduled : null,
      priceDropAt: hasScheduledDrop
        ? new Date(Date.now() + dropDaysNum * 24 * 60 * 60 * 1000).toISOString()
        : null,
      priceDropApplied: false,
      accessType: 'pay_per_movie',
      accessLabel: mediaType === 'series' ? `Series Pack · ${formattedPrice}` : `All-in-One Pack · ${formattedPrice}`,
      resolution,
      audio,
      director: director.trim() || 'Director',
      cast: cast.split(',').map((c) => c.trim()).filter(Boolean),
      isFeatured,
      heroOrder: Number(heroOrder) || (isFeatured ? 1 : 0),
      isEnabled,
      telegramChannelId: telegramChannelId.trim(),
      deliveryCode: (deliveryCode || createFlxCode()).trim().toUpperCase(),
      bundleFiles: cleanBundleFiles,
      protectContent,
      customPosterUrl: finalCustomPosterUrl.trim() || undefined,
      posterStorageId: finalPosterStorageId || undefined,
      posterContentType: finalPosterContentType || undefined,
      posterSize: finalPosterSize || undefined,
      artwork: {
        bgGradient: motifColors[motif].bgGradient,
        glowColor: motifColors[motif].glowColor,
        accentColor: motifColors[motif].accentColor,
        motif,
      },
    };

    onSave(savedMovie);
    onClose();
  };

  const previewMovie: Movie = {
    id: 'preview-id',
    title: title || 'Movie Title',
    year: Number(year) || 2025,
    genres: selectedGenres,
    duration: duration || '2h 15m',
    rating,
    director: director || 'Director Name',
    cast: ['Lead Actor'],
    synopsis: synopsis || 'Short movie description...',
    tagline: tagline || 'Compelling tagline',
    priceSample: priceSample || '₹19',
    accessType: 'pay_per_movie',
    accessLabel: `All-in-One Pack · ${priceSample || '₹19'}`,
    resolution,
    audio,
    languages: selectedLanguages,
    posterAspectRatio,
    customPosterUrl: posterPreviewUrl || customPosterUrl || undefined,
    artwork: {
      bgGradient: 'from-violet-950 to-black',
      glowColor: '#a855f7',
      accentColor: '#c084fc',
      motif,
    },
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200">
      <div
        className="relative w-full max-w-4xl bg-[#0d0917] border border-purple-900/60 rounded-2xl overflow-hidden shadow-2xl shadow-purple-950/80 my-auto text-left max-h-[92vh] flex flex-col"
        role="dialog"
        aria-modal="true"
        aria-labelledby="movie-edit-title"
      >
        <div className="px-6 py-4 bg-[#120c22] border-b border-purple-950/60 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-purple-600 to-violet-800 flex items-center justify-center text-white">
              <Film className="w-4 h-4" />
            </div>
            <div>
              <h2 id="movie-edit-title" className="text-lg font-bold text-white font-['Outfit']">
                {isEditing ? `Edit: ${movie.title}` : 'Add New Movie / Series to Showcase'}
              </h2>
              <p className="text-[11px] text-zinc-400">
                Configure storefront presentation, MongoDB poster, scheduled price drop, and DM bundle files
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-zinc-400 hover:text-white rounded-lg hover:bg-purple-950/50 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-6 flex-1">
          {error && (
            <div className="p-3 bg-red-950/50 border border-red-800/60 rounded-xl text-xs text-red-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            <div className="md:col-span-7 space-y-4">
              {/* MOVIE VS WEB SERIES TYPE */}
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">Content Type</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['movie', 'series'] as const).map((type) => (
                    <button
                      type="button"
                      key={type}
                      onClick={() => setMediaType(type)}
                      className={`py-2 px-3 rounded-xl text-xs font-bold border cursor-pointer ${
                        mediaType === type
                          ? 'bg-purple-600 border-purple-400 text-white'
                          : 'bg-[#140f24] border-purple-950/70 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {type === 'movie' ? 'Movie (Multi-Quality Pack)' : 'Web Series (Episodes)'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Title <span className="text-purple-400">*</span>
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={
                    mediaType === 'series'
                      ? 'e.g. Mirzapur Season 3 (Ep 1-10)'
                      : 'e.g. KGF Chapter 2 (All-in-One Pack)'
                  }
                  className="w-full px-3.5 py-2.5 bg-[#140f24] border border-purple-950/70 focus:border-purple-500 rounded-xl text-sm text-white placeholder-zinc-500 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Tagline / Hook (Optional)
                </label>
                <input
                  type="text"
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  placeholder="e.g. 480p + 720p + 1080p · Hindi, English & Multi-Audio"
                  className="w-full px-3.5 py-2 bg-[#140f24] border border-purple-950/70 focus:border-purple-500 rounded-xl text-xs text-white placeholder-zinc-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Synopsis / Description <span className="text-purple-400">*</span>
                </label>
                <textarea
                  value={synopsis}
                  onChange={(e) => setSynopsis(e.target.value)}
                  rows={3}
                  placeholder="Engaging summary..."
                  className="w-full px-3.5 py-2 bg-[#140f24] border border-purple-950/70 focus:border-purple-500 rounded-xl text-xs text-white placeholder-zinc-500 focus:outline-none resize-none leading-relaxed"
                  required
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-purple-300 mb-1">
                    Pack Price (INR) <span className="text-purple-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={priceSample}
                    onChange={(e) => setPriceSample(e.target.value)}
                    placeholder="₹19"
                    className="w-full px-3 py-2 bg-[#140f24] border border-purple-950/70 focus:border-purple-500 rounded-xl text-xs sm:text-sm font-bold text-purple-300 focus:outline-none font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">Release Year</label>
                  <input
                    type="number"
                    value={year}
                    onChange={(e) => setYear(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#140f24] border border-purple-950/70 focus:border-purple-500 rounded-xl text-xs sm:text-sm text-white focus:outline-none font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">Duration</label>
                  <input
                    type="text"
                    value={duration}
                    onChange={(e) => setDuration(e.target.value)}
                    placeholder="2h 15m"
                    className="w-full px-3 py-2 bg-[#140f24] border border-purple-950/70 focus:border-purple-500 rounded-xl text-xs sm:text-sm text-white focus:outline-none"
                  />
                </div>
              </div>

              {/* SCHEDULED PRICE DROP */}
              <div className="p-3.5 rounded-xl bg-amber-950/20 border border-amber-700/40 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Auto Price Drop (Optional)</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] text-zinc-300 mb-1">
                      Drop To Price (₹, e.g. 5)
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={scheduledPrice}
                      onChange={(e) => setScheduledPrice(e.target.value)}
                      placeholder="Leave blank for none"
                      className="w-full px-3 py-1.5 bg-[#0e0a19] border border-amber-800/50 rounded-lg text-xs text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-300 mb-1">
                      After Days (e.g. 7)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="90"
                      value={priceDropDays}
                      onChange={(e) => setPriceDropDays(e.target.value)}
                      className="w-full px-3 py-1.5 bg-[#0e0a19] border border-amber-800/50 rounded-lg text-xs text-white font-mono"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">Director</label>
                  <input
                    type="text"
                    value={director}
                    onChange={(e) => setDirector(e.target.value)}
                    placeholder="Director"
                    className="w-full px-3 py-2 bg-[#140f24] border border-purple-950/70 focus:border-purple-500 rounded-xl text-xs text-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Rating / Certificate (CBFC)
                  </label>
                  <select
                    value={rating}
                    onChange={(e) => setRating(e.target.value)}
                    className="w-full px-3 py-2 bg-[#140f24] border border-purple-950/70 focus:border-purple-500 rounded-xl text-xs text-white focus:outline-none cursor-pointer"
                  >
                    <option value="U">U — Universal (All Ages)</option>
                    <option value="U/A 7+">U/A 7+ — Parental Guidance (7+)</option>
                    <option value="U/A 13+">U/A 13+ — 13 Years &amp; Above</option>
                    <option value="U/A 16+">U/A 16+ — 16 Years &amp; Above</option>
                    <option value="A">A — Adults Only (18+)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Cast (comma-separated)
                </label>
                <input
                  type="text"
                  value={cast}
                  onChange={(e) => setCast(e.target.value)}
                  placeholder="Lead Actor, Supporting Actor"
                  className="w-full px-3.5 py-2 bg-[#140f24] border border-purple-950/70 focus:border-purple-500 rounded-xl text-xs text-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                  Genres (Click to toggle)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {GENRES.filter((g) => g !== 'All').map((g) => {
                    const isSelected = selectedGenres.includes(g);
                    return (
                      <button
                        type="button"
                        key={g}
                        onClick={() => handleGenreToggle(g)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-purple-600 text-white shadow-sm'
                            : 'bg-[#150f24] text-zinc-400 border border-purple-950/60 hover:text-white'
                        }`}
                      >
                        {g}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                  Languages Included in Pack (Multiple supported)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {AVAILABLE_LANGUAGES.map((lang) => {
                    const isSelected = selectedLanguages.includes(lang);
                    return (
                      <button
                        type="button"
                        key={lang}
                        onClick={() => handleLanguageToggle(lang)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-600 text-white shadow-sm'
                            : 'bg-[#150f24] text-zinc-400 border border-purple-950/60 hover:text-white'
                        }`}
                      >
                        {lang}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">Master Resolution</label>
                  <select
                    value={resolution}
                    onChange={(e) => setResolution(e.target.value as any)}
                    className="w-full px-3 py-2 bg-[#140f24] border border-purple-950/70 focus:border-purple-500 rounded-xl text-xs text-white focus:outline-none cursor-pointer"
                  >
                    <option value="480p">480p (SD)</option>
                    <option value="720p">720p (HD)</option>
                    <option value="1080p">1080p (Full HD)</option>
                    <option value="2K">2K (Quad HD)</option>
                    <option value="4K">4K (Ultra HD)</option>
                    <option value="8K">8K (Ultra HD 8K)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">Master Audio</label>
                  <select
                    value={audio}
                    onChange={(e) => setAudio(e.target.value as any)}
                    className="w-full px-3 py-2 bg-[#140f24] border border-purple-950/70 focus:border-purple-500 rounded-xl text-xs text-white focus:outline-none cursor-pointer"
                  >
                    <option value="Dolby Atmos">Dolby Atmos</option>
                    <option value="5.1 Surround">5.1 Surround</option>
                  </select>
                </div>
              </div>

              {/* ADMIN-ONLY PRIVATE FLX DELIVERY CODE + ALL-IN-ONE DM BUNDLE */}
              <div className="p-4 rounded-xl bg-purple-950/25 border border-purple-700/50 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-purple-200 flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-purple-400" />
                    <span>Admin-Only Private Delivery Code (FLX-...)</span>
                  </label>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-950/70 border border-emerald-700/50 text-emerald-300">
                    Hidden from Public API
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={deliveryCode}
                    onChange={(e) => setDeliveryCode(e.target.value.toUpperCase())}
                    className="flex-1 px-3 py-2 bg-[#0d0817] border border-purple-800/70 rounded-lg text-xs text-emerald-300 font-mono font-bold focus:outline-none focus:border-purple-400"
                  />
                  <button
                    type="button"
                    onClick={handleCopyDeliveryCode}
                    className="px-2.5 py-2 rounded-lg bg-[#19112e] hover:bg-purple-900/60 border border-purple-700/50 text-xs text-white flex items-center gap-1 cursor-pointer"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRotateDeliveryCode}
                    disabled={rotatingCode}
                    className="px-2.5 py-2 rounded-lg bg-purple-600/30 hover:bg-purple-600/50 border border-purple-500/50 text-xs text-purple-100 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${rotatingCode ? 'animate-spin' : ''}`} />
                    <span>Rotate</span>
                  </button>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-zinc-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-purple-400" />
                    <span>Protect DM files from forwarding (`protect_content`)</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={protectContent}
                    onChange={(e) => setProtectContent(e.target.checked)}
                    className="w-4 h-4 accent-purple-600 rounded cursor-pointer"
                  />
                </div>

                <div className="space-y-2 pt-2 border-t border-purple-900/50">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-white">
                      {mediaType === 'series'
                        ? 'Series Episodes (DM Delivery — 10+ ep ke liye Channel ID use karo)'
                        : 'All-in-One Pack Files (480p / 720p / 1080p + Multi-Language DM Delivery)'}
                    </span>
                    <button
                      type="button"
                      onClick={handleAddBundleRow}
                      className="px-2 py-1 rounded-md bg-purple-600/30 hover:bg-purple-600/50 text-[10px] font-semibold text-purple-200 flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>{mediaType === 'series' ? 'Add Episode' : 'Add Variant'}</span>
                    </button>
                  </div>

                  {bundleFiles.map((row, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-lg bg-[#0c0816] border border-purple-950/80 space-y-2"
                    >
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={row.quality}
                          onChange={(e) => handleBundleRowChange(idx, 'quality', e.target.value)}
                          placeholder={mediaType === 'series' ? 'Ep 01 - 720p' : '480p / 720p / 1080p'}
                          className="px-2 py-1.5 rounded bg-[#140f24] border border-purple-900/60 text-[11px] text-white font-mono"
                        />
                        <input
                          type="text"
                          value={row.language}
                          onChange={(e) => handleBundleRowChange(idx, 'language', e.target.value)}
                          placeholder="Hindi + English"
                          className="px-2 py-1.5 rounded bg-[#140f24] border border-purple-900/60 text-[11px] text-white"
                        />
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            value={row.telegramFileId || ''}
                            onChange={(e) => handleBundleRowChange(idx, 'telegramFileId', e.target.value)}
                            placeholder="Bot file_id (optional)"
                            className="flex-1 min-w-0 px-2 py-1.5 rounded bg-[#140f24] border border-purple-900/60 text-[11px] text-zinc-200 font-mono"
                          />
                          {bundleFiles.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveBundleRow(idx)}
                              className="p-1.5 text-zinc-500 hover:text-rose-400 cursor-pointer"
                              title="Remove file variant"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={row.telegramChatId || ''}
                          onChange={(e) => handleBundleRowChange(idx, 'telegramChatId', e.target.value)}
                          placeholder="Vault chat_id (e.g. -100123456)"
                          className="px-2 py-1.5 rounded bg-[#140f24] border border-purple-900/60 text-[11px] text-zinc-300 font-mono"
                        />
                        <input
                          type="number"
                          value={row.telegramMessageId ?? ''}
                          onChange={(e) =>
                            handleBundleRowChange(
                              idx,
                              'telegramMessageId',
                              e.target.value ? Number(e.target.value) : undefined
                            )
                          }
                          placeholder="Vault message_id"
                          className="px-2 py-1.5 rounded bg-[#140f24] border border-purple-900/60 text-[11px] text-zinc-300 font-mono"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-purple-950/20 border border-purple-900/40 space-y-1.5">
                <label className="block text-xs font-semibold text-purple-300">
                  Private Vault Storage Channel / One-Time Invite Fallback
                </label>
                <input
                  type="text"
                  value={telegramChannelId}
                  onChange={(e) => setTelegramChannelId(e.target.value)}
                  placeholder="e.g. -100192837465"
                  className="w-full px-3 py-2 bg-[#140f24] border border-purple-900/60 focus:border-purple-500 rounded-lg text-xs text-white font-mono placeholder-zinc-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="md:col-span-5 space-y-4">
              <div className="p-4 rounded-xl bg-[#140f24] border border-purple-900/50 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ImageIcon className="w-4 h-4 text-purple-400" />
                    <label className="text-xs font-bold text-white tracking-wide">
                      Upload Poster
                    </label>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-purple-950/80 border border-purple-800/40 text-purple-300">
                    MongoDB GridFS
                  </span>
                </div>

                <p className="text-[11px] text-zinc-400 leading-normal">
                  Upload custom high-resolution key art directly into MongoDB GridFS. Max 5MB (JPG, PNG, WEBP, GIF, SVG).
                </p>

                {!movie && (
                  <div className="p-2.5 rounded-lg bg-amber-950/40 border border-amber-800/60 text-amber-200 text-[11px] flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>Save this first, then edit it to add a poster.</span>
                  </div>
                )}

                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handlePosterFileChange}
                  accept="image/jpeg,image/jpg,image/png,image/webp,image/gif,image/svg+xml"
                  className="hidden"
                  disabled={!movie}
                />

                {posterError && (
                  <div className="p-2.5 rounded-lg bg-red-950/60 border border-red-800/70 text-red-200 text-xs flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <span className="text-[11px] leading-tight">{posterError}</span>
                  </div>
                )}

                {posterPreviewUrl || customPosterUrl ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-3 p-2.5 rounded-lg bg-purple-950/30 border border-purple-900/60">
                      <div className="w-12 h-16 rounded overflow-hidden bg-black shrink-0 border border-purple-800/50">
                        <img
                          src={posterPreviewUrl || customPosterUrl}
                          alt="Poster preview thumbnail"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          {posterFileDetails?.name || 'Saved Poster'}
                        </p>
                        <p className="text-[10px] text-purple-300 font-mono">
                          {posterFileDetails?.size || 'Stored in MongoDB'}
                        </p>
                        {selectedPosterFile && (
                          <span className="inline-block mt-1 px-1.5 py-0.5 rounded text-[9px] font-semibold bg-amber-950/80 text-amber-300 border border-amber-800/50">
                            Ready to upload on save
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleReplacePosterClick}
                        disabled={!movie}
                        className="flex-1 px-3 py-2 rounded-lg bg-purple-900/40 hover:bg-purple-900/70 border border-purple-700/50 text-purple-200 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Replace Poster</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleRemovePosterClick}
                        className="px-3 py-2 rounded-lg bg-red-950/40 hover:bg-red-900/60 border border-red-800/50 text-red-300 hover:text-red-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <button
                      type="button"
                      onClick={() => movie && fileInputRef.current?.click()}
                      disabled={!movie}
                      className="w-full p-4 rounded-xl border-2 border-dashed border-purple-800/60 hover:border-purple-500 bg-purple-950/20 hover:bg-purple-950/40 text-purple-300 hover:text-white transition-all flex flex-col items-center justify-center gap-2 cursor-pointer group disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <div className="w-9 h-9 rounded-full bg-purple-900/60 group-hover:bg-purple-800/80 flex items-center justify-center text-purple-200 transition-colors">
                        <Upload className="w-4 h-4" />
                      </div>
                      <span className="text-xs font-bold">
                        {movie ? 'Select Poster from Device' : 'Save First to Add Poster'}
                      </span>
                      <span className="text-[10px] text-zinc-400">
                        PNG, JPG, WEBP, or GIF up to 5MB
                      </span>
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Poster Display Aspect Ratio
                </label>
                <select
                  value={posterAspectRatio}
                  onChange={(e) => setPosterAspectRatio(e.target.value as any)}
                  className="w-full px-3 py-2 bg-[#140f24] border border-purple-950/70 focus:border-purple-500 rounded-xl text-xs text-white focus:outline-none cursor-pointer mb-2"
                >
                  {AVAILABLE_ASPECT_RATIOS.map((ratio) => (
                    <option key={ratio.value} value={ratio.value}>
                      {ratio.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Procedural Artwork Motif (Fallback)
                </label>
                <select
                  value={motif}
                  onChange={(e) => setMotif(e.target.value as any)}
                  className="w-full px-3 py-2 bg-[#140f24] border border-purple-950/70 focus:border-purple-500 rounded-xl text-xs text-white focus:outline-none cursor-pointer mb-2"
                >
                  <option value="nebula">Deep Nebula (Violet/Space)</option>
                  <option value="cyberpunk">Cyberpunk Skyline (Neon Magenta)</option>
                  <option value="noir">Noir Chiaroscuro (Deep Shadows)</option>
                  <option value="solaris">Solaris (Golden Corona)</option>
                  <option value="deepsea">Subsurface Abyss (Bioluminescent)</option>
                  <option value="monolith">Monolith (Geometric Purple)</option>
                  <option value="quantum">Quantum Vanguard (Orbital Particles)</option>
                  <option value="archive">Archive Broadcast (Retro Waveform)</option>
                </select>

                <div
                  className={`rounded-xl overflow-hidden border border-purple-900/50 bg-black shadow-lg relative ${
                    posterAspectRatio === '2:3'
                      ? 'aspect-[2/3]'
                      : posterAspectRatio === '16:9'
                      ? 'aspect-video'
                      : posterAspectRatio === '1:1'
                      ? 'aspect-square'
                      : 'aspect-[4/5]'
                  }`}
                >
                  <MoviePosterArt movie={previewMovie} variant="poster" className="w-full h-full object-cover" />
                  {isUploadingPoster && (
                    <div className="absolute inset-0 bg-black/80 backdrop-blur-xs flex flex-col items-center justify-center gap-2 z-10">
                      <Loader2 className="w-6 h-6 text-purple-400 animate-spin" />
                      <span className="text-xs font-semibold text-white">
                        Uploading to MongoDB GridFS...
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#140f24] border border-purple-950/60 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs font-semibold text-white block">Published on Storefront</span>
                    <span className="text-[10px] text-zinc-400">Toggle visibility to public customers</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={isEnabled}
                    onChange={(e) => setIsEnabled(e.target.checked)}
                    className="w-4 h-4 accent-purple-600 rounded cursor-pointer"
                  />
                </div>

                <div className="pt-2 border-t border-purple-950/60 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-semibold text-white block">Primary Featured Hero</span>
                    <span className="text-[10px] text-zinc-400">Receives top showcase attention</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={isFeatured}
                    onChange={(e) => setIsFeatured(e.target.checked)}
                    className="w-4 h-4 accent-purple-600 rounded cursor-pointer"
                  />
                </div>

                <div className="pt-2 border-t border-purple-950/60 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-semibold text-white block">Hero Carousel Order</span>
                    <span className="text-[10px] text-zinc-400">0 = off, 1–3 = auto-swipe slots</span>
                  </div>
                  <input
                    type="number"
                    min="0"
                    max="5"
                    value={heroOrder}
                    onChange={(e) => setHeroOrder(Number(e.target.value))}
                    className="w-16 px-2 py-1 rounded bg-[#0c0816] border border-purple-800/60 text-xs text-white font-mono text-center"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-purple-950/60 flex items-center justify-end gap-3 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isUploadingPoster}
              className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-300 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isUploadingPoster}
              className="px-6 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-violet-700 hover:from-purple-500 hover:to-violet-600 text-white font-semibold text-xs sm:text-sm shadow-md shadow-purple-950 transition-all cursor-pointer flex items-center gap-2 disabled:opacity-50"
            >
              {isUploadingPoster && <Loader2 className="w-4 h-4 animate-spin text-white" />}
              <span>
                {isUploadingPoster
                  ? 'Uploading Poster...'
                  : isEditing
                  ? 'Save Changes'
                  : 'Publish to Catalog'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
