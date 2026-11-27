import { useMemo, useState } from 'react';
import { Lock, Share2, Shuffle, Unlock, X } from 'lucide-react';
import { ISTANBUL_LOCATIONS } from '../constants/football';
import { useToast } from '../contexts/ToastContext';
import type { MatchHistoryItem, MatchRoom, SponsorItem } from '../types';
import { safeHttpUrl, safeImageUrl } from '../utils/helpers';

interface DiscoverViewProps {
  rooms: MatchRoom[];
  sponsors: SponsorItem[];
  matchHistory: MatchHistoryItem[];
  onOpenCreateRoom: () => void;
  onOpenRoom: (roomId: string) => void;
}

export function DiscoverView({
  rooms,
  sponsors,
  matchHistory,
  onOpenCreateRoom,
  onOpenRoom,
}: DiscoverViewProps) {
  const { showToast } = useToast();
  const [search, setSearch] = useState('');
  const [regionFilter, setRegionFilter] = useState('');
  const [districtFilter, setDistrictFilter] = useState('');
  const [accessFilter, setAccessFilter] = useState<'all' | 'open' | 'available'>('all');

  const [shuffleOpen, setShuffleOpen] = useState(false);
  const [shuffleInput, setShuffleInput] = useState('');
  const [shuffleResult, setShuffleResult] = useState<{
    teamA: string[];
    teamB: string[];
    bench: string[];
  } | null>(null);

  const allDistricts = useMemo(() => {
    let list: string[] = [];
    if (regionFilter && ISTANBUL_LOCATIONS[regionFilter]) {
      list = Object.keys(ISTANBUL_LOCATIONS[regionFilter]);
    } else {
      Object.values(ISTANBUL_LOCATIONS).forEach((d) => list.push(...Object.keys(d)));
    }
    return [...new Set(list)].sort((a, b) => a.localeCompare(b, 'tr'));
  }, [regionFilter]);

  const filteredRooms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rooms
      .filter((room) => {
        if (regionFilter && room.region !== regionFilter) return false;
        if (districtFilter && room.district !== districtFilter) return false;
        if (accessFilter === 'open' && room.hasPin) return false;
        if (accessFilter === 'available' && room.occupiedCount >= room.capacity) return false;
        if (q) {
          const hay = `${room.title} ${room.pitchName} ${room.district} ${room.ownerName}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (a.matchAt || 0) - (b.matchAt || 0));
  }, [rooms, search, regionFilter, districtFilter, accessFilter]);

  const activeSponsors = sponsors.filter((s) => s.active);

  const copyInvite = async (room: MatchRoom) => {
    const url = `${window.location.origin}/?room=${encodeURIComponent(room.id)}`;
    const text = `⚽ ${room.title}\n🏟️ ${room.pitchName} (${room.matchDate} ${room.startTime})\n🔗 ${url}\n🏷️ Oda Kodu: ${room.id}`;
    await navigator.clipboard?.writeText(text).catch(() => {});
    showToast('Davet metni kopyalandı.', 'success');
  };

  const runShuffle = () => {
    const names = shuffleInput
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (names.length < 2) {
      showToast('En az 2 oyuncu adı yazın.', 'warn');
      return;
    }
    const pool = [...names];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    setShuffleResult({
      teamA: pool.slice(0, 7),
      teamB: pool.slice(7, 14),
      bench: pool.slice(14),
    });
  };

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header */}
      <div className="glass-panel rounded-3xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold text-emerald-400">Online Maç Organizasyonu</p>
          <h2 className="font-display text-3xl font-extrabold text-white mt-0.5">
            Aktif Maç Odaları ve Keşfet
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Açık odalara katıl, doluluğu canlı izle veya kendi 7&apos;ye 7 maç odanı başlat.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={onOpenCreateRoom}
            className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition"
          >
            Yeni Oda Oluştur
          </button>
          <button
            type="button"
            onClick={() => setShuffleOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-white text-xs font-bold transition"
          >
            <Shuffle className="w-3.5 h-3.5" />
            Hızlı 7v7 Kura
          </button>
        </div>
      </div>

      {/* Admin-Managed Active Sponsors */}
      {activeSponsors.length > 0 && (
        <div className="glass-panel rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-amber-300">Destekçi Sponsorlar</h3>
            <span className="text-xs text-slate-400">Sponsorlu</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {activeSponsors.map((sp) => {
              const img = safeImageUrl(sp.imageUrl);
              const link = safeHttpUrl(sp.linkUrl);
              return (
                <a
                  key={sp.id}
                  href={link || '#'}
                  target={link ? '_blank' : undefined}
                  rel="noopener noreferrer"
                  className="flex items-center gap-3 rounded-xl border border-white/10 bg-[#090D16]/75 p-3 hover:border-amber-400/50 transition"
                >
                  {img ? (
                    <img
                      src={img}
                      alt={sp.title}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-lg object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-lg bg-amber-400/15 text-amber-300 font-bold flex items-center justify-center shrink-0">
                      SP
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-white truncate">{sp.title}</div>
                    {sp.description && (
                      <div className="text-[11px] text-slate-400 truncate">{sp.description}</div>
                    )}
                  </div>
                </a>
              );
            })}
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="glass-panel rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Oda, halı saha veya ilçe ara..."
          className="px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
        />
        <select
          value={regionFilter}
          onChange={(e) => {
            setRegionFilter(e.target.value);
            setDistrictFilter('');
          }}
          className="px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
        >
          <option value="">Tüm Bölgeler</option>
          {Object.keys(ISTANBUL_LOCATIONS).map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <select
          value={districtFilter}
          onChange={(e) => setDistrictFilter(e.target.value)}
          className="px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
        >
          <option value="">Tüm İlçeler</option>
          {allDistricts.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <select
          value={accessFilter}
          onChange={(e) => setAccessFilter(e.target.value as 'all' | 'open' | 'available')}
          className="px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
        >
          <option value="all">Tüm Odalar (Açık &amp; Şifreli)</option>
          <option value="open">Sadece Şifresiz Açık Odalar</option>
          <option value="available">Sadece Boş Yeri Olanlar</option>
        </select>
      </div>

      {/* Rooms Grid */}
      {filteredRooms.length === 0 ? (
        <div className="glass-panel rounded-3xl p-10 text-center space-y-2">
          <div className="text-lg font-extrabold text-white">
            Kriterlere uygun aktif maç odası bulunamadı.
          </div>
          <p className="text-xs text-slate-400">
            Filtreleri temizleyebilir veya yeni bir maç odası oluşturabilirsiniz.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredRooms.map((room) => {
            const pct = Math.min(100, Math.round((room.occupiedCount / room.capacity) * 100));
            const fee = room.capacity > 0 ? Math.round((room.pitchPrice || 0) / room.capacity) : 0;
            return (
              <div
                key={room.id}
                className="glass-panel rounded-3xl p-5 flex flex-col justify-between gap-4 hover:border-emerald-400/50 transition"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="font-mono-num text-emerald-300 font-bold">
                      {room.occupiedCount}/{room.capacity} Dolu
                    </span>
                    <span className="inline-flex items-center gap-1">
                      {room.hasPin ? (
                        <>
                          <Lock className="w-3 h-3 text-amber-300" /> Şifreli
                        </>
                      ) : (
                        <>
                          <Unlock className="w-3 h-3 text-emerald-300" /> Açık
                        </>
                      )}
                      <span>·</span>
                      <span className="font-mono-num">#{room.id}</span>
                    </span>
                  </div>

                  <div>
                    <h3 className="text-base font-extrabold text-white truncate">{room.title}</h3>
                    <p className="text-xs text-emerald-300 font-semibold mt-0.5">
                      {room.pitchName}
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {room.region} / {room.district}
                    </p>
                    <p className="text-xs text-slate-300 mt-1 font-mono-num">
                      {room.matchDate} · {room.startTime} - {room.endTime}
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Oda Sahibi: {room.ownerName} · {fee} ₺/kişi
                    </p>
                  </div>

                  <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-500 to-emerald-300 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenRoom(room.id)}
                    className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition"
                  >
                    Odaya Katıl
                  </button>
                  <button
                    type="button"
                    onClick={() => copyInvite(room)}
                    aria-label="Daveti kopyala"
                    className="px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-bold text-white"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Match History Archive */}
      <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-extrabold text-white">Geçmiş Maçlar ve Skor Arşivi</h3>
            <p className="text-xs text-slate-400">
              Tamamlanan turnuva ve oda maçlarının kayıtlı sonuçları.
            </p>
          </div>
          <span className="font-mono-num text-xs font-bold text-emerald-300">
            {matchHistory.length} Maç
          </span>
        </div>

        {matchHistory.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">Henüz arşivlenmiş maç sonucu yok.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {matchHistory.slice(0, 9).map((m) => (
              <div
                key={m.id}
                className="rounded-2xl border border-white/10 bg-[#090D16]/75 p-4 space-y-1.5"
              >
                <div className="text-[11px] text-slate-400 truncate">
                  {m.title} {m.pitchName ? `· ${m.pitchName}` : ''}
                </div>
                <div className="flex items-center justify-between text-sm font-extrabold text-white">
                  <span className="truncate">{m.homeTeam}</span>
                  <span className="font-mono-num text-emerald-400 px-2">
                    {m.homeScore} - {m.awayScore}
                  </span>
                  <span className="truncate text-right">{m.awayTeam}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Quick Local 7v7 Shuffle Modal */}
      {shuffleOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm p-4 flex items-center justify-center overflow-y-auto">
          <div className="glass-panel rounded-3xl p-6 w-full max-w-3xl max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-extrabold text-white">Hızlı Kendi Aranda 7v7 Kura</h3>
                <p className="text-xs text-slate-400">
                  Oyuncu isimlerini alt alta girin, iki takım ve yedekleri anında oluşturun.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShuffleOpen(false)}
                className="w-8 h-8 rounded-lg bg-white/10 text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-2">
                <textarea
                  rows={12}
                  value={shuffleInput}
                  onChange={(e) => setShuffleInput(e.target.value)}
                  placeholder="Her satıra bir oyuncu adı yazın..."
                  className="w-full p-3 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={runShuffle}
                  className="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 text-xs font-extrabold"
                >
                  Takımları Kur
                </button>
              </div>
              <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-2xl border border-white/10 bg-[#090D16]/75 p-4 space-y-1.5">
                  <h4 className="text-xs font-extrabold text-emerald-300">1. TAKIM</h4>
                  {shuffleResult?.teamA.length ? (
                    shuffleResult.teamA.map((n, i) => (
                      <div key={i} className="text-xs text-slate-200">
                        {i + 1}. {n}
                      </div>
                    ))
                  ) : (
                    <div className="text-xs text-slate-500">Henüz kura çekilmedi.</div>
                  )}
                </div>
                <div className="rounded-2xl border border-white/10 bg-[#090D16]/75 p-4 space-y-1.5">
                  <h4 className="text-xs font-extrabold text-rose-300">2. TAKIM</h4>
                  {shuffleResult?.teamB.length ? (
                    shuffleResult.teamB.map((n, i) => (
                      <div key={i} className="text-xs text-slate-200">
                        {i + 1}. {n}
                      </div>
                    ))
                  ) : (
                    <div className="text-xs text-slate-500">Henüz kura çekilmedi.</div>
                  )}
                </div>
                <div className="sm:col-span-2 rounded-2xl border border-white/10 bg-[#090D16]/75 p-4">
                  <h4 className="text-xs font-extrabold text-amber-300 mb-1">YEDEKLER</h4>
                  <div className="text-xs text-slate-300">
                    {shuffleResult?.bench.length ? shuffleResult.bench.join(', ') : '—'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
