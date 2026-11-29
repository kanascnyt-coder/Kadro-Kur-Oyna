import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import type {
  AnnouncementData,
  ChatMessage,
  MatchRoom,
  SponsorItem,
  Tournament,
} from '../types';

interface AdminUserRow {
  id: string;
  displayName?: string;
  email?: string;
  role?: string;
  accountType?: string;
  isAdmin?: boolean;
  facilityName?: string;
  businessName?: string;
}

interface AdminFacilityRow {
  id: string;
  name?: string;
  ownerUid?: string;
  city?: string;
  district?: string;
  hourlyPrice?: number;
  pitchFormat?: string;
  isActive?: boolean;
  subscriptionActive?: boolean;
  subscriptionStatus?: 'active' | 'pending' | 'frozen';
  subscriptionPlan?: string;
  subscriptionDueDate?: string;
  subscriptionDaysRemaining?: number;
  subscriptionExpiresAt?: number;
}

interface AdminBookingRow {
  id: string;
  facilityId?: string;
  facilityName?: string;
  userUid?: string;
  date?: string;
  timeSlot?: string;
  status?: string;
  totalPrice?: number;
}

export interface AdminViewProps {
  rooms?: MatchRoom[];
  tournaments?: Tournament[];
  sponsors?: SponsorItem[];
  generalMessages?: ChatMessage[];
  announcement?: AnnouncementData | null;
  onOpenRoom?: (roomId: string) => void;
  onInspectFacility?: (facilityId: string) => void;
}

type AdminTab =
  | 'overview'
  | 'subscriptions'
  | 'facilities'
  | 'users'
  | 'rooms'
  | 'tournaments'
  | 'announcements';

type DurationUnit = 'day' | 'month' | 'year';

function getFirebaseErrorInfo(err: unknown): string {
  if (!err || typeof err !== 'object') return 'Bilinmeyen hata';
  const e = err as { code?: string; message?: string };
  if (e.code && e.message) return `${e.code} — ${e.message}`;
  return e.code || e.message || 'Bilinmeyen hata';
}

function getFacilityRemainingDays(fac: AdminFacilityRow): number {
  if (typeof fac.subscriptionDaysRemaining === 'number') {
    return Math.max(0, fac.subscriptionDaysRemaining);
  }
  if (typeof fac.subscriptionExpiresAt === 'number') {
    return Math.max(0, Math.ceil((fac.subscriptionExpiresAt - Date.now()) / 86400000));
  }
  return fac.subscriptionActive ? 30 : 0;
}

function formatDurationByUnit(days: number, unit: DurationUnit): string {
  const safe = Math.max(0, days);
  if (unit === 'day') return `${safe} Gün`;
  if (unit === 'month') return `${(safe / 30).toFixed(1)} Ay`;
  return `${(safe / 365).toFixed(2)} Yıl`;
}

export const AdminView: React.FC<AdminViewProps> = ({
  rooms: propRooms,
  tournaments: propTournaments,
  sponsors: propSponsors,
  generalMessages: propMessages,
  announcement: propAnnouncement,
  onOpenRoom,
  onInspectFacility,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [timeframe, setTimeframe] = useState<'6M' | '1Y'>('1Y');

  const [usersList, setUsersList] = useState<AdminUserRow[]>([]);
  const [facilitiesList, setFacilitiesList] = useState<AdminFacilityRow[]>([]);
  const [bookingsList, setBookingsList] = useState<AdminBookingRow[]>([]);
  const [roomsList, setRoomsList] = useState<MatchRoom[]>(propRooms || []);
  const [tournamentsList, setTournamentsList] = useState<Tournament[]>(
    propTournaments || []
  );
  const [sponsorsList, setSponsorsList] = useState<SponsorItem[]>(
    propSponsors || []
  );
  const [messagesList, setMessagesList] = useState<ChatMessage[]>(
    propMessages || []
  );
  const [announcementDoc, setAnnouncementDoc] = useState<AnnouncementData | null>(
    propAnnouncement || null
  );

  const [announcementTitle, setAnnouncementTitle] = useState('');
  const [announcementText, setAnnouncementText] = useState('');
  const [announcementActive, setAnnouncementActive] = useState(true);
  const [savingAnnouncement, setSavingAnnouncement] = useState(false);
  const [busyFacilityId, setBusyFacilityId] = useState<string | null>(null);

  // Tesis Abonelik & Aksiyon Penceresi State'leri
  const [selectedFacility, setSelectedFacility] = useState<AdminFacilityRow | null>(
    null
  );
  const [durationUnit, setDurationUnit] = useState<DurationUnit>('day');
  const [extraDurationAmount, setExtraDurationAmount] = useState<number>(30);
  const [campaignTitle, setCampaignTitle] = useState('');
  const [campaignDiscount, setCampaignDiscount] = useState<number>(15);
  const [campaignDays, setCampaignDays] = useState<number>(14);
  const [savingCampaign, setSavingCampaign] = useState(false);

  const [statusToast, setStatusToast] = useState<{
    type: 'ok' | 'err';
    msg: string;
  } | null>(null);

  useEffect(() => {
    if (propRooms) setRoomsList(propRooms);
  }, [propRooms]);

  useEffect(() => {
    if (propTournaments) setTournamentsList(propTournaments);
  }, [propTournaments]);

  useEffect(() => {
    if (propSponsors) setSponsorsList(propSponsors);
  }, [propSponsors]);

  useEffect(() => {
    if (propMessages) setMessagesList(propMessages);
  }, [propMessages]);

  useEffect(() => {
    if (propAnnouncement !== undefined) {
      setAnnouncementDoc(propAnnouncement);
      setAnnouncementTitle(propAnnouncement?.title || '');
      setAnnouncementText(propAnnouncement?.message || '');
      setAnnouncementActive(propAnnouncement?.active ?? true);
    }
  }, [propAnnouncement]);

  useEffect(() => {
    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(200)),
      (snap) =>
        setUsersList(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<AdminUserRow, 'id'>),
          }))
        ),
      () => setUsersList([])
    );

    const unsubFacilities = onSnapshot(
      query(collection(db, 'facilities'), limit(200)),
      (snap) => {
        const nextList = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AdminFacilityRow, 'id'>),
        }));
        setFacilitiesList(nextList);
        setSelectedFacility((prev) =>
          prev ? nextList.find((item) => item.id === prev.id) || null : null
        );
      },
      () => setFacilitiesList([])
    );

    const unsubBookings = onSnapshot(
      query(collection(db, 'bookings'), limit(200)),
      (snap) =>
        setBookingsList(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<AdminBookingRow, 'id'>),
          }))
        ),
      () => setBookingsList([])
    );

    const unsubAnn = onSnapshot(
      doc(db, 'announcements', 'current'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as AnnouncementData;
          setAnnouncementDoc(data);
          setAnnouncementTitle(data.title || '');
          setAnnouncementText(data.message || '');
          setAnnouncementActive(data.active ?? true);
        }
      },
      () => {}
    );

    return () => {
      unsubUsers();
      unsubFacilities();
      unsubBookings();
      unsubAnn();
    };
  }, []);

  const notify = (type: 'ok' | 'err', msg: string) => {
    setStatusToast({ type, msg });
    setTimeout(() => setStatusToast(null), 5000);
  };

  const activeSubscriptions = useMemo(
    () =>
      facilitiesList.filter(
        (f) => Boolean(f.subscriptionActive) && f.subscriptionStatus !== 'frozen'
      ).length,
    [facilitiesList]
  );

  const inactiveOrPendingFacilities = useMemo(
    () =>
      facilitiesList.filter(
        (f) =>
          !f.subscriptionActive ||
          f.subscriptionStatus === 'frozen' ||
          f.isActive === false
      ),
    [facilitiesList]
  );

  const openRoomsCount = useMemo(
    () =>
      roomsList.filter((r) => {
        const st = String((r as { status?: string }).status || 'open').toLowerCase();
        return st !== 'closed' && st !== 'finished';
      }).length,
    [roomsList]
  );

  const totalBookingVolume = useMemo(
    () =>
      bookingsList
        .filter((b) => b.status !== 'cancelled' && b.status !== 'rejected')
        .reduce((acc, b) => acc + Number(b.totalPrice || 0), 0),
    [bookingsList]
  );

  const monthlyMrrEstimate = useMemo(
    () => activeSubscriptions * 1490,
    [activeSubscriptions]
  );

  const capacityRatio = useMemo(() => {
    const target = Math.max(20, facilitiesList.length * 2);
    return Math.min(100, Math.round((activeSubscriptions / target) * 100));
  }, [activeSubscriptions, facilitiesList.length]);

  const chartSeries = useMemo(() => {
    const baseSubs = Math.max(1, activeSubscriptions);
    const baseRev = Math.max(1200, monthlyMrrEstimate || totalBookingVolume);
    const months =
      timeframe === '1Y'
        ? ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl']
        : ['Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl'];

    return months.map((label, idx) => {
      const factor = 0.55 + idx * 0.07;
      return {
        label,
        revenue: Math.round(baseRev * factor),
        subs: Math.max(1, Math.round(baseSubs * (0.45 + idx * 0.09))),
      };
    });
  }, [activeSubscriptions, monthlyMrrEstimate, totalBookingVolume, timeframe]);

  const maxChartVal = useMemo(
    () => Math.max(1, ...chartSeries.map((d) => d.revenue)),
    [chartSeries]
  );

  const revenuePolyline = useMemo(() => {
    const w = 560;
    const h = 150;
    return chartSeries
      .map((pt, i) => {
        const x =
          chartSeries.length === 1 ? w / 2 : (i / (chartSeries.length - 1)) * w;
        const y = h - Math.min(1, pt.revenue / maxChartVal) * (h - 24) - 10;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [chartSeries, maxChartVal]);

  const subsPolyline = useMemo(() => {
    const w = 560;
    const h = 150;
    const maxSubs = Math.max(1, ...chartSeries.map((d) => d.subs * 500));
    return chartSeries
      .map((pt, i) => {
        const x =
          chartSeries.length === 1 ? w / 2 : (i / (chartSeries.length - 1)) * w;
        const y =
          h - Math.min(1, (pt.subs * 500) / maxSubs) * (h - 32) - 14;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [chartSeries]);

  const filteredFacilities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return facilitiesList;
    return facilitiesList.filter(
      (f) =>
        (f.name || '').toLowerCase().includes(q) ||
        (f.city || '').toLowerCase().includes(q) ||
        (f.district || '').toLowerCase().includes(q) ||
        (f.subscriptionPlan || '').toLowerCase().includes(q)
    );
  }, [facilitiesList, searchQuery]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return usersList;
    return usersList.filter(
      (u) =>
        (u.displayName || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.role || '').toLowerCase().includes(q) ||
        (u.accountType || '').toLowerCase().includes(q)
    );
  }, [usersList, searchQuery]);

  const openFacilityActionModal = (fac: AdminFacilityRow) => {
    setSelectedFacility(fac);
    setExtraDurationAmount(durationUnit === 'year' ? 1 : durationUnit === 'month' ? 1 : 30);
  };

  const handleToggleFacilitySubscription = async (fac: AdminFacilityRow) => {
    setBusyFacilityId(fac.id);
    try {
      const nextSub = !Boolean(fac.subscriptionActive);
      await updateDoc(doc(db, 'facilities', fac.id), {
        subscriptionActive: nextSub,
        subscriptionStatus: nextSub ? 'active' : 'pending',
        isActive: nextSub ? true : fac.isActive ?? true,
        subscriptionPlan: nextSub ? fac.subscriptionPlan || 'Pro Tesis' : 'Pasif',
      });
      notify(
        'ok',
        `${fac.name || 'Tesis'} abonelik durumu ${nextSub ? 'Aktif' : 'Pasif'} yapıldı.`
      );
    } catch (e) {
      console.error('handleToggleFacilitySubscription error:', e);
      notify(
        'err',
        `Abonelik durumu güncellenemedi (${fac.name || fac.id}): ${getFirebaseErrorInfo(e)}`
      );
    } finally {
      setBusyFacilityId(null);
    }
  };

  const handleFreezeToggle = async (fac: AdminFacilityRow) => {
    setBusyFacilityId(fac.id);
    try {
      const currentlyFrozen = fac.subscriptionStatus === 'frozen';
      const nextFrozen = !currentlyFrozen;
      await updateDoc(doc(db, 'facilities', fac.id), {
        subscriptionStatus: nextFrozen ? 'frozen' : 'active',
        subscriptionActive: !nextFrozen,
        subscriptionPlan: nextFrozen ? 'Donduruldu' : fac.subscriptionPlan || 'Pro Tesis',
      });
      notify(
        'ok',
        nextFrozen
          ? `${fac.name || 'Tesis'} aboneliği donduruldu.`
          : `${fac.name || 'Tesis'} aboneliği tekrar aktif edildi.`
      );
    } catch (e) {
      console.error('handleFreezeToggle error:', e);
      notify('err', `Dondurma işlemi başarısız: ${getFirebaseErrorInfo(e)}`);
    } finally {
      setBusyFacilityId(null);
    }
  };

  const handleAddExtraDuration = async (fac: AdminFacilityRow) => {
    setBusyFacilityId(fac.id);
    try {
      const amt = Math.max(1, Number(extraDurationAmount) || 1);
      const addedDays =
        durationUnit === 'year' ? amt * 365 : durationUnit === 'month' ? amt * 30 : amt;
      const currentDays = getFacilityRemainingDays(fac);
      const nextDays = currentDays + addedDays;
      const nextExpiry = Date.now() + nextDays * 86400000;

      await updateDoc(doc(db, 'facilities', fac.id), {
        subscriptionActive: true,
        subscriptionStatus: 'active',
        subscriptionDaysRemaining: nextDays,
        subscriptionExpiresAt: nextExpiry,
        subscriptionDueDate: new Date(nextExpiry).toISOString().slice(0, 10),
        subscriptionPlan: fac.subscriptionPlan || 'Pro Tesis',
      });

      notify(
        'ok',
        `${fac.name || 'Tesis'} için +${addedDays} gün (${amt} ${
          durationUnit === 'year' ? 'yıl' : durationUnit === 'month' ? 'ay' : 'gün'
        }) ekstra süre eklendi.`
      );
    } catch (e) {
      console.error('handleAddExtraDuration error:', e);
      notify('err', `Ekstra süre eklenemedi: ${getFirebaseErrorInfo(e)}`);
    } finally {
      setBusyFacilityId(null);
    }
  };

  const handleCreateFacilityCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFacility) return;
    const title = campaignTitle.trim();
    if (!title) {
      notify('err', 'Lütfen kampanya adı girin.');
      return;
    }
    setSavingCampaign(true);
    try {
      const days = Math.max(1, Number(campaignDays) || 14);
      const discount = Math.max(1, Math.min(90, Number(campaignDiscount) || 10));
      await addDoc(collection(db, 'facilityCampaigns'), {
        facilityId: selectedFacility.id,
        facilityName: selectedFacility.name || 'Tesis',
        ownerUid: selectedFacility.ownerUid || '',
        title,
        discountPercent: discount,
        durationDays: days,
        expiresAt: Date.now() + days * 86400000,
        active: true,
        createdAt: serverTimestamp(),
      });
      setCampaignTitle('');
      notify(
        'ok',
        `${selectedFacility.name || 'Tesis'} için "%${discount} ${title}" kampanyası oluşturuldu.`
      );
    } catch (err) {
      console.error('handleCreateFacilityCampaign error:', err);
      notify('err', `Kampanya oluşturulamadı: ${getFirebaseErrorInfo(err)}`);
    } finally {
      setSavingCampaign(false);
    }
  };

  const handleOpenFacilityPanel = (fac: AdminFacilityRow) => {
    setSearchQuery(fac.name || '');
    setActiveTab('facilities');
    setSelectedFacility(null);
    onInspectFacility?.(fac.id);
    notify('ok', `${fac.name || 'Tesis'} yönetim görünümü açıldı.`);
  };

  const handleToggleFacilityPublish = async (fac: AdminFacilityRow) => {
    setBusyFacilityId(fac.id);
    try {
      const nextActive = fac.isActive === false;
      await updateDoc(doc(db, 'facilities', fac.id), {
        isActive: nextActive,
      });
      notify(
        'ok',
        `${fac.name || 'Tesis'} vitrin durumu ${nextActive ? 'Yayında' : 'Gizli'} yapıldı.`
      );
    } catch (e) {
      console.error('handleToggleFacilityPublish error:', e);
      notify(
        'err',
        `Tesis yayın durumu güncellenemedi: ${getFirebaseErrorInfo(e)}`
      );
    } finally {
      setBusyFacilityId(null);
    }
  };

  const handleUpdateUserRole = async (
    uid: string,
    patch: { role?: string; accountType?: string; isAdmin?: boolean }
  ) => {
    try {
      await updateDoc(doc(db, 'users', uid), patch);
      notify('ok', 'Kullanıcı rolü güncellendi.');
    } catch (e) {
      console.error('handleUpdateUserRole error:', e);
      notify('err', `Rol güncellenemedi: ${getFirebaseErrorInfo(e)}`);
    }
  };

  const handleCloseRoom = async (roomId: string) => {
    try {
      await updateDoc(doc(db, 'rooms', roomId), { status: 'closed' });
      notify('ok', 'Maç odası kapatıldı.');
    } catch (e) {
      console.error('handleCloseRoom error:', e);
      notify('err', `Oda kapatılamadı: ${getFirebaseErrorInfo(e)}`);
    }
  };

  const handleDeleteRoom = async (roomId: string) => {
    try {
      await deleteDoc(doc(db, 'rooms', roomId));
      notify('ok', 'Maç odası silindi.');
    } catch (e) {
      console.error('handleDeleteRoom error:', e);
      notify('err', `Oda silinemedi: ${getFirebaseErrorInfo(e)}`);
    }
  };

  const handleSaveAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAnnouncement(true);
    try {
      await setDoc(
        doc(db, 'announcements', 'current'),
        {
          title: announcementTitle.trim() || 'KadroKur Duyurusu',
          message: announcementText.trim(),
          active: announcementActive,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      notify('ok', 'Platform duyurusu kaydedildi.');
    } catch (err) {
      console.error('handleSaveAnnouncement error:', err);
      notify('err', `Duyuru kaydedilemedi: ${getFirebaseErrorInfo(err)}`);
    } finally {
      setSavingAnnouncement(false);
    }
  };

  const sidebarGroups: Array<{
    heading: string;
    items: Array<{ id: AdminTab; label: string; badge?: string }>;
  }> = [
    {
      heading: 'Dashboards',
      items: [
        { id: 'overview', label: 'Genel Bakış' },
        {
          id: 'subscriptions',
          label: 'Abonelik & Finans',
          badge: activeSubscriptions > 0 ? String(activeSubscriptions) : undefined,
        },
        {
          id: 'facilities',
          label: 'Halı Saha Tesisleri',
          badge: String(facilitiesList.length),
        },
      ],
    },
    {
      heading: 'Yönetim',
      items: [
        { id: 'users', label: 'Kullanıcılar & Roller', badge: String(usersList.length) },
        { id: 'rooms', label: 'Maç Odaları', badge: String(openRoomsCount) },
        {
          id: 'tournaments',
          label: 'Turnuvalar',
          badge: String(tournamentsList.length),
        },
        {
          id: 'announcements',
          label: 'Duyuru & Sohbet',
          badge: announcementDoc?.active ? 'CANLI' : undefined,
        },
      ],
    },
  ];

  const renderFacilityStatusBadge = (f: AdminFacilityRow) => {
    const isFrozen = f.subscriptionStatus === 'frozen';
    const isActive = Boolean(f.subscriptionActive) && !isFrozen;
    const remDays = getFacilityRemainingDays(f);

    return (
      <button
        type="button"
        onClick={() => openFacilityActionModal(f)}
        title="Abonelik detayları, kampanya, dondur, ekstra süre veya tesis paneli için tıkla"
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold transition hover:scale-105 cursor-pointer ${
          isFrozen
            ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/30'
            : isActive
            ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/30'
            : 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/30'
        }`}
      >
        <span>{isFrozen ? 'Donduruldu' : isActive ? 'Aktif' : 'Beklemede'}</span>
        <span className="opacity-75">· {formatDurationByUnit(remDays, durationUnit)}</span>
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-[#070510] text-slate-100 selection:bg-violet-500/30 selection:text-violet-200">
      <div className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(circle_at_15%_12%,rgba(124,58,237,0.18),transparent_42%),radial-gradient(circle_at_85%_18%,rgba(16,185,129,0.10),transparent_38%),linear-gradient(180deg,#070510_0%,#0B0818_100%)]" />

      <div className="relative z-10 flex min-h-screen">
        <aside
          className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col justify-between border-r border-white/10 bg-[#0B0818]/95 px-3.5 py-5 backdrop-blur-xl transition-transform lg:static lg:translate-x-0 ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="space-y-6">
            <div className="flex items-center justify-between px-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 text-sm font-black text-white shadow-lg shadow-violet-600/30">
                  KK
                </span>
                <div>
                  <span className="block text-base font-black tracking-tight text-white">
                    KadroKur
                  </span>
                  <span className="block text-[10px] font-semibold text-violet-300">
                    SUPER ADMIN PANEL
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-white/5 hover:text-white lg:hidden"
              >
                ✕
              </button>
            </div>

            {sidebarGroups.map((grp) => (
              <div key={grp.heading} className="space-y-1.5">
                <div className="px-3 text-[11px] font-semibold text-slate-500">
                  {grp.heading}
                </div>
                {grp.items.map((item) => {
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold transition ${
                        active
                          ? 'border border-violet-400/40 bg-violet-500/20 text-white shadow-[inset_0_0_14px_rgba(139,92,246,0.2)]'
                          : 'text-slate-400 hover:bg-white/5 hover:text-slate-100'
                      }`}
                    >
                      <span>{item.label}</span>
                      {item.badge && (
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                            active
                              ? 'bg-violet-500 text-white'
                              : 'bg-white/10 text-slate-300'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-violet-400/20 bg-[#120D24] p-3.5 text-xs">
            <div className="font-bold text-white">Sponsor & Vitrin Özeti</div>
            <div className="mt-1 text-[11px] text-slate-400">
              Aktif Sponsor:{' '}
              <strong className="text-violet-300">{sponsorsList.length}</strong> ·
              Sohbet Mesajı:{' '}
              <strong className="text-emerald-300">{messagesList.length}</strong>
            </div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0B0818]/85 backdrop-blur-xl">
            <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen((p) => !p)}
                  className="rounded-xl border border-white/10 bg-[#130E26] px-2.5 py-2 text-xs font-bold text-white lg:hidden"
                >
                  ☰
                </button>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tesis, şehir, kullanıcı, oda veya plan ara..."
                  className="w-full max-w-md rounded-xl border border-white/10 bg-[#130E26] px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:border-violet-400/50 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2 text-xs">
                <span className="hidden rounded-xl border border-violet-400/30 bg-violet-500/15 px-3 py-1.5 font-semibold text-violet-200 sm:inline-block">
                  KadroKur &gt; Admin &gt; {activeTab.toUpperCase()}
                </span>
              </div>
            </div>
          </header>

          <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-5 px-4 py-6 sm:px-6">
            {statusToast && (
              <div
                className={`rounded-2xl border px-4 py-3 text-xs font-semibold ${
                  statusToast.type === 'ok'
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                    : 'border-rose-400/40 bg-rose-500/15 text-rose-200'
                }`}
              >
                {statusToast.msg}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-black tracking-tight text-white sm:text-2xl">
                  KadroKur Yönetim & Abonelik Paneli
                </h1>
                <p className="text-xs text-slate-400">
                  Oyuncu topluluğu, halı saha işletmeleri, randevu hacmi ve abonelik akışı.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('facilities')}
                  className="rounded-xl border border-white/15 bg-[#130E26] px-3.5 py-2 text-xs font-bold text-white hover:border-violet-400/40"
                >
                  Tesisleri Yönet
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('announcements')}
                  className="rounded-xl bg-gradient-to-r from-violet-500 to-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-lg shadow-violet-600/25 hover:opacity-95"
                >
                  + Duyuru Yayınla
                </button>
              </div>
            </div>

            {activeTab === 'overview' && (
              <>
                <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-2xl border border-white/10 bg-[#120D24]/90 p-5">
                    <div className="flex items-center justify-between text-xs font-semibold text-violet-300">
                      <span>Aktif Abonelik</span>
                      <span>TESİS</span>
                    </div>
                    <div className="mt-2 text-3xl font-black text-white">
                      {activeSubscriptions}
                    </div>
                    <div className="mt-1 text-xs text-slate-400">
                      Toplam {facilitiesList.length} kayıtlı saha
                    </div>
                  </div>

                  <div className="rounded-2xl border border-white/10 bg-[#120D24]/90 p-5">
                    <div className="flex items-center justify-between text-xs font-semibold text-rose-300">
                      <span>Bekleyen / Pasif</span>
                      <span>VİTRİN</span>
                    </div>
                    <div className="mt-2 text-3xl font-black text-white">
                      {inactiveOrPendingFacilities.length}
                    </div>
                    <div className="mt-1 text-xs text-slate-400">
                      Onay veya yenileme bekleyen
                    </div>
                  </div>

                  <div className="rounded-2xl border border-white/10 bg-[#120D24]/90 p-5">
                    <div className="flex items-center justify-between text-xs font-semibold text-emerald-300">
                      <span>Aylık Tahmini MRR</span>
                      <span>ABONELİK</span>
                    </div>
                    <div className="mt-2 text-3xl font-black text-white">
                      {monthlyMrrEstimate.toLocaleString('tr-TR')} ₺
                    </div>
                    <div className="mt-1 text-xs text-emerald-400">
                      Aktif tesis abonelik bazlı
                    </div>
                  </div>

                  <div className="rounded-2xl border border-white/10 bg-[#120D24]/90 p-5">
                    <div className="flex items-center justify-between text-xs font-semibold text-amber-300">
                      <span>Kayıtlı Kullanıcı</span>
                      <span>TOPLULUK</span>
                    </div>
                    <div className="mt-2 text-3xl font-black text-white">
                      {usersList.length}
                    </div>
                    <div className="mt-1 text-xs text-slate-400">
                      {openRoomsCount} açık oda · {tournamentsList.length} turnuva
                    </div>
                  </div>
                </section>

                <section className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                  <div className="space-y-5 xl:col-span-4">
                    <div className="rounded-2xl border border-white/10 bg-[#120D24]/90 p-5">
                      <div className="text-xs font-medium text-slate-400">
                        Randevu Hacmi (Toplam)
                      </div>
                      <div className="mt-1 text-3xl font-black text-white">
                        {totalBookingVolume.toLocaleString('tr-TR')} ₺
                      </div>
                      <div className="mt-0.5 text-xs text-violet-300">
                        {bookingsList.length} kayıtlı randevu hareketi
                      </div>

                      <div className="mt-4 space-y-2 border-t border-white/10 pt-4 text-xs">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Kayıtlı Üye</span>
                          <span className="font-bold text-violet-300">
                            {usersList.length}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Açık Maç Odası</span>
                          <span className="font-bold text-indigo-300">
                            {openRoomsCount}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Aktif Turnuva</span>
                          <span className="font-bold text-emerald-300">
                            {tournamentsList.length}
                          </span>
                        </div>
                      </div>

                      <div className="mt-4 grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => setActiveTab('facilities')}
                          className="rounded-xl bg-gradient-to-r from-violet-500 to-indigo-600 py-2 text-xs font-bold text-white"
                        >
                          Tesisler
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab('users')}
                          className="rounded-xl border border-white/15 bg-[#191233] py-2 text-xs font-bold text-slate-200 hover:border-violet-400/40"
                        >
                          Kullanıcılar
                        </button>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-white/10 bg-[#120D24]/90 p-5">
                      <div className="flex items-center justify-between">
                        <div>
                          <h2 className="text-sm font-bold text-white">
                            Abonelik Hedef Doluluğu
                          </h2>
                          <p className="text-[11px] text-slate-400">
                            Aktif tesis abone oranı
                          </p>
                        </div>
                        <span className="text-xs font-bold text-emerald-400">
                          {capacityRatio}%
                        </span>
                      </div>
                      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-violet-500"
                          style={{ width: `${capacityRatio}%` }}
                        />
                      </div>
                      <div className="mt-2.5 flex justify-between text-[11px] text-slate-400">
                        <span>Aktif: {activeSubscriptions} tesis</span>
                        <span>Toplam: {facilitiesList.length} tesis</span>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-5 xl:col-span-8">
                    <div className="rounded-2xl border border-white/10 bg-[#120D24]/90 p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h2 className="text-sm font-bold text-white">
                            Gelir & Abonelik Trendi
                          </h2>
                          <p className="text-[11px] text-slate-400">
                            Aylık abonelik ve platform büyüme görünümü
                          </p>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => setTimeframe('6M')}
                            className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                              timeframe === '6M'
                                ? 'bg-violet-500 text-white'
                                : 'bg-white/5 text-slate-400'
                            }`}
                          >
                            6 Ay
                          </button>
                          <button
                            type="button"
                            onClick={() => setTimeframe('1Y')}
                            className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                              timeframe === '1Y'
                                ? 'bg-violet-500 text-white'
                                : 'bg-white/5 text-slate-400'
                            }`}
                          >
                            Tüm Dönem
                          </button>
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap gap-6 text-xs">
                        <div>
                          <span className="text-slate-400">Aylık Tahmini Hacim</span>
                          <div className="text-lg font-black text-white">
                            {monthlyMrrEstimate.toLocaleString('tr-TR')} ₺
                          </div>
                        </div>
                        <div>
                          <span className="text-slate-400">Aktif Tesis</span>
                          <div className="text-lg font-black text-emerald-400">
                            {activeSubscriptions}
                          </div>
                        </div>
                        <div>
                          <span className="text-slate-400">Toplam Randevu</span>
                          <div className="text-lg font-black text-violet-300">
                            {bookingsList.length}
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 overflow-hidden rounded-xl border border-white/5 bg-[#0B0717] p-3">
                        <svg
                          viewBox="0 0 560 160"
                          className="h-40 w-full overflow-visible"
                        >
                          <polyline
                            fill="none"
                            stroke="#8B5CF6"
                            strokeWidth="2.5"
                            points={revenuePolyline}
                          />
                          <polyline
                            fill="none"
                            stroke="#38BDF8"
                            strokeWidth="2"
                            strokeDasharray="4 3"
                            points={subsPolyline}
                          />
                        </svg>
                        <div className="mt-1 flex justify-between px-1 text-[10px] text-slate-500">
                          {chartSeries.map((c) => (
                            <span key={c.label}>{c.label}</span>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-white/10 bg-[#120D24]/90 p-5">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h2 className="text-sm font-bold text-white">
                            Tesis Abonelikleri & Durumları
                          </h2>
                          <p className="text-[11px] text-slate-400">
                            Durum rozetine tıklayarak kampanya, dondur, ekstra süre veya tesis paneline geçebilirsin.
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {(
                            [
                              ['day', 'Gün'],
                              ['month', 'Ay'],
                              ['year', 'Yıl'],
                            ] as [DurationUnit, string][]
                          ).map(([u, label]) => (
                            <button
                              key={u}
                              type="button"
                              onClick={() => setDurationUnit(u)}
                              className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
                                durationUnit === u
                                  ? 'bg-violet-500 text-white'
                                  : 'bg-white/5 text-slate-400 hover:text-white'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setActiveTab('subscriptions')}
                            className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/10"
                          >
                            Abonelik Yönetimi
                          </button>
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-white/10 text-[11px] text-slate-400">
                              <th className="py-2 pr-3">Tesis</th>
                              <th className="py-2 px-3">Şehir / İlçe</th>
                              <th className="py-2 px-3">Format</th>
                              <th className="py-2 px-3">Durum</th>
                              <th className="py-2 pl-3 text-right">Saat Ücreti</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/5">
                            {filteredFacilities.slice(0, 6).map((f) => (
                              <tr key={f.id} className="hover:bg-white/[0.02]">
                                <td className="py-2.5 pr-3 font-bold text-white">
                                  <button
                                    type="button"
                                    onClick={() => openFacilityActionModal(f)}
                                    className="text-left hover:text-violet-300"
                                  >
                                    {f.name || 'İsimsiz Tesis'}
                                  </button>
                                </td>
                                <td className="py-2.5 px-3 text-slate-300">
                                  {[f.city, f.district].filter(Boolean).join(' / ') ||
                                    '-'}
                                </td>
                                <td className="py-2.5 px-3 text-slate-400">
                                  {f.pitchFormat || '7v7'}
                                </td>
                                <td className="py-2.5 px-3">
                                  {renderFacilityStatusBadge(f)}
                                </td>
                                <td className="py-2.5 pl-3 text-right font-bold text-white">
                                  {Number(f.hourlyPrice || 0).toLocaleString('tr-TR')} ₺
                                </td>
                              </tr>
                            ))}
                            {filteredFacilities.length === 0 && (
                              <tr>
                                <td
                                  colSpan={5}
                                  className="py-6 text-center text-slate-400"
                                >
                                  Kayıtlı tesis bulunamadı.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </section>
              </>
            )}

            {activeTab === 'subscriptions' && (
              <section className="rounded-2xl border border-white/10 bg-[#120D24]/90 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-white">
                      Abonelik & Finans Yönetimi
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-400">
                      İşletme aboneliklerini yönetebilir veya durum rozetine tıklayıp kampanya/ekstra süre/dondurma açabilirsin.
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    {(
                      [
                        ['day', 'Gün'],
                        ['month', 'Ay'],
                        ['year', 'Yıl'],
                      ] as [DurationUnit, string][]
                    ).map(([u, label]) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => setDurationUnit(u)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                          durationUnit === u
                            ? 'bg-violet-500 text-white'
                            : 'bg-white/5 text-slate-400 hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-[11px] text-slate-400">
                        <th className="py-2.5 pr-3">Tesis Adı</th>
                        <th className="py-2.5 px-3">Plan</th>
                        <th className="py-2.5 px-3">Abonelik & Süre</th>
                        <th className="py-2.5 pl-3 text-right">İşlem</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {filteredFacilities.map((f) => {
                        const isBusy = busyFacilityId === f.id;
                        return (
                          <tr key={f.id}>
                            <td className="py-3 pr-3 font-bold text-white">
                              {f.name || 'Tesis'}
                            </td>
                            <td className="py-3 px-3 text-slate-300">
                              {f.subscriptionPlan || 'Standart'}
                            </td>
                            <td className="py-3 px-3">
                              {renderFacilityStatusBadge(f)}
                            </td>
                            <td className="py-3 pl-3 text-right space-x-1.5">
                              <button
                                type="button"
                                onClick={() => openFacilityActionModal(f)}
                                className="rounded-lg border border-violet-400/30 bg-violet-500/10 px-2.5 py-1 text-[11px] font-bold text-violet-200 hover:bg-violet-500/20"
                              >
                                Kampanya / Ekstra
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleToggleFacilitySubscription(f)}
                                className="rounded-lg bg-violet-500/20 px-3 py-1 text-[11px] font-bold text-violet-200 hover:bg-violet-500/30 disabled:opacity-50"
                              >
                                {isBusy
                                  ? 'Güncelleniyor...'
                                  : f.subscriptionActive
                                  ? 'Aboneliği Durdur'
                                  : 'Aboneliği Aktifleştir'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {activeTab === 'facilities' && (
              <section className="rounded-2xl border border-white/10 bg-[#120D24]/90 p-5">
                <h2 className="text-base font-bold text-white">Halı Saha Tesisleri</h2>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-[11px] text-slate-400">
                        <th className="py-2.5 pr-3">Tesis</th>
                        <th className="py-2.5 px-3">Bölge</th>
                        <th className="py-2.5 px-3">Abonelik</th>
                        <th className="py-2.5 px-3">Vitrin</th>
                        <th className="py-2.5 pl-3 text-right">Yönetim</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {filteredFacilities.map((f) => {
                        const isBusy = busyFacilityId === f.id;
                        return (
                          <tr key={f.id}>
                            <td className="py-3 pr-3 font-bold text-white">
                              {f.name || 'Tesis'}
                            </td>
                            <td className="py-3 px-3 text-slate-300">
                              {[f.city, f.district].filter(Boolean).join(' / ') ||
                                '-'}
                            </td>
                            <td className="py-3 px-3">
                              {renderFacilityStatusBadge(f)}
                            </td>
                            <td className="py-3 px-3">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  f.isActive !== false
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-slate-700 text-slate-300'
                                }`}
                              >
                                {f.isActive !== false ? 'Yayında' : 'Gizli'}
                              </span>
                            </td>
                            <td className="py-3 pl-3 text-right space-x-2">
                              <button
                                type="button"
                                onClick={() => openFacilityActionModal(f)}
                                className="rounded-lg bg-violet-500/20 px-2.5 py-1 text-[11px] font-bold text-violet-200 hover:bg-violet-500/30"
                              >
                                Aksiyonlar
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleToggleFacilityPublish(f)}
                                className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/10 disabled:opacity-50"
                              >
                                {f.isActive !== false ? 'Gizle' : 'Yayına Al'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {activeTab === 'users' && (
              <section className="rounded-2xl border border-white/10 bg-[#120D24]/90 p-5">
                <h2 className="text-base font-bold text-white">
                  Kullanıcılar & Roller
                </h2>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-[11px] text-slate-400">
                        <th className="py-2.5 pr-3">Kullanıcı</th>
                        <th className="py-2.5 px-3">E-posta</th>
                        <th className="py-2.5 px-3">Rol</th>
                        <th className="py-2.5 pl-3 text-right">Yetki Değiştir</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {filteredUsers.map((u) => (
                        <tr key={u.id}>
                          <td className="py-3 pr-3 font-bold text-white">
                            {u.displayName || 'Üye'}
                          </td>
                          <td className="py-3 px-3 text-slate-300">
                            {u.email || '-'}
                          </td>
                          <td className="py-3 px-3 text-violet-300">
                            {u.isAdmin || u.role === 'admin'
                              ? 'Admin'
                              : u.accountType === 'facility_owner' ||
                                u.role === 'facility_owner'
                              ? 'İşletme Sahibi'
                              : 'Oyuncu'}
                          </td>
                          <td className="py-3 pl-3 text-right space-x-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateUserRole(u.id, {
                                  role: 'player',
                                  accountType: 'player',
                                  isAdmin: false,
                                })
                              }
                              className="rounded-lg bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/10"
                            >
                              Oyuncu
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateUserRole(u.id, {
                                  role: 'facility_owner',
                                  accountType: 'facility_owner',
                                  isAdmin: false,
                                })
                              }
                              className="rounded-lg bg-sky-500/20 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/30"
                            >
                              İşletme Sahibi
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {activeTab === 'rooms' && (
              <section className="rounded-2xl border border-white/10 bg-[#120D24]/90 p-5">
                <h2 className="text-base font-bold text-white">Maç Odaları</h2>
                <div className="mt-4 space-y-2.5">
                  {roomsList.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0B0717] px-4 py-3 text-xs"
                    >
                      <div>
                        <div className="font-bold text-white">
                          {r.title || r.name || r.id}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Format: {r.format || '7v7'} · Durum:{' '}
                          {(r as { status?: string }).status || 'open'}
                        </div>
                      </div>
                      <div className="flex gap-2">
                        {onOpenRoom && (
                          <button
                            type="button"
                            onClick={() => onOpenRoom(r.id)}
                            className="rounded-lg bg-violet-500/20 px-3 py-1 font-bold text-violet-200"
                          >
                            Aç
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCloseRoom(r.id)}
                          className="rounded-lg bg-amber-500/20 px-3 py-1 font-bold text-amber-200"
                        >
                          Kapat
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRoom(r.id)}
                          className="rounded-lg bg-rose-500/20 px-3 py-1 font-bold text-rose-200"
                        >
                          Sil
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {activeTab === 'tournaments' && (
              <section className="rounded-2xl border border-white/10 bg-[#120D24]/90 p-5">
                <h2 className="text-base font-bold text-white">Turnuvalar</h2>
                <div className="mt-4 space-y-2.5">
                  {tournamentsList.map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between rounded-xl border border-white/10 bg-[#0B0717] px-4 py-3 text-xs"
                    >
                      <div>
                        <div className="font-bold text-white">
                          {t.title || t.name || t.id}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Format: {t.format || '7v7'} · Durum:{' '}
                          {t.status || 'upcoming'}
                        </div>
                      </div>
                    </div>
                  ))}
                  {tournamentsList.length === 0 && (
                    <div className="py-6 text-center text-xs text-slate-400">
                      Kayıtlı turnuva bulunmuyor.
                    </div>
                  )}
                </div>
              </section>
            )}

            {activeTab === 'announcements' && (
              <section className="rounded-2xl border border-white/10 bg-[#120D24]/90 p-5">
                <h2 className="text-base font-bold text-white">
                  Platform Duyuru Bandı
                </h2>
                <form onSubmit={handleSaveAnnouncement} className="mt-4 space-y-3">
                  <input
                    type="text"
                    value={announcementTitle}
                    onChange={(e) => setAnnouncementTitle(e.target.value)}
                    placeholder="Duyuru başlığı"
                    className="w-full rounded-xl border border-white/10 bg-[#0B0717] px-3.5 py-2 text-xs text-white"
                  />
                  <textarea
                    rows={3}
                    value={announcementText}
                    onChange={(e) => setAnnouncementText(e.target.value)}
                    placeholder="Tüm kullanıcıların göreceği duyuru metni..."
                    className="w-full rounded-xl border border-white/10 bg-[#0B0717] px-3.5 py-2 text-xs text-white"
                  />
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={announcementActive}
                      onChange={(e) => setAnnouncementActive(e.target.checked)}
                    />
                    <span>Duyuruyu aktif göster</span>
                  </label>
                  <button
                    type="submit"
                    disabled={savingAnnouncement}
                    className="rounded-xl bg-gradient-to-r from-violet-500 to-indigo-600 px-4 py-2 text-xs font-bold text-white"
                  >
                    {savingAnnouncement ? 'Kaydediliyor...' : 'Duyuruyu Kaydet'}
                  </button>
                </form>
              </section>
            )}
          </main>
        </div>
      </div>

      {/* Tesis Abonelik Aksiyon Penceresi: Gün/Ay/Yıl + Ekstra + Dondur + Kampanya + Tesis Paneli */}
      {selectedFacility && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl space-y-4 rounded-3xl border border-violet-400/35 bg-[#120D24] p-6 text-slate-100 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <span className="rounded-md bg-violet-500/20 px-2 py-0.5 text-[10px] font-black text-violet-200">
                  TESİS ABONELİK &amp; AKSİYON MERKEZİ
                </span>
                <h3 className="mt-1 text-lg font-black text-white">
                  {selectedFacility.name || 'İsimsiz Tesis'}
                </h3>
                <p className="text-xs text-slate-400">
                  {[selectedFacility.city, selectedFacility.district]
                    .filter(Boolean)
                    .join(' / ') || 'Konum belirtilmedi'}{' '}
                  · {selectedFacility.pitchFormat || '7v7'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedFacility(null)}
                className="rounded-lg bg-white/10 px-2.5 py-1 text-xs font-bold text-white hover:bg-white/20"
              >
                ✕
              </button>
            </div>

            {/* Gün / Ay / Yıl Süre Göstergesi */}
            <div className="rounded-2xl border border-white/10 bg-[#0B0717] p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-400">
                  Abonelik Kalan Süre Görünümü
                </span>
                <div className="flex gap-1">
                  {(
                    [
                      ['day', 'Gün'],
                      ['month', 'Ay'],
                      ['year', 'Yıl'],
                    ] as [DurationUnit, string][]
                  ).map(([u, label]) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => setDurationUnit(u)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                        durationUnit === u
                          ? 'bg-violet-500 text-white'
                          : 'bg-white/5 text-slate-400 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="text-2xl font-black text-emerald-300">
                {formatDurationByUnit(
                  getFacilityRemainingDays(selectedFacility),
                  durationUnit
                )}
              </div>
            </div>

            {/* Ekstra Süre Ekle + Dondur + Tesis Panelini Gör */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-white/10 bg-[#0B0717] p-3.5 space-y-2">
                <label className="block text-[11px] font-bold text-sky-300">
                  Ekstra Süre Ekle ({durationUnit === 'year' ? 'Yıl' : durationUnit === 'month' ? 'Ay' : 'Gün'})
                </label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={extraDurationAmount}
                    onChange={(e) =>
                      setExtraDurationAmount(Number(e.target.value) || 1)
                    }
                    className="w-20 rounded-xl border border-white/15 bg-[#120D24] px-2.5 py-1.5 text-xs font-bold text-white"
                  />
                  <button
                    type="button"
                    disabled={busyFacilityId === selectedFacility.id}
                    onClick={() => handleAddExtraDuration(selectedFacility)}
                    className="flex-1 rounded-xl bg-sky-500 px-3 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                  >
                    + Ekstra Ekle
                  </button>
                </div>
              </div>

              <div className="flex flex-col justify-between gap-2 rounded-2xl border border-white/10 bg-[#0B0717] p-3.5">
                <button
                  type="button"
                  disabled={busyFacilityId === selectedFacility.id}
                  onClick={() => handleFreezeToggle(selectedFacility)}
                  className={`w-full rounded-xl border px-3 py-2 text-xs font-extrabold transition ${
                    selectedFacility.subscriptionStatus === 'frozen'
                      ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                      : 'border-amber-400/40 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25'
                  }`}
                >
                  {selectedFacility.subscriptionStatus === 'frozen'
                    ? 'Aboneliği Aktifleştir'
                    : 'Aboneliği Dondur'}
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenFacilityPanel(selectedFacility)}
                  className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/15"
                >
                  Tesis Panelini Gör →
                </button>
              </div>
            </div>

            {/* Kampanya Oluştur */}
            <form
              onSubmit={handleCreateFacilityCampaign}
              className="rounded-2xl border border-violet-400/25 bg-[#0B0717] p-3.5 space-y-2.5"
            >
              <div className="text-xs font-extrabold text-violet-200">
                Tesise Özel Kampanya Oluştur
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                <input
                  type="text"
                  value={campaignTitle}
                  onChange={(e) => setCampaignTitle(e.target.value)}
                  placeholder="Kampanya adı (örn: Gece Maçı)"
                  className="sm:col-span-2 rounded-xl border border-white/15 bg-[#120D24] px-3 py-2 text-xs text-white"
                />
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={campaignDiscount}
                  onChange={(e) => setCampaignDiscount(Number(e.target.value) || 10)}
                  placeholder="% İndirim"
                  className="rounded-xl border border-white/15 bg-[#120D24] px-3 py-2 text-xs text-white"
                />
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={campaignDays}
                  onChange={(e) => setCampaignDays(Number(e.target.value) || 14)}
                  placeholder="Gün"
                  className="rounded-xl border border-white/15 bg-[#120D24] px-3 py-2 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                disabled={savingCampaign}
                className="w-full rounded-xl bg-gradient-to-r from-violet-500 to-indigo-600 py-2 text-xs font-extrabold text-white hover:opacity-95 disabled:opacity-50"
              >
                {savingCampaign ? 'Kampanya Oluşturuluyor...' : 'Kampanyayı Oluştur'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminView;
