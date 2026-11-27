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
  where,
  type Unsubscribe,
} from "firebase/firestore";
// Kendi Firebase db örneğinizin yoluna göre güncelleyin:
import { db } from "../firebase";

export const HOLD_DURATION_MS = 4 * 60 * 1000; // 4 dakika

export type SlotStatus = "available" | "held" | "booked" | "closed";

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
  managerUid?: string | null;
  notes?: string;
  operatingHours: string[]; // ["18:00", "19:00", ...]
  fields: FacilityField[];
  isActive?: boolean;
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

/**
 * Seçili tesis, saha ve tarih için tüm slotları anlık dinler.
 * Henüz Firestore'da oluşturulmamış saatler için varsayılan "available" görünüm üretir.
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
 * Sıra doluysa ve kullanıcı sıradaki ilk kişi değilse sıraya girer.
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

    // Zaten bu kullanıcıda aktif kilit varsa süreyi sıfırlamadan devam et
    if (isHoldActive && current.heldByUid === user.uid) {
      return { outcome: "held" };
    }

    // Başkasında aktif kilit varsa ve sıra boş değilse kullanıcıyı sıraya ekle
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

    // Slot müsait veya süresi dolmuş ve sıra boş -> 4 dakikalık kilit aç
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
 * 4 dakikalık kilit süresi dolduğunda kilidi düşürür;
 * sıradaki ilk kullanıcı varsa 4 dakikalık yeni kilidi ona devreder.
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
        queue: [], // Randevu onaylandığı için bekleyen sıra kapanır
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
      // Kilit veya onaylı randevu yoksa "available" yap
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
 * İlk testler için örnek bir tesis oluşturma yardımcısı (isteğe bağlı).
 */
export async function seedSampleFacility(facilityId = "ataturk-spor-kompleksi"): Promise<void> {
  await setDoc(
    doc(db, "facilities", facilityId),
    {
      name: "Atatürk Spor Kompleksi",
      city: "İstanbul - Avrupa Yakası",
      district: "Çatalca",
      notes: "Krampon yasak, maçtan 15 dk önce sahada olun.",
      operatingHours: ["18:00", "19:00", "20:00", "21:00", "22:00", "23:00"],
      fields: [
        { id: "saha-1", name: "Saha 1 (7v7)", capacity: 14, defaultPrice: 4200 },
        { id: "saha-2", name: "Saha 2 (7v7)", capacity: 14, defaultPrice: 4200 },
      ],
      isActive: true,
      createdAt: Timestamp.now(),
    },
    { merge: true }
  );
}

export async function createFacilityDocument(data: Omit<Facility, "id">): Promise<string> {
  const ref = await addDoc(collection(db, "facilities"), {
    ...data,
    isActive: data.isActive ?? true,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}
