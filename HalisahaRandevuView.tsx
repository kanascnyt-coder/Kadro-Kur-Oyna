import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from './src/firebase';

export interface RoomPrefillPayload {
  title: string;
  facilityId: string;
  facilityName: string;
  cityDistrict?: string;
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
  note?: string;
  createdAtLabel?: string;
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

export const HalisahaRandevuView: React.FC<HalisahaRandevuViewProps> = ({
  currentUser,
  facilities: propFacilities = [],
  onOpenCreateRoomWithBooking,
  onRequireAuth,
}) => {
  const [activeTab, setActiveTab] = useState<'explore' | 'my_bookings' | 'owner_panel'>('explore');

  // Kullanıcı rolü ve platform abonelik ayarları
  const [accountType, setAccountType] = useState<'player' | 'facility_owner'>('player');
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [paidBillingActive, setPaidBillingActive] = useState(false);
  const [defaultMonthlyFee, setDefaultMonthlyFee] = useState(1500);
  const [defaultTrialDays, setDefaultTrialDays] = useState(14);

  // Canlı tesis ve randevu verileri
  const [liveFacilities, setLiveFacilities] = useState<FacilityItem[]>(propFacilities);
  const [myBookings, setMyBookings] = useState<BookingItem[]>([]);
  const [ownerBookings, setOwnerBookings] = useState<BookingItem[]>([]);
  const [selectedFacilitySlots, setSelectedFacilitySlots] = useState<BookingItem[]>([]);

  // Filtreler & Randevu Formu
  const [cityFilter, setCityFilter] = useState('');
  const [selectedFacility, setSelectedFacility] = useState<FacilityItem | null>(null);
  const [bookingDate, setBookingDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [selectedSlot, setSelectedSlot] = useState<string>('20:00');
  const [playerPhone, setPlayerPhone] = useState<string>('');
  const [bookingNote, setBookingNote] = useState<string>('');
  const [submittingBooking, setSubmittingBooking] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // İşletme Sahibi Saha Ekleme / Düzenleme Formu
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
  const [savingFacility, setSavingFacility] = useState(false);

  // 1. Platform abonelik kurallarını dinle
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

  // 2. Kullanıcının rolünü dinle (facility_owner / player / admin)
  useEffect(() => {
    if (!currentUser?.uid) {
      setAccountType('player');
      setIsSuperAdmin(false);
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
            facilityName?: string;
            phone?: string;
          };
          const isOwner =
            data.accountType === 'facility_owner' ||
            data.role === 'facility_owner' ||
            Boolean(data.facilityName);
          setAccountType(isOwner ? 'facility_owner' : 'player');
          setIsSuperAdmin(Boolean(data.isAdmin || data.role === 'admin'));
          if (data.phone) {
            setPlayerPhone((prev) => prev || data.phone || '');
          }
        }
      },
      () => {}
    );
    return () => unsub();
  }, [currentUser?.uid]);

  // 3. Tesisleri canlı dinle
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

  // 4. Giriş yapan kullanıcının kendi randevularını dinle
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

  // 5. İşletme sahibine gelen randevuları dinle
  useEffect(() => {
    if (!currentUser?.uid || (accountType !== 'facility_owner' && !isSuperAdmin)) {
      setOwnerBookings([]);
      return;
    }

    const q = query(
      collection(db, 'bookings'),
      where('managerUid', '==', currentUser.uid),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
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
    return () => unsub();
  }, [currentUser?.uid, accountType, isSuperAdmin]);

  // 6. Seçili tesis + tarihteki dolu saatleri dinle
  useEffect(() => {
    if (!selectedFacility?.id || !bookingDate) {
      setSelectedFacilitySlots([]);
      return;
    }

    const q = query(
      collection(db, 'bookings'),
      where('facilityId', '==', selectedFacility.id),
      where('date', '==', bookingDate),
      limit(40)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setSelectedFacilitySlots(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<BookingItem, 'id'>),
          }))
        );
      },
      () => setSelectedFacilitySlots([])
    );
    return () => unsub();
  }, [selectedFacility?.id, bookingDate]);

  // Abonman kilidi hesaplama fonksiyonu
  const isFacilitySubscriptionLocked = (facility: FacilityItem): boolean => {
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

  const myFacilities = useMemo(() => {
    if (!currentUser?.uid) return [];
    return liveFacilities.filter((f) => f.managerUid === currentUser.uid);
  }, [liveFacilities, currentUser?.uid]);

  const filteredFacilities = useMemo(() => {
    const q = cityFilter.trim().toLowerCase();
    if (!q) return liveFacilities;
    return liveFacilities.filter(
      (f) =>
        (f.name || '').toLowerCase().includes(q) ||
        (f.city || '').toLowerCase().includes(q) ||
        (f.district || '').toLowerCase().includes(q)
    );
  }, [liveFacilities, cityFilter]);

  const generatedTimeSlots = useMemo(() => {
    const start = selectedFacility?.openHour ?? 9;
    const end = selectedFacility?.closeHour ?? 24;
    const slots: string[] = [];
    for (let h = start; h < end; h++) {
      slots.push(`${String(h).padStart(2, '0')}:00`);
    }
    return slots;
  }, [selectedFacility]);

  const bookedHoursSet = useMemo(() => {
    const set = new Set<string>();
    selectedFacilitySlots.forEach((b) => {
      if (b.status === 'pending' || b.status === 'approved') {
        set.add(b.timeSlot);
      }
    });
    return set;
  }, [selectedFacilitySlots]);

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
        text: 'Bu tesisin abonman süresi dolduğu için şu an yeni randevu alınamıyor.',
      });
      return;
    }

    if (bookedHoursSet.has(selectedSlot)) {
      setFeedbackMsg({
        type: 'err',
        text: 'Seçtiğiniz saat dilimi dolu, lütfen başka bir saat seçin.',
      });
      return;
    }

    setSubmittingBooking(true);
    try {
      const bookingData = {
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
        totalPrice: Number(selectedFacility.hourlyPrice) || 0,
        status: 'pending' as const,
        note: bookingNote.trim(),
        createdAt: serverTimestamp(),
      };

      await addDoc(collection(db, 'bookings'), bookingData);

      setFeedbackMsg({
        type: 'ok',
        text: 'Randevu talebiniz işletmeye iletildi! Hemen maç odası kurup kadronuzu toplayabilirsiniz.',
      });
      setBookingNote('');
    } catch (err) {
      console.error(err);
      setFeedbackMsg({
        type: 'err',
        text: 'Randevu oluşturulurken hata oluştu. Lütfen tekrar deneyin.',
      });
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
    if (!facName.trim() || !facDistrict.trim()) return;

    setSavingFacility(true);
    setFeedbackMsg(null);
    try {
      const trialEnd = new Date();
      trialEnd.setDate(trialEnd.getDate() + defaultTrialDays);

      if (editingFacilityId) {
        await updateDoc(doc(db, 'facilities', editingFacilityId), {
          name: facName.trim(),
          city: facCity.trim(),
          district: facDistrict.trim(),
          address: facAddress.trim(),
          phone: facPhone.trim(),
          hourlyPrice: Number(facPrice) || 0,
          openHour: Number(facOpenHour) || 9,
          closeHour: Number(facCloseHour) || 24,
          pitchFormat: facFormat,
          updatedAt: serverTimestamp(),
        });
        setFeedbackMsg({ type: 'ok', text: 'Tesis bilgileri güncellendi.' });
      } else {
        await addDoc(collection(db, 'facilities'), {
          name: facName.trim(),
          city: facCity.trim(),
          district: facDistrict.trim(),
          address: facAddress.trim(),
          phone: facPhone.trim(),
          hourlyPrice: Number(facPrice) || 0,
          openHour: Number(facOpenHour) || 9,
          closeHour: Number(facCloseHour) || 24,
          pitchFormat: facFormat,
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

        await setDoc(
          doc(db, 'users', currentUser.uid),
          {
            accountType: 'facility_owner',
            role: 'facility_owner',
            facilityName: facName.trim(),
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
  };

  const handleBookingDecision = async (
    bookingId: string,
    nextStatus: 'approved' | 'rejected' | 'cancelled'
  ) => {
    try {
      await updateDoc(doc(db, 'bookings', bookingId), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      setFeedbackMsg({
        type: 'ok',
        text:
          nextStatus === 'approved'
            ? 'Randevu onaylandı.'
            : nextStatus === 'rejected'
            ? 'Randevu reddedildi.'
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
      matchDate: date,
      matchTime: timeSlot,
      format: facility.pitchFormat || '7v7',
      pricePerHour: facility.hourlyPrice,
    });
  };

  return (
    <div className="space-y-6 text-slate-100">
      {/* Üst Başlık ve Sekmeler */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5">
        <div>
          <h1 className="text-2xl font-bold text-white">Halı Saha Randevu & İşletme Merkezi</h1>
          <p className="text-xs text-slate-400">
            Müsait sahaları inceleyin, randevu alın ve tek tıkla maç odası kurup kadronuzu toplayın.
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
            Sahalar & Randevu Al ({liveFacilities.length})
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

          {(accountType === 'facility_owner' || isSuperAdmin) && (
            <button
              type="button"
              onClick={() => setActiveTab('owner_panel')}
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                activeTab === 'owner_panel'
                  ? 'bg-amber-400 text-slate-950'
                  : 'border border-amber-400/30 bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
              }`}
            >
              İşletme Yönetim Paneli (
              {ownerBookings.filter((b) => b.status === 'pending').length} Bekleyen)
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

      {/* SEKME 1: SAHALAR VE RANDEVU ALMA */}
      {activeTab === 'explore' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <input
              type="text"
              placeholder="Şehir, ilçe veya halı saha adı ara..."
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-[#0D1520]/90 px-4 py-2.5 text-sm text-white placeholder-slate-400"
            />

            {filteredFacilities.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#0D1520]/85 p-6 text-center text-sm text-slate-400">
                Henüz listelenecek aktif tesis bulunamadı.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredFacilities.map((fac) => {
                  const locked = isFacilitySubscriptionLocked(fac);
                  const isSelected = selectedFacility?.id === fac.id;
                  return (
                    <div
                      key={fac.id}
                      onClick={() => setSelectedFacility(fac)}
                      className={`cursor-pointer rounded-2xl border p-4 transition ${
                        isSelected
                          ? 'border-emerald-400 bg-emerald-500/10'
                          : 'border-white/10 bg-[#0D1520]/85 hover:border-white/25'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-lg font-bold text-white">{selectedFacility.name}</h3>
                            <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                              {fac.pitchFormat || '7v7'}
                            </span>
                            {locked && (
                              <span className="rounded-md bg-red-500/20 px-2 py-0.5 text-[11px] font-semibold text-red-300">
                                Abonman Pasif
                              </span>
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
                        </div>

                        <div className="text-right">
                          <div className="text-lg font-extrabold text-emerald-400">
                            {Number(fac.hourlyPrice || 0).toLocaleString('tr-TR')} TL
                          </div>
                          <div className="text-[11px] text-slate-400">saatlik ücret</div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Sağ Kolon: Randevu Oluşturma */}
          <div className="lg:col-span-5">
            <div className="sticky top-20 rounded-2xl border border-white/10 bg-[#0D1520]/95 p-5">
              {!selectedFacility ? (
                <div className="py-10 text-center text-sm text-slate-400">
                  Sol taraftan bir halı saha seçerek müsait saatleri görüntüleyin ve randevu oluşturun.
                </div>
              ) : isFacilitySubscriptionLocked(selectedFacility) ? (
                <div className="space-y-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-center">
                  <h3 className="text-base font-bold text-red-200">
                    Randevu Alımına Kapalı Tesis
                  </h3>
                  <p className="text-xs text-red-200/80">
                    Bu tesisin aylık abonman süresi dolduğu için sistem üzerinden yeni randevu alınamamaktadır.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleCreateBooking} className="space-y-4">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                      Seçili Saha
                    </span>
                    <h3 className="text-lg font
