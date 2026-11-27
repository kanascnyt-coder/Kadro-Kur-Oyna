import React, { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "./src/firebase";
import {
  claimSlotHold,
  confirmSlotBooking,
  DEFAULT_PAID_BILLING_ACTIVE,
  fetchUserBookings,
  HOLD_DURATION_MS,
  leaveSlotQueue,
  processExpiredHoldOrTransfer,
  releaseMyHold,
  seedSampleFacility,
  subscribeToBillingConfig,
  subscribeToDaySlots,
  type BookingRecord,
  type Facility,
  type FacilityField,
  type PlatformBillingConfig,
  type SlotState,
} from "./bookingService";
import { FacilityOwnerPanel } from "./FacilityOwnerPanel";

export interface RoomPrefillPayload {
  bookingId: string;
  facilityId: string;
  facilityName: string;
  fieldId: string;
  fieldName: string;
  date: string;
  startTime: string;
  endTime: string;
  price: number;
}

export interface RandevuCurrentUser {
  uid: string;
  displayName?: string | null;
  email?: string | null;
  role?: string | null;
  isAdmin?: boolean;
}

interface HalisahaRandevuViewProps {
  currentUser: RandevuCurrentUser | null;
  onOpenAuthModal?: () => void;
  onCreateRoomFromBooking?: (payload: RoomPrefillPayload) => void;
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatRemainingMs(ms: number): string {
  const safe = Math.max(0, ms);
  const totalSec = Math.floor(safe / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

export const HalisahaRandevuView: React.FC<HalisahaRandevuViewProps> = ({
  currentUser,
  onOpenAuthModal,
  onCreateRoomFromBooking,
}) => {
  const [viewMode, setViewMode] = useState<"player" | "owner">("player");
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [loadingFacilities, setLoadingFacilities] = useState<boolean>(true);
  const [selectedFacilityId, setSelectedFacilityId] = useState<string>("");
  const [selectedFieldId, setSelectedFieldId] = useState<string>("");
  const [selectedDate, setSelectedDate] = useState<string>(todayISO());
  const [slots, setSlots] = useState<SlotState[]>([]);
  const [myBookings, setMyBookings] = useState<BookingRecord[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [busySlotId, setBusySlotId] = useState<string | null>(null);
  const [confirmingSlotId, setConfirmingSlotId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState<boolean>(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const [billingConfig, setBillingConfig] = useState<PlatformBillingConfig>({
    paidBillingActive: DEFAULT_PAID_BILLING_ACTIVE,
    promoBannerText:
      "İlk etap tüm tesis sahipleri için ücretsiz! İleride aylık abonelik sistemine geçilecektir.",
    defaultMonthlyPriceTry: 1490,
  });

  // 1 saniyelik geri sayım saati
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Platform abonelik ayarını anlık dinle
  useEffect(() => {
    const unsub = subscribeToBillingConfig(setBillingConfig);
    return () => unsub();
  }, []);

  // Aktif tesisleri Firestore'dan anlık dinle
  useEffect(() => {
    setLoadingFacilities(true);
    const q = query(collection(db, "facilities"), where("isActive", "==", true));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: Facility[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Facility, "id">),
        }));
        setFacilities(list);
        setLoadingFacilities(false);
      },
      (err) => {
        setStatusBanner(`Tesisler yüklenemedi: ${err.message}`);
        setLoadingFacilities(false);
      }
    );
    return () => unsub();
  }, []);

  const selectedFacility = useMemo(() => {
    if (facilities.length === 0) return null;
    return facilities.find((f) => f.id === selectedFacilityId) || facilities[0];
  }, [facilities, selectedFacilityId]);

  useEffect(() => {
    if (selectedFacility && selectedFacility.id !== selectedFacilityId) {
      setSelectedFacilityId(selectedFacility.id);
    }
  }, [selectedFacility, selectedFacilityId]);

  const selectedField: FacilityField | null = useMemo(() => {
    if (!selectedFacility || !Array.isArray(selectedFacility.fields) || selectedFacility.fields.length === 0) {
      return null;
    }
    return (
      selectedFacility.fields.find((fld) => fld.id === selectedFieldId) ||
      selectedFacility.fields[0]
    );
  }, [selectedFacility, selectedFieldId]);

  useEffect(() => {
    if (selectedField && selectedField.id !== selectedFieldId) {
      setSelectedFieldId(selectedField.id);
    }
  }, [selectedField, selectedFieldId]);

  // Seçili tesis, saha ve tarih için slotları canlı dinle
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

  // Süresi dolmuş 4 dakikalık kilitleri otomatik düşür / sıradakine devret
  useEffect(() => {
    slots.forEach((slot) => {
      if (
        slot.status === "held" &&
        typeof slot.holdExpiresAtMs === "number" &&
        slot.holdExpiresAtMs <= nowMs
      ) {
        processExpiredHoldOrTransfer(slot.id).catch(() => {});
      }
    });
  }, [slots, nowMs]);

  // Kullanıcının kendi randevularını getir
  const refreshMyBookings = async () => {
    if (!currentUser?.uid) {
      setMyBookings([]);
      return;
    }
    try {
      const list = await fetchUserBookings(currentUser.uid);
      list.sort((a, b) => `${b.date} ${b.startTime}`.localeCompare(`${a.date} ${a.startTime}`));
      setMyBookings(list);
    } catch {
      // Sessiz geç
    }
  };

  useEffect(() => {
    refreshMyBookings();
  }, [currentUser?.uid, slots]);

  const handleSeedSample = async () => {
    setSeeding(true);
    setStatusBanner(null);
    try {
      await seedSampleFacility("ataturk-spor-kompleksi", currentUser?.uid || null);
      setSelectedFacilityId("ataturk-spor-kompleksi");
      setSelectedFieldId("saha-1");
      setStatusBanner("Atatürk Spor Kompleksi örneği oluşturuldu. Müsait bir saati 4 dakikalığına kilitleyebilirsiniz.");
    } catch (err) {
      setStatusBanner(`Örnek tesis eklenemedi: ${err instanceof Error ? err.message : "Bilinmeyen hata"}`);
    } finally {
      setSeeding(false);
    }
  };

  const handleClaimOrQueue = async (slot: SlotState) => {
    if (!currentUser) {
      setStatusBanner("Saat kilitlemek veya sıraya girmek için önce giriş yapmalısınız.");
      onOpenAuthModal?.();
      return;
    }
    if (!selectedFacility || !selectedField) return;

    setBusySlotId(slot.id);
    setStatusBanner(null);
    try {
      const result = await claimSlotHold({
        facility: selectedFacility,
        field: selectedField,
        date: selectedDate,
        startTime: slot.startTime,
        user: {
          uid: currentUser.uid,
          displayName: currentUser.displayName || currentUser.email?.split("@")[0] || "Oyuncu",
        },
      });

      if (result.outcome === "held") {
        setStatusBanner(
          `${slot.startTime} saati 4 dakikalığına size kilitlendi! Süre dolmadan randevuyu onaylayın.`
        );
      } else if (result.outcome === "queued") {
        setStatusBanner(
          `Şu anda sıradasınız (${result.queuePosition}. sıra). Kilit süresi dolduğunda veya bırakıldığında sıra size gelir.`
        );
      } else if (result.outcome === "closed") {
        setStatusBanner("Bu saat dilimi işletme tarafından kapatılmıştır.");
      } else {
        setStatusBanner("Bu saat dilimi için randevu alınmış.");
      }
    } catch (err) {
      setStatusBanner(`İşlem başarısız: ${err instanceof Error ? err.message : "Bilinmeyen hata"}`);
    } finally {
      setBusySlotId(null);
    }
  };

  const handleConfirmBooking = async (slot: SlotState) => {
    if (!currentUser) return;
    setConfirmingSlotId(slot.id);
    setStatusBanner(null);
    try {
      const res = await confirmSlotBooking({
        slotId: slot.id,
        user: {
          uid: currentUser.uid,
          displayName: currentUser.displayName || currentUser.email?.split("@")[0] || "Oyuncu",
          email: currentUser.email,
        },
      });
      if (res.ok) {
        setStatusBanner(
          `${slot.date} ${slot.startTime}-${slot.endTime} randevunuz kesinleşti! Dilerseniz aşağıdan Maç Odası kurabilirsiniz.`
        );
        await refreshMyBookings();
      } else {
        const reasonMap: Record<string, string> = {
          HOLD_EXPIRED_OR_NOT_OWNER: "4 dakikalık kilit süreniz doldu veya kilit sizde değil.",
          ALREADY_BOOKED: "Bu saat az önce başkası tarafından onaylandı.",
          SLOT_CLOSED: "Bu saat kapatıldı.",
        };
        setStatusBanner(reasonMap[res.reason || ""] || "Randevu onaylanamadı.");
      }
    } finally {
      setConfirmingSlotId(null);
    }
  };

  const handleReleaseHold = async (slot: SlotState) => {
    if (!currentUser) return;
    await releaseMyHold(slot.id, currentUser.uid);
    setStatusBanner(`${slot.startTime} kilidiniz bırakıldı; varsa sıradaki kişiye devredildi.`);
  };

  const handleLeaveQueue = async (slot: SlotState) => {
    if (!currentUser) return;
    await leaveSlotQueue(slot.id, currentUser.uid);
    setStatusBanner(`${slot.startTime} bekleme sırasından ayrıldınız.`);
  };

  const handleOpenRoomFromBooking = (booking: BookingRecord) => {
    if (!booking.id || !onCreateRoomFromBooking) return;
    onCreateRoomFromBooking({
      bookingId: booking.id,
      facilityId: booking.facilityId,
      facilityName: booking.facilityName,
      fieldId: booking.fieldId,
      fieldName: booking.fieldName,
      date: booking.date,
      startTime: booking.startTime,
      endTime: booking.endTime,
      price: booking.price,
    });
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 text-slate-100">
      {/* Üst Başlık ve Görünüm Değiştirici */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-slate-900/85 p-5 shadow-lg">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
            4 DAKİKA KİLİT & SIRA SİSTEMİ
          </div>
          <h2 className="mt-1 text-2xl font-extrabold text-white">Halisaha Randevu Merkezi</h2>
          <p className="mt-1 text-sm text-slate-300">
            Saat seçtiğinizde {Math.round(HOLD_DURATION_MS / 60000)} dakika kilitlenir; başkası kilitliyse
            sıraya girip süre dolduğunda devralabilirsiniz.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode("player")}
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
              viewMode === "player"
                ? "bg-emerald-500 text-slate-950"
                : "bg-slate-800 text-slate-200 hover:bg-slate-700"
            }`}
          >
            Oyuncu Ekranı
          </button>
          <button
            type="button"
            onClick={() => setViewMode("owner")}
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
              viewMode === "owner"
                ? "bg-emerald-500 text-slate-950"
                : "bg-slate-800 text-slate-200 hover:bg-slate-700"
            }`}
          >
            Tesis Sahibi & Abonelik
          </button>
          {currentUser && (
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedSample}
              className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
            >
              {seeding ? "Ekleniyor..." : "Örnek Tesis Ekle"}
            </button>
          )}
        </div>
      </div>

      {statusBanner && (
        <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          {statusBanner}
        </div>
      )}

      {/* TESİS SAHİBİ & ABONELİK PANELİ */}
      {viewMode === "owner" && (
        <FacilityOwnerPanel
          currentUser={
            currentUser
              ? {
                  uid: currentUser.uid,
                  displayName: currentUser.displayName || currentUser.email?.split("@")[0] || "Kullanıcı",
                  email: currentUser.email,
                  role: currentUser.role,
                  isAdmin: currentUser.isAdmin,
                }
              : null
          }
          facilities={facilities}
          billingConfig={billingConfig}
          onOpenAuthModal={onOpenAuthModal}
        />
      )}

      {/* OYUNCU RANDEVU EKRANI */}
      {viewMode === "player" && (
        <div className="space-y-6">
          {loadingFacilities ? (
            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-6 text-center text-sm text-slate-300">
              Anlaşmalı tesisler yükleniyor...
            </div>
          ) : facilities.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-slate-900/75 p-6 text-center space-y-3">
              <p className="text-sm text-slate-300">Henüz tanımlı anlaşmalı tesis bulunmuyor.</p>
              {currentUser ? (
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    disabled={seeding}
                    onClick={handleSeedSample}
                    className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    {seeding ? "Ekleniyor..." : "Örnek Tesis Ekle (Atatürk Spor Kompleksi)"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("owner")}
                    className="rounded-xl bg-slate-800 px-4 py-2 text-sm font-semibold text-slate-100 hover:bg-slate-700"
                  >
                    Halısaha Sahibi Olarak Tesis Aç
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onOpenAuthModal}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Giriş Yap / Üye Ol
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Filtreler: Tesis, Saha, Tarih */}
              <div className="grid gap-4 rounded-2xl border border-white/10 bg-slate-900/80 p-4 md:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-400">Tesis Seçin</label>
                  <select
                    value={selectedFacility?.id || ""}
                    onChange={(e) => {
                      setSelectedFacilityId(e.target.value);
                      setSelectedFieldId("");
                    }}
                    className="mt-1.5 w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2.5 text-sm text-white"
                  >
                    {facilities.map((fac) => (
                      <option key={fac.id} value={fac.id}>
                        {fac.name} ({fac.district}/{fac.city})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-400">Saha Seçin</label>
                  <select
                    value={selectedField?.id || ""}
                    onChange={(e) => setSelectedFieldId(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2.5 text-sm text-white"
                  >
                    {(selectedFacility?.fields || []).map((fld) => (
                      <option key={fld.id} value={fld.id}>
                        {fld.name} — {fld.capacity} Kişi ({fld.defaultPrice} TL)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-400">Tarih Seçin</label>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2.5 text-sm text-white"
                  />
                </div>
              </div>

              {selectedFacility?.notes && (
                <div className="rounded-xl border border-white/10 bg-slate-900/60 px-4 py-2.5 text-xs text-slate-300">
                  <strong>Tesis Notu:</strong> {selectedFacility.notes}
                </div>
              )}

              {/* Saat Slotları Grid */}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {slots.map((slot) => {
                  const holdActive =
                    slot.status === "held" &&
                    typeof slot.holdExpiresAtMs === "number" &&
                    slot.holdExpiresAtMs > nowMs;

                  const isHeldByMe = Boolean(holdActive && currentUser && slot.heldByUid === currentUser.uid);
                  const remainingText = holdActive
                    ? formatRemainingMs((slot.holdExpiresAtMs || nowMs) - nowMs)
                    : "00:00";

                  const queueIndex = currentUser
                    ? slot.queue.findIndex((q) => q.uid === currentUser.uid)
                    : -1;
                  const isInQueue = queueIndex >= 0;

                  return (
                    <div
                      key={slot.id}
                      className={`rounded-2xl border p-4 transition flex flex-col justify-between space-y-4 ${
                        isHeldByMe
                          ? "border-emerald-400 bg-emerald-950/35"
                          : slot.status === "booked"
                          ? "border-rose-500/35 bg-slate-900/75"
                          : slot.status === "closed"
                          ? "border-amber-500/35 bg-slate-900/70"
                          : holdActive
                          ? "border-sky-400/45 bg-slate-900/85"
                          : "border-white/10 bg-slate-900/80 hover:border-emerald-400/50"
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-lg font-extrabold text-white">
                            {slot.startTime} - {slot.endTime}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              slot.status === "booked"
                                ? "bg-rose-500/20 text-rose-300"
                                : slot.status === "closed"
                                ? "bg-amber-500/20 text-amber-300"
                                : isHeldByMe
                                ? "bg-emerald-500/25 text-emerald-300"
                                : holdActive
                                ? "bg-sky-500/20 text-sky-300"
                                : "bg-emerald-500/20 text-emerald-300"
                            }`}
                          >
                            {slot.status === "booked"
                              ? "Randevu Alındı"
                              : slot.status === "closed"
                              ? "Kapalı"
                              : isHeldByMe
                              ? `Sizde Kilitli (${remainingText})`
                              : holdActive
                              ? `Kilitli (${remainingText})`
                              : "Müsait"}
                          </span>
                        </div>

                        <div className="text-sm font-semibold text-emerald-300">
                          {slot.price.toLocaleString("tr-TR")} TL
                        </div>

                        {holdActive && !isHeldByMe && (
                          <div className="text-xs text-sky-300">
                            Şu an <strong>{slot.heldByName || "başka bir oyuncu"}</strong> inceliyor.
                          </div>
                        )}

                        {slot.queue.length > 0 && (
                          <div className="text-xs text-slate-300">
                            Bekleyen sıra: <strong>{slot.queue.length} kişi</strong>
                            {isInQueue && (
                              <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-200 font-semibold">
                                Şu anda sıradasınız ({queueIndex + 1}. sıra)
                              </span>
                            )}
                          </div>
                        )}

                        {slot.status === "closed" && (
                          <div className="text-xs text-amber-300">
                            {slot.closeReason || "İşletme tarafından kapatıldı"}
                          </div>
                        )}
                      </div>

                      {/* Aksiyon Butonları */}
                      <div className="space-y-2">
                        {isHeldByMe ? (
                          <>
                            <button
                              type="button"
                              disabled={confirmingSlotId === slot.id}
                              onClick={() => handleConfirmBooking(slot)}
                              className="w-full rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                            >
                              {confirmingSlotId === slot.id
                                ? "Onaylanıyor..."
                                : `Randevuyu Onayla (${remainingText})`}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReleaseHold(slot)}
                              className="w-full rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700"
                            >
                              Kilidi Bırak
                            </button>
                          </>
                        ) : slot.status === "available" && !holdActive && slot.queue.length === 0 ? (
                          <button
                            type="button"
                            disabled={busySlotId === slot.id}
                            onClick={() => handleClaimOrQueue(slot)}
                            className="w-full rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                          >
                            {busySlotId === slot.id ? "Kilitleniyor..." : "4 Dk Kilitle & Randevu Al"}
                          </button>
                        ) : slot.status === "held" || holdActive || slot.queue.length > 0 ? (
                          isInQueue ? (
                            <button
                              type="button"
                              onClick={() => handleLeaveQueue(slot)}
                              className="w-full rounded-xl border border-amber-400/40 bg-amber-500/15 px-3.5 py-2 text-xs font-bold text-amber-200 hover:bg-amber-500/25"
                            >
                              Sıradasınız ({queueIndex + 1}.) — Sıradan Çık
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busySlotId === slot.id}
                              onClick={() => handleClaimOrQueue(slot)}
                              className="w-full rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                            >
                              {busySlotId === slot.id ? "Sıraya Alınıyor..." : "Sıraya Gir"}
                            </button>
                          )
                        ) : (
                          <button
                            type="button"
                            disabled
                            className="w-full cursor-not-allowed rounded-xl bg-slate-800/80 px-3.5 py-2 text-xs font-semibold text-slate-400"
                          >
                            {slot.status === "booked" ? "Bu Saat Dolu" : "Kapalı"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* KULLANICININ ONAYLANMIŞ RANDEVULARI & MAÇ ODASI AKTARIMI */}
          {currentUser && myBookings.length > 0 && (
            <div className="space-y-3 rounded-2xl border border-white/10 bg-slate-900/80 p-5">
              <h3 className="text-base font-bold text-white">Randevularım</h3>
              <div className="grid gap-3 md:grid-cols-2">
                {myBookings.map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950 p-3.5 text-sm"
                  >
                    <div>
                      <div className="font-bold text-white">
                        {b.facilityName} — {b.fieldName}
                      </div>
                      <div className="text-xs text-slate-400">
                        {b.date} • {b.startTime}-{b.endTime} •{" "}
                        <strong className="text-emerald-300">{b.price} TL</strong> •{" "}
                        {b.status === "confirmed" ? "Onaylandı" : "İptal Edildi"}
                      </div>
                    </div>

                    {b.status === "confirmed" && onCreateRoomFromBooking && (
                      <button
                        type="button"
                        onClick={() => handleOpenRoomFromBooking(b)}
                        className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                      >
                        Maç Odası Kur
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
