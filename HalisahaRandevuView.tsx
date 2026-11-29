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

interface UserDocItem {
  id: string;
  displayName?: string;
  email?: string;
  role?: string;
  accountType?: string;
  isAdmin?: boolean;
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
    if (onLogout) {
      await onLogout();
    }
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

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [superAdminTab, setSuperAdminTab] = useState<
    'overview' | 'facilities' | 'users' | 'payments'
  >('overview');

  // Hızlı maç oluşturma (7v7 varsayılan)
  const [roomTitle, setRoomTitle] = useState('');
  const [roomFormat, setRoomFormat] = useState<'7v7' | '8v8' | '6v6'>('7v7');
  const [roomMaxPlayers, setRoomMaxPlayers] = useState<number>(14);
  const [roomPrivacy, setRoomPrivacy] = useState<'public' | 'private'>('public');
  const [inviteLink, setInviteLink] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);

  // Halı saha keşfet filtreleri
  const [facilitySearch, setFacilitySearch] = useState('');
  const [selectedCity, setSelectedCity] = useState('ALL');
  const [selectedDistrict, setSelectedDistrict] = useState('ALL');
  const [selectedFormatFilter, setSelectedFormatFilter] = useState('ALL');

  const [banner, setBanner] = useState<{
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

    const unsubBookings = onSnapshot(
      query(
        collection(db, 'bookings'),
        where('userUid', '==', currentUser.uid),
        limit(25)
      ),
      (snap) => {
        setMyBookings(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<BookingDoc, 'id'>),
          }))
        );
      },
      () => setMyBookings([])
    );

    const unsubCards = onSnapshot(
      query(
        collection(db, 'playerCards'),
        where('ownerUid', '==', currentUser.uid),
        limit(25)
      ),
      (snap) => {
        setMyCards(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PlayerCardDoc, 'id'>),
          }))
        );
      },
      () => setMyCards([])
    );

    const unsubNotifs = onSnapshot(
      query(
        collection(db, 'notifications'),
        where('recipientUid', '==', currentUser.uid),
        limit(30)
      ),
      (snap) => {
        setNotifications(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<NotificationDoc, 'id'>),
          }))
        );
      },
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
    return rooms.filter((r) => {
      const st = (r.status || 'open').toLowerCase();
      return st !== 'closed' && st !== 'finished' && st !== 'archived';
    });
  }, [rooms]);

  const activeTournaments = useMemo(() => {
    return tournaments.filter((t) => {
      const st = (t.status || 'upcoming').toLowerCase();
      return st !== 'finished' && st !== 'completed' && st !== 'cancelled';
    });
  }, [tournaments]);

  const publishedFacilities = useMemo(() => {
    return facilities.filter((f) => f.isActive !== false);
  }, [facilities]);

  const cityOptions = useMemo(() => {
    return Array.from(
      new Set(publishedFacilities.map((f) => (f.city || '').trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b, 'tr'));
  }, [publishedFacilities]);

  const districtOptions = useMemo(() => {
    return Array.from(
      new Set(
        publishedFacilities
          .filter((f) => selectedCity === 'ALL' || (f.city || '').trim() === selectedCity)
          .map((f) => (f.district || '').trim())
          .filter(Boolean)
      )
    ).sort((a, b) => a.localeCompare(b, 'tr'));
  }, [publishedFacilities, selectedCity]);

  const filteredFacilities = useMemo(() => {
    const q = facilitySearch.trim().toLowerCase();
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
    facilitySearch,
  ]);

  const myRooms = useMemo(() => {
    if (!currentUser?.uid) return [];
    return rooms.filter((r) => r.creatorUid === currentUser.uid);
  }, [rooms, currentUser?.uid]);

  const myTournaments = useMemo(() => {
    if (!currentUser?.uid) return [];
    return tournaments.filter((t) =>
      Array.isArray(t.registeredUids) ? t.registeredUids.includes(currentUser.uid) : false
    );
  }, [tournaments, currentUser?.uid]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const facilityOwnerCount = useMemo(
    () =>
      allUsers.filter(
        (u) =>
          u.accountType === 'facility_owner' || u.role === 'facility_owner'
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
      setBanner({
        type: 'ok',
        text: 'Maç odanız oluşturuldu!',
      });

      if (onRoomCreated) {
        onRoomCreated(docRef.id);
      } else if (onJoinRoom) {
        onJoinRoom(docRef.id);
      } else {
        goSection('rooms');
      }
    } catch (err) {
      console.error(err);
      setBanner({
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

  const navItems: Array<{ key: MainNavSection; label: string; show: boolean }> = [
    { key: 'home', label: 'Karşılama', show: true },
    { key: 'rooms', label: 'Odalar', show: true },
    { key: 'booking', label: 'Randevu', show: true },
    { key: 'tournaments', label: 'Turnuva', show: true },
    { key: 'cards', label: 'Kart Stüdyosu', show: true },
    { key: 'chat', label: 'Sohbet', show: true },
    { key: 'owner_panel', label: 'İşletme Paneli', show: isFacilityOwner },
    { key: 'admin_panel', label: 'Admin', show: isSuperAdmin },
  ];

  const scrollToBlock = (id: string) => {
    if (activeSection !== 'home') {
      goSection('home');
      setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
      return;
    }
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="min-h-screen bg-[#070B12] text-slate-100 selection:bg-emerald-500/30 selection:text-emerald-200">
      <div className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(ellipse_at_top,rgba(16,185,129,0.12),rgba(7,11,18,0.92)_62%,rgba(5,8,14,0.98)_100%)]" />

      <div className="relative z-10">
        {/* ÜST NAVİGASYON */}
        <header className="sticky top-0 z-40 border-b border-white/10 bg-[#070B12]/90 backdrop-blur-md">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileNavOpen((p) => !p)}
                aria-label="Menüyü aç/kapat"
                className="rounded-xl border border-white/10 bg-slate-900/90 p-2 text-slate-200 hover:border-emerald-400/40 lg:hidden"
              >
                <span className="block text-sm font-bold">{mobileNavOpen ? '✕' : '☰'}</span>
              </button>

              <button
                type="button"
                onClick={() => goSection('home')}
                className="flex items-center gap-2.5 text-left"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 text-sm font-black text-slate-950">
                  KK
                </span>
                <div>
                  <span className="block text-base font-extrabold tracking-tight text-white">
                    KadroKur
                  </span>
                  <span className="hidden text-[10px] font-medium text-emerald-400 sm:block">
                    Futbol & Organizasyon Platformu
                  </span>
                </div>
              </button>
            </div>

            <nav aria-label="Ana navigasyon" className="hidden items-center gap-1 lg:flex">
              {navItems
                .filter((item) => item.show)
                .map((item) => {
                  const isActive = activeSection === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => goSection(item.key)}
                      className={`rounded-xl px-3 py-2 text-xs font-semibold transition ${
                        isActive
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-300 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
            </nav>

            <div className="relative flex items-center gap-2">
              {currentUser && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setNotifOpen((p) => !p);
                      setProfileMenuOpen(false);
                    }}
                    aria-label="Bildirim merkezi"
                    className="rounded-xl border border-white/10 bg-slate-900/90 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-emerald-400/40"
                  >
                    <span>Bildirimler</span>
                    {unreadCount > 0 && (
                      <span className="ml-1.5 rounded-full bg-emerald-500 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-950">
                        {unreadCount}
                      </span>
                    )}
                  </button>

                  {notifOpen && (
                    <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-white/15 bg-[#0D1520] p-3.5 shadow-2xl">
                      <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-2">
                        <span className="text-xs font-bold text-white">
                          Bildirim Merkezi ({unreadCount} yeni)
                        </span>
                        {unreadCount > 0 && (
                          <button
                            type="button"
                            onClick={handleMarkAllNotificationsRead}
                            className="text-[11px] font-semibold text-emerald-400 hover:underline"
                          >
                            Tümünü Okundu Yap
                          </button>
                        )}
                      </div>

                      {notifications.length === 0 ? (
                        <p className="py-4 text-center text-xs text-slate-400">
                          Yeni bildiriminiz bulunmuyor.
                        </p>
                      ) : (
                        <div className="max-h-64 space-y-2 overflow-y-auto">
                          {notifications.slice(0, 8).map((n) => (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => handleMarkSingleRead(n.id)}
                              className={`block w-full rounded-xl border p-2.5 text-left text-xs transition ${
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
                    className="flex items-center gap-2 rounded-xl border border-white/10 bg-slate-900/90 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:border-emerald-400/40"
                  >
                    {currentUser.photoURL ? (
                      <img
                        src={currentUser.photoURL}
                        alt={currentUser.displayName || 'Profil'}
                        className="h-6 w-6 rounded-full object-cover"
                      />
                    ) : (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/20 text-[11px] font-bold text-emerald-300">
                        {(currentUser.displayName || currentUser.email || 'K')
                          .charAt(0)
                          .toUpperCase()}
                      </span>
                    )}
                    <span className="hidden max-w-[110px] truncate sm:inline">
                      {currentUser.displayName || 'Hesabım'}
                    </span>
                  </button>

                  {profileMenuOpen && (
                    <div className="absolute right-0 mt-2 w-56 rounded-2xl border border-white/15 bg-[#0D1520] p-2 shadow-2xl">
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
                          scrollToBlock('kisisel-merkez');
                        }}
                        className="mt-1 block w-full rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-200 hover:bg-white/5"
                      >
                        Kişisel Merkezim
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          goSection('profile');
                        }}
                        className="block w-full rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-200 hover:bg-white/5"
                      >
                        Hesap Ayarları
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setProfileMenuOpen(false);
                          await triggerLogout();
                        }}
                        className="mt-1 block w-full rounded-xl px-3 py-2 text-left text-xs font-semibold text-red-300 hover:bg-red-500/10"
                      >
                        Çıkış Yap
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => triggerAuth('login')}
                    className="rounded-xl border border-white/15 bg-slate-900/90 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-emerald-400/40"
                  >
                    Giriş Yap
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerAuth('register')}
                    className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    Kayıt Ol
                  </button>
                </div>
              )}
            </div>
          </div>

          {mobileNavOpen && (
            <div className="border-t border-white/10 bg-[#0A101A] px-4 py-3 lg:hidden">
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {navItems
                  .filter((item) => item.show)
                  .map((item) => {
                    const isActive = activeSection === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => {
                          setMobileNavOpen(false);
                          goSection(item.key);
                        }}
                        className={`rounded-xl px-3 py-2 text-left text-xs font-semibold ${
                          isActive
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
              </div>
            </div>
          )}
        </header>

        <main className="mx-auto max-w-7xl space-y-8 px-4 py-6 sm:py-8">
          {banner && (
            <div
              className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-xs font-semibold ${
                banner.type === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                  : 'border-red-500/40 bg-red-500/15 text-red-200'
              }`}
            >
              <span>{banner.text}</span>
              <button
                type="button"
                onClick={() => setBanner(null)}
                className="ml-3 text-xs opacity-75 hover:opacity-100"
              >
                ✕
              </button>
            </div>
          )}

          {/* SUPER ADMIN GÖRÜNÜMÜ (Yalnızca yetkili adminler için) */}
          {activeSection === 'admin_panel' && isSuperAdmin ? (
            <section className="space-y-5 rounded-3xl border border-emerald-400/30 bg-[#0D1520]/90 p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 text-[10px] font-extrabold text-emerald-300">
                    SUPER ADMIN PANELİ
                  </span>
                  <h2 className="mt-1 text-xl font-black text-white">
                    Üye, İşletme ve Abonman Yönetim Merkezi
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => goSection('home')}
                  className="rounded-xl border border-white/15 bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:border-emerald-400/40"
                >
                  ← Karşılamaya Dön
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSuperAdminTab('overview')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                    superAdminTab === 'overview'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-900 text-slate-300'
                  }`}
                >
                  Genel Bakış & Ayarlar
                </button>
                <button
                  type="button"
                  onClick={() => setSuperAdminTab('facilities')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                    superAdminTab === 'facilities'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-900 text-slate-300'
                  }`}
                >
                  İşletmeler & Abonman ({facilityOwnerCount})
                </button>
                <button
                  type="button"
                  onClick={() => setSuperAdminTab('users')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                    superAdminTab === 'users'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-900 text-slate-300'
                  }`}
                >
                  Üyeler ({allUsers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSuperAdminTab('payments')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                    superAdminTab === 'payments'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-900 text-slate-300'
                  }`}
                >
                  Ödeme Kayıtları
                </button>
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

              {superAdminTab === 'facilities' && (
                <div className="space-y-2 rounded-2xl border border-white/10 bg-slate-900/70 p-4">
                  <div className="text-xs font-bold text-white">Kayıtlı Tesisler</div>
                  {facilities.length === 0 ? (
                    <p className="text-xs text-slate-400">Kayıtlı tesis bulunamadı.</p>
                  ) : (
                    facilities.map((f) => (
                      <div
                        key={f.id}
                        className="flex items-center justify-between rounded-xl border border-white/5 bg-slate-950/70 px-3 py-2 text-xs"
                      >
                        <span className="font-semibold text-white">
                          {f.name} ({[f.city, f.district].filter(Boolean).join('/') || '-'})
                        </span>
                        <span className="text-emerald-300">
                          {f.subscriptionActive ? 'Abonman Aktif' : 'Standart'}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {superAdminTab === 'users' && (
                <div className="space-y-2 rounded-2xl border border-white/10 bg-slate-900/70 p-4">
                  <div className="text-xs font-bold text-white">Kayıtlı Üyeler</div>
                  {allUsers.slice(0, 30).map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center justify-between rounded-xl border border-white/5 bg-slate-950/70 px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-white">
                        {u.displayName || u.email || u.id}
                      </span>
                      <span className="text-slate-400">
                        {u.isAdmin || u.role === 'admin'
                          ? 'Admin'
                          : u.accountType === 'facility_owner' || u.role === 'facility_owner'
                          ? 'İşletme Sahibi'
                          : 'Oyuncu'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : (
            <>
              {/* KARŞILAMA ALANI */}
              <section className="rounded-3xl border border-white/10 bg-[#0D1520]/85 p-6 backdrop-blur-md sm:p-8">
                <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
                  <div className="max-w-2xl space-y-3">
                    <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-bold text-emerald-300">
                      <span>KADROKUR STADYUM LOBİSİ</span>
                    </div>

                    {currentUser ? (
                      <p className="text-xs font-semibold text-emerald-300">
                        Hoş geldin, {currentUser.displayName || currentUser.email || 'Oyuncu'} ·
                        Aktif Oda: {myRooms.length} · Randevu: {myBookings.length}
                      </p>
                    ) : (
                      <p className="text-xs font-semibold text-slate-400">
                        Sahaya çıkmaya hazır mısın? Kadronu kur, odalara katıl veya saha bul.
                      </p>
                    )}

                    <h1 className="text-3xl font-black tracking-tight text-white sm:text-4xl">
                      Futbolun Dijital Sahasına Hoş Geldin!
                    </h1>

                    <p className="text-sm leading-relaxed text-slate-300 sm:text-base">
                      Kadronu kur, arkadaşlarınla sahaya çık, turnuvalara katıl ve futbol
                      deneyimini KadroKur ile yaşa.
                    </p>

                    <div className="flex flex-wrap gap-2.5 pt-2">
                      <button
                        type="button"
                        onClick={() => scrollToBlock('hizli-mac-olustur')}
                        className="rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition hover:-translate-y-0.5 hover:bg-emerald-400"
                      >
                        1. Kadro Oluştur
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollToBlock('aktif-mac-odalari')}
                        className="rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-4 py-2.5 text-xs font-bold text-emerald-200 transition hover:-translate-y-0.5 hover:bg-emerald-500/25"
                      >
                        2. Online Maça Katıl
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollToBlock('halisaha-kesfet')}
                        className="rounded-xl border border-white/15 bg-slate-900 px-4 py-2.5 text-xs font-bold text-white transition hover:-translate-y-0.5 hover:border-emerald-400/40"
                      >
                        3. Halı Saha Bul
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollToBlock('turnuva-merkezi')}
                        className="rounded-xl border border-white/15 bg-slate-900 px-4 py-2.5 text-xs font-bold text-white transition hover:-translate-y-0.5 hover:border-emerald-400/40"
                      >
                        4. Turnuvaları Keşfet
                      </button>
                    </div>
                  </div>

                  <div className="w-full rounded-2xl border border-white/10 bg-[#090F18]/95 p-4 lg:w-80">
                    {currentUser ? (
                      <div className="space-y-3">
                        <div className="flex items-center gap-3">
                          {currentUser.photoURL ? (
                            <img
                              src={currentUser.photoURL}
                              alt={currentUser.displayName || 'Kullanıcı'}
                              className="h-12 w-12 rounded-2xl border border-emerald-400/30 object-cover"
                            />
                          ) : (
                            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-400/30 bg-emerald-500/15 text-base font-black text-emerald-300">
                              {(currentUser.displayName || currentUser.email || 'K')
                                .charAt(0)
                                .toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="truncate text-sm font-bold text-white">
                              {currentUser.displayName || 'Oyuncu Profili'}
                            </div>
                            <div className="truncate text-xs text-slate-400">
                              {currentUser.email || 'Aktif Oturum'}
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div className="rounded-xl bg-slate-900/90 p-2.5">
                            <div className="text-[10px] text-slate-400">Açık Odalar</div>
                            <div className="mt-0.5 text-base font-extrabold text-emerald-400">
                              {openRooms.length}
                            </div>
                          </div>
                          <div className="rounded-xl bg-slate-900/90 p-2.5">
                            <div className="text-[10px] text-slate-400">Randevularım</div>
                            <div className="mt-0.5 text-base font-extrabold text-white">
                              {myBookings.length}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => goSection('rooms')}
                          className="w-full rounded-xl bg-white/10 px-3 py-2 text-xs font-bold text-white transition hover:bg-white/15"
                        >
                          Odalar Ekranına Geç →
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3 text-center">
                        <div className="text-sm font-bold text-white">Hesabınla Sahaya Çık</div>
                        <p className="text-xs text-slate-400">
                          Kendi odalarını kurmak, randevu almak, turnuvalara katılmak ve kart
                          tasarlamak için giriş yap veya kayıt ol.
                        </p>
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => triggerAuth('login')}
                            className="rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:border-emerald-400/40"
                          >
                            Giriş Yap
                          </button>
                          <button
                            type="button"
                            onClick={() => triggerAuth('register')}
                            className="rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                          >
                            Kayıt Ol
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </section>

              {/* CANLI PLATFORM İSTATİSTİKLERİ */}
              <section
                aria-label="Canlı platform istatistikleri"
                className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
              >
                <div className="rounded-2xl border border-white/10 bg-[#0D1520]/85 p-4 transition hover:-translate-y-0.5 hover:border-emerald-400/30">
                  <div className="text-xs text-slate-400">Kayıtlı Oyuncular</div>
                  <div className="mt-1.5 text-2xl font-black text-white sm:text-3xl">
                    {allUsers.length}
                  </div>
                  <div className="mt-1 text-[11px] text-emerald-400">Firestore canlı veri</div>
                </div>

                <div className="rounded-2xl border border-white/10 bg-[#0D1520]/85 p-4 transition hover:-translate-y-0.5 hover:border-emerald-400/30">
                  <div className="text-xs text-slate-400">Açık Maç Odaları</div>
                  <div className="mt-1.5 text-2xl font-black text-emerald-400 sm:text-3xl">
                    {loadingRooms ? '...' : openRooms.length}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-400">Canlı oda listesi</div>
                </div>

                <div className="rounded-2xl border border-white/10 bg-[#0D1520]/85 p-4 transition hover:-translate-y-0.5 hover:border-emerald-400/30">
                  <div className="text-xs text-slate-400">Aktif Turnuvalar</div>
                  <div className="mt-1.5 text-2xl font-black text-white sm:text-3xl">
                    {loadingTournaments ? '...' : activeTournaments.length}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-400">Devam eden & yaklaşan</div>
                </div>

                <div className="rounded-2xl border border-white/10 bg-[#0D1520]/85 p-4 transition hover:-translate-y-0.5 hover:border-emerald-400/30">
                  <div className="text-xs text-slate-400">Yayındaki Halı Sahalar</div>
                  <div className="mt-1.5 text-2xl font-black text-emerald-400 sm:text-3xl">
                    {loadingFacilities ? '...' : publishedFacilities.length}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-400">Aktif tesisler</div>
                </div>
              </section>

              {/* AKTİF MAÇ ODALARI & HIZLI MAÇ OLUŞTURMA */}
              <div className="grid gap-6 lg:grid-cols-12">
                <section
                  id="aktif-mac-odalari"
                  className="space-y-4 rounded-3xl border border-white/10 bg-[#0D1520]/85 p-5 lg:col-span-7"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-lg font-extrabold text-white">Aktif Maç Odaları</h2>
                      <p className="text-xs text-slate-400">
                        Açık odalara katıl veya kendi maç odanı hemen başlat.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => scrollToBlock('hizli-mac-olustur')}
                      className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                    >
                      Oda Oluştur
                    </button>
                  </div>

                  {loadingRooms ? (
                    <div className="rounded-2xl border border-white/5 bg-slate-900/60 p-6 text-center text-xs text-slate-400">
                      Açık maç odaları yükleniyor...
                    </div>
                  ) : openRooms.length === 0 ? (
                    <div className="space-y-2 rounded-2xl border border-white/10 bg-slate-900/60 p-6 text-center">
                      <div className="text-sm font-bold text-white">
                        Şu anda açık maç odası bulunmuyor
                      </div>
                      <p className="text-xs text-slate-400">
                        Sağdaki panelden ilk 7v7 maç odasını sen oluşturabilirsin.
                      </p>
                    </div>
                  ) : (
                    <div className="flex gap-3 overflow-x-auto pb-2 lg:grid lg:grid-cols-2 lg:overflow-visible">
                      {openRooms.slice(0, 6).map((room) => {
                        const current = getRoomPlayerCount(room);
                        const max = getRoomMaxPlayers(room);
                        const missing = Math.max(0, max - current);
                        const isFull = current >= max;
                        const titleText = room.title || room.name || '7v7 Maç Odası';
                        const creatorText =
                          room.creatorName || room.hostName || 'KadroKur Üyesi';

                        return (
                          <div
                            key={room.id}
                            className="flex min-w-[270px] flex-col justify-between rounded-2xl border border-white/10 bg-slate-900/80 p-4 transition hover:-translate-y-0.5 hover:border-emerald-400/35 lg:min-w-0"
                          >
                            <div className="space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <h3 className="line-clamp-1 text-sm font-bold text-white">
                                  {titleText}
                                </h3>
                                <span
                                  className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                    isFull
                                      ? 'bg-red-500/20 text-red-300'
                                      : 'bg-emerald-500/20 text-emerald-300'
                                  }`}
                                >
                                  {isFull ? 'Katılıma Kapalı' : 'Açık'}
                                </span>
                              </div>

                              <div className="text-xs text-slate-400">
                                Kurucu:{' '}
                                <span className="text-slate-200">{creatorText}</span>
                              </div>

                              <div className="flex flex-wrap gap-1.5 text-[11px]">
                                <span className="rounded-lg bg-slate-950 px-2 py-1 font-semibold text-emerald-300">
                                  {room.format || '7v7'}
                                </span>
                                <span className="rounded-lg bg-slate-950 px-2 py-1 text-slate-300">
                                  {current}/{max} Oyuncu
                                </span>
                                <span className="rounded-lg bg-slate-950 px-2 py-1 text-amber-300">
                                  {missing} Eksik
                                </span>
                              </div>
                            </div>

                            <button
                              type="button"
                              disabled={isFull}
                              onClick={() => {
                                if (!currentUser) return triggerAuth('login');
                                if (onJoinRoom) onJoinRoom(room.id);
                                else goSection('rooms');
                              }}
                              className={`mt-3 w-full rounded-xl py-2 text-xs font-bold transition ${
                                isFull
                                  ? 'cursor-not-allowed bg-slate-800 text-slate-500'
                                  : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                              }`}
                            >
                              {isFull ? 'Oda Dolu' : 'Odaya Katıl'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* HIZLI MAÇ OLUŞTURMA */}
                <section
                  id="hizli-mac-olustur"
                  className="rounded-3xl border border-white/10 bg-[#0D1520]/85 p-5 lg:col-span-5"
                >
                  <h2 className="text-lg font-extrabold text-white">Hızlı Maç Oluştur</h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    7v7 maç yapısını koruyarak anında oda aç ve davet bağlantısı oluştur.
                  </p>

                  <form onSubmit={handleQuickCreateRoom} className="mt-4 space-y-3">
                    <div>
                      <label className="mb-1 block text-xs text-slate-400">Oda Adı</label>
                      <input
                        type="text"
                        value={roomTitle}
                        onChange={(e) => setRoomTitle(e.target.value)}
                        placeholder="Örn: Akşam 21:00 Kadıköy 7v7 Maç"
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-500"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-xs text-slate-400">
                          Maç Formatı
                        </label>
                        <select
                          value={roomFormat}
                          onChange={(e) =>
                            handleFormatChange(e.target.value as '7v7' | '8v8' | '6v6')
                          }
                          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
                        >
                          <option value="7v7">7v7 (Standart)</option>
                          <option value="8v8">8v8</option>
                          <option value="6v6">6v6</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs text-slate-400">
                          Oyuncu Sayısı
                        </label>
                        <input
                          type="number"
                          min={4}
                          max={22}
                          value={roomMaxPlayers}
                          onChange={(e) => setRoomMaxPlayers(Number(e.target.value))}
                          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs text-slate-400">
                        Oda Gizlilik Ayarı
                      </label>
                      <select
                        value={roomPrivacy}
                        onChange={(e) =>
                          setRoomPrivacy(e.target.value as 'public' | 'private')
                        }
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
                      >
                        <option value="public">Herkese Açık Oda</option>
                        <option value="private">Davet Bağlantısına Özel</option>
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs text-slate-400">
                        Davet Bağlantısı
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          readOnly
                          value={inviteLink || `${window.location.origin}/?room=yeni-oda`}
                          className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-300"
                        />
                        {inviteLink && (
                          <button
                            type="button"
                            onClick={() => navigator.clipboard?.writeText(inviteLink)}
                            className="shrink-0 rounded-xl bg-slate-800 px-3 py-2 text-xs font-bold text-emerald-300 hover:bg-slate-700"
                          >
                            Kopyala
                          </button>
                        )}
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={creatingRoom}
                      className="w-full rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
                    >
                      {creatingRoom ? 'Oda Kuruluyor...' : 'Maç Odası Oluştur ve Git'}
                    </button>
                  </form>
                </section>
              </div>

              {/* HALI SAHA KEŞFET */}
              <section
                id="halisaha-kesfet"
                className="space-y-4 rounded-3xl border border-white/10 bg-[#0D1520]/85 p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-extrabold text-white">Halı Saha Keşfet</h2>
                    <p className="text-xs text-slate-400">
                      Yayındaki halı sahaları filtrele, saatlik ücreti ve uygun saatleri gör.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => goSection('booking')}
                    className="rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3.5 py-2 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25"
                  >
                    Randevu Ekranı →
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  <input
                    type="text"
                    value={facilitySearch}
                    onChange={(e) => setFacilitySearch(e.target.value)}
                    placeholder="Saha adı veya ilçe ara..."
                    className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-400"
                  />

                  <select
                    value={selectedCity}
                    onChange={(e) => {
                      setSelectedCity(e.target.value);
                      setSelectedDistrict('ALL');
                    }}
                    aria-label="Şehir filtresi"
                    className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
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
                    aria-label="İlçe filtresi"
                    className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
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
                    aria-label="Format filtresi"
                    className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                  >
                    <option value="ALL">Tüm Formatlar</option>
                    <option value="7v7">7v7</option>
                    <option value="8v8">8v8</option>
                    <option value="6v6">6v6</option>
                  </select>
                </div>

                {loadingFacilities ? (
                  <div className="rounded-2xl border border-white/5 bg-slate-900/60 p-6 text-center text-xs text-slate-400">
                    Halı sahalar yükleniyor...
                  </div>
                ) : filteredFacilities.length === 0 ? (
                  <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-6 text-center text-xs text-slate-400">
                    Filtrelere uygun yayında halı saha bulunamadı.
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
                            else goSection('booking');
                          }}
                          className="cursor-pointer overflow-hidden rounded-2xl border border-white/10 bg-slate-900/80 transition hover:-translate-y-0.5 hover:border-emerald-400/40"
                        >
                          {photo ? (
                            <img
                              src={photo}
                              alt={fac.name}
                              className="h-36 w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-28 w-full items-center justify-center bg-gradient-to-r from-emerald-950/70 to-slate-900 text-xs font-bold text-emerald-300">
                              {fac.pitchFormat || '7v7'} Saha · {openH}:00 - {closeH}:00
                            </div>
                          )}

                          <div className="space-y-2 p-4">
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="text-sm font-bold text-white">{fac.name}</h3>
                              <span className="shrink-0 rounded-lg bg-emerald-500/15 px-2 py-0.5 text-xs font-extrabold text-emerald-300">
                                {Number(fac.hourlyPrice || 0).toLocaleString('tr-TR')} TL/sa
                              </span>
                            </div>

                            <div className="text-xs text-slate-400">
                              {[fac.city, fac.district].filter(Boolean).join(' / ') ||
                                'Konum belirtilmedi'}
                            </div>

                            <div className="flex items-center justify-between pt-1 text-[11px] text-slate-300">
                              <span>Format: {fac.pitchFormat || '7v7'}</span>
                              <span>
                                Saatler: {openH}:00 - {closeH}:00
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* TURNUVA MERKEZİ & FC27 KART STÜDYOSU */}
              <div className="grid gap-6 lg:grid-cols-12">
                <section
                  id="turnuva-merkezi"
                  className="space-y-4 rounded-3xl border border-white/10 bg-[#0D1520]/85 p-5 lg:col-span-7"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-lg font-extrabold text-white">Turnuva Merkezi</h2>
                      <p className="text-xs text-slate-400">
                        Devam eden ve yaklaşan turnuvalara göz at, kadronla yerini al.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => goSection('tournaments')}
                      className="text-xs font-bold text-emerald-400 hover:underline"
                    >
                      Tüm Turnuvalar →
                    </button>
                  </div>

                  {loadingTournaments ? (
                    <div className="rounded-2xl border border-white/5 bg-slate-900/60 p-6 text-center text-xs text-slate-400">
                      Turnuvalar yükleniyor...
                    </div>
                  ) : activeTournaments.length === 0 ? (
                    <div className="space-y-1.5 rounded-2xl border border-white/10 bg-slate-900/60 p-6 text-center">
                      <div className="text-sm font-bold text-white">
                        Şu anda aktif veya yaklaşan turnuva bulunmuyor
                      </div>
                      <p className="text-xs text-slate-400">
                        Yeni turnuvalar açıldığında bu alanda listelenecek.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {activeTournaments.slice(0, 4).map((t) => {
                        const count =
                          typeof t.participantsCount === 'number'
                            ? t.participantsCount
                            : Array.isArray(t.participants)
                            ? t.participants.length
                            : 0;
                        const isJoined = currentUser?.uid
                          ? Array.isArray(t.registeredUids) &&
                            t.registeredUids.includes(currentUser.uid)
                          : false;

                        return (
                          <div
                            key={t.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-900/80 p-3.5"
                          >
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-white">
                                  {t.title || t.name || 'KadroKur Turnuvası'}
                                </span>
                                <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                                  {t.status === 'ongoing' || t.status === 'active'
                                    ? 'Devam Ediyor'
                                    : 'Yaklaşıyor'}
                                </span>
                                <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                                  {isJoined ? 'Kayıtlı' : 'Kayıt Açık'}
                                </span>
                              </div>
                              <div className="mt-1 text-xs text-slate-400">
                                Format: {t.format || '7v7'} · Katılımcı: {count}
                                {t.maxParticipants ? `/${t.maxParticipants}` : ''}
                                {t.startDate ? ` · Tarih: ${t.startDate}` : ''}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                if (!currentUser) return triggerAuth('login');
                                if (onJoinTournament) onJoinTournament(t.id);
                                else goSection('tournaments');
                              }}
                              className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                            >
                              {isJoined ? 'Turnuvaya Git' : 'Turnuvaya Katıl'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* FC27 KART STÜDYOSU */}
                <section className="flex flex-col justify-between rounded-3xl border border-emerald-400/25 bg-gradient-to-br from-[#0F1E2E] via-[#0D1520] to-[#081312] p-5 lg:col-span-5">
                  <div className="space-y-2.5">
                    <span className="inline-block rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-extrabold tracking-wider text-emerald-300">
                      FC27 KART STÜDYOSU
                    </span>
                    <h2 className="text-xl font-black text-white">
                      Oyuncu Kartını Tasarla & Paylaş
                    </h2>
                    <p className="text-xs leading-relaxed text-slate-300">
                      Kendi rating, pozisyon ve istatistiklerinle FC27 tarzı oyuncu kartı
                      oluştur, mevcut kartlarını incele veya tasarımına devam et.
                    </p>
                  </div>

                  <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (onOpenCardStudio) onOpenCardStudio('create');
                        else goSection('cards');
                      }}
                      className="rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 transition hover:bg-emerald-400"
                    >
                      FC27 Oyuncu Kartı Oluştur
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (onOpenCardStudio) onOpenCardStudio('gallery');
                        else goSection('cards');
                      }}
                      className="rounded-xl border border-white/15 bg-slate-900/90 px-4 py-2.5 text-xs font-bold text-white transition hover:border-emerald-400/40"
                    >
                      Mevcut Kartlarımı Görüntüle ({currentUser ? myCards.length : 0})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (onOpenCardStudio) onOpenCardStudio('continue');
                        else goSection('cards');
                      }}
                      className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/20"
                    >
                      Kart Tasarımına Devam Et
                    </button>
                  </div>
                </section>
              </div>

              {/* KİŞİSEL KULLANICI MERKEZİ */}
              <section
                id="kisisel-merkez"
                className="space-y-4 rounded-3xl border border-white/10 bg-[#0D1520]/85 p-5"
              >
                <div>
                  <h2 className="text-lg font-extrabold text-white">
                    Kişisel Kullanıcı Merkezi
                  </h2>
                  <p className="text-xs text-slate-400">
                    Yalnızca senin hesabına ait son maç odaları, randevular, turnuvalar ve
                    oyuncu kartları.
                  </p>
                </div>

                {!currentUser ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-900/70 p-4">
                    <div className="text-xs text-slate-300">
                      Kişisel geçmişini görmek için hesabına giriş yapmalısın.
                    </div>
                    <button
                      type="button"
                      onClick={() => triggerAuth('login')}
                      className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                    >
                      Giriş Yap
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-2xl border border-white/10 bg-slate-900/75 p-4">
                      <div className="text-xs font-bold text-emerald-300">
                        Son Maç Odalarım ({myRooms.length})
                      </div>
                      {myRooms.length === 0 ? (
                        <p className="mt-2 text-xs text-slate-400">
                          Henüz açtığın maç odası bulunmuyor.
                        </p>
                      ) : (
                        <ul className="mt-2 space-y-1.5 text-xs">
                          {myRooms.slice(0, 3).map((r) => (
                            <li key={r.id} className="truncate text-slate-200">
                              • {r.title || r.name || 'Maç Odası'} ({r.format || '7v7'})
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded-2xl border border-white/10 bg-slate-900/75 p-4">
                      <div className="text-xs font-bold text-emerald-300">
                        Son Randevularım ({myBookings.length})
                      </div>
                      {myBookings.length === 0 ? (
                        <p className="mt-2 text-xs text-slate-400">
                          Henüz halı saha randevun bulunmuyor.
                        </p>
                      ) : (
                        <ul className="mt-2 space-y-1.5 text-xs">
                          {myBookings.slice(0, 3).map((b) => (
                            <li key={b.id} className="truncate text-slate-200">
                              • {b.facilityName} · {b.date} {b.timeSlot}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded-2xl border border-white/10 bg-slate-900/75 p-4">
                      <div className="text-xs font-bold text-emerald-300">
                        Katıldığım Turnuvalar ({myTournaments.length})
                      </div>
                      {myTournaments.length === 0 ? (
                        <p className="mt-2 text-xs text-slate-400">
                          Henüz kayıtlı olduğun bir turnuva yok.
                        </p>
                      ) : (
                        <ul className="mt-2 space-y-1.5 text-xs">
                          {myTournaments.slice(0, 3).map((t) => (
                            <li key={t.id} className="truncate text-slate-200">
                              • {t.title || t.name || 'Turnuva'}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded-2xl border border-white/10 bg-slate-900/75 p-4">
                      <div className="text-xs font-bold text-emerald-300">
                        Oyuncu Kartlarım ({myCards.length})
                      </div>
                      {myCards.length === 0 ? (
                        <p className="mt-2 text-xs text-slate-400">
                          Henüz kayıtlı oyuncu kartın yok.
                        </p>
                      ) : (
                        <ul className="mt-2 space-y-1.5 text-xs">
                          {myCards.slice(0, 3).map((c) => (
                            <li key={c.id} className="truncate text-slate-200">
                              • {c.playerName || c.name || 'FC27 Kart'}
                              {c.rating ? ` (${c.rating})` : ''}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  );
};

export default HalisahaRandevuView;
