import React, { useEffect, useMemo, useState } from "react";
import {
  adminSetFacilitySubscription,
  cancelBookingByFacility,
  createFacilityDocument,
  fetchFacilityBookings,
  hasActiveFacilityAccess,
  managerUpdateSlot,
  registerOwnerFacility,
  selectFacilitySubscriptionPlan,
  SUBSCRIPTION_PLANS,
  subscribeToDaySlots,
  updateFacilityByOwner,
  updatePlatformBillingConfig,
  type BookingRecord,
  type Facility,
  type FacilityField,
  type PlatformBillingConfig,
  type SlotState,
  type SubscriptionPlanId,
  type SubscriptionStatus,
} from "./bookingService";

interface CurrentUserInfo {
  uid: string;
  displayName: string;
  email?: string | null;
  role?: string | null;
  isAdmin?: boolean;
}

interface FacilityOwnerPanelProps {
  currentUser: CurrentUserInfo | null;
  facilities: Facility[];
  billingConfig: PlatformBillingConfig;
  onOpenAuthModal?: () => void;
}

const DEFAULT_HOURS = ["17:00", "18:00", "19:00", "20:00", "21:00", "22:00", "23:00", "00:00"];

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export const FacilityOwnerPanel: React.FC<FacilityOwnerPanelProps> = ({
  currentUser,
  facilities,
  billingConfig,
  onOpenAuthModal,
}) => {
  const isSuperAdmin = Boolean(
    currentUser && (currentUser.isAdmin || currentUser.role === "admin")
  );

  // Kullanıcının sahibi/sorumlusu olduğu tesisler
  const ownedFacilities = useMemo(() => {
    if (!currentUser) return [];
    return facilities.filter((f) => f.managerUid === currentUser.uid);
  }, [facilities, currentUser]);

  const [activeTab, setActiveTab] = useState<"owner" | "register" | "admin">("owner");
  const [selectedOwnedId, setSelectedOwnedId] = useState<string>("");
  const [ownerSubTab, setOwnerSubTab] = useState<"slots" | "bookings" | "settings" | "billing">("slots");

  // Yeni tesis üyelik/kayıt formu
  const [regName, setRegName] = useState("");
  const [regCity, setRegCity] = useState("İstanbul");
  const [regDistrict, setRegDistrict] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regNotes, setRegNotes] = useState("Krampon yasak, maçtan 15 dk önce sahada olun.");
  const [regFieldName, setRegFieldName] = useState("Saha 1 (7v7)");
  const [regFieldCapacity, setRegFieldCapacity] = useState(14);
  const [regFieldPrice, setRegFieldPrice] = useState(4000);
  const [regHoursText, setRegHoursText] = useState(DEFAULT_HOURS.join(", "));
  const [regPlanId, setRegPlanId] = useState<SubscriptionPlanId>("starter_free_promo");
  const [regBusy, setRegBusy] = useState(false);

  // Seçili tesis için canlı slot & randevu durumu
  const selectedOwnedFacility = useMemo(() => {
    if (ownedFacilities.length === 0) return null;
    return ownedFacilities.find((f) => f.id === selectedOwnedId) || ownedFacilities[0];
  }, [ownedFacilities, selectedOwnedId]);

  const [selectedFieldId, setSelectedFieldId] = useState<string>("");
  const [selectedDate, setSelectedDate] = useState<string>(todayISO());
  const [slots, setSlots] = useState<SlotState[]>([]);
  const [customPrices, setCustomPrices] = useState<Record<string, string>>({});
  const [closeReasons, setCloseReasons] = useState<Record<string, string>>({});
  const [facilityBookings, setFacilityBookings] = useState<BookingRecord[]>([]);
  const [loadingBookings, setLoadingBookings] = useState(false);

  // Tesis ayarları düzenleme formu
  const [editName, setEditName] = useState("");
  const [editCity, setEditCity] = useState("");
  const [editDistrict, setEditDistrict] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editHoursText, setEditHoursText] = useState("");
  const [editFields, setEditFields] = useState<FacilityField[]>([]);
  const [savingSettings, setSavingSettings] = useState(false);

  // Süper Admin: Platform abonelik ayarları & yeni tesis atama
  const [paidToggle, setPaidToggle] = useState<boolean>(billingConfig.paidBillingActive);
  const [promoText, setPromoText] = useState<string>(billingConfig.promoBannerText);
  const [defaultMonthlyTry, setDefaultMonthlyTry] = useState<number>(billingConfig.defaultMonthlyPriceTry);
  const [savingBillingCfg, setSavingBillingCfg] = useState(false);

  const [adminNewName, setAdminNewName] = useState("");
  const [adminNewCity, setAdminNewCity] = useState("İstanbul");
  const [adminNewDistrict, setAdminNewDistrict] = useState("");
  const [adminNewManagerUid, setAdminNewManagerUid] = useState("");
  const [adminNewPrice, setAdminNewPrice] = useState(4000);
  const [adminCreatingFacility, setAdminCreatingFacility] = useState(false);

  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setPaidToggle(billingConfig.paidBillingActive);
    setPromoText(billingConfig.promoBannerText);
    setDefaultMonthlyTry(billingConfig.defaultMonthlyPriceTry);
  }, [billingConfig]);

  useEffect(() => {
    if (ownedFacilities.length > 0 && !selectedOwnedId) {
      setSelectedOwnedId(ownedFacilities[0].id);
    }
    if (ownedFacilities.length === 0 && activeTab === "owner" && !isSuperAdmin) {
      setActiveTab("register");
    }
  }, [ownedFacilities, selectedOwnedId, activeTab, isSuperAdmin]);

  useEffect(() => {
    if (!selectedOwnedFacility) return;
    if (!selectedOwnedFacility.fields.some((f) => f.id === selectedFieldId)) {
      setSelectedFieldId(selectedOwnedFacility.fields[0]?.id || "");
    }
    setEditName(selectedOwnedFacility.name);
    setEditCity(selectedOwnedFacility.city);
    setEditDistrict(selectedOwnedFacility.district);
    setEditPhone(selectedOwnedFacility.phone || "");
    setEditNotes(selectedOwnedFacility.notes || "");
    setEditHoursText((selectedOwnedFacility.operatingHours || DEFAULT_HOURS).join(", "));
    setEditFields(selectedOwnedFacility.fields || []);
  }, [selectedOwnedFacility, selectedFieldId]);

  const activeField = useMemo(() => {
    if (!selectedOwnedFacility) return null;
    return (
      selectedOwnedFacility.fields.find((f) => f.id === selectedFieldId) ||
      selectedOwnedFacility.fields[0] ||
      null
    );
  }, [selectedOwnedFacility, selectedFieldId]);

  useEffect(() => {
    if (!selectedOwnedFacility || !activeField || !selectedDate) {
      setSlots([]);
      return;
    }
    const unsub = subscribeToDaySlots(selectedOwnedFacility, activeField, selectedDate, setSlots);
    return () => unsub();
  }, [selectedOwnedFacility, activeField, selectedDate]);

  useEffect(() => {
    if (!selectedOwnedFacility) {
      setFacilityBookings([]);
      return;
    }
    let mounted = true;
    setLoadingBookings(true);
    fetchFacilityBookings(selectedOwnedFacility.id)
      .then((list) => {
        if (!mounted) return;
        list.sort((a, b) => `${b.date} ${b.startTime}`.localeCompare(`${a.date} ${a.startTime}`));
        setFacilityBookings(list);
      })
      .finally(() => {
        if (mounted) setLoadingBookings(false);
      });
    return () => {
      mounted = false;
    };
  }, [selectedOwnedFacility, slots]);

  const facilityAccess = useMemo(() => {
    if (!selectedOwnedFacility) return { allowed: false, reason: "Tesis seçilmedi." };
    return hasActiveFacilityAccess(selectedOwnedFacility, billingConfig.paidBillingActive);
  }, [selectedOwnedFacility, billingConfig.paidBillingActive]);

  const revenueSummary = useMemo(() => {
    const confirmed = facilityBookings.filter((b) => b.status === "confirmed");
    const totalConfirmedTry = confirmed.reduce((acc, item) => acc + (Number(item.price) || 0), 0);
    const todayConfirmedTry = confirmed
      .filter((b) => b.date === todayISO())
      .reduce((acc, item) => acc + (Number(item.price) || 0), 0);
    const cancelledCount = facilityBookings.filter((b) => b.status.startsWith("cancelled")).length;
    return {
      confirmedCount: confirmed.length,
      totalConfirmedTry,
      todayConfirmedTry,
      cancelledCount,
    };
  }, [facilityBookings]);

  if (!currentUser) {
    return (
      <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-6 text-slate-100">
        <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
          Tesis Sahibi & Abonelik Paneli
        </div>
        <h3 className="mt-1 text-xl font-bold">Halısahanızı Kaydedin veya Panelinize Girin</h3>
        <p className="mt-2 text-sm text-slate-300">
          Halısaha sahibi olarak üye olmak, kendi sahanızın saat ve randevularını yönetmek ya da abonelik
          durumunuzu görüntülemek için önce hesabınıza giriş yapmalısınız.
        </p>
        {onOpenAuthModal && (
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="mt-4 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
          >
            Giriş Yap / Üye Ol
          </button>
        )}
      </div>
    );
  }

  const handleRegisterFacility = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regName.trim() || !regDistrict.trim()) {
      setFeedback("Lütfen tesis adını ve ilçe bilgisini girin.");
      return;
    }
    const hours = regHoursText
      .split(",")
      .map((h) => h.trim())
      .filter(Boolean);

    const fields: FacilityField[] = [
      {
        id: "saha-1",
        name: regFieldName.trim() || "Saha 1 (7v7)",
        capacity: Number(regFieldCapacity) || 14,
        defaultPrice: Number(regFieldPrice) || 4000,
      },
    ];

    setRegBusy(true);
    setFeedback(null);
    try {
      const newId = await registerOwnerFacility({
        owner: {
          uid: currentUser.uid,
          displayName: currentUser.displayName || "Tesis Sahibi",
          email: currentUser.email,
        },
        name: regName,
        city: regCity,
        district: regDistrict,
        phone: regPhone,
        notes: regNotes,
        operatingHours: hours.length > 0 ? hours : DEFAULT_HOURS,
        fields,
        selectedPlanId: regPlanId,
        paidBillingActive: billingConfig.paidBillingActive,
      });
      setSelectedOwnedId(newId);
      setActiveTab("owner");
      setFeedback("Tesisiniz başarıyla oluşturuldu ve işletme paneliniz açıldı!");
      setRegName("");
      setRegDistrict("");
    } catch (err) {
      setFeedback(`Kayıt sırasında hata oluştu: ${err instanceof Error ? err.message : "Bilinmeyen hata"}`);
    } finally {
      setRegBusy(false);
    }
  };

  const handleSaveFacilitySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOwnedFacility) return;
    const hours = editHoursText
      .split(",")
      .map((h) => h.trim())
      .filter(Boolean);

    setSavingSettings(true);
    setFeedback(null);
    try {
      await updateFacilityByOwner({
        facilityId: selectedOwnedFacility.id,
        name: editName,
        city: editCity,
        district: editDistrict,
        phone: editPhone,
        notes: editNotes,
        operatingHours: hours.length > 0 ? hours : DEFAULT_HOURS,
        fields: editFields,
      });
      setFeedback("Tesis bilgileri, sahalar ve çalışma saatleri güncellendi.");
    } catch (err) {
      setFeedback(`Güncelleme hatası: ${err instanceof Error ? err.message : "Bilinmeyen hata"}`);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleToggleSlot = async (slot: SlotState, targetStatus: "available" | "closed") => {
    if (!selectedOwnedFacility || !activeField) return;
    const parsedPrice = Number(customPrices[slot.id]);
    const priceToUse = parsedPrice > 0 ? parsedPrice : slot.price;
    const reasonToUse = closeReasons[slot.id] || "İşletme tarafından kapatıldı";

    await managerUpdateSlot({
      facility: selectedOwnedFacility,
      field: activeField,
      date: selectedDate,
      startTime: slot.startTime,
      status: targetStatus,
      price: priceToUse,
      closeReason: reasonToUse,
    });
    setFeedback(
      targetStatus === "closed"
        ? `${slot.startTime} saati kapatıldı.`
        : `${slot.startTime} saati açıldı (${priceToUse} TL).`
    );
  };

  const handleCancelBooking = async (booking: BookingRecord) => {
    if (!booking.id) return;
    await cancelBookingByFacility({
      bookingId: booking.id,
      slotId: booking.slotId,
      reason: "Tesis sahibi tarafından iptal edildi",
    });
    setFeedback(`${booking.date} ${booking.startTime} randevusu iptal edildi ve saat boşa çıkarıldı.`);
  };

  const handleSelectPlan = async (planId: SubscriptionPlanId) => {
    if (!selectedOwnedFacility) return;
    await selectFacilitySubscriptionPlan({
      facilityId: selectedOwnedFacility.id,
      planId,
      paidBillingActive: billingConfig.paidBillingActive,
    });
    setFeedback("Abonelik plan tercihiniz kaydedildi.");
  };

  const handleSaveBillingConfig = async () => {
    setSavingBillingCfg(true);
    try {
      await updatePlatformBillingConfig({
        paidBillingActive: paidToggle,
        promoBannerText: promoText,
        defaultMonthlyPriceTry: Number(defaultMonthlyTry) || 1490,
      });
      setFeedback(
        paidToggle
          ? "Aylık ücretli abonelik sistemi AKTİF hale getirildi."
          : "Ücretsiz tanıtım dönemi AKTİF (ilk etap ücretsiz)."
      );
    } finally {
      setSavingBillingCfg(false);
    }
  };

  const handleAdminCreateFacility = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminNewName.trim() || !adminNewDistrict.trim()) return;
    setAdminCreatingFacility(true);
    try {
      await createFacilityDocument({
        name: adminNewName,
        city: adminNewCity,
        district: adminNewDistrict,
        managerUid: adminNewManagerUid.trim() || null,
        notes: "Krampon yasak, maçtan 15 dk önce sahada olun.",
        operatingHours: DEFAULT_HOURS,
        fields: [
          { id: "saha-1", name: "Saha 1 (7v7)", capacity: 14, defaultPrice: Number(adminNewPrice) || 4000 },
          { id: "saha-2", name: "Saha 2 (7v7)", capacity: 14, defaultPrice: Number(adminNewPrice) || 4000 },
        ],
        isActive: true,
      });
      setAdminNewName("");
      setAdminNewDistrict("");
      setAdminNewManagerUid("");
      setFeedback("Yeni tesis eklendi ve yönetici UID eşleşmesi kaydedildi.");
    } finally {
      setAdminCreatingFacility(false);
    }
  };

  return (
    <div className="space-y-5 rounded-2xl border border-emerald-500/25 bg-slate-950/90 p-5 text-slate-100 shadow-xl">
      {/* Üst Durum & Abonelik Modu Bandı */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-900/90 p-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
              {billingConfig.paidBillingActive ? "AYLIK ABONELİK DÖNEMİ AKTİF" : "İLK ETAP ÜCRETSİZ DÖNEM"}
            </span>
            <span className="text-xs text-slate-400">
              Hesap: {currentUser.displayName || currentUser.email || currentUser.uid}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-300">{billingConfig.promoBannerText}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {ownedFacilities.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveTab("owner")}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                activeTab === "owner"
                  ? "bg-emerald-500 text-slate-950"
                  : "bg-slate-800 text-slate-200 hover:bg-slate-700"
              }`}
            >
              Tesisim ({ownedFacilities.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab("register")}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === "register"
                ? "bg-emerald-500 text-slate-950"
                : "bg-slate-800 text-slate-200 hover:bg-slate-700"
            }`}
          >
            + Halısaha Üyeliği Aç
          </button>
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab("admin")}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                activeTab === "admin"
                  ? "bg-amber-400 text-slate-950"
                  : "bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
              }`}
            >
              Süper Admin & Abonelik
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          {feedback}
        </div>
      )}

      {/* 1. HALISAHA SAHİBİ ÜYELİK / YENİ TESİS KAYDI */}
      {activeTab === "register" && (
        <form onSubmit={handleRegisterFacility} className="space-y-4 rounded-xl border border-white/10 bg-slate-900/60 p-5">
          <div>
            <h3 className="text-lg font-bold text-white">Halısaha Sahibi Üyelik ve Tesis Kaydı</h3>
            <p className="text-xs text-slate-400">
              Üyeliğinizle tesisinizi oluşturun. Şu anki dönemde ücretsiz başlayabilir veya ilerideki aylık paketleri şimdiden seçebilirsiniz.
            </p>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label className="block text-xs text-slate-300">Halısaha / Tesis Adı *</label>
              <input
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                placeholder="Örn: Yıldız Spor Tesisleri"
                className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300">İletişim Telefonu</label>
              <input
                value={regPhone}
                onChange={(e) => setRegPhone(e.target.value)}
                placeholder="0532 000 00 00"
                className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300">İl</label>
              <input
                value={regCity}
                onChange={(e) => setRegCity(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300">İlçe *</label>
              <input
                value={regDistrict}
                onChange={(e) => setRegDistrict(e.target.value)}
                placeholder="Örn: Çatalca / Kadıköy"
                className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300">İlk Saha Adı</label>
              <input
                value={regFieldName}
                onChange={(e) => setRegFieldName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-slate-300">Kapasite</label>
                <input
                  type="number"
                  value={regFieldCapacity}
                  onChange={(e) => setRegFieldCapacity(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300">Saatlik Ücret (TL)</label>
                <input
                  type="number"
                  value={regFieldPrice}
                  onChange={(e) => setRegFieldPrice(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300">Çalışma Saatleri (virgülle ayırın)</label>
            <input
              value={regHoursText}
              onChange={(e) => setRegHoursText(e.target.value)}
              className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-300">Tesis Notları / Kurallar</label>
            <input
              value={regNotes}
              onChange={(e) => setRegNotes(e.target.value)}
              className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>

          {/* Plan Seçimi */}
          <div>
            <label className="block text-xs font-semibold text-slate-200 mb-2">
              Abonelik / Başlangıç Planı
            </label>
            <div className="grid gap-3 md:grid-cols-3">
              {SUBSCRIPTION_PLANS.map((plan) => {
                const selected = regPlanId === plan.id;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setRegPlanId(plan.id)}
                    className={`rounded-xl border p-3.5 text-left transition ${
                      selected
                        ? "border-emerald-400 bg-emerald-500/10"
                        : "border-white/10 bg-slate-950/70 hover:border-white/25"
                    }`}
                  >
                    <div className="font-bold text-sm text-white">{plan.name}</div>
                    <div className="mt-1 text-base font-extrabold text-emerald-400">
                      {!billingConfig.paidBillingActive || plan.monthlyPriceTry === 0
                        ? "Ücretsiz (İlk Etap)"
                        : `${plan.monthlyPriceTry} TL / Ay`}
                    </div>
                    <p className="mt-1 text-xs text-slate-400">{plan.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={regBusy}
            className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {regBusy ? "Kaydediliyor..." : "Tesisimi Oluştur ve Paneli Aç"}
          </button>
        </form>
      )}

      {/* 2. TESİS SAHİBİ İZOLE PANELİ (YALNIZCA KENDİ TESİSİ) */}
      {activeTab === "owner" && selectedOwnedFacility && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-900/70 p-4">
            <div>
              <div className="text-xs text-emerald-400 font-semibold">TESİS SAHİBİ PANELİ</div>
              <h3 className="text-lg font-bold text-white">{selectedOwnedFacility.name}</h3>
              <p className="text-xs text-slate-400">
                {selectedOwnedFacility.city} / {selectedOwnedFacility.district}
              </p>
            </div>

            {ownedFacilities.length > 1 && (
              <select
                value={selectedOwnedFacility.id}
                onChange={(e) => setSelectedOwnedId(e.target.value)}
                className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
              >
                {ownedFacilities.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {!facilityAccess.allowed && (
            <div className="rounded-xl border border-amber-400/50 bg-amber-500/15 p-4 text-sm text-amber-200">
              <strong>Abonelik Uyarısı:</strong> {facilityAccess.reason} Lütfen{" "}
              <button
                type="button"
                onClick={() => setOwnerSubTab("billing")}
                className="underline font-semibold"
              >
                Abonelik & Ücret
              </button>{" "}
              sekmesinden planınızı kontrol edin.
            </div>
          )}

          {/* Alt Sekmeler */}
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["slots", "Saat & Fiyat Yönetimi"],
                ["bookings", `Randevular & Ciro (${revenueSummary.confirmedCount})`],
                ["settings", "Tesis & Saha Ayarları"],
                ["billing", "Abonelik & Ücret"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setOwnerSubTab(key)}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold ${
                  ownerSubTab === key
                    ? "bg-emerald-500 text-slate-950"
                    : "bg-slate-900 text-slate-300 hover:bg-slate-800"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* SAAT & FİYAT YÖNETİMİ */}
          {ownerSubTab === "slots" && (
            <div className="space-y-4 rounded-xl border border-white/10 bg-slate-900/50 p-4">
              <div className="flex flex-wrap gap-3">
                <div>
                  <label className="block text-xs text-slate-400">Saha</label>
                  <select
                    value={activeField?.id || ""}
                    onChange={(e) => setSelectedFieldId(e.target.value)}
                    className="mt-1 rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    {selectedOwnedFacility.fields.map((fld) => (
                      <option key={fld.id} value={fld.id}>
                        {fld.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400">Tarih</label>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="mt-1 rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {slots.map((slot) => (
                  <div
                    key={slot.id}
                    className="rounded-xl border border-white/10 bg-slate-950/90 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">
                        {slot.startTime} - {slot.endTime}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          slot.status === "booked"
                            ? "bg-rose-500/20 text-rose-300"
                            : slot.status === "closed"
                            ? "bg-amber-500/20 text-amber-300"
                            : slot.status === "held"
                            ? "bg-sky-500/20 text-sky-300"
                            : "bg-emerald-500/20 text-emerald-300"
                        }`}
                      >
                        {slot.status === "booked"
                          ? "Randevulu"
                          : slot.status === "closed"
                          ? "Kapalı"
                          : slot.status === "held"
                          ? "4 Dk Kilitli"
                          : "Müsait"}
                      </span>
                    </div>

                    <div className="text-xs text-slate-400">
                      Mevcut Ücret: <strong className="text-slate-200">{slot.price} TL</strong>
                      {slot.queue.length > 0 && ` • Sırada ${slot.queue.length} kişi`}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        placeholder={`${slot.price} TL`}
                        value={customPrices[slot.id] ?? ""}
                        onChange={(e) =>
                          setCustomPrices((prev) => ({ ...prev, [slot.id]: e.target.value }))
                        }
                        className="rounded-lg border border-white/15 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                      />
                      <input
                        type="text"
                        placeholder="Kapatma nedeni"
                        value={closeReasons[slot.id] ?? ""}
                        onChange={(e) =>
                          setCloseReasons((prev) => ({ ...prev, [slot.id]: e.target.value }))
                        }
                        className="rounded-lg border border-white/15 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                      />
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleSlot(slot, "available")}
                        className="flex-1 rounded-lg bg-emerald-500/20 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/30"
                      >
                        Aç / Fiyat Güncelle
                      </button>
                      {slot.status !== "booked" && (
                        <button
                          type="button"
                          onClick={() => handleToggleSlot(slot, "closed")}
                          className="rounded-lg bg-amber-500/20 px-2.5 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/30"
                        >
                          Kapat
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* RANDEVULAR & CİRO */}
          {ownerSubTab === "bookings" && (
            <div className="space-y-4 rounded-xl border border-white/10 bg-slate-900/50 p-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-white/10 bg-slate-950 p-3.5">
                  <div className="text-xs text-slate-400">Bugünkü Ciro</div>
                  <div className="mt-1 text-xl font-bold text-emerald-400">
                    {revenueSummary.todayConfirmedTry.toLocaleString("tr-TR")} TL
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-slate-950 p-3.5">
                  <div className="text-xs text-slate-400">Toplam Onaylı Randevu Cirosu</div>
                  <div className="mt-1 text-xl font-bold text-white">
                    {revenueSummary.totalConfirmedTry.toLocaleString("tr-TR")} TL
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-slate-950 p-3.5">
                  <div className="text-xs text-slate-400">İptal Edilen Randevu</div>
                  <div className="mt-1 text-xl font-bold text-amber-300">
                    {revenueSummary.cancelledCount}
                  </div>
                </div>
              </div>

              {loadingBookings ? (
                <p className="text-sm text-slate-400">Randevular yükleniyor...</p>
              ) : facilityBookings.length === 0 ? (
                <p className="text-sm text-slate-400">Bu tesise ait henüz randevu kaydı yok.</p>
              ) : (
                <div className="space-y-2">
                  {facilityBookings.map((b) => (
                    <div
                      key={b.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950 p-3 text-sm"
                    >
                      <div>
                        <div className="font-semibold text-white">
                          {b.date} • {b.startTime}-{b.endTime} • {b.fieldName}
                        </div>
                        <div className="text-xs text-slate-400">
                          Oyuncu: {b.userName} {b.userEmail ? `(${b.userEmail})` : ""} • Ücret:{" "}
                          <strong className="text-emerald-300">{b.price} TL</strong>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            b.status === "confirmed"
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-rose-500/20 text-rose-300"
                          }`}
                        >
                          {b.status === "confirmed" ? "Onaylı" : "İptal"}
                        </span>

                        {b.status === "confirmed" && (
                          <button
                            type="button"
                            onClick={() => handleCancelBooking(b)}
                            className="rounded-lg bg-rose-500/20 px-3 py-1 text-xs font-semibold text-rose-300 hover:bg-rose-500/30"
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
          )}

          {/* TESİS & SAHA AYARLARI */}
          {ownerSubTab === "settings" && (
            <form
              onSubmit={handleSaveFacilitySettings}
              className="space-y-3 rounded-xl border border-white/10 bg-slate-900/50 p-4"
            >
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label className="block text-xs text-slate-400">Tesis Adı</label>
                  <input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400">Telefon</label>
                  <input
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400">İl</label>
                  <input
                    value={editCity}
                    onChange={(e) => setEditCity(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400">İlçe</label>
                  <input
                    value={editDistrict}
                    onChange={(e) => setEditDistrict(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-400">Çalışma Saatleri</label>
                <input
                  value={editHoursText}
                  onChange={(e) => setEditHoursText(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400">Tesis Kuralları / Notlar</label>
                <input
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>

              <button
                type="submit"
                disabled={savingSettings}
                className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-emerald-400"
              >
                {savingSettings ? "Kaydediliyor..." : "Ayarları Kaydet"}
              </button>
            </form>
          )}

          {/* ABONELİK & ÜCRET */}
          {ownerSubTab === "billing" && (
            <div className="space-y-4 rounded-xl border border-white/10 bg-slate-900/50 p-4">
              <div className="rounded-xl border border-white/10 bg-slate-950 p-4 text-sm">
                <div className="font-bold text-white">Mevcut Abonelik Durumu</div>
                <div className="mt-1 text-xs text-slate-300">
                  Plan: <strong>{selectedOwnedFacility.subscription?.planName || "Lansman Ücretsiz Plan"}</strong>{" "}
                  • Durum:{" "}
                  <strong className="text-emerald-300">
                    {!billingConfig.paidBillingActive
                      ? "Ücretsiz Tanıtım Dönemi"
                      : selectedOwnedFacility.subscription?.status || "trial_free"}
                  </strong>
                </div>
                <div className="mt-1 text-xs text-slate-400">
                  {selectedOwnedFacility.subscription?.paymentNote ||
                    "İlk etapta ücretsiz kullanım sağlanmaktadır; ücretli abonelik dönemine geçildiğinde aylık paketler uygulanacaktır."}
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                {SUBSCRIPTION_PLANS.map((plan) => {
                  const isCurrent = selectedOwnedFacility.subscription?.planId === plan.id;
                  return (
                    <div
                      key={plan.id}
                      className={`rounded-xl border p-4 flex flex-col justify-between ${
                        isCurrent ? "border-emerald-400 bg-emerald-500/10" : "border-white/10 bg-slate-950"
                      }`}
                    >
                      <div>
                        <div className="font-bold text-white">{plan.name}</div>
                        <div className="mt-1 text-lg font-extrabold text-emerald-400">
                          {!billingConfig.paidBillingActive || plan.monthlyPriceTry === 0
                            ? "Ücretsiz"
                            : `${plan.monthlyPriceTry} TL / Ay`}
                        </div>
                        <p className="mt-1 text-xs text-slate-400">{plan.description}</p>
                        <ul className="mt-2.5 space-y-1 text-xs text-slate-300">
                          {plan.features.map((f) => (
                            <li key={f}>• {f}</li>
                          ))}
                        </ul>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSelectPlan(plan.id)}
                        className="mt-4 w-full rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                      >
                        {isCurrent ? "Seçili Plan" : "Bu Planı Seç"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. SÜPER ADMİN PANELİ (ÜCRETSİZ -> AYLIK ÜCRETLİ GEÇİŞ & TESİS YÖNETİMİ) */}
      {activeTab === "admin" && isSuperAdmin && (
        <div className="space-y-5">
          <div className="space-y-3 rounded-xl border border-amber-400/30 bg-slate-900/70 p-4">
            <div className="text-xs font-bold uppercase text-amber-300">
              Platform Abonelik Dönemi Kontrolü
            </div>
            <p className="text-xs text-slate-300">
              İlk etapta kapalı tutarak tüm halısaha sahiplerinin ücretsiz faydalanmasını sağlayabilirsiniz.
              İstediğiniz gün aşağıdaki anahtarı açıp aylık abonelik sistemine geçebilirsiniz.
            </p>

            <label className="flex items-center gap-2.5 text-sm font-semibold text-white">
              <input
                type="checkbox"
                checked={paidToggle}
                onChange={(e) => setPaidToggle(e.target.checked)}
                className="h-4 w-4 accent-amber-400"
              />
              Aylık Ücretli Abonelik Sistemini Aktif Et
            </label>

            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-400">Duyuru / Bilgilendirme Metni</label>
                <input
                  value={promoText}
                  onChange={(e) => setPromoText(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400">Varsayılan Aylık Ücret (TL)</label>
                <input
                  type="number"
                  value={defaultMonthlyTry}
                  onChange={(e) => setDefaultMonthlyTry(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={savingBillingCfg}
              onClick={handleSaveBillingConfig}
              className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300"
            >
              {savingBillingCfg ? "Kaydediliyor..." : "Abonelik Ayarını Kaydet"}
            </button>
          </div>

          <form
            onSubmit={handleAdminCreateFacility}
            className="space-y-3 rounded-xl border border-white/10 bg-slate-900/60 p-4"
          >
            <div className="text-sm font-bold text-white">Yeni Tesis Ekle & İşletmeci UID Ata</div>
            <div className="grid gap-3 md:grid-cols-2">
              <input
                placeholder="Tesis Adı"
                value={adminNewName}
                onChange={(e) => setAdminNewName(e.target.value)}
                className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
              />
              <input
                placeholder="İlçe"
                value={adminNewDistrict}
                onChange={(e) => setAdminNewDistrict(e.target.value)}
                className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
              />
              <input
                placeholder="İl"
                value={adminNewCity}
                onChange={(e) => setAdminNewCity(e.target.value)}
                className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
              />
              <input
                placeholder="Tesis Sahibi Firebase UID (opsiyonel)"
                value={adminNewManagerUid}
                onChange={(e) => setAdminNewManagerUid(e.target.value)}
                className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <div className="flex items-center gap-3">
              <input
                type="number"
                placeholder="Saatlik Ücret (TL)"
                value={adminNewPrice}
                onChange={(e) => setAdminNewPrice(Number(e.target.value))}
                className="w-44 rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"
              />
              <button
                type="submit"
                disabled={adminCreatingFacility}
                className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                {adminCreatingFacility ? "Ekleniyor..." : "Tesisi Kaydet"}
              </button>
            </div>
          </form>

          <div className="space-y-2.5 rounded-xl border border-white/10 bg-slate-900/60 p-4">
            <div className="text-sm font-bold text-white">Kayıtlı Tesisler ve Abonelik Durumları</div>
            {facilities.map((fac) => {
              const currentStatus: SubscriptionStatus = fac.subscription?.status || "trial_free";
              const currentPrice = fac.subscription?.monthlyPriceTry ?? defaultMonthlyTry;
              return (
                <div
                  key={fac.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950 p-3 text-xs"
                >
                  <div>
                    <div className="font-bold text-sm text-white">{fac.name}</div>
                    <div className="text-slate-400">
                      {fac.city}/{fac.district} • Sahibi UID: {fac.managerUid || "Atanmamış"} • Plan:{" "}
                      {fac.subscription?.planName || "Lansman Ücretsiz Plan"} ({currentPrice} TL/ay)
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        adminSetFacilitySubscription({
                          facilityId: fac.id,
                          status: "active",
                          planId: "standard_monthly",
                          monthlyPriceTry: defaultMonthlyTry,
                          extraDays: 30,
                          paymentNote: "30 günlük abonelik onaylandı",
                        }).then(() => setFeedback(`${fac.name} için 30 günlük abonelik onaylandı.`))
                      }
                      className="rounded-lg bg-emerald-500/20 px-2.5 py-1.5 font-semibold text-emerald-300 hover:bg-emerald-500/30"
                    >
                      +30 Gün Aktif Yap
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        adminSetFacilitySubscription({
                          facilityId: fac.id,
                          status: currentStatus === "expired" ? "trial_free" : "expired",
                          planId: fac.subscription?.planId || "standard_monthly",
                          monthlyPriceTry: currentPrice,
                          extraDays: 30,
                        }).then(() => setFeedback(`${fac.name} abonelik durumu güncellendi.`))
                      }
                      className="rounded-lg bg-amber-500/20 px-2.5 py-1.5 font-semibold text-amber-300 hover:bg-amber-500/30"
                    >
                      {currentStatus === "expired" ? "Tekrar Aç" : "Süresi Doldu Yap"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
