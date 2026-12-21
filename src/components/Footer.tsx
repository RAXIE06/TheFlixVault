import React from 'react';
import { Lock, Send, Package, ShieldCheck, Sparkles } from 'lucide-react';
import { InfoModalContent } from '../types';

interface FooterProps {
  onOpenInfo: (info: InfoModalContent) => void;
  onOpenAdminAccess: () => void;
  onOpenMyOrders?: () => void;
}

export const Footer: React.FC<FooterProps> = ({
  onOpenInfo,
  onOpenAdminAccess,
  onOpenMyOrders,
}) => {
  return (
    <footer className="w-full bg-[#06050b] border-t border-purple-900/40 text-zinc-400 text-xs">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        {/* Top Brand & Quick Actions Card */}
        <div className="rounded-2xl bg-gradient-to-br from-[#120c22] via-[#0c0817] to-[#080610] border border-purple-800/40 p-4 sm:p-6 shadow-xl shadow-purple-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-lg sm:text-xl font-bold tracking-tight text-white font-['Outfit']">
                Flix<span className="text-purple-400">Vault</span>
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-purple-950/90 border border-purple-700/50 text-purple-300">
                <Sparkles className="w-2.5 h-2.5 text-purple-400" />
                <span>4K VIP</span>
              </span>
            </div>
            <p className="text-zinc-400 text-xs leading-relaxed max-w-md">
              Instant UPI checkout &amp; one-click Telegram VIP channel access.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenMyOrders && (
              <button
                onClick={onOpenMyOrders}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-purple-600/20 hover:bg-purple-600/35 text-purple-200 hover:text-white border border-purple-500/50 transition-all cursor-pointer font-semibold text-xs"
              >
                <Package className="w-3.5 h-3.5 text-purple-300" />
                <span>My Orders</span>
              </button>
            )}

            <a
              href="https://t.me/Premium_MembershipXBot"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-emerald-950/60 hover:bg-emerald-900/70 text-emerald-300 hover:text-emerald-200 border border-emerald-700/50 transition-all font-semibold text-xs"
            >
              <Send className="w-3.5 h-3.5" />
              <span>@Premium_MembershipXBot</span>
            </a>
          </div>
        </div>

        {/* Compact Navigation Links */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 px-1">
          <div>
            <h4 className="font-semibold text-purple-300 uppercase tracking-wider text-[10px] mb-2 font-mono">
              Browse
            </h4>
            <ul className="space-y-1.5 text-xs">
              <li>
                <a href="#featured-showcase" className="hover:text-white transition-colors">
                  Featured Movie
                </a>
              </li>
              <li>
                <a href="#secondary-collection" className="hover:text-white transition-colors">
                  Collection
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-semibold text-purple-300 uppercase tracking-wider text-[10px] mb-2 font-mono">
              Platform
            </h4>
            <ul className="space-y-1.5 text-xs">
              <li>
                <button
                  onClick={() => onOpenInfo({ title: 'About FlixVault', type: 'about' })}
                  className="hover:text-white transition-colors text-left cursor-pointer"
                >
                  About Us
                </button>
              </li>
              <li>
                <button
                  onClick={() => onOpenInfo({ title: 'Contact Support', type: 'contact' })}
                  className="hover:text-white transition-colors text-left cursor-pointer"
                >
                  Contact
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-semibold text-purple-300 uppercase tracking-wider text-[10px] mb-2 font-mono">
              Legal
            </h4>
            <ul className="space-y-1.5 text-xs">
              <li>
                <button
                  onClick={() => onOpenInfo({ title: 'Terms of Service', type: 'terms' })}
                  className="hover:text-white transition-colors text-left cursor-pointer"
                >
                  Terms
                </button>
              </li>
              <li>
                <button
                  onClick={() => onOpenInfo({ title: 'Privacy Policy', type: 'privacy' })}
                  className="hover:text-white transition-colors text-left cursor-pointer"
                >
                  Privacy
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-semibold text-purple-300 uppercase tracking-wider text-[10px] mb-2 font-mono">
              Trust
            </h4>
            <div className="space-y-1.5 text-xs text-zinc-400">
              <div className="flex items-center gap-1.5 text-emerald-300/90">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Verified UPI</span>
              </div>
              <div className="text-[11px] text-zinc-500">Instant Link Delivery</div>
            </div>
          </div>
        </div>

        {/* Clean Bottom Bar */}
        <div className="pt-4 border-t border-purple-950/50 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-zinc-500">
          <span>&copy; 2026 FlixVault. All rights reserved.</span>

          <button
            onClick={onOpenAdminAccess}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#110c1f] hover:bg-purple-950/60 text-zinc-400 hover:text-purple-200 border border-purple-900/50 hover:border-purple-700/60 transition-all cursor-pointer font-medium"
            title="Open Admin Access Portal"
          >
            <Lock className="w-3 h-3 text-purple-400" />
            <span>Admin</span>
          </button>
        </div>
      </div>
    </footer>
  );
};
