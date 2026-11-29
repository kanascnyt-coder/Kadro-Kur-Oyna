import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  buildRosterTemplate,
  FORMATIONS,
  ISTANBUL_LOCATIONS,
} from '../constants/football';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { markPinUnlocked, randomHex, sha256Hex } from '../utils/helpers';

export interface RoomPrefillData {
  title?: string;
  facilityId?: string;
  facilityName?: string;
  cityDistrict?: string;
  region?: string;
  district?: string;
  matchDate?: string;
  matchTime?: string;
  endTime?: string;
  format?: string;
  pitchPrice?: number;
  pricePerHour?: number;
  description?: string;
}

interface CreateRoomModalProps {
  open: boolean;
  prefill?: RoomPrefillData | null;
  onClose: () => void;
  onCreated: (roomId: string) => void;
}

const VALID_CAPACITIES: Array<10 | 12 | 14 | 16> = [10, 12, 14, 16];

function normalizeTr(value?: string): string {
  return (value || '').trim().toLocaleLowerCase('tr');
}

function findMatchingRegion(rawRegion?: string): string | null {
  const target = normalizeTr(rawRegion);
  if (!target) return null;
  const keys = Object.keys(ISTANBUL_LOCATIONS);
  return keys.find((k) => normalizeTr(k) === target) || null;
}

function findMatchingDistrict(regionKey: string, rawDistrict?: string): string | null {
  const target = normalizeTr(rawDistrict);
  if (!target) return null;
  const distKeys = Object.keys(ISTANBUL_LOCATIONS[regionKey] || {});
  return distKeys.find((d) => normalizeTr(d) === target) || null;
}

function parseCapacityFromFormat(format?: string): 10 | 12 | 14 | 16 | null {
  if (!format) return null;
  const normalized = format.toLowerCase().replace(/\s+/g, '');
  if (normalized.includes('5v5') || normalized.includes('10')) return 10;
  if (normalized.includes('6v6') || normalized.includes('12')) return 12;
  if (normalized.includes('7v7') || normalized.includes('14')) return 14;
  if (normalized.includes('8v8') || normalized.includes('16')) return 16;
  return null;
}

function addOneHour(timeStr: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(timeStr.trim());
  if (!match) return '21:00';
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return '21:00';
  const nextHour = (hours + 1) % 24;
  return `${String(nextHour).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function CreateRoomModal({
  open,
  prefill,
  onClose,
  onCreated,
}: CreateRoomModalProps) {
  const { user, profile, isVerified } = useAuth();
  const { showToast } = useToast();

  const regions = Object.keys(ISTANBUL_LOCATIONS);
  const [title, setTitle] = useState('');
  const [region, setRegion] = useState(regions[0]);
  const [district, setDistrict] = useState(Object.keys(ISTANBUL_LOCATIONS[regions[0]])[0]);
  const [pitchSel, setPitchSel] = useState(
    ISTANBUL_LOCATIONS[regions[0]][Object.keys(ISTANBUL_LOCATIONS[regions[0]])[0]][0]
  );
  const [customPitch, setCustomPitch] = useState('');
  const [matchDate, setMatchDate] = useState(() => {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  });
  const [startTime, setStartTime] = useState('20:00');
  const [endTime, setEndTime] = useState('21:00');
  const [capacity, setCapacity] = useState<10 | 12 | 14 | 16>(14);
  const [formation, setFormation] = useState('2-3-1');
  const [pitchPrice, setPitchPrice] = useState(4200);
  const [homeTeam, setHomeTeam] = useState('Yeşil Yıldızlar');
  const [awayTeam, setAwayTeam] = useState('Kızıl Şahinler');
  const [pin, setPin] = useState('');
  const [ibanOwner, setIbanOwner] = useState('');
  const [iban, setIban] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);

  const districts = useMemo(() => Object.keys(ISTANBUL_LOCATIONS[region] || {}), [region]);
  const pitches = useMemo(
    () => (ISTANBUL_LOCATIONS[region] && ISTANBUL_LOCATIONS[region][district]) || [],
    [region, district]
  );
  const availableFormations = FORMATIONS[capacity] || FORMATIONS[14];

  useEffect(() => {
    if (!open || !prefill) return;

    if (typeof prefill.title === 'string' && prefill.title.trim()) {
      setTitle(prefill.title.trim().slice(0, 80));
    }

    if (typeof prefill.matchDate === 'string' && prefill.matchDate.trim()) {
      setMatchDate(prefill.matchDate.trim());
    }

    if (typeof prefill.matchTime === 'string' && prefill.matchTime.trim()) {
      const cleanStart = prefill.matchTime.trim();
      setStartTime(cleanStart);
      setEndTime(
        typeof prefill.endTime === 'string' && prefill.endTime.trim()
          ? prefill.endTime.trim()
          : addOneHour(cleanStart)
      );
    } else if (typeof prefill.endTime === 'string' && prefill.endTime.trim()) {
      setEndTime(prefill.endTime.trim());
    }

    const incomingPrice =
      typeof prefill.pitchPrice === 'number' && Number.isFinite(prefill.pitchPrice)
        ? prefill.pitchPrice
        : typeof prefill.pricePerHour === 'number' && Number.isFinite(prefill.pricePerHour)
        ? prefill.pricePerHour
        : null;

    if (incomingPrice !== null) {
      setPitchPrice(Math.max(0, Math.min(200000, incomingPrice)));
    }

    if (typeof prefill.description === 'string') {
      setDescription(prefill.description.slice(0, 300));
    }

    const parsedCap = parseCapacityFromFormat(prefill.format);
    let nextCap: 10 | 12 | 14 | 16 = capacity;
    if (parsedCap && VALID_CAPACITIES.includes(parsedCap)) {
      nextCap = parsedCap;
      setCapacity(parsedCap);
      const firstForm = (FORMATIONS[parsedCap] || FORMATIONS[14])[0];
      if (firstForm) {
        setFormation(firstForm.id);
      }
    }

    const matchedRegion = findMatchingRegion(prefill.region);
    const targetRegion = matchedRegion || region;
    const matchedDistrict = findMatchingDistrict(targetRegion, prefill.district);
    const targetDistrict =
      matchedDistrict || Object.keys(ISTANBUL_LOCATIONS[targetRegion] || {})[0] || district;

    if (matchedRegion) {
      setRegion(matchedRegion);
    }
    if (matchedDistrict) {
      setDistrict(matchedDistrict);
    }

    if (typeof prefill.facilityName === 'string' && prefill.facilityName.trim()) {
      const cleanFacility = prefill.facilityName.trim();
      const distPitches = ISTANBUL_LOCATIONS[targetRegion]?.[targetDistrict] || [];
      const matchedPitch = distPitches.find(
        (p) => normalizeTr(p) === normalizeTr(cleanFacility)
      );

      if (matchedPitch) {
        setPitchSel(matchedPitch);
        setCustomPitch('');
      } else {
        setPitchSel('__CUSTOM__');
        setCustomPitch(cleanFacility.slice(0, 80));
      }

      if (!prefill.title) {
        const formatLabel = prefill.format ? ` · ${prefill.format}` : '';
        setTitle(`${cleanFacility}${formatLabel}`.slice(0, 80));
      }
    } else if (parsedCap && !prefill.title) {
      setTitle(`${nextCap / 2}v${nextCap / 2} Maç Odası`);
    }
  }, [open, prefill]);

  if (!open) return null;

  const handleRegionChange = (nextRegion: string) => {
    setRegion(nextRegion);
    const nextDist = Object.keys(ISTANBUL_LOCATIONS[nextRegion] || {})[0] || '';
    setDistrict(nextDist);
    const nextPitch = (ISTANBUL_LOCATIONS[nextRegion]?.[nextDist] || [])[0] || '__CUSTOM__';
    setPitchSel(nextPitch);
  };

  const handleDistrictChange = (nextDist: string) => {
    setDistrict(nextDist);
    const nextPitch = (ISTANBUL_LOCATIONS[region]?.[nextDist] || [])[0] || '__CUSTOM__';
    setPitchSel(nextPitch);
  };

  const handleCapacityChange = (nextCap: 10 | 12 | 14 | 16) => {
    setCapacity(nextCap);
    const first = (FORMATIONS[nextCap] || FORMATIONS[14])[0];
    setFormation(first.id);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isVerified) {
      showToast('Oda açmak için doğrulanmış bir hesapla giriş yapmalısınız.', 'warn');
      return;
    }

    const finalPitch = (pitchSel === '__CUSTOM__' ? customPitch : pitchSel).trim();
    if (!finalPitch) {
      showToast('Lütfen saha adını girin.', 'error');
      return;
    }

    const matchAt = new Date(`${matchDate}T${startTime}`).getTime();
    const matchEndAt = new Date(`${matchDate}T${endTime}`).getTime();
    if (!Number.isFinite(matchAt) || !Number.isFinite(matchEndAt) || matchEndAt <= matchAt) {
      showToast('Bitiş saati başlama saatinden sonra olmalıdır.', 'error');
      return;
    }

    setBusy(true);
    try {
      const slug =
        finalPitch
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 18) || 'mac';
      const roomId = `${slug}-${randomHex(2)}`;
      const tpl = buildRosterTemplate(capacity, formation);

      let hasPin = false;
      let roomPinSalt = '';
      let roomPinHash = '';
      if (pin.trim()) {
        hasPin = true;
        roomPinSalt = randomHex(8);
        roomPinHash = await sha256Hex(`${roomPinSalt}:${pin.trim()}`);
      }

      const payload = {
        id: roomId,
        title: title.trim().slice(0, 80),
        region,
        district,
        pitchName: finalPitch.slice(0, 80),
        matchDate,
        startTime,
        endTime,
        matchAt,
        matchEndAt,
        capacity,
        formation: tpl.formationId,
        pitchPrice: Math.max(0, Math.min(200000, Number(pitchPrice) || 0)),
        homeTeam: (homeTeam.trim() || '1. Takım').slice(0, 40),
        awayTeam: (awayTeam.trim() || '2. Takım').slice(0, 40),
        ibanOwner: ibanOwner.trim().slice(0, 60),
        iban: iban.trim().slice(0, 45),
        description: description.trim().slice(0, 300),
        hasPin,
        roomPinSalt,
        roomPinHash,
        ownerUid: user.uid,
        ownerName: (profile?.name || user.displayName || 'Organizatör').slice(0, 60),
        occupiedCount: 0,
        roster: tpl.slots,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await setDoc(doc(db, 'rooms', roomId), payload);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `rooms/${roomId}`);
      }

      if (hasPin) markPinUnlocked(roomId, roomPinHash);
      showToast('Maç odası başarıyla oluşturuldu!', 'success');
      setTitle('');
      setCustomPitch('');
      setPin('');
      setDescription('');
      onClose();
      onCreated(roomId);
    } finally {
      setBusy(false);
    }
  };

  const perPerson = capacity > 0 ? Math.round((Number(pitchPrice) || 0) / capacity) : 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm p-4 flex items-center justify-center overflow-y-auto">
      <div className="glass-panel rounded-3xl p-6 w-full max-w-xl max-h-[90vh] overflow-y-auto space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-white">Yeni Maç Odası Oluştur</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            type="text"
            required
            minLength={2}
            maxLength={80}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Oda / Maç Adı (Örn: Cuma Akşamı 7v7)"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={region}
              onChange={(e) => handleRegionChange(e.target.value)}
              className="px-3 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
            >
              {regions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <select
              value={district}
              onChange={(e) => handleDistrictChange(e.target.value)}
              className="px-3 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
            >
              {districts.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <select
              value={pitchSel}
              onChange={(e) => setPitchSel(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
            >
              {pitches.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
              <option value="__CUSTOM__">Diğer (Saha adını kendim yazacağım)</option>
            </select>
            {pitchSel === '__CUSTOM__' && (
              <input
                type="text"
                required
                maxLength={80}
                value={customPitch}
                onChange={(e) => setCustomPitch(e.target.value)}
                placeholder="Halı saha adını yazın..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-emerald-400/50 text-sm text-white"
              />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="text-[11px] text-slate-400">Tarih</label>
              <input
                type="date"
                required
                value={matchDate}
                onChange={(e) => setMatchDate(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-400">Başlama</label>
              <input
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-400">Bitiş</label>
              <input
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="text-[11px] text-slate-400">Kapasite</label>
              <select
                value={capacity}
                onChange={(e) => handleCapacityChange(Number(e.target.value) as 10 | 12 | 14 | 16)}
                className="w-full mt-1 px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
              >
                <option value={10}>10 Kişi (5v5)</option>
                <option value={12}>12 Kişi (6v6)</option>
                <option value={14}>14 Kişi (7v7)</option>
                <option value={16}>16 Kişi (8v8)</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] text-slate-400">Taktik Diziliş</label>
              <select
                value={formation}
                onChange={(e) => setFormation(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
              >
                {availableFormations.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] text-slate-400">Toplam Saha Ücreti (₺)</label>
              <input
                type="number"
                min={0}
                max={200000}
                value={pitchPrice}
                onChange={(e) => setPitchPrice(Number(e.target.value))}
                className="w-full mt-1 px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white font-mono-num"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              maxLength={40}
              value={homeTeam}
              onChange={(e) => setHomeTeam(e.target.value)}
              placeholder="1. Takım Adı"
              className="px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
            />
            <input
              type="text"
              maxLength={40}
              value={awayTeam}
              onChange={(e) => setAwayTeam(e.target.value)}
              placeholder="2. Takım Adı"
              className="px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="password"
              maxLength={20}
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="Oda Şifresi (isteğe bağlı)"
              className="px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
            />
            <div className="px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-400/25 flex items-center justify-between text-xs">
              <span className="text-emerald-300">Kişi Başı:</span>
              <strong className="font-mono-num text-white">{perPerson} ₺</strong>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              maxLength={60}
              value={ibanOwner}
              onChange={(e) => setIbanOwner(e.target.value)}
              placeholder="IBAN Sahibi (isteğe bağlı)"
              className="px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
            />
            <input
              type="text"
              maxLength={45}
              value={iban}
              onChange={(e) => setIban(e.target.value)}
              placeholder="Ödeme IBAN (isteğe bağlı)"
              className="px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
            />
          </div>

          <textarea
            maxLength={300}
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Oda açıklaması (Örn: Krampon yasak, maçtan 15 dk önce sahada olun)"
            className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
          />

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-white/10 text-xs font-bold text-white"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition"
            >
              {busy ? 'Oluşturuluyor...' : 'Odayı Başlat'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
