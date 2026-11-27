import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { POS_META } from '../constants/football';
import { useToast } from '../contexts/ToastContext';
import type { CardTheme, RosterSlot } from '../types';
import { compressImageFile } from '../utils/helpers';

interface PlayerModalProps {
  open: boolean;
  editingSlot: RosterSlot | null;
  allSlots: RosterSlot[];
  canManageRoom: boolean;
  onClose: () => void;
  onSave: (targetSlotId: string, updated: RosterSlot) => Promise<void>;
  onRemove: (slotId: string) => Promise<void>;
  onStartSwap: (slotId: string) => void;
}

export function PlayerModal({
  open,
  editingSlot,
  allSlots,
  canManageRoom,
  onClose,
  onSave,
  onRemove,
  onStartSwap,
}: PlayerModalProps) {
  const { showToast } = useToast();
  const emptySlots = allSlots.filter((s) => s.status !== 'occupied');

  const [targetId, setTargetId] = useState('');
  const [name, setName] = useState('');
  const [jersey, setJersey] = useState(10);
  const [theme, setTheme] = useState<CardTheme>('gold');
  const [ovr, setOvr] = useState(80);
  const [pac, setPac] = useState(80);
  const [sho, setSho] = useState(78);
  const [pas, setPas] = useState(79);
  const [dri, setDri] = useState(81);
  const [def, setDef] = useState(65);
  const [phy, setPhy] = useState(76);
  const [photoData, setPhotoData] = useState('');
  const [paid, setPaid] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingSlot) {
      const occ = editingSlot.status === 'occupied';
      setTargetId(editingSlot.id);
      setName(occ ? editingSlot.name : '');
      setJersey(editingSlot.jersey || 10);
      setTheme(editingSlot.theme || 'gold');
      setOvr(editingSlot.ovr || 78);
      setPac(editingSlot.pac || 78);
      setSho(editingSlot.sho || 75);
      setPas(editingSlot.pas || 76);
      setDri(editingSlot.dri || 78);
      setDef(editingSlot.def || 68);
      setPhy(editingSlot.phy || 75);
      setPhotoData(editingSlot.photoData || '');
      setPaid(Boolean(editingSlot.paid));
    } else {
      setTargetId(emptySlots[0]?.id || '');
      setName('');
      setJersey(10);
      setTheme('gold');
      setOvr(80);
      setPac(80);
      setSho(78);
      setPas(79);
      setDri(81);
      setDef(65);
      setPhy(76);
      setPhotoData('');
      setPaid(false);
    }
  }, [open, editingSlot]);

  if (!open) return null;

  const isOccupied = editingSlot?.status === 'occupied';

  const handlePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 300);
      setPhotoData(compressed);
      showToast('Oyuncu fotoğrafı hazır.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Fotoğraf yüklenemedi.', 'error');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedId = editingSlot ? editingSlot.id : targetId;
    const base = allSlots.find((s) => s.id === resolvedId);
    if (!base || !name.trim()) return;

    setBusy(true);
    try {
      await onSave(resolvedId, {
        ...base,
        status: 'occupied',
        uid: base.uid || null,
        name: name.trim().slice(0, 35),
        jersey: Math.max(1, Math.min(99, Number(jersey) || 10)),
        theme,
        ovr: Math.max(40, Math.min(99, Number(ovr) || 78)),
        pac: Math.max(1, Math.min(99, Number(pac) || 78)),
        sho: Math.max(1, Math.min(99, Number(sho) || 75)),
        pas: Math.max(1, Math.min(99, Number(pas) || 76)),
        dri: Math.max(1, Math.min(99, Number(dri) || 78)),
        def: Math.max(1, Math.min(99, Number(def) || 68)),
        phy: Math.max(1, Math.min(99, Number(phy) || 75)),
        photoData,
        paid: canManageRoom ? paid : Boolean(base.paid),
      });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm p-4 flex items-center justify-center overflow-y-auto">
      <div className="glass-panel rounded-3xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold text-white">
            {isOccupied ? `${editingSlot?.name} — Kart Düzenle` : 'Sahaya Oyuncu Ekle'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="w-8 h-8 rounded-lg bg-white/10 text-white flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="text-[11px] text-slate-400">Ad Soyad</label>
              <input
                type="text"
                required
                maxLength={35}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-400">Forma No</label>
              <input
                type="number"
                min={1}
                max={99}
                value={jersey}
                onChange={(e) => setJersey(Number(e.target.value))}
                className="w-full mt-1 px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white font-mono-num"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-400">Hedef Mevki</label>
              {editingSlot ? (
                <div className="mt-1 px-3 py-2 rounded-xl bg-[#090D16]/70 border border-white/10 text-xs text-slate-300">
                  {editingSlot.team === 'bench'
                    ? 'Yedek'
                    : editingSlot.team === 'home'
                      ? '1. Takım'
                      : '2. Takım'}{' '}
                  · {POS_META[editingSlot.pos]?.name || editingSlot.pos}
                </div>
              ) : (
                <select
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                  className="w-full mt-1 px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                >
                  {emptySlots.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.team === 'bench'
                        ? 'Yedek'
                        : s.team === 'home'
                          ? '1. Takım'
                          : '2. Takım'}{' '}
                      · {POS_META[s.pos]?.name || s.pos}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div>
              <label className="text-[11px] text-slate-400">Kart Teması</label>
              <select
                value={theme}
                onChange={(e) => setTheme(e.target.value as CardTheme)}
                className="w-full mt-1 px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
              >
                <option value="gold">Gold</option>
                <option value="silver">Silver</option>
                <option value="bronze">Bronze</option>
                <option value="special">Special</option>
                <option value="elite">Elite</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
            {(
              [
                ['GEN', ovr, setOvr, 40],
                ['HIZ', pac, setPac, 1],
                ['ŞUT', sho, setSho, 1],
                ['PAS', pas, setPas, 1],
                ['DRİ', dri, setDri, 1],
                ['DEF', def, setDef, 1],
                ['FİZ', phy, setPhy, 1],
              ] as [string, number, (v: number) => void, number][]
            ).map(([label, val, setter, minVal]) => (
              <div key={label}>
                <label className="text-[10px] text-slate-400">{label}</label>
                <input
                  type="number"
                  min={minVal}
                  max={99}
                  value={val}
                  onChange={(e) => setter(Number(e.target.value))}
                  className="w-full px-2 py-1.5 rounded-lg bg-[#090D16] border border-white/15 text-xs text-white font-mono-num"
                />
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="cursor-pointer px-3 py-2 rounded-xl bg-slate-900 border border-white/15 text-xs font-bold text-emerald-300">
              Fotoğraf Seç (Opsiyonel)
              <input type="file" accept="image/*" className="hidden" onChange={handlePhoto} />
            </label>
            {photoData && (
              <button
                type="button"
                onClick={() => setPhotoData('')}
                className="text-xs text-slate-400 underline"
              >
                Fotoğrafı Kaldır
              </button>
            )}
            {canManageRoom && (
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={paid}
                  onChange={(e) => setPaid(e.target.checked)}
                />
                Ödeme Alındı
              </label>
            )}
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="submit"
              disabled={busy}
              className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition"
            >
              Kaydet
            </button>
            {isOccupied && editingSlot && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onStartSwap(editingSlot.id);
                    onClose();
                  }}
                  className="px-3 py-2.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-extrabold"
                >
                  Yer Değiştir
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onRemove(editingSlot.id);
                    onClose();
                  }}
                  className="px-3 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-bold"
                >
                  Çıkar
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
