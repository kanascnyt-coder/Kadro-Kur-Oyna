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
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import type {
  AnnouncementData,
  ChatMessage,
  MatchRoom,
  SponsorItem,
  Tournament,
} from '../types';

interface UserRecord {
  id: string;
  uid?: string;
  email?: string;
  displayName?: string;
  accountType?: 'player' | 'facility_owner' | string;
  role?: string;
  isAdmin?: boolean;
  facilityName?: string;
  cityDistrict?: string;
  phone?: string;
  subscriptionStatus?: string;
}

interface FacilityRecord {
  id: string;
  name?: string;
  city?: string;
  district?: string;
  managerUid?: string;
  subscription?: {
    status?: 'trial_free' | 'active' | 'past_due' | 'suspended' | string;
    planName?: string;
    monthlyPrice?: number;
    paidUntil?: string;
    lastPaymentAt?: string;
  };
}

interface PaymentLogItem {
  id: string;
  facilityId: string;
  facilityName: string;
  managerUid?: string;
  amount: number;
  currency: string;
  method: string;
  note?: string;
  createdAtLabel?: string;
}

interface AdminViewProps {
  rooms?: MatchRoom[];
  tournaments?: Tournament[];
  sponsors?: SponsorItem[];
  generalMessages?: ChatMessage[];
  announcement?: AnnouncementData | null;
  onOpenRoom?: (roomId: string) => void;
}

export const AdminView: React.FC<AdminViewProps> = ({
  rooms = [],
  tournaments = [],
  sponsors = [],
  generalMessages = [],
  announcement = null,
  onOpenRoom,
}) => {
  const { isAdmin } = useAuth();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<
    'overview' | 'businesses' | 'users' | 'payments'
  >('overview');
  const [userFilter, setUserFilter] = useState<'all' | 'player' | 'facility_owner'>('all');
  const [searchTerm, setSearchTerm] = useState('');

  const [users, setUsers] = useState<UserRecord[]>([]);
  const [facilities, setFacilities] = useState<FacilityRecord[]>([]);
  const [payments, setPayments] = useState<PaymentLogItem[]>([]);

  const [paidBillingActive, setPaidBillingActive] = useState(false);
  const [monthlyFee, setMonthlyFee] = useState<number>(1500);
  const [trialDays, setTrialDays] = useState<number>(14);
  const [savingConfig, setSavingConfig] = useState(false);

  const [selectedFacilityId, setSelectedFacilityId] = useState<string>('');
  const [paymentAmount, setPaymentAmount] = useState<number>(1500);
  const [paymentMethod, setPaymentMethod] = useState<string>('Havale / EFT');
  const [paymentNote, setPaymentNote] = useState<string>('Aylık işletme abonmanı');
  const [recordingPayment, setRecordingPayment] = useState(false);

  useEffect(() => {
    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(300)),
      (snap) => {
        setUsers(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<UserRecord, 'id'>),
          }))
        );
      },
      (err) => {
        console.warn('admin users listener:', err);
      }
    );

    const unsubFacilities = onSnapshot(
      query(collection(db, 'facilities'), limit(200)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<FacilityRecord, 'id'>),
        }));
        setFacilities(list);
        if (list.length > 0) {
          setSelectedFacilityId((prev) => prev || list[0].id);
        }
      },
      (err) => {
        console.warn('admin facilities listener:', err);
      }
    );

    const unsubBilling = onSnapshot(
      doc(db, 'platformSettings', 'billing'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as {
            paidBillingActive?: boolean;
            monthlyFee?: number;
            trialDays?: number;
          };
          setPaidBillingActive(Boolean(data.paidBillingActive));
          if (typeof data.monthlyFee === 'number') {
            setMonthlyFee(data.monthlyFee);
            setPaymentAmount(data.monthlyFee);
          }
          if (typeof data.trialDays === 'number') {
            setTrialDays(data.trialDays);
          }
        }
      },
      (err) => {
        console.warn('admin billing listener:', err);
      }
    );

    const unsubPayments = onSnapshot(
      query(collection(db, 'billingPayments'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => {
          const raw = d.data() as Omit<PaymentLogItem, 'id'> & {
            createdAt?: { toDate?: () => Date };
          };
          return {
            id: d.id,
            facilityId: raw.facilityId || '',
            facilityName: raw.facilityName || 'Tesis',
            managerUid: raw.managerUid || '',
            amount: Number(raw.amount || 0),
            currency: raw.currency || 'TRY',
            method: raw.method || 'Manuel',
            note: raw.note || '',
            createdAtLabel: raw.createdAt?.toDate
              ? raw.createdAt.toDate().toLocaleString('tr-TR')
              : 'Yeni kayıt',
          };
        });
        setPayments(list);
      },
      (err) => {
        console.warn('admin payments listener:', err);
      }
    );

    return () => {
      unsubUsers();
      unsubFacilities();
      unsubBilling();
      unsubPayments();
    };
  }, []);

  const classifiedUsers = useMemo(() => {
    return users.map((u) => {
      const isBusiness =
        u.accountType === 'facility_owner' ||
        u.role === 'facility_owner' ||
        Boolean(u.facilityName);
      return {
        ...u,
        resolvedType: isBusiness ? ('facility_owner' as const) : ('player' as const),
      };
    });
  }, [users]);

  const stats = useMemo(() => {
    const totalUsers = classifiedUsers.length;
    const businessOwners = classifiedUsers.filter(
      (u) => u.resolvedType === 'facility_owner'
    ).length;
    const normalMembers = totalUsers - businessOwners;
    const totalFacilities = facilities.length;
    const activeSubscriptions = facilities.filter(
      (f) => f.subscription?.status === 'active'
    ).length;
    const totalCollected = payments.reduce(
      (sum, p) => sum + (Number(p.amount) || 0),
      0
    );

    return {
      totalUsers,
      normalMembers,
      businessOwners,
      totalFacilities,
      activeSubscriptions,
      totalCollected,
    };
  }, [classifiedUsers, facilities, payments]);

  const filteredUsers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return classifiedUsers.filter((u) => {
      const matchesType = userFilter === 'all' || u.resolvedType === userFilter;
      const matchesQuery =
        !q ||
        (u.displayName || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.facilityName || '').toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q);
      return matchesType && matchesQuery;
    });
  }, [classifiedUsers, userFilter, searchTerm]);

  const handleSaveBillingConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await setDoc(
        doc(db, 'platformSettings', 'billing'),
        {
          paidBillingActive,
          monthlyFee: Number(monthlyFee) || 0,
          trialDays: Number(trialDays) || 0,
          currency: 'TRY',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      showToast('Platform abonelik ve aylık ücret ayarları kaydedildi.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'platformSettings/billing');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleFacilitySubscriptionStatus = async (
    facility: FacilityRecord,
    nextStatus: 'trial_free' | 'active' | 'past_due' | 'suspended'
  ) => {
    try {
      const nextDate = new Date();
      nextDate.setDate(
        nextDate.getDate() + (nextStatus === 'trial_free' ? trialDays : 30)
      );

      await updateDoc(doc(db, 'facilities', facility.id), {
        'subscription.status': nextStatus,
        'subscription.planName':
          nextStatus === 'active' ? 'Aylık İşletme Abonmanı' : 'Deneme / Başlangıç',
        'subscription.monthlyPrice': Number(monthlyFee) || 0,
        'subscription.paidUntil': nextDate.toISOString(),
        updatedAt: serverTimestamp(),
      });

      if (facility.managerUid) {
        await setDoc(
          doc(db, 'users', facility.managerUid),
          {
            accountType: 'facility_owner',
            role: 'facility_owner',
            subscriptionStatus: nextStatus,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }

      showToast(
        `${facility.name || 'Tesis'} abonelik durumu "${nextStatus}" yapıldı.`,
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `facilities/${facility.id}`);
    }
  };

  const handleRecordMonthlyPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = facilities.find((f) => f.id === selectedFacilityId);
    if (!target) {
      showToast('Lütfen ödeme alınacak tesisi seçin.', 'warn');
      return;
    }

    setRecordingPayment(true);
    try {
      const amountNum = Number(paymentAmount) || 0;
      const paidUntilDate = new Date();
      paidUntilDate.setDate(paidUntilDate.getDate() + 30);

      await addDoc(collection(db, 'billingPayments'), {
        facilityId: target.id,
        facilityName: target.name || 'Tesis',
        managerUid: target.managerUid || '',
        amount: amountNum,
        currency: 'TRY',
        method: paymentMethod,
        note: paymentNote.trim(),
        createdAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'facilities', target.id), {
        'subscription.status': 'active',
        'subscription.planName': 'Aylık İşletme Abonmanı',
        'subscription.monthlyPrice': amountNum,
        'subscription.lastPaymentAt': new Date().toISOString(),
        'subscription.paidUntil': paidUntilDate.toISOString(),
        updatedAt: serverTimestamp(),
      });

      if (target.managerUid) {
        await setDoc(
          doc(db, 'users', target.managerUid),
          {
            accountType: 'facility_owner',
            role: 'facility_owner',
            subscriptionStatus: 'active',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }

      showToast(
        `${target.name || 'Tesis'} için ${amountNum} TL aylık ödeme işlendi ve 30 gün aktif edildi.`,
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'billingPayments');
    } finally {
      setRecordingPayment(false);
    }
  };

  const handleToggleUserAccountType = async (
    targetUser: UserRecord & { resolvedType: 'player' | 'facility_owner' }
  ) => {
    const nextType =
      targetUser.resolvedType === 'facility_owner' ? 'player' : 'facility_owner';
    try {
      await setDoc(
        doc(db, 'users', targetUser.id),
        {
          accountType: nextType,
          role: nextType === 'facility_owner' ? 'facility_owner' : 'user',
          subscriptionStatus: nextType === 'facility_owner' ? 'trial_free' : 'none',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      showToast(
        `${targetUser.displayName || targetUser.email || targetUser.id} hesabı "${
          nextType === 'facility_owner' ? 'İşletme Sahibi' : 'Normal Üye'
        }" olarak güncellendi.`,
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.id}`);
    }
  };

  if (!isAdmin) {
    return (
      <section className="mx-auto max-w-3xl px-4 py-10">
        <div className="rounded-2xl border border-red-500/30 bg-[#0D1520]/90 p-6 text-center text-slate-200">
          <h2 className="text-lg font-bold text-white">Yönetici Erişimi Gerekli</h2>
          <p className="mt-2 text-sm text-slate-400">
            Bu panel yalnızca yetkili yönetici hesabıyla görüntülenebilir.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-6xl space-y-6 px-4 py-6 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5">
        <div>
          <span className="inline-block rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
            SUPER ADMIN PANELİ
          </span>
          <h1 className="mt-2 text-2xl font-bold text-white">
            Üye, İşletme ve Abonman Yönetim Merkezi
          </h1>
          <p className="text-xs text-slate-400">
            Normal üyeleri ve işletme sahiplerini ayrı takip edin, aylık abonman açın ve ödemeleri yönetin.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === 'overview'
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Genel Bakış & Ayarlar
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('businesses')}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === 'businesses'
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
            }`}
          >
            İşletmeler & Abonman ({stats.businessOwners})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === 'users'
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Üyeler ({stats.totalUsers})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('payments')}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === 'payments'
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Ödeme Kayıtları ({payments.length})
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        <div className="rounded-2xl border border-white/10 bg-[#0D1520]/85 p-4">
          <div className="text-xs text-slate-400">Toplam Üye</div>
          <div className="mt-1 text-2xl font-bold text-white">{stats.totalUsers}</div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0D1520]/85 p-4">
          <div className="text-xs text-slate-400">Normal Oyuncu Üye</div>
          <div className="mt-1 text-2xl font-bold text-sky-400">
            {stats.normalMembers}
          </div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0D1520]/85 p-4">
          <div className="text-xs text-slate-400">İşletme Sahibi</div>
          <div className="mt-1 text-2xl font-bold text-emerald-400">
            {stats.businessOwners}
          </div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0D1520]/85 p-4">
          <div className="text-xs text-slate-400">Tesis / Aktif Abonman</div>
          <div className="mt-1 text-2xl font-bold text-amber-300">
            {stats.totalFacilities} / {stats.activeSubscriptions}
          </div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0D1520]/85 p-4">
          <div className="text-xs text-slate-400">Kaydedilen Tahsilat</div>
          <div className="mt-1 text-2xl font-bold text-emerald-300">
            {stats.totalCollected.toLocaleString('tr-TR')} TL
          </div>
        </div>
      </div>

      {activeTab === 'overview' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleSaveBillingConfig}
            className="space-y-4 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5"
          >
            <h2 className="text-base font-bold text-white">
              Aylık Abonman Sistemi Ayarları
            </h2>
            <p className="text-xs text-slate-400">
              Ücretli abonman zorunluluğunu açıp kapatabilir, varsayılan aylık ücreti ve deneme süresini belirleyebilirsiniz.
            </p>

            <label className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-900/70 p-3 text-sm">
              <span>Ücretli Abonman Kontrolü Aktif Olsun</span>
              <input
                type="checkbox"
                checked={paidBillingActive}
                onChange={(e) => setPaidBillingActive(e.target.checked)}
                className="h-4 w-4 accent-emerald-500"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  Aylık Ücret (TL)
                </label>
                <input
                  type="number"
                  min={0}
                  value={monthlyFee}
                  onChange={(e) => setMonthlyFee(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  Deneme Süresi (Gün)
                </label>
                <input
                  type="number"
                  min={0}
                  value={trialDays}
                  onChange={(e) => setTrialDays(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingConfig}
              className="w-full rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
            >
              {savingConfig ? 'Kaydediliyor...' : 'Abonelik Ayarlarını Kaydet'}
            </button>
          </form>

          <form
            onSubmit={handleRecordMonthlyPayment}
            className="space-y-4 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5"
          >
            <h2 className="text-base font-bold text-white">
              İşletmeden Aylık Ödeme Al & Süre Uzat
            </h2>
            <p className="text-xs text-slate-400">
              Ödeme aldığınız işletmeyi seçin; tahsilat kaydı düşülür ve abonmanı 30 gün aktif olarak güncellenir.
            </p>

            <div>
              <label className="mb-1 block text-xs text-slate-400">Tesis Seçin</label>
              <select
                value={selectedFacilityId}
                onChange={(e) => setSelectedFacilityId(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
              >
                <option value="">Tesis seçiniz...</option>
                {facilities.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name || f.id} ({f.subscription?.status || 'trial_free'})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-slate-400">Tutar (TL)</label>
                <input
                  type="number"
                  min={0}
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">Ödeme Yöntemi</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                >
                  <option value="Havale / EFT">Havale / EFT</option>
                  <option value="Kart / Sanal POS">Kart / Sanal POS</option>
                  <option value="Nakit">Nakit</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">
                Açıklama / Dekont Notu
              </label>
              <input
                type="text"
                value={paymentNote}
                onChange={(e) => setPaymentNote(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
              />
            </div>

            <button
              type="submit"
              disabled={recordingPayment || facilities.length === 0}
              className="w-full rounded-xl bg-sky-400 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-sky-300 disabled:opacity-60"
            >
              {recordingPayment
                ? 'İşleniyor...'
                : 'Ödemeyi İşle ve 30 Gün Abonman Aç'}
            </button>
          </form>
        </div>
      )}

      {activeTab === 'businesses' && (
        <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5">
          <h2 className="text-base font-bold text-white">
            İşletmeler ve Abonman Durumları
          </h2>
          {facilities.length === 0 ? (
            <p className="text-xs text-slate-400">Henüz kayıtlı tesis bulunmuyor.</p>
          ) : (
            <div className="space-y-2.5">
              {facilities.map((fac) => {
                const status = fac.subscription?.status || 'trial_free';
                return (
                  <div
                    key={fac.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-900/75 p-3.5"
                  >
                    <div>
                      <div className="font-semibold text-white">
                        {fac.name || 'İsimsiz Tesis'}{' '}
                        <span className="ml-2 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                          {status}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400">
                        {fac.city || '-'} / {fac.district || '-'} · Vade:{' '}
                        {fac.subscription?.paidUntil
                          ? new Date(fac.subscription.paidUntil).toLocaleDateString(
                              'tr-TR'
                            )
                          : 'Belirlenmedi'}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleFacilitySubscriptionStatus(fac, 'active')}
                        className="rounded-lg bg-emerald-500 px-2.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                      >
                        Aylık Aktif (+30g)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleFacilitySubscriptionStatus(fac, 'trial_free')
                        }
                        className="rounded-lg bg-slate-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-600"
                      >
                        Deneme
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleFacilitySubscriptionStatus(fac, 'suspended')
                        }
                        className="rounded-lg bg-red-500/20 px-2.5 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/30"
                      >
                        Askıya Al
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'users' && (
        <div className="space-y-4 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setUserFilter('all')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  userFilter === 'all'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                Tümü ({stats.totalUsers})
              </button>
              <button
                type="button"
                onClick={() => setUserFilter('player')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  userFilter === 'player'
                    ? 'bg-sky-400 text-slate-950'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                Normal Üyeler ({stats.normalMembers})
              </button>
              <button
                type="button"
                onClick={() => setUserFilter('facility_owner')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  userFilter === 'facility_owner'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                İşletme Sahipleri ({stats.businessOwners})
              </button>
            </div>

            <input
              type="text"
              placeholder="Ad, e-posta veya tesis ara..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
            />
          </div>

          <div className="space-y-2">
            {filteredUsers.map((u) => (
              <div
                key={u.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-900/75 p-3"
              >
                <div>
                  <div className="text-sm font-semibold text-white">
                    {u.displayName || 'İsimsiz Kullanıcı'}{' '}
                    <span
                      className={`ml-2 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                        u.resolvedType === 'facility_owner'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-sky-500/20 text-sky-300'
                      }`}
                    >
                      {u.resolvedType === 'facility_owner'
                        ? 'İşletme Sahibi'
                        : 'Normal Üye'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400">
                    {u.email || u.id}
                    {u.facilityName ? ` · Tesis: ${u.facilityName}` : ''}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleToggleUserAccountType(u)}
                  className="rounded-lg border border-slate-600 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                >
                  {u.resolvedType === 'facility_owner'
                    ? 'Normal Üyeye Çevir'
                    : 'İşletme Sahibi Yap'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'payments' && (
        <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0D1520]/90 p-5">
          <h2 className="text-base font-bold text-white">Abonman Ödeme Geçmişi</h2>
          {payments.length === 0 ? (
            <p className="text-xs text-slate-400">Henüz kayıtlı ödeme bulunmuyor.</p>
          ) : (
            <div className="space-y-2">
              {payments.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900/75 p-3 text-xs"
                >
                  <div>
                    <span className="font-bold text-white">{p.facilityName}</span> ·{' '}
                    {p.method}
                    {p.note ? ` · ${p.note}` : ''}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-slate-400">{p.createdAtLabel}</span>
                    <span className="font-bold text-emerald-300">
                      +{Number(p.amount).toLocaleString('tr-TR')} {p.currency}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#0D1520]/70 px-4 py-3 text-xs text-slate-400">
        <div>
          Odalar: {rooms.length} · Turnuvalar: {tournaments.length} · Sponsorlar:{' '}
          {sponsors.length} · Sohbet: {generalMessages.length}
          {announcement?.title ? ` · Duyuru: ${announcement.title}` : ''}
        </div>
        {onOpenRoom && rooms[0]?.id && (
          <button
            type="button"
            onClick={() => onOpenRoom(rooms[0].id)}
            className="text-emerald-400 hover:underline"
          >
            İlk Odayı Aç
          </button>
        )}
      </div>
    </section>
  );
};

export default AdminView;
