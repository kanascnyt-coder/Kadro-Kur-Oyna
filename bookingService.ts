import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "./src/firebase";

export const HOLD_DURATION_MS = 4 * 60 * 1000; // 4 dakika

/**
 * Sistem genelinde abonelik ücretlendirmesi aktif mi?
 * İlk etapta false (ücretsiz tanıtım dönemi) olarak başlar.
 * İstediğiniz zaman true yapabilir veya Firestore `platformSettings/billing` üzerinden yönetebilirsiniz.
 */
export const DEFAULT_PAID_BILLING_ACTIVE = false;

export type SubscriptionPlanId = "starter_free_promo" | "standard_monthly" | "pro_monthly";
export type SubscriptionStatus = "trial_free" | "active" | "past_due" | "expired" | "cancelled";
export type SlotStatus = "available" | "held" | "booked" | "closed";

export interface SubscriptionPlan {
  id: SubscriptionPlanId;
  name: string;
  monthlyPriceTry: number;
  maxFields: number;
  description: string;
  features: string[];
}

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: "starter_free_promo",
    name: "Lansman Ücretsiz Plan",
    monthlyPriceTry: 0,
    maxFields: 2,
    description: "İlk etap lansman döneminde ücretsiz kullanım ve anlık saat/randevu yönetimi.",
    features: [
      "En fazla 2 saha yönetimi",
      "4 dk kilit & sıra sistemi",
      "Canlı randevu defteri",
    ],
  },
  {
    id: "standard_monthly",
    name: "Standart Aylık İşletme",
    monthlyPriceTry: 1490,
    maxFields: 4,
    description: "Aktif halısaha işletmeleri için tam kapsamlı aylık abonelik paketi.",
    features: [
      "En fazla 4 saha yönetimi",
      "Saat açma/kapama ve dinamik fiyat",
      "Aylık ciro ve iptal raporları",
    ],
  },
  {
    id: "pro_monthly",
    name: "Pro Kompleks Aylık",
    monthlyPriceTry: 2490,
    maxFields: 12,
    description: "Çok sahalı kompleksler için sınırsıza yakın saha ve öncelikli destek.",
    features: [
      "12 sahaya kadar yönetim",
      "Tüm saatlik ve günlük raporlar",
      "Öncelikli işletme desteği",
    ],
  },
];

export interface PlatformBillingConfig {
  paidBillingActive: boolean;
  promoBannerText: string;
  defaultMonthlyPriceTry: number;
  updatedAt?: unknown;
}

export interface FacilitySubscription {
  planId: SubscriptionPlanId;
  planName: string;
  status: SubscriptionStatus;
  monthlyPriceTry: number;
  isFreePromo: boolean;
  currentPeriodStartMs: number;
  currentPeriodEndMs: number;
  autoRenew: boolean;
  paymentNote?: string;
}

export interface QueueEntry {
  uid: string;
  displayName: string;
  joinedAtMs: number;
}

export interface SlotState {
  id: string;
  facilityId: string;
  facilityName: string;
  fieldId: string;
  fieldName: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  price: number;
  status: SlotStatus;
  closeReason?: string | null;
  heldByUid?: string | null;
  heldByName?: string | null;
  holdStartedAtMs?: number | null;
  holdExpiresAtMs?: number | null;
  queue: QueueEntry[];
  bookedByUid?: string | null;
  bookingId?: string | null;
}

export interface FacilityField {
  id: string;
  name: string;
  capacity: number;
  defaultPrice: number;
}

export interface Facility {
  id: string;
  name: string;
  city: string;
  district: string;
  phone?: string;
  managerUid?: string | null;
  managerName?: string | null;
  managerEmail?: string | null;
  notes?: string;
  operatingHours: string[]; // ["18:00", "19:00", ...]
  fields: FacilityField[];
  isActive?: boolean;
  subscription?: FacilitySubscription;
}

export interface BookingRecord {
  id?: string;
  slotId: string;
  facilityId: string;
  facilityName: string;
  fieldId: string;
  fieldName: string;
  date: string;
  startTime: string;
  endTime: string;
  price: number;
  userUid: string;
  userName: string;
  userEmail?: string | null;
  status: "confirmed" | "cancelled_by_user" | "cancelled_by_facility" | "completed";
  cancelReason?: string | null;
  linkedRoomId?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export function buildSlotDocId(
  facilityId: string,
  fieldId: string,
  date: string,
  startTime: string
): string {
  const safeTime = startTime.replace(":", "-");
  return `${facilityId}_${fieldId}_${date}_${safeTime}`;
}

export function addOneHour(startTime: string): string {
  const [hStr, mStr] = startTime.split(":");
  const h = (Number(hStr) + 1) % 24;
  return `${String(h).padStart(2, "0")}:${mStr || "00"}`;
}

export function createDefaultSubscription(planId: SubscriptionPlanId = "starter_free_promo"): FacilitySubscription {
  const now = Date.now();
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const plan = SUBSCRIPTION_PLANS.find((p) => p.id === planId) || SUBSCRIPTION_PLANS[0];
  const isFree = plan.monthlyPriceTry === 0 || !DEFAULT_PAID_BILLING_ACTIVE;

  return {
    planId: plan.id,
    planName: plan.name,
    status: isFree ? "trial_free" : "active",
    monthlyPriceTry: plan.monthlyPriceTry,
    isFreePromo: isFree,
    currentPeriodStartMs: now,
    currentPeriodEndMs: now + thirtyDaysMs,
    autoRenew: true,
    paymentNote: isFree ? "İlk etap ücretsiz tanıtım dönemi" : "Aylık abonelik aktif",
  };
}

/**
 * Tesisin aktif/geçerli bir aboneliği olup olmadığını kontrol eder.
 * Sistem genelinde paidBillingActive kapalıysa tüm tesisler erişebilir.
 */
export function hasActiveFacilityAccess(
  facility: Facility,
  paidBillingActive: boolean
): { allowed: boolean; reason?: string } {
  if (facility.isActive === false) {
    return { allowed: false, reason: "Tesis şu an pasif durumda." };
  }

  if (!paidBillingActive) {
    return { allowed: true };
  }

  const sub = facility.subscription;
  if (!sub) {
    return { allowed: false, reason: "Abonelik kaydı bulunamadı." };
  }

  const now = Date.now();
  const statusOk = sub.status === "active" || sub.status === "trial_free";
  const periodOk = typeof sub.currentPeriodEndMs === "number" ? sub.currentPeriodEndMs > now : true;

  if (!statusOk || !periodOk) {
    return {
      allowed: false,
      reason: "Aylık abonelik süresi dolmuş veya ödeme bekleniyor.",
    };
  }

  return { allowed: true };
}

/**
 * Platform abonelik ayarını dinler (ilk etap ücretsiz -> aylık ücretli geçiş anahtarı).
 */
export function subscribeToBillingConfig(
  onChange: (cfg: PlatformBillingConfig) => void
): Unsubscribe {
  const ref = doc(db, "platformSettings", "billing");
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onChange({
          paidBillingActive: DEFAULT_PAID_BILLING_ACTIVE,
          promoBannerText: "İlk etap tüm tesis sahipleri için ücretsiz! İleride aylık abonelik sistemine geçilecektir.",
          defaultMonthlyPriceTry: 1490,
        });
        return;
      }
      const d = snap.data() as Partial<PlatformBillingConfig>;
      onChange({
        paidBillingActive: Boolean(d.paidBillingActive),
        promoBannerText:
          d.promoBannerText ||
          "İlk etap tüm tesis sahipleri için ücretsiz! İleride aylık abonelik sistemine geçilecektir.",
        defaultMonthlyPriceTry: typeof d.defaultMonthlyPriceTry === "number" ? d.defaultMonthlyPriceTry : 1490,
      });
    },
    () => {
      onChange({
        paidBillingActive: DEFAULT_PAID_BILLING_ACTIVE,
        promoBannerText: "İlk etap tüm tesis sahipleri için ücretsiz!",
        defaultMonthlyPriceTry: 1490,
      });
    }
  );
}

export async function updatePlatformBillingConfig(
  cfg: Pick<PlatformBillingConfig, "paidBillingActive" | "promoBannerText" | "defaultMonthlyPriceTry">
): Promise<void> {
  await setDoc(
    doc(db, "platformSettings", "billing"),
    {
      ...cfg,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

/**
 * Tesis sahibinin kendi abonelik planını seçmesini/yenilemesini sağlar.
 * Ücretli dönem aktifse ve ücretli plan seçildiyse, ödeme onayı bekleyen/aktif dönem başlatır.
 */
export async function selectFacilitySubscriptionPlan(params: {
  facilityId: string;
  planId: SubscriptionPlanId;
  paidBillingActive: boolean;
}): Promise<void> {
  const { facilityId, planId, paidBillingActive } = params;
  const plan = SUBSCRIPTION_PLANS.find((p) => p.id === planId) || SUBSCRIPTION_PLANS[0];
  const now = Date.now();
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

  const isFreeNow = !paidBillingActive || plan.monthlyPriceTry === 0;

  const subscription: FacilitySubscription = {
    planId: plan.id,
    planName: plan.name,
    status: isFreeNow ? "trial_free" : "active",
    monthlyPriceTry: plan.monthlyPriceTry,
    isFreePromo: isFreeNow,
    currentPeriodStartMs: now,
    currentPeriodEndMs: now + thirtyDaysMs,
    autoRenew: true,
    paymentNote: isFreeNow
      ? paidBillingActive
        ? "Ücretsiz plan aktif"
        : "İlk etap ücretsiz kullanım dönemi"
      : `Aylık ${plan.monthlyPriceTry} TL abonelik tanımlandı`,
  };

  await updateDoc(doc(db, "facilities", facilityId), {
    subscription,
    updatedAt: serverTimestamp(),
  });
}

/**
 * Süper admin tarafından tesisin abonelik durumunu veya süresini manuel güncelleme.
 */
export async function adminSetFacilitySubscription(params: {
  facilityId: string;
  status: SubscriptionStatus;
  planId: SubscriptionPlanId;
  monthlyPriceTry: number;
  extraDays?: number;
  paymentNote?: string;
}): Promise<void> {
  const { facilityId, status, planId, monthlyPriceTry, extraDays = 30, paymentNote } = params;
  const plan = SUBSCRIPTION_PLANS.find((p) => p.id === planId) || SUBSCRIPTION_PLANS[1];
  const now = Date.now();
  const durationMs = Math.max(1, extraDays) * 24 * 60 * 60 * 1000;

  const subscription: FacilitySubscription = {
    planId: plan.id,
    planName: plan.name,
    status,
    monthlyPriceTry,
    isFreePromo: monthlyPriceTry === 0 || status === "trial_free",
    currentPeriodStartMs: now,
    currentPeriodEndMs: now + durationMs,
    autoRenew: status === "active" || status === "trial_free",
    paymentNote: paymentNote || "Yönetici tarafından güncellendi",
  };

  await updateDoc(doc(db, "facilities", facilityId), {
    subscription,
    updatedAt: serverTimestamp(),
  });
}

/**
 * Halısaha sahibinin üye olarak kendi tesisini sisteme kaydetmesi.
 */
export async function registerOwnerFacility(params: {
  owner: { uid: string; displayName: string; email?: string | null };
  name: string;
  city: string;
  district: string;
  phone?: string;
  notes?: string;
  operatingHours: string[];
  fields: FacilityField[];
  selectedPlanId?: SubscriptionPlanId;
  paidBillingActive?: boolean;
}): Promise<string> {
  const {
    owner,
    name,
    city,
    district,
    phone,
    notes,
    operatingHours,
    fields,
    selectedPlanId = "starter_free_promo",
    paidBillingActive = DEFAULT_PAID_BILLING_ACTIVE,
  } = params;

  const subscription = createDefaultSubscription(
    paidBillingActive && selectedPlanId === "starter_free_promo"
      ? "standard_monthly"
      : selectedPlanId
  );

  // Kullanıcı dokümanına da işletmeci rolü bilgisini yazalım (mevcut rolü "admin" ise bozmayalım)
  const userRef = doc(db, "users", owner.uid);
  const userSnap = await getDoc(userRef);
  const existingRole = userSnap.exists() ? userSnap.data()?.role : undefined;

  await setDoc(
    userRef,
    {
      uid: owner.uid,
      displayName: owner.displayName,
      email: owner.email || null,
      role: existingRole === "admin" ? "admin" : existingRole || "facility_owner",
      isFacilityOwner: true,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  const facilityRef = await addDoc(collection(db, "facilities"), {
    name: name.trim(),
    city: city.trim(),
    district: district.trim(),
    phone: phone?.trim() || "",
    managerUid: owner.uid,
    managerName: owner.displayName,
    managerEmail: owner.email || null,
    notes: notes?.trim() || "",
    operatingHours,
    fields,
    isActive: true,
    subscription,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  return facilityRef.id;
}

/**
 * Tesis sahibinin kendi tesis bilgilerini, sahalarını ve çalışma saatlerini güncellemesi.
 */
export async function updateFacilityByOwner(params: {
  facilityId: string;
  name: string;
  city: string;
  district: string;
  phone?: string;
  notes?: string;
  operatingHours: string[];
  fields: FacilityField[];
}): Promise<void> {
  const { facilityId, name, city, district, phone, notes, operatingHours, fields } = params;
  await updateDoc(doc(db, "facilities", facilityId), {
    name: name.trim(),
    city: city.trim(),
    district: district.trim(),
    phone: phone?.trim() || "",
    notes: notes?.trim() || "",
    operatingHours,
    fields,
    updatedAt: serverTimestamp(),
  });
}

/**
 * Seçili tesis, saha ve tarih için tüm slotları anlık dinler.
 */
export function subscribeToDaySlots(
  facility: Facility,
  field: FacilityField,
  date: string,
  onChange: (slots: SlotState[]) => void
): Unsubscribe {
  const q = query(
    collection(db, "slotStates"),
    where("facilityId", "==", facility.id),
    where("fieldId", "==", field.id),
    where("date", "==", date)
  );

  return onSnapshot(q, (snap) => {
    const existingMap = new Map<string, SlotState>();
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Omit<SlotState, "id">;
      existingMap.set(docSnap.id, {
        id: docSnap.id,
        ...data,
        queue: Array.isArray(data.queue) ? data.queue : [],
      });
    });

    const merged: SlotState[] = facility.operatingHours.map((startTime) => {
      const id = buildSlotDocId(facility.id, field.id, date, startTime);
      const found = existingMap.get(id);
      if (found) return found;

      return {
        id,
        facilityId: facility.id,
        facilityName: facility.name,
        fieldId: field.id,
        fieldName: field.name,
        date,
        startTime,
        endTime: addOneHour(startTime),
        price: field.defaultPrice,
        status: "available",
        closeReason: null,
        heldByUid: null,
        heldByName: null,
        holdStartedAtMs: null,
        holdExpiresAtMs: null,
        queue: [],
        bookedByUid: null,
        bookingId: null,
      };
    });

    onChange(merged);
  });
}

function createInitialSlotPayload(
  facility: Facility,
  field: FacilityField,
  date: string,
  startTime: string
): Omit<SlotState, "id"> {
  return {
    facilityId: facility.id,
    facilityName: facility.name,
    fieldId: field.id,
    fieldName: field.name,
    date,
    startTime,
    endTime: addOneHour(startTime),
    price: field.defaultPrice,
    status: "available",
    closeReason: null,
    heldByUid: null,
    heldByName: null,
    holdStartedAtMs: null,
    holdExpiresAtMs: null,
    queue: [],
    bookedByUid: null,
    bookingId: null,
  };
}

/**
 * Müsait bir saati (veya süresi dolmuş kilidi) 4 dakikalığına mevcut kullanıcıya kilitler.
 */
export async function claimSlotHold(params: {
  facility: Facility;
  field: FacilityField;
  date: string;
  startTime: string;
  user: { uid: string; displayName: string };
}): Promise<{ outcome: "held" | "queued" | "unavailable" | "closed"; queuePosition?: number }> {
  const { facility, field, date, startTime, user } = params;
  const slotId = buildSlotDocId(facility.id, field.id, date, startTime);
  const slotRef = doc(db, "slotStates", slotId);

  return runTransaction(db, async (tx) => {
    const now = Date.now();
    const snap = await tx.get(slotRef);
    const current: Omit<SlotState, "id"> = snap.exists()
      ? {
          ...createInitialSlotPayload(facility, field, date, startTime),
          ...(snap.data() as Omit<SlotState, "id">),
          queue: Array.isArray(snap.data()?.queue) ? snap.data()!.queue : [],
        }
      : createInitialSlotPayload(facility, field, date, startTime);

    if (current.status === "closed") {
      return { outcome: "closed" };
    }

    if (current.status === "booked") {
      return { outcome: "unavailable" };
    }

    const isHoldActive =
      current.status === "held" &&
      typeof current.holdExpiresAtMs === "number" &&
      current.holdExpiresAtMs > now;

    if (isHoldActive && current.heldByUid === user.uid) {
      return { outcome: "held" };
    }

    if (isHoldActive || current.queue.length > 0) {
      const alreadyInQueue = current.queue.some((q) => q.uid === user.uid);
      const nextQueue = alreadyInQueue
        ? current.queue
        : [...current.queue, { uid: user.uid, displayName: user.displayName, joinedAtMs: now }];

      tx.set(
        slotRef,
        {
          ...current,
          queue: nextQueue,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      const pos = nextQueue.findIndex((q) => q.uid === user.uid) + 1;
      return { outcome: "queued", queuePosition: pos };
    }

    tx.set(
      slotRef,
      {
        ...current,
        status: "held",
        heldByUid: user.uid,
        heldByName: user.displayName,
        holdStartedAtMs: now,
        holdExpiresAtMs: now + HOLD_DURATION_MS,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    return { outcome: "held" };
  });
}

/**
 * 4 dakikalık kilit süresi dolduğunda kilidi düşürür; sıradaki ilk kullanıcıya devreder.
 */
export async function processExpiredHoldOrTransfer(slotId: string): Promise<void> {
  const slotRef = doc(db, "slotStates", slotId);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(slotRef);
    if (!snap.exists()) return;

    const current = snap.data() as Omit<SlotState, "id">;
    const now = Date.now();
    const expired =
      current.status === "held" &&
      typeof current.holdExpiresAtMs === "number" &&
      current.holdExpiresAtMs <= now;

    if (!expired) return;

    const queue = Array.isArray(current.queue) ? [...current.queue] : [];

    if (queue.length > 0) {
      const [nextUser, ...restQueue] = queue;
      tx.update(slotRef, {
        status: "held",
        heldByUid: nextUser.uid,
        heldByName: nextUser.displayName,
        holdStartedAtMs: now,
        holdExpiresAtMs: now + HOLD_DURATION_MS,
        queue: restQueue,
        updatedAt: serverTimestamp(),
      });
    } else {
      tx.update(slotRef, {
        status: "available",
        heldByUid: null,
        heldByName: null,
        holdStartedAtMs: null,
        holdExpiresAtMs: null,
        updatedAt: serverTimestamp(),
      });
    }
  });
}

/**
 * Kullanıcı kendi 4 dakikalık kilidini bırakırsa sıradaki kişiye anında devreder.
 */
export async function releaseMyHold(slotId: string, uid: string): Promise<void> {
  const slotRef = doc(db, "slotStates", slotId);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(slotRef);
    if (!snap.exists()) return;

    const current = snap.data() as Omit<SlotState, "id">;
    if (current.status !== "held" || current.heldByUid !== uid) return;

    const now = Date.now();
    const queue = Array.isArray(current.queue) ? [...current.queue] : [];

    if (queue.length > 0) {
      const [nextUser, ...restQueue] = queue;
      tx.update(slotRef, {
        status: "held",
        heldByUid: nextUser.uid,
        heldByName: nextUser.displayName,
        holdStartedAtMs: now,
        holdExpiresAtMs: now + HOLD_DURATION_MS,
        queue: restQueue,
        updatedAt: serverTimestamp(),
      });
    } else {
      tx.update(slotRef, {
        status: "available",
        heldByUid: null,
        heldByName: null,
        holdStartedAtMs: null,
        holdExpiresAtMs: null,
        updatedAt: serverTimestamp(),
      });
    }
  });
}

/**
 * Kullanıcının bekleme sırasından çıkmasını sağlar.
 */
export async function leaveSlotQueue(slotId: string, uid: string): Promise<void> {
  const slotRef = doc(db, "slotStates", slotId);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(slotRef);
    if (!snap.exists()) return;

    const current = snap.data() as Omit<SlotState, "id">;
    const queue = Array.isArray(current.queue) ? current.queue : [];
    const filtered = queue.filter((item) => item.uid !== uid);

    tx.update(slotRef, {
      queue: filtered,
      updatedAt: serverTimestamp(),
    });
  });
}

/**
 * Aktif 4 dakikalık kilidi elinde tutan kullanıcı için randevuyu kesinleştirir.
 */
export async function confirmSlotBooking(params: {
  slotId: string;
  user: { uid: string; displayName: string; email?: string | null };
}): Promise<{ ok: boolean; bookingId?: string; reason?: string }> {
  const { slotId, user } = params;
  const slotRef = doc(db, "slotStates", slotId);
  const bookingRef = doc(collection(db, "bookings"));

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(slotRef);
      if (!snap.exists()) {
        throw new Error("SLOT_NOT_FOUND");
      }

      const current = snap.data() as Omit<SlotState, "id">;
      const now = Date.now();

      if (current.status === "closed") {
        throw new Error("SLOT_CLOSED");
      }

      if (current.status === "booked") {
        throw new Error("ALREADY_BOOKED");
      }

      const validHold =
        current.status === "held" &&
        current.heldByUid === user.uid &&
        typeof current.holdExpiresAtMs === "number" &&
        current.holdExpiresAtMs > now;

      if (!validHold) {
        throw new Error("HOLD_EXPIRED_OR_NOT_OWNER");
      }

      tx.set(bookingRef, {
        slotId,
        facilityId: current.facilityId,
        facilityName: current.facilityName,
        fieldId: current.fieldId,
        fieldName: current.fieldName,
        date: current.date,
        startTime: current.startTime,
        endTime: current.endTime,
        price: current.price,
        userUid: user.uid,
        userName: user.displayName,
        userEmail: user.email || null,
        status: "confirmed",
        cancelReason: null,
        linkedRoomId: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(slotRef, {
        status: "booked",
        bookedByUid: user.uid,
        bookingId: bookingRef.id,
        heldByUid: null,
        heldByName: null,
        holdStartedAtMs: null,
        holdExpiresAtMs: null,
        queue: [],
        updatedAt: serverTimestamp(),
      });
    });

    return { ok: true, bookingId: bookingRef.id };
  } catch (err) {
    const code = err instanceof Error ? err.message : "UNKNOWN_ERROR";
    return { ok: false, reason: code };
  }
}

/**
 * İşletmeci tarafından saat dilimini açma/kapama veya ücret güncelleme.
 */
export async function managerUpdateSlot(params: {
  facility: Facility;
  field: FacilityField;
  date: string;
  startTime: string;
  status: "available" | "closed";
  price?: number;
  closeReason?: string;
}): Promise<void> {
  const { facility, field, date, startTime, status, price, closeReason } = params;
  const slotId = buildSlotDocId(facility.id, field.id, date, startTime);
  const slotRef = doc(db, "slotStates", slotId);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(slotRef);
    const base = snap.exists()
      ? {
          ...createInitialSlotPayload(facility, field, date, startTime),
          ...(snap.data() as Omit<SlotState, "id">),
        }
      : createInitialSlotPayload(facility, field, date, startTime);

    const nextPrice = typeof price === "number" && price > 0 ? price : base.price;

    if (status === "closed") {
      tx.set(
        slotRef,
        {
          ...base,
          price: nextPrice,
          status: "closed",
          closeReason: closeReason?.trim() || "İşletme tarafından kapatıldı",
          heldByUid: null,
          heldByName: null,
          holdStartedAtMs: null,
          holdExpiresAtMs: null,
          queue: [],
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } else {
      const keepBooked = base.status === "booked";
      tx.set(
        slotRef,
        {
          ...base,
          price: nextPrice,
          status: keepBooked ? "booked" : "available",
          closeReason: null,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  });
}

/**
 * Tesis sahibinin kendi tesisine ait randevuları getirmesi.
 */
export async function fetchFacilityBookings(facilityId: string): Promise<BookingRecord[]> {
  const q = query(collection(db, "bookings"), where("facilityId", "==", facilityId));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as BookingRecord) }));
}

/**
 * Tesis sahibinin randevuyu iptal etmesi ve ilgili slotu tekrar boşa çıkarması.
 */
export async function cancelBookingByFacility(params: {
  bookingId: string;
  slotId: string;
  reason?: string;
}): Promise<void> {
  const { bookingId, slotId, reason } = params;
  const bookingRef = doc(db, "bookings", bookingId);
  const slotRef = doc(db, "slotStates", slotId);

  await runTransaction(db, async (tx) => {
    const bSnap = await tx.get(bookingRef);
    if (!bSnap.exists()) return;

    tx.update(bookingRef, {
      status: "cancelled_by_facility",
      cancelReason: reason?.trim() || "Tesis tarafından iptal edildi",
      updatedAt: serverTimestamp(),
    });

    const sSnap = await tx.get(slotRef);
    if (sSnap.exists() && sSnap.data()?.bookingId === bookingId) {
      tx.update(slotRef, {
        status: "available",
        bookedByUid: null,
        bookingId: null,
        heldByUid: null,
        heldByName: null,
        holdStartedAtMs: null,
        holdExpiresAtMs: null,
        updatedAt: serverTimestamp(),
      });
    }
  });
}

/**
 * Kullanıcının kendi onaylanmış randevularını getirir.
 */
export async function fetchUserBookings(userUid: string): Promise<BookingRecord[]> {
  const q = query(collection(db, "bookings"), where("userUid", "==", userUid));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as BookingRecord) }));
}

/**
 * Tek bir randevunun detayını getirir (Maç Odası formunu otomatik doldurmak için).
 */
export async function getBookingById(bookingId: string): Promise<BookingRecord | null> {
  const snap = await getDoc(doc(db, "bookings", bookingId));
  if (!snap.exists()) return null;
  return { id: snap.id, ...(snap.data() as BookingRecord) };
}

/**
 * İlk testler için örnek bir tesis oluşturma yardımcısı.
 */
export async function seedSampleFacility(
  facilityId = "ataturk-spor-kompleksi",
  managerUid?: string | null
): Promise<void> {
  await setDoc(
    doc(db, "facilities", facilityId),
    {
      name: "Atatürk Spor Kompleksi",
      city: "İstanbul - Avrupa Yakası",
      district: "Çatalca",
      phone: "0530 000 00 00",
      managerUid: managerUid || null,
      managerName: null,
      managerEmail: null,
      notes: "Krampon yasak, maçtan 15 dk önce sahada olun.",
      operatingHours: ["18:00", "19:00", "20:00", "21:00", "22:00", "23:00"],
      fields: [
        { id: "saha-1", name: "Saha 1 (7v7)", capacity: 14, defaultPrice: 4200 },
        { id: "saha-2", name: "Saha 2 (7v7)", capacity: 14, defaultPrice: 4200 },
      ],
      isActive: true,
      subscription: createDefaultSubscription("starter_free_promo"),
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    },
    { merge: true }
  );
}

export async function createFacilityDocument(data: Omit<Facility, "id">): Promise<string> {
  const ref = await addDoc(collection(db, "facilities"), {
    ...data,
    isActive: data.isActive ?? true,
    subscription: data.subscription || createDefaultSubscription("starter_free_promo"),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}
