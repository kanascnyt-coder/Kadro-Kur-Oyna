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
  ownerUid?: string;
  city?: string;
  district?: string;
  hourlyPrice?: number;
  openHour?: number;
  closeHour?: number;
  pitchFormat?: string;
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

interface AnaSayfaViewProps {
  currentUser: KadroKurUser | null;
  activeSection?: MainNavSection;
  onNavigateSection: (section: MainNavSection) => void;
  onRequireAuth: (mode?: 'login' | 'register') => void;
  onLogout: () => void | Promise<void>;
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

export const AnaSayfaView: React.FC<AnaSayfaViewProps> = ({
  currentUser,
  activeSection = 'home',
  onNavigateSection,
  onRequireAuth,
  onLogout,
  onJoinRoom,
  onRoomCreated,
  onSelectFacility,
  onJoinTournament,
  onOpenCardStudio,
}) => {
  const [userMeta, setUserMeta] = useState<{
    role?: string;
    accountType?: string;
    isAdmin?: boolean;
    facilityName?: string;
    businessName?: string;
  }>({});

  const [usersCount, setUsersCount] = useState<number>(0);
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
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [createPanelOpen, setCreatePanelOpen] = useState(false);

  const [roomTitle, setRoomTitle] = useState('');
  const [roomFormat, setRoomFormat] = useState<'7v7' | '8v8' | '6v6'>('7v7');
  const [roomMaxPlayers, setRoomMaxPlayers] = useState<number>(14);
  const [roomPrivacy, setRoomPrivacy] = useState<'public' | 'private'>('public');
  const [inviteLink, setInviteLink] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCity, setSelectedCity] = useState('ALL');
  const [selectedDistrict, setSelectedDistrict] = useState('ALL');
  const [selectedFormatFilter, setSelectedFormatFilter] = useState('ALL');

  const [bannerMsg, setBannerMsg] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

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
      (snap) => setUsersCount(snap.size),
      () => setUsersCount(0)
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

    const unsubBookings = onSnapshot(
      query(
        collection(db, 'bookings'),
        where('userUid', '==', currentUser.uid),
        limit(25)
      ),
      (snap) =>
        setMyBookings(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<BookingDoc, 'id'>),
          }))
        ),
      () => setMyBookings([])
    );

    const unsubCards = onSnapshot(
      query(
        collection(db, 'playerCards'),
        where('ownerUid', '==', currentUser.uid),
        limit(25)
      ),
      (snap) =>
        setMyCards(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PlayerCardDoc, 'id'>),
          }))
        ),
      () => setMyCards([])
    );

    const unsubNotifs = onSnapshot(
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
      unsubBookings();
      unsubCards();
      unsubNotifs();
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

  // Kullanıcının birincil kullanım rolü (birbirine karışmayan odaklı deneyim için)
  const activeRole: 'admin' | 'owner' | 'player' = isSuperAdmin
    ? 'admin'
    : isFacilityOwner
    ? 'owner'
    : 'player';

  const ownedFacilities = useMemo(() => {
    if (!currentUser?.uid) return [];
    return facilities.filter((f) => f.ownerUid === currentUser.uid);
  }, [facilities, currentUser?.uid]);

  const activeSubscriptionCount = useMemo(
    () => facilities.filter((f) => Boolean(f.subscriptionActive)).length,
    [facilities]
  );

  const openRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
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
  }, [rooms, searchQuery]);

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
    const q = searchQuery.trim().toLowerCase();
    return publishedFacilities.filter((f) => {
      if (selectedCity !== 'ALL' && (f.city || '').trim() !== selectedCity) return false;
      if (selectedDistrict !== 'ALL' && (f.district || '').trim() !== selectedDistrict)
        return false;
      if (
        selectedFormatFilter !== 'ALL' &&
        (f.pitchFormat || '7v7') !== selectedFormatFilter
      )
        return false;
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
    searchQuery,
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

  const handleFormatChange = (fmt: '7v7' | '8v8' | '6v6') => {
    setRoomFormat(fmt);
    setRoomMaxPlayers(fmt === '8v8' ? 16 : fmt === '6v6' ? 12 : 14);
  };

  const handleQuickCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerMsg(null);

    if (!currentUser) {
      onRequireAuth('login');
      return;
    }

    const finalTitle =
      roomTitle.trim() ||
      `${currentUser.displayName || 'KadroKur'} ${roomFormat} Maç Odası`;

    setCreatingRoom(true);
    try {
      const code = Math.random().toString(36).slice(2, 8).toUpperCase();
      const docRef = await addDoc(collection(db, 'rooms'), {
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

      const generatedUrl = `${window.location.origin}/?room=${encodeURIComponent(
        docRef.id
      )}&invite=${code}`;
      setInviteLink(generatedUrl);
      setRoomTitle('');
      setCreatePanelOpen(false);
      setBannerMsg({
        type: 'ok',
        text: 'Maç odanız oluşturuldu! Oda ekranına yönlendiriliyorsunuz.',
      });

      if (onRoomCreated) onRoomCreated(docRef.id);
      else if (onJoinRoom) onJoinRoom(docRef.id);
      else onNavigateSection('rooms');
    } catch (err) {
      console.error(err);
      setBannerMsg({
        type: 'err',
        text: 'Oda oluşturulurken bir hata oluştu. Lütfen tekrar deneyin.',
      });
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    try {
      const batch = writeBatch(db);
      unread.forEach((n) => {
        batch.update(doc(db, 'notifications', n.id), { read: true });
      });
      await batch.commit();
    } catch (err) {
      console.error(err);
    }
  };

  const handleMarkSingleRead = async (id: string) => {
    try {
      await updateDoc(doc(db, 'notifications', id), { read: true });
    } catch (err) {
      console.error(err);
    }
  };

  const scrollToBlock = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const roleHeaderCopy = {
    admin: {
      badge: 'PLATFORM YÖNETİMİ · SUPER ADMIN',
      title: 'KadroKur Operasyon & Büyüme Merkezi',
      subtitle:
        'Oyuncu topluluğunu, halı saha pazaryerini, işletme aboneliklerini ve platform sağlığını tek yerden izle.',
      primaryCta: 'Admin Paneline Git',
      onPrimary: () => onNavigateSection('admin_panel'),
      secondaryCta: 'Saha Pazarını İncele',
      onSecondary: () => scrollToBlock('halisaha-pazari'),
    },
    owner: {
      badge: 'İŞLETME SAHİBİ · TESİS & REZERVASYON',
      title: `${
        userMeta.facilityName || userMeta.businessName || 'Tesisin'
      } İçin Dijital Saha & Randevu Vitrini`,
      subtitle:
        'Halı sahanı oyunculara vitrinde tanıt, saatlik randevu akışını yönet ve saha doluluğunu büyüt.',
      primaryCta: 'İşletme / Randevu Paneline Git',
      onPrimary: () => onNavigateSection('booking'),
      secondaryCta: 'Vitrin Sahalarını Gör',
      onSecondary: () => scrollToBlock('halisaha-pazari'),
    },
    player: {
      badge: 'FUTBOL TOPLULUĞU & SAHA REZERVASYON PLATFORMU',
      title: 'Kadronu Kur, Sahayı Ayır, Maça Çık',
      subtitle:
        '7v7/8v8 maç odaları ve turnuvalarla takımını kur; bölgedeki halı sahalardan kolayca randevu al.',
      primaryCta: 'Halı Saha Bul & Randevu Al',
      onPrimary: () => scrollToBlock('halisaha-pazari'),
      secondaryCta: 'Hemen Maç Odası Kur',
      onSecondary: () => {
        setCreatePanelOpen(true);
        setTimeout(() => scrollToBlock('hizli-mac-olustur'), 40);
      },
    },
  }[activeRole];

  const sideItems: Array<{ key: MainNavSection; label: string; badge?: string; show: boolean }> = [
    { key: 'home', label: 'Ana Sayfa', show: true },
    {
      key: 'rooms',
      label: 'Maç Odaları',
      badge: openRooms.length > 0 ? String(openRooms.length) : undefined,
      show: activeRole !== 'owner',
    },
    { key: 'booking', label: 'Saha Randevu', badge: 'SAHA', show: true },
    {
      key: 'tournaments',
      label: 'Turnuvalar',
      show: activeRole !== 'owner',
    },
    {
      key: 'cards',
      label: 'Kart Stüdyosu',
      badge: 'FC27',
      show: activeRole === 'player',
    },
    { key: 'chat', label: 'Sohbet', show: true },
    {
      key: 'owner_panel',
      label: 'İşletme Alanı',
      badge: 'TESİS',
      show: isFacilityOwner,
    },
    {
      key: 'admin_panel',
      label: 'Admin Paneli',
      badge: 'ADMIN',
      show: isSuperAdmin,
    },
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
                  onNavigateSection('home');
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
                    ORGANİZASYON & SAHA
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
                .filter((item) => item.show)
                .map((item) => {
                  const isActive = activeSection === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        setSidebarOpenMobile(false);
                        onNavigateSection(item.key);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-bold transition ${
                        isActive
                          ? 'border border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                          : 'text-slate-400 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <span>{item.label}</span>
                      {item.badge && (
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                            isActive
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

            {activeRole === 'player' && (
              <div className="rounded-2xl border border-emerald-400/25 bg-gradient-to-br from-emerald-500/15 via-slate-900/90 to-slate-950 p-3.5">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-300">
                  FC27 Kart Stüdyosu
                </div>
                <p className="mt-1 text-[11px] leading-snug text-slate-300">
                  Oyuncu kartını oluştur ve takımını öne çıkar.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSidebarOpenMobile(false);
                    if (onOpenCardStudio) onOpenCardStudio('create');
                    else onNavigateSection('cards');
                  }}
                  className="mt-2.5 w-full rounded-xl bg-emerald-500 py-1.5 text-[11px] font-extrabold text-slate-950 hover:bg-emerald-400"
                >
                  Kart Stüdyosunu Aç
                </button>
              </div>
            )}
          </div>

          <div className="space-y-2 border-t border-white/10 pt-3">
            {currentUser ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setSidebarOpenMobile(false);
                    scrollToBlock('rol-merkezi');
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
                    <div className="truncate text-[10px] text-emerald-400">
                      {activeRole === 'admin'
                        ? 'Platform Yöneticisi'
                        : activeRole === 'owner'
                        ? 'İşletme Sahibi'
                        : 'Oyuncu Hesabı'}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onLogout();
                  }}
                  className="w-full rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-slate-400 hover:bg-red-500/10 hover:text-red-300"
                >
                  Çıkış Yap
                </button>
              </>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onRequireAuth('login')}
                  className="rounded-xl border border-white/15 bg-slate-900 py-2 text-xs font-bold text-white hover:border-emerald-400/40"
                >
                  Giriş
                </button>
                <button
                  type="button"
                  onClick={() => onRequireAuth('register')}
                  className="rounded-xl bg-emerald-500 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Kayıt Ol
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* SAĞ İÇERİK ALANI */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* ÜST ARAMA + BİLDİRİM + PROFİL ÇUBUĞU */}
          <header className="sticky top-0 z-30 border-b border-white/10 bg-[#070B14]/85 backdrop-blur-xl">
            <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setSidebarOpenMobile((p) => !p)}
                  aria-label="Menüyü aç/kapat"
                  className="rounded-xl border border-white/10 bg-slate-900 px-2.5 py-2 text-xs font-bold text-white lg:hidden"
                >
                  {sidebarOpenMobile ? '✕' : '☰'}
                </button>

                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Halı saha, ilçe, maç odası veya format ara..."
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
                        setProfileMenuOpen(false);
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
                              onClick={handleMarkAllNotificationsRead}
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
                          <div className="max-h-64 space-y-2 overflow-y-auto">
                            {notifications.slice(0, 8).map((n) => (
                              <button
                                key={n.id}
                                type="button"
                                onClick={() => handleMarkSingleRead(n.id)}
                                className={`block w-full rounded-xl border p-2.5 text-left text-xs ${
                                  n.read
                                    ? 'border-white/5 bg-slate-900/50 text-slate-400'
                                    : 'border-emerald-400/30 bg-emerald-500/10 text-white'
                                }`}
                              >
                                <div className="font-bold">{n.title}</div>
                                {(n.body || n.message) && (
                                  <div className="mt-0.5 text-[11px] opacity-85">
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
                        setProfileMenuOpen((p) => !p);
                        setNotifOpen(false);
                      }}
                      className="rounded-xl border border-white/10 bg-[#0C1322] px-3 py-2 text-xs font-bold text-white hover:border-emerald-400/40"
                    >
                      {currentUser.displayName || 'Hesabım'} ▾
                    </button>

                    {profileMenuOpen && (
                      <div className="absolute right-0 mt-2 w-56 rounded-2xl border border-white/15 bg-[#0C1322] p-2 shadow-2xl">
                        <div className="border-b border-white/10 px-3 py-2 text-xs">
                          <div className="truncate font-bold text-white">
                            {currentUser.displayName || 'KadroKur Üyesi'}
                          </div>
                          <div className="truncate text-[11px] text-slate-400">
                            {currentUser.email || ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setProfileMenuOpen(false);
                            scrollToBlock('rol-merkezi');
                          }}
                          className="mt-1 block w-full rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-200 hover:bg-white/5"
                        >
                          Alanım & Özetim
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setProfileMenuOpen(false);
                            onNavigateSection('profile');
                          }}
                          className="block w-full rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-200 hover:bg-white/5"
                        >
                          Hesap Ayarları
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            setProfileMenuOpen(false);
                            await onLogout();
                          }}
                          className="mt-1 block w-full rounded-xl px-3 py-2 text-left text-xs font-semibold text-red-300 hover:bg-red-500/10"
                        >
                          Çıkış Yap
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onRequireAuth('login')}
                    className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                  >
                    Giriş Yap
                  </button>
                )}
              </div>
            </div>
          </header>

          <main className="mx-auto w-full max-w-[1400px] flex-1 space-y-6 px-4 py-6">
            {bannerMsg && (
              <div
                className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-xs font-semibold ${
                  bannerMsg.type === 'ok'
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                    : 'border-red-500/40 bg-red-500/15 text-red-200'
                }`}
              >
                <span>{bannerMsg.text}</span>
                <button type="button" onClick={() => setBannerMsg(null)}>
                  ✕
                </button>
              </div>
            )}

            {/* PROFESYONEL PLATFORM HERO + SIKISMAYAN 4'LÜ CANLI SAYAÇ */}
            <section className="overflow-hidden rounded-3xl border border-emerald-400/20 bg-gradient-to-r from-[#0B172A] via-[#0C1D24] to-[#081518] p-6 sm:p-8">
              <div className="space-y-6">
                <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
                  <div className="max-w-3xl space-y-2.5">
                    <span className="inline-block rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-emerald-300">
                      {roleHeaderCopy.badge}
                    </span>
                    <h1 className="text-2xl font-black tracking-tight text-white sm:text-4xl">
                      {roleHeaderCopy.title}
                    </h1>
                    <p className="text-xs leading-relaxed text-slate-300 sm:text-sm">
                      {roleHeaderCopy.subtitle}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={roleHeaderCopy.onPrimary}
                      className="rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-black text-slate-950 transition hover:bg-emerald-400"
                    >
                      {roleHeaderCopy.primaryCta}
                    </button>
                    <button
                      type="button"
                      onClick={roleHeaderCopy.onSecondary}
                      className="rounded-xl border border-white/15 bg-slate-900/90 px-4 py-2.5 text-xs font-bold text-white transition hover:border-emerald-400/40"
                    >
                      {roleHeaderCopy.secondaryCta}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-2xl border border-white/10 bg-[#070C15]/80 px-4 py-3.5">
                    <div className="text-xs text-slate-400">Kayıtlı Oyuncu</div>
                    <div className="mt-1 text-2xl font-black text-white">{usersCount}</div>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-[#070C15]/80 px-4 py-3.5">
                    <div className="text-xs text-slate-400">Açık Maç Odası</div>
                    <div className="mt-1 text-2xl font-black text-emerald-400">
                      {loadingRooms ? '...' : openRooms.length}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-[#070C15]/80 px-4 py-3.5">
                    <div className="text-xs text-slate-400">Aktif Turnuva</div>
                    <div className="mt-1 text-2xl font-black text-white">
                      {loadingTournaments ? '...' : activeTournaments.length}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-[#070C15]/80 px-4 py-3.5">
                    <div className="text-xs text-slate-400">Yayındaki Halı Saha</div>
                    <div className="mt-1 text-2xl font-black text-emerald-400">
                      {loadingFacilities ? '...' : publishedFacilities.length}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* ROL BAZLI ÖZEL MERKEZ (OYUNCU / İŞLETME SAHİBİ / SUPER ADMIN BİRBİRİNE KARIŞMAZ) */}
            <section
              id="rol-merkezi"
              className="rounded-3xl border border-white/10 bg-[#0B1220]/85 p-5"
            >
              {activeRole === 'admin' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 text-[10px] font-black text-emerald-300">
                        SUPER ADMIN KONTROL ÖZETİ
                      </span>
                      <h2 className="mt-1 text-base font-black text-white">
                        Platform Sağlık ve Abonelik Durumu
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigateSection('admin_panel')}
                      className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                    >
                      Tam Yönetim Paneli →
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <div className="rounded-2xl border border-white/10 bg-[#080D17] p-4">
                      <div className="text-xs text-slate-400">Toplam Tesis</div>
                      <div className="mt-1 text-2xl font-black text-white">
                        {facilities.length}
                      </div>
                    </div>
                    <div className="rounded-2xl border border-white/10 bg-[#080D17] p-4">
                      <div className="text-xs text-slate-400">Aktif Abonelik</div>
                      <div className="mt-1 text-2xl font-black text-emerald-400">
                        {activeSubscriptionCount}
                      </div>
                    </div>
                    <div className="rounded-2xl border border-white/10 bg-[#080D17] p-4">
                      <div className="text-xs text-slate-400">Açık Maç Odaları</div>
                      <div className="mt-1 text-2xl font-black text-white">
                        {openRooms.length}
                      </div>
                    </div>
                    <div className="rounded-2xl border border-white/10 bg-[#080D17] p-4">
                      <div className="text-xs text-slate-400">Aktif Turnuvalar</div>
                      <div className="mt-1 text-2xl font-black text-emerald-400">
                        {activeTournaments.length}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeRole === 'owner' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="rounded-md bg-sky-500/20 px-2 py-0.5 text-[10px] font-black text-sky-300">
                        İŞLETME SAHİBİ MERKEZİ
                      </span>
                      <h2 className="mt-1 text-base font-black text-white">
                        Tesis Vitrini & Randevu Operasyonu
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigateSection('booking')}
                      className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                    >
                      Randevu & Tesis Yönetimi →
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="rounded-2xl border border-white/10 bg-[#080D17] p-4">
                      <div className="text-xs text-slate-400">Kayıtlı Tesisim</div>
                      <div className="mt-1 text-2xl font-black text-emerald-400">
                        {ownedFacilities.length}
                      </div>
                    </div>
                    <div className="rounded-2xl border border-white/10 bg-[#080D17] p-4">
                      <div className="text-xs text-slate-400">Platformdaki Yayında Saha</div>
                      <div className="mt-1 text-2xl font-black text-white">
                        {publishedFacilities.length}
                      </div>
                    </div>
                    <div className="rounded-2xl border border-white/10 bg-[#080D17] p-4">
                      <div className="text-xs text-slate-400">Bekleyen Bildirim</div>
                      <div className="mt-1 text-2xl font-black text-amber-300">
                        {unreadCount}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeRole === 'player' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 text-[10px] font-black text-emerald-300">
                        OYUNCU MERKEZİ
                      </span>
                      <h2 className="mt-1 text-base font-black text-white">
                        Kadron, Randevuların ve Kartların
                      </h2>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCreatePanelOpen(true);
                          setTimeout(() => scrollToBlock('hizli-mac-olustur'), 40);
                        }}
                        className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                      >
                        + Maç Odası Kur
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollToBlock('halisaha-pazari')}
                        className="rounded-xl border border-white/15 bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:border-emerald-400/40"
                      >
                        Saha Randevusu Al
                      </button>
                    </div>
                  </div>

                  {!currentUser ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#080D17] p-4">
                      <p className="text-xs text-slate-300">
                        Maç odalarına katılmak, saha randevusu almak ve oyuncu kartlarını
                        kaydetmek için giriş yap.
                      </p>
                      <button
                        type="button"
                        onClick={() => onRequireAuth('login')}
                        className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950"
                      >
                        Giriş Yap
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                      <div className="rounded-2xl border border-white/10 bg-[#080D17] p-4">
                        <div className="text-xs text-slate-400">Açtığım Odalar</div>
                        <div className="mt-1 text-2xl font-black text-emerald-400">
                          {myRooms.length}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-white/10 bg-[#080D17] p-4">
                        <div className="text-xs text-slate-400">Saha Randevularım</div>
                        <div className="mt-1 text-2xl font-black text-white">
                          {myBookings.length}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-white/10 bg-[#080D17] p-4">
                        <div className="text-xs text-slate-400">Turnuvalarım</div>
                        <div className="mt-1 text-2xl font-black text-white">
                          {myTournaments.length}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-white/10 bg-[#080D17] p-4">
                        <div className="text-xs text-slate-400">Oyuncu Kartlarım</div>
                        <div className="mt-1 text-2xl font-black text-emerald-400">
                          {myCards.length}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* HIZLI MAÇ OLUŞTURMA PANELİ (OYUNCU / ADMIN) */}
            {createPanelOpen && activeRole !== 'owner' && (
              <section
                id="hizli-mac-olustur"
                className="rounded-3xl border border-emerald-400/35 bg-[#0B1220] p-5"
              >
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-black text-white">
                      Hızlı Maç Odası Oluştur (7v7)
                    </h2>
                    <p className="text-xs text-slate-400">
                      7v7 maç düzenini koruyarak anında oda aç ve davet bağlantısı al.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCreatePanelOpen(false)}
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
                    placeholder="Örn: Akşam 21:00 Kadıköy 7v7 Maç"
                    className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                  />
                  <select
                    value={roomFormat}
                    onChange={(e) =>
                      handleFormatChange(e.target.value as '7v7' | '8v8' | '6v6')
                    }
                    className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
                  >
                    <option value="7v7">7v7 (Standart)</option>
                    <option value="8v8">8v8</option>
                    <option value="6v6">6v6</option>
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
                    <option value="public">Herkese Açık Oda</option>
                    <option value="private">Davet Bağlantılı Oda</option>
                  </select>
                  <button
                    type="submit"
                    disabled={creatingRoom}
                    className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 hover:bg-emerald-400"
                  >
                    {creatingRoom ? 'Oluşturuluyor...' : 'Odayı Kur & Aç'}
                  </button>
                </form>

                {inviteLink && (
                  <div className="mt-2.5 text-[11px] text-emerald-300">
                    Davet Bağlantısı: <span className="underline">{inviteLink}</span>
                  </div>
                )}
              </section>
            )}

            {/* 1. TİCARİ & REZERVASYON VİTRİNİ: HALI SAHA PAZARI */}
            <section
              id="halisaha-pazari"
              className="space-y-4 rounded-3xl border border-emerald-400/20 bg-[#0B1220]/90 p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black text-emerald-300">
                    SAHA REZERVASYON & TESİS VİTRİNİ
                  </span>
                  <h2 className="mt-1 text-lg font-black text-white">
                    Halı Saha Pazarı ve Randevu
                  </h2>
                  <p className="text-xs text-slate-400">
                    Şehir, ilçe ve saha formatına göre tesisleri incele, saatlik ücreti gör ve
                    randevunu oluştur.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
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
                  <button
                    type="button"
                    onClick={() => onNavigateSection('booking')}
                    className="rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                  >
                    Randevu Ekranı →
                  </button>
                </div>
              </div>

              {loadingFacilities ? (
                <div className="rounded-2xl bg-slate-900/60 p-6 text-center text-xs text-slate-400">
                  Halı sahalar yükleniyor...
                </div>
              ) : filteredFacilities.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-[#080D17] p-6 text-center text-xs text-slate-400">
                  Seçilen kriterlere uygun yayında halı saha bulunamadı.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {filteredFacilities.slice(0, 6).map((fac) => {
                    const openH = String(fac.openHour ?? 9).padStart(2, '0');
                    const closeH = String(fac.closeHour ?? 24).padStart(2, '0');
                    const photo =
                      fac.photos && fac.photos.length > 0 ? fac.photos[0] : '';

                    return (
                      <div
                        key={fac.id}
                        onClick={() => {
                          if (onSelectFacility) onSelectFacility(fac.id);
                          else onNavigateSection('booking');
                        }}
                        className="cursor-pointer overflow-hidden rounded-2xl border border-white/10 bg-[#080D17] transition hover:-translate-y-0.5 hover:border-emerald-400/45"
                      >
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
                          <div className="flex items-center justify-between pt-1 text-[11px] text-slate-300">
                            <span>Format: {fac.pitchFormat || '7v7'}</span>
                            <span className="font-bold text-emerald-400">Randevu Al →</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 2. TOPLULUK VİTRİNİ: AKTİF MAÇ ODALARI & TURNUVA MERKEZİ */}
            <div className="grid gap-5 lg:grid-cols-12">
              <section
                id="aktif-mac-odalari"
                className="space-y-3 rounded-3xl border border-white/10 bg-[#0B1220]/85 p-5 lg:col-span-7"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-black text-white">Aktif Maç Odaları</h2>
                    <p className="text-xs text-slate-400">
                      Açık odalara katıl veya yeni oda oluştur.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCreatePanelOpen(true);
                      setTimeout(() => scrollToBlock('hizli-mac-olustur'), 40);
                    }}
                    className="rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                  >
                    + Oda Kur
                  </button>
                </div>

                {loadingRooms ? (
                  <div className="rounded-2xl bg-slate-900/60 p-6 text-center text-xs text-slate-400">
                    Odalar yükleniyor...
                  </div>
                ) : openRooms.length === 0 ? (
                  <div className="rounded-2xl border border-white/10 bg-[#080D17] p-6 text-center">
                    <div className="text-sm font-bold text-white">
                      Şu anda açık maç odası bulunmuyor
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      İlk maç odasını sen kurarak takım arkadaşlarını davet edebilirsin.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {openRooms.slice(0, 4).map((room) => {
                      const current = getRoomPlayerCount(room);
                      const max = getRoomMaxPlayers(room);
                      const missing = Math.max(0, max - current);
                      const isFull = current >= max;

                      return (
                        <div
                          key={room.id}
                          className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#080D17] p-3.5"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-extrabold text-white sm:text-sm">
                              {room.title || room.name || '7v7 Maç Odası'}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-400">
                              {room.format || '7v7'} · {current}/{max} Oyuncu · {missing} Eksik
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={isFull}
                            onClick={() => {
                              if (!currentUser) return onRequireAuth('login');
                              if (onJoinRoom) onJoinRoom(room.id);
                              else onNavigateSection('rooms');
                            }}
                            className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-extrabold ${
                              isFull
                                ? 'cursor-not-allowed bg-slate-800 text-slate-500'
                                : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                            }`}
                          >
                            {isFull ? 'Dolu' : 'Katıl'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section
                id="turnuva-merkezi"
                className="space-y-3 rounded-3xl border border-white/10 bg-[#0B1220]/85 p-5 lg:col-span-5"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-black text-white">Turnuva Merkezi</h2>
                  <button
                    type="button"
                    onClick={() => onNavigateSection('tournaments')}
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
                  <div className="rounded-2xl border border-white/10 bg-[#080D17] p-5 text-center text-xs text-slate-400">
                    Şu anda aktif veya yaklaşan turnuva bulunmuyor.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {activeTournaments.slice(0, 4).map((t) => {
                      const count =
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
                          className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#080D17] px-3.5 py-3"
                        >
                          <div>
                            <div className="text-xs font-extrabold text-white">
                              {t.title || t.name || 'Turnuva'}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-400">
                              {t.format || '7v7'} · {count} Katılımcı
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (!currentUser) return onRequireAuth('login');
                              if (onJoinTournament) onJoinTournament(t.id);
                              else onNavigateSection('tournaments');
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
            </div>
          </main>
        </div>
      </div>
    </div>
  );
};

export default AnaSayfaView;
