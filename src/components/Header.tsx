import React, { useState, useRef, useEffect } from 'react';
import {
  Sparkles,
  Megaphone,
  Package,
  LifeBuoy,
  Globe,
  Check,
  ChevronDown,
} from 'lucide-react';
import {
  AppLanguage,
  LANGUAGE_OPTIONS,
  TRANSLATIONS,
} from '../i18n/translations';

interface HeaderProps {
  hasSecondaryMovies: boolean;
  onNavigate: (sectionId: string) => void;
  onOpenAdminAccess?: () => void;
  onOpenMyOrders?: () => void;
  announcementText?: string;
  announcementEnabled?: boolean;
  language: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
}

export const Header: React.FC<HeaderProps> = ({
  hasSecondaryMovies,
  onNavigate,
  onOpenMyOrders,
  announcementText,
  announcementEnabled = true,
  language,
  onChangeLanguage,
}) => {
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langMenuRef = useRef<HTMLDivElement | null>(null);

  const t = TRANSLATIONS[language] || TRANSLATIONS.hinglish;
  const activeLangOption =
    LANGUAGE_OPTIONS.find((opt) => opt.code === language) || LANGUAGE_OPTIONS[1];

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        langMenuRef.current &&
        !langMenuRef.current.contains(event.target as Node)
      ) {
        setLangMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const fallback =
    '📢 Welcome to FlixVault — Buy any movie for just ₹19! Instant Telegram delivery. Support: @Premium_MembershipXBot';
  const notice = announcementText || fallback;
  const showMarquee = announcementEnabled && notice.trim().length > 0;

  return (
    <>
      {/* ANNOUNCEMENT MARQUEE */}
      {showMarquee && (
        <div className="w-full bg-gradient-to-r from-purple-900 via-purple-700 to-purple-900 overflow-hidden border-b border-purple-500/30 relative">
          <div className="relative flex items-center h-8 sm:h-9">
            <style>{`
              @keyframes flixvault-marquee {
                0% { transform: translateX(100%); }
                100% { transform: translateX(-100%); }
              }
              .flixvault-marquee-text {
                animation: flixvault-marquee 30s linear infinite;
                white-space: nowrap;
                display: inline-block;
                padding-left: 20px;
              }
              .flixvault-marquee-text:hover {
                animation-play-state: paused;
              }
            `}</style>

            <div className="absolute left-2 z-10 flex items-center justify-center w-6 h-6 rounded-full bg-purple-950/80 border border-purple-500/50 shadow-md">
              <Megaphone className="w-3 h-3 text-purple-200" />
            </div>

            <div className="flixvault-marquee-text text-xs sm:text-sm font-semibold text-white tracking-wide">
              {notice}
            </div>
          </div>
        </div>
      )}

      {/* MAIN HEADER */}
      <header className="sticky top-0 z-40 w-full bg-[#08070d]/95 backdrop-blur-md border-b border-purple-950/40">
        <div className="max-w-5xl mx-auto px-3 sm:px-6">
          <div className="flex items-center justify-between gap-1.5 sm:gap-2 h-14 sm:h-16">
            {/* Logo */}
            <button
              onClick={() => onNavigate('featured-showcase')}
              className="flex items-center text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 rounded-md py-1 cursor-pointer shrink-0"
              aria-label="FlixVault Home"
            >
              <span className="text-base sm:text-xl font-bold tracking-tight text-white font-['Outfit'] whitespace-nowrap">
                Flix<span className="text-purple-400">Vault</span>
              </span>
            </button>

            {/* Navigation */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 text-xs font-medium shrink-0">
              <button
                onClick={() => onNavigate('featured-showcase')}
                className="text-zinc-300 hover:text-white transition-colors cursor-pointer hidden md:inline whitespace-nowrap"
              >
                Featured
              </button>

              {hasSecondaryMovies && (
                <button
                  onClick={() => onNavigate('secondary-collection')}
                  className="text-zinc-400 hover:text-purple-300 transition-colors cursor-pointer hidden md:inline whitespace-nowrap"
                >
                  Collection
                </button>
              )}

              {/* Language Selector */}
              <div className="relative" ref={langMenuRef}>
                <button
                  type="button"
                  onClick={() => setLangMenuOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#150f26] hover:bg-purple-950/70 text-purple-200 border border-purple-700/50 transition-all cursor-pointer font-semibold text-[11px] sm:text-xs whitespace-nowrap"
                  title="Select Language"
                  aria-label="Select Language"
                >
                  <Globe className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                  <span>{activeLangOption.shortLabel}</span>
                  <ChevronDown className="w-3 h-3 text-purple-400 shrink-0" />
                </button>

                {langMenuOpen && (
                  <div className="fixed left-3 right-3 top-[92px] sm:top-auto sm:left-auto sm:right-0 sm:mt-2 sm:w-48 max-w-[calc(100vw-1.5rem)] max-h-[70vh] overflow-y-auto rounded-2xl bg-[#120d22] border border-purple-700/60 shadow-2xl shadow-black/90 py-1.5 z-50">
                    <div className="px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider text-zinc-400 border-b border-purple-950/60">
                      Language / भाषा
                    </div>
                    {LANGUAGE_OPTIONS.map((opt) => {
                      const isSelected = opt.code === language;
                      return (
                        <button
                          key={opt.code}
                          type="button"
                          onClick={() => {
                            onChangeLanguage(opt.code);
                            setLangMenuOpen(false);
                          }}
                          className={`w-full px-3.5 py-2.5 text-left text-xs flex items-center justify-between transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-purple-600/30 text-white font-bold'
                              : 'text-zinc-300 hover:bg-purple-950/50 hover:text-white'
                          }`}
                        >
                          <span className="truncate">{opt.label}</span>
                          {isSelected && (
                            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 ml-2" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* My Orders Button */}
              {onOpenMyOrders && (
                <button
                  onClick={onOpenMyOrders}
                  className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-full bg-purple-600/20 hover:bg-purple-600/35 text-purple-200 hover:text-white border border-purple-500/50 transition-all cursor-pointer font-semibold text-[11px] sm:text-xs shadow-sm whitespace-nowrap"
                  title={t.myOrders}
                  aria-label={t.myOrders}
                >
                  <Package className="w-3.5 h-3.5 text-purple-300 shrink-0" />
                  <span>{t.myOrders}</span>
                </button>
              )}

              {/* Support Button */}
              <a
                href="https://t.me/Premium_MembershipXBot"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-full bg-emerald-950/50 hover:bg-emerald-900/60 text-emerald-300 hover:text-emerald-200 border border-emerald-700/50 transition-all font-semibold text-[11px] sm:text-xs whitespace-nowrap"
                title={t.supportTeam}
                aria-label={t.supportTeam}
              >
                <LifeBuoy className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">{t.supportTeam}</span>
                <span className="sm:hidden">{t.support}</span>
              </a>

              <span className="hidden lg:inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono tracking-wider bg-purple-950/80 border border-purple-800/40 text-purple-300 whitespace-nowrap">
                <Sparkles className="w-2.5 h-2.5 text-purple-400" />
                <span>4K MASTER</span>
              </span>
            </div>
          </div>
        </div>
      </header>
    </>
  );
};
