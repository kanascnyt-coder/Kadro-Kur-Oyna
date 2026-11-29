import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './src/firebase';
import SuperAdminView from './SuperAdminView';

export interface RoomPrefillPayload {
  title: string;
  facilityId: string;
  facilityName: string;
  cityDistrict?: string;
  region?: string;
  district?: string;
  matchDate: string;
  matchTime: string;
  format?: string;
  pricePerHour?: number;
}

export interface FacilityItem {
  id: string;
  name: string;
  city: string;
  district: string;
  address?: string;
  phone?: string;
  hourlyPrice: number;
  openHour: number;
  closeHour: number;
  pitchFormat?: string;
  features?: string[];
  photos?: string[];
  description?: string;
  isActive?: boolean;
  managerUid?: string;
  managerEmail?: string;
  subscription?: {
    status?: 'trial_free' | 'active' | 'past_due' | 'suspended' | string;
    planName?: string;
    monthlyPrice?: number;
    paidUntil?: string;
    lastPaymentAt?: string;
  };
}

interface BookingItem {
  id: string;
  facilityId: string;
  facilityName: string;
  managerUid?: string;
  userUid: string;
  userName: string;
  userEmail?: string;
  userPhone?: string;
  date: string;
  timeSlot: string;
  durationHours: number;
  totalPrice: number;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  source?: 'kadrokur' | 'phone' | 'manual';
  paymentStatus?: 'unpaid' | 'partial' | 'paid' | 'refunded';
  paymentMethod?: 'cash' | 'card' | 'online' | 'none';
  note?: string;
  createdAtLabel?: string;
}

interface PricingRuleItem {
  id: string;
  facilityId: string;
  managerUid: string;
  title: string;
  ruleType:
    | 'hourly'
    | 'weekday'
    | 'weekend'
    | 'daytime'
    | 'evening'
    | 'night'
    | 'special_day'
    | 'date_range'
    | 'promo';
  price: number;
  timeSlot?: string;
  startHour?: number;
  endHour?: number;
  startDate?: string;
  endDate?: string;
  active: boolean;
}

interface BlockedSlotItem {
  id: string;
  facilityId: string;
  managerUid?: string;
  date: string;
  timeSlot: string;
  reason?: string;
}

interface ExistingRoomRef {
  id: string;
  title?: string;
  pitchName?: string;
  matchDate?: string;
  startTime?: string;
}

interface BusinessProfileData {
  ownerName: string;
  businessName: string;
  phone: string;
  email: string;
  city: string;
  district: string;
  address: string;
  verified: boolean;
}

interface CustomerNoteRecord {
  id: string;
  managerUid: string;
  customerKey: string;
  name: string;
  phone: string;
  email: string;
  vip: boolean;
  note: string;
}

interface ExpenseRecord {
  id: string;
  managerUid: string;
  facilityId: string;
  facilityName: string;
  title: string;
  category: 'maintenance' | 'electricity_water' | 'salary' | 'equipment' | 'other';
  amount: number;
  date: string;
  note?: string;
}

interface CampaignRecord {
  id: string;
  managerUid: string;
  facilityId: string;
  facilityName: string;
  title: string;
  code: string;
  campaignType: 'discounted_hours' | 'early_booking' | 'promo_code';
  discountPercent?: number;
  fixedPrice?: number;
  startDate: string;
  endDate: string;
  active: boolean;
}

interface StaffRecord {
  id: string;
  managerUid: string;
  facilityId: string;
  facilityName: string;
  name: string;
  phone: string;
  role: 'field_staff' | 'cashier' | 'maintenance' | 'shift_lead';
  shift: string;
  permissions: string;
  active: boolean;
}

interface NotificationRecord {
  id: string;
  recipientUid?: string;
  managerUid?: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
}

interface HalisahaRandevuViewProps {
  currentUser: {
    uid: string;
    displayName?: string | null;
    email?: string | null;
    emailVerified?: boolean;
  } | null;
  facilities?: FacilityItem[];
  onOpenCreateRoomWithBooking: (prefill: RoomPrefillPayload) => void;
  onRequireAuth: () => void;
}

type QuickFilterType = 'all' | 'evening' | '7v7' | '8v8';
type SortOptionType = 'default' | 'cheapest' | 'most_free' | 'earliest_free';
type OwnerMenuKey =
  | 'overview'
  | 'calendar'
  | 'bookings'
  | 'facilities'
  | 'pricing'
  | 'customers'
  | 'finance'
  | 'campaigns'
  | 'staff'
  | 'reports'
  | 'notifications'
  | 'settings';

type CalendarViewMode = 'day' | 'week' | 'month';

const OWNER_MENU_ITEMS: Array<{ key: OwnerMenuKey; label: string }> = [
  { key: 'overview', label: '1. Genel Bakış' },
  { key: 'calendar', label: '2. Rezervasyon Takvimi' },
  { key: 'bookings', label: '3. Rezervasyon Yönetimi' },
  { key: 'facilities', label: '4. Halı Sahalarım' },
  { key: 'pricing', label: '5. Saat ve Fiyat Yönetimi' },
  { key: 'customers', label: '6. Müşteriler' },
  { key: 'finance', label: '7. Finans ve Ödemeler' },
  { key: 'campaigns', label: '8. Kampanyalar' },
  { key: 'staff', label: '9. Personel Yönetimi' },
  { key: 'reports', label: '10. Raporlar ve İstatistikler' },
  { key: 'notifications', label: '11. Bildirimler' },
  { key: 'settings', label: '12. İşletme Ayarları' },
];

function formatDateLocal(d: Date): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function getTodayIsoDate(): string {
  return formatDateLocal(new Date());
}

function addDaysToIsoDate(baseIso: string, deltaDays: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  if (!y || !m || !d) return getTodayIsoDate();
  const dt = new Date(y, m - 1, d + deltaDays);
  return formatDateLocal(dt);
}

function isWeekendIsoDate(dateStr: string): boolean {
  const [y, m, d] = (dateStr || '').split('-').map(Number);
  if (!y || !m || !d) return false;
  const day = new Date(y, m - 1, d).getDay();
  return day === 0 || day === 6;
}

function getWeekDatesFrom(baseIso: string): string[] {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(y || 2026, (m || 1) - 1, d || 1);
  const dayOfWeek = dt.getDay();
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + diffToMonday);
  return Array.from({ length: 7 }, (_, idx) =>
    formatDateLocal(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + idx))
  );
}

function getMonthDatesGrid(baseIso: string): Array<{ dateStr: string; inCurrentMonth: boolean }> {
  const [y, m] = baseIso.split('-').map(Number);
  const year = y || 2026;
  const monthIdx = (m || 1) - 1;
  const firstDay = new Date(year, monthIdx, 1);
  const startOffset = firstDay.getDay() === 0 ? 6 : firstDay.getDay() - 1;
  const gridStart = new Date(year, monthIdx, 1 - startOffset);

  return Array.from({ length: 35 }, (_, idx) => {
    const cur = new Date(
      gridStart.getFullYear(),
      gridStart.getMonth(),
      gridStart.getDate() + idx
    );
    return {
      dateStr: formatDateLocal(cur),
      inCurrentMonth: cur.getMonth() === monthIdx,
    };
  });
}

function getCountdownBadge(dateStr: string, slotStr: string): {
  label: string;
  tone: 'urgent' | 'soon' | 'upcoming' | 'past';
} {
  const [y, m, d] = (dateStr || '').split('-').map(Number);
  const [hh, mm] = (slotStr || '20:00').split(':').map(Number);
  if (!y || !m || !d) {
    return { label: 'Tarih bilgisi yok', tone: 'upcoming' };
  }

  const target = new Date(
    y,
    m - 1,
    d,
    Number.isFinite(hh) ? hh : 20,
    Number.isFinite(mm) ? mm : 0,
    0
  );
  const diffMs = target.getTime() - Date.now();

  if (diffMs <= 0) {
    return { label: 'Maç saati geçti', tone: 'past' };
  }

  const totalMinutes = Math.floor(diffMs / 60000);
  const totalHours = Math.floor(totalMinutes / 60);
  const days = Math.floor(totalHours / 24);

  if (totalMinutes < 60) {
    return { label: `${totalMinutes} dk kaldı`, tone: 'urgent' };
  }
  if (totalHours < 24) {
    const remMins = totalMinutes % 60;
    return {
      label: remMins > 0 ? `${totalHours} sa ${remMins} dk kaldı` : `${totalHours} saat kaldı`,
      tone: totalHours <= 4 ? 'urgent' : 'soon',
    };
  }
  if (days === 1) {
    return { label: 'Yarın', tone: 'soon' };
  }
  return { label: `${days} gün kaldı`, tone: 'upcoming' };
}

function slotToMinutes(slot: string | null): number {
  if (!slot) return Number.MAX_SAFE_INTEGER;
  const [hh, mm] = slot.split(':').map(Number);
  return (Number.isFinite(hh) ? hh : 99) * 60 + (Number.isFinite(mm) ? mm : 0);
}

function isSlotPastForDate(slot: string, targetDate: string): boolean {
  const todayStr = getTodayIsoDate();
  if (targetDate < todayStr) return true;
  if (targetDate !== todayStr) return false;
  const now = new Date();
  const currentHour = now.getHours();
  const currentMinute = now.getMinutes();
  const [slotHourStr, slotMinStr] = slot.split(':');
  const slotHour = Number(slotHourStr || 0);
  const slotMin = Number(slotMinStr || 0);
  return slotHour < currentHour || (slotHour === currentHour && slotMin <= currentMinute);
}

function buildSlotsForFacility(fac: FacilityItem | null): string[] {
  const start = Math.max(0, Math.min(23, Number(fac?.openHour ?? 9)));
  const end = Math.max(start + 1, Math.min(24, Number(fac?.closeHour ?? 24)));
  const slots: string[] = [];
  for (let h = start; h < end; h++) {
    slots.push(`${String(h).padStart(2, '0')}:00`);
  }
  return slots;
}

function normalizeCustomerKey(name: string, phone?: string, email?: string): string {
  const cleanPhone = (phone || '').replace(/\D/g, '').trim();
  if (cleanPhone.length >= 7) return `tel_${cleanPhone}`;
  const cleanEmail = (email || '').trim().toLowerCase();
  if (cleanEmail) return `mail_${cleanEmail}`;
  return `name_${(name || 'musteri').trim().toLowerCase()}`;
}

export const HalisahaRandevuView: React.FC<HalisahaRandevuViewProps> = ({
  currentUser,
  facilities: propFacilities = [],
  onOpenCreateRoomWithBooking,
  onRequireAuth,
}) => {
  const [activeTab, setActiveTab] = useState<'explore' | 'my_bookings' | 'owner_panel'>('explore');
  const [ownerSection, setOwnerSection] = useState<OwnerMenuKey>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [autoRedirectedOwner, setAutoRedirectedOwner] = useState(false);

  const [accountType, setAccountType] = useState<'player' | 'facility_owner'>('player');
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [superAdminPanelOpen, setSuperAdminPanelOpen] = useState(false);
  const [paidBillingActive, setPaidBillingActive] = useState(false);
  const [defaultMonthlyFee, setDefaultMonthlyFee] = useState(1500);
  const [defaultTrialDays, setDefaultTrialDays] = useState(14);

  const [businessProfile, setBusinessProfile] = useState<BusinessProfileData>({
    ownerName: '',
    businessName: '',
    phone: '',
    email: '',
    city: 'İstanbul',
    district: '',
    address: '',
    verified: false,
  });

  const [liveFacilities, setLiveFacilities] = useState<FacilityItem[]>(propFacilities);
  const [liveRooms, setLiveRooms] = useState<ExistingRoomRef[]>([]);
  const [pricingRules, setPricingRules] = useState<PricingRuleItem[]>([]);
  const [allDateBookings, setAllDateBookings] = useState<BookingItem[]>([]);
  const [allDateBlockedSlots, setAllDateBlockedSlots] = useState<BlockedSlotItem[]>([]);
  const [myBookings, setMyBookings] = useState<BookingItem[]>([]);
  const [ownerBookings, setOwnerBookings] = useState<BookingItem[]>([]);
  const [ownerAllBlockedSlots, setOwnerAllBlockedSlots] = useState<BlockedSlotItem[]>([]);

  // Aşama 4 Firestore koleksiyon state'leri
  const [customerRecords, setCustomerRecords] = useState<CustomerNoteRecord[]>([]);
  const [expenseRecords, setExpenseRecords] = useState<ExpenseRecord[]>([]);
  const [campaignRecords, setCampaignRecords] = useState<CampaignRecord[]>([]);
  const [staffRecords, setStaffRecords] = useState<StaffRecord[]>([]);
  const [ownerNotifications, setOwnerNotifications] = useState<NotificationRecord[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCity, setSelectedCity] = useState<string>('ALL');
  const [selectedDistrict, setSelectedDistrict] = useState<string>('ALL');
  const [quickFilter, setQuickFilter] = useState<QuickFilterType>('all');
  const [sortBy, setSortBy] = useState<SortOptionType>('default');

  const [selectedFacility, setSelectedFacility] = useState<FacilityItem | null>(null);
  const [bookingDate, setBookingDate] = useState<string>(() => getTodayIsoDate());
  const [selectedSlot, setSelectedSlot] = useState<string>('20:00');
  const [playerPhone, setPlayerPhone] = useState<string>('');
  const [bookingNote, setBookingNote] = useState<string>('');
  const [submittingBooking, setSubmittingBooking] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const [editingFacilityId, setEditingFacilityId] = useState<string | null>(null);
  const [facName, setFacName] = useState('');
  const [facCity, setFacCity] = useState('İstanbul');
  const [facDistrict, setFacDistrict] = useState('');
  const [facAddress, setFacAddress] = useState('');
  const [facPhone, setFacPhone] = useState('');
  const [facPrice, setFacPrice] = useState<number>(1400);
  const [facOpenHour, setFacOpenHour] = useState<number>(9);
  const [facCloseHour, setFacCloseHour] = useState<number>(24);
  const [facFormat, setFacFormat] = useState('7v7');
  const [facActive, setFacActive] = useState<boolean>(true);
  const [facDescription, setFacDescription] = useState('');
  const [facFeaturesText, setFacFeaturesText] = useState('Kafeterya, Soyunma Odası, Otopark');
  const [facPhotosText, setFacPhotosText] = useState('');
  const [savingFacility, setSavingFacility] = useState(false);

  const [blockFacilityId, setBlockFacilityId] = useState<string>('');
  const [blockDate, setBlockDate] = useState<string>(() => getTodayIsoDate());
  const [blockReason, setBlockReason] = useState<string>('Dış rezervasyon / Bakım');
  const [ownerDateBlockedSlots, setOwnerDateBlockedSlots] = useState<BlockedSlotItem[]>([]);
  const [togglingSlot, setTogglingSlot] = useState<string | null>(null);

  const [calFacilityId, setCalFacilityId] = useState<string>('');
  const [calViewMode, setCalViewMode] = useState<CalendarViewMode>('day');
  const [calBaseDate, setCalBaseDate] = useState<string>(() => getTodayIsoDate());
  const [rangeStartDate, setRangeStartDate] = useState<string>(() => getTodayIsoDate());
  const [rangeEndDate, setRangeEndDate] = useState<string>(() => getTodayIsoDate());
  const [rangeStartSlot, setRangeStartSlot] = useState<string>('09:00');
  const [rangeEndSlot, setRangeEndSlot] = useState<string>('12:00');
  const [rangeBlockReason, setRangeBlockReason] = useState<string>('Bakım / Özel Etkinlik');
  const [processingRangeBlock, setProcessingRangeBlock] = useState(false);

  const [inspectedCell, setInspectedCell] = useState<{
    date: string;
    slot: string;
    booking: BookingItem | null;
    blocked: BlockedSlotItem | null;
    isPast: boolean;
  } | null>(null);

  const [manualCustomerName, setManualCustomerName] = useState('');
  const [manualCustomerPhone, setManualCustomerPhone] = useState('');
  const [manualPrice, setManualPrice] = useState<number>(1400);
  const [manualSource, setManualSource] = useState<'phone' | 'manual'>('phone');
  const [manualNote, setManualNote] = useState('');
  const [savingManualBooking, setSavingManualBooking] = useState(false);

  const [rescheduleSlot, setRescheduleSlot] = useState<string>('21:00');
  const [reschedulingBooking, setReschedulingBooking] = useState(false);

  const [pricingFacilityId, setPricingFacilityId] = useState<string>('');
  const [ruleTitle, setRuleTitle] = useState<string>('');
  const [ruleType, setRuleType] = useState<PricingRuleItem['ruleType']>('evening');
  const [rulePrice, setRulePrice] = useState<number>(1800);
  const [ruleTimeSlot, setRuleTimeSlot] = useState<string>('20:00');
  const [ruleStartHour, setRuleStartHour] = useState<number>(19);
  const [ruleEndHour, setRuleEndHour] = useState<number>(23);
  const [ruleStartDate, setRuleStartDate] = useState<string>(() => getTodayIsoDate());
  const [ruleEndDate, setRuleEndDate] = useState<string>(() => getTodayIsoDate());
  const [savingRule, setSavingRule] = useState(false);

  const [bookingSourceFilter, setBookingSourceFilter] = useState<
    'ALL' | 'kadrokur' | 'phone' | 'manual'
  >('ALL');
  const [bookingStatusFilter, setBookingStatusFilter] = useState<
    'ALL' | 'pending' | 'approved' | 'rejected' | 'cancelled'
  >('ALL');
  const [quickBookingFacilityId, setQuickBookingFacilityId] = useState<string>('');
  const [quickBookingDate, setQuickBookingDate] = useState<string>(() => getTodayIsoDate());
  const [quickBookingSlot, setQuickBookingSlot] = useState<string>('20:00');
  const [quickBookingCustomer, setQuickBookingCustomer] = useState<string>('');
  const [quickBookingPhone, setQuickBookingPhone] = useState<string>('');
  const [quickBookingSource, setQuickBookingSource] = useState<'phone' | 'manual'>('phone');
  const [quickBookingPrice, setQuickBookingPrice] = useState<number>(1400);
  const [savingQuickBooking, setSavingQuickBooking] = useState(false);

  // Müşteriler state'leri
  const [customerSearch, setCustomerSearch] = useState('');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
  const [newCustomerNote, setNewCustomerNote] = useState('');
  const [newCustomerVip, setNewCustomerVip] = useState(false);

  // Finans & Gider state'leri
  const [expenseFacilityId, setExpenseFacilityId] = useState('');
  const [expenseTitle, setExpenseTitle] = useState('');
  const [expenseCategory, setExpenseCategory] =
    useState<ExpenseRecord['category']>('maintenance');
  const [expenseAmount, setExpenseAmount] = useState<number>(500);
  const [expenseDate, setExpenseDate] = useState<string>(() => getTodayIsoDate());
  const [expenseNote, setExpenseNote] = useState('');
  const [savingExpense, setSavingExpense] = useState(false);

  // Kampanyalar state'leri
  const [campaignFacilityId, setCampaignFacilityId] = useState('');
  const [campaignTitle, setCampaignTitle] = useState('');
  const [campaignCode, setCampaignCode] = useState('');
  const [campaignType, setCampaignType] =
    useState<CampaignRecord['campaignType']>('discounted_hours');
  const [campaignDiscountPercent, setCampaignDiscountPercent] = useState<number>(15);
  const [campaignFixedPrice, setCampaignFixedPrice] = useState<number>(1100);
  const [campaignStartDate, setCampaignStartDate] = useState<string>(() => getTodayIsoDate());
  const [campaignEndDate, setCampaignEndDate] = useState<string>(() =>
    addDaysToIsoDate(getTodayIsoDate(), 14)
  );
  const [savingCampaign, setSavingCampaign] = useState(false);

  // Personel state'leri
  const [staffFacilityId, setStaffFacilityId] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffRole, setStaffRole] = useState<StaffRecord['role']>('field_staff');
  const [staffShift, setStaffShift] = useState('09:00 - 17:00');
  const [staffPermissions, setStaffPermissions] = useState('Takvim & Saha İşlemleri');
  const [savingStaff, setSavingStaff] = useState(false);

  // Raporlar periyodu
  const [reportPeriod, setReportPeriod] = useState<'daily' | 'weekly' | 'monthly'>('monthly');

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'platformSettings', 'billing'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as {
            paidBillingActive?: boolean;
            monthlyFee?: number;
            trialDays?: number;
          };
          setPaidBillingActive(Boolean(data.paidBillingActive));
          if (typeof data.monthlyFee === 'number') setDefaultMonthlyFee(data.monthlyFee);
          if (typeof data.trialDays === 'number') setDefaultTrialDays(data.trialDays);
        }
      },
      () => {}
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!currentUser?.uid) {
      setAccountType('player');
      setIsSuperAdmin(false);
      setSuperAdminPanelOpen(false);
      setAutoRedirectedOwner(false);
      return;
    }

    const unsub = onSnapshot(
      doc(db, 'users', currentUser.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as {
            accountType?: string;
            role?: string;
            isAdmin?: boolean;
            staffRole?: string;
            displayName?: string;
            facilityName?: string;
            businessName?: string;
            phone?: string;
            email?: string;
            city?: string;
            district?: string;
            address?: string;
            verified?: boolean;
            businessVerified?: boolean;
          };
          const isOwner =
            data.accountType === 'facility_owner' ||
            data.role === 'facility_owner' ||
            Boolean(data.facilityName || data.businessName);
          setAccountType(isOwner ? 'facility_owner' : 'player');
          setIsSuperAdmin(Boolean(data.isAdmin || data.role === 'admin' || data.staffRole));

          setBusinessProfile({
            ownerName: data.displayName || currentUser.displayName || '',
            businessName: data.businessName || data.facilityName || '',
            phone: data.phone || '',
            email: data.email || currentUser.email || '',
            city: data.city || 'İstanbul',
            district: data.district || '',
            address: data.address || '',
            verified: Boolean(data.verified || data.businessVerified),
          });

          if (data.phone) {
            setPlayerPhone((prev) => prev || data.phone || '');
          }

          if (isOwner && !autoRedirectedOwner) {
            setActiveTab('owner_panel');
            setOwnerSection('overview');
            setAutoRedirectedOwner(true);
          }
        }
      },
      () => {}
    );
    return () => unsub();
  }, [currentUser?.uid, currentUser?.displayName, currentUser?.email, autoRedirectedOwner]);

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'facilities'), limit(150)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<FacilityItem, 'id'>),
        }));
        setLiveFacilities(list);
      },
      () => {
        if (propFacilities.length > 0) setLiveFacilities(propFacilities);
      }
    );
    return () => unsub();
  }, [propFacilities]);

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'facilityPricingRules'), limit(250)),
      (snap) => {
        setPricingRules(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PricingRuleItem, 'id'>),
          }))
        );
      },
      () => setPricingRules([])
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'rooms'), limit(120)),
      (snap) => {
        setLiveRooms(
          snap.docs.map((d) => {
            const raw = d.data() as Partial<ExistingRoomRef>;
            return {
              id: d.id,
              title: raw.title,
              pitchName: raw.pitchName,
              matchDate: raw.matchDate,
              startTime: raw.startTime,
            };
          })
        );
      },
      () => setLiveRooms([])
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!currentUser?.uid) {
      setMyBookings([]);
      return;
    }

    const q = query(
      collection(db, 'bookings'),
      where('userUid', '==', currentUser.uid),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setMyBookings(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<BookingItem, 'id'>),
          }))
        );
      },
      () => {}
    );
    return () => unsub();
  }, [currentUser?.uid]);

  useEffect(() => {
    if (!currentUser?.uid || (accountType !== 'facility_owner' && !isSuperAdmin)) {
      setOwnerBookings([]);
      setOwnerAllBlockedSlots([]);
      setCustomerRecords([]);
      setExpenseRecords([]);
      setCampaignRecords([]);
      setStaffRecords([]);
      setOwnerNotifications([]);
      return;
    }

    const qBookings = query(
      collection(db, 'bookings'),
      where('managerUid', '==', currentUser.uid),
      limit(300)
    );
    const unsubBookings = onSnapshot(
      qBookings,
      (snap) => {
        setOwnerBookings(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<BookingItem, 'id'>),
          }))
        );
      },
      () => {}
    );

    const qBlockedAll = query(
      collection(db, 'blockedSlots'),
      where('managerUid', '==', currentUser.uid),
      limit(400)
    );
    const unsubBlockedAll = onSnapshot(
      qBlockedAll,
      (snap) => {
        setOwnerAllBlockedSlots(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<BlockedSlotItem, 'id'>),
          }))
        );
      },
      () => {}
    );

    const qCustomers = query(
      collection(db, 'customers'),
      where('managerUid', '==', currentUser.uid),
      limit(250)
    );
    const unsubCustomers = onSnapshot(
      qCustomers,
      (snap) => {
        setCustomerRecords(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<CustomerNoteRecord, 'id'>),
          }))
        );
      },
      () => setCustomerRecords([])
    );

    const qExpenses = query(
      collection(db, 'facilityExpenses'),
      where('managerUid', '==', currentUser.uid),
      limit(250)
    );
    const unsubExpenses = onSnapshot(
      qExpenses,
      (snap) => {
        setExpenseRecords(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ExpenseRecord, 'id'>),
          }))
        );
      },
      () => setExpenseRecords([])
    );

    const qCampaigns = query(
      collection(db, 'facilityCampaigns'),
      where('managerUid', '==', currentUser.uid),
      limit(150)
    );
    const unsubCampaigns = onSnapshot(
      qCampaigns,
      (snap) => {
        setCampaignRecords(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<CampaignRecord, 'id'>),
          }))
        );
      },
      () => setCampaignRecords([])
    );

    const qStaff = query(
      collection(db, 'facilityStaff'),
      where('managerUid', '==', currentUser.uid),
      limit(150)
    );
    const unsubStaff = onSnapshot(
      qStaff,
      (snap) => {
        setStaffRecords(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StaffRecord, 'id'>),
          }))
        );
      },
      () => setStaffRecords([])
    );

    const qNotifs = query(
      collection(db, 'notifications'),
      where('recipientUid', '==', currentUser.uid),
      limit(100)
    );
    const unsubNotifs = onSnapshot(
      qNotifs,
      (snap) => {
        setOwnerNotifications(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<NotificationRecord, 'id'>),
          }))
        );
      },
      () => setOwnerNotifications([])
    );

    return () => {
      unsubBookings();
      unsubBlockedAll();
      unsubCustomers();
      unsubExpenses();
      unsubCampaigns();
      unsubStaff();
      unsubNotifs();
    };
  }, [currentUser?.uid, accountType, isSuperAdmin]);

  useEffect(() => {
    if (!bookingDate) {
      setAllDateBookings([]);
      setAllDateBlockedSlots([]);
      return;
    }

    const qBookings = query(
      collection(db, 'bookings'),
      where('date', '==', bookingDate),
      limit(150)
    );
    const unsubBookings = onSnapshot(
      qBookings,
      (snap) => {
        setAllDateBookings(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<BookingItem, 'id'>),
          }))
        );
      },
      () => setAllDateBookings([])
    );

    const qBlocked = query(
      collection(db, 'blockedSlots'),
      where('date', '==', bookingDate),
      limit(200)
    );
    const unsubBlocked = onSnapshot(
      qBlocked,
      (snap) => {
        setAllDateBlockedSlots(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<BlockedSlotItem, 'id'>),
          }))
        );
      },
      () => setAllDateBlockedSlots([])
    );

    return () => {
      unsubBookings();
      unsubBlocked();
    };
  }, [bookingDate]);

  useEffect(() => {
    if (!blockDate || (accountType !== 'facility_owner' && !isSuperAdmin)) {
      setOwnerDateBlockedSlots([]);
      return;
    }

    const q = query(
      collection(db, 'blockedSlots'),
      where('date', '==', blockDate),
      limit(200)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setOwnerDateBlockedSlots(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<BlockedSlotItem, 'id'>),
          }))
        );
      },
      () => setOwnerDateBlockedSlots([])
    );
    return () => unsub();
  }, [blockDate, accountType, isSuperAdmin]);

  const myFacilities = useMemo(() => {
    if (!currentUser?.uid) return [];
    return liveFacilities.filter((f) => f.managerUid === currentUser.uid);
  }, [liveFacilities, currentUser?.uid]);

  useEffect(() => {
    if (myFacilities.length > 0) {
      if (!blockFacilityId) setBlockFacilityId(myFacilities[0].id);
      if (!calFacilityId) setCalFacilityId(myFacilities[0].id);
      if (!pricingFacilityId) setPricingFacilityId(myFacilities[0].id);
      if (!quickBookingFacilityId) setQuickBookingFacilityId(myFacilities[0].id);
      if (!expenseFacilityId) setExpenseFacilityId(myFacilities[0].id);
      if (!campaignFacilityId) setCampaignFacilityId(myFacilities[0].id);
      if (!staffFacilityId) setStaffFacilityId(myFacilities[0].id);
    }
  }, [
    myFacilities,
    blockFacilityId,
    calFacilityId,
    pricingFacilityId,
    quickBookingFacilityId,
    expenseFacilityId,
    campaignFacilityId,
    staffFacilityId,
  ]);

  const getEffectiveSlotPrice = (
    facility: FacilityItem | null,
    dateStr: string,
    slotStr: string
  ): number => {
    if (!facility) return 0;
    let price = Number(facility.hourlyPrice) || 0;
    const hour = Number((slotStr || '20:00').split(':')[0] || 0);
    const weekend = isWeekendIsoDate(dateStr);

    const activeRules = pricingRules.filter(
      (r) => r.facilityId === facility.id && r.active !== false
    );

    const exactHourRule = activeRules.find(
      (r) => r.ruleType === 'hourly' && r.timeSlot === slotStr
    );
    if (exactHourRule) {
      price = Number(exactHourRule.price) || price;
    } else {
      const specialDayRule = activeRules.find(
        (r) =>
          (r.ruleType === 'special_day' || r.ruleType === 'date_range') &&
          (!r.startDate || dateStr >= r.startDate) &&
          (!r.endDate || dateStr <= r.endDate)
      );
      if (specialDayRule) {
        price = Number(specialDayRule.price) || price;
      } else {
        const promoRule = activeRules.find(
          (r) =>
            r.ruleType === 'promo' &&
            (!r.startDate || dateStr >= r.startDate) &&
            (!r.endDate || dateStr <= r.endDate) &&
            (r.startHour === undefined ||
              r.endHour === undefined ||
              (hour >= r.startHour && hour < r.endHour))
        );
        if (promoRule) {
          price = Number(promoRule.price) || price;
        } else {
          const periodRule = activeRules.find((r) => {
            if (r.ruleType === 'daytime') return hour >= 9 && hour < 17;
            if (r.ruleType === 'evening') return hour >= 17 && hour < 22;
            if (r.ruleType === 'night') return hour >= 22 || hour < 9;
            return false;
          });
          if (periodRule) {
            price = Number(periodRule.price) || price;
          } else {
            const dayTypeRule = activeRules.find((r) => {
              if (r.ruleType === 'weekend') return weekend;
              if (r.ruleType === 'weekday') return !weekend;
              return false;
            });
            if (dayTypeRule) {
              price = Number(dayTypeRule.price) || price;
            }
          }
        }
      }
    }

    const matchingCampaign = campaignRecords.find(
      (c) =>
        c.active !== false &&
        c.facilityId === facility.id &&
        (!c.startDate || dateStr >= c.startDate) &&
        (!c.endDate || dateStr <= c.endDate) &&
        (c.campaignType === 'discounted_hours' || c.campaignType === 'early_booking')
    );

    if (matchingCampaign) {
      if (typeof matchingCampaign.fixedPrice === 'number' && matchingCampaign.fixedPrice > 0) {
        price = Math.min(price, matchingCampaign.fixedPrice);
      } else if (
        typeof matchingCampaign.discountPercent === 'number' &&
        matchingCampaign.discountPercent > 0
      ) {
        price = Math.max(0, Math.round(price * (1 - matchingCampaign.discountPercent / 100)));
      }
    }

    return price;
  };

  const selectedCalFacility = useMemo(
    () => myFacilities.find((f) => f.id === calFacilityId) || myFacilities[0] || null,
    [myFacilities, calFacilityId]
  );

  useEffect(() => {
    if (selectedCalFacility) {
      setManualPrice(
        getEffectiveSlotPrice(
          selectedCalFacility,
          inspectedCell?.date || calBaseDate,
          inspectedCell?.slot || '20:00'
        )
      );
    }
  }, [
    selectedCalFacility?.id,
    selectedCalFacility?.hourlyPrice,
    inspectedCell?.date,
    inspectedCell?.slot,
    calBaseDate,
    pricingRules,
    campaignRecords,
  ]);

  const calSlots = useMemo(
    () => buildSlotsForFacility(selectedCalFacility),
    [selectedCalFacility]
  );

  const selectedPricingFacility = useMemo(
    () => myFacilities.find((f) => f.id === pricingFacilityId) || myFacilities[0] || null,
    [myFacilities, pricingFacilityId]
  );

  const pricingFacilitySlots = useMemo(
    () => buildSlotsForFacility(selectedPricingFacility),
    [selectedPricingFacility]
  );

  const facilityPricingRules = useMemo(() => {
    if (!selectedPricingFacility) return [];
    return pricingRules.filter((r) => r.facilityId === selectedPricingFacility.id);
  }, [pricingRules, selectedPricingFacility]);

  const selectedQuickFacility = useMemo(
    () => myFacilities.find((f) => f.id === quickBookingFacilityId) || myFacilities[0] || null,
    [myFacilities, quickBookingFacilityId]
  );

  useEffect(() => {
    if (selectedQuickFacility) {
      setQuickBookingPrice(
        getEffectiveSlotPrice(selectedQuickFacility, quickBookingDate, quickBookingSlot)
      );
    }
  }, [
    selectedQuickFacility?.id,
    selectedQuickFacility?.hourlyPrice,
    quickBookingDate,
    quickBookingSlot,
    pricingRules,
    campaignRecords,
  ]);

  const filteredOwnerBookings = useMemo(() => {
    return ownerBookings.filter((b) => {
      if (bookingSourceFilter !== 'ALL') {
        const src = b.source || 'kadrokur';
        if (src !== bookingSourceFilter) return false;
      }
      if (bookingStatusFilter !== 'ALL' && b.status !== bookingStatusFilter) {
        return false;
      }
      return true;
    });
  }, [ownerBookings, bookingSourceFilter, bookingStatusFilter]);

  const overviewStats = useMemo(() => {
    const today = getTodayIsoDate();
    const currentMonthPrefix = today.slice(0, 7);

    const todayBookings = ownerBookings.filter(
      (b) => b.date === today && b.status !== 'cancelled' && b.status !== 'rejected'
    );
    const todayRevenue = todayBookings
      .filter((b) => b.status === 'approved')
      .reduce((acc, b) => acc + (Number(b.totalPrice) || 0), 0);

    const pendingCount = ownerBookings.filter((b) => b.status === 'pending').length;

    const monthlyRevenue = ownerBookings
      .filter(
        (b) => (b.date || '').startsWith(currentMonthPrefix) && b.status === 'approved'
      )
      .reduce((acc, b) => acc + (Number(b.totalPrice) || 0), 0);

    const activeFacs = myFacilities.filter((f) => f.isActive !== false);
    const totalSlotsToday = activeFacs.reduce(
      (acc, f) => acc + buildSlotsForFacility(f).length,
      0
    );

    const occupiedTodayCount = todayBookings.length;
    const blockedTodayCount = ownerDateBlockedSlots.filter((bs) =>
      activeFacs.some((f) => f.id === bs.facilityId)
    ).length;

    const busySlots = Math.min(totalSlotsToday, occupiedTodayCount + blockedTodayCount);
    const freeSlots = Math.max(0, totalSlotsToday - busySlots);
    const occupancyRate =
      totalSlotsToday > 0 ? Math.round((busySlots / totalSlotsToday) * 100) : 0;

    return {
      todayBookingsCount: todayBookings.length,
      todayRevenue,
      pendingCount,
      freeSlots,
      busySlots,
      occupancyRate,
      monthlyRevenue,
    };
  }, [ownerBookings, myFacilities, ownerDateBlockedSlots]);

  const aggregatedCustomers = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        recordId?: string;
        name: string;
        phone: string;
        email: string;
        bookingCount: number;
        totalSpent: number;
        lastDate: string;
        vip: boolean;
        note: string;
      }
    >();

    customerRecords.forEach((rec) => {
      const k = rec.customerKey || normalizeCustomerKey(rec.name, rec.phone, rec.email);
      map.set(k, {
        key: k,
        recordId: rec.id,
        name: rec.name,
        phone: rec.phone || '',
        email: rec.email || '',
        bookingCount: 0,
        totalSpent: 0,
        lastDate: '-',
        vip: Boolean(rec.vip),
        note: rec.note || '',
      });
    });

    ownerBookings.forEach((b) => {
      if (b.status === 'cancelled' || b.status === 'rejected') return;
      const k = normalizeCustomerKey(b.userName, b.userPhone, b.userEmail);
      const existing = map.get(k);
      const amt = Number(b.totalPrice) || 0;
      if (!existing) {
        map.set(k, {
          key: k,
          name: b.userName || 'Müşteri',
          phone: b.userPhone || '',
          email: b.userEmail || '',
          bookingCount: 1,
          totalSpent: amt,
          lastDate: b.date || '-',
          vip: false,
          note: '',
        });
      } else {
        existing.bookingCount += 1;
        existing.totalSpent += amt;
        if (!existing.phone && b.userPhone) existing.phone = b.userPhone;
        if (!existing.email && b.userEmail) existing.email = b.userEmail;
        if ((b.date || '') > existing.lastDate || existing.lastDate === '-') {
          existing.lastDate = b.date || existing.lastDate;
        }
      }
    });

    const q = customerSearch.trim().toLowerCase();
    return Array.from(map.values())
      .filter((c) => {
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.totalSpent - a.totalSpent);
  }, [customerRecords, ownerBookings, customerSearch]);

  const financeSummary = useMemo(() => {
    const validBookings = ownerBookings.filter(
      (b) => b.status !== 'cancelled' && b.status !== 'rejected'
    );
    const paidTotal = validBookings
      .filter((b) => (b.paymentStatus || 'unpaid') === 'paid')
      .reduce((acc, b) => acc + (Number(b.totalPrice) || 0), 0);

    const partialTotal = validBookings
      .filter((b) => b.paymentStatus === 'partial')
      .reduce((acc, b) => acc + Math.round((Number(b.totalPrice) || 0) * 0.5), 0);

    const unpaidTotal = validBookings
      .filter((b) => (b.paymentStatus || 'unpaid') === 'unpaid')
      .reduce((acc, b) => acc + (Number(b.totalPrice) || 0), 0);

    const refundedTotal = ownerBookings
      .filter((b) => b.paymentStatus === 'refunded')
      .reduce((acc, b) => acc + (Number(b.totalPrice) || 0), 0);

    const expenseTotal = expenseRecords.reduce(
      (acc, ex) => acc + (Number(ex.amount) || 0),
      0
    );

    const netIncome = paidTotal + partialTotal - refundedTotal - expenseTotal;

    return {
      paidTotal,
      partialTotal,
      unpaidTotal,
      refundedTotal,
      expenseTotal,
      netIncome,
    };
  }, [ownerBookings, expenseRecords]);

  const reportRows = useMemo(() => {
    const today = getTodayIsoDate();
    const weekStart = addDaysToIsoDate(today, -6);
    const monthPrefix = today.slice(0, 7);

    const filtered = ownerBookings.filter((b) => {
      if (b.status === 'cancelled' || b.status === 'rejected') return false;
      if (reportPeriod === 'daily') return b.date === today;
      if (reportPeriod === 'weekly') return b.date >= weekStart && b.date <= today;
      return (b.date || '').startsWith(monthPrefix);
    });

    return myFacilities.map((fac) => {
      const facBookings = filtered.filter((b) => b.facilityId === fac.id);
      const revenue = facBookings.reduce((acc, b) => acc + (Number(b.totalPrice) || 0), 0);
      const daysMultiplier =
        reportPeriod === 'daily' ? 1 : reportPeriod === 'weekly' ? 7 : 30;
      const capacitySlots = buildSlotsForFacility(fac).length * daysMultiplier;
      const occupancy =
        capacitySlots > 0
          ? Math.min(100, Math.round((facBookings.length / capacitySlots) * 100))
          : 0;
      return {
        facilityId: fac.id,
        facilityName: fac.name,
        district: fac.district,
        bookingCount: facBookings.length,
        revenue,
        occupancy,
      };
    });
  }, [ownerBookings, myFacilities, reportPeriod]);

  const handleExportReportCsv = () => {
    const headers = [
      'Tesis Adı',
      'İlçe',
      'Dönem',
      'Rezervasyon Sayısı',
      'Ciro (TL)',
      'Doluluk (%)',
    ];
    const periodLabel =
      reportPeriod === 'daily' ? 'Günlük' : reportPeriod === 'weekly' ? 'Haftalık' : 'Aylık';
    const lines = [
      headers.join(';'),
      ...reportRows.map((r) =>
        [
          `"${r.facilityName.replace(/"/g, '""')}"`,
          `"${r.district.replace(/"/g, '""')}"`,
          periodLabel,
          r.bookingCount,
          r.revenue,
          r.occupancy,
        ].join(';')
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kadrokur-rapor-${reportPeriod}-${getTodayIsoDate()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveCustomerEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !newCustomerName.trim()) return;
    const key = normalizeCustomerKey(newCustomerName.trim(), newCustomerPhone.trim());
    try {
      await setDoc(
        doc(db, 'customers', `${currentUser.uid}_${key}`),
        {
          managerUid: currentUser.uid,
          customerKey: key,
          name: newCustomerName.trim(),
          phone: newCustomerPhone.trim(),
          email: '',
          vip: newCustomerVip,
          note: newCustomerNote.trim(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setNewCustomerName('');
      setNewCustomerPhone('');
      setNewCustomerNote('');
      setNewCustomerVip(false);
      setFeedbackMsg({ type: 'ok', text: 'Müşteri kaydı ve notu güncellendi.' });
    } catch (err) {
      console.error(err);
      setFeedbackMsg({ type: 'err', text: 'Müşteri kaydı güncellenemedi.' });
    }
  };

  const handleToggleCustomerVip = async (cust: {
    key: string;
    recordId?: string;
    name: string;
    phone: string;
    email: string;
    vip: boolean;
    note: string;
  }) => {
    if (!currentUser) return;
    const docId = cust.recordId || `${currentUser.uid}_${cust.key}`;
    try {
      await setDoc(
        doc(db, 'customers', docId),
        {
          managerUid: currentUser.uid,
          customerKey: cust.key,
          name: cust.name,
          phone: cust.phone,
          email: cust.email,
          vip: !cust.vip,
          note: cust.note,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      console.error(err);
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const fac = myFacilities.find((f) => f.id === expenseFacilityId) || myFacilities[0];
    if (!currentUser || !fac || !expenseTitle.trim()) return;
    setSavingExpense(true);
    try {
      await addDoc(collection(db, 'facilityExpenses'), {
        managerUid: currentUser.uid,
        facilityId: fac.id,
        facilityName: fac.name,
        title: expenseTitle.trim(),
        category: expenseCategory,
        amount: Number(expenseAmount) || 0,
        date: expenseDate,
        note: expenseNote.trim(),
        createdAt: serverTimestamp(),
      });
      setExpenseTitle('');
      setExpenseNote('');
      setFeedbackMsg({ type: 'ok', text: 'Gider kaydı finans defterine eklendi.' });
    } catch (err) {
      console.error(err);
      setFeedbackMsg({ type: 'err', text: 'Gider kaydedilirken hata oluştu.' });
    } finally {
      setSavingExpense(false);
    }
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    const fac = myFacilities.find((f) => f.id === campaignFacilityId) || myFacilities[0];
    if (!currentUser || !fac || !campaignTitle.trim()) return;
    setSavingCampaign(true);
    try {
      await addDoc(collection(db, 'facilityCampaigns'), {
        managerUid: currentUser.uid,
        facilityId: fac.id,
        facilityName: fac.name,
        title: campaignTitle.trim(),
        code: campaignCode.trim().toUpperCase(),
        campaignType,
        discountPercent: Number(campaignDiscountPercent) || 0,
        fixedPrice: Number(campaignFixedPrice) || 0,
        startDate: campaignStartDate,
        endDate: campaignEndDate,
        active: true,
        createdAt: serverTimestamp(),
      });
      setCampaignTitle('');
      setCampaignCode('');
      setFeedbackMsg({ type: 'ok', text: 'Kampanya oluşturuldu ve aktif hale getirildi.' });
    } catch (err) {
      console.error(err);
      setFeedbackMsg({ type: 'err', text: 'Kampanya oluşturulurken hata oluştu.' });
    } finally {
      setSavingCampaign(false);
    }
  };

  const handleToggleCampaign = async (camp: CampaignRecord) => {
    try {
      await updateDoc(doc(db, 'facilityCampaigns', camp.id), {
        active: !camp.active,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.error(err);
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const fac = myFacilities.find((f) => f.id === staffFacilityId) || myFacilities[0];
    if (!currentUser || !fac || !staffName.trim()) return;
    setSavingStaff(true);
    try {
      await addDoc(collection(db, 'facilityStaff'), {
        managerUid: currentUser.uid,
        facilityId: fac.id,
        facilityName: fac.name,
        name: staffName.trim(),
        phone: staffPhone.trim(),
        role: staffRole,
        shift: staffShift.trim(),
        permissions: staffPermissions.trim(),
        active: true,
        createdAt: serverTimestamp(),
      });
      setStaffName('');
      setStaffPhone('');
      setFeedbackMsg({ type: 'ok', text: 'Personel kaydı eklendi.' });
    } catch (err) {
      console.error(err);
      setFeedbackMsg({ type: 'err', text: 'Personel kaydedilirken hata oluştu.' });
    } finally {
      setSavingStaff(false);
    }
  };

  const handleToggleStaffActive = async (st: StaffRecord) => {
    try {
      await updateDoc(doc(db, 'facilityStaff', st.id), {
        active: !st.active,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.error(err);
    }
  };

  const handleMarkNotificationRead = async (notifId: string) => {
    try {
      await updateDoc(doc(db, 'notifications', notifId), {
        read: true,
      });
    } catch (err) {
      console.error(err);
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    const unread = ownerNotifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    try {
      const batch = writeBatch(db);
      unread.forEach((n) => {
        batch.update(doc(db, 'notifications', n.id), { read: true });
      });
      await batch.commit();
      setFeedbackMsg({ type: 'ok', text: 'Tüm bildirimler okundu olarak işaretlendi.' });
    } catch (err) {
      console.error(err);
    }
  };

  const handleSavePricingRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !selectedPricingFacility) return;
    setSavingRule(true);
    setFeedbackMsg(null);
    try {
      const autoTitle =
        ruleTitle.trim() ||
        (ruleType === 'hourly'
          ? `Saatlik Tarife (${ruleTimeSlot})`
          : ruleType === 'weekday'
          ? 'Hafta İçi Tarifesi'
          : ruleType === 'weekend'
          ? 'Hafta Sonu Tarifesi'
          : ruleType === 'daytime'
          ? 'Gündüz Tarifesi'
          : ruleType === 'evening'
          ? 'Akşam Tarifesi'
          : ruleType === 'night'
          ? 'Gece Tarifesi'
          : ruleType === 'promo'
          ? 'Kampanyalı Fiyat'
          : `Özel Tarih Tarifesi (${ruleStartDate})`);

      await addDoc(collection(db, 'facilityPricingRules'), {
        facilityId: selectedPricingFacility.id,
        managerUid: currentUser.uid,
        title: autoTitle,
        ruleType,
        price: Number(rulePrice) || 0,
        timeSlot: ruleType === 'hourly' ? ruleTimeSlot : '',
        startHour: Number(ruleStartHour),
        endHour: Number(ruleEndHour),
        startDate:
          ruleType === 'special_day' || ruleType === 'date_range' || ruleType === 'promo'
            ? ruleStartDate
            : '',
        endDate:
          ruleType === 'special_day' || ruleType === 'date_range' || ruleType === 'promo'
            ? ruleEndDate
            : '',
        active: true,
        createdAt: serverTimestamp(),
      });

      setRuleTitle('');
      setFeedbackMsg({
        type: 'ok',
        text: 'Fiyat kuralı kaydedildi. Yalnızca gelecekteki yeni rezervasyonlara uygulanır.',
      });
    } catch (err) {
      console.error(err);
      setFeedbackMsg({ type: 'err', text: 'Fiyat kuralı kaydedilirken hata oluştu.' });
    } finally {
      setSavingRule(false);
    }
  };

  const handleToggleRuleActive = async (rule: PricingRuleItem) => {
    try {
      await updateDoc(doc(db, 'facilityPricingRules', rule.id), {
        active: !rule.active,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeletePricingRule = async (ruleId: string) => {
    try {
      await deleteDoc(doc(db, 'facilityPricingRules', ruleId));
      setFeedbackMsg({ type: 'ok', text: 'Fiyat kuralı silindi.' });
    } catch (err) {
      console.error(err);
    }
  };

  const handleQuickCreateOwnerBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !selectedQuickFacility) return;
    if (!quickBookingCustomer.trim()) {
      setFeedbackMsg({ type: 'err', text: 'Lütfen müşteri adı girin.' });
      return;
    }

    const lockDocId = `${selectedQuickFacility.id}_${quickBookingDate}_${quickBookingSlot}`;
    const blockDocId = `${selectedQuickFacility.id}_${quickBookingDate}_${quickBookingSlot}`;

    setSavingQuickBooking(true);
    setFeedbackMsg(null);
    try {
      await runTransaction(db, async (tx) => {
        const lockRef = doc(db, 'bookingSlotLocks', lockDocId);
        const blockRef = doc(db, 'blockedSlots', blockDocId);
        const [lockSnap, blockSnap] = await Promise.all([
          tx.get(lockRef),
          tx.get(blockRef),
        ]);

        if (blockSnap.exists()) {
          throw new Error('Seçilen tarih ve saat işletme tarafından kapalı.');
        }
        if (lockSnap.exists() && lockSnap.data()?.active === true) {
          throw new Error('Seçilen tarih ve saatte zaten aktif bir rezervasyon mevcut.');
        }

        const newBookingRef = doc(collection(db, 'bookings'));
        tx.set(newBookingRef, {
          facilityId: selectedQuickFacility.id,
          facilityName: selectedQuickFacility.name,
          managerUid: currentUser.uid,
          userUid: currentUser.uid,
          userName: quickBookingCustomer.trim(),
          userPhone: quickBookingPhone.trim(),
          date: quickBookingDate,
          timeSlot: quickBookingSlot,
          durationHours: 1,
          totalPrice: Number(quickBookingPrice) || 0,
          status: 'approved',
          source: quickBookingSource,
          paymentStatus: 'unpaid',
          paymentMethod: 'none',
          createdAt: serverTimestamp(),
        });

        tx.set(lockRef, {
          active: true,
          facilityId: selectedQuickFacility.id,
          date: quickBookingDate,
          timeSlot: quickBookingSlot,
          bookingId: newBookingRef.id,
          managerUid: currentUser.uid,
          updatedAt: serverTimestamp(),
        });
      });

      setQuickBookingCustomer('');
      setQuickBookingPhone('');
      setFeedbackMsg({
        type: 'ok',
        text: `${
          quickBookingSource === 'phone' ? 'Telefon rezervasyonu' : 'Manuel rezervasyon'
        } çakışma kontrolüyle kaydedildi.`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Rezervasyon kaydedilirken hata oluştu.';
      setFeedbackMsg({ type: 'err', text: msg });
    } finally {
      setSavingQuickBooking(false);
    }
  };

  const handleUpdatePaymentStatus = async (
    bookingId: string,
    paymentStatus: NonNullable<BookingItem['paymentStatus']>,
    paymentMethod?: NonNullable<BookingItem['paymentMethod']>
  ) => {
    try {
      await updateDoc(doc(db, 'bookings', bookingId), {
        paymentStatus,
        ...(paymentMethod ? { paymentMethod } : {}),
        updatedAt: serverTimestamp(),
      });
      setFeedbackMsg({ type: 'ok', text: 'Ödeme bilgisi güncellendi.' });
    } catch (err) {
      console.error(err);
      setFeedbackMsg({ type: 'err', text: 'Ödeme bilgisi güncellenemedi.' });
    }
  };

  const getCellStatusForCalendar = (
    facilityId: string,
    dateStr: string,
    slotStr: string
  ): {
    kind: 'approved' | 'pending' | 'blocked' | 'past' | 'free';
    booking: BookingItem | null;
    blocked: BlockedSlotItem | null;
    isPast: boolean;
  } => {
    const activeBooking =
      ownerBookings.find(
        (b) =>
          b.facilityId === facilityId &&
          b.date === dateStr &&
          b.timeSlot === slotStr &&
          b.status !== 'cancelled' &&
          b.status !== 'rejected'
      ) || null;

    const blockedItem =
      ownerAllBlockedSlots.find(
        (bs) =>
          bs.facilityId === facilityId && bs.date === dateStr && bs.timeSlot === slotStr
      ) || null;

    const past = isSlotPastForDate(slotStr, dateStr);

    if (activeBooking) {
      return {
        kind: activeBooking.status === 'approved' ? 'approved' : 'pending',
        booking: activeBooking,
        blocked: blockedItem,
        isPast: past,
      };
    }
    if (blockedItem) {
      return {
        kind: 'blocked',
        booking: null,
        blocked: blockedItem,
        isPast: past,
      };
    }
    if (past) {
      return {
        kind: 'past',
        booking: null,
        blocked: null,
        isPast: true,
      };
    }
    return {
      kind: 'free',
      booking: null,
      blocked: null,
      isPast: false,
    };
  };

  const handleSelectCalendarCell = (dateStr: string, slotStr: string) => {
    if (!selectedCalFacility) return;
    const statusInfo = getCellStatusForCalendar(selectedCalFacility.id, dateStr, slotStr);
    setInspectedCell({
      date: dateStr,
      slot: slotStr,
      booking: statusInfo.booking,
      blocked: statusInfo.blocked,
      isPast: statusInfo.isPast,
    });
    setManualCustomerName('');
    setManualCustomerPhone('');
    setManualNote('');
    setManualPrice(getEffectiveSlotPrice(selectedCalFacility, dateStr, slotStr));
    setManualSource('phone');

    const nextFree =
      calSlots.find(
        (s) =>
          s !== slotStr &&
          getCellStatusForCalendar(selectedCalFacility.id, dateStr, s).kind === 'free'
      ) || slotStr;
    setRescheduleSlot(nextFree);
  };

  const handleCreateManualOrPhoneBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !selectedCalFacility || !inspectedCell) return;
    if (!manualCustomerName.trim()) {
      setFeedbackMsg({ type: 'err', text: 'Lütfen müşteri adı girin.' });
      return;
    }

    const { date, slot } = inspectedCell;
    const conflictDocId = `${selectedCalFacility.id}_${date}_${slot}`;
    const blockedDocId = `${selectedCalFacility.id}_${date}_${slot}`;

    setSavingManualBooking(true);
    setFeedbackMsg(null);
    try {
      await runTransaction(db, async (tx) => {
        const lockRef = doc(db, 'bookingSlotLocks', conflictDocId);
        const blockRef = doc(db, 'blockedSlots', blockedDocId);

        const [lockSnap, blockSnap] = await Promise.all([
          tx.get(lockRef),
          tx.get(blockRef),
        ]);

        if (blockSnap.exists()) {
          throw new Error('Bu saat dilimi işletme tarafından kapatılmış.');
        }
        if (lockSnap.exists() && lockSnap.data()?.active === true) {
          throw new Error('Bu saha ve saat dilimi için zaten aktif bir rezervasyon var.');
        }

        const newBookingRef = doc(collection(db, 'bookings'));
        tx.set(newBookingRef, {
          facilityId: selectedCalFacility.id,
          facilityName: selectedCalFacility.name,
          managerUid: currentUser.uid,
          userUid: currentUser.uid,
          userName: manualCustomerName.trim(),
          userPhone: manualCustomerPhone.trim(),
          date,
          timeSlot: slot,
          durationHours: 1,
          totalPrice: Number(manualPrice) || 0,
          status: 'approved',
          source: manualSource,
          paymentStatus: 'unpaid',
          paymentMethod: 'none',
          note: manualNote.trim(),
          createdAt: serverTimestamp(),
        });

        tx.set(lockRef, {
          active: true,
          facilityId: selectedCalFacility.id,
          date,
          timeSlot: slot,
          bookingId: newBookingRef.id,
          managerUid: currentUser.uid,
          updatedAt: serverTimestamp(),
        });
      });

      setFeedbackMsg({
        type: 'ok',
        text: `${selectedCalFacility.name} · ${date} ${slot} için rezervasyon kaydedildi ve çakışma kilidi aktif edildi.`,
      });
      setInspectedCell((prev) =>
        prev
          ? {
              ...prev,
              booking: {
                id: 'temp',
                facilityId: selectedCalFacility.id,
                facilityName: selectedCalFacility.name,
                managerUid: currentUser.uid,
                userUid: currentUser.uid,
                userName: manualCustomerName.trim(),
                userPhone: manualCustomerPhone.trim(),
                date,
                timeSlot: slot,
                durationHours: 1,
                totalPrice: Number(manualPrice) || 0,
                status: 'approved',
                source: manualSource,
                paymentStatus: 'unpaid',
                paymentMethod: 'none',
                note: manualNote.trim(),
              },
            }
          : null
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Rezervasyon kaydedilirken çakışma oluştu.';
      setFeedbackMsg({ type: 'err', text: msg });
    } finally {
      setSavingManualBooking(false);
    }
  };

  const handleRescheduleBooking = async () => {
    if (!currentUser || !selectedCalFacility || !inspectedCell?.booking) return;
    const b = inspectedCell.booking;
    if (rescheduleSlot === b.timeSlot) {
      setFeedbackMsg({ type: 'err', text: 'Lütfen farklı bir saat dilimi seçin.' });
      return;
    }

    const oldLockId = `${selectedCalFacility.id}_${b.date}_${b.timeSlot}`;
    const newLockId = `${selectedCalFacility.id}_${b.date}_${rescheduleSlot}`;
    const newBlockId = `${selectedCalFacility.id}_${b.date}_${rescheduleSlot}`;

    setReschedulingBooking(true);
    setFeedbackMsg(null);
    try {
      await runTransaction(db, async (tx) => {
        const oldLockRef = doc(db, 'bookingSlotLocks', oldLockId);
        const newLockRef = doc(db, 'bookingSlotLocks', newLockId);
        const newBlockRef = doc(db, 'blockedSlots', newBlockId);
        const bookingRef = doc(db, 'bookings', b.id);

        const [newLockSnap, newBlockSnap] = await Promise.all([
          tx.get(newLockRef),
          tx.get(newBlockRef),
        ]);

        if (newBlockSnap.exists()) {
          throw new Error('Hedef saat dilimi kapalı.');
        }
        if (newLockSnap.exists() && newLockSnap.data()?.active === true) {
          throw new Error('Hedef saat dilimi zaten dolu, çakışma engellendi.');
        }

        tx.update(bookingRef, {
          timeSlot: rescheduleSlot,
          updatedAt: serverTimestamp(),
        });

        tx.set(
          oldLockRef,
          {
            active: false,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );

        tx.set(newLockRef, {
          active: true,
          facilityId: selectedCalFacility.id,
          date: b.date,
          timeSlot: rescheduleSlot,
          bookingId: b.id,
          managerUid: currentUser.uid,
          updatedAt: serverTimestamp(),
        });
      });

      setFeedbackMsg({
        type: 'ok',
        text: `Rezervasyon ${b.timeSlot} saatinden ${rescheduleSlot} saatine taşındı.`,
      });
      setInspectedCell((prev) =>
        prev && prev.booking
          ? {
              ...prev,
              slot: rescheduleSlot,
              booking: { ...prev.booking, timeSlot: rescheduleSlot },
            }
          : null
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Saat taşıma sırasında hata oluştu.';
      setFeedbackMsg({ type: 'err', text: msg });
    } finally {
      setReschedulingBooking(false);
    }
  };

  const handleRangeBlockSlots = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !selectedCalFacility) return;
    if (rangeEndDate < rangeStartDate) {
      setFeedbackMsg({
        type: 'err',
        text: 'Bitiş tarihi başlangıç tarihinden önce olamaz.',
      });
      return;
    }

    const startIdx = calSlots.indexOf(rangeStartSlot);
    const endIdx = calSlots.indexOf(rangeEndSlot);
    if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
      setFeedbackMsg({
        type: 'err',
        text: 'Lütfen geçerli bir saat aralığı seçin.',
      });
      return;
    }

    const chosenSlots = calSlots.slice(startIdx, endIdx + 1);
    const dates: string[] = [];
    let cursor = rangeStartDate;
    let guard = 0;
    while (cursor <= rangeEndDate && guard < 31) {
      dates.push(cursor);
      cursor = addDaysToIsoDate(cursor, 1);
      guard++;
    }

    setProcessingRangeBlock(true);
    setFeedbackMsg(null);
    try {
      let count = 0;
      for (const dt of dates) {
        for (const sl of chosenSlots) {
          const docId = `${selectedCalFacility.id}_${dt}_${sl}`;
          await setDoc(doc(db, 'blockedSlots', docId), {
            facilityId: selectedCalFacility.id,
            managerUid: currentUser.uid,
            date: dt,
            timeSlot: sl,
            reason: rangeBlockReason.trim() || 'Bakım / Özel Etkinlik',
            createdAt: serverTimestamp(),
          });
          count++;
        }
      }
      setFeedbackMsg({
        type: 'ok',
        text: `${selectedCalFacility.name} için ${count} saat dilimi kapatıldı.`,
      });
    } catch (err) {
      console.error(err);
      setFeedbackMsg({ type: 'err', text: 'Aralık kapatma sırasında hata oluştu.' });
    } finally {
      setProcessingRangeBlock(false);
    }
  };

  const findRoomForBooking = (booking: BookingItem): ExistingRoomRef | null => {
    const normFac = (booking.facilityName || '').trim().toLowerCase();
    return (
      liveRooms.find((r) => {
        const sameDate = (r.matchDate || '') === booking.date;
        const sameTime = (r.startTime || '') === booking.timeSlot;
        const samePitch = (r.pitchName || '').trim().toLowerCase() === normFac;
        return sameDate && sameTime && samePitch;
      }) || null
    );
  };

  const handleOpenExistingRoom = (roomId: string) => {
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('room', roomId);
      window.location.href = u.toString();
    } catch {
      window.location.search = `?room=${encodeURIComponent(roomId)}`;
    }
  };

  const isFacilitySubscriptionLocked = (facility: FacilityItem): boolean => {
    if (facility.isActive === false) return true;
    const status = facility.subscription?.status || 'trial_free';
    if (status === 'suspended') return true;
    if (!paidBillingActive) return false;
    if (status === 'past_due') return true;
    if (facility.subscription?.paidUntil) {
      const exp = new Date(facility.subscription.paidUntil).getTime();
      if (!Number.isNaN(exp) && exp < Date.now()) {
        return true;
      }
    }
    return false;
  };

  const getUnavailableSlotsForFacilityOnDate = (facilityId: string): Set<string> => {
    const set = new Set<string>();
    allDateBookings.forEach((b) => {
      if (b.facilityId === facilityId && (b.status === 'pending' || b.status === 'approved')) {
        set.add(b.timeSlot);
      }
    });
    allDateBlockedSlots.forEach((bs) => {
      if (bs.facilityId === facilityId) {
        set.add(bs.timeSlot);
      }
    });
    return set;
  };

  const getAvailableSlotsForFacility = (facility: FacilityItem): string[] => {
    if (isFacilitySubscriptionLocked(facility)) return [];
    const allSlots = buildSlotsForFacility(facility);
    const unavailable = getUnavailableSlotsForFacilityOnDate(facility.id);
    return allSlots.filter((slot) => {
      if (unavailable.has(slot)) return false;
      if (isSlotPastForDate(slot, bookingDate)) return false;
      if (quickFilter === 'evening') {
        const hour = Number(slot.split(':')[0] || 0);
        return hour >= 19;
      }
      return true;
    });
  };

  const availableCities = useMemo(() => {
    const cities = Array.from(
      new Set(
        liveFacilities
          .filter((f) => f.isActive !== false)
          .map((f) => (f.city || '').trim())
          .filter(Boolean)
      )
    );
    return cities.sort((a, b) => a.localeCompare(b, 'tr'));
  }, [liveFacilities]);

  const availableDistricts = useMemo(() => {
    const pool = liveFacilities.filter((f) => {
      if (f.isActive === false) return false;
      if (selectedCity === 'ALL') return true;
      return (f.city || '').trim() === selectedCity;
    });
    const dists = Array.from(
      new Set(pool.map((f) => (f.district || '').trim()).filter(Boolean))
    );
    return dists.sort((a, b) => a.localeCompare(b, 'tr'));
  }, [liveFacilities, selectedCity]);

  const filteredFacilities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = liveFacilities.filter((f) => {
      if (f.isActive === false) return false;
      if (selectedCity !== 'ALL' && (f.city || '').trim() !== selectedCity) {
        return false;
      }
      if (selectedDistrict !== 'ALL' && (f.district || '').trim() !== selectedDistrict) {
        return false;
      }
      if (quickFilter === '7v7' && (f.pitchFormat || '7v7') !== '7v7') {
        return false;
      }
      if (quickFilter === '8v8' && (f.pitchFormat || '7v7') !== '8v8') {
        return false;
      }
      if (quickFilter === 'evening') {
        const availableEveningSlots = getAvailableSlotsForFacility(f);
        if (availableEveningSlots.length === 0) return false;
      }
      if (!q) return true;
      return (
        (f.name || '').toLowerCase().includes(q) ||
        (f.city || '').toLowerCase().includes(q) ||
        (f.district || '').toLowerCase().includes(q) ||
        (f.address || '').toLowerCase().includes(q)
      );
    });

    if (sortBy === 'default') return list;

    return [...list].sort((a, b) => {
      if (sortBy === 'cheapest') {
        return (Number(a.hourlyPrice) || 0) - (Number(b.hourlyPrice) || 0);
      }
      const slotsA = getAvailableSlotsForFacility(a);
      const slotsB = getAvailableSlotsForFacility(b);
      if (sortBy === 'most_free') {
        return slotsB.length - slotsA.length;
      }
      return slotToMinutes(slotsA[0] || null) - slotToMinutes(slotsB[0] || null);
    });
  }, [
    liveFacilities,
    selectedCity,
    selectedDistrict,
    quickFilter,
    sortBy,
    searchQuery,
    allDateBookings,
    allDateBlockedSlots,
    bookingDate,
    paidBillingActive,
  ]);

  const generatedTimeSlots = useMemo(
    () => buildSlotsForFacility(selectedFacility),
    [selectedFacility]
  );

  const bookedHoursSet = useMemo(() => {
    if (!selectedFacility?.id) return new Set<string>();
    return getUnavailableSlotsForFacilityOnDate(selectedFacility.id);
  }, [selectedFacility?.id, allDateBookings, allDateBlockedSlots]);

  const selectedBlockFacility = useMemo(
    () => myFacilities.find((f) => f.id === blockFacilityId) || myFacilities[0] || null,
    [myFacilities, blockFacilityId]
  );

  const blockFacilitySlots = useMemo(
    () => buildSlotsForFacility(selectedBlockFacility),
    [selectedBlockFacility]
  );

  const blockedSetForOwnerFacility = useMemo(() => {
    const set = new Set<string>();
    if (!selectedBlockFacility?.id) return set;
    ownerDateBlockedSlots.forEach((bs) => {
      if (bs.facilityId === selectedBlockFacility.id) {
        set.add(bs.timeSlot);
      }
    });
    return set;
  }, [ownerDateBlockedSlots, selectedBlockFacility?.id]);

  useEffect(() => {
    if (!selectedFacility) return;
    const latestFac = liveFacilities.find((f) => f.id === selectedFacility.id);
    if (latestFac) {
      setSelectedFacility(latestFac);
    }
  }, [liveFacilities, selectedFacility?.id]);

  useEffect(() => {
    if (!selectedFacility || isFacilitySubscriptionLocked(selectedFacility)) return;
    const allSlots = buildSlotsForFacility(selectedFacility);
    const unavailable = getUnavailableSlotsForFacilityOnDate(selectedFacility.id);
    if (allSlots.length === 0) return;

    const isCurrentUnavailable =
      !allSlots.includes(selectedSlot) ||
      unavailable.has(selectedSlot) ||
      isSlotPastForDate(selectedSlot, bookingDate);

    if (isCurrentUnavailable) {
      const firstFree = allSlots.find(
        (s) => !unavailable.has(s) && !isSlotPastForDate(s, bookingDate)
      );
      if (firstFree) {
        setSelectedSlot(firstFree);
      }
    }
  }, [
    selectedFacility?.id,
    bookingDate,
    allDateBookings,
    allDateBlockedSlots,
    paidBillingActive,
  ]);

  const handleToggleBlockSlot = async (
    slot: string,
    targetFacility: FacilityItem | null = selectedBlockFacility,
    targetDate: string = blockDate
  ) => {
    if (!currentUser || !targetFacility) return;
    const docId = `${targetFacility.id}_${targetDate}_${slot}`;
    const isAlreadyBlocked = ownerAllBlockedSlots.some(
      (bs) => bs.facilityId === targetFacility.id && bs.date === targetDate && bs.timeSlot === slot
    );
    setTogglingSlot(slot);
    setFeedbackMsg(null);
    try {
      if (isAlreadyBlocked) {
        await deleteDoc(doc(db, 'blockedSlots', docId));
        setFeedbackMsg({
          type: 'ok',
          text: `${targetFacility.name} · ${targetDate} ${slot} saati yeniden açıldı.`,
        });
      } else {
        await setDoc(doc(db, 'blockedSlots', docId), {
          facilityId: targetFacility.id,
          managerUid: currentUser.uid,
          date: targetDate,
          timeSlot: slot,
          reason: blockReason.trim() || 'İşletme tarafından kapatıldı',
          createdAt: serverTimestamp(),
        });
        setFeedbackMsg({
          type: 'ok',
          text: `${targetFacility.name} · ${targetDate} ${slot} saati kilitlendi.`,
        });
      }
      setInspectedCell(null);
    } catch (err) {
      console.error(err);
      setFeedbackMsg({
        type: 'err',
        text: 'Saat kilitleme/açma işlemi sırasında hata oluştu.',
      });
    } finally {
      setTogglingSlot(null);
    }
  };

  const handleCreateBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackMsg(null);

    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!selectedFacility) return;

    if (isFacilitySubscriptionLocked(selectedFacility)) {
      setFeedbackMsg({
        type: 'err',
        text: 'Bu tesisin abonman süresi dolduğu veya pasif olduğu için yeni randevu alınamıyor.',
      });
      return;
    }

    if (bookedHoursSet.has(selectedSlot) || isSlotPastForDate(selectedSlot, bookingDate)) {
      setFeedbackMsg({
        type: 'err',
        text: 'Seçtiğiniz saat dilimi dolu veya geçmiş, lütfen müsait bir saat seçin.',
      });
      return;
    }

    const computedPrice = getEffectiveSlotPrice(selectedFacility, bookingDate, selectedSlot);
    const lockDocId = `${selectedFacility.id}_${bookingDate}_${selectedSlot}`;
    setSubmittingBooking(true);
    try {
      await runTransaction(db, async (tx) => {
        const lockRef = doc(db, 'bookingSlotLocks', lockDocId);
        const lockSnap = await tx.get(lockRef);

        if (lockSnap.exists() && lockSnap.data()?.active === true) {
          throw new Error(
            'Bu saat dilimi başka bir kullanıcı tarafından az önce rezerve edildi.'
          );
        }

        const newBookingRef = doc(collection(db, 'bookings'));
        tx.set(newBookingRef, {
          facilityId: selectedFacility.id,
          facilityName: selectedFacility.name,
          managerUid: selectedFacility.managerUid || '',
          userUid: currentUser.uid,
          userName: currentUser.displayName || currentUser.email || 'Oyuncu',
          userEmail: currentUser.email || '',
          userPhone: playerPhone.trim(),
          date: bookingDate,
          timeSlot: selectedSlot,
          durationHours: 1,
          totalPrice: computedPrice,
          status: 'pending' as const,
          source: 'kadrokur' as const,
          paymentStatus: 'unpaid' as const,
          paymentMethod: 'none' as const,
          note: bookingNote.trim(),
          createdAt: serverTimestamp(),
        });

        tx.set(lockRef, {
          active: true,
          facilityId: selectedFacility.id,
          date: bookingDate,
          timeSlot: selectedSlot,
          bookingId: newBookingRef.id,
          managerUid: selectedFacility.managerUid || '',
          updatedAt: serverTimestamp(),
        });

        if (selectedFacility.managerUid) {
          const notifRef = doc(collection(db, 'notifications'));
          tx.set(notifRef, {
            recipientUid: selectedFacility.managerUid,
            managerUid: selectedFacility.managerUid,
            type: 'new_booking',
            title: 'Yeni Halı Saha Randevu Talebi',
            body: `${selectedFacility.name} · ${bookingDate} ${selectedSlot} için yeni talep geldi.`,
            read: false,
            createdAt: serverTimestamp(),
          });
        }
      });

      setFeedbackMsg({
        type: 'ok',
        text: 'Randevu talebiniz işletmeye iletildi! Hemen maç odası kurup kadronuzu toplayabilirsiniz.',
      });
      setBookingNote('');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Randevu oluşturulurken hata oluştu. Lütfen tekrar deneyin.';
      setFeedbackMsg({ type: 'err', text: msg });
    } finally {
      setSubmittingBooking(false);
    }
  };

  const handleSaveFacility = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!facName.trim() || !facDistrict.trim()) {
      setFeedbackMsg({
        type: 'err',
        text: 'Lütfen tesis adı ve ilçe bilgisini eksiksiz doldurun.',
      });
      return;
    }

    const parsedFeatures = facFeaturesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedPhotos = facPhotosText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    setSavingFacility(true);
    setFeedbackMsg(null);
    try {
      const trialEnd = new Date();
      trialEnd.setDate(trialEnd.getDate() + defaultTrialDays);

      const payload = {
        name: facName.trim(),
        city: facCity.trim() || 'İstanbul',
        district: facDistrict.trim(),
        address: facAddress.trim(),
        phone: facPhone.trim(),
        hourlyPrice: Number(facPrice) || 0,
        openHour: Number(facOpenHour) || 9,
        closeHour: Number(facCloseHour) || 24,
        pitchFormat: facFormat,
        isActive: facActive,
        description: facDescription.trim(),
        features: parsedFeatures,
        photos: parsedPhotos,
        updatedAt: serverTimestamp(),
      };

      if (editingFacilityId) {
        await updateDoc(doc(db, 'facilities', editingFacilityId), payload);
        setFeedbackMsg({ type: 'ok', text: 'Tesis bilgileri güncellendi.' });
      } else {
        const createdRef = await addDoc(collection(db, 'facilities'), {
          ...payload,
          managerUid: currentUser.uid,
          managerEmail: currentUser.email || '',
          subscription: {
            status: 'trial_free',
            planName: 'Deneme / Başlangıç',
            monthlyPrice: defaultMonthlyFee,
            paidUntil: trialEnd.toISOString(),
          },
          createdAt: serverTimestamp(),
        });

        if (!blockFacilityId) setBlockFacilityId(createdRef.id);
        if (!calFacilityId) setCalFacilityId(createdRef.id);
        if (!pricingFacilityId) setPricingFacilityId(createdRef.id);
        if (!quickBookingFacilityId) setQuickBookingFacilityId(createdRef.id);
        if (!expenseFacilityId) setExpenseFacilityId(createdRef.id);
        if (!campaignFacilityId) setCampaignFacilityId(createdRef.id);
        if (!staffFacilityId) setStaffFacilityId(createdRef.id);

        await setDoc(
          doc(db, 'users', currentUser.uid),
          {
            accountType: 'facility_owner',
            role: 'facility_owner',
            facilityName: businessProfile.businessName || facName.trim(),
            businessName: businessProfile.businessName || facName.trim(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );

        setFeedbackMsg({ type: 'ok', text: 'Yeni halı saha tesisiniz yayına alındı!' });
      }

      setEditingFacilityId(null);
      setFacName('');
      setFacDistrict('');
      setFacAddress('');
      setFacDescription('');
      setFacPhotosText('');
    } catch (err) {
      console.error(err);
      setFeedbackMsg({ type: 'err', text: 'Tesis kaydedilirken hata oluştu.' });
    } finally {
      setSavingFacility(false);
    }
  };

  const handleEditFacilityClick = (fac: FacilityItem) => {
    setEditingFacilityId(fac.id);
    setFacName(fac.name || '');
    setFacCity(fac.city || 'İstanbul');
    setFacDistrict(fac.district || '');
    setFacAddress(fac.address || '');
    setFacPhone(fac.phone || '');
    setFacPrice(fac.hourlyPrice || 1400);
    setFacOpenHour(fac.openHour ?? 9);
    setFacCloseHour(fac.closeHour ?? 24);
    setFacFormat(fac.pitchFormat || '7v7');
    setFacActive(fac.isActive !== false);
    setFacDescription(fac.description || '');
    setFacFeaturesText((fac.features || []).join(', '));
    setFacPhotosText((fac.photos || []).join('\n'));
    setOwnerSection('facilities');
  };

  const handleToggleFacilityActive = async (fac: FacilityItem) => {
    const nextActive = fac.isActive === false ? true : false;
    try {
      await updateDoc(doc(db, 'facilities', fac.id), {
        isActive: nextActive,
        updatedAt: serverTimestamp(),
      });
      setFeedbackMsg({
        type: 'ok',
        text: `${fac.name} tesisi ${nextActive ? 'aktif hale getirildi' : 'pasife alındı'}.`,
      });
    } catch (err) {
      console.error(err);
      setFeedbackMsg({ type: 'err', text: 'Tesis durumu güncellenemedi.' });
    }
  };

  const handleSaveBusinessProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    try {
      await setDoc(
        doc(db, 'users', currentUser.uid),
        {
          accountType: 'facility_owner',
          role: 'facility_owner',
          displayName: businessProfile.ownerName.trim(),
          businessName: businessProfile.businessName.trim(),
          facilityName: businessProfile.businessName.trim(),
          phone: businessProfile.phone.trim(),
          email: businessProfile.email.trim() || currentUser.email || '',
          city: businessProfile.city.trim(),
          district: businessProfile.district.trim(),
          address: businessProfile.address.trim(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setFeedbackMsg({ type: 'ok', text: 'İşletme profil bilgileri kaydedildi.' });
    } catch (err) {
      console.error(err);
      setFeedbackMsg({ type: 'err', text: 'İşletme profili kaydedilirken hata oluştu.' });
    }
  };

  const handleBookingDecision = async (
    bookingId: string,
    nextStatus: 'approved' | 'rejected' | 'cancelled'
  ) => {
    try {
      const targetBooking =
        ownerBookings.find((b) => b.id === bookingId) ||
        myBookings.find((b) => b.id === bookingId);

      await updateDoc(doc(db, 'bookings', bookingId), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });

      if (
        targetBooking &&
        (nextStatus === 'rejected' || nextStatus === 'cancelled') &&
        targetBooking.facilityId &&
        targetBooking.date &&
        targetBooking.timeSlot
      ) {
        const lockId = `${targetBooking.facilityId}_${targetBooking.date}_${targetBooking.timeSlot}`;
        await setDoc(
          doc(db, 'bookingSlotLocks', lockId),
          { active: false, updatedAt: serverTimestamp() },
          { merge: true }
        );
      }

      if (
        targetBooking?.userUid &&
        (nextStatus === 'approved' || nextStatus === 'rejected')
      ) {
        const notifTitle =
          nextStatus === 'approved'
            ? 'Halı Saha Randevunuz Onaylandı'
            : 'Halı Saha Randevu Talebi Reddedildi';
        const notifBody =
          nextStatus === 'approved'
            ? `${targetBooking.facilityName} için ${targetBooking.date} · ${targetBooking.timeSlot} randevunuz işletme tarafından onaylandı.`
            : `${targetBooking.facilityName} için ${targetBooking.date} · ${targetBooking.timeSlot} randevu talebiniz reddedildi.`;

        await addDoc(collection(db, 'notifications'), {
          recipientUid: targetBooking.userUid,
          type: 'booking_status',
          title: notifTitle,
          body: notifBody,
          bookingId,
          facilityId: targetBooking.facilityId,
          facilityName: targetBooking.facilityName,
          status: nextStatus,
          read: false,
          createdAt: serverTimestamp(),
        });
      }

      if (inspectedCell?.booking?.id === bookingId) {
        setInspectedCell((prev) =>
          prev && prev.booking
            ? { ...prev, booking: { ...prev.booking, status: nextStatus } }
            : null
        );
      }

      setFeedbackMsg({
        type: 'ok',
        text:
          nextStatus === 'approved'
            ? 'Randevu onaylandı ve oyuncuya bildirim gönderildi.'
            : nextStatus === 'rejected'
            ? 'Randevu reddedildi ve oyuncuya bildirim gönderildi.'
            : 'Randevu iptal edildi.',
      });
    } catch (err) {
      console.error(err);
      setFeedbackMsg({ type: 'err', text: 'İşlem sırasında hata oluştu.' });
    }
  };

  const handleQuickCreateRoomFromBooking = (
    facility: {
      id: string;
      name: string;
      city?: string;
      district?: string;
      pitchFormat?: string;
      hourlyPrice?: number;
    },
    date: string,
    timeSlot: string
  ) => {
    onOpenCreateRoomWithBooking({
      title: `${facility.name} Maçı (${date} ${timeSlot})`,
      facilityId: facility.id,
      facilityName: facility.name,
      cityDistrict: [facility.city, facility.district].filter(Boolean).join(' / '),
      region: facility.city,
      district: facility.district,
      matchDate: date,
      matchTime: timeSlot,
      format: facility.pitchFormat || '7v7',
      pricePerHour: facility.hourlyPrice,
    });
  };

  if (superAdminPanelOpen && isSuperAdmin) {
    return (
      <SuperAdminView
        onExitToApp={() => setSuperAdminPanelOpen(false)}
      />
    );
  }

  const hasOwnerAccess = accountType === 'facility_owner' || isSuperAdmin;
  const pendingOwnerCount = ownerBookings.filter((b) => b.status === 'pending').length;
  const unreadNotifCount = ownerNotifications.filter((n) => !n.read).length;
  const weekDates = useMemo(() => getWeekDatesFrom(calBaseDate), [calBaseDate]);
  const monthGridDates = useMemo(() => getMonthDatesGrid(calBaseDate), [calBaseDate]);
  const activePlayerSlotPrice = getEffectiveSlotPrice(
    selectedFacility,
    bookingDate,
    selectedSlot
  );

  return (
    <div className="space-y-6 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-[#0D1520]/95 p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-white">
              {activeTab === 'owner_panel' && businessProfile.businessName
                ? businessProfile.businessName
                : 'Halı Saha Randevu & İşletme Merkezi'}
            </h1>
            {hasOwnerAccess && (
              <span
                className={`rounded-md px-2.5 py-0.5 text-[11px] font-semibold ${
                  businessProfile.verified
                    ? 'border border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
                    : 'border border-amber-400/35 bg-amber-500/15 text-amber-300'
                }`}
              >
                {businessProfile.verified ? 'Doğrulanmış İşletme' : 'İşletme Hesabı'}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {activeTab === 'owner_panel'
              ? `${businessProfile.ownerName || 'İşletme Sahibi'} · ${
                  businessProfile.city
                } / ${businessProfile.district || 'Tüm İlçeler'}`
              : 'Bölge ve halı saha seçin, boş saatlere göre randevu alın ve tek tıkla maç odası kurun.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('explore')}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
              activeTab === 'explore'
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Sahalar & Randevu Al ({liveFacilities.filter((f) => f.isActive !== false).length})
          </button>

          <button
            type="button"
            onClick={() => {
              if (!currentUser) return onRequireAuth();
              setActiveTab('my_bookings');
            }}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
              activeTab === 'my_bookings'
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Randevularım ({myBookings.length})
          </button>

          {hasOwnerAccess && (
            <button
              type="button"
              onClick={() => setActiveTab('owner_panel')}
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                activeTab === 'owner_panel'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'border border-emerald-400/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
              }`}
            >
              İşletme Yönetim Paneli ({pendingOwnerCount} Bekleyen)
            </button>
          )}

          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => setSuperAdminPanelOpen(true)}
              className="rounded-xl border border-amber-400/40 bg-amber-500/15 px-4 py-2 text-xs font-bold text-amber-300 transition hover:bg-amber-500/25"
            >
              Super Admin Paneli
            </button>
          )}
        </div>
      </div>

      {feedbackMsg && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            feedbackMsg.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
              : 'border-red-500/40 bg-red-500/15 text-red-200'
          }`}
        >
          {feedbackMsg.text}
        </div>
      )}

      {activeTab === 'explore' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-4">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                <select
                  value={selectedCity}
                  onChange={(e) => {
                    setSelectedCity(e.target.value);
                    setSelectedDistrict('ALL');
                  }}
                  aria-label="Şehir seç"
                  className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs font-medium text-white"
                >
                  <option value="ALL">Tüm Şehirler</option>
                  {availableCities.map((city) => (
                    <option key={city} value={city}>
                      {city}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedDistrict}
                  onChange={(e) => setSelectedDistrict(e.target.value)}
                  aria-label="İlçe seç"
                  className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs font-medium text-white"
                >
                  <option value="ALL">Tüm İlçeler</option>
                  {availableDistricts.map((dist) => (
                    <option key={dist} value={dist}>
                      {dist}
                    </option>
                  ))}
                </select>

                <input
                  type="date"
                  value={bookingDate}
                  min={getTodayIsoDate()}
                  onChange={(e) => setBookingDate(e.target.value)}
                  aria-label="Müsaitlik tarihi"
                  className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs font-medium text-white"
                />

                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOptionType)}
                  aria-label="Sıralama ölçütü"
                  className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs font-medium text-emerald-300"
                >
                  <option value="default">Sıralama: Varsayılan</option>
                  <option value="cheapest">En Ucuz</option>
                  <option value="most_free">En Çok Boş Saat</option>
                  <option value="earliest_free">En Erken Boş Saat</option>
                </select>
              </div>

              <input
                type="text"
                placeholder="Halı saha adı, semt veya cadde ara..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm text-white placeholder-slate-400"
              />

              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {(
                  [
                    { id: 'all', label: 'Tüm Sahalar' },
                    { id: 'evening', label: 'Akşam 19:00+ Boş' },
                    { id: '7v7', label: '7v7 Sahalar' },
                    { id: '8v8', label: '8v8 Sahalar' },
                  ] as Array<{ id: QuickFilterType; label: string }>
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setQuickFilter(chip.id)}
                    className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold transition ${
                      quickFilter === chip.id
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}

                {(selectedCity !== 'ALL' ||
                  selectedDistrict !== 'ALL' ||
                  quickFilter !== 'all' ||
                  sortBy !== 'default' ||
                  searchQuery.trim()) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCity('ALL');
                      setSelectedDistrict('ALL');
                      setQuickFilter('all');
                      setSortBy('default');
                      setSearchQuery('');
                    }}
                    className="ml-auto rounded-lg px-2.5 py-1 text-[11px] text-slate-400 hover:bg-slate-800 hover:text-white"
                  >
                    Filtreleri Sıfırla
                  </button>
                )}
              </div>
            </div>

            {filteredFacilities.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#0D1520]/85 p-6 text-center text-sm text-slate-400">
                Seçilen bölge veya kriterlere uygun halı saha bulunamadı.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredFacilities.map((fac) => {
                  const locked = isFacilitySubscriptionLocked(fac);
                  const isSelected = selectedFacility?.id === fac.id;
                  const availableSlots = getAvailableSlotsForFacility(fac);
                  const freeCount = availableSlots.length;
                  const earliestSlot = availableSlots[0] || null;
                  const firstPhoto = fac.photos && fac.photos.length > 0 ? fac.photos[0] : '';
                  const facCampaign = campaignRecords.find(
                    (c) =>
                      c.active !== false &&
                      c.facilityId === fac.id &&
                      (!c.startDate || bookingDate >= c.startDate) &&
                      (!c.endDate || bookingDate <= c.endDate)
                  );

                  return (
                    <div
                      key={fac.id}
                      onClick={() => {
                        setSelectedFacility(fac);
                        if (earliestSlot) {
                          setSelectedSlot(earliestSlot);
                        }
                      }}
                      className={`cursor-pointer rounded-2xl border p-4 transition ${
                        isSelected
                          ? 'border-emerald-400 bg-emerald-500/10'
                          : 'border-white/10 bg-[#0D1520]/85 hover:border-white/25'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          {firstPhoto && (
                            <img
                              src={firstPhoto}
                              alt={fac.name}
                              className="h-16 w-20 shrink-0 rounded-xl border border-white/10 object-cover"
                            />
                          )}
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-lg font-bold text-white">{fac.name}</h3>
                              <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                                {fac.pitchFormat || '7v7'}
                              </span>
                              {facCampaign && (
                                <span className="rounded-md border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                                  Kampanya: {facCampaign.title}
                                </span>
                              )}
                              {locked ? (
                                <span className="rounded-md bg-red-500/20 px-2 py-0.5 text-[11px] font-semibold text-red-300">
                                  Abonman Pasif
                                </span>
                              ) : (
                                <>
                                  <span
                                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                      freeCount > 0
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : 'bg-amber-500/20 text-amber-300'
                                    }`}
                                  >
                                    {freeCount > 0 ? `${freeCount} boş saat` : 'Bugün dolu'}
                                  </span>
                                  {earliestSlot && (
                                    <span className="rounded-md border border-sky-400/30 bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold text-sky-300">
                                      İlk boş: {earliestSlot}
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                            <p className="mt-1 text-xs text-slate-400">
                              {fac.city} / {fac.district}
                              {fac.address ? ` · ${fac.address}` : ''}
                            </p>
                            <p className="mt-1 text-xs text-slate-400">
                              Çalışma Saatleri: {String(fac.openHour ?? 9).padStart(2, '0')}:00 -{' '}
                              {String(fac.closeHour ?? 24).padStart(2, '0')}:00
                            </p>
                            {fac.features && fac.features.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1">
                                {fac.features.slice(0, 4).map((feat) => (
                                  <span
                                    key={feat}
                                    className="rounded bg-slate-800/90 px-2 py-0.5 text-[10px] text-slate-300"
                                  >
                                    {feat}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="text-right">
                          <div className="text-lg font-extrabold text-emerald-400">
                            {Number(fac.hourlyPrice || 0).toLocaleString('tr-TR')} TL
                          </div>
                          <div className="text-[11px] text-slate-400">başlangıç saatlik</div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="lg:col-span-5">
            <div className="sticky top-20 rounded-2xl border border-white/10 bg-[#0D1520]/95 p-5">
              {!selectedFacility ? (
                <div className="py-10 text-center text-sm text-slate-400">
                  Sol taraftan bir halı saha seçerek boş saatleri görüntüleyin ve randevu oluşturun.
                </div>
              ) : isFacilitySubscriptionLocked(selectedFacility) ? (
                <div className="space-y-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-center">
                  <h3 className="text-base font-bold text-red-200">
                    Randevu Alımına Kapalı Tesis
                  </h3>
                  <p className="text-xs text-red-200/80">
                    Bu tesisin abonman süresi dolduğu veya pasif olduğu için yeni randevu alınamıyor.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleCreateBooking} className="space-y-4">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                      Seçili Saha · {getAvailableSlotsForFacility(selectedFacility).length} Boş Saat
                    </span>
                    <h3 className="text-lg font-bold text-white">{selectedFacility.name}</h3>
                    <p className="text-xs text-slate-400">
                      {selectedFacility.city} / {selectedFacility.district} · Seçili Saat:{' '}
                      <strong className="text-emerald-300">{activePlayerSlotPrice} TL</strong>
                    </p>
                    {selectedFacility.description && (
                      <p className="mt-1 text-xs text-slate-400">
                        {selectedFacility.description}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-slate-400">Maç Tarihi</label>
                    <input
                      type="date"
                      value={bookingDate}
                      min={getTodayIsoDate()}
                      onChange={(e) => setBookingDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs text-slate-400">
                      Saat Seçimi (Seçili:{' '}
                      <strong className="text-emerald-300">{selectedSlot}</strong> ·{' '}
                      <strong className="text-white">{activePlayerSlotPrice} TL</strong>)
                    </label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {generatedTimeSlots.map((slot) => {
                        const isBooked = bookedHoursSet.has(slot);
                        const isPast = isSlotPastForDate(slot, bookingDate);
                        const isDisabled = isBooked || isPast;
                        const isChosen = selectedSlot === slot && !isDisabled;
                        const slotPrice = getEffectiveSlotPrice(
                          selectedFacility,
                          bookingDate,
                          slot
                        );
                        return (
                          <button
                            key={slot}
                            type="button"
                            disabled={isDisabled}
                            onClick={() => setSelectedSlot(slot)}
                            className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                              isBooked
                                ? 'cursor-not-allowed bg-red-500/20 text-red-300 line-through'
                                : isPast
                                ? 'cursor-not-allowed bg-slate-900/70 text-slate-500 line-through'
                                : isChosen
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                            }`}
                          >
                            <div>{slot}</div>
                            {!isDisabled && (
                              <div className="text-[10px] opacity-85">{slotPrice} TL</div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-slate-400">İletişim Telefonu</label>
                    <input
                      type="tel"
                      placeholder="05XX XXX XX XX"
                      value={playerPhone}
                      onChange={(e) => setPlayerPhone(e.target.value)}
                      required
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-slate-400">Not (İsteğe bağlı)</label>
                    <input
                      type="text"
                      placeholder="Yelek / kaleci eldiveni talebi vb."
                      value={bookingNote}
                      onChange={(e) => setBookingNote(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                    <button
                      type="submit"
                      disabled={submittingBooking}
                      className="rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                    >
                      {submittingBooking
                        ? 'Gönderiliyor...'
                        : `Randevu Talebi (${activePlayerSlotPrice} TL)`}
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleQuickCreateRoomFromBooking(
                          selectedFacility,
                          bookingDate,
                          selectedSlot
                        );
                      }}
                      className="rounded-xl border border-sky-400/40 bg-sky-500/15 px-4 py-2.5 text-xs font-bold text-sky-300 hover:bg-sky-500/25"
                    >
                      Tek Tıkla Maç Odası Kur
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'my_bookings' && (
        <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5">
          <h2 className="text-base font-bold text-white">Randevularım</h2>
          {myBookings.length === 0 ? (
            <p className="text-xs text-slate-400">Henüz oluşturulmuş randevunuz bulunmuyor.</p>
          ) : (
            <div className="space-y-2.5">
              {myBookings.map((b) => {
                const matchedFac = liveFacilities.find((f) => f.id === b.facilityId);
                const countdown = getCountdownBadge(b.date, b.timeSlot);
                const existingRoom = findRoomForBooking(b);

                return (
                  <div
                    key={b.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-900/75 p-3.5"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2 font-bold text-white">
                        <span>{b.facilityName}</span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            b.status === 'approved'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : b.status === 'rejected' || b.status === 'cancelled'
                              ? 'bg-red-500/20 text-red-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {b.status === 'approved'
                            ? 'Onaylandı'
                            : b.status === 'rejected'
                            ? 'Reddedildi'
                            : b.status === 'cancelled'
                            ? 'İptal Edildi'
                            : 'İşletme Onayı Bekliyor'}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            countdown.tone === 'urgent'
                              ? 'border border-amber-400/35 bg-amber-500/15 text-amber-200'
                              : countdown.tone === 'soon'
                              ? 'border border-sky-400/35 bg-sky-500/15 text-sky-200'
                              : countdown.tone === 'past'
                              ? 'bg-slate-800 text-slate-400'
                              : 'border border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
                          }`}
                        >
                          {countdown.label}
                        </span>
                        {existingRoom && (
                          <span className="rounded-md border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                            Oda Kuruldu
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-xs text-slate-400">
                        Tarih: <strong className="text-slate-200">{b.date}</strong> · Saat:{' '}
                        <strong className="text-slate-200">{b.timeSlot}</strong> · Tutar:{' '}
                        {b.totalPrice} TL
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {existingRoom ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenExistingRoom(existingRoom.id);
                          }}
                          className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                        >
                          Odaya Git
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleQuickCreateRoomFromBooking(
                              {
                                id: b.facilityId,
                                name: b.facilityName,
                                city: matchedFac?.city,
                                district: matchedFac?.district,
                                pitchFormat: matchedFac?.pitchFormat || '7v7',
                                hourlyPrice: matchedFac?.hourlyPrice ?? b.totalPrice,
                              },
                              b.date,
                              b.timeSlot
                            );
                          }}
                          className="rounded-lg bg-sky-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-300"
                        >
                          Maç Odası Kur
                        </button>
                      )}

                      {b.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => handleBookingDecision(b.id, 'cancelled')}
                          className="rounded-lg bg-red-500/20 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/30"
                        >
                          İptal Et
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'owner_panel' && hasOwnerAccess && (
        <div className="grid gap-6 lg:grid-cols-12">
          <aside className="lg:col-span-3">
            <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#0D1520]/95 p-3 lg:hidden">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                İşletme Menüsü
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
              >
                {mobileMenuOpen ? 'Menüyü Kapat' : 'Menüyü Aç'}
              </button>
            </div>

            <nav
              aria-label="İşletme Yönetim Menüsü"
              className={`mt-2 space-y-1 rounded-2xl border border-white/10 bg-[#0D1520]/95 p-3 lg:sticky lg:top-20 lg:mt-0 lg:block ${
                mobileMenuOpen ? 'block' : 'hidden'
              }`}
            >
              {OWNER_MENU_ITEMS.map((item) => {
                const isActive = ownerSection === item.key;
                const badgeCount =
                  item.key === 'bookings'
                    ? pendingOwnerCount
                    : item.key === 'notifications'
                    ? unreadNotifCount
                    : 0;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setOwnerSection(item.key);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${
                      isActive
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                    }`}
                  >
                    <span>{item.label}</span>
                    {badgeCount > 0 && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          isActive
                            ? 'bg-slate-950 text-emerald-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>

          <div className="space-y-6 lg:col-span-9">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-2xl border border-white/10 bg-[#0D1520]/95 p-4">
                <div className="text-[11px] text-slate-400">Bugünkü Rezervasyon</div>
                <div className="mt-1 text-2xl font-extrabold text-white">
                  {overviewStats.todayBookingsCount}
                </div>
                <div className="mt-1 text-[11px] text-emerald-400">
                  Bekleyen: {overviewStats.pendingCount}
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#0D1520]/95 p-4">
                <div className="text-[11px] text-slate-400">Bugünkü Toplam Ciro</div>
                <div className="mt-1 text-2xl font-extrabold text-emerald-400">
                  {overviewStats.todayRevenue.toLocaleString('tr-TR')} TL
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  Aylık Ciro: {overviewStats.monthlyRevenue.toLocaleString('tr-TR')} TL
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#0D1520]/95 p-4">
                <div className="text-[11px] text-slate-400">Bugün Boş / Dolu Saat</div>
                <div className="mt-1 text-2xl font-extrabold text-white">
                  {overviewStats.freeSlots}{' '}
                  <span className="text-sm font-semibold text-slate-400">
                    / {overviewStats.busySlots} dolu
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-sky-300">
                  Günlük Doluluk: %{overviewStats.occupancyRate}
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#0D1520]/95 p-4">
                <div className="text-[11px] text-slate-400">Aktif Tesis Sayısı</div>
                <div className="mt-1 text-2xl font-extrabold text-white">
                  {myFacilities.filter((f) => f.isActive !== false).length}{' '}
                  <span className="text-sm font-semibold text-slate-400">
                    / {myFacilities.length} toplam
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  {businessProfile.verified ? 'Doğrulanmış Hesap' : 'Onay / Profil Açık'}
                </div>
              </div>
            </div>

            {ownerSection === 'customers' && (
              <div className="grid gap-6 xl:grid-cols-12">
                <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5 xl:col-span-7">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-white">
                      Müşteriler ({aggregatedCustomers.length})
                    </h2>
                    <input
                      type="text"
                      value={customerSearch}
                      onChange={(e) => setCustomerSearch(e.target.value)}
                      placeholder="Ad veya telefon ara..."
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                    />
                  </div>

                  {aggregatedCustomers.length === 0 ? (
                    <p className="text-xs text-slate-400">Henüz müşteri kaydı bulunmuyor.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {aggregatedCustomers.map((cust) => (
                        <div
                          key={cust.key}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-900/75 p-3.5 text-xs"
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-2 font-bold text-white">
                              <span>{cust.name}</span>
                              {cust.vip && (
                                <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] text-amber-300">
                                  VIP / Düzenli
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-slate-400">
                              Tel: {cust.phone || '-'} · Rezervasyon: {cust.bookingCount} · Toplam
                              Harcama: <strong className="text-emerald-300">{cust.totalSpent} TL</strong>{' '}
                              · Son: {cust.lastDate}
                            </div>
                            {cust.note && (
                              <div className="mt-1 text-[11px] text-slate-300">
                                Not: {cust.note}
                              </div>
                            )}
                          </div>

                          <div className="flex gap-1.5">
                            {cust.phone && (
                              <a
                                href={`tel:${cust.phone}`}
                                className="rounded-lg bg-slate-800 px-2.5 py-1.5 font-semibold text-slate-200 hover:bg-slate-700"
                              >
                                Ara
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => handleToggleCustomerVip(cust)}
                              className="rounded-lg bg-emerald-500/20 px-2.5 py-1.5 font-semibold text-emerald-300 hover:bg-emerald-500/30"
                            >
                              {cust.vip ? 'VIP Kaldır' : 'VIP Yap'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <form
                  onSubmit={handleSaveCustomerEntry}
                  className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5 xl:col-span-5"
                >
                  <h2 className="text-base font-bold text-white">Müşteri Ekle / Not Kaydet</h2>
                  <div>
                    <label className="mb-1 block text-xs text-slate-400">Müşteri Adı Soyadı</label>
                    <input
                      type="text"
                      required
                      value={newCustomerName}
                      onChange={(e) => setNewCustomerName(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-slate-400">Telefon</label>
                    <input
                      type="tel"
                      value={newCustomerPhone}
                      onChange={(e) => setNewCustomerPhone(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-slate-400">Müşteri Notu</label>
                    <textarea
                      rows={2}
                      value={newCustomerNote}
                      onChange={(e) => setNewCustomerNote(e.target.value)}
                      placeholder="Her perşembe akşam sabit takım vb."
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={newCustomerVip}
                      onChange={(e) => setNewCustomerVip(e.target.checked)}
                    />
                    VIP / Düzenli Müşteri olarak işaretle
                  </label>
                  <button
                    type="submit"
                    className="w-full rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    Müşteri Kaydını Kaydet
                  </button>
                </form>
              </div>
            )}

            {ownerSection === 'finance' && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-2xl border border-white/10 bg-[#0D1520]/95 p-4">
                    <div className="text-[11px] text-slate-400">Tahsil Edilen (Ödendi)</div>
                    <div className="mt-1 text-xl font-extrabold text-emerald-400">
                      {financeSummary.paidTotal.toLocaleString('tr-TR')} TL
                    </div>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-[#0D1520]/95 p-4">
                    <div className="text-[11px] text-slate-400">Bekleyen Tahsilat</div>
                    <div className="mt-1 text-xl font-extrabold text-amber-300">
                      {financeSummary.unpaidTotal.toLocaleString('tr-TR')} TL
                    </div>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-[#0D1520]/95 p-4">
                    <div className="text-[11px] text-slate-400">Toplam Gider</div>
                    <div className="mt-1 text-xl font-extrabold text-red-300">
                      {financeSummary.expenseTotal.toLocaleString('tr-TR')} TL
                    </div>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-[#0D1520]/95 p-4">
                    <div className="text-[11px] text-slate-400">Net Gelir</div>
                    <div className="mt-1 text-xl font-extrabold text-sky-300">
                      {financeSummary.netIncome.toLocaleString('tr-TR')} TL
                    </div>
                  </div>
                </div>

                <div className="grid gap-6 xl:grid-cols-12">
                  <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5 xl:col-span-7">
                    <h2 className="text-base font-bold text-white">
                      Rezervasyon Ödeme ve Tahsilat Durumları
                    </h2>
                    <div className="space-y-2">
                      {ownerBookings
                        .filter((b) => b.status !== 'cancelled' && b.status !== 'rejected')
                        .map((b) => (
                          <div
                            key={b.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900/75 p-3 text-xs"
                          >
                            <div>
                              <div className="font-bold text-white">
                                {b.userName} · {b.facilityName} ({b.date} {b.timeSlot})
                              </div>
                              <div className="text-slate-400">
                                Tutar: <strong className="text-white">{b.totalPrice} TL</strong> ·
                                Durum: {b.paymentStatus || 'unpaid'} · Yöntem:{' '}
                                {b.paymentMethod || 'none'}
                              </div>
                            </div>
                            <div className="flex gap-1.5">
                              <select
                                value={b.paymentMethod || 'none'}
                                onChange={(e) =>
                                  handleUpdatePaymentStatus(
                                    b.id,
                                    b.paymentStatus || 'unpaid',
                                    e.target.value as NonNullable<BookingItem['paymentMethod']>
                                  )
                                }
                                aria-label="Ödeme yöntemi"
                                className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                              >
                                <option value="none">Yöntem Seç</option>
                                <option value="cash">Nakit</option>
                                <option value="card">Kredi Kartı</option>
                                <option value="online">Online / Havale</option>
                              </select>
                              <select
                                value={b.paymentStatus || 'unpaid'}
                                onChange={(e) =>
                                  handleUpdatePaymentStatus(
                                    b.id,
                                    e.target.value as NonNullable<BookingItem['paymentStatus']>
                                  )
                                }
                                aria-label="Ödeme durumu"
                                className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                              >
                                <option value="unpaid">Ödenmedi</option>
                                <option value="partial">Kısmi / Kapora</option>
                                <option value="paid">Ödendi</option>
                                <option value="refunded">İade Edildi</option>
                              </select>
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>

                  <form
                    onSubmit={handleAddExpense}
                    className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5 xl:col-span-5"
                  >
                    <h2 className="text-base font-bold text-white">Gider / Masraf Ekle</h2>
                    <select
                      value={expenseFacilityId}
                      onChange={(e) => setExpenseFacilityId(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    >
                      {myFacilities.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      required
                      placeholder="Gider başlığı (Örn: Projektör Bakımı)"
                      value={expenseTitle}
                      onChange={(e) => setExpenseTitle(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={expenseCategory}
                        onChange={(e) =>
                          setExpenseCategory(e.target.value as ExpenseRecord['category'])
                        }
                        className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                      >
                        <option value="maintenance">Bakım / Saha</option>
                        <option value="electricity_water">Elektrik / Su</option>
                        <option value="salary">Personel</option>
                        <option value="equipment">Ekipman</option>
                        <option value="other">Diğer</option>
                      </select>
                      <input
                        type="number"
                        min={0}
                        required
                        value={expenseAmount}
                        onChange={(e) => setExpenseAmount(Number(e.target.value))}
                        className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <input
                      type="date"
                      value={expenseDate}
                      onChange={(e) => setExpenseDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    />
                    <button
                      type="submit"
                      disabled={savingExpense}
                      className="w-full rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                    >
                      {savingExpense ? 'Kaydediliyor...' : 'Gider Kaydını Ekle'}
                    </button>

                    <div className="space-y-1.5 pt-2">
                      {expenseRecords.slice(0, 5).map((ex) => (
                        <div
                          key={ex.id}
                          className="flex items-center justify-between rounded-lg bg-slate-950/70 px-3 py-2 text-xs"
                        >
                          <span>
                            {ex.title} ({ex.date})
                          </span>
                          <span className="font-bold text-red-300">-{ex.amount} TL</span>
                        </div>
                      ))}
                    </div>
                  </form>
                </div>
              </div>
            )}

            {ownerSection === 'campaigns' && (
              <div className="grid gap-6 xl:grid-cols-12">
                <form
                  onSubmit={handleCreateCampaign}
                  className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5 xl:col-span-6"
                >
                  <h2 className="text-base font-bold text-white">Yeni Kampanya Oluştur</h2>
                  <select
                    value={campaignFacilityId}
                    onChange={(e) => setCampaignFacilityId(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                  >
                    {myFacilities.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    placeholder="Kampanya Başlığı (Örn: Sabah Saatleri %15 İndirim)"
                    value={campaignTitle}
                    onChange={(e) => setCampaignTitle(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={campaignType}
                      onChange={(e) =>
                        setCampaignType(e.target.value as CampaignRecord['campaignType'])
                      }
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    >
                      <option value="discounted_hours">İndirimli Saatler</option>
                      <option value="early_booking">Erken Rezervasyon</option>
                      <option value="promo_code">Kampanya Kodu</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Kupon / Kod (İsteğe bağlı)"
                      value={campaignCode}
                      onChange={(e) => setCampaignCode(e.target.value)}
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-400">
                        İndirim Oranı (%)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={90}
                        value={campaignDiscountPercent}
                        onChange={(e) => setCampaignDiscountPercent(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-400">
                        Sabit Kampanya Fiyatı (TL)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={campaignFixedPrice}
                        onChange={(e) => setCampaignFixedPrice(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      value={campaignStartDate}
                      onChange={(e) => setCampaignStartDate(e.target.value)}
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    />
                    <input
                      type="date"
                      value={campaignEndDate}
                      onChange={(e) => setCampaignEndDate(e.target.value)}
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingCampaign}
                    className="w-full rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    {savingCampaign ? 'Kaydediliyor...' : 'Kampanyayı Yayınla'}
                  </button>
                </form>

                <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5 xl:col-span-6">
                  <h2 className="text-base font-bold text-white">
                    Kampanyalar ({campaignRecords.length})
                  </h2>
                  {campaignRecords.length === 0 ? (
                    <p className="text-xs text-slate-400">Henüz kampanya oluşturulmadı.</p>
                  ) : (
                    campaignRecords.map((camp) => (
                      <div
                        key={camp.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900/75 p-3 text-xs"
                      >
                        <div>
                          <div className="font-bold text-white">{camp.title}</div>
                          <div className="text-slate-400">
                            {camp.facilityName} · {camp.startDate} / {camp.endDate}
                            {camp.discountPercent ? ` · %${camp.discountPercent} indirim` : ''}
                            {camp.code ? ` · Kod: ${camp.code}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleCampaign(camp)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                            camp.active
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {camp.active ? 'Aktif' : 'Pasif'}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {ownerSection === 'staff' && (
              <div className="grid gap-6 xl:grid-cols-12">
                <form
                  onSubmit={handleCreateStaff}
                  className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5 xl:col-span-6"
                >
                  <h2 className="text-base font-bold text-white">Personel Ekle</h2>
                  <select
                    value={staffFacilityId}
                    onChange={(e) => setStaffFacilityId(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                  >
                    {myFacilities.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      placeholder="Personel Adı Soyadı"
                      value={staffName}
                      onChange={(e) => setStaffName(e.target.value)}
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    />
                    <input
                      type="tel"
                      placeholder="05XX XXX XX XX"
                      value={staffPhone}
                      onChange={(e) => setStaffPhone(e.target.value)}
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={staffRole}
                      onChange={(e) => setStaffRole(e.target.value as StaffRecord['role'])}
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    >
                      <option value="field_staff">Saha Görevlisi</option>
                      <option value="cashier">Kasa / Resepsiyon</option>
                      <option value="maintenance">Bakım / Temizlik</option>
                      <option value="shift_lead">Vardiya Sorumlusu</option>
                    </select>
                    <input
                      type="text"
                      value={staffShift}
                      onChange={(e) => setStaffShift(e.target.value)}
                      placeholder="Vardiya (Örn: 16:00 - 24:00)"
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <input
                    type="text"
                    value={staffPermissions}
                    onChange={(e) => setStaffPermissions(e.target.value)}
                    placeholder="Görev / Yetki Notu"
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="submit"
                    disabled={savingStaff}
                    className="w-full rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    {savingStaff ? 'Kaydediliyor...' : 'Personeli Kaydet'}
                  </button>
                </form>

                <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5 xl:col-span-6">
                  <h2 className="text-base font-bold text-white">
                    Personel Kadrosu ({staffRecords.length})
                  </h2>
                  {staffRecords.length === 0 ? (
                    <p className="text-xs text-slate-400">Henüz personel kaydı yok.</p>
                  ) : (
                    staffRecords.map((st) => (
                      <div
                        key={st.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900/75 p-3 text-xs"
                      >
                        <div>
                          <div className="font-bold text-white">
                            {st.name} · <span className="text-emerald-300">{st.role}</span>
                          </div>
                          <div className="text-slate-400">
                            {st.facilityName} · Vardiya: {st.shift} · Tel: {st.phone || '-'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleStaffActive(st)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                            st.active
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {st.active ? 'Aktif' : 'Pasif'}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {ownerSection === 'reports' && (
              <div className="space-y-4 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-white">
                      Raporlar ve İstatistikler
                    </h2>
                    <p className="text-xs text-slate-400">
                      Saha bazlı rezervasyon, ciro ve doluluk raporlarını inceleyin veya dışa aktarın.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={reportPeriod}
                      onChange={(e) =>
                        setReportPeriod(e.target.value as 'daily' | 'weekly' | 'monthly')
                      }
                      aria-label="Rapor dönemi"
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                    >
                      <option value="daily">Günlük Rapor</option>
                      <option value="weekly">Haftalık Rapor</option>
                      <option value="monthly">Aylık Rapor</option>
                    </select>
                    <button
                      type="button"
                      onClick={handleExportReportCsv}
                      className="rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                    >
                      Excel / CSV İndir
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
                    >
                      Yazdır / PDF
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-slate-400">
                        <th className="py-2 pr-3">Tesis</th>
                        <th className="py-2 pr-3">İlçe</th>
                        <th className="py-2 pr-3">Rezervasyon</th>
                        <th className="py-2 pr-3">Ciro</th>
                        <th className="py-2">Doluluk</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reportRows.map((row) => (
                        <tr key={row.facilityId} className="border-b border-white/5">
                          <td className="py-2.5 pr-3 font-bold text-white">
                            {row.facilityName}
                          </td>
                          <td className="py-2.5 pr-3 text-slate-300">{row.district}</td>
                          <td className="py-2.5 pr-3 text-slate-200">{row.bookingCount}</td>
                          <td className="py-2.5 pr-3 font-bold text-emerald-400">
                            {row.revenue.toLocaleString('tr-TR')} TL
                          </td>
                          <td className="py-2.5 font-semibold text-sky-300">%{row.occupancy}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {ownerSection === 'notifications' && (
              <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-white">
                    Bildirimler ({unreadNotifCount} Okunmamış)
                  </h2>
                  {unreadNotifCount > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAllNotificationsRead}
                      className="rounded-lg bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/30"
                    >
                      Tümünü Okundu İşaretle
                    </button>
                  )}
                </div>

                {ownerNotifications.length === 0 ? (
                  <p className="text-xs text-slate-400">Henüz bildirim bulunmuyor.</p>
                ) : (
                  <div className="space-y-2">
                    {ownerNotifications.map((n) => (
                      <div
                        key={n.id}
                        className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-xs ${
                          n.read
                            ? 'border-white/5 bg-slate-900/50 text-slate-400'
                            : 'border-emerald-400/30 bg-emerald-500/10 text-white'
                        }`}
                      >
                        <div>
                          <div className="font-bold">{n.title}</div>
                          <div className="mt-0.5 text-[11px] opacity-85">{n.body}</div>
                        </div>
                        {!n.read && (
                          <button
                            type="button"
                            onClick={() => handleMarkNotificationRead(n.id)}
                            className="rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-slate-700"
                          >
                            Okundu
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {ownerSection === 'pricing' && (
              <div className="grid gap-6 xl:grid-cols-12">
                <form
                  onSubmit={handleSavePricingRule}
                  className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5 xl:col-span-6"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-white">
                        Saatlik ve Tarife Fiyat Kuralı Ekle
                      </h2>
                      <p className="text-xs text-slate-400">
                        Gelecekteki rezervasyonlara uygulanır; mevcut rezervasyonlar değişmez.
                      </p>
                    </div>
                    <select
                      value={selectedPricingFacility?.id || ''}
                      onChange={(e) => setPricingFacilityId(e.target.value)}
                      aria-label="Fiyat tarifesi tesisi"
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    >
                      {myFacilities.map((fac) => (
                        <option key={fac.id} value={fac.id}>
                          {fac.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-slate-400">Tarife / Kural Tipi</label>
                    <select
                      value={ruleType}
                      onChange={(e) =>
                        setRuleType(e.target.value as PricingRuleItem['ruleType'])
                      }
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                    >
                      <option value="hourly">Saat Bazlı Özel Fiyat (Örn: 20:00)</option>
                      <option value="weekday">Hafta İçi Tarifesi</option>
                      <option value="weekend">Hafta Sonu Tarifesi</option>
                      <option value="daytime">Gündüz Tarifesi (09:00 - 17:00)</option>
                      <option value="evening">Akşam Tarifesi (17:00 - 22:00)</option>
                      <option value="night">Gece Tarifesi (22:00+)</option>
                      <option value="special_day">Özel Gün Fiyatı</option>
                      <option value="date_range">Belirli Tarih Aralığı Fiyatı</option>
                      <option value="promo">Kampanyalı Fiyat</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs text-slate-400">Kural Başlığı</label>
                      <input
                        type="text"
                        value={ruleTitle}
                        onChange={(e) => setRuleTitle(e.target.value)}
                        placeholder="Örn: Akşam Prime Saat"
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-slate-400">Saatlik Ücret (TL)</label>
                      <input
                        type="number"
                        min={0}
                        required
                        value={rulePrice}
                        onChange={(e) => setRulePrice(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                      />
                    </div>
                  </div>

                  {ruleType === 'hourly' && (
                    <div>
                      <label className="mb-1 block text-xs text-slate-400">Saat Dilimi</label>
                      <select
                        value={ruleTimeSlot}
                        onChange={(e) => setRuleTimeSlot(e.target.value)}
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                      >
                        {pricingFacilitySlots.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {(ruleType === 'special_day' ||
                    ruleType === 'date_range' ||
                    ruleType === 'promo') && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-xs text-slate-400">
                          Başlangıç Tarihi
                        </label>
                        <input
                          type="date"
                          value={ruleStartDate}
                          onChange={(e) => setRuleStartDate(e.target.value)}
                          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-slate-400">Bitiş Tarihi</label>
                        <input
                          type="date"
                          value={ruleEndDate}
                          onChange={(e) => setRuleEndDate(e.target.value)}
                          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                        />
                      </div>
                    </div>
                  )}

                  {ruleType === 'promo' && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-xs text-slate-400">
                          Kampanya Başlangıç Saati
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={23}
                          value={ruleStartHour}
                          onChange={(e) => setRuleStartHour(Number(e.target.value))}
                          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-slate-400">
                          Kampanya Bitiş Saati
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={24}
                          value={ruleEndHour}
                          onChange={(e) => setRuleEndHour(Number(e.target.value))}
                          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                        />
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingRule || !selectedPricingFacility}
                    className="w-full rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                  >
                    {savingRule ? 'Kaydediliyor...' : 'Fiyat Kuralını Kaydet'}
                  </button>
                </form>

                <div className="space-y-4 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5 xl:col-span-6">
                  <div>
                    <h2 className="text-base font-bold text-white">
                      Saatlik Ücret Önizlemesi & Tanımlı Kurallar
                    </h2>
                    <p className="text-xs text-slate-400">
                      Taban Fiyat: {selectedPricingFacility?.hourlyPrice || 0} TL · Seçili Tarih (
                      {calBaseDate}) Bazlı Fiyatlar
                    </p>
                  </div>

                  {selectedPricingFacility && (
                    <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                      {pricingFacilitySlots.map((slot) => {
                        const eff = getEffectiveSlotPrice(
                          selectedPricingFacility,
                          calBaseDate,
                          slot
                        );
                        const isCustom =
                          eff !== (Number(selectedPricingFacility.hourlyPrice) || 0);
                        return (
                          <div
                            key={slot}
                            className={`rounded-lg border px-2.5 py-2 text-xs ${
                              isCustom
                                ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                                : 'border-white/10 bg-slate-900/70 text-slate-300'
                            }`}
                          >
                            <div className="font-bold">{slot}</div>
                            <div className="text-[11px] font-semibold">{eff} TL</div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="space-y-2 pt-2">
                    <div className="text-xs font-bold text-slate-300">
                      Kayıtlı Fiyat Kuralları ({facilityPricingRules.length})
                    </div>
                    {facilityPricingRules.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        Henüz ek özel tarife bulunmuyor; tesisin standart saatlik ücreti geçerli.
                      </p>
                    ) : (
                      facilityPricingRules.map((rule) => (
                        <div
                          key={rule.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900/80 px-3 py-2.5 text-xs"
                        >
                          <div>
                            <div className="font-bold text-white">
                              {rule.title}{' '}
                              <span className="ml-1 text-emerald-400">{rule.price} TL</span>
                            </div>
                            <div className="text-[11px] text-slate-400">
                              Tür: {rule.ruleType}
                              {rule.timeSlot ? ` · Saat: ${rule.timeSlot}` : ''}
                              {rule.startDate ? ` · Tarih: ${rule.startDate}` : ''}
                              {rule.endDate && rule.endDate !== rule.startDate
                                ? ` / ${rule.endDate}`
                                : ''}
                            </div>
                          </div>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleRuleActive(rule)}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                                rule.active
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              {rule.active ? 'Aktif' : 'Pasif'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePricingRule(rule.id)}
                              className="rounded-lg bg-red-500/20 px-2.5 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-500/30"
                            >
                              Sil
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {ownerSection === 'calendar' && (
              <div className="space-y-5">
                <div className="space-y-4 rounded-2xl border border-white/10 bg-[#0D1520]/95 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-white">
                        Gelişmiş Rezervasyon Takvimi
                      </h2>
                      <p className="text-xs text-slate-400">
                        Saat dilimine tıklayarak detay açın, telefon rezervasyonu ekleyin veya taşıyın.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={selectedCalFacility?.id || ''}
                        onChange={(e) => {
                          setCalFacilityId(e.target.value);
                          setInspectedCell(null);
                        }}
                        aria-label="Takvim tesisi seç"
                        className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-white"
                      >
                        {myFacilities.map((fac) => (
                          <option key={fac.id} value={fac.id}>
                            {fac.name}
                          </option>
                        ))}
                      </select>

                      <div className="flex rounded-xl border border-slate-700 bg-slate-900 p-0.5">
                        {(
                          [
                            { id: 'day', label: 'Günlük' },
                            { id: 'week', label: 'Haftalık' },
                            { id: 'month', label: 'Aylık' },
                          ] as Array<{ id: CalendarViewMode; label: string }>
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setCalViewMode(m.id)}
                            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                              calViewMode === m.id
                                ? 'bg-emerald-500 text-slate-950'
                                : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>

                      <input
                        type="date"
                        value={calBaseDate}
                        onChange={(e) => setCalBaseDate(e.target.value)}
                        aria-label="Takvim tarihi"
                        className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-white"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/5 bg-slate-900/60 px-3.5 py-2 text-[11px]">
                    <span className="flex items-center gap-1.5 text-emerald-300">
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Boş Saat
                    </span>
                    <span className="flex items-center gap-1.5 text-sky-300">
                      <span className="h-2.5 w-2.5 rounded-full bg-sky-400" /> Onaylanmış
                    </span>
                    <span className="flex items-center gap-1.5 text-amber-300">
                      <span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Onay Bekleyen
                    </span>
                    <span className="flex items-center gap-1.5 text-slate-300">
                      <span className="h-2.5 w-2.5 rounded-full bg-slate-500" /> Kapalı Saat
                    </span>
                    <span className="flex items-center gap-1.5 text-red-300">
                      <span className="h-2.5 w-2.5 rounded-full bg-red-400" /> Geçmiş / Dolu
                    </span>
                  </div>

                  {!selectedCalFacility ? (
                    <p className="text-xs text-slate-400">
                      Takvimi görüntülemek için önce bir tesis ekleyin.
                    </p>
                  ) : calViewMode === 'day' ? (
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                      {calSlots.map((slot) => {
                        const info = getCellStatusForCalendar(
                          selectedCalFacility.id,
                          calBaseDate,
                          slot
                        );
                        const priceForSlot = getEffectiveSlotPrice(
                          selectedCalFacility,
                          calBaseDate,
                          slot
                        );
                        const styleClass =
                          info.kind === 'approved'
                            ? 'border-sky-400/50 bg-sky-500/20 text-sky-100 hover:bg-sky-500/30'
                            : info.kind === 'pending'
                            ? 'border-amber-400/50 bg-amber-500/20 text-amber-100 hover:bg-amber-500/30'
                            : info.kind === 'blocked'
                            ? 'border-slate-500/50 bg-slate-700/40 text-slate-200 hover:bg-slate-700/60'
                            : info.kind === 'past'
                            ? 'border-red-500/30 bg-red-500/15 text-red-200 hover:bg-red-500/25'
                            : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25';

                        const statusLabel =
                          info.kind === 'approved'
                            ? `Onaylı · ${info.booking?.userName || 'Müşteri'}`
                            : info.kind === 'pending'
                            ? `Bekliyor · ${info.booking?.userName || 'Müşteri'}`
                            : info.kind === 'blocked'
                            ? `Kapalı · ${info.blocked?.reason || 'Kilitli'}`
                            : info.kind === 'past'
                            ? 'Geçmiş Saat'
                            : 'Boş Saat';

                        return (
                          <button
                            key={slot}
                            type="button"
                            onClick={() => handleSelectCalendarCell(calBaseDate, slot)}
                            className={`rounded-xl border p-3 text-left transition ${styleClass}`}
                          >
                            <div className="flex items-center justify-between text-xs font-extrabold">
                              <span>{slot}</span>
                              <span>{priceForSlot} TL</span>
                            </div>
                            <div className="mt-1 truncate text-[11px] opacity-90">
                              {statusLabel}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : calViewMode === 'week' ? (
                    <div className="overflow-x-auto">
                      <div className="min-w-[680px] space-y-1.5">
                        <div className="grid grid-cols-8 gap-1.5 text-[11px] font-bold text-slate-300">
                          <div className="rounded-lg bg-slate-900 px-2 py-2">Saat</div>
                          {weekDates.map((dStr) => (
                            <div
                              key={dStr}
                              className={`rounded-lg px-2 py-2 text-center ${
                                dStr === calBaseDate
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-slate-900'
                              }`}
                            >
                              {dStr.slice(5)}
                            </div>
                          ))}
                        </div>

                        {calSlots.map((slot) => (
                          <div key={slot} className="grid grid-cols-8 gap-1.5 text-[11px]">
                            <div className="flex items-center rounded-lg bg-slate-900/90 px-2 font-bold text-slate-300">
                              {slot}
                            </div>
                            {weekDates.map((dStr) => {
                              const info = getCellStatusForCalendar(
                                selectedCalFacility.id,
                                dStr,
                                slot
                              );
                              const boxColor =
                                info.kind === 'approved'
                                  ? 'border-sky-400/40 bg-sky-500/20 text-sky-200'
                                  : info.kind === 'pending'
                                  ? 'border-amber-400/40 bg-amber-500/20 text-amber-200'
                                  : info.kind === 'blocked'
                                  ? 'border-slate-500/40 bg-slate-700/40 text-slate-300'
                                  : info.kind === 'past'
                                  ? 'border-red-500/25 bg-red-500/15 text-red-300'
                                  : 'border-emerald-500/30 bg-emerald-500/15 text-emerald-200';

                              return (
                                <button
                                  key={`${dStr}_${slot}`}
                                  type="button"
                                  onClick={() => handleSelectCalendarCell(dStr, slot)}
                                  className={`truncate rounded-lg border px-1.5 py-2 text-center font-semibold transition hover:brightness-110 ${boxColor}`}
                                >
                                  {info.kind === 'approved'
                                    ? info.booking?.userName || 'Onaylı'
                                    : info.kind === 'pending'
                                    ? 'Bekliyor'
                                    : info.kind === 'blocked'
                                    ? 'Kapalı'
                                    : info.kind === 'past'
                                    ? 'Geçmiş'
                                    : 'Boş'}
                                </button>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold text-slate-400">
                        <div>Pzt</div>
                        <div>Sal</div>
                        <div>Çar</div>
                        <div>Per</div>
                        <div>Cum</div>
                        <div>Cmt</div>
                        <div>Paz</div>
                      </div>
                      <div className="grid grid-cols-7 gap-1.5">
                        {monthGridDates.map(({ dateStr, inCurrentMonth }) => {
                          const dayBookings = ownerBookings.filter(
                            (b) =>
                              b.facilityId === selectedCalFacility.id &&
                              b.date === dateStr &&
                              b.status !== 'cancelled' &&
                              b.status !== 'rejected'
                          );
                          const dayBlocked = ownerAllBlockedSlots.filter(
                            (bs) => bs.facilityId === selectedCalFacility.id && bs.date === dateStr
                          );
                          const totalUsed = dayBookings.length + dayBlocked.length;
                          const freeApprox = Math.max(0, calSlots.length - totalUsed);

                          return (
                            <button
                              key={dateStr}
                              type="button"
                              onClick={() => {
                                setCalBaseDate(dateStr);
                                setCalViewMode('day');
                              }}
                              className={`rounded-xl border p-2 text-left transition ${
                                inCurrentMonth
                                  ? 'border-white/10 bg-slate-900/80 hover:border-emerald-400/50'
                                  : 'border-white/5 bg-slate-950/50 opacity-50'
                              }`}
                            >
                              <div className="flex items-center justify-between text-xs font-bold text-white">
                                <span>{dateStr.slice(8)}</span>
                                {dayBookings.length > 0 && (
                                  <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] text-sky-300">
                                    {dayBookings.length} rez
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 text-[10px] text-emerald-300">
                                {freeApprox} boş saat
                              </div>
                              {dayBlocked.length > 0 && (
                                <div className="text-[10px] text-slate-400">
                                  {dayBlocked.length} kapalı
                                </div>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {inspectedCell && selectedCalFacility && (
                  <div className="space-y-4 rounded-2xl border border-emerald-400/40 bg-[#0D1520]/95 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                          Saat Detay Penceresi · {selectedCalFacility.name}
                        </span>
                        <h3 className="text-lg font-bold text-white">
                          {inspectedCell.date} · {inspectedCell.slot}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setInspectedCell(null)}
                        className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700"
                      >
                        Kapat
                      </button>
                    </div>

                    {inspectedCell.booking ? (
                      <div className="space-y-4 rounded-xl border border-white/10 bg-slate-900/80 p-4 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-sm font-bold text-white">
                              Müşteri: {inspectedCell.booking.userName}
                            </div>
                            <div className="mt-0.5 text-slate-400">
                              Telefon: {inspectedCell.booking.userPhone || '-'} · Kaynak:{' '}
                              <strong className="text-slate-200">
                                {inspectedCell.booking.source === 'phone'
                                  ? 'Telefonla'
                                  : inspectedCell.booking.source === 'manual'
                                  ? 'İşletme Manuel'
                                  : 'KadroKur'}
                              </strong>{' '}
                              · Ücret: {inspectedCell.booking.totalPrice} TL
                            </div>
                            {inspectedCell.booking.note && (
                              <div className="mt-1 text-slate-300">
                                Not: {inspectedCell.booking.note}
                              </div>
                            )}
                          </div>

                          <span className="rounded-md bg-sky-500/20 px-2.5 py-1 text-[11px] font-bold text-sky-300">
                            Durum: {inspectedCell.booking.status}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                          <select
                            value={rescheduleSlot}
                            onChange={(e) => setRescheduleSlot(e.target.value)}
                            aria-label="Yeni saat seç"
                            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
                          >
                            {calSlots.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={reschedulingBooking}
                            onClick={handleRescheduleBooking}
                            className="rounded-lg bg-sky-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-300 disabled:opacity-60"
                          >
                            {reschedulingBooking ? 'Taşınıyor...' : 'Başka Saate Taşı'}
                          </button>

                          {inspectedCell.booking.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() =>
                                handleBookingDecision(inspectedCell.booking!.id, 'approved')
                              }
                              className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                            >
                              Onayla
                            </button>
                          )}

                          {inspectedCell.booking.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() =>
                                handleBookingDecision(inspectedCell.booking!.id, 'cancelled')
                              }
                              className="rounded-lg bg-red-500/20 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/30"
                            >
                              Rezervasyonu İptal Et
                            </button>
                          )}
                        </div>
                      </div>
                    ) : inspectedCell.blocked ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-600/40 bg-slate-900/80 p-4 text-xs">
                        <div>
                          <div className="font-bold text-white">
                            Bu saat işletme tarafından kapatılmış.
                          </div>
                          <div className="mt-0.5 text-slate-400">
                            Sebep: {inspectedCell.blocked.reason || 'Kapalı Saat'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            handleToggleBlockSlot(
                              inspectedCell.slot,
                              selectedCalFacility,
                              inspectedCell.date
                            )
                          }
                          className="rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                        >
                          Saati Tekrar Aç
                        </button>
                      </div>
                    ) : (
                      <div className="grid gap-4 lg:grid-cols-12">
                        <form
                          onSubmit={handleCreateManualOrPhoneBooking}
                          className="space-y-3 rounded-xl border border-white/10 bg-slate-900/80 p-4 lg:col-span-8"
                        >
                          <div className="text-xs font-bold text-emerald-300">
                            Boş Saate Telefon / Manuel Rezervasyon Kaydet
                          </div>
                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                            <input
                              type="text"
                              required
                              placeholder="Müşteri Adı Soyadı"
                              value={manualCustomerName}
                              onChange={(e) => setManualCustomerName(e.target.value)}
                              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                            />
                            <input
                              type="tel"
                              placeholder="05XX XXX XX XX"
                              value={manualCustomerPhone}
                              onChange={(e) => setManualCustomerPhone(e.target.value)}
                              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                            />
                            <input
                              type="number"
                              min={0}
                              value={manualPrice}
                              onChange={(e) => setManualPrice(Number(e.target.value))}
                              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                            />
                          </div>
                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            <select
                              value={manualSource}
                              onChange={(e) =>
                                setManualSource(e.target.value as 'phone' | 'manual')
                              }
                              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                            >
                              <option value="phone">Kaynak: Telefonla</option>
                              <option value="manual">Kaynak: İşletme Manuel</option>
                            </select>
                            <input
                              type="text"
                              placeholder="Not (isteğe bağlı)"
                              value={manualNote}
                              onChange={(e) => setManualNote(e.target.value)}
                              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                            />
                          </div>
                          <button
                            type="submit"
                            disabled={savingManualBooking}
                            className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                          >
                            {savingManualBooking
                              ? 'Kaydediliyor...'
                              : 'Çakışma Korumalı Rezervasyon Oluştur'}
                          </button>
                        </form>

                        <div className="flex flex-col justify-between rounded-xl border border-white/10 bg-slate-900/80 p-4 lg:col-span-4">
                          <div>
                            <div className="text-xs font-bold text-white">Bu Saati Kapat</div>
                            <p className="mt-1 text-[11px] text-slate-400">
                              Bakım veya dış rezervasyon için bu saati hemen kilitleyin.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              handleToggleBlockSlot(
                                inspectedCell.slot,
                                selectedCalFacility,
                                inspectedCell.date
                              )
                            }
                            className="mt-3 rounded-lg bg-slate-700 px-3 py-2 text-xs font-bold text-white hover:bg-slate-600"
                          >
                            Saati Kapat / Kilitle
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {selectedCalFacility && (
                  <form
                    onSubmit={handleRangeBlockSlots}
                    className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5"
                  >
                    <div>
                      <h3 className="text-sm font-bold text-white">
                        Bakım veya Özel Etkinlik İçin Tarih / Saat Aralığı Kapatma
                      </h3>
                      <p className="text-xs text-slate-400">
                        Seçili tarih aralığı ve saat dilimlerindeki saatleri toplu olarak kapatın.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-400">
                          Başlangıç Tarihi
                        </label>
                        <input
                          type="date"
                          value={rangeStartDate}
                          onChange={(e) => setRangeStartDate(e.target.value)}
                          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-400">
                          Bitiş Tarihi
                        </label>
                        <input
                          type="date"
                          value={rangeEndDate}
                          onChange={(e) => setRangeEndDate(e.target.value)}
                          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-400">
                          Başlangıç Saati
                        </label>
                        <select
                          value={rangeStartSlot}
                          onChange={(e) => setRangeStartSlot(e.target.value)}
                          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                        >
                          {calSlots.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-400">
                          Bitiş Saati
                        </label>
                        <select
                          value={rangeEndSlot}
                          onChange={(e) => setRangeEndSlot(e.target.value)}
                          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                        >
                          {calSlots.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-400">Sebep</label>
                        <input
                          type="text"
                          value={rangeBlockReason}
                          onChange={(e) => setRangeBlockReason(e.target.value)}
                          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={processingRangeBlock}
                      className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-60"
                    >
                      {processingRangeBlock ? 'Kapatılıyor...' : 'Aralığı Kapat'}
                    </button>
                  </form>
                )}
              </div>
            )}

            {ownerSection === 'overview' && (
              <div className="space-y-6">
                <div className="rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-white">
                        İşletme Profili & Yetkili Özeti
                      </h2>
                      <p className="text-xs text-slate-400">
                        Yalnızca kendi işletmenize ait tesisler, saatler ve rezervasyonlar görüntülenir.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOwnerSection('settings')}
                      className="rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-slate-700"
                    >
                      Profili Düzenle
                    </button>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                    <div className="rounded-xl border border-white/5 bg-slate-900/70 p-3">
                      <span className="text-slate-400">İşletme Sahibi:</span>
                      <div className="mt-0.5 font-semibold text-white">
                        {businessProfile.ownerName || currentUser?.displayName || '-'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/5 bg-slate-900/70 p-3">
                      <span className="text-slate-400">İşletme Adı:</span>
                      <div className="mt-0.5 font-semibold text-white">
                        {businessProfile.businessName || myFacilities[0]?.name || '-'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/5 bg-slate-900/70 p-3">
                      <span className="text-slate-400">Telefon & E-posta:</span>
                      <div className="mt-0.5 font-semibold text-white">
                        {businessProfile.phone || '-'} · {businessProfile.email || '-'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/5 bg-slate-900/70 p-3">
                      <span className="text-slate-400">Şehir / İlçe:</span>
                      <div className="mt-0.5 font-semibold text-white">
                        {businessProfile.city} / {businessProfile.district || '-'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/5 bg-slate-900/70 p-3 sm:col-span-2">
                      <span className="text-slate-400">Açık Adres:</span>
                      <div className="mt-0.5 font-semibold text-white">
                        {businessProfile.address || myFacilities[0]?.address || '-'}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-4 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-white">
                        Hızlı Saat Durumu & Manuel Kapatma
                      </h2>
                      <p className="text-xs text-slate-400">
                        Seçili tesis ve tarih için boş/dolu saatleri görün veya tek tıkla kilitleyin.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={selectedBlockFacility?.id || ''}
                        onChange={(e) => setBlockFacilityId(e.target.value)}
                        aria-label="Bloklanacak tesis seç"
                        className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-white"
                      >
                        {myFacilities.map((fac) => (
                          <option key={fac.id} value={fac.id}>
                            {fac.name}
                          </option>
                        ))}
                      </select>

                      <input
                        type="date"
                        value={blockDate}
                        min={getTodayIsoDate()}
                        onChange={(e) => setBlockDate(e.target.value)}
                        aria-label="Bloklama tarihi"
                        className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-white"
                      />

                      <input
                        type="text"
                        value={blockReason}
                        onChange={(e) => setBlockReason(e.target.value)}
                        placeholder="Sebep (Bakım, Turnuva vb.)"
                        className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                      />
                    </div>
                  </div>

                  {!selectedBlockFacility ? (
                    <p className="text-xs text-slate-400">
                      Önce en az bir tesis eklemelisiniz.
                    </p>
                  ) : (
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 md:grid-cols-8">
                      {blockFacilitySlots.map((slot) => {
                        const isBlocked = blockedSetForOwnerFacility.has(slot);
                        const isBusy = togglingSlot === slot;
                        return (
                          <button
                            key={slot}
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleBlockSlot(slot)}
                            className={`rounded-xl border px-2.5 py-2 text-xs font-semibold transition ${
                              isBlocked
                                ? 'border-red-500/40 bg-red-500/20 text-red-200 hover:bg-red-500/30'
                                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20'
                            }`}
                          >
                            <div>{slot}</div>
                            <div className="mt-0.5 text-[10px] opacity-85">
                              {isBusy ? '...' : isBlocked ? 'Kilitli (Aç)' : 'Açık (Kilitle)'}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-white">Son Gelen Randevular</h2>
                    <button
                      type="button"
                      onClick={() => setOwnerSection('bookings')}
                      className="text-xs font-semibold text-emerald-400 hover:underline"
                    >
                      Tümünü Yönet
                    </button>
                  </div>
                  {ownerBookings.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      Tesislerinize gelen henüz bir randevu talebi yok.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {ownerBookings.slice(0, 5).map((b) => (
                        <div
                          key={b.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-900/75 p-3.5"
                        >
                          <div>
                            <div className="font-bold text-white">
                              {b.facilityName} · {b.date} ({b.timeSlot}){' '}
                              <span
                                className={`ml-2 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                  b.status === 'approved'
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : b.status === 'rejected' || b.status === 'cancelled'
                                    ? 'bg-red-500/20 text-red-300'
                                    : 'bg-amber-500/20 text-amber-300'
                                }`}
                              >
                                {b.status === 'approved'
                                  ? 'Onaylı'
                                  : b.status === 'rejected'
                                  ? 'Reddedildi'
                                  : b.status === 'cancelled'
                                  ? 'İptal'
                                  : 'Onay Bekliyor'}
                              </span>
                            </div>
                            <div className="mt-1 text-xs text-slate-400">
                              Müşteri: <strong className="text-slate-200">{b.userName}</strong> ·
                              Tel: <strong className="text-slate-200">{b.userPhone || '-'}</strong> ·
                              Ücret: {b.totalPrice} TL
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {b.status !== 'approved' && (
                              <button
                                type="button"
                                onClick={() => handleBookingDecision(b.id, 'approved')}
                                className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                              >
                                Onayla
                              </button>
                            )}
                            {b.status !== 'rejected' && (
                              <button
                                type="button"
                                onClick={() => handleBookingDecision(b.id, 'rejected')}
                                className="rounded-lg bg-red-500/20 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/30"
                              >
                                Reddet
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {ownerSection === 'facilities' && (
              <div className="grid gap-6 xl:grid-cols-12">
                <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5 xl:col-span-6">
                  <h2 className="text-base font-bold text-white">Tesislerim & Abonman Durumu</h2>
                  {myFacilities.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      Henüz kayıtlı tesisiniz yok. Yan taraftaki formdan ilk halı sahanızı ekleyin.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {myFacilities.map((fac) => {
                        const locked = isFacilitySubscriptionLocked(fac);
                        const isActiveFac = fac.isActive !== false;
                        return (
                          <div
                            key={fac.id}
                            className="space-y-2.5 rounded-xl border border-white/10 bg-slate-900/80 p-3.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-bold text-white">{fac.name}</span>
                                  <span
                                    className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                                      isActiveFac
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : 'bg-slate-700 text-slate-300'
                                    }`}
                                  >
                                    {isActiveFac ? 'Aktif' : 'Pasif'}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-xs text-slate-400">
                                  {fac.city} / {fac.district} · {fac.hourlyPrice} TL/saat ·{' '}
                                  {fac.pitchFormat || '7v7'} ·{' '}
                                  {String(fac.openHour ?? 9).padStart(2, '0')}:00 -{' '}
                                  {String(fac.closeHour ?? 24).padStart(2, '0')}:00
                                </div>
                              </div>
                              <div className="flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleToggleFacilityActive(fac)}
                                  className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                                >
                                  {isActiveFac ? 'Pasife Al' : 'Aktif Yap'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleEditFacilityClick(fac)}
                                  className="rounded-lg bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/30"
                                >
                                  Düzenle
                                </button>
                              </div>
                            </div>

                            {fac.description && (
                              <p className="text-xs text-slate-300/90">{fac.description}</p>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-950/60 px-3 py-2 text-xs">
                              <span>
                                Abonman Durumu:{' '}
                                <strong className={locked ? 'text-red-400' : 'text-emerald-400'}>
                                  {fac.subscription?.status || 'trial_free'}
                                </strong>
                              </span>
                              <span className="text-slate-400">
                                Bitiş Tarihi:{' '}
                                {fac.subscription?.paidUntil
                                  ? new Date(fac.subscription.paidUntil).toLocaleDateString('tr-TR')
                                  : 'Tanımlanmadı'}
                              </span>
                            </div>

                            {locked && (
                              <div className="rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-200">
                                Tesis pasif veya abonman süresi dolmuş durumda.
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <form
                  onSubmit={handleSaveFacility}
                  className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5 xl:col-span-6"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-white">
                      {editingFacilityId ? 'Tesis Bilgilerini Güncelle' : 'Yeni Halı Saha Ekle'}
                    </h2>
                    {editingFacilityId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingFacilityId(null);
                          setFacName('');
                        }}
                        className="text-xs text-slate-400 hover:text-white"
                      >
                        Vazgeç
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs text-slate-400">Tesis / Saha Adı</label>
                      <input
                        type="text"
                        required
                        value={facName}
                        onChange={(e) => setFacName(e.target.value)}
                        placeholder="Örn: Arena Çatalca Halı Saha"
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-slate-400">Saha Formatı</label>
                      <select
                        value={facFormat}
                        onChange={(e) => setFacFormat(e.target.value)}
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                      >
                        <option value="6v6">6v6 (12 Kişilik)</option>
                        <option value="7v7">7v7 (14 Kişilik)</option>
                        <option value="8v8">8v8 (16 Kişilik)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs text-slate-400">Şehir</label>
                      <input
                        type="text"
                        required
                        value={facCity}
                        onChange={(e) => setFacCity(e.target.value)}
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-slate-400">İlçe</label>
                      <input
                        type="text"
                        required
                        value={facDistrict}
                        onChange={(e) => setFacDistrict(e.target.value)}
                        placeholder="Örn: Çatalca"
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="mb-1 block text-xs text-slate-400">Saatlik Ücret (TL)</label>
                      <input
                        type="number"
                        min={0}
                        required
                        value={facPrice}
                        onChange={(e) => setFacPrice(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-slate-400">Açılış Saati</label>
                      <input
                        type="number"
                        min={0}
                        max={23}
                        value={facOpenHour}
                        onChange={(e) => setFacOpenHour(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-slate-400">Kapanış Saati</label>
                      <input
                        type="number"
                        min={1}
                        max={24}
                        value={facCloseHour}
                        onChange={(e) => setFacCloseHour(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs text-slate-400">Tesis Telefonu</label>
                      <input
                        type="tel"
                        value={facPhone}
                        onChange={(e) => setFacPhone(e.target.value)}
                        placeholder="05XX XXX XX XX"
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-slate-400">Durum</label>
                      <select
                        value={facActive ? 'active' : 'passive'}
                        onChange={(e) => setFacActive(e.target.value === 'active')}
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                      >
                        <option value="active">Aktif (Müşterilere Açık)</option>
                        <option value="passive">Pasif (Yayında Gizli)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-slate-400">Açık Adres</label>
                    <input
                      type="text"
                      value={facAddress}
                      onChange={(e) => setFacAddress(e.target.value)}
                      placeholder="Mahalle, Cadde..."
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-slate-400">
                      Saha Özellikleri (Virgülle ayırın)
                    </label>
                    <input
                      type="text"
                      value={facFeaturesText}
                      onChange={(e) => setFacFeaturesText(e.target.value)}
                      placeholder="Kafeterya, Soyunma Odası, Otopark"
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-slate-400">
                      Saha Fotoğraf URL'leri (Her satıra bir URL)
                    </label>
                    <textarea
                      rows={2}
                      value={facPhotosText}
                      onChange={(e) => setFacPhotosText(e.target.value)}
                      placeholder="https://..."
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-slate-400">Saha Açıklaması</label>
                    <textarea
                      rows={2}
                      value={facDescription}
                      onChange={(e) => setFacDescription(e.target.value)}
                      placeholder="Zemin kalitesi, aydınlatma, servis bilgileri..."
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={savingFacility}
                    className="w-full rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                  >
                    {savingFacility
                      ? 'Kaydediliyor...'
                      : editingFacilityId
                      ? 'Değişiklikleri Kaydet'
                      : 'Halı Sahayı Kaydet ve Yayınla'}
                  </button>
                </form>
              </div>
            )}

            {ownerSection === 'bookings' && (
              <div className="space-y-5">
                <form
                  onSubmit={handleQuickCreateOwnerBooking}
                  className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5"
                >
                  <div>
                    <h2 className="text-base font-bold text-white">
                      Telefon / Manuel Rezervasyon Oluştur
                    </h2>
                    <p className="text-xs text-slate-400">
                      Telefonla veya sahada alınan randevuları çakışma kontrolüyle takvime ekleyin.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <select
                      value={selectedQuickFacility?.id || ''}
                      onChange={(e) => setQuickBookingFacilityId(e.target.value)}
                      aria-label="Rezervasyon tesisi"
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    >
                      {myFacilities.map((fac) => (
                        <option key={fac.id} value={fac.id}>
                          {fac.name}
                        </option>
                      ))}
                    </select>

                    <input
                      type="date"
                      value={quickBookingDate}
                      onChange={(e) => setQuickBookingDate(e.target.value)}
                      aria-label="Rezervasyon tarihi"
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    />

                    <select
                      value={quickBookingSlot}
                      onChange={(e) => setQuickBookingSlot(e.target.value)}
                      aria-label="Rezervasyon saati"
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    >
                      {buildSlotsForFacility(selectedQuickFacility).map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>

                    <select
                      value={quickBookingSource}
                      onChange={(e) =>
                        setQuickBookingSource(e.target.value as 'phone' | 'manual')
                      }
                      aria-label="Rezervasyon kaynağı"
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    >
                      <option value="phone">Telefonla</option>
                      <option value="manual">İşletme Manuel</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <input
                      type="text"
                      required
                      placeholder="Müşteri Adı Soyadı"
                      value={quickBookingCustomer}
                      onChange={(e) => setQuickBookingCustomer(e.target.value)}
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    />
                    <input
                      type="tel"
                      placeholder="05XX XXX XX XX"
                      value={quickBookingPhone}
                      onChange={(e) => setQuickBookingPhone(e.target.value)}
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    />
                    <input
                      type="number"
                      min={0}
                      value={quickBookingPrice}
                      onChange={(e) => setQuickBookingPrice(Number(e.target.value))}
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={savingQuickBooking || !selectedQuickFacility}
                    className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                  >
                    {savingQuickBooking ? 'Kaydediliyor...' : 'Rezervasyonu Sisteme İşle'}
                  </button>
                </form>

                <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-white">
                      Rezervasyon Listesi ({filteredOwnerBookings.length})
                    </h2>
                    <div className="flex flex-wrap gap-2">
                      <select
                        value={bookingSourceFilter}
                        onChange={(e) =>
                          setBookingSourceFilter(
                            e.target.value as 'ALL' | 'kadrokur' | 'phone' | 'manual'
                          )
                        }
                        aria-label="Kaynak filtresi"
                        className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                      >
                        <option value="ALL">Tüm Kaynaklar</option>
                        <option value="kadrokur">KadroKur</option>
                        <option value="phone">Telefonla</option>
                        <option value="manual">İşletme Manuel</option>
                      </select>

                      <select
                        value={bookingStatusFilter}
                        onChange={(e) =>
                          setBookingStatusFilter(
                            e.target.value as
                              | 'ALL'
                              | 'pending'
                              | 'approved'
                              | 'rejected'
                              | 'cancelled'
                          )
                        }
                        aria-label="Durum filtresi"
                        className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                      >
                        <option value="ALL">Tüm Durumlar</option>
                        <option value="pending">Bekliyor</option>
                        <option value="approved">Onaylandı</option>
                        <option value="cancelled">İptal Edildi</option>
                        <option value="rejected">Reddedildi</option>
                      </select>
                    </div>
                  </div>

                  {filteredOwnerBookings.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      Seçili filtreye uygun rezervasyon kaydı bulunamadı.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {filteredOwnerBookings.map((b) => (
                        <div
                          key={b.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-900/75 p-3.5"
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-2 font-bold text-white">
                              <span>
                                {b.facilityName} · {b.date} ({b.timeSlot})
                              </span>
                              <span
                                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                  b.status === 'approved'
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : b.status === 'rejected' || b.status === 'cancelled'
                                    ? 'bg-red-500/20 text-red-300'
                                    : 'bg-amber-500/20 text-amber-300'
                                }`}
                              >
                                {b.status === 'approved'
                                  ? 'Onaylandı'
                                  : b.status === 'rejected'
                                  ? 'Reddedildi'
                                  : b.status === 'cancelled'
                                  ? 'İptal Edildi'
                                  : 'Bekliyor'}
                              </span>
                              <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] text-sky-300">
                                {b.source === 'phone'
                                  ? 'Telefonla'
                                  : b.source === 'manual'
                                  ? 'İşletme Manuel'
                                  : 'KadroKur'}
                              </span>
                              <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] text-emerald-300">
                                Ödeme: {b.paymentStatus || 'unpaid'}
                              </span>
                            </div>
                            <div className="mt-1 text-xs text-slate-400">
                              Müşteri: <strong className="text-slate-200">{b.userName}</strong> ·
                              Tel: <strong className="text-slate-200">{b.userPhone || '-'}</strong> ·
                              Ücret: <strong className="text-white">{b.totalPrice} TL</strong>
                              {b.note ? ` · Not: ${b.note}` : ''}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {b.userPhone && (
                              <a
                                href={`tel:${b.userPhone}`}
                                className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                              >
                                Ara
                              </a>
                            )}

                            <select
                              value={b.paymentStatus || 'unpaid'}
                              onChange={(e) =>
                                handleUpdatePaymentStatus(
                                  b.id,
                                  e.target.value as NonNullable<BookingItem['paymentStatus']>
                                )
                              }
                              aria-label="Ödeme durumu"
                              className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                            >
                              <option value="unpaid">Ödenmedi</option>
                              <option value="partial">Kısmi / Kapora</option>
                              <option value="paid">Ödendi</option>
                              <option value="refunded">İade Edildi</option>
                            </select>

                            {b.status !== 'approved' && (
                              <button
                                type="button"
                                onClick={() => handleBookingDecision(b.id, 'approved')}
                                className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                              >
                                Onayla
                              </button>
                            )}
                            {b.status !== 'cancelled' && b.status !== 'rejected' && (
                              <button
                                type="button"
                                onClick={() => handleBookingDecision(b.id, 'cancelled')}
                                className="rounded-lg bg-red-500/20 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/30"
                              >
                                İptal Et
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {ownerSection === 'settings' && (
              <form
                onSubmit={handleSaveBusinessProfile}
                className="space-y-4 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-bold text-white">İşletme Profili & Ayarlar</h2>
                    <p className="text-xs text-slate-400">
                      İşletme sahibi, iletişim, konum ve doğrulama bilgilerinizi yönetin.
                    </p>
                  </div>
                  <span
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                      businessProfile.verified
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {businessProfile.verified ? 'Doğrulanmış' : 'Doğrulama Bekliyor'}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-slate-400">İşletme Sahibi Adı</label>
                    <input
                      type="text"
                      value={businessProfile.ownerName}
                      onChange={(e) =>
                        setBusinessProfile((prev) => ({ ...prev, ownerName: e.target.value }))
                      }
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-slate-400">İşletme Adı</label>
                    <input
                      type="text"
                      value={businessProfile.businessName}
                      onChange={(e) =>
                        setBusinessProfile((prev) => ({ ...prev, businessName: e.target.value }))
                      }
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-slate-400">Telefon Numarası</label>
                    <input
                      type="tel"
                      value={businessProfile.phone}
                      onChange={(e) =>
                        setBusinessProfile((prev) => ({ ...prev, phone: e.target.value }))
                      }
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-slate-400">E-posta</label>
                    <input
                      type="email"
                      value={businessProfile.email}
                      onChange={(e) =>
                        setBusinessProfile((prev) => ({ ...prev, email: e.target.value }))
                      }
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-slate-400">Şehir</label>
                    <input
                      type="text"
                      value={businessProfile.city}
                      onChange={(e) =>
                        setBusinessProfile((prev) => ({ ...prev, city: e.target.value }))
                      }
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-slate-400">İlçe</label>
                    <input
                      type="text"
                      value={businessProfile.district}
                      onChange={(e) =>
                        setBusinessProfile((prev) => ({ ...prev, district: e.target.value }))
                      }
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-400">İşletme Adresi</label>
                  <input
                    type="text"
                    value={businessProfile.address}
                    onChange={(e) =>
                      setBusinessProfile((prev) => ({ ...prev, address: e.target.value }))
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                  />
                </div>

                <button
                  type="submit"
                  className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400"
                >
                  İşletme Profilini Kaydet
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default HalisahaRandevuView;
