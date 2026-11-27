import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { MatchRoom } from '../types';
import { markPinUnlocked, sha256Hex } from '../utils/helpers';

interface PinModalProps {
  room: MatchRoom | null;
  onClose: () => void;
  onUnlocked: (roomId: string) => void;
}

export function PinModal({ room, onClose, onUnlocked }: PinModalProps) {
  const [pinInput, setPinInput] = useState('');
  const [error, setError] = useState('');

  if (!room) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (room.hasPin && room.roomPinHash) {
      const check = await sha256Hex(`${room.roomPinSalt || ''}:${pinInput.trim()}`);
      if (check !== room.roomPinHash) {
        setError('Oda şifresi hatalı.');
        return;
      }
      markPinUnlocked(room.id, room.roomPinHash);
    }
    setPinInput('');
    onUnlocked(room.id);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm p-4 flex items-center justify-center">
      <div className="glass-panel rounded-3xl p-6 w-full max-w-sm space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold text-white">Şifreli Maç Odası</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/10 text-white flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-slate-300">
          &quot;{room.title}&quot; odasına girmek için oda şifresini girin.
        </p>
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            type="password"
            required
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="Oda şifresi"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white"
          />
          {error && <p className="text-xs text-rose-300">{error}</p>}
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 text-xs font-extrabold"
          >
            Giriş Yap
          </button>
        </form>
      </div>
    </div>
  );
}
