import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BellRing,
  Globe,
  Home,
  IdCard,
  Info,
  Phone,
  ShieldPlus,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type { AppView, MatchRoom } from '../types';
import { extractRoomCode } from '../utils/helpers';

interface WelcomeViewProps {
  rooms: MatchRoom[];
  tournamentCount: number;
  onNavigate: (view: AppView) => void;
  onOpenAuth: () => void;
  onOpenCreateRoom: () => void;
  onOpenRoom: (roomId: string) => void;
}

export function WelcomeView({
  rooms,
  tournamentCount,
  onNavigate,
  onOpenAuth,
  onOpenCreateRoom,
  onOpenRoom,
}: WelcomeViewProps) {
  const { user, profile } = useAuth();
  const [roomCodeInput, setRoomCodeInput] = useState('');

  const handleQuickJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const extracted = extractRoomCode(roomCodeInput);
    if (!extracted) return;
    onOpenRoom(extracted);
  };

  const upcomingRoom = useMemo(() => {
    const now = Date.now();
    const future = rooms
      .filter((r) => typeof r.matchAt === 'number' && r.matchAt > now)
      .sort((a, b) => (a.matchAt || 0) - (b.matchAt || 0));
    return future[0] || null;
  }, [rooms]);

  const upcomingLabel = useMemo(() => {
    if (!upcomingRoom?.matchAt) return null;
    const diffMs = upcomingRoom.matchAt - Date.now();
    const hours = Math.max(0, Math.floor(diffMs / 3600000));
    const mins = Math.max(1, Math.floor((diffMs % 3600000) / 60000));
    if (hours > 24) {
      const days = Math.floor(hours / 24);
      return `${days} gün sonra`;
    }
    return hours > 0 ? `${hours} saat ${mins} dk içinde` : `${mins} dk içinde`;
  }, [upcomingRoom]);

  const menuItems = [
    {
      icon: Home,
      title: 'ANASAYFA',
      subtitle: 'Maç odaları ve keşfet merkezi',
      onClick: () => onNavigate('discover'),
    },
    {
      icon: UserCheck,
      title: user && profile ? `HESABIM (${profile.name.toUpperCase()})` : 'ÜYE OL / GİRİŞ YAP',
      subtitle: user ? 'Profil fotoğrafı ve hesap ayarları' : 'Hesabını oluştur, oturum aç',
      onClick: onOpenAuth,
    },
    {
      icon: ShieldPlus,
      title: 'KADRO OLUŞTUR',
      subtitle: 'Yeni maç odası ve 7v7 kadro kur',
      onClick: onOpenCreateRoom,
    },
    {
      icon: Globe,
      title: 'ONLINE KADRO OLUŞTUR',
      subtitle: 'Aktif odalara katıl, canlı taktik yap',
      onClick: () => onNavigate('discover'),
    },
    {
      icon: IdCard,
      title: 'OYUNCU KARTI TASARLA',
      subtitle: 'FC 27 stüdyosunda kartını tasarla ve indir',
      onClick: () => onNavigate('studio'),
    },
    {
      icon: Info,
      title: 'HAKKIMIZDA',
      subtitle: "KadroKur'un amacı ve organizasyon özellikleri",
      onClick: () => onNavigate('about'),
    },
    {
      icon: Phone,
      title: 'İLETİŞİM',
      subtitle: 'İletişim bilgileri ve destek mesajı formu',
      onClick: () => onNavigate('contact'),
    },
  ];

  const featuredRooms = rooms.slice(0, 2);

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 sm:py-10 min-h-[calc(100vh-88px)] flex items-center">
      <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center">
        {/* Transparent Glass Welcome Panel with 7 vertically stacked icon menus */}
        <div className="lg:col-span-6 xl:col-span-5 glass-welcome rounded-3xl p-5 sm:p-7 space-y-5">
          <div className="space-y-2">
            <p className="text-xs font-bold tracking-wider text-emerald-400">
              KadroKur · Karşılama Merkezi
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight leading-none text-white text-balance">
              Sahaya Çıkmaya <span className="text-emerald-400">Hazır mısın?</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Canlı 7&apos;ye 7 halı saha odaları kur, 3D sahada taktik belirle, FC 27 kartını
              tasarla ve turnuvayı başlat.
            </p>
          </div>

          <nav aria-label="Karşılama Ana Menüsü" className="flex flex-col gap-2.5">
            {menuItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.title}
                  type="button"
                  onClick={item.onClick}
                  className="welcome-menu-btn w-full min-h-[58px] flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#101827]/75 border border-white/15 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold tracking-wide text-white truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">{item.subtitle}</div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-emerald-400 shrink-0" />
                </button>
              );
            })}
          </nav>
        </div>

        {/* Right Side: Live Overview, Smart Reminder & Quick Room Join */}
        <div className="lg:col-span-6 xl:col-span-7 space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="glass-welcome rounded-2xl p-4 sm:p-5">
              <div className="text-xs font-semibold text-slate-400">Aktif Maç Odası</div>
              <div className="font-mono-num text-3xl font-bold text-emerald-400 mt-1">
                {rooms.length}
              </div>
            </div>
            <div className="glass-welcome rounded-2xl p-4 sm:p-5">
              <div className="text-xs font-semibold text-slate-400">Aktif Turnuva</div>
              <div className="font-mono-num text-3xl font-bold text-white mt-1">
                {tournamentCount}
              </div>
            </div>
            <div className="glass-welcome rounded-2xl p-4 sm:p-5 col-span-2 sm:col-span-1">
              <div className="text-xs font-semibold text-slate-400">Maç Sistemi</div>
              <div className="font-display text-2xl font-bold text-emerald-300 mt-1">
                7v7 · 3D Saha
              </div>
            </div>
          </div>

          {/* Akıllı Yaklaşan Maç Hatırlatıcısı */}
          {upcomingRoom && (
            <div className="glass-welcome rounded-2xl p-4 border border-amber-400/30 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-400/35 text-amber-300 flex items-center justify-center shrink-0">
                  <BellRing className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[11px] font-extrabold text-amber-300">
                    YAKLAŞAN MAÇ HATIRLATICI · {upcomingLabel}
                  </div>
                  <div className="text-xs font-bold text-white truncate">
                    {upcomingRoom.title} — {upcomingRoom.pitchName} ({upcomingRoom.startTime})
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenRoom(upcomingRoom.id)}
                className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold transition shrink-0"
              >
                Odaya Gir
              </button>
            </div>
          )}

          <div className="glass-welcome rounded-3xl p-5 sm:p-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-extrabold text-white">
                  Hızlı Oda Kodu / Davet ile Katıl
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Arkadaşının paylaştığı oda kodunu veya davet linkini girerek sahaya bağlan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('tournaments')}
                className="px-3.5 py-2 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-amber-200 text-xs font-bold transition"
              >
                Turnuva Merkezi
              </button>
            </div>

            <form onSubmit={handleQuickJoin} className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={roomCodeInput}
                onChange={(e) => setRoomCodeInput(e.target.value)}
                placeholder="Örn: bolluca-a1b2 veya tam davet linki"
                className="flex-1 px-4 py-3 rounded-xl bg-[#090D16]/85 border border-white/15 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400 outline-none"
              />
              <button
                type="submit"
                className="px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm transition whitespace-nowrap"
              >
                Odaya Bağlan
              </button>
            </form>

            {featuredRooms.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                {featuredRooms.map((room) => (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => onOpenRoom(room.id)}
                    className="text-left rounded-2xl border border-white/15 bg-[#090D16]/75 hover:border-emerald-400/60 p-4 transition"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span className="font-mono-num text-emerald-300 font-bold">
                        {room.occupiedCount}/{room.capacity} Dolu
                      </span>
                      <span className="font-mono-num">#{room.id}</span>
                    </div>
                    <div className="text-sm font-extrabold text-white truncate mt-1.5">
                      {room.title}
                    </div>
                    <div className="text-xs text-slate-400 truncate mt-0.5">
                      {room.pitchName} · {room.matchDate} {room.startTime}
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-emerald-400/25 bg-[#090D16]/75 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-300">
                    <Sparkles className="w-3.5 h-3.5" />
                    30 Saniyede İlk Maç Rehberi
                  </span>
                  <button
                    type="button"
                    onClick={onOpenCreateRoom}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold"
                  >
                    İlk Maçını Kur
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-slate-300">
                  <div className="rounded-xl bg-white/5 px-3 py-2">
                    <strong className="text-white">1. Oda Aç:</strong> Saha, saat ve 7v7 taktik seç.
                  </div>
                  <div className="rounded-xl bg-white/5 px-3 py-2">
                    <strong className="text-white">2. Davet At:</strong> WhatsApp kartını gruba gönder.
                  </div>
                  <div className="rounded-xl bg-white/5 px-3 py-2">
                    <strong className="text-white">3. Kadroyu Diz:</strong> Ödemeyi ve mevkileri yönet.
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
