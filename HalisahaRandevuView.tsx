import React, { useEffect, useMemo, useState } from "react";
import {
  claimSlotHold,
  confirmSlotBooking,
  fetchUserBookings,
  leaveSlotQueue,
  managerUpdateSlot,
  processExpiredHoldOrTransfer,
  releaseMyHold,
  seedSampleFacility,
  subscribeToDaySlots,
  type BookingRecord,
  type Facility,
  type FacilityField,
  type SlotState,
} from "./bookingService";

export interface HalisahaUser {
  uid: string;
  displayName?: string | null;
  email?: string | null;
  emailVerified?: boolean;
}

export interface RoomPrefillPayload {
  facilityName: string;
  city: string;
  district: string;
  date: string;
  startTime: string;
  endTime: string;
  price: number;
  capacity: number;
  bookingId?: string;
}

interface HalisahaRandevuViewProps {
  currentUser: HalisahaUser | null;
  facilities: Facility[];
  adminEmails?: string[];
  onOpenCreateRoomWithBooking?: (prefill: RoomPrefillPayload) => void;
  onRequireAuth?: () => void;
}

function getTodayDateInput(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatRemaining(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export const HalisahaRandevuView: React.FC<HalisahaRandevuViewProps> = ({
  currentUser,
  facilities,
  adminEmails = ["drappe34@gmail.com"],
  onOpenCreateRoomWithBooking,
  onRequireAuth,
}) => {
  const [selectedFacilityId, setSelectedFacilityId] = useState<string>(
    facilities[0]?.id || ""
  );
  const [selectedFieldId, setSelectedFieldId] = useState<string>(
    facilities[0]?.fields?.[0]?.id || ""
  );
  const [selectedDate, setSelectedDate] = useState<string>(getTodayDateInput());
  const [slots, setSlots] = useState<SlotState[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [busySlotId, setBusySlotId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "warn" | "err"; text: string } | null>(
    null
  );

  // İşletmeci görünümü state'leri
  const [mode, setMode] = useState<"player" | "manager">("player");
  const [closeReasons, setCloseReasons] = useState<Record<string, string>>({});
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});

  // Kullanıcının onaylı randevuları
  const [myBookings, setMyBookings] = useState<BookingRecord[]>([]);

  useEffect(() => {
    if (!selectedFacilityId && facilities.length > 0) {
      setSelectedFacilityId(facilities[0].id);
    }
  }, [facilities, selectedFacilityId]);

  const selectedFacility: Facility | undefined = useMemo(
    () => facilities.find((f) => f.id === selectedFacilityId) || facilities[0],
    [facilities, selectedFacilityId]
  );

  useEffect(() => {
    if (!selectedFacility) return;
    const hasField = selectedFacility.fields.some((fld) => fld.id === selectedFieldId);
    if (!hasField && selectedFacility.fields[0]) {
      setSelectedFieldId(selectedFacility.fields[0].id);
    }
  }, [selectedFacility, selectedFieldId]);

  const selectedField: FacilityField | undefined = useMemo(() => {
    if (!selectedFacility) return undefined;
    return (
      selectedFacility.fields.find((fld) => fld.id === selectedFieldId) ||
      selectedFacility.fields[0]
    );
  }, [selectedFacility, selectedFieldId]);

  const isAdmin = Boolean(
    currentUser?.email &&
      adminEmails.map((e) => e.toLowerCase()).includes(currentUser.email.toLowerCase())
  );

  const isFacilityManager = Boolean(
    currentUser &&
      selectedFacility &&
      (isAdmin || (selectedFacility.managerUid && selectedFacility.managerUid === currentUser.uid))
  );

  // 1 saniyelik geri sayım sayacı
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Seçili tesis + saha + tarih için slotları canlı dinle
  useEffect(() => {
    if (!selectedFacility || !selectedField || !selectedDate) {
      setSlots([]);
      return;
    }
    const unsub = subscribeToDaySlots(selectedFacility, selectedField, selectedDate, (nextSlots) => {
      setSlots(nextSlots);
    });
    return () => unsub();
  }, [selectedFacility, selectedField, selectedDate]);

  // Kullanıcının randevularını yükle
  useEffect(() => {
    if (!currentUser?.uid) {
      setMyBookings([]);
      return;
    }
    fetchUserBookings(currentUser.uid)
      .then(setMyBookings)
      .catch(() => setMyBookings([]));
  }, [currentUser?.uid, slots]);

  // 4 dakikalık kilit süresi dolduğunda sıradaki ilk kişiye devret
  useEffect(() => {
    slots.forEach((slot) => {
      const expired =
        slot.status === "held" &&
        typeof slot.holdExpiresAtMs === "number" &&
        slot.holdExpiresAtMs <= nowMs;

      if (expired) {
        processExpiredHoldOrTransfer(slot.id).catch(() => {
          // İstemci yarışında göz ardı edilebilir
        });
      }
    });
  }, [slots, nowMs]);

  const displayName =
    currentUser?.displayName?.trim() ||
    currentUser?.email?.split("@")[0] ||
    "Oyuncu";

  const ensureAuth = (): boolean => {
    if (!currentUser) {
      setFeedback({ type: "warn", text: "Randevu veya sıra işlemi için önce giriş yapmalısınız." });
      onRequireAuth?.();
      return false;
    }
    return true;
  };

  const handleClaimHold = async (slot: SlotState) => {
    if (!ensureAuth() || !selectedFacility || !selectedField || !currentUser) return;
    setBusySlotId(slot.id);
    setFeedback(null);
    try {
      const res = await claimSlotHold({
        facility: selectedFacility,
        field: selectedField,
        date: selectedDate,
        startTime: slot.startTime,
        user: { uid: currentUser.uid, displayName },
      });

      if (res.outcome === "held") {
        setFeedback({
          type: "ok",
          text: `${slot.startTime} - ${slot.endTime} saati 4 dakikalığına size kilitlendi. Süre dolmadan onaylayın.`,
        });
      } else if (res.outcome === "queued") {
        setFeedback({
          type: "warn",
          text: `Şu anda sıradasınız (${res.queuePosition || 1}. sıra). Kilit süresi dolduğunda hak size geçecek.`,
        });
      } else if (res.outcome === "closed") {
        setFeedback({ type: "err", text: "Bu saat dilimi işletme tarafından kapatılmış." });
      } else {
        setFeedback({ type: "err", text: "Bu saat dilimi için randevu alınmış." });
      }
    } finally {
      setBusySlotId(null);
    }
  };

  const handleConfirm = async (slot: SlotState) => {
    if (!ensureAuth() || !currentUser) return;
    setBusySlotId(slot.id);
    setFeedback(null);
    try {
      const res = await confirmSlotBooking({
        slotId: slot.id,
        user: {
          uid: currentUser.uid,
          displayName,
          email: currentUser.email,
        },
      });

      if (res.ok) {
        setFeedback({
          type: "ok",
          text: `${slot.date} / ${slot.startTime} - ${slot.endTime} randevunuz onaylandı!`,
        });
      } else {
        setFeedback({
          type: "err",
          text: "4 dakikalık kilit süreniz dolmuş veya slot durumu değişmiş olabilir. Tekrar deneyin.",
        });
      }
    } finally {
      setBusySlotId(null);
    }
  };

  const handleReleaseHold = async (slot: SlotState) => {
    if (!currentUser) return;
    setBusySlotId(slot.id);
    try {
      await releaseMyHold(slot.id, currentUser.uid);
      setFeedback({ type: "warn", text: "4 dakikalık kilidiniz bırakıldı; varsa sıradaki kişiye aktarıldı." });
    } finally {
      setBusySlotId(null);
    }
  };

  const handleLeaveQueue = async (slot: SlotState) => {
    if (!currentUser) return;
    setBusySlotId(slot.id);
    try {
      await leaveSlotQueue(slot.id, currentUser.uid);
      setFeedback({ type: "warn", text: "Bekleme sırasından ayrıldınız." });
    } finally {
      setBusySlotId(null);
    }
  };

  const handleManagerToggleSlot = async (slot: SlotState, nextStatus: "available" | "closed") => {
    if (!selectedFacility || !selectedField) return;
    setBusySlotId(slot.id);
    setFeedback(null);
    try {
      const parsedPrice = Number(priceDrafts[slot.id] ?? slot.price);
      await managerUpdateSlot({
        facility: selectedFacility,
        field: selectedField,
        date: selectedDate,
        startTime: slot.startTime,
        status: nextStatus,
        price: Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : slot.price,
        closeReason: closeReasons[slot.id],
      });
      setFeedback({
        type: "ok",
        text: `${slot.startTime} - ${slot.endTime} saati ${
          nextStatus === "closed" ? "kapalı" : "açık"
        } olarak güncellendi.`,
      });
    } finally {
      setBusySlotId(null);
    }
  };

  const handleOpenRoomFromBooking = (b: BookingRecord) => {
    if (!onOpenCreateRoomWithBooking) return;
    onOpenCreateRoomWithBooking({
      facilityName: b.facilityName,
      city: selectedFacility?.city || "İstanbul - Avrupa Yakası",
      district: selectedFacility?.district || "Çatalca",
      date: b.date,
      startTime: b.startTime,
      endTime: b.endTime,
      price: b.price,
      capacity: selectedField?.capacity || 14,
      bookingId: b.id,
    });
  };

  return (
    <div className="space-y-6 text-white">
      {/* Üst Başlık ve Mod Seçimi */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/20 bg-[#101815] p-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
            4 Dakika Kilit &amp; Sıra Sistemi
          </p>
          <h2 className="mt-1 text-xl font-bold">Halısaha Randevu Merkezi</h2>
          <p className="mt-1 text-sm text-zinc-400">
            Saat seçtiğinizde 4 dakika kilitlenir; başkası kilitliyse sıraya girip süre dolduğunda devralabilirsiniz.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMode("player")}
            className={`rounded-xl px-4 py-2 text-sm font-medium transition ${
              mode === "player"
                ? "bg-emerald-500 text-zinc-950 font-semibold"
                : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
            }`}
          >
            Oyuncu Ekranı
          </button>

          {isFacilityManager && (
            <button
              type="button"
              onClick={() => setMode("manager")}
              className={`rounded-xl px-4 py-2 text-sm font-medium transition ${
                mode === "manager"
                  ? "bg-amber-400 text-zinc-950 font-semibold"
                  : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              İşletmeci Paneli
            </button>
          )}

          {isAdmin && facilities.length === 0 && (
            <button
              type="button"
              onClick={() => seedSampleFacility()}
              className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
            >
              Örnek Tesis Ekle
            </button>
          )}
        </div>
      </div>

      {/* Bilgilendirme / Uyarı Bandı */}
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.type === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
              : feedback.type === "warn"
              ? "border-amber-400/40 bg-amber-400/10 text-amber-200"
              : "border-rose-500/40 bg-rose-500/10 text-rose-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Tesis, Saha ve Tarih Seçiciler */}
      {selectedFacility && selectedField ? (
        <div className="grid grid-cols-1 gap-4 rounded-2xl border border-white/10 bg-[#111614] p-4 md:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs text-zinc-400">Anlaşmalı Tesis</label>
            <select
              value={selectedFacility.id}
              onChange={(e) => setSelectedFacilityId(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
            >
              {facilities.map((fac) => (
                <option key={fac.id} value={fac.id}>
                  {fac.name} ({fac.district})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs text-zinc-400">Saha</label>
            <select
              value={selectedField.id}
              onChange={(e) => setSelectedFieldId(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
            >
              {selectedFacility.fields.map((fld) => (
                <option key={fld.id} value={fld.id}>
                  {fld.name} — {fld.defaultPrice} TL
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs text-zinc-400">Tarih</label>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
            />
          </div>

          {selectedFacility.notes && (
            <div className="md:col-span-3 rounded-xl bg-white/[0.03] px-3.5 py-2 text-xs text-zinc-300">
              <span className="font-semibold text-emerald-400">Saha Notu: </span>
              {selectedFacility.notes}
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-white/10 bg-[#111614] p-6 text-center text-sm text-zinc-400">
          Henüz tanımlı anlaşmalı tesis bulunmuyor.
        </div>
      )}

      {/* OYUNCU EKRANI: SAAT SLOTLARI */}
      {mode === "player" && selectedFacility && selectedField && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {slots.map((slot) => {
            const isHoldActive =
              slot.status === "held" &&
              typeof slot.holdExpiresAtMs === "number" &&
              slot.holdExpiresAtMs > nowMs;

            const remainingMs =
              isHoldActive && typeof slot.holdExpiresAtMs === "number"
                ? slot.holdExpiresAtMs - nowMs
                : 0;

            const heldByMe = Boolean(
              isHoldActive && currentUser && slot.heldByUid === currentUser.uid
            );

            const myQueueIndex = currentUser
              ? slot.queue.findIndex((q) => q.uid === currentUser.uid)
              : -1;
            const amInQueue = myQueueIndex !== -1;

            const isBusy = busySlotId === slot.id;

            return (
              <div
                key={slot.id}
                className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
                  heldByMe
                    ? "border-emerald-400 bg-emerald-500/10"
                    : amInQueue
                    ? "border-amber-400/70 bg-amber-400/10"
                    : slot.status === "closed" || slot.status === "booked"
                    ? "border-white/10 bg-zinc-900/60 opacity-80"
                    : "border-white/10 bg-[#121916] hover:border-emerald-500/40"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-base font-bold">
                      {slot.startTime} - {slot.endTime}
                    </span>
                    <span className="rounded-lg bg-white/5 px-2.5 py-1 text-xs font-semibold text-emerald-300">
                      {slot.price} TL
                    </span>
                  </div>

                  {/* Durum Açıklamaları */}
                  {slot.status === "closed" && (
                    <p className="mt-3 text-xs font-medium text-rose-400">
                      Kapalı • {slot.closeReason || "İşletme tarafından kapatıldı"}
                    </p>
                  )}

                  {slot.status === "booked" && (
                    <p className="mt-3 text-xs font-medium text-zinc-400">
                      Bu saat dilimi için randevu alındı.
                    </p>
                  )}

                  {heldByMe && (
                    <div className="mt-3 rounded-xl bg-emerald-500/15 p-3">
                      <p className="text-xs font-semibold text-emerald-300">
                        Süre Dolmadan Onaylayın: {formatRemaining(remainingMs)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-zinc-300">
                        4 dakikalık kilit sizde. Süre biterse sıradaki kişiye geçer.
                      </p>
                    </div>
                  )}

                  {isHoldActive && !heldByMe && (
                    <div className="mt-3 rounded-xl bg-white/[0.04] p-3">
                      <p className="text-xs font-medium text-amber-300">
                        Şu an kilitli ({formatRemaining(remainingMs)} kaldı)
                      </p>
                      <p className="mt-1 text-xs text-zinc-300">
                        Sırada bekleyen kişi: <strong>{slot.queue.length}</strong>
                      </p>
                      {amInQueue && (
                        <p className="mt-1.5 text-xs font-semibold text-amber-200">
                          Şu anda sıradasınız ({myQueueIndex + 1}. sırada)
                        </p>
                      )}
                    </div>
                  )}

                  {!isHoldActive &&
                    slot.status !== "closed" &&
                    slot.status !== "booked" && (
                      <p className="mt-3 text-xs text-emerald-400">
                        Müsait — Tıkladığınızda 4 dakikalık kilit başlar.
                      </p>
                    )}
                </div>

                {/* Aksiyon Butonları */}
                <div className="mt-4 flex flex-wrap gap-2">
                  {heldByMe && (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleConfirm(slot)}
                        className="flex-1 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                      >
                        {isBusy ? "İşleniyor..." : "Randevuyu Onayla"}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleReleaseHold(slot)}
                        className="rounded-xl border border-white/15 bg-zinc-900 px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
                      >
                        Bırak
                      </button>
                    </>
                  )}

                  {!heldByMe && isHoldActive && !amInQueue && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleClaimHold(slot)}
                      className="w-full rounded-xl bg-amber-400 px-3 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-50"
                    >
                      {isBusy ? "Ekleniyor..." : "Sıraya Gir"}
                    </button>
                  )}

                  {!heldByMe && isHoldActive && amInQueue && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleLeaveQueue(slot)}
                      className="w-full rounded-xl border border-amber-400/40 bg-zinc-900 px-3 py-2 text-xs font-medium text-amber-200 hover:bg-zinc-800 disabled:opacity-50"
                    >
                      Sıradan Çık
                    </button>
                  )}

                  {!heldByMe &&
                    !isHoldActive &&
                    slot.status !== "closed" &&
                    slot.status !== "booked" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleClaimHold(slot)}
                        className="w-full rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                      >
                        {isBusy ? "Kilitleniyor..." : "4 Dk Kilitle & Randevu Al"}
                      </button>
                    )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* İŞLETMECİ PANELİ: SAAT AÇMA / KAPAMA VE ÜCRET */}
      {mode === "manager" && isFacilityManager && selectedFacility && selectedField && (
        <div className="space-y-3 rounded-2xl border border-amber-400/25 bg-[#121614] p-4">
          <h3 className="text-sm font-bold text-amber-300">
            İşletmeci Saat Yönetimi — {selectedFacility.name} / {selectedField.name}
          </h3>
          {slots.map((slot) => {
            const isBusy = busySlotId === slot.id;
            return (
              <div
                key={slot.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-zinc-950/80 p-3"
              >
                <div className="min-w-[140px]">
                  <div className="text-sm font-semibold">
                    {slot.startTime} - {slot.endTime}
                  </div>
                  <div className="text-xs text-zinc-400">
                    Durum: <strong>{slot.status}</strong> • Sırada: <strong>{slot.queue.length}</strong>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    placeholder="Ücret (TL)"
                    defaultValue={slot.price}
                    onChange={(e) =>
                      setPriceDrafts((prev) => ({ ...prev, [slot.id]: e.target.value }))
                    }
                    className="w-28 rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs text-white"
                  />
                  <input
                    type="text"
                    placeholder="Kapatma notu (opsiyonel)"
                    value={closeReasons[slot.id] ?? slot.closeReason ?? ""}
                    onChange={(e) =>
                      setCloseReasons((prev) => ({ ...prev, [slot.id]: e.target.value }))
                    }
                    className="w-44 rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleManagerToggleSlot(slot, "available")}
                    className="rounded-lg bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-50"
                  >
                    Saati Aç
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleManagerToggleSlot(slot, "closed")}
                    className="rounded-lg bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/30 disabled:opacity-50"
                  >
                    Saati Kapat
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ONAYLANMIŞ RANDEVULARIM */}
      {myBookings.length > 0 && (
        <div className="rounded-2xl border border-white/10 bg-[#111614] p-4">
          <h3 className="mb-3 text-sm font-bold text-white">Onaylanmış Randevularım</h3>
          <div className="space-y-2">
            {myBookings.map((b) => (
              <div
                key={b.id || b.slotId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/70 px-3.5 py-2.5 text-xs"
              >
                <div>
                  <span className="font-semibold text-emerald-300">{b.facilityName}</span> —{" "}
                  {b.fieldName} • <strong>{b.date}</strong> ({b.startTime} - {b.endTime}) •{" "}
                  <span>{b.price} TL</span>
                </div>
                {onOpenCreateRoomWithBooking && b.status === "confirmed" && (
                  <button
                    type="button"
                    onClick={() => handleOpenRoomFromBooking(b)}
                    className="rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-emerald-400"
                  >
                    Maç Odası Aç
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
