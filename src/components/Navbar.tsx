import { Bell, Shield, User } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type { AnnouncementData, AppView } from '../types';

interface NavbarProps {
  currentView: AppView;
  onNavigate: (view: AppView) => void;
  onOpenAuth: () => void;
  unreadChatCount: number;
  unreadNotificationsCount: number;
  onToggleNotifications: () => void;
  announcement: AnnouncementData | null;
}

export function Navbar({
  currentView,
  onNavigate,
  onOpenAuth,
  unreadChatCount,
  unreadNotificationsCount,
  onToggleNotifications,
  announcement,
}: NavbarProps) {
  const { user, profile, isAdmin, isVerified, resendVerification, refreshAuthUser } = useAuth();

  const navItems: { id: AppView; label: string }[] = [
    { id: 'welcome', label: 'Karşılama' },
    { id: 'discover', label: 'Odalar' },
    { id: 'booking', label: 'Randevu' },
    { id: 'tournaments', label: 'Turnuva' },
    { id: 'studio', label: 'Kart Stüdyosu' },
    { id: 'chat', label: 'Sohbet' },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-white/15 bg-[#090D16]/80 backdrop-blur-xl">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Brand wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('welcome')}
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-lg"
        >
          <img
            src="/src/assets/images/fc_card_emblem_1795774549806.jpg"
            alt="KadroKur"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-lg object-cover border border-emerald-400/40"
          />
          <span className="font-display text-2xl font-extrabold tracking-tight text-white">
            Kadro<span className="text-emerald-400">Kur</span>
          </span>
        </button>

        {/* Zone 2: Single-line navigation links */}
        <nav className="hidden md:flex items-center gap-6 overflow-x-auto">
          {navItems.map((item) => {
            const active = currentView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative py-1 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'text-emerald-400'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {item.label}
                {item.id === 'chat' && unreadChatCount > 0 && (
                  <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-500 text-slate-950 font-mono-num text-[10px] font-bold">
                    {unreadChatCount > 9 ? '9+' : unreadChatCount}
                  </span>
                )}
              </button>
            );
          })}
          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className={`inline-flex items-center gap-1.5 py-1 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors ${
                currentView === 'admin'
                  ? 'text-amber-300'
                  : 'text-amber-200/80 hover:text-amber-200'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              Admin
            </button>
          )}
        </nav>

        {/* Zone 3: Primary user action */}
        <div className="flex items-center gap-2 shrink-0">
          {user && (
            <button
              type="button"
              onClick={onToggleNotifications}
              aria-label="Bildirimler"
              className="relative w-10 h-10 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 flex items-center justify-center text-slate-200 transition"
            >
              <Bell className="w-4 h-4" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 px-1.5 py-0.5 rounded-full bg-emerald-400 text-slate-950 font-mono-num text-[10px] font-bold">
                  {unreadNotificationsCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenAuth}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold whitespace-nowrap shrink-0 transition shadow-lg shadow-emerald-500/20"
          >
            <User className="w-3.5 h-3.5" />
            <span className="max-w-[130px] truncate">
              {user && profile ? profile.name : 'Giriş / Kayıt'}
            </span>
          </button>
        </div>
      </div>

      {/* Email Verification Prompt Banner (only when signed in with unverified email) */}
      {user && !isVerified && (
        <div className="bg-amber-500/15 border-t border-amber-400/30 px-4 py-2 text-xs text-amber-200 flex flex-wrap items-center justify-center gap-3">
          <span>E-posta adresiniz henüz doğrulanmadı. Yazma işlemleri için doğrulama gereklidir.</span>
          <button
            type="button"
            onClick={() => resendVerification()}
            className="underline font-bold hover:text-white"
          >
            Doğrulama Maili Gönder
          </button>
          <button
            type="button"
            onClick={() => refreshAuthUser()}
            className="px-2.5 py-1 rounded bg-amber-400 text-slate-950 font-bold"
          >
            Doğruladım, Yenile
          </button>
        </div>
      )}

      {/* Admin Announcement Ticker */}
      {announcement && announcement.active && announcement.text && (
        <div className="ticker-wrap overflow-hidden border-t border-emerald-400/25 bg-[#082219]/90 py-1.5 text-xs font-semibold text-emerald-200">
          <div className="ticker-track">
            <span className="px-10">📢 {announcement.text}</span>
            <span className="px-10" aria-hidden="true">
              📢 {announcement.text}
            </span>
          </div>
        </div>
      )}

      {/* Mobile bottom-strip quick nav (keeps mobile navigation single-row & <=15% height) */}
      <div className="md:hidden flex items-center gap-2 px-3 py-2 border-t border-white/10 overflow-x-auto bg-[#090D16]/90">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onNavigate(item.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 ${
              currentView === item.id
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-white/5 text-slate-300'
            }`}
          >
            {item.label}
          </button>
        ))}
        {isAdmin && (
          <button
            type="button"
            onClick={() => onNavigate('admin')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 ${
              currentView === 'admin'
                ? 'bg-amber-400 text-slate-950'
                : 'bg-amber-400/15 text-amber-200'
            }`}
          >
            Admin
          </button>
        )}
      </div>
    </header>
  );
}
