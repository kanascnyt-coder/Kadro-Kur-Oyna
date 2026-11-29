import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './src/firebase';

export type MainNavSection =
  | 'home'
  | 'rooms'
  | 'booking'
  | 'tournaments'
  | 'cards'
  | 'chat'
  | 'owner_panel'
  | 'admin_panel'
  | 'profile';

export interface KadroKurUser {
  uid: string;
  displayName?: string | null;
  email?: string | null;
  photoURL?: string | null;
  role?: string;
  accountType?: string;
  isAdmin?: boolean;
}

interface MatchRoomDoc {
  id: string;
  title?: string;
  name?: string;
  creatorName?: string;
  hostName?: string;
  creatorUid?: string;
  format?: string;
  maxPlayers?: number;
  currentPlayers?: number;
  playersCount?: number;
  players?: unknown[];
  status?: string;
  isPrivate?: boolean;
  inviteCode?: string;
  matchDate?: string;
}

interface FacilityDoc {
  id: string;
  name: string;
  city?: string;
  district?: string;
  hourlyPrice?: number;
  openHour?: number;
  closeHour?: number;
  pitchFormat?: string;
  surfaceType?: string;
  isIndoor?: boolean;
  hasShower?: boolean;
  hasParking?: boolean;
  mapsUrl?: string;
  photos?: string[];
  isActive?: boolean;
  subscriptionActive?: boolean;
}

interface TournamentDoc {
  id: string;
  title?: string;
  name?: string;
  status?: string;
  format?: string;
  participantsCount?: number;
  participants?: unknown[];
  maxParticipants?: number;
  startDate?: string;
  registeredUids?: string[];
}

interface BookingDoc {
  id: string;
  facilityId?: string;
  facilityName: string;
  userUid: string;
  date: string;
  timeSlot: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  totalPrice?: number;
  bookingType?: 'single' | 'weekly_subscription';
  weeks?: number;
}

interface PlayerCardDoc {
  id: string;
  ownerUid?: string;
  playerName?: string;
  name?: string;
  rating?: number | string;
  position?: string;
}

interface NotificationDoc {
  id: string;
  recipientUid?: string;
  title: string;
  body?: string;
  message?: string;
  read?: boolean;
}

interface UserDocItem {
  id: string;
  displayName?: string;
  email?: string;
  role?: string;
  accountType?: string;
  isAdmin?: boolean;
  rating?: number;
  mmr?: number;
}

interface HalisahaRandevuViewProps {
  currentUser: KadroKurUser | null;
  activeSection?: MainNavSection;
  onNavigateSection?: (section: MainNavSection) => void;
  onRequireAuth?: (mode?: 'login' | 'register') => void;
  onLogout?: () => void | Promise<void>;
  onJoinRoom?: (roomId: string) => void;
  onRoomCreated?: (roomId: string) => void;
  onSelectFacility?: (facilityId: string) => void;
  onJoinTournament?: (tournamentId: string) => void;
  onOpenCardStudio?: (mode: 'create' | 'gallery' | 'continue') => void;
}

function getTodayIso(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

function getRoomPlayerCount(room: MatchRoomDoc): number {
  if (typeof room.currentPlayers === 'number') return room.currentPlayers;
  if (typeof room.playersCount === 'number') return room.playersCount;
  if (Array.isArray(room.players)) return room.players.length;
  return 1;
}

function getRoomMaxPlayers(room: MatchRoomDoc): number {
  if (typeof room.maxPlayers === 'number' && room.maxPlayers > 1) return room.maxPlayers;
  if ((room.format || '').includes('8v8')) return 16;
  if ((room.format || '').includes('6v6')) return 12;
  return 14;
}

export const HalisahaRandevuView: React.FC<HalisahaRandevuViewProps> = ({
  currentUser,
  activeSection: externalActiveSection,
  onNavigateSection,
  onRequireAuth,
  onLogout,
  onJoinRoom,
  onRoomCreated,
  onSelectFacility,
  onJoinTournament,
  onOpenCardStudio,
}) => {
  const [internalSection, setInternalSection] = useState<MainNavSection>('home');
  const activeSection = externalActiveSection ?? internalSection;

  const goSection = (sec: MainNavSection) => {
    setInternalSection(sec);
    onNavigateSection?.(sec);
  };

  const triggerAuth = (mode: 'login' | 'register' = 'login') => {
    if (onRequireAuth) {
      onRequireAuth(mode);
    } else {
      setBanner({
        type: 'err',
        text: 'Bu işlem için giriş yapmanız gerekiyor.',
      });
    }
  };

  const triggerLogout = async () => {
    if (onLogout) await onLogout();
  };

  const [userMeta, setUserMeta] = useState<{
    role?: string;
    accountType?: string;
    isAdmin?: boolean;
    facilityName?: string;
    businessName?: string;
  }>({});

  const [allUsers, setAllUsers] = useState<UserDocItem[]>([]);
  const [rooms, setRooms] = useState<MatchRoomDoc[]>([]);
  const [facilities, setFacilities] = useState<FacilityDoc[]>([]);
  const [tournaments, setTournaments] = useState<TournamentDoc[]>([]);
  const [myBookings, setMyBookings] = useState<BookingDoc[]>([]);
  const [myCards, setMyCards] = useState<PlayerCardDoc[]>([]);
  const [notifications, setNotifications] = useState<NotificationDoc[]>([]);

  const [loadingRooms, setLoadingRooms] = useState(true);
  const [loadingFacilities, setLoadingFacilities] = useState(true);
  const [loadingTournaments, setLoadingTournaments] = useState(true);

  const [sidebarOpenMobile, setSidebarOpenMobile] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);

  const [superAdminTab, setSuperAdminTab] = useState<
    'overview' | 'facilities' | 'users' | 'payments'
  >('overview');

  // 7v7 Hızlı Maç Oluşturma
  const [roomTitle, setRoomTitle] = useState('');
  const [roomFormat, setRoomFormat] = useState<'7v7' | '8v8' | '6v6'>('7v7');
  const [roomMaxPlayers, setRoomMaxPlayers] = useState<number>(14);
  const [roomPrivacy, setRoomPrivacy] = useState<'public' | 'private'>('public');
  const [inviteLink, setInviteLink] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);

  // Halı Saha Filtreleri & Haftalık Abonelik / Randevu
  const [selectedCity, setSelectedCity] = useState('ALL');
  const [selectedDistrict, setSelectedDistrict] = useState('ALL');
  const [selectedFormatFilter, setSelectedFormatFilter] = useState('ALL');
  const [indoorOnlyFilter, setIndoorOnlyFilter] = useState(false);
  const [bookingFacility, setBookingFacility] = useState<FacilityDoc | null>(null);
  const [bookingDate, setBookingDate] = useState(() => getTodayIso());
  const [bookingSlot, setBookingSlot] = useState('21:00-22:00');
  const [bookingType, setBookingType] = useState<'single' | 'weekly_subscription'>('single');
  const [submittingBooking, setSubmittingBooking] = useState(false);

  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (!currentUser?.uid) {
      setUserMeta({});
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'users', currentUser.uid),
      (snap) => {
        setUserMeta(snap.exists() ? (snap.data() as typeof userMeta) : {});
      },
      () => setUserMeta({})
    );
    return () => unsub();
  }, [currentUser?.uid]);

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'users'), limit(500)),
      (snap) => {
        setAllUsers(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<UserDocItem, 'id'>),
          }))
        );
      },
      () => setAllUsers([])
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'rooms'), limit(40)),
      (snap) => {
        setRooms(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<MatchRoomDoc, 'id'>),
          }))
        );
        setLoadingRooms(false);
      },
      () => {
        setRooms([]);
        setLoadingRooms(false);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'facilities'), limit(60)),
      (snap) => {
        setFacilities(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<FacilityDoc, 'id'>),
          }))
        );
        setLoadingFacilities(false);
      },
      () => {
        setFacilities([]);
        setLoadingFacilities(false);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'tournaments'), limit(30)),
      (snap) => {
        setTournaments(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<TournamentDoc, 'id'>),
          }))
        );
        setLoadingTournaments(false);
      },
      () => {
        setTournaments([]);
        setLoadingTournaments(false);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!currentUser?.uid) {
      setMyBookings([]);
      setMyCards([]);
      setNotifications([]);
      return;
    }

    const u1 = onSnapshot(
      query(collection(db, 'bookings'), where('userUid', '==', currentUser.uid), limit(25)),
      (snap) =>
        setMyBookings(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BookingDoc, 'id'>) }))
        ),
      () => setMyBookings([])
    );

    const u2 = onSnapshot(
      query(collection(db, 'playerCards'), where('ownerUid', '==', currentUser.uid), limit(25)),
      (snap) =>
        setMyCards(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PlayerCardDoc, 'id'>) }))
        ),
      () => setMyCards([])
    );

    const u3 = onSnapshot(
      query(
        collection(db, 'notifications'),
        where('recipientUid', '==', currentUser.uid),
        limit(30)
      ),
      (snap) =>
        setNotifications(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<NotificationDoc, 'id'>),
          }))
        ),
      () => setNotifications([])
    );

    return () => {
      u1();
      u2();
      u3();
    };
  }, [currentUser?.uid]);

  const isSuperAdmin = Boolean(
    currentUser?.isAdmin ||
      userMeta.isAdmin ||
      currentUser?.role === 'admin' ||
      userMeta.role === 'admin'
  );

  const isFacilityOwner = Boolean(
    currentUser?.accountType === 'facility_owner' ||
      userMeta.accountType === 'facility_owner' ||
      userMeta.role === 'facility_owner' ||
      userMeta.facilityName ||
      userMeta.businessName
  );

  useEffect(() => {
    if (activeSection === 'admin_panel' && !isSuperAdmin) {
      setInternalSection('home');
      setBanner({
        type: 'err',
        text: 'Super Admin paneline yalnızca yetkili admin hesapları erişebilir.',
      });
    }
  }, [activeSection, isSuperAdmin]);

  const openRooms = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return rooms.filter((r) => {
      const st = (r.status || 'open').toLowerCase();
      const open = st !== 'closed' && st !== 'finished' && st !== 'archived';
      if (!open) return false;
      if (!q) return true;
      return (
        (r.title || r.name || '').toLowerCase().includes(q) ||
        (r.format || '').toLowerCase().includes(q) ||
        (r.creatorName || r.hostName || '').toLowerCase().includes(q)
      );
    });
  }, [rooms, globalSearch]);

  const activeTournaments = useMemo(() => {
    return tournaments.filter((t) => {
      const st = (t.status || 'upcoming').toLowerCase();
      return st !== 'finished' && st !== 'completed' && st !== 'cancelled';
    });
  }, [tournaments]);

  const publishedFacilities = useMemo(() => {
    return facilities.filter((f) => f.isActive !== false);
  }, [facilities]);

  const cityOptions = useMemo(
    () =>
      Array.from(
        new Set(publishedFacilities.map((f) => (f.city || '').trim()).filter(Boolean))
      ).sort((a, b) => a.localeCompare(b, 'tr')),
    [publishedFacilities]
  );

  const districtOptions = useMemo(
    () =>
      Array.from(
        new Set(
          publishedFacilities
            .filter((f) => selectedCity === 'ALL' || (f.city || '').trim() === selectedCity)
            .map((f) => (f.district || '').trim())
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b, 'tr')),
    [publishedFacilities, selectedCity]
  );

  const filteredFacilities = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return publishedFacilities.filter((f) => {
      if (selectedCity !== 'ALL' && (f.city || '').trim() !== selectedCity) return false;
      if (selectedDistrict !== 'ALL' && (f.district || '').trim() !== selectedDistrict)
        return false;
      if (
        selectedFormatFilter !== 'ALL' &&
        (f.pitchFormat || '7v7') !== selectedFormatFilter
      )
        return false;
      if (indoorOnlyFilter && !f.isIndoor) return false;
      if (!q) return true;
      return (
        (f.name || '').toLowerCase().includes(q) ||
        (f.city || '').toLowerCase().includes(q) ||
        (f.district || '').toLowerCase().includes(q)
      );
    });
  }, [
    publishedFacilities,
    selectedCity,
    selectedDistrict,
    selectedFormatFilter,
    indoorOnlyFilter,
    globalSearch,
  ]);

  const myRooms = useMemo(
    () => (currentUser?.uid ? rooms.filter((r) => r.creatorUid === currentUser.uid) : []),
    [rooms, currentUser?.uid]
  );

  const myTournaments = useMemo(
    () =>
      currentUser?.uid
        ? tournaments.filter((t) =>
            Array.isArray(t.registeredUids) ? t.registeredUids.includes(currentUser.uid) : false
          )
        : [],
    [tournaments, currentUser?.uid]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const facilityOwnerCount = useMemo(
    () =>
      allUsers.filter(
        (u) => u.accountType === 'facility_owner' || u.role === 'facility_owner'
      ).length,
    [allUsers]
  );

  const activeSubscriptionCount = useMemo(
    () => facilities.filter((f) => Boolean(f.subscriptionActive)).length,
    [facilities]
  );

  const handleFormatChange = (fmt: '7v7' | '8v8' | '6v6') => {
    setRoomFormat(fmt);
    setRoomMaxPlayers(fmt === '8v8' ? 16 : fmt === '6v6' ? 12 : 14);
  };

  const handleQuickCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    if (!currentUser) {
      triggerAuth('login');
      return;
    }

    const finalTitle =
      roomTitle.trim() || `${currentUser.displayName || 'KadroKur'} ${roomFormat} Maç`;

    setCreatingRoom(true);
    try {
      const code = Math.random().toString(36).slice(2, 8).toUpperCase();
      const ref = await addDoc(collection(db, 'rooms'), {
        title: finalTitle,
        name: finalTitle,
        creatorUid: currentUser.uid,
        creatorName: currentUser.displayName || currentUser.email || 'Oyuncu',
        format: roomFormat,
        maxPlayers: Number(roomMaxPlayers) || 14,
        currentPlayers: 1,
        players: [currentUser.uid],
        status: 'open',
        isPrivate: roomPrivacy === 'private',
        inviteCode: code,
        matchDate: getTodayIso(),
        createdAt: serverTimestamp(),
      });

      const url = `${window.location.origin}/?room=${encodeURIComponent(
        ref.id
      )}&invite=${code}`;
      setInviteLink(url);
      setRoomTitle('');
      setShowCreateModal(false);
      setBanner({ type: 'ok', text: 'Maç odası başarıyla açıldı!' });

      if (onRoomCreated) onRoomCreated(ref.id);
      else if (onJoinRoom) onJoinRoom(ref.id);
      else goSection('rooms');
    } catch (err) {
      console.error(err);
      setBanner({ type: 'err', text: 'Oda oluşturulurken hata oluştu.' });
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleCreateBookingOrSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingFacility) return;
    if (!currentUser) {
      triggerAuth('login');
      return;
    }

    const weeks = bookingType === 'weekly_subscription' ? 4 : 1;
    const hourly = Number(bookingFacility.hourlyPrice || 0);
    const totalPrice = hourly * weeks;

    setSubmittingBooking(true);
    try {
      await addDoc(collection(db, 'bookings'), {
        facilityId: bookingFacility.id,
        facilityName: bookingFacility.name,
        userUid: currentUser.uid,
        userName: currentUser.displayName || currentUser.email || 'Oyuncu',
        date: bookingDate,
        timeSlot: bookingSlot,
        bookingType,
        weeks,
        totalPrice,
        status: 'pending',
        createdAt: serverTimestamp(),
      });

      setBanner({
        type: 'ok',
        text:
          bookingType === 'weekly_subscription'
            ? `${bookingFacility.name} için 4 haftalık sabit abonelik talebi oluşturuldu!`
            : `${bookingFacility.name} için randevu talebi oluşturuldu!`,
      });
      setBookingFacility(null);
      if (onSelectFacility) onSelectFacility(bookingFacility.id);
    } catch (err) {
      console.error(err);
      setBanner({ type: 'err', text: 'Randevu/abonelik talebi kaydedilemedi.' });
    } finally {
      setSubmittingBooking(false);
    }
  };

  const handleMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    if (!unread.length) return;
    try {
      const batch = writeBatch(db);
      unread.forEach((n) => batch.update(doc(db, 'notifications', n.id), { read: true }));
      await batch.commit();
    } catch (err) {
      console.error(err);
    }
  };

  const scrollToArea = (id: string) => {
    if (activeSection !== 'home') {
      goSection('home');
      setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
      return;
    }
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const sideItems: Array<{ key: MainNavSection; label: string; badge?: string; show: boolean }> = [
    { key: 'home', label: 'Karşılama', show: true },
    {
      key: 'rooms',
      label: 'Odalar',
      badge: openRooms.length > 0 ? String(openRooms.length) : undefined,
      show: true,
    },
    { key: 'booking', label: 'Randevu', show: true },
    { key: 'tournaments', label: 'Turnuva', show: true },
    { key: 'cards', label: 'Kart Stüdyosu', badge: 'FC27', show: true },
    { key: 'chat', label: 'Sohbet', show: true },
    { key: 'owner_panel', label: 'İşletme Paneli', show: isFacilityOwner },
    { key: 'admin_panel', label: 'Admin', badge: 'PRO', show: isSuperAdmin },
  ];

  return (
    <div className="min-h-screen bg-[#060910] text-slate-100 selection:bg-emerald-500/30 selection:text-emerald-200">
      <div className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(circle_at_15%_10%,rgba(16,185,129,0.14),transparent_42%),radial-gradient(circle_at_85%_15%,rgba(14,165,233,0.10),transparent_40%),linear-gradient(180deg,#060910_0%,#080D17_100%)]" />

      <div className="relative z-10 flex min-h-screen">
        {/* SOL KENAR MENÜ */}
        <aside
          className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col justify-between border-r border-white/10 bg-[#070B14]/95 px-3.5 py-4 backdrop-blur-xl transition-transform lg:static lg:translate-x-0 ${
            sidebarOpenMobile ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="space-y-5">
            <div className="flex items-center justify-between px-2">
              <button
                type="button"
                onClick={() => {
                  setSidebarOpenMobile(false);
                  goSection('home');
                }}
                className="flex items-center gap-2.5 text-left"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 text-sm font-black text-slate-950 shadow-[0_0_20px_rgba(16,185,129,0.35)]">
                  KK
                </span>
                <div>
                  <span className="block text-base font-black tracking-tight text-white">
                    KadroKur
                  </span>
                  <span className="block text-[10px] font-semibold text-emerald-400">
                    LOBİ & ORGANİZASYON
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSidebarOpenMobile(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white lg:hidden"
              >
                ✕
              </button>
            </div>

            <nav aria-label="Kenar navigasyon" className="space-y-1">
              {sideItems
                .filter((i) => i.show)
                .map((item) => {
                  const active = activeSection === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        setSidebarOpenMobile(false);
                        goSection(item.key);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-bold transition ${
                        active
                          ? 'border border-emerald-400/40 bg-emerald-500/15 text-emerald-300 shadow-[inset_0_0_12px_rgba(16,185,129,0.12)]'
                          : 'text-slate-400 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <span>{item.label}</span>
                      {item.badge && (
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                            active
                              ? 'bg-emerald-500 text-slate-950'
                              : 'bg-white/10 text-slate-300'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
            </nav>

            {/* FC27 Hızlı Kart Kutusu */}
            <div className="rounded-2xl border border-emerald-400/25 bg-gradient-to-br from-emerald-500/15 via-slate-900/90 to-slate-950 p-3.5">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-300">
                FC27 Kart Stüdyosu
              </div>
              <p className="mt-1 text-[11px] leading-snug text-slate-300">
                Oyuncu kartını oluştur veya koleksiyonuna devam et.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSidebarOpenMobile(false);
                  if (onOpenCardStudio) onOpenCardStudio('create');
                  else goSection('cards');
                }}
                className="mt-2.5 w-full rounded-xl bg-emerald-500 py-1.5 text-[11px] font-extrabold text-slate-950 hover:bg-emerald-400"
              >
                Kart Stüdyosunu Aç
              </button>
            </div>
          </div>

          {/* Alt Kullanıcı / Çıkış Alanı */}
          <div className="space-y-2 border-t border-white/10 pt-3">
            {currentUser ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setSidebarOpenMobile(false);
                    scrollToArea('kisisel-merkez');
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl bg-white/5 px-2.5 py-2 text-left hover:bg-white/10"
                >
                  {currentUser.photoURL ? (
                    <img
                      src={currentUser.photoURL}
                      alt={currentUser.displayName || 'Profil'}
                      className="h-8 w-8 rounded-lg object-cover"
                    />
                  ) : (
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/20 text-xs font-black text-emerald-300">
                      {(currentUser.displayName || currentUser.email || 'K')
                        .charAt(0)
                        .toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold text-white">
                      {currentUser.displayName || 'KadroKur Üyesi'}
                    </div>
                    <div className="truncate text-[10px] text-slate-400">
                      {currentUser.email || 'Aktif'}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={triggerLogout}
                  className="w-full rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-slate-400 hover:bg-red-500/10 hover:text-red-300"
                >
                  Çıkış Yap
                </button>
              </>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => triggerAuth('login')}
                  className="rounded-xl border border-white/15 bg-slate-900 py-2 text-xs font-bold text-white hover:border-emerald-400/40"
                >
                  Giriş
                </button>
                <button
                  type="button"
                  onClick={() => triggerAuth('register')}
                  className="rounded-xl bg-emerald-500 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Kayıt Ol
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* SAĞ ANA İÇERİK ALANI */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* ÜST ÇUBUK */}
          <header className="sticky top-0 z-30 border-b border-white/10 bg-[#070B14]/85 backdrop-blur-xl">
            <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setSidebarOpenMobile((p) => !p)}
                  aria-label="Menü"
                  className="rounded-xl border border-white/10 bg-slate-900 px-2.5 py-2 text-xs font-bold text-white lg:hidden"
                >
                  ☰
                </button>

                <input
                  type="text"
                  value={globalSearch}
                  onChange={(e) => setGlobalSearch(e.target.value)}
                  placeholder="Maç odası, halı saha, ilçe veya format ara..."
                  className="w-full max-w-md rounded-xl border border-white/10 bg-[#0C1322] px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-400/50 focus:outline-none"
                />
              </div>

              <div className="relative flex items-center gap-2">
                {currentUser && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen((p) => !p);
                        setProfileOpen(false);
                      }}
                      className="rounded-xl border border-white/10 bg-[#0C1322] px-3 py-2 text-xs font-bold text-slate-200 hover:border-emerald-400/40"
                    >
                      Bildirimler
                      {unreadCount > 0 && (
                        <span className="ml-1.5 rounded-full bg-emerald-500 px-1.5 py-0.5 text-[10px] font-black text-slate-950">
                          {unreadCount}
                        </span>
                      )}
                    </button>

                    {notifOpen && (
                      <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-white/15 bg-[#0C1322] p-3.5 shadow-2xl">
                        <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-2">
                          <span className="text-xs font-bold text-white">
                            Bildirimler ({unreadCount})
                          </span>
                          {unreadCount > 0 && (
                            <button
                              type="button"
                              onClick={handleMarkAllRead}
                              className="text-[11px] font-semibold text-emerald-400 hover:underline"
                            >
                              Okundu Yap
                            </button>
                          )}
                        </div>
                        {notifications.length === 0 ? (
                          <p className="py-4 text-center text-xs text-slate-400">
                            Bildirim bulunmuyor.
                          </p>
                        ) : (
                          <div className="max-h-60 space-y-2 overflow-y-auto">
                            {notifications.slice(0, 8).map((n) => (
                              <button
                                key={n.id}
                                type="button"
                                onClick={() =>
                                  updateDoc(doc(db, 'notifications', n.id), { read: true })
                                }
                                className={`block w-full rounded-xl border p-2.5 text-left text-xs ${
                                  n.read
                                    ? 'border-white/5 bg-slate-900/50 text-slate-400'
                                    : 'border-emerald-400/30 bg-emerald-500/10 text-white'
                                }`}
                              >
                                <div className="font-bold">{n.title}</div>
                                {(n.body || n.message) && (
                                  <div className="mt-0.5 text-[11px] opacity-80">
                                    {n.body || n.message}
                                  </div>
                                )}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {currentUser ? (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen((p) => !p);
                        setNotifOpen(false);
                      }}
                      className="rounded-xl border border-white/10 bg-[#0C1322] px-3 py-2 text-xs font-bold text-white hover:border-emerald-400/40"
                    >
                      {currentUser.displayName || 'Profil'} ▾
                    </button>
                    {profileOpen && (
                      <div className="absolute right-0 mt-2 w-48 rounded-2xl border border-white/15 bg-[#0C1322] p-1.5 shadow-2xl">
                        <button
                          type="button"
                          onClick={() => {
                            setProfileOpen(false);
                            scrollToArea('kisisel-merkez');
                          }}
                          className="block w-full rounded-xl px-3 py-2 text-left text-xs text-slate-200 hover:bg-white/5"
                        >
                          Kişisel Merkezim
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setProfileOpen(false);
                            goSection('profile');
                          }}
                          className="block w-full rounded-xl px-3 py-2 text-left text-xs text-slate-200 hover:bg-white/5"
                        >
                          Hesap Ayarları
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            setProfileOpen(false);
                            await triggerLogout();
                          }}
                          className="block w-full rounded-xl px-3 py-2 text-left text-xs font-semibold text-red-300 hover:bg-red-500/10"
                        >
                          Çıkış Yap
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => triggerAuth('login')}
                    className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                  >
                    Giriş Yap
                  </button>
                )}
              </div>
            </div>
          </header>

          <main className="mx-auto w-full max-w-[1400px] flex-1 space-y-6 px-4 py-6">
            {banner && (
              <div
                className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-xs font-bold ${
                  banner.type === 'ok'
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                    : 'border-red-500/40 bg-red-500/15 text-red-200'
                }`}
              >
                <span>{banner.text}</span>
                <button type="button" onClick={() => setBanner(null)}>
                  ✕
                </button>
              </div>
            )}

            {/* SUPER ADMIN PANELİ */}
            {activeSection === 'admin_panel' && isSuperAdmin ? (
              <section className="space-y-5 rounded-3xl border border-emerald-400/30 bg-[#0B1220]/90 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                  <div>
                    <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 text-[10px] font-black text-emerald-300">
                      SUPER ADMIN PANELİ
                    </span>
                    <h2 className="mt-1 text-xl font-black text-white">
                      Üye, İşletme ve Abonman Yönetim Merkezi
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => goSection('home')}
                    className="rounded-xl border border-white/15 bg-slate-900 px-3.5 py-2 text-xs font-bold text-white"
                  >
                    ← Karşılamaya Dön
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'overview', label: 'Genel Bakış & Ayarlar' },
                    { id: 'facilities', label: `İşletmeler & Abonman (${facilityOwnerCount})` },
                    { id: 'users', label: `Üyeler (${allUsers.length})` },
                    { id: 'payments', label: 'Ödeme Kayıtları' },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSuperAdminTab(t.id as typeof superAdminTab)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                        superAdminTab === t.id
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-slate-900 text-slate-300'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-4">
                    <div className="text-xs text-slate-400">Toplam Üye</div>
                    <div className="mt-1 text-2xl font-black text-white">{allUsers.length}</div>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-4">
                    <div className="text-xs text-slate-400">İşletme Sahibi</div>
                    <div className="mt-1 text-2xl font-black text-emerald-400">
                      {facilityOwnerCount}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-4">
                    <div className="text-xs text-slate-400">Tesis / Aktif Abonman</div>
                    <div className="mt-1 text-2xl font-black text-white">
                      {facilities.length}/{activeSubscriptionCount}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-4">
                    <div className="text-xs text-slate-400">Açık Odalar</div>
                    <div className="mt-1 text-2xl font-black text-emerald-400">
                      {openRooms.length}
                    </div>
                  </div>
                </div>
              </section>
            ) : (
              <>
                {/* 1. HERO BANNER */}
                <section className="overflow-hidden rounded-3xl border border-emerald-400/20 bg-gradient-to-r from-[#0B172A] via-[#0C1D24] to-[#081518] p-6 sm:p-8">
                  <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
                    <div className="max-w-2xl space-y-2.5">
                      <span className="inline-block rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-emerald-300">
                        {currentUser
                          ? `Hoş Geldin, ${currentUser.displayName || 'Oyuncu'}`
                          : 'KadroKur Futbol Platformu'}
                      </span>
                      <h1 className="text-2xl font-black tracking-tight text-white sm:text-4xl">
                        Futbolun Dijital Sahasına Hoş Geldin!
                      </h1>
                      <p className="text-xs leading-relaxed text-slate-300 sm:text-sm">
                        Kadronu kur, arkadaşlarınla sahaya çık, turnuvalara katıl ve futbol
                        deneyimini KadroKur ile yaşa.
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-2">
                      <div className="rounded-2xl border border-white/10 bg-[#070C15]/80 px-4 py-3">
                        <div className="text-[11px] text-slate-400">Aktif Oyuncu</div>
                        <div className="text-xl font-black text-white">{allUsers.length}</div>
                      </div>
                      <div className="rounded-2xl border border-white/10 bg-[#070C15]/80 px-4 py-3">
                        <div className="text-[11px] text-slate-400">Açık Oda</div>
                        <div className="text-xl font-black text-emerald-400">
                          {loadingRooms ? '...' : openRooms.length}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-white/10 bg-[#070C15]/80 px-4 py-3">
                        <div className="text-[11px] text-slate-400">Turnuva</div>
                        <div className="text-xl font-black text-white">
                          {loadingTournaments ? '...' : activeTournaments.length}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-white/10 bg-[#070C15]/80 px-4 py-3">
                        <div className="text-[11px] text-slate-400">Yayında Saha</div>
                        <div className="text-xl font-black text-emerald-400">
                          {loadingFacilities ? '...' : publishedFacilities.length}
                        </div>
                      </div>
                    </div>
                  </div>
                </section>

                {/* 2. OYUN LOBİSİ HIZLI İŞLEM KARTLARI */}
                <section
                  aria-label="Hızlı işlem modları"
                  className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
                >
                  <button
                    type="button"
                    onClick={() => setShowCreateModal((p) => !p)}
                    className="group relative flex flex-col justify-between rounded-2xl border border-emerald-400/50 bg-gradient-to-b from-emerald-500/20 to-[#0B1220] p-4 text-left transition hover:-translate-y-0.5 hover:border-emerald-400"
                  >
                    <span className="w-fit rounded-md bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950">
                      7v7 HIZLI
                    </span>
                    <div className="mt-4">
                      <div className="text-sm font-black text-white">Kadro Oluştur</div>
                      <div className="mt-0.5 text-[11px] text-slate-300">
                        Maç odası aç ve davet et
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => scrollToArea('aktif-mac-odalari')}
                    className="group flex flex-col justify-between rounded-2xl border border-white/10 bg-[#0B1220]/90 p-4 text-left transition hover:-translate-y-0.5 hover:border-emerald-400/40"
                  >
                    <span className="w-fit rounded-md bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                      CANLI ({openRooms.length})
                    </span>
                    <div className="mt-4">
                      <div className="text-sm font-black text-white">Online Maça Katıl</div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        Açık odalara bağlan
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => scrollToArea('halisaha-kesfet')}
                    className="group flex flex-col justify-between rounded-2xl border border-white/10 bg-[#0B1220]/90 p-4 text-left transition hover:-translate-y-0.5 hover:border-emerald-400/40"
                  >
                    <span className="w-fit rounded-md bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                      SAHA ({publishedFacilities.length})
                    </span>
                    <div className="mt-4">
                      <div className="text-sm font-black text-white">Halı Saha Bul</div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        Saat seç ve randevu al
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => scrollToArea('turnuva-merkezi')}
                    className="group flex flex-col justify-between rounded-2xl border border-white/10 bg-[#0B1220]/90 p-4 text-left transition hover:-translate-y-0.5 hover:border-emerald-400/40"
                  >
                    <span className="w-fit rounded-md bg-purple-500/20 px-1.5 py-0.5 text-[10px] font-bold text-purple-300">
                      LİG & KUPA
                    </span>
                    <div className="mt-4">
                      <div className="text-sm font-black text-white">Turnuvaları Keşfet</div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        Aktif turnuvalara katıl
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenCardStudio) onOpenCardStudio('create');
                      else goSection('cards');
                    }}
                    className="group col-span-2 flex flex-col justify-between rounded-2xl border border-white/10 bg-[#0B1220]/90 p-4 text-left transition hover:-translate-y-0.5 hover:border-emerald-400/40 sm:col-span-1"
                  >
                    <span className="w-fit rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                      FC27
                    </span>
                    <div className="mt-4">
                      <div className="text-sm font-black text-white">Kart Stüdyosu</div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        Oyuncu kartı tasarla
                      </div>
                    </div>
                  </button>
                </section>

                {/* HIZLI 7v7 MAÇ OLUŞTURMA PANELİ */}
                {showCreateModal && (
                  <section className="rounded-3xl border border-emerald-400/35 bg-[#0B1220] p-5">
                    <div className="mb-3 flex items-center justify-between">
                      <div>
                        <h2 className="text-base font-black text-white">
                          Hızlı Maç Odası Oluştur (7v7)
                        </h2>
                        <p className="text-xs text-slate-400">
                          Oda bilgilerini gir ve doğrudan maç odası ekranına geç.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowCreateModal(false)}
                        className="text-xs font-bold text-slate-400 hover:text-white"
                      >
                        Kapat ✕
                      </button>
                    </div>

                    <form
                      onSubmit={handleQuickCreateRoom}
                      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
                    >
                      <input
                        type="text"
                        value={roomTitle}
                        onChange={(e) => setRoomTitle(e.target.value)}
                        placeholder="Oda adı (örn: 22:00 7v7 Maç)"
                        className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                      />
                      <select
                        value={roomFormat}
                        onChange={(e) =>
                          handleFormatChange(e.target.value as '7v7' | '8v8' | '6v6')
                        }
                        className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
                      >
                        <option value="7v7">Format: 7v7</option>
                        <option value="8v8">Format: 8v8</option>
                        <option value="6v6">Format: 6v6</option>
                      </select>
                      <input
                        type="number"
                        min={4}
                        max={22}
                        value={roomMaxPlayers}
                        onChange={(e) => setRoomMaxPlayers(Number(e.target.value))}
                        className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
                      />
                      <select
                        value={roomPrivacy}
                        onChange={(e) =>
                          setRoomPrivacy(e.target.value as 'public' | 'private')
                        }
                        className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
                      >
                        <option value="public">Herkese Açık</option>
                        <option value="private">Davet Bağlantılı</option>
                      </select>
                      <button
                        type="submit"
                        disabled={creatingRoom}
                        className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 hover:bg-emerald-400"
                      >
                        {creatingRoom ? 'Kuruluyor...' : 'Oda Kur & Git'}
                      </button>
                    </form>
                    {inviteLink && (
                      <div className="mt-2.5 text-[11px] text-emerald-300">
                        Davet Bağlantısı: <span className="underline">{inviteLink}</span>
                      </div>
                    )}
                  </section>
                )}

                {/* 3. AKTİF MAÇ ODALARI */}
                <section
                  id="aktif-mac-odalari"
                  className="space-y-3 rounded-3xl border border-white/10 bg-[#0B1220]/85 p-5"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-base font-black text-white">Aktif Maç Odaları</h2>
                      <p className="text-xs text-slate-400">
                        Açık odalara anında katıl veya yeni oda oluştur.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowCreateModal(true)}
                      className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                    >
                      + Oda Oluştur
                    </button>
                  </div>

                  {loadingRooms ? (
                    <div className="rounded-2xl border border-white/5 bg-slate-900/60 p-6 text-center text-xs text-slate-400">
                      Odalar yükleniyor...
                    </div>
                  ) : openRooms.length === 0 ? (
                    <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-6 text-center">
                      <div className="text-sm font-bold text-white">
                        Şu an açık maç odası yok
                      </div>
                      <p className="mt-1 text-xs text-slate-400">
                        Yukarıdaki &ldquo;+ Oda Oluştur&rdquo; butonuyla ilk odayı açabilirsin.
                      </p>
                    </div>
                  ) : (
                    <div className="flex gap-3 overflow-x-auto pb-2 md:grid md:grid-cols-2 md:overflow-visible">
                      {openRooms.slice(0, 6).map((room) => {
                        const cur = getRoomPlayerCount(room);
                        const max = getRoomMaxPlayers(room);
                        const missing = Math.max(0, max - cur);
                        const full = cur >= max;

                        return (
                          <div
                            key={room.id}
                            className="flex min-w-[290px] items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#080D17] p-4 transition hover:border-emerald-400/35 md:min-w-0"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="truncate text-sm font-extrabold text-white">
                                  {room.title || room.name || '7v7 Maç Odası'}
                                </span>
                                <span
                                  className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                    full
                                      ? 'bg-red-500/20 text-red-300'
                                      : 'bg-emerald-500/20 text-emerald-300'
                                  }`}
                                >
                                  {full ? 'Dolu' : 'Açık'}
                                </span>
                              </div>
                              <div className="text-xs text-slate-400">
                                Kurucu:{' '}
                                <span className="text-slate-200">
                                  {room.creatorName || room.hostName || 'Üye'}
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-1.5 pt-0.5 text-[11px]">
                                <span className="rounded bg-slate-900 px-2 py-0.5 font-bold text-emerald-300">
                                  {room.format || '7v7'}
                                </span>
                                <span className="rounded bg-slate-900 px-2 py-0.5 text-slate-300">
                                  {cur}/{max} Oyuncu
                                </span>
                                <span className="rounded bg-slate-900 px-2 py-0.5 text-amber-300">
                                  {missing} Eksik
                                </span>
                              </div>
                            </div>

                            <button
                              type="button"
                              disabled={full}
                              onClick={() => {
                                if (!currentUser) return triggerAuth('login');
                                if (onJoinRoom) onJoinRoom(room.id);
                                else goSection('rooms');
                              }}
                              className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-extrabold ${
                                full
                                  ? 'cursor-not-allowed bg-slate-800 text-slate-500'
                                  : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                              }`}
                            >
                              {full ? 'Kapalı' : 'Katıl'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* 4. ALT İKİ SÜTUNLU DASHBOARD: TURNUVA & KİŞİSEL İSTATİSTİK */}
                <div className="grid gap-5 lg:grid-cols-12">
                  <section
                    id="turnuva-merkezi"
                    className="space-y-3 rounded-3xl border border-white/10 bg-[#0B1220]/85 p-5 lg:col-span-7"
                  >
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-black text-white">Turnuva Merkezi</h2>
                      <button
                        type="button"
                        onClick={() => goSection('tournaments')}
                        className="text-xs font-bold text-emerald-400 hover:underline"
                      >
                        Tümünü Gör →
                      </button>
                    </div>

                    {loadingTournaments ? (
                      <div className="rounded-2xl bg-slate-900/60 p-5 text-center text-xs text-slate-400">
                        Turnuvalar yükleniyor...
                      </div>
                    ) : activeTournaments.length === 0 ? (
                      <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-5 text-center text-xs text-slate-400">
                        Aktif veya yaklaşan turnuva bulunmuyor.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {activeTournaments.slice(0, 4).map((t) => {
                          const cnt =
                            typeof t.participantsCount === 'number'
                              ? t.participantsCount
                              : Array.isArray(t.participants)
                              ? t.participants.length
                              : 0;
                          const joined = currentUser?.uid
                            ? Array.isArray(t.registeredUids) &&
                              t.registeredUids.includes(currentUser.uid)
                            : false;

                          return (
                            <div
                              key={t.id}
                              className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#080D17] px-4 py-3"
                            >
                              <div>
                                <div className="text-xs font-extrabold text-white sm:text-sm">
                                  {t.title || t.name || 'Turnuva'}
                                </div>
                                <div className="mt-0.5 text-[11px] text-slate-400">
                                  {t.format || '7v7'} · {cnt} Katılımcı ·{' '}
                                  {joined ? 'Kayıtlı' : 'Açık'}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  if (!currentUser) return triggerAuth('login');
                                  if (onJoinTournament) onJoinTournament(t.id);
                                  else goSection('tournaments');
                                }}
                                className="rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                              >
                                {joined ? 'Detay' : 'Katıl'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  {/* KİŞİSEL KULLANICI MERKEZİ */}
                  <section
                    id="kisisel-merkez"
                    className="space-y-3 rounded-3xl border border-white/10 bg-[#0B1220]/85 p-5 lg:col-span-5"
                  >
                    <h2 className="text-base font-black text-white">
                      Kişisel Kullanıcı Merkezi
                    </h2>

                    {!currentUser ? (
                      <div className="space-y-3 rounded-2xl border border-white/10 bg-[#080D17] p-5 text-center">
                        <p className="text-xs text-slate-400">
                          Odaların, randevuların, turnuvaların ve oyuncu kartların hesabına
                          giriş yaptığında görünür.
                        </p>
                        <button
                          type="button"
                          onClick={() => triggerAuth('login')}
                          className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950"
                        >
                          Giriş Yap
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="rounded-2xl border border-white/10 bg-[#080D17] p-3.5">
                          <div className="text-[11px] text-slate-400">Açtığım Odalar</div>
                          <div className="mt-1 text-xl font-black text-emerald-400">
                            {myRooms.length}
                          </div>
                        </div>
                        <div className="rounded-2xl border border-white/10 bg-[#080D17] p-3.5">
                          <div className="text-[11px] text-slate-400">Randevularım</div>
                          <div className="mt-1 text-xl font-black text-white">
                            {myBookings.length}
                          </div>
                        </div>
                        <div className="rounded-2xl border border-white/10 bg-[#080D17] p-3.5">
                          <div className="text-[11px] text-slate-400">Turnuvalarım</div>
                          <div className="mt-1 text-xl font-black text-white">
                            {myTournaments.length}
                          </div>
                        </div>
                        <div className="rounded-2xl border border-white/10 bg-[#080D17] p-3.5">
                          <div className="text-[11px] text-slate-400">Kartlarım</div>
                          <div className="mt-1 text-xl font-black text-emerald-400">
                            {myCards.length}
                          </div>
                        </div>
                      </div>
                    )}
                  </section>
                </div>

                {/* 5. HALI SAHA KEŞFET + DETAYLAR + HAFTALIK ABONELİK */}
                <section
                  id="halisaha-kesfet"
                  className="space-y-4 rounded-3xl border border-white/10 bg-[#0B1220]/85 p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-black text-white">Halı Saha Keşfet</h2>
                      <p className="text-xs text-slate-400">
                        Saha özelliklerini incele, tek seferlik randevu veya 4 haftalık sabit abonelik oluştur.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIndoorOnlyFilter((p) => !p)}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                          indoorOnlyFilter
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                            : 'border-slate-700 bg-slate-900 text-slate-300'
                        }`}
                      >
                        Kapalı Saha
                      </button>
                      <select
                        value={selectedCity}
                        onChange={(e) => {
                          setSelectedCity(e.target.value);
                          setSelectedDistrict('ALL');
                        }}
                        className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                      >
                        <option value="ALL">Tüm Şehirler</option>
                        {cityOptions.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <select
                        value={selectedDistrict}
                        onChange={(e) => setSelectedDistrict(e.target.value)}
                        className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                      >
                        <option value="ALL">Tüm İlçeler</option>
                        {districtOptions.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                      <select
                        value={selectedFormatFilter}
                        onChange={(e) => setSelectedFormatFilter(e.target.value)}
                        className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                      >
                        <option value="ALL">Tüm Formatlar</option>
                        <option value="7v7">7v7</option>
                        <option value="8v8">8v8</option>
                        <option value="6v6">6v6</option>
                      </select>
                    </div>
                  </div>

                  {loadingFacilities ? (
                    <div className="rounded-2xl bg-slate-900/60 p-6 text-center text-xs text-slate-400">
                      Halı sahalar yükleniyor...
                    </div>
                  ) : filteredFacilities.length === 0 ? (
                    <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-6 text-center text-xs text-slate-400">
                      Seçilen kriterlere uygun yayında halı saha bulunamadı.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                      {filteredFacilities.slice(0, 6).map((fac) => {
                        const openH = String(fac.openHour ?? 9).padStart(2, '0');
                        const closeH = String(fac.closeHour ?? 24).padStart(2, '0');
                        const photo =
                          fac.photos && fac.photos.length > 0 ? fac.photos[0] : '';
                        const mapsHref =
                          fac.mapsUrl ||
                          `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                            `${fac.name} ${fac.district || ''} ${fac.city || ''}`
                          )}`;

                        return (
                          <div
                            key={fac.id}
                            className="flex flex-col justify-between overflow-hidden rounded-2xl border border-white/10 bg-[#080D17] transition hover:border-emerald-400/40"
                          >
                            <div>
                              {photo ? (
                                <img
                                  src={photo}
                                  alt={fac.name}
                                  className="h-32 w-full object-cover"
                                />
                              ) : (
                                <div className="flex h-24 w-full items-center justify-center bg-gradient-to-r from-emerald-950/70 to-slate-900 text-xs font-bold text-emerald-300">
                                  {fac.pitchFormat || '7v7'} · {openH}:00 - {closeH}:00
                                </div>
                              )}
                              <div className="space-y-2 p-4">
                                <div className="flex items-start justify-between gap-2">
                                  <h3 className="text-sm font-extrabold text-white">
                                    {fac.name}
                                  </h3>
                                  <span className="shrink-0 rounded-lg bg-emerald-500/15 px-2 py-0.5 text-xs font-black text-emerald-300">
                                    {Number(fac.hourlyPrice || 0).toLocaleString('tr-TR')} TL/sa
                                  </span>
                                </div>
                                <div className="text-xs text-slate-400">
                                  {[fac.city, fac.district].filter(Boolean).join(' / ') ||
                                    'Konum belirtilmedi'}
                                </div>

                                <div className="flex flex-wrap gap-1.5 pt-0.5 text-[10px] font-bold">
                                  <span className="rounded bg-slate-900 px-2 py-0.5 text-slate-200">
                                    {fac.isIndoor ? 'Kapalı Saha' : 'Açık Saha'}
                                  </span>
                                  {fac.surfaceType && (
                                    <span className="rounded bg-slate-900 px-2 py-0.5 text-emerald-300">
                                      {fac.surfaceType}
                                    </span>
                                  )}
                                  {fac.hasShower && (
                                    <span className="rounded bg-slate-900 px-2 py-0.5 text-sky-300">
                                      Duş
                                    </span>
                                  )}
                                  {fac.hasParking && (
                                    <span className="rounded bg-slate-900 px-2 py-0.5 text-amber-300">
                                      Otopark
                                    </span>
                                  )}
                                </div>

                                <div className="flex justify-between pt-1 text-[11px] text-slate-300">
                                  <span>Format: {fac.pitchFormat || '7v7'}</span>
                                  <span>
                                    Saat: {openH}:00 - {closeH}:00
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 border-t border-white/10 px-4 py-3">
                              <button
                                type="button"
                                onClick={() => {
                                  if (!currentUser) return triggerAuth('login');
                                  setBookingType('single');
                                  setBookingFacility(fac);
                                }}
                                className="flex-1 rounded-xl bg-emerald-500 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                              >
                                Randevu / Abonelik
                              </button>
                              <a
                                href={mapsHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-xs font-bold text-slate-200 hover:border-emerald-400/40"
                              >
                                Harita
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </>
            )}
          </main>
        </div>
      </div>

      {/* Tek Seferlik Randevu & 4 Haftalık Sabit Abonelik Modalı */}
      {bookingFacility && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleCreateBookingOrSubscription}
            className="w-full max-w-md space-y-4 rounded-3xl border border-emerald-400/30 bg-[#0B1220] p-6"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-white">{bookingFacility.name}</h3>
                <p className="text-xs text-slate-400">
                  {[bookingFacility.city, bookingFacility.district].filter(Boolean).join(' / ')} ·{' '}
                  {Number(bookingFacility.hourlyPrice || 0).toLocaleString('tr-TR')} TL/sa
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBookingFacility(null)}
                className="rounded-lg bg-white/10 px-2.5 py-1 text-xs font-bold text-white"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setBookingType('single')}
                className={`rounded-xl border py-2 text-xs font-extrabold ${
                  bookingType === 'single'
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                    : 'border-white/10 bg-slate-900 text-slate-400'
                }`}
              >
                Tek Seferlik Maç
              </button>
              <button
                type="button"
                onClick={() => setBookingType('weekly_subscription')}
                className={`rounded-xl border py-2 text-xs font-extrabold ${
                  bookingType === 'weekly_subscription'
                    ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                    : 'border-white/10 bg-slate-900 text-slate-400'
                }`}
              >
                Haftalık Sabit (4 Hafta)
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Başlangıç Tarihi</label>
                <input
                  type="date"
                  required
                  value={bookingDate}
                  onChange={(e) => setBookingDate(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-[#070B14] px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Saat Dilimi</label>
                <select
                  value={bookingSlot}
                  onChange={(e) => setBookingSlot(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-[#070B14] px-3 py-2 text-xs text-white"
                >
                  <option value="19:00-20:00">19:00 - 20:00</option>
                  <option value="20:00-21:00">20:00 - 21:00</option>
                  <option value="21:00-22:00">21:00 - 22:00</option>
                  <option value="22:00-23:00">22:00 - 23:00</option>
                  <option value="23:00-00:00">23:00 - 00:00</option>
                </select>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#070B14] p-3 text-xs flex items-center justify-between">
              <span className="text-slate-400">
                {bookingType === 'weekly_subscription'
                  ? '4 Haftalık Tahmini Tutar:'
                  : 'Tek Maç Tutarı:'}
              </span>
              <span className="font-black text-emerald-300">
                {(
                  Number(bookingFacility.hourlyPrice || 0) *
                  (bookingType === 'weekly_subscription' ? 4 : 1)
                ).toLocaleString('tr-TR')}{' '}
                TL
              </span>
            </div>

            <button
              type="submit"
              disabled={submittingBooking}
              className="w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
            >
              {submittingBooking
                ? 'Gönderiliyor...'
                : bookingType === 'weekly_subscription'
                ? '4 Haftalık Abonelik Talebi Gönder'
                : 'Randevu Talebi Gönder'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

export default HalisahaRandevuView;
