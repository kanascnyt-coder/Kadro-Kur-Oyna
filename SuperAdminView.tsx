import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  addDoc,
  updateDoc,
  setDoc,
  serverTimestamp,
  query,
  orderBy,
  limit,
} from 'firebase/firestore';
import { getAuth, onAuthStateChanged, User } from 'firebase/auth';
import { db } from './src/firebase';

export type AdminStaffRole =
  | 'super_admin'
  | 'system_admin'
  | 'finance_admin'
  | 'approval_officer'
  | 'support_staff'
  | 'content_manager';

interface SuperAdminViewProps {
  currentUser?: User | null;
  onExitToApp?: () => void;
}

type NavTab =
  | 'overview'
  | 'businesses'
  | 'approvals'
  | 'packages'
  | 'subscriptions'
  | 'payments'
  | 'finance'
  | 'users'
  | 'bookings'
  | 'ads'
  | 'announcements'
  | 'support'
  | 'staff'
  | 'settings'
  | 'audit';

const ROLE_LABELS: Record<AdminStaffRole, string> = {
  super_admin: 'Super Admin',
  system_admin: 'Sistem Yöneticisi',
  finance_admin: 'Finans Yöneticisi',
  approval_officer: 'İşletme Onay Yetkilisi',
  support_staff: 'Destek Personeli',
  content_manager: 'İçerik Yöneticisi',
};

const ROLE_PERMISSIONS: Record<AdminStaffRole, string[]> = {
  super_admin: ['all'],
  system_admin: ['overview', 'businesses', 'approvals', 'packages', 'subscriptions', 'users', 'bookings', 'ads', 'announcements', 'support', 'settings', 'audit'],
  finance_admin: ['overview', 'packages', 'subscriptions', 'payments', 'finance', 'audit'],
  approval_officer: ['overview', 'businesses', 'approvals', 'audit'],
  support_staff: ['overview', 'users', 'bookings', 'support'],
  content_manager: ['overview', 'ads', 'announcements'],
};

const formatTRY = (val: number) =>
  new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(val) ? val : 0);

const formatDateTR = (raw: any) => {
  if (!raw) return '—';
  const d = raw?.toDate ? raw.toDate() : new Date(raw);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

const maskPhone = (phone?: string) => {
  if (!phone) return '—';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7) return phone;
  return `${digits.slice(0, 4)} *** ** ${digits.slice(-2)}`;
};

export const SuperAdminView: React.FC<SuperAdminViewProps> = ({ currentUser, onExitToApp }) => {
  const auth = useMemo(() => getAuth(), []);
  const [authUser, setAuthUser] = useState<User | null>(currentUser ?? auth.currentUser);
  const [userDoc, setUserDoc] = useState<any>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Veritabanı koleksiyonları
  const [usersList, setUsersList] = useState<any[]>([]);
  const [facilities, setFacilities] = useState<any[]>([]);
  const [bookings, setBookings] = useState<any[]>([]);
  const [packages, setPackages] = useState<any[]>([]);
  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [ads, setAds] = useState<any[]>([]);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [platformConfig, setPlatformConfig] = useState<any>({
    platformName: 'KadroKur',
    siteDescription: 'Halı saha rezervasyon ve tesis yönetim platformu',
    contactPhone: '',
    supportEmail: 'destek@kadrokur.com',
    currency: 'TRY',
    defaultTrialDays: 14,
    defaultMonthlyFee: 0,
    requireFacilityApproval: true,
    maintenanceMode: false,
    featureFlags: {
      onlineBooking: true,
      campaigns: true,
      sponsoredAds: true,
      supportTickets: true,
    },
    termsText: '',
    privacyText: '',
  });

  // Filtreler ve seçimler
  const [bizSearch, setBizSearch] = useState('');
  const [bizStatusFilter, setBizStatusFilter] = useState('all');
  const [bizCityFilter, setBizCityFilter] = useState('all');
  const [selectedFacilityId, setSelectedFacilityId] = useState<string | null>(null);

  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('all');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  const [bookingSearch, setBookingSearch] = useState('');
  const [bookingStatusFilter, setBookingStatusFilter] = useState('all');

  const [ticketFilter, setTicketFilter] = useState('all');
  const [chartRange, setChartRange] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('monthly');

  // Form state'leri: Paket Oluşturma
  const [pkgForm, setPkgForm] = useState({
    name: '',
    description: '',
    monthlyPrice: 0,
    quarterlyPrice: 0,
    semiannualPrice: 0,
    yearlyPrice: 0,
    currency: 'TRY',
    trialDays: 14,
    maxFacilities: 1,
    maxStaff: 5,
    supportLevel: 'Standart',
    featuresText: 'Rezervasyon Takvimi, Müşteri Kaydı, Temel Rapor',
    reports: true,
    advancedCalendar: true,
    campaigns: false,
    multiBranch: false,
    customers: true,
    active: true,
  });

  // Form state'leri: Abonelik Atama & Manuel Ödeme
  const [assignSubForm, setAssignSubForm] = useState({
    facilityId: '',
    packageId: '',
    status: 'active',
    durationDays: 30,
    customPrice: '',
    discountPercent: 0,
    gracePolicy: 'readonly_calendar',
  });

  const [manualPayForm, setManualPayForm] = useState({
    facilityId: '',
    packageId: '',
    amount: 0,
    paymentMethod: 'manual_transfer',
    transactionRef: '',
    status: 'paid',
    note: '',
  });

  // Reklam, Duyuru, Personel, Destek
  const [adForm, setAdForm] = useState({
    title: '',
    placement: 'home_banner',
    facilityId: '',
    startDate: '',
    endDate: '',
    active: true,
  });

  const [annForm, setAnnForm] = useState({
    title: '',
    message: '',
    targetType: 'all_owners',
    targetIdsText: '',
  });

  const [staffForm, setStaffForm] = useState({
    targetUserId: '',
    staffRole: 'finance_admin' as AdminStaffRole,
    active: true,
  });

  const [ticketReplyMap, setTicketReplyMap] = useState<Record<string, string>>({});

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setAuthUser(u);
      setAuthLoading(false);
    });
    return () => unsub();
  }, [auth]);

  useEffect(() => {
    if (!authUser?.uid) {
      setUserDoc(null);
      return;
    }
    const unsub = onSnapshot(doc(db, 'users', authUser.uid), (snap) => {
      setUserDoc(snap.exists() ? { id: snap.id, ...snap.data() } : null);
    });
    return () => unsub();
  }, [authUser?.uid]);

  // Yetki tespiti (UI kontrolü; asıl engelleme Firestore Security Rules ile yapılır)
  const effectiveStaffRole: AdminStaffRole | null = useMemo(() => {
    if (!userDoc) return null;
    if (userDoc.staffRole && ROLE_PERMISSIONS[userDoc.staffRole as AdminStaffRole]) {
      return userDoc.staffRole as AdminStaffRole;
    }
    if (userDoc.role === 'admin' || userDoc.isAdmin === true) {
      return 'super_admin';
    }
    return null;
  }, [userDoc]);

  const isAuthorizedAdmin = Boolean(authUser && effectiveStaffRole);

  const canAccessTab = (tab: NavTab) => {
    if (!effectiveStaffRole) return false;
    const allowed = ROLE_PERMISSIONS[effectiveStaffRole];
    return allowed.includes('all') || allowed.includes(tab);
  };

  const notify = (type: 'ok' | 'err', text: string) => {
    setStatusBanner({ type, text });
    setTimeout(() => {
      setStatusBanner((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  // Değiştirilemez işlem geçmişi kaydı
  const writeAuditLog = async (params: {
    action: string;
    targetType: string;
    targetId: string;
    facilityId?: string | null;
    beforeValue?: any;
    afterValue?: any;
  }) => {
    if (!authUser) return;
    await addDoc(collection(db, 'auditLogs'), {
      actorUid: authUser.uid,
      actorEmail: authUser.email || '',
      actorRole: effectiveStaffRole || 'unknown',
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId,
      facilityId: params.facilityId || null,
      beforeValue: params.beforeValue ?? null,
      afterValue: params.afterValue ?? null,
      createdAt: serverTimestamp(),
    });
  };

  // Gerçek zamanlı koleksiyon abonelikleri (yalnızca yetkili admin oturumunda)
  useEffect(() => {
    if (!isAuthorizedAdmin) return;

    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(collection(db, 'users'), (snap) => {
        setUsersList(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      })
    );

    unsubs.push(
      onSnapshot(collection(db, 'facilities'), (snap) => {
        setFacilities(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      })
    );

    unsubs.push(
      onSnapshot(query(collection(db, 'bookings'), limit(500)), (snap) => {
        setBookings(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      })
    );

    unsubs.push(
      onSnapshot(collection(db, 'subscriptionPackages'), (snap) => {
        setPackages(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      })
    );

    unsubs.push(
      onSnapshot(collection(db, 'subscriptions'), (snap) => {
        setSubscriptions(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      })
    );

    unsubs.push(
      onSnapshot(query(collection(db, 'platformPayments'), limit(400)), (snap) => {
        setPayments(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      })
    );

    unsubs.push(
      onSnapshot(collection(db, 'platformAds'), (snap) => {
        setAds(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      })
    );

    unsubs.push(
      onSnapshot(query(collection(db, 'announcements'), limit(200)), (snap) => {
        setAnnouncements(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      })
    );

    unsubs.push(
      onSnapshot(query(collection(db, 'supportTickets'), limit(300)), (snap) => {
        setTickets(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      })
    );

    unsubs.push(
      onSnapshot(query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(200)), (snap) => {
        setAuditLogs(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      })
    );

    unsubs.push(
      onSnapshot(doc(db, 'platformConfig', 'global'), (snap) => {
        if (snap.exists()) {
          setPlatformConfig((prev: any) => ({ ...prev, ...snap.data() }));
        }
      })
    );

    return () => unsubs.forEach((fn) => fn());
  }, [isAuthorizedAdmin]);

  // Gerçek verilerden türetilen KPI metrikleri
  const metrics = useMemo(() => {
    const totalUsers = usersList.length;
    const activeUsers = usersList.filter((u) => (u.accountStatus || 'active') === 'active').length;

    const totalBusinesses = facilities.length;
    const pendingBusinesses = facilities.filter((f) => f.approvalStatus === 'pending').length;
    const suspendedBusinesses = facilities.filter((f) => f.isActive === false || f.subscription?.status === 'suspended').length;

    const activeSubs = subscriptions.filter((s) => ['active', 'trial', 'trial_free'].includes(s.status)).length;
    const expiredSubs = subscriptions.filter((s) => ['expired', 'cancelled'].includes(s.status)).length;

    const totalPitches = facilities.reduce((acc, f) => {
      if (Array.isArray(f.pitches)) return acc + f.pitches.length;
      if (typeof f.pitchCount === 'number') return acc + f.pitchCount;
      if (typeof f.fieldCount === 'number') return acc + f.fieldCount;
      return acc + 1;
    }, 0);

    const todayStr = new Date().toISOString().slice(0, 10);
    const currentMonthStr = new Date().toISOString().slice(0, 7);
    const currentYearStr = new Date().getFullYear().toString();

    const totalBookings = bookings.length;
    const todayBookings = bookings.filter((b) => {
      const dateVal = b.date || b.bookingDate || '';
      return String(dateVal).startsWith(todayStr);
    }).length;

    let dailyRevenue = 0;
    let monthlyRevenue = 0;
    let yearlyRevenue = 0;
    let totalCollected = 0;
    let pendingPaymentsTotal = 0;
    let refundedTotal = 0;
    let paidCount = 0;
    let cancelledOrRefundedCount = 0;

    payments.forEach((p) => {
      const amt = Number(p.amount) || 0;
      const d = p.paymentDate?.toDate ? p.paymentDate.toDate() : new Date(p.paymentDate || 0);
      const iso = Number.isNaN(d.getTime()) ? '' : d.toISOString();

      if (p.status === 'paid') {
        paidCount += 1;
        totalCollected += amt;
        if (iso.startsWith(todayStr)) dailyRevenue += amt;
        if (iso.startsWith(currentMonthStr)) monthlyRevenue += amt;
        if (iso.startsWith(currentYearStr)) yearlyRevenue += amt;
      } else if (p.status === 'pending') {
        pendingPaymentsTotal += amt;
      } else if (p.status === 'refunded') {
        refundedTotal += amt;
        cancelledOrRefundedCount += 1;
      } else if (p.status === 'cancelled' || p.status === 'failed') {
        cancelledOrRefundedCount += 1;
      }
    });

    const mrr = subscriptions
      .filter((s) => ['active', 'trial', 'trial_free'].includes(s.status))
      .reduce((acc, s) => {
        const custom = typeof s.customPrice === 'number' && s.customPrice > 0 ? s.customPrice : null;
        const base = custom ?? Number(s.snapshot?.monthlyPrice ?? s.monthlyPrice ?? 0);
        const disc = Number(s.discountPercent) || 0;
        return acc + base * (1 - Math.min(Math.max(disc, 0), 100) / 100);
      }, 0);

    const arr = mrr * 12;

    const nowMs = Date.now();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const upcomingRenewals = subscriptions.filter((s) => {
      if (!s.endDate) return false;
      const endMs = s.endDate?.toDate ? s.endDate.toDate().getTime() : new Date(s.endDate).getTime();
      return !Number.isNaN(endMs) && endMs >= nowMs && endMs - nowMs <= sevenDaysMs;
    }).length;

    const totalSubCycles = paidCount + cancelledOrRefundedCount;
    const renewalRate = totalSubCycles > 0 ? Math.round((paidCount / totalSubCycles) * 100) : 0;
    const churnRate = totalSubCycles > 0 ? Math.round((cancelledOrRefundedCount / totalSubCycles) * 100) : 0;

    return {
      totalUsers,
      activeUsers,
      totalBusinesses,
      pendingBusinesses,
      activeSubs,
      expiredSubs,
      suspendedBusinesses,
      totalPitches,
      totalBookings,
      todayBookings,
      dailyRevenue,
      monthlyRevenue,
      yearlyRevenue,
      pendingPaymentsTotal,
      upcomingRenewals,
      renewalRate,
      churnRate,
      totalCollected,
      refundedTotal,
      mrr,
      arr,
    };
  }, [usersList, facilities, subscriptions, bookings, payments]);

  // Grafik serileri (gerçek verilerden üretilir)
  const chartSeries = useMemo(() => {
    const bucketMap = new Map<string, { label: string; revenue: number; bookings: number }>();
    const getKey = (dateObj: Date) => {
      if (Number.isNaN(dateObj.getTime())) return null;
      if (chartRange === 'daily') {
        const k = dateObj.toISOString().slice(0, 10);
        return { key: k, label: k.slice(5) };
      }
      if (chartRange === 'weekly') {
        const startOfYear = new Date(dateObj.getFullYear(), 0, 1);
        const week = Math.ceil(((dateObj.getTime() - startOfYear.getTime()) / 86400000 + startOfYear.getDay() + 1) / 7);
        const k = `${dateObj.getFullYear()}-W${week}`;
        return { key: k, label: `H${week}` };
      }
      if (chartRange === 'yearly') {
        const k = `${dateObj.getFullYear()}`;
        return { key: k, label: k };
      }
      const k = dateObj.toISOString().slice(0, 7);
      return { key: k, label: k };
    };

    payments.forEach((p) => {
      if (p.status !== 'paid') return;
      const d = p.paymentDate?.toDate ? p.paymentDate.toDate() : new Date(p.paymentDate);
      const b = getKey(d);
      if (!b) return;
      const cur = bucketMap.get(b.key) || { label: b.label, revenue: 0, bookings: 0 };
      cur.revenue += Number(p.amount) || 0;
      bucketMap.set(b.key, cur);
    });

    bookings.forEach((bk) => {
      const d = bk.createdAt?.toDate ? bk.createdAt.toDate() : new Date(bk.date || bk.createdAt);
      const b = getKey(d);
      if (!b) return;
      const cur = bucketMap.get(b.key) || { label: b.label, revenue: 0, bookings: 0 };
      cur.bookings += 1;
      bucketMap.set(b.key, cur);
    });

    return Array.from(bucketMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-8)
      .map(([, v]) => v);
  }, [payments, bookings, chartRange]);

  // İşletme işlemleri
  const updateFacilityApproval = async (facility: any, status: 'approved' | 'rejected' | 'info_requested') => {
    if (!window.confirm(`"${facility.name || facility.id}" işletmesi için "${status}" kararını uygulamak istiyor musunuz?`)) return;
    const before = { approvalStatus: facility.approvalStatus || 'pending', isActive: facility.isActive };
    const nextActive = status === 'approved' ? true : status === 'rejected' ? false : facility.isActive;
    await updateDoc(doc(db, 'facilities', facility.id), {
      approvalStatus: status,
      isActive: nextActive,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      action: `facility_approval_${status}`,
      targetType: 'facility',
      targetId: facility.id,
      facilityId: facility.id,
      beforeValue: before,
      afterValue: { approvalStatus: status, isActive: nextActive },
    });
    notify('ok', `İşletme durumu güncellendi: ${status}`);
  };

  const toggleFacilitySuspension = async (facility: any) => {
    const nextSuspended = !(facility.isActive === false);
    const label = nextSuspended ? 'GEÇİCİ ASKIYA ALMA' : 'YENİDEN AKTİF ETME';
    if (!window.confirm(`"${facility.name || facility.id}" işletmesi için ${label} işlemini onaylıyor musunuz?`)) return;

    const before = { isActive: facility.isActive, status: facility.subscription?.status || null };
    await updateDoc(doc(db, 'facilities', facility.id), {
      isActive: !nextSuspended,
      'subscription.status': nextSuspended ? 'suspended' : 'active',
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      action: nextSuspended ? 'facility_suspend' : 'facility_activate',
      targetType: 'facility',
      targetId: facility.id,
      facilityId: facility.id,
      beforeValue: before,
      afterValue: { isActive: !nextSuspended, status: nextSuspended ? 'suspended' : 'active' },
    });
    notify('ok', nextSuspended ? 'İşletme askıya alındı.' : 'İşletme yeniden aktif edildi.');
  };

  const handleCreatePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pkgForm.name.trim()) {
      notify('err', 'Paket adı zorunludur.');
      return;
    }
    const payload = {
      name: pkgForm.name.trim(),
      description: pkgForm.description.trim(),
      currency: pkgForm.currency,
      monthlyPrice: Number(pkgForm.monthlyPrice) || 0,
      quarterlyPrice: Number(pkgForm.quarterlyPrice) || 0,
      semiannualPrice: Number(pkgForm.semiannualPrice) || 0,
      yearlyPrice: Number(pkgForm.yearlyPrice) || 0,
      trialDays: Number(pkgForm.trialDays) || 0,
      maxFacilities: Number(pkgForm.maxFacilities) || 1,
      maxStaff: Number(pkgForm.maxStaff) || 1,
      supportLevel: pkgForm.supportLevel,
      features: pkgForm.featuresText.split(',').map((s) => s.trim()).filter(Boolean),
      permissions: {
        reports: pkgForm.reports,
        advancedCalendar: pkgForm.advancedCalendar,
        campaigns: pkgForm.campaigns,
        multiBranch: pkgForm.multiBranch,
        customers: pkgForm.customers,
      },
      active: pkgForm.active,
      archived: false,
      createdAt: serverTimestamp(),
    };
    const ref = await addDoc(collection(db, 'subscriptionPackages'), payload);
    await writeAuditLog({
      action: 'package_create',
      targetType: 'subscriptionPackage',
      targetId: ref.id,
      afterValue: payload,
    });
    setPkgForm((p) => ({ ...p, name: '', description: '' }));
    notify('ok', 'Yeni abonelik paketi oluşturuldu.');
  };

  const handleAssignSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    const fac = facilities.find((f) => f.id === assignSubForm.facilityId);
    const pkg = packages.find((p) => p.id === assignSubForm.packageId);
    if (!fac || !pkg) {
      notify('err', 'Lütfen işletme ve paket seçin.');
      return;
    }
    const days = Math.max(1, Number(assignSubForm.durationDays) || 30);
    const startDate = new Date();
    const endDate = new Date(startDate.getTime() + days * 86400000);
    const customPrice = assignSubForm.customPrice !== '' ? Number(assignSubForm.customPrice) : null;
    const discountPercent = Math.min(Math.max(Number(assignSubForm.discountPercent) || 0, 0), 100);

    const snapshot = {
      packageId: pkg.id,
      name: pkg.name,
      monthlyPrice: pkg.monthlyPrice,
      currency: pkg.currency || 'TRY',
      permissions: pkg.permissions || {},
      maxFacilities: pkg.maxFacilities || 1,
      maxStaff: pkg.maxStaff || 1,
    };

    const subPayload = {
      facilityId: fac.id,
      managerUid: fac.managerUid || null,
      packageId: pkg.id,
      snapshot,
      status: assignSubForm.status,
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      customPrice,
      discountPercent,
      gracePolicy: assignSubForm.gracePolicy,
      updatedAt: serverTimestamp(),
    };

    const subRef = await addDoc(collection(db, 'subscriptions'), subPayload);
    await updateDoc(doc(db, 'facilities', fac.id), {
      subscription: {
        subscriptionId: subRef.id,
        packageId: pkg.id,
        planId: pkg.id,
        planName: pkg.name,
        status: assignSubForm.status,
        monthlyPrice: customPrice ?? pkg.monthlyPrice,
        discountPercent,
        paidUntil: endDate.toISOString(),
        gracePolicy: assignSubForm.gracePolicy,
      },
      updatedAt: serverTimestamp(),
    });

    await writeAuditLog({
      action: 'subscription_assign',
      targetType: 'subscription',
      targetId: subRef.id,
      facilityId: fac.id,
      beforeValue: fac.subscription || null,
      afterValue: subPayload,
    });

    notify('ok', `"${fac.name}" işletmesine "${pkg.name}" aboneliği tanımlandı.`);
  };

  const handleCreateManualPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const fac = facilities.find((f) => f.id === manualPayForm.facilityId);
    if (!fac || Number(manualPayForm.amount) <= 0) {
      notify('err', 'İşletme ve geçerli bir tutar girin.');
      return;
    }
    const pkg = packages.find((p) => p.id === manualPayForm.packageId);
    const txRef =
      manualPayForm.transactionRef.trim() ||
      `MAN-${fac.id.slice(0, 6).toUpperCase()}-${Date.now()}`;

    const duplicate = payments.some((p) => p.transactionRef && p.transactionRef === txRef);
    if (duplicate) {
      notify('err', 'Bu işlem numarası ile zaten bir ödeme kaydı bulunuyor (çift kayıt engellendi).');
      return;
    }

    const payPayload = {
      facilityId: fac.id,
      managerUid: fac.managerUid || null,
      packageId: pkg?.id || fac.subscription?.packageId || null,
      packageName: pkg?.name || fac.subscription?.planName || 'Manuel Kayıt',
      amount: Number(manualPayForm.amount),
      currency: 'TRY',
      paymentDate: new Date().toISOString(),
      paymentMethod: manualPayForm.paymentMethod,
      transactionRef: txRef,
      status: manualPayForm.status,
      invoiceStatus: 'not_issued', // Gerçek e-fatura entegrasyonu bağlanana kadar yasal fatura kesilmiş gösterilmez
      adminUid: authUser?.uid || '',
      note: manualPayForm.note.trim(),
      createdAt: serverTimestamp(),
    };

    const ref = await addDoc(collection(db, 'platformPayments'), payPayload);
    await writeAuditLog({
      action: 'payment_manual_create',
      targetType: 'platformPayment',
      targetId: ref.id,
      facilityId: fac.id,
      afterValue: payPayload,
    });

    setManualPayForm((p) => ({ ...p, amount: 0, transactionRef: '', note: '' }));
    notify('ok', 'Manuel ödeme kaydı oluşturuldu.');
  };

  const handleUpdateUserStatus = async (u: any, nextStatus: 'active' | 'restricted' | 'closed') => {
    if (!window.confirm(`"${u.displayName || u.email || u.id}" kullanıcısının durumunu "${nextStatus}" yapmak istiyor musunuz?`)) return;
    const before = { accountStatus: u.accountStatus || 'active' };
    await updateDoc(doc(db, 'users', u.id), {
      accountStatus: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      action: `user_status_${nextStatus}`,
      targetType: 'user',
      targetId: u.id,
      beforeValue: before,
      afterValue: { accountStatus: nextStatus },
    });
    notify('ok', `Kullanıcı durumu güncellendi: ${nextStatus}`);
  };

  const handleCreateAd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adForm.title.trim()) return;
    const payload = {
      title: adForm.title.trim(),
      placement: adForm.placement,
      facilityId: adForm.facilityId || null,
      startDate: adForm.startDate || null,
      endDate: adForm.endDate || null,
      active: adForm.active,
      impressions: 0,
      clicks: 0,
      createdAt: serverTimestamp(),
    };
    const ref = await addDoc(collection(db, 'platformAds'), payload);
    await writeAuditLog({ action: 'ad_create', targetType: 'platformAd', targetId: ref.id, afterValue: payload });
    setAdForm((p) => ({ ...p, title: '' }));
    notify('ok', 'Reklam alanı eklendi.');
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annForm.title.trim() || !annForm.message.trim()) return;
    const payload = {
      title: annForm.title.trim(),
      message: annForm.message.trim(),
      targetType: annForm.targetType,
      targetIds: annForm.targetIdsText.split(',').map((s) => s.trim()).filter(Boolean),
      createdBy: authUser?.uid || '',
      createdAt: serverTimestamp(),
    };
    const ref = await addDoc(collection(db, 'announcements'), payload);
    await writeAuditLog({ action: 'announcement_create', targetType: 'announcement', targetId: ref.id, afterValue: payload });
    setAnnForm((p) => ({ ...p, title: '', message: '', targetIdsText: '' }));
    notify('ok', 'Duyuru yayınlandı.');
  };

  const handleReplyTicket = async (ticket: any) => {
    const text = (ticketReplyMap[ticket.id] || '').trim();
    if (!text) return;
    const existingReplies = Array.isArray(ticket.replies) ? ticket.replies : [];
    const nextReplies = [
      ...existingReplies,
      {
        senderUid: authUser?.uid || '',
        senderRole: effectiveStaffRole,
        message: text,
        createdAt: new Date().toISOString(),
      },
    ];
    await updateDoc(doc(db, 'supportTickets', ticket.id), {
      replies: nextReplies,
      status: 'waiting_reply',
      assignedAdminUid: ticket.assignedAdminUid || authUser?.uid || '',
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      action: 'support_ticket_reply',
      targetType: 'supportTicket',
      targetId: ticket.id,
      afterValue: { status: 'waiting_reply', replyCount: nextReplies.length },
    });
    setTicketReplyMap((prev) => ({ ...prev, [ticket.id]: '' }));
    notify('ok', 'Destek yanıtı kaydedildi.');
  };

  const handleAssignStaffRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (effectiveStaffRole !== 'super_admin') {
      notify('err', 'Yönetici rol atama yalnızca Super Admin yetkisine açıktır.');
      return;
    }
    const target = usersList.find((u) => u.id === staffForm.targetUserId);
    if (!target) return;
    if (!window.confirm(`"${target.email || target.id}" hesabına "${ROLE_LABELS[staffForm.staffRole]}" rolünü vermek istiyor musunuz?`)) return;

    const before = { role: target.role || null, staffRole: target.staffRole || null, isAdmin: Boolean(target.isAdmin) };
    await updateDoc(doc(db, 'users', target.id), {
      role: staffForm.active ? 'admin' : 'player',
      isAdmin: staffForm.active,
      staffRole: staffForm.active ? staffForm.staffRole : null,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      action: 'admin_role_update',
      targetType: 'user',
      targetId: target.id,
      beforeValue: before,
      afterValue: { role: staffForm.active ? 'admin' : 'player', staffRole: staffForm.active ? staffForm.staffRole : null },
    });
    notify('ok', 'Yönetici rolü güncellendi.');
  };

  const handleSavePlatformConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.confirm('Platform genel ayarlarını güncellemek istiyor musunuz?')) return;
    const before = { ...platformConfig };
    await setDoc(
      doc(db, 'platformConfig', 'global'),
      {
        ...platformConfig,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await writeAuditLog({
      action: 'platform_config_update',
      targetType: 'platformConfig',
      targetId: 'global',
      beforeValue: before,
      afterValue: platformConfig,
    });
    notify('ok', 'Sistem ayarları kaydedildi.');
  };

  const exportAnalyticsCSV = () => {
    const rows = [
      ['Metrik', 'Deger'],
      ['Toplam Kullanici', String(metrics.totalUsers)],
      ['Aktif Kullanici', String(metrics.activeUsers)],
      ['Toplam Isletme', String(metrics.totalBusinesses)],
      ['Onay Bekleyen Isletme', String(metrics.pendingBusinesses)],
      ['Aktif Abonelik', String(metrics.activeSubs)],
      ['Toplam Rezervasyon', String(metrics.totalBookings)],
      ['Bugunku Rezervasyon', String(metrics.todayBookings)],
      ['Gunluk Gelir (TRY)', String(metrics.dailyRevenue)],
      ['Aylik Gelir (TRY)', String(metrics.monthlyRevenue)],
      ['Yillik Gelir (TRY)', String(metrics.yearlyRevenue)],
      ['MRR (TRY)', String(Math.round(metrics.mrr))],
      ['ARR (TRY)', String(Math.round(metrics.arr))],
    ];
    const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(';')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kadrokur-rapor-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify('ok', 'Rapor CSV dosyası indirildi.');
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#050814] text-slate-200 flex items-center justify-center">
        <div className="px-6 py-4 rounded-xl bg-[#0b132b] border border-emerald-500/30 text-sm">
          Yetki ve oturum doğrulanıyor...
        </div>
      </div>
    );
  }

  if (!isAuthorizedAdmin) {
    return (
      <div className="min-h-screen bg-[#050814] text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-2xl bg-[#0a1128] border border-red-500/30 p-6 shadow-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-500/10 text-red-300 text-xs font-semibold mb-4">
            Erişim Reddedildi
          </div>
          <h1 className="text-xl font-bold text-white mb-2">KadroKur Super Admin Merkezi</h1>
          <p className="text-sm text-slate-400 leading-relaxed mb-5">
            Bu panel yalnızca sunucu ve veritabanı tarafında yetkili yönetici rolüne sahip hesaplar içindir. Normal kullanıcı veya işletme hesaplarıyla erişim sağlanamaz.
          </p>
          <div className="text-xs text-slate-500 bg-[#050814] p-3 rounded-lg border border-slate-800 mb-5">
            Aktif Oturum: {authUser?.email || 'Giriş yapılmamış'}
          </div>
          {onExitToApp && (
            <button
              onClick={onExitToApp}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition"
            >
              KadroKur Ana Ekranına Dön
            </button>
          )}
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: NavTab; label: string; badge?: number }> = [
    { id: 'overview', label: 'Genel Bakış' },
    { id: 'businesses', label: 'İşletme Yönetimi', badge: facilities.length },
    { id: 'approvals', label: 'Onay Merkezi', badge: metrics.pendingBusinesses },
    { id: 'packages', label: 'Paketler' },
    { id: 'subscriptions', label: 'İşletme Abonelikleri' },
    { id: 'payments', label: 'Ödeme & Tahsilat' },
    { id: 'finance', label: 'Fatura & Finans' },
    { id: 'users', label: 'Kullanıcılar', badge: usersList.length },
    { id: 'bookings', label: 'Rezervasyonlar' },
    { id: 'ads', label: 'Reklam & Promosyon' },
    { id: 'announcements', label: 'Duyuru Merkezi' },
    { id: 'support', label: 'Destek & Şikâyet', badge: tickets.filter((t) => t.status !== 'resolved').length },
    { id: 'staff', label: 'Personel Yetkileri' },
    { id: 'settings', label: 'Sistem Ayarları' },
    { id: 'audit', label: 'İşlem Geçmişi' },
  ].filter((item) => canAccessTab(item.id));

  const filteredFacilities = facilities.filter((f) => {
    const q = bizSearch.trim().toLowerCase();
    const matchQ =
      !q ||
      String(f.name || '').toLowerCase().includes(q) ||
      String(f.city || '').toLowerCase().includes(q) ||
      String(f.district || '').toLowerCase().includes(q) ||
      String(f.email || '').toLowerCase().includes(q);
    const matchCity = bizCityFilter === 'all' || f.city === bizCityFilter;
    const subStatus = f.subscription?.status || 'none';
    const matchStatus =
      bizStatusFilter === 'all' ||
      (bizStatusFilter === 'suspended' && (f.isActive === false || subStatus === 'suspended')) ||
      (bizStatusFilter === 'pending' && f.approvalStatus === 'pending') ||
      subStatus === bizStatusFilter;
    return matchQ && matchCity && matchStatus;
  });

  const filteredUsers = usersList.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    const matchQ =
      !q ||
      String(u.displayName || '').toLowerCase().includes(q) ||
      String(u.email || '').toLowerCase().includes(q);
    const r = u.role || 'player';
    const matchRole = userRoleFilter === 'all' || r === userRoleFilter;
    return matchQ && matchRole;
  });

  const filteredBookings = bookings.filter((b) => {
    const q = bookingSearch.trim().toLowerCase();
    const matchQ =
      !q ||
      String(b.facilityName || b.facilityId || '').toLowerCase().includes(q) ||
      String(b.customerName || b.userEmail || '').toLowerCase().includes(q);
    const matchSt = bookingStatusFilter === 'all' || (b.status || 'confirmed') === bookingStatusFilter;
    return matchQ && matchSt;
  });

  const selectedFacility = facilities.find((f) => f.id === selectedFacilityId) || null;
  const selectedUser = usersList.find((u) => u.id === selectedUserId) || null;
  const uniqueCities = Array.from(new Set(facilities.map((f) => f.city).filter(Boolean)));
  const maxChartRev = Math.max(1, ...chartSeries.map((x) => x.revenue));
  const maxChartBook = Math.max(1, ...chartSeries.map((x) => x.bookings));

  return (
    <div className="min-h-screen bg-[#050814] text-slate-100 flex flex-col">
      {/* Üst Bar */}
      <header className="sticky top-0 z-30 bg-[#080e21]/95 backdrop-blur border-b border-slate-800/80 px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="lg:hidden px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs"
          >
            Menü
          </button>
          <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_12px_#34d399]" />
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold tracking-tight text-white text-base">
                {platformConfig.platformName || 'KadroKur'}
              </span>
              <span className="px-2 py-0.5 text-[11px] font-semibold rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                SUPER ADMIN
              </span>
            </div>
            <p className="text-[11px] text-slate-400 hidden sm:block">
              Platform Sahibi Merkezi Yönetim Paneli
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <button
            onClick={exportAnalyticsCSV}
            className="px-3 py-1.5 rounded-lg bg-[#0d1836] hover:bg-[#13224b] border border-slate-700/80 text-xs text-slate-200 transition"
          >
            Rapor İndir (CSV)
          </button>
          {onExitToApp && (
            <button
              onClick={onExitToApp}
              className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-medium transition"
            >
              Uygulamaya Dön
            </button>
          )}
          <div className="text-right hidden md:block">
            <div className="text-xs font-medium text-white">{authUser?.email}</div>
            <div className="text-[11px] text-emerald-400">
              {effectiveStaffRole ? ROLE_LABELS[effectiveStaffRole] : ''}
            </div>
          </div>
        </div>
      </header>

      {statusBanner && (
        <div
          className={`px-4 py-2.5 text-xs font-medium border-b ${
            statusBanner.type === 'ok'
              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200'
              : 'bg-red-500/15 border-red-500/30 text-red-200'
          }`}
        >
          {statusBanner.text}
        </div>
      )}

      <div className="flex-1 flex relative">
        {/* Sol Menü */}
        <aside
          className={`${
            mobileMenuOpen ? 'fixed inset-y-14 left-0 z-40 w-64 block' : 'hidden'
          } lg:block lg:w-64 shrink-0 bg-[#070c1d] border-r border-slate-800/80 p-3 overflow-y-auto`}
        >
          <div className="space-y-1">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition ${
                    active
                      ? 'bg-emerald-500 text-slate-950 font-semibold shadow-sm'
                      : 'text-slate-300 hover:bg-[#0d1630] hover:text-white'
                  }`}
                >
                  <span>{item.label}</span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                        active ? 'bg-slate-950/20 text-slate-950' : 'bg-slate-800 text-emerald-300'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Ana İçerik */}
        <main className="flex-1 p-4 sm:p-6 overflow-x-hidden space-y-6">
          {activeTab === 'overview' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
                {[
                  { label: 'Toplam Kullanıcı', val: metrics.totalUsers },
                  { label: 'Aktif Kullanıcı', val: metrics.activeUsers },
                  { label: 'Toplam İşletme', val: metrics.totalBusinesses },
                  { label: 'Onay Bekleyen İşletme', val: metrics.pendingBusinesses },
                  { label: 'Aktif Abonelik', val: metrics.activeSubs },
                  { label: 'Süresi Dolmuş / İptal', val: metrics.expiredSubs },
                  { label: 'Askıya Alınan İşletme', val: metrics.suspendedBusinesses },
                  { label: 'Toplam Halı Saha', val: metrics.totalPitches },
                  { label: 'Toplam Rezervasyon', val: metrics.totalBookings },
                  { label: 'Bugünkü Rezervasyon', val: metrics.todayBookings },
                  { label: 'Günlük Gelir', val: formatTRY(metrics.dailyRevenue) },
                  { label: 'Aylık Gelir', val: formatTRY(metrics.monthlyRevenue) },
                  { label: 'Yıllık Gelir', val: formatTRY(metrics.yearlyRevenue) },
                  { label: 'Bekleyen Ödemeler', val: formatTRY(metrics.pendingPaymentsTotal) },
                  { label: 'Yaklaşan Yenileme (7g)', val: metrics.upcomingRenewals },
                  { label: 'Yenileme Oranı', val: `%${metrics.renewalRate}` },
                ].map((card) => (
                  <div
                    key={card.label}
                    className="rounded-xl bg-[#091026] border border-slate-800/90 p-4 hover:border-emerald-500/30 transition"
                  >
                    <div className="text-[11px] text-slate-400">{card.label}</div>
                    <div className="text-lg sm:text-xl font-bold text-white mt-1">{card.val}</div>
                  </div>
                ))}
              </div>

              {/* Gerçek Verili Grafik Paneli */}
              <div className="rounded-2xl bg-[#091026] border border-slate-800/90 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                  <div>
                    <h2 className="text-sm font-bold text-white">Gelir ve Rezervasyon Gelişimi</h2>
                    <p className="text-xs text-slate-400">Gerçek ödeme ve rezervasyon kayıtlarından hesaplanır</p>
                  </div>
                  <div className="flex gap-1.5">
                    {(['daily', 'weekly', 'monthly', 'yearly'] as const).map((r) => (
                      <button
                        key={r}
                        onClick={() => setChartRange(r)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                          chartRange === r ? 'bg-emerald-500 text-slate-950' : 'bg-slate-900 text-slate-300'
                        }`}
                      >
                        {r === 'daily' ? 'Günlük' : r === 'weekly' ? 'Haftalık' : r === 'monthly' ? 'Aylık' : 'Yıllık'}
                      </button>
                    ))}
                  </div>
                </div>

                {chartSeries.length === 0 ? (
                  <div className="text-xs text-slate-500 py-8 text-center">
                    Seçilen periyotta henüz kayıtlı ödeme veya rezervasyon verisi bulunmuyor.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 items-end pt-4">
                    {chartSeries.map((pt) => {
                      const revPct = Math.max(6, Math.round((pt.revenue / maxChartRev) * 100));
                      const bkPct = Math.max(6, Math.round((pt.bookings / maxChartBook) * 100));
                      return (
                        <div key={pt.label} className="flex flex-col items-center gap-2">
                          <div className="w-full h-36 flex items-end justify-center gap-1.5 bg-[#050917] rounded-lg p-2 border border-slate-800/70">
                            <div
                              title={`Gelir: ${formatTRY(pt.revenue)}`}
                              style={{ height: `${revPct}%` }}
                              className="w-3 rounded-t bg-emerald-400 transition-all"
                            />
                            <div
                              title={`Rezervasyon: ${pt.bookings}`}
                              style={{ height: `${bkPct}%` }}
                              className="w-3 rounded-t bg-sky-400 transition-all"
                            />
                          </div>
                          <span className="text-[11px] text-slate-400">{pt.label}</span>
                          <span className="text-[10px] text-emerald-300">{formatTRY(pt.revenue)}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {(activeTab === 'businesses' || activeTab === 'approvals') && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-bold text-white">
                  {activeTab === 'approvals' ? 'İşletme Onay ve Doğrulama Merkezi' : 'Tüm İşletmeler'}
                </h2>
                <div className="flex flex-wrap gap-2">
                  <input
                    value={bizSearch}
                    onChange={(e) => setBizSearch(e.target.value)}
                    placeholder="İşletme, şehir, ilçe ara..."
                    className="px-3 py-1.5 rounded-lg bg-[#091026] border border-slate-700 text-xs text-white"
                  />
                  <select
                    value={bizCityFilter}
                    onChange={(e) => setBizCityFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-lg bg-[#091026] border border-slate-700 text-xs text-white"
                  >
                    <option value="all">Tüm Şehirler</option>
                    {uniqueCities.map((c) => (
                      <option key={String(c)} value={String(c)}>
                        {String(c)}
                      </option>
                    ))}
                  </select>
                  <select
                    value={bizStatusFilter}
                    onChange={(e) => setBizStatusFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-lg bg-[#091026] border border-slate-700 text-xs text-white"
                  >
                    <option value="all">Tüm Durumlar</option>
                    <option value="pending">Onay Bekleyen</option>
                    <option value="active">Aktif Abonelik</option>
                    <option value="expired">Süresi Dolmuş</option>
                    <option value="suspended">Askıya Alınmış</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#091026]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0d1633] text-slate-300 border-b border-slate-800">
                    <tr>
                      <th className="p-3">İşletme Adı</th>
                      <th className="p-3">Şehir / İlçe</th>
                      <th className="p-3">İletişim</th>
                      <th className="p-3">Onay</th>
                      <th className="p-3">Abonelik</th>
                      <th className="p-3">Bitiş</th>
                      <th className="p-3">İşlemler</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {(activeTab === 'approvals'
                      ? filteredFacilities.filter((f) => (f.approvalStatus || 'pending') === 'pending')
                      : filteredFacilities
                    ).map((f) => (
                      <tr key={f.id} className="hover:bg-[#0d1630]">
                        <td className="p-3 font-semibold text-white">
                          <button
                            onClick={() => setSelectedFacilityId(f.id)}
                            className="hover:text-emerald-300 underline decoration-dotted text-left"
                          >
                            {f.name || f.id}
                          </button>
                        </td>
                        <td className="p-3 text-slate-300">
                          {f.city || '—'} / {f.district || '—'}
                        </td>
                        <td className="p-3 text-slate-400">{maskPhone(f.phone)}</td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200">
                            {f.approvalStatus || 'approved'}
                          </span>
                        </td>
                        <td className="p-3 text-emerald-300">
                          {f.subscription?.planName || 'Standart'} ({f.subscription?.status || 'active'})
                        </td>
                        <td className="p-3 text-slate-300">{formatDateTR(f.subscription?.paidUntil)}</td>
                        <td className="p-3 flex flex-wrap gap-1.5">
                          <button
                            onClick={() => updateFacilityApproval(f, 'approved')}
                            className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30"
                          >
                            Onayla
                          </button>
                          <button
                            onClick={() => updateFacilityApproval(f, 'info_requested')}
                            className="px-2 py-1 rounded bg-amber-500/20 text-amber-300 hover:bg-amber-500/30"
                          >
                            Bilgi İste
                          </button>
                          <button
                            onClick={() => updateFacilityApproval(f, 'rejected')}
                            className="px-2 py-1 rounded bg-red-500/20 text-red-300 hover:bg-red-500/30"
                          >
                            Reddet
                          </button>
                          <button
                            onClick={() => toggleFacilitySuspension(f)}
                            className="px-2 py-1 rounded bg-slate-800 text-slate-200 hover:bg-slate-700"
                          >
                            {f.isActive === false ? 'Aktif Et' : 'Askıya Al'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedFacility && (
                <div className="rounded-2xl bg-[#091026] border border-emerald-500/30 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white">
                      İşletme Detayı: {selectedFacility.name || selectedFacility.id}
                    </h3>
                    <button
                      onClick={() => setSelectedFacilityId(null)}
                      className="text-xs text-slate-400 hover:text-white"
                    >
                      Kapat
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-300">
                    <div>Yönetici UID: {selectedFacility.managerUid || '—'}</div>
                    <div>Adres: {selectedFacility.address || '—'}</div>
                    <div>
                      İlgili Rezervasyon Sayısı:{' '}
                      {bookings.filter((b) => b.facilityId === selectedFacility.id).length}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'packages' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form
                onSubmit={handleCreatePackage}
                className="rounded-2xl bg-[#091026] border border-slate-800 p-5 space-y-3"
              >
                <h2 className="text-sm font-bold text-white">Yeni Abonelik Paketi Oluştur</h2>
                <input
                  value={pkgForm.name}
                  onChange={(e) => setPkgForm({ ...pkgForm, name: e.target.value })}
                  placeholder="Paket Adı (ör. Pro Halı Saha)"
                  className="w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-xs"
                />
                <input
                  value={pkgForm.description}
                  onChange={(e) => setPkgForm({ ...pkgForm, description: e.target.value })}
                  placeholder="Paket Açıklaması"
                  className="w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs text-slate-400">
                    Aylık Fiyat (TRY)
                    <input
                      type="number"
                      value={pkgForm.monthlyPrice}
                      onChange={(e) => setPkgForm({ ...pkgForm, monthlyPrice: Number(e.target.value) })}
                      className="mt-1 w-full px-3 py-1.5 rounded-lg bg-[#050917] border border-slate-700 text-white"
                    />
                  </label>
                  <label className="text-xs text-slate-400">
                    3 Aylık Fiyat (TRY)
                    <input
                      type="number"
                      value={pkgForm.quarterlyPrice}
                      onChange={(e) => setPkgForm({ ...pkgForm, quarterlyPrice: Number(e.target.value) })}
                      className="mt-1 w-full px-3 py-1.5 rounded-lg bg-[#050917] border border-slate-700 text-white"
                    />
                  </label>
                  <label className="text-xs text-slate-400">
                    6 Aylık Fiyat (TRY)
                    <input
                      type="number"
                      value={pkgForm.semiannualPrice}
                      onChange={(e) => setPkgForm({ ...pkgForm, semiannualPrice: Number(e.target.value) })}
                      className="mt-1 w-full px-3 py-1.5 rounded-lg bg-[#050917] border border-slate-700 text-white"
                    />
                  </label>
                  <label className="text-xs text-slate-400">
                    Yıllık Fiyat (TRY)
                    <input
                      type="number"
                      value={pkgForm.yearlyPrice}
                      onChange={(e) => setPkgForm({ ...pkgForm, yearlyPrice: Number(e.target.value) })}
                      className="mt-1 w-full px-3 py-1.5 rounded-lg bg-[#050917] border border-slate-700 text-white"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <label className="text-xs text-slate-400">
                    Deneme (Gün)
                    <input
                      type="number"
                      value={pkgForm.trialDays}
                      onChange={(e) => setPkgForm({ ...pkgForm, trialDays: Number(e.target.value) })}
                      className="mt-1 w-full px-3 py-1.5 rounded-lg bg-[#050917] border border-slate-700 text-white"
                    />
                  </label>
                  <label className="text-xs text-slate-400">
                    Maks. Saha
                    <input
                      type="number"
                      value={pkgForm.maxFacilities}
                      onChange={(e) => setPkgForm({ ...pkgForm, maxFacilities: Number(e.target.value) })}
                      className="mt-1 w-full px-3 py-1.5 rounded-lg bg-[#050917] border border-slate-700 text-white"
                    />
                  </label>
                  <label className="text-xs text-slate-400">
                    Maks. Personel
                    <input
                      type="number"
                      value={pkgForm.maxStaff}
                      onChange={(e) => setPkgForm({ ...pkgForm, maxStaff: Number(e.target.value) })}
                      className="mt-1 w-full px-3 py-1.5 rounded-lg bg-[#050917] border border-slate-700 text-white"
                    />
                  </label>
                </div>
                <input
                  value={pkgForm.featuresText}
                  onChange={(e) => setPkgForm({ ...pkgForm, featuresText: e.target.value })}
                  placeholder="Özellikler (virgülle ayırın)"
                  className="w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-xs"
                />
                <div className="flex flex-wrap gap-3 text-xs text-slate-300">
                  {(
                    [
                      ['reports', 'Raporlama'],
                      ['advancedCalendar', 'Gelişmiş Takvim'],
                      ['campaigns', 'Kampanya'],
                      ['multiBranch', 'Çoklu Şube'],
                      ['customers', 'Müşteri Yönetimi'],
                    ] as const
                  ).map(([k, lbl]) => (
                    <label key={k} className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={pkgForm[k]}
                        onChange={(e) => setPkgForm({ ...pkgForm, [k]: e.target.checked })}
                      />
                      {lbl}
                    </label>
                  ))}
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs"
                >
                  Paketi Kaydet
                </button>
              </form>

              <div className="space-y-3">
                <h2 className="text-sm font-bold text-white">Tanımlı Paketler ({packages.length})</h2>
                {packages.map((pkg) => (
                  <div
                    key={pkg.id}
                    className="rounded-xl bg-[#091026] border border-slate-800 p-4 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-semibold text-sm text-white">{pkg.name}</div>
                      <div className="text-xs text-emerald-300 mt-0.5">
                        Aylık: {formatTRY(pkg.monthlyPrice || 0)} • Deneme: {pkg.trialDays || 0} gün • Saha:{' '}
                        {pkg.maxFacilities || 1}
                      </div>
                    </div>
                    <button
                      onClick={async () => {
                        const nextAct = !pkg.active;
                        await updateDoc(doc(db, 'subscriptionPackages', pkg.id), { active: nextAct });
                        await writeAuditLog({
                          action: 'package_toggle_active',
                          targetType: 'subscriptionPackage',
                          targetId: pkg.id,
                          beforeValue: { active: pkg.active },
                          afterValue: { active: nextAct },
                        });
                      }}
                      className={`px-3 py-1 rounded-lg text-xs font-medium ${
                        pkg.active ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {pkg.active ? 'Aktif' : 'Pasif'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'subscriptions' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form
                onSubmit={handleAssignSubscription}
                className="rounded-2xl bg-[#091026] border border-slate-800 p-5 space-y-3"
              >
                <h2 className="text-sm font-bold text-white">İşletmeye Abonelik / Deneme / İndirim Tanımla</h2>
                <select
                  value={assignSubForm.facilityId}
                  onChange={(e) => setAssignSubForm({ ...assignSubForm, facilityId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-xs text-white"
                >
                  <option value="">İşletme Seçin</option>
                  {facilities.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name || f.id} ({f.city || '—'})
                    </option>
                  ))}
                </select>
                <select
                  value={assignSubForm.packageId}
                  onChange={(e) => setAssignSubForm({ ...assignSubForm, packageId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-xs text-white"
                >
                  <option value="">Paket Seçin</option>
                  {packages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatTRY(p.monthlyPrice || 0)}/ay)
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs text-slate-400">
                    Abonelik Durumu
                    <select
                      value={assignSubForm.status}
                      onChange={(e) => setAssignSubForm({ ...assignSubForm, status: e.target.value })}
                      className="mt-1 w-full px-3 py-1.5 rounded-lg bg-[#050917] border border-slate-700 text-white"
                    >
                      <option value="trial">Deneme Süresi</option>
                      <option value="active">Aktif</option>
                      <option value="pending_payment">Ödeme Bekliyor</option>
                      <option value="expiring_soon">Süresi Dolmak Üzere</option>
                      <option value="expired">Süresi Dolmuş</option>
                      <option value="suspended">Askıya Alınmış</option>
                      <option value="cancelled">İptal Edilmiş</option>
                    </select>
                  </label>
                  <label className="text-xs text-slate-400">
                    Süre (Gün)
                    <input
                      type="number"
                      value={assignSubForm.durationDays}
                      onChange={(e) => setAssignSubForm({ ...assignSubForm, durationDays: Number(e.target.value) })}
                      className="mt-1 w-full px-3 py-1.5 rounded-lg bg-[#050917] border border-slate-700 text-white"
                    />
                  </label>
                  <label className="text-xs text-slate-400">
                    Özel Fiyat (Opsiyonel)
                    <input
                      type="number"
                      value={assignSubForm.customPrice}
                      onChange={(e) => setAssignSubForm({ ...assignSubForm, customPrice: e.target.value })}
                      placeholder="Paket fiyatı"
                      className="mt-1 w-full px-3 py-1.5 rounded-lg bg-[#050917] border border-slate-700 text-white"
                    />
                  </label>
                  <label className="text-xs text-slate-400">
                    İndirim (%)
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={assignSubForm.discountPercent}
                      onChange={(e) => setAssignSubForm({ ...assignSubForm, discountPercent: Number(e.target.value) })}
                      className="mt-1 w-full px-3 py-1.5 rounded-lg bg-[#050917] border border-slate-700 text-white"
                    />
                  </label>
                </div>
                <label className="block text-xs text-slate-400">
                  Gecikme Erişim Kuralı
                  <select
                    value={assignSubForm.gracePolicy}
                    onChange={(e) => setAssignSubForm({ ...assignSubForm, gracePolicy: e.target.value })}
                    className="mt-1 w-full px-3 py-1.5 rounded-lg bg-[#050917] border border-slate-700 text-white"
                  >
                    <option value="readonly_calendar">Yalnızca Takvim Görüntüleme (Veriler Silinmez)</option>
                    <option value="full_access">Geçici Tam Erişim</option>
                    <option value="restricted_campaigns">Kampanya ve Yeni Kayıt Kısıtlı</option>
                  </select>
                </label>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs"
                >
                  Aboneliği Uygula
                </button>
              </form>

              <div className="space-y-3">
                <h2 className="text-sm font-bold text-white">Abonelik Kayıtları ({subscriptions.length})</h2>
                {subscriptions.map((s) => (
                  <div key={s.id} className="rounded-xl bg-[#091026] border border-slate-800 p-4 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">{s.snapshot?.name || s.packageId}</span>
                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">{s.status}</span>
                    </div>
                    <div className="text-slate-400">Tesis ID: {s.facilityId}</div>
                    <div className="text-slate-300">
                      Başlangıç: {formatDateTR(s.startDate)} • Bitiş: {formatDateTR(s.endDate)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(activeTab === 'payments' || activeTab === 'finance') && (
            <div className="space-y-6">
              {activeTab === 'finance' && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl bg-[#091026] border border-slate-800 p-4">
                    <div className="text-xs text-slate-400">Tahsil Edilen Gelir</div>
                    <div className="text-lg font-bold text-emerald-400 mt-1">{formatTRY(metrics.totalCollected)}</div>
                  </div>
                  <div className="rounded-xl bg-[#091026] border border-slate-800 p-4">
                    <div className="text-xs text-slate-400">Bekleyen Tahsilat</div>
                    <div className="text-lg font-bold text-amber-300 mt-1">
                      {formatTRY(metrics.pendingPaymentsTotal)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#091026] border border-slate-800 p-4">
                    <div className="text-xs text-slate-400">Aylık Tekrar Eden (MRR)</div>
                    <div className="text-lg font-bold text-white mt-1">{formatTRY(metrics.mrr)}</div>
                  </div>
                  <div className="rounded-xl bg-[#091026] border border-slate-800 p-4">
                    <div className="text-xs text-slate-400">Yıllık Tekrar Eden (ARR)</div>
                    <div className="text-lg font-bold text-white mt-1">{formatTRY(metrics.arr)}</div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <form
                  onSubmit={handleCreateManualPayment}
                  className="rounded-2xl bg-[#091026] border border-slate-800 p-5 space-y-3"
                >
                  <h2 className="text-sm font-bold text-white">Manuel Ödeme / Tahsilat Kaydı</h2>
                  <p className="text-[11px] text-slate-400">
                    Online ödeme sağlayıcısı veya e-fatura entegrasyonu bağlanana kadar kayıtlar manuel ve entegrasyon-hazır tutulur.
                  </p>
                  <select
                    value={manualPayForm.facilityId}
                    onChange={(e) => setManualPayForm({ ...manualPayForm, facilityId: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-xs text-white"
                  >
                    <option value="">İşletme Seçin</option>
                    {facilities.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name || f.id}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    value={manualPayForm.amount}
                    onChange={(e) => setManualPayForm({ ...manualPayForm, amount: Number(e.target.value) })}
                    placeholder="Tutar (TRY)"
                    className="w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-xs text-white"
                  />
                  <select
                    value={manualPayForm.paymentMethod}
                    onChange={(e) => setManualPayForm({ ...manualPayForm, paymentMethod: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-xs text-white"
                  >
                    <option value="manual_transfer">Havale / EFT (Manuel)</option>
                    <option value="manual_cash">Nakit Tahsilat (Manuel)</option>
                  </select>
                  <select
                    value={manualPayForm.status}
                    onChange={(e) => setManualPayForm({ ...manualPayForm, status: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-xs text-white"
                  >
                    <option value="paid">Ödendi</option>
                    <option value="pending">Bekliyor</option>
                    <option value="failed">Başarısız</option>
                    <option value="refunded">İade Edildi</option>
                    <option value="cancelled">İptal Edildi</option>
                  </select>
                  <input
                    value={manualPayForm.transactionRef}
                    onChange={(e) => setManualPayForm({ ...manualPayForm, transactionRef: e.target.value })}
                    placeholder="İşlem No (boş bırakılırsa otomatik üretilir)"
                    className="w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-xs text-white"
                  />
                  <input
                    value={manualPayForm.note}
                    onChange={(e) => setManualPayForm({ ...manualPayForm, note: e.target.value })}
                    placeholder="Açıklama / Makbuz Notu"
                    className="w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-xs text-white"
                  />
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs"
                  >
                    Ödeme Kaydı Oluştur
                  </button>
                </form>

                <div className="lg:col-span-2 overflow-x-auto rounded-2xl border border-slate-800 bg-[#091026]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#0d1633] text-slate-300 border-b border-slate-800">
                      <tr>
                        <th className="p-3">İşlem No</th>
                        <th className="p-3">Paket</th>
                        <th className="p-3">Tutar</th>
                        <th className="p-3">Durum</th>
                        <th className="p-3">Fatura</th>
                        <th className="p-3">Tarih</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {payments.map((p) => (
                        <tr key={p.id}>
                          <td className="p-3 font-mono text-slate-300">{p.transactionRef || p.id.slice(0, 8)}</td>
                          <td className="p-3 text-white">{p.packageName || '—'}</td>
                          <td className="p-3 text-emerald-300 font-semibold">{formatTRY(Number(p.amount) || 0)}</td>
                          <td className="p-3 text-slate-200">{p.status}</td>
                          <td className="p-3 text-slate-400">Entegrasyon Bekliyor</td>
                          <td className="p-3 text-slate-400">{formatDateTR(p.paymentDate)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'users' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-bold text-white">Kullanıcı ve Üye Yönetimi (KVKK Maskeli)</h2>
                <div className="flex gap-2">
                  <input
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Ad veya e-posta ara..."
                    className="px-3 py-1.5 rounded-lg bg-[#091026] border border-slate-700 text-xs text-white"
                  />
                  <select
                    value={userRoleFilter}
                    onChange={(e) => setUserRoleFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-lg bg-[#091026] border border-slate-700 text-xs text-white"
                  >
                    <option value="all">Tüm Roller</option>
                    <option value="player">Normal Kullanıcı</option>
                    <option value="facility_owner">İşletme Sahibi</option>
                    <option value="admin">Yönetici</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#091026]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0d1633] text-slate-300 border-b border-slate-800">
                    <tr>
                      <th className="p-3">Ad Soyad</th>
                      <th className="p-3">E-posta</th>
                      <th className="p-3">Telefon</th>
                      <th className="p-3">Rol</th>
                      <th className="p-3">Durum</th>
                      <th className="p-3">İşlem</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {filteredUsers.map((u) => (
                      <tr key={u.id}>
                        <td className="p-3 font-medium text-white">
                          <button onClick={() => setSelectedUserId(u.id)} className="hover:text-emerald-300">
                            {u.displayName || 'İsimsiz Üye'}
                          </button>
                        </td>
                        <td className="p-3 text-slate-300">{u.email || '—'}</td>
                        <td className="p-3 text-slate-400">{maskPhone(u.phone)}</td>
                        <td className="p-3 text-slate-300">{u.role || 'player'}</td>
                        <td className="p-3 text-emerald-300">{u.accountStatus || 'active'}</td>
                        <td className="p-3 flex gap-1.5">
                          <button
                            onClick={() => handleUpdateUserStatus(u, 'restricted')}
                            className="px-2 py-1 rounded bg-amber-500/20 text-amber-300"
                          >
                            Kısıtla
                          </button>
                          <button
                            onClick={() => handleUpdateUserStatus(u, 'active')}
                            className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300"
                          >
                            Aktif Et
                          </button>
                          <button
                            onClick={() => handleUpdateUserStatus(u, 'closed')}
                            className="px-2 py-1 rounded bg-red-500/20 text-red-300"
                          >
                            Kapat
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedUser && (
                <div className="rounded-2xl bg-[#091026] border border-slate-700 p-4 text-xs text-slate-300 flex items-center justify-between">
                  <div>
                    <strong>{selectedUser.displayName || selectedUser.email}</strong> • Rezervasyon sayısı:{' '}
                    {bookings.filter((b) => b.userUid === selectedUser.id).length}
                  </div>
                  <button onClick={() => setSelectedUserId(null)} className="text-slate-400 hover:text-white">
                    Kapat
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'bookings' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-bold text-white">Platform Rezervasyon Denetimi</h2>
                <div className="flex gap-2">
                  <input
                    value={bookingSearch}
                    onChange={(e) => setBookingSearch(e.target.value)}
                    placeholder="Tesis veya müşteri ara..."
                    className="px-3 py-1.5 rounded-lg bg-[#091026] border border-slate-700 text-xs text-white"
                  />
                  <select
                    value={bookingStatusFilter}
                    onChange={(e) => setBookingStatusFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-lg bg-[#091026] border border-slate-700 text-xs text-white"
                  >
                    <option value="all">Tüm Durumlar</option>
                    <option value="confirmed">Onaylı</option>
                    <option value="pending">Bekliyor</option>
                    <option value="cancelled">İptal</option>
                  </select>
                </div>
              </div>
              <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#091026]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0d1633] text-slate-300 border-b border-slate-800">
                    <tr>
                      <th className="p-3">Tesis</th>
                      <th className="p-3">Tarih / Saat</th>
                      <th className="p-3">Ücret</th>
                      <th className="p-3">Durum</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {filteredBookings.slice(0, 100).map((b) => (
                      <tr key={b.id}>
                        <td className="p-3 text-white">{b.facilityName || b.facilityId || '—'}</td>
                        <td className="p-3 text-slate-300">
                          {b.date || '—'} {b.timeSlot || b.hour || ''}
                        </td>
                        <td className="p-3 text-emerald-300">{formatTRY(Number(b.price || b.totalPrice) || 0)}</td>
                        <td className="p-3 text-slate-300">{b.status || 'confirmed'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'ads' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form onSubmit={handleCreateAd} className="rounded-2xl bg-[#091026] border border-slate-800 p-5 space-y-3">
                <h2 className="text-sm font-bold text-white">Yeni Reklam / Sponsorlu Alan</h2>
                <input
                  value={adForm.title}
                  onChange={(e) => setAdForm({ ...adForm, title: e.target.value })}
                  placeholder="Kampanya / Reklam Başlığı"
                  className="w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-xs"
                />
                <select
                  value={adForm.placement}
                  onChange={(e) => setAdForm({ ...adForm, placement: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-xs text-white"
                >
                  <option value="home_banner">Ana Sayfa Banner</option>
                  <option value="sponsored_facility">Sponsorlu İşletme</option>
                  <option value="featured_pitch">Öne Çıkan Halı Saha</option>
                  <option value="promo_slot">Kampanya Alanı</option>
                </select>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs"
                >
                  Reklamı Ekle
                </button>
              </form>

              <div className="space-y-3">
                <h2 className="text-sm font-bold text-white">Reklamlar ({ads.length})</h2>
                {ads.map((a) => (
                  <div key={a.id} className="rounded-xl bg-[#091026] border border-slate-800 p-4 text-xs flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-white">{a.title}</div>
                      <div className="text-slate-400">
                        Alan: {a.placement} • Gösterim: {a.impressions || 0} • Tıklama: {a.clicks || 0}
                      </div>
                    </div>
                    <span className="text-emerald-300">{a.active ? 'Aktif' : 'Pasif'}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'announcements' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form
                onSubmit={handleCreateAnnouncement}
                className="rounded-2xl bg-[#091026] border border-slate-800 p-5 space-y-3"
              >
                <h2 className="text-sm font-bold text-white">Duyuru ve Bildirim Gönder</h2>
                <input
                  value={annForm.title}
                  onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })}
                  placeholder="Duyuru Başlığı"
                  className="w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-xs"
                />
                <select
                  value={annForm.targetType}
                  onChange={(e) => setAnnForm({ ...annForm, targetType: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-xs text-white"
                >
                  <option value="all_owners">Tüm İşletme Sahipleri</option>
                  <option value="all_users">Tüm Kullanıcılar</option>
                  <option value="specific_facilities">Belirli İşletmeler</option>
                  <option value="specific_packages">Belirli Paketler</option>
                  <option value="renewal_alert">Abonelik Yenileme Uyarısı</option>
                  <option value="maintenance">Sistem Bakım Duyurusu</option>
                </select>
                <textarea
                  rows={3}
                  value={annForm.message}
                  onChange={(e) => setAnnForm({ ...annForm, message: e.target.value })}
                  placeholder="Duyuru içeriği..."
                  className="w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-xs"
                />
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs"
                >
                  Duyuru Yayınla
                </button>
              </form>

              <div className="space-y-3">
                <h2 className="text-sm font-bold text-white">Yayınlanan Duyurular ({announcements.length})</h2>
                {announcements.map((ann) => (
                  <div key={ann.id} className="rounded-xl bg-[#091026] border border-slate-800 p-4 text-xs space-y-1">
                    <div className="font-bold text-white">{ann.title}</div>
                    <div className="text-slate-300">{ann.message}</div>
                    <div className="text-slate-500">Hedef: {ann.targetType}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'support' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-white">Destek ve Şikâyet Talepleri</h2>
                <select
                  value={ticketFilter}
                  onChange={(e) => setTicketFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-lg bg-[#091026] border border-slate-700 text-xs text-white"
                >
                  <option value="all">Tümü</option>
                  <option value="open">Açık</option>
                  <option value="waiting_reply">Yanıt Bekleyen</option>
                  <option value="resolved">Çözülen</option>
                </select>
              </div>

              <div className="space-y-3">
                {tickets
                  .filter((t) => ticketFilter === 'all' || t.status === ticketFilter)
                  .map((t) => (
                    <div key={t.id} className="rounded-xl bg-[#091026] border border-slate-800 p-4 text-xs space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-white">
                          {t.subject || 'Destek Talebi'} ({t.category || 'general'})
                        </span>
                        <button
                          onClick={async () => {
                            await updateDoc(doc(db, 'supportTickets', t.id), {
                              status: 'resolved',
                              updatedAt: serverTimestamp(),
                            });
                            await writeAuditLog({
                              action: 'support_ticket_resolve',
                              targetType: 'supportTicket',
                              targetId: t.id,
                            });
                          }}
                          className="px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-300"
                        >
                          Çözüldü İşaretle
                        </button>
                      </div>
                      <p className="text-slate-300">{t.message}</p>
                      <div className="flex gap-2 pt-1">
                        <input
                          value={ticketReplyMap[t.id] || ''}
                          onChange={(e) => setTicketReplyMap((prev) => ({ ...prev, [t.id]: e.target.value }))}
                          placeholder="Yanıt yazın..."
                          className="flex-1 px-3 py-1.5 rounded-lg bg-[#050917] border border-slate-700 text-white"
                        />
                        <button
                          onClick={() => handleReplyTicket(t)}
                          className="px-3 py-1.5 rounded-lg bg-sky-500/20 text-sky-300 font-medium"
                        >
                          Gönder
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {activeTab === 'staff' && (
            <form
              onSubmit={handleAssignStaffRole}
              className="max-w-lg rounded-2xl bg-[#091026] border border-slate-800 p-5 space-y-3"
            >
              <h2 className="text-sm font-bold text-white">Yönetici ve Personel Yetkilendirme</h2>
              <select
                value={staffForm.targetUserId}
                onChange={(e) => setStaffForm({ ...staffForm, targetUserId: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-xs text-white"
              >
                <option value="">Kullanıcı Seçin</option>
                {usersList.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.email || u.displayName || u.id}
                  </option>
                ))}
              </select>
              <select
                value={staffForm.staffRole}
                onChange={(e) => setStaffForm({ ...staffForm, staffRole: e.target.value as AdminStaffRole })}
                className="w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-xs text-white"
              >
                {(Object.keys(ROLE_LABELS) as AdminStaffRole[]).map((rk) => (
                  <option key={rk} value={rk}>
                    {ROLE_LABELS[rk]}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={staffForm.active}
                  onChange={(e) => setStaffForm({ ...staffForm, active: e.target.checked })}
                />
                Yetki Aktif
              </label>
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs"
              >
                Rolü Kaydet
              </button>
            </form>
          )}

          {activeTab === 'settings' && (
            <form
              onSubmit={handleSavePlatformConfig}
              className="max-w-2xl rounded-2xl bg-[#091026] border border-slate-800 p-5 space-y-4"
            >
              <h2 className="text-sm font-bold text-white">Merkezi Sistem Ayarları</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="text-slate-400">
                  Platform Adı
                  <input
                    value={platformConfig.platformName || ''}
                    onChange={(e) => setPlatformConfig({ ...platformConfig, platformName: e.target.value })}
                    className="mt-1 w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-white"
                  />
                </label>
                <label className="text-slate-400">
                  Destek E-postası
                  <input
                    value={platformConfig.supportEmail || ''}
                    onChange={(e) => setPlatformConfig({ ...platformConfig, supportEmail: e.target.value })}
                    className="mt-1 w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-white"
                  />
                </label>
                <label className="text-slate-400">
                  Varsayılan Deneme (Gün)
                  <input
                    type="number"
                    value={platformConfig.defaultTrialDays ?? 14}
                    onChange={(e) =>
                      setPlatformConfig({ ...platformConfig, defaultTrialDays: Number(e.target.value) })
                    }
                    className="mt-1 w-full px-3 py-2 rounded-lg bg-[#050917] border border-slate-700 text-white"
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-4 text-xs text-slate-300">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(platformConfig.requireFacilityApproval)}
                    onChange={(e) =>
                      setPlatformConfig({ ...platformConfig, requireFacilityApproval: e.target.checked })
                    }
                  />
                  Yeni İşletmeler İçin Yönetici Onayı Zorunlu
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(platformConfig.maintenanceMode)}
                    onChange={(e) => setPlatformConfig({ ...platformConfig, maintenanceMode: e.target.checked })}
                  />
                  Bakım Modu
                </label>
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs"
              >
                Ayarları Kaydet
              </button>
            </form>
          )}

          {activeTab === 'audit' && (
            <div className="space-y-3">
              <h2 className="text-base font-bold text-white">Değiştirilemez İşlem Geçmişi (Audit Log)</h2>
              <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#091026]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0d1633] text-slate-300 border-b border-slate-800">
                    <tr>
                      <th className="p-3">Tarih</th>
                      <th className="p-3">Yönetici</th>
                      <th className="p-3">İşlem</th>
                      <th className="p-3">Hedef</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="p-3 text-slate-400">{formatDateTR(log.createdAt)}</td>
                        <td className="p-3 text-white">{log.actorEmail || log.actorUid}</td>
                        <td className="p-3 text-emerald-300 font-mono">{log.action}</td>
                        <td className="p-3 text-slate-300">
                          {log.targetType} / {log.targetId}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default SuperAdminView;
