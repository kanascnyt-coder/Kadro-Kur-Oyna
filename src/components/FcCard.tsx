import React from 'react';
import { POS_META } from '../constants/football';
import type { RosterSlot } from '../types';
import { initialsOf, safeImageUrl } from '../utils/helpers';

interface FcCardProps {
  slot: RosterSlot;
  canDrag: boolean;
  isSwapSelected: boolean;
  onClick: () => void;
  onDragStart: (e: React.DragEvent<HTMLDivElement>) => void;
  onDropSlot: (e: React.DragEvent<HTMLDivElement>) => void;
}

export function FcCard({
  slot,
  canDrag,
  isSwapSelected,
  onClick,
  onDragStart,
  onDropSlot,
}: FcCardProps) {
  const [isOver, setIsOver] = React.useState(false);
  const occupied = slot.status === 'occupied' && Boolean(slot.name);
  const posShort = POS_META[slot.pos]?.short || slot.pos;
  const posName = POS_META[slot.pos]?.name || 'Mevki';

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isOver) setIsOver(true);
  };

  const handleDragLeave = () => {
    setIsOver(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsOver(false);
    onDropSlot(e);
  };

  const ringClass = isOver
    ? 'ring-2 ring-emerald-400 scale-105 shadow-lg shadow-emerald-500/40'
    : isSwapSelected
      ? 'ring-2 ring-amber-400 scale-105 shadow-lg shadow-amber-500/40'
      : '';

  if (!occupied) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={onClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
          }
        }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`fc-card-empty ${ringClass} w-[66px] sm:w-[92px] min-h-[108px] sm:min-h-[132px] p-1.5 rounded-xl flex flex-col items-center justify-between text-center cursor-pointer select-none transition-transform duration-150 hover:-translate-y-1`}
      >
        <div className="w-full flex justify-between text-[9px] font-extrabold opacity-80">
          <span>BOŞ</span>
          <span>{posShort}</span>
        </div>
        <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-lg bg-black/30 border border-emerald-400/35 flex items-center justify-center text-lg font-bold">
          +
        </div>
        <div>
          <div className="text-[10px] font-extrabold leading-tight">KATIL</div>
          <div className="text-[8px] opacity-80">{posName}</div>
        </div>
      </div>
    );
  }

  const themeClass: Record<string, string> = {
    gold: 'fc-card-gold',
    silver: 'fc-card-silver',
    bronze: 'fc-card-bronze',
    special: 'fc-card-special',
    elite: 'fc-card-elite',
  };

  const safePhoto = safeImageUrl(slot.photoData);

  return (
    <div
      role="button"
      tabIndex={0}
      draggable={canDrag}
      onDragStart={onDragStart}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className={`${themeClass[slot.theme] || 'fc-card-gold'} ${ringClass} relative w-[66px] sm:w-[92px] min-h-[108px] sm:min-h-[132px] p-1.5 rounded-xl flex flex-col items-center justify-between text-center cursor-pointer select-none shadow-xl transition-transform duration-150 hover:-translate-y-1`}
    >
      <div className="w-full flex justify-between items-start leading-none">
        <span className="font-mono-num text-xs sm:text-sm font-extrabold">{slot.ovr || 78}</span>
        <span className="text-[9px] font-extrabold opacity-90">{posShort}</span>
      </div>

      <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-lg overflow-hidden bg-black/25 border border-white/35 flex items-center justify-center font-extrabold text-xs sm:text-sm">
        {safePhoto ? (
          <img
            src={safePhoto}
            alt={slot.name}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        ) : (
          <span>{initialsOf(slot.name)}</span>
        )}
      </div>

      <div className="w-full">
        <div className="text-[9px] sm:text-[10px] font-extrabold truncate leading-tight">
          #{slot.jersey || 1} {slot.name}
        </div>
        <div className="font-mono-num text-[7px] font-bold opacity-85 mt-0.5">
          {slot.pac || 78} HIZ · {slot.sho || 75} ŞUT
        </div>
        <div className="text-[7px] font-extrabold mt-0.5">
          {slot.paid ? 'ÖDENDİ' : 'BEKLİYOR'}
        </div>
      </div>
    </div>
  );
}
