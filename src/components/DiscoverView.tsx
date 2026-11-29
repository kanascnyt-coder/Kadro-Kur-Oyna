import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
} from 'firebase/firestore';
import {
  AlertCircle,
  Lock,
  Plus,
  Share2,
  Shuffle,
  Siren,
  Unlock,
  UserPlus,
  X,
} from 'lucide-react';
import { ISTANBUL_LOCATIONS } from '../constants/football';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { MatchHistoryItem, MatchRoom, SponsorItem } from '../types';
import { safeHttpUrl, safeImageUrl } from '../utils/helpers';

export interface UrgentPlayerCall {
  id: string;
  authorUid: string;
  authorName: string;
  roleNeeded: 'GK' | 'DEF' | 'MID' | 'FWD' | 'ANY';
  neededCount: number;
  pitchName: string;
  region: string;
  district: string;
  matchDate: string;
  startTime: string;
  feeText: string;
  note: string;
  roomId?: string;
  applicants?: string[];
}

interface DiscoverViewProps {
  rooms: MatchRoom[];
  sponsors: SponsorItem[];
  matchHistory: MatchHistoryItem[];
  onOpenCreateRoom: () => void;
  onOpenRoom: (roomId: string) => void;
}

const ROLE_LABELS: Record<UrgentPlayerCall['roleNeeded'], string> = {
  GK: 'Kaleci (GK)',
  DEF: 'Defans (DEF)',
  MID: 'Orta Saha (MID)',
  FWD: 'Forvet (FWD)',
  ANY: 'Herhangi Bir Mevki',
};

export function DiscoverView({
  rooms,
  sponsors,
  matchHistory,
  onOpenCreateRoom,
  onOpenRoom,
}: DiscoverViewProps) {
  const { user, profile, isVerified } = useAuth();
  const { showToast } = useToast();

  const [search, setSearch] = useState('');
  const [regionFilter, setRegionFilter] = useState('');
  const [districtFilter, setDistrictFilter] = useState('');
  const [accessFilter, setAccessFilter] = useState<'all' | 'open' | 'available'>('all');
  const [roleCallFilter, setRoleCallFilter] = useState<'ALL' | UrgentPlayerCall['roleNeeded']>('ALL');

  const [urgentCalls, setUrgentCalls] = useState<UrgentPlayerCall[]>([]);
  const [callModalOpen, setCallModalOpen] = useState(false);
  const [submittingCall, setSubmittingCall] = useState(false);

  const [callRole, setCallRole] = useState<UrgentPlayerCall['roleNeeded']>('GK');
  const [callCount, setCallCount] = useState(1);
  const [callPitch, setCallPitch] = useState('');
  const [callRegion, setCallRegion] = useState('');
  const [callDistrict, setCallDistrict] = useState('');
  const [callDate, setCallDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [callTime, setCallTime] = useState('22:00');
  const [callFee, setCallFee] = useState('');
  const [callNote, setCallNote] = useState('');
  const [callRoomId, setCallRoomId] = useState('');

  const [shuffleOpen, setShuffleOpen] = useState(false);
  const [shuffleInput, setShuffleInput] = useState('');
  const [shuffleResult, setShuffleResult] = useState<{
    teamA: string[];
    teamB: string[];
    bench: string[];
  } | null>(null);

  useEffect(() => {
    const q = query(collection(db, 'urgentCalls'), limit(40));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setUrgentCalls(
          snap.docs.map((d) => ({
            ...(d.data() as Omit<UrgentPlayerCall, 'id'>),
            id: d.id,
          }))
        );
      },
      (err) => {
        console.warn('urgentCalls listener:', err);
        setUrgentCalls([]);
      }
    );
    return () => unsub();
  }, []);

  const allDistricts = useMemo(() => {
    let list: string[] = [];
    if (regionFilter && ISTANBUL_LOCATIONS[regionFilter]) {
      list = Object.keys(ISTANBUL_LOCATIONS[regionFilter]);
    } else {
      Object.values(ISTANBUL_LOCATIONS).forEach((d) => list.push(...Object.keys(d)));
    }
    return [...new Set(list)].sort((a, b) => a.localeCompare(b, 'tr'));
  }, [regionFilter]);

  const modalDistricts = useMemo(() => {
    if (!callRegion || !ISTANBUL_LOCATIONS[callRegion]) return [];
    return Object.keys(ISTANBUL_LOCATIONS[callRegion]).sort((a, b) => a.localeCompare(b, 'tr'));
  }, [callRegion]);

  const filteredCalls = useMemo(() => {
    const q = search.trim().toLowerCase();
    return urgentCalls.filter((c) => {
      if (roleCallFilter !== 'ALL' && c.roleNeeded !== roleCallFilter) return false;
      if (regionFilter && c.region && c.region !== regionFilter) return false;
      if (districtFilter && c.district && c.district !== districtFilter) return false;
      if (q) {
        const hay = `${c.pitchName} ${c.district} ${c.authorName} ${c.note}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [urgentCalls, roleCallFilter, regionFilter, districtFilter, search]);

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

  const openUrgentCallModal = () => {
    if (!user || !isVerified) {
      showToast('Acil oyuncu ilanı açmak için doğrulanmış hesapla giriş yapın.', 'warn');
      return;
    }
    const firstRoom = rooms.find((r) => r.ownerUid === user.uid) || rooms[0];
    if (firstRoom) {
      setCallPitch(firstRoom.pitchName || '');
      setCallRegion(firstRoom.region || '');
      setCallDistrict(firstRoom.district || '');
      setCallDate(firstRoom.matchDate || new Date().toISOString().slice(0, 10));
      setCallTime(firstRoom.startTime || '22:00');
      setCallRoomId(firstRoom.id);
      const perPerson =
        firstRoom.capacity > 0 ? Math.ceil((firstRoom.pitchPrice || 0) / firstRoom.capacity) : 0;
      setCallFee(perPerson > 0 ? `${perPerson} ₺/kişi` : '');
    }
    setCallModalOpen(true);
  };

  const handleCreateUrgentCall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isVerified) return;
    if (!callPitch.trim()) {
      showToast('Lütfen saha adını girin.', 'warn');
      return;
    }
    setSubmittingCall(true);
    try {
      await addDoc(collection(db, 'urgentCalls'), {
        authorUid: user.uid,
        authorName: (profile?.name || user.displayName || 'Kaptan').slice(0, 40),
        roleNeeded: callRole,
        neededCount: Number(callCount) || 1,
        pitchName: callPitch.trim().slice(0, 80),
        region: callRegion,
        district: callDistrict,
        matchDate: callDate,
        startTime: callTime,
        feeText: callFee.trim().slice(0, 30),
        note: callNote.trim().slice(0, 160),
        roomId: callRoomId.trim(),
        applicants: [],
        createdAt: serverTimestamp(),
      });
      setCallModalOpen(false);
      setCallNote('');
      showToast('Acil oyuncu ilanı yayınlandı!', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'urgentCalls');
    } finally {
      setSubmittingCall(false);
    }
  };

  const handleApplyCall = async (call: UrgentPlayerCall) => {
    if (!user || !isVerified) {
      showToast('İlana başvurmak için doğrulanmış hesapla giriş yapın.', 'warn');
      return;
    }
    const label = (profile?.name || user.displayName || 'Oyuncu').slice(0, 40);
    try {
      await addDoc(collection(db, 'notifications'), {
        recipientUid: call.authorUid,
        title: `Acil İlan Başvurusu: ${ROLE_LABELS[call.roleNeeded]}`,
        message: `${label}, ${call.pitchName} (${call.matchDate} ${call.startTime}) ilanına katılmak istiyor.`,
        read: false,
        createdAt: serverTimestamp(),
      });
      if (call.roomId) {
        onOpenRoom(call.roomId);
      } else {
        showToast('Kaptana başvuru bildirimi gönderildi!', 'success');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'notifications');
    }
  };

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
            Açık odalara katıl, eksik kaleci/oyuncu ilanlarına yanıt ver veya kendi maç odanı başlat.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={openUrgentCallModal}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold transition"
          >
            <Siren className="w-3.5 h-3.5" />
            Acil Oyuncu / Kaleci İlanı
          </button>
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

      {/* Acil Kaleci & Oyuncu Panosu */}
      <div className="glass-panel rounded-3xl p-5 space-y-4 border-amber-400/25">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-amber-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4" />
              Acil Kaleci &amp; Oyuncu Aranıyor Panosu
            </h3>
            <p className="text-xs text-slate-400">
              Son dakika eksik kalan kadrolara mevki ve saate göre hızlıca katıl.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(['ALL', 'GK', 'DEF', 'MID', 'FWD', 'ANY'] as const).map((rk) => (
              <button
                key={rk}
                type="button"
                onClick={() => setRoleCallFilter(rk)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold transition ${
                  roleCallFilter === rk
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10 border border-white/10'
                }`}
              >
                {rk === 'ALL' ? 'Tümü' : rk === 'ANY' ? 'Her Mevki' : rk}
              </button>
            ))}
          </div>
        </div>

        {filteredCalls.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#090D16]/70 p-5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-400">
              Şu an seçili filtrede acil oyuncu ilanı bulunmuyor. Kadro eksiğin varsa ilk ilanı sen açabilirsin.
            </p>
            <button
              type="button"
              onClick={openUrgentCallModal}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 text-amber-200 text-xs font-bold"
            >
              <Plus className="w-3.5 h-3.5" />
              İlan Oluştur
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {filteredCalls.map((call) => (
              <div
                key={call.id}
                className="rounded-2xl border border-amber-400/25 bg-[#090D16]/80 p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-md bg-amber-400/20 text-amber-200 border border-amber-400/35 text-[11px] font-extrabold">
                      {call.neededCount}x {ROLE_LABELS[call.roleNeeded]}
                    </span>
                    <span className="font-mono-num text-[11px] text-emerald-300 font-bold">
                      {call.matchDate} · {call.startTime}
                    </span>
                  </div>
                  <div className="text-sm font-extrabold text-white truncate">{call.pitchName}</div>
                  <div className="text-xs text-slate-400">
                    {[call.region, call.district].filter(Boolean).join(' / ') || 'Konum belirtilmedi'}
                    {call.feeText ? ` · ${call.feeText}` : ''}
                  </div>
                  {call.note && <p className="text-xs text-slate-300 line-clamp-2">{call.note}</p>}
                  <div className="text-[11px] text-slate-500">Kaptan: {call.authorName}</div>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleApplyCall(call)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold transition"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    {call.roomId ? 'Odaya Git & Başvur' : 'Ben Gelirim'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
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
            const fee =
              room.capacity > 0 ? Math.round((room.pitchPrice || 0) / room.capacity) : 0;
            const openSpots = Math.max(0, room.capacity - room.occupiedCount);
            return (
              <div
                key={room.id}
                className="glass-panel rounded-3xl p-5 flex flex-col justify-between gap-4 hover:border-emerald-400/50 transition"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="font-mono-num text-emerald-300 font-bold">
                      {room.occupiedCount}/{room.capacity} Dolu
                      {openSpots > 0 ? ` · ${openSpots} Açık Yer` : ''}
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

      {/* Acil Oyuncu / Kaleci İlan Modalı */}
      {callModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm p-4 flex items-center justify-center overflow-y-auto">
          <form
            onSubmit={handleCreateUrgentCall}
            className="glass-panel rounded-3xl p-6 w-full max-w-lg space-y-4 border-amber-400/30"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-extrabold text-amber-300">
                  Acil Oyuncu / Kaleci İlanı Aç
                </h3>
                <p className="text-xs text-slate-400">
                  Eksik mevkini ve maç saatini paylaş, uygun oyuncular hemen ulaşsın.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCallModalOpen(false)}
                className="w-8 h-8 rounded-lg bg-white/10 text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Aranan Mevki</label>
                <select
                  value={callRole}
                  onChange={(e) => setCallRole(e.target.value as UrgentPlayerCall['roleNeeded'])}
                  className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                >
                  {Object.entries(ROLE_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Eksik Kişi Sayısı</label>
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={callCount}
                  onChange={(e) => setCallCount(Number(e.target.value) || 1)}
                  className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Halı Saha Adı *</label>
              <input
                type="text"
                required
                value={callPitch}
                onChange={(e) => setCallPitch(e.target.value)}
                placeholder="Örn: Yıldız Halı Saha"
                className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Bölge</label>
                <select
                  value={callRegion}
                  onChange={(e) => {
                    setCallRegion(e.target.value);
                    setCallDistrict('');
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                >
                  <option value="">Seçiniz</option>
                  {Object.keys(ISTANBUL_LOCATIONS).map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">İlçe</label>
                <select
                  value={callDistrict}
                  onChange={(e) => setCallDistrict(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                >
                  <option value="">Seçiniz</option>
                  {modalDistricts.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Tarih</label>
                <input
                  type="date"
                  required
                  value={callDate}
                  onChange={(e) => setCallDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Saat</label>
                <input
                  type="time"
                  required
                  value={callTime}
                  onChange={(e) => setCallTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Ücret Notu</label>
                <input
                  type="text"
                  value={callFee}
                  onChange={(e) => setCallFee(e.target.value)}
                  placeholder="Örn: 200 ₺"
                  className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Bağlı Oda Kodu (Opsiyonel)</label>
                <input
                  type="text"
                  value={callRoomId}
                  onChange={(e) => setCallRoomId(e.target.value)}
                  placeholder="Örn: ABC123"
                  className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Kısa Not</label>
                <input
                  type="text"
                  value={callNote}
                  onChange={(e) => setCallNote(e.target.value)}
                  placeholder="Örn: Eldivenini kap gel"
                  className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCallModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-white/10 text-xs font-bold text-slate-200"
              >
                Vazgeç
              </button>
              <button
                type="submit"
                disabled={submittingCall}
                className="px-5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold disabled:opacity-60"
              >
                {submittingCall ? 'Yayınlanıyor...' : 'İlanı Yayınla'}
              </button>
            </div>
          </form>
        </div>
      )}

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
