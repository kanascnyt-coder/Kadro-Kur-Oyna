import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  ArrowLeft,
  CheckCircle2,
  CircleDollarSign,
  Copy,
  LogOut,
  Send,
  Share2,
  Trash2,
  Users,
} from 'lucide-react';
import { buildRosterTemplate, FORMATIONS, POS_META } from '../constants/football';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { ChatMessage, MatchRoom, PitchPosition, RosterSlot } from '../types';
import { formatFirestoreTimestamp, initialsOf, safeImageUrl } from '../utils/helpers';
import { FcCard } from './FcCard';
import { PlayerModal } from './PlayerModal';

interface RoomViewProps {
  roomId: string;
  onBack: () => void;
  onOpenAuth: () => void;
}

export function RoomView({ roomId, onBack, onOpenAuth }: RoomViewProps) {
  const { user, profile, isAdmin, isVerified } = useAuth();
  const { showToast } = useToast();

  const [room, setRoom] = useState<MatchRoom | null>(null);
  const [loading, setLoading] = useState(true);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [swapSourceId, setSwapSourceId] = useState<string | null>(null);
  const [dragSourceId, setDragSourceId] = useState<string | null>(null);

  const [playerModalOpen, setPlayerModalOpen] = useState(false);
  const [editingSlot, setEditingSlot] = useState<RosterSlot | null>(null);

  const [editFormation, setEditFormation] = useState('2-3-1');
  const [editCapacity, setEditCapacity] = useState<10 | 12 | 14 | 16>(14);
  const [editDate, setEditDate] = useState('');
  const [editStart, setEditStart] = useState('20:00');
  const [editEnd, setEditEnd] = useState('21:00');
  const [countdown, setCountdown] = useState('');
  const [togglingPaidId, setTogglingPaidId] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLoading(true);
    const roomRef = doc(db, 'rooms', roomId);
    const unsubRoom = onSnapshot(
      roomRef,
      (snap) => {
        if (!snap.exists()) {
          setRoom(null);
          setLoading(false);
          return;
        }
        const data = snap.data() as MatchRoom;
        setRoom(data);
        setEditFormation(data.formation || '2-3-1');
        setEditCapacity(data.capacity || 14);
        setEditDate(data.matchDate || '');
        setEditStart(data.startTime || '20:00');
        setEditEnd(data.endTime || '21:00');
        setLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `rooms/${roomId}`)
    );

    let unsubChat = () => {};
    if (user) {
      const chatQ = query(
        collection(db, 'rooms', roomId, 'messages'),
        orderBy('createdAt', 'asc'),
        limit(80)
      );
      unsubChat = onSnapshot(
        chatQ,
        (snap) => {
          const list: ChatMessage[] = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ChatMessage, 'id'>),
          }));
          setMessages(list);
          setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
        },
        (err) => {
          console.error('Room chat listener error:', err);
        }
      );
    } else {
      setMessages([]);
    }

    return () => {
      unsubRoom();
      unsubChat();
    };
  }, [roomId, user]);

  useEffect(() => {
    if (!room?.matchAt) {
      setCountdown('');
      return;
    }
    const tick = () => {
      const now = Date.now();
      if (room.matchEndAt && now >= room.matchEndAt) {
        setCountdown('Maç Tamamlandı');
      } else if (now >= room.matchAt) {
        setCountdown('Maç Şu An Oynanıyor');
      } else {
        const diff = room.matchAt - now;
        const d = Math.floor(diff / 86400000);
        const h = Math.floor((diff % 86400000) / 3600000);
        const m = Math.floor((diff % 3600000) / 60000);
        const s = Math.floor((diff % 60000) / 1000);
        setCountdown(`Başlamasına: ${d ? `${d}g ` : ''}${h}sa ${m}dk ${s}sn`);
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [room?.matchAt, room?.matchEndAt]);

  const normalizedSlots = useMemo(() => {
    if (!room) return [];
    const tpl = buildRosterTemplate(room.capacity || 14, room.formation);
    const raw = room.roster || {};
    return Object.values(tpl.slots)
      .map((base) => {
        const saved = raw[base.id];
        return saved
          ? { ...base, ...saved, id: base.id, team: base.team, pos: base.pos }
          : base;
      })
      .sort((a, b) => a.order - b.order);
  }, [room]);

  if (loading) {
    return (
      <div className="max-w-[1440px] mx-auto px-4 py-12 text-center text-sm text-slate-400">
        Maç odası yükleniyor...
      </div>
    );
  }

  if (!room) {
    return (
      <div className="max-w-[700px] mx-auto px-4 py-12">
        <div className="glass-panel rounded-3xl p-8 text-center space-y-3">
          <h2 className="text-xl font-extrabold text-white">Maç Odası Bulunamadı</h2>
          <p className="text-xs text-slate-400">Bu oda kapatılmış veya silinmiş olabilir.</p>
          <button
            type="button"
            onClick={onBack}
            className="px-5 py-2.5 rounded-xl bg-emerald-500 text-slate-950 text-xs font-extrabold"
          >
            Odalara Dön
          </button>
        </div>
      </div>
    );
  }

  const canManageRoom = Boolean(user && isVerified && (isAdmin || room.ownerUid === user.uid));
  const fieldSlots = normalizedSlots.filter((s) => s.team !== 'bench');
  const fieldOccupied = fieldSlots.filter((s) => s.status === 'occupied' && s.name).length;
  const benchSlots = normalizedSlots.filter((s) => s.team === 'bench');
  const benchOccupied = benchSlots.filter((s) => s.status === 'occupied' && s.name).length;
  const occupiedAll = normalizedSlots.filter((s) => s.status === 'occupied' && s.name);
  const mySlot = user
    ? normalizedSlots.find((s) => s.status === 'occupied' && s.uid === user.uid)
    : undefined;

  const totalPitchPrice = Number(room.pitchPrice || 0);
  const capacityFeePerPerson =
    room.capacity > 0 ? Math.ceil(totalPitchPrice / room.capacity) : 0;
  const currentSplitFeePerPerson =
    occupiedAll.length > 0 ? Math.ceil(totalPitchPrice / occupiedAll.length) : capacityFeePerPerson;
  const paidCount = occupiedAll.filter((s) => Boolean(s.paid)).length;

  const computeOccupiedCount = (map: Record<string, RosterSlot>) =>
    Object.values(map).filter(
      (s) => s && s.team !== 'bench' && s.status === 'occupied' && s.name
    ).length;

  const buildPlayerObj = (targetMeta: RosterSlot, uid: string): RosterSlot => {
    const card = profile?.savedCard;
    return {
      ...targetMeta,
      status: 'occupied',
      uid,
      name: (card?.name || profile?.name || user?.displayName || 'Oyuncu').slice(0, 35),
      jersey: Number(card?.jersey) || targetMeta.order || 10,
      ovr: Number(card?.ovr) || 78,
      pac: Number(card?.pac) || 78,
      sho: Number(card?.sho) || 75,
      pas: Number(card?.pas) || 76,
      dri: Number(card?.dri) || 78,
      def: Number(card?.def) || 68,
      phy: Number(card?.phy) || 75,
      theme: card?.theme || 'gold',
      photoData: profile?.photoData || card?.photoData || '',
      paid: false,
      joinedAt: Date.now(),
    };
  };

  /**
   * Sahadaki bir slot boşaldığında kulübedeki ilk oyuncuyu otomatik sahaya alır.
   */
  const promoteFirstBenchPlayerIfNeeded = (
    map: Record<string, RosterSlot>,
    tplSlots: Record<string, RosterSlot>,
    freedSlotMeta: RosterSlot
  ): { promotedName: string | null } => {
    if (freedSlotMeta.team === 'bench') {
      return { promotedName: null };
    }

    const occupiedBench = Object.values(tplSlots)
      .filter((b) => b.team === 'bench')
      .map((b) => map[b.id])
      .filter((s): s is RosterSlot => Boolean(s && s.status === 'occupied' && s.name))
      .sort((a, b) => (a.joinedAt || a.order) - (b.joinedAt || b.order));

    if (!occupiedBench.length) {
      return { promotedName: null };
    }

    const firstBench = occupiedBench[0];
    map[freedSlotMeta.id] = {
      ...firstBench,
      id: freedSlotMeta.id,
      team: freedSlotMeta.team,
      pos: freedSlotMeta.pos,
      order: freedSlotMeta.order,
    };

    const benchMeta = tplSlots[firstBench.id];
    map[firstBench.id] = {
      ...benchMeta,
      status: 'empty',
      uid: null,
      name: '',
      photoData: '',
      paid: false,
    };

    return { promotedName: firstBench.name };
  };

  const joinEmptySlot = async (slotId: string) => {
    if (!user || !isVerified) {
      showToast('Kadroya katılmak için doğrulanmış hesapla giriş yapmalısınız.', 'warn');
      onOpenAuth();
      return;
    }
    const targetMeta = normalizedSlots.find((s) => s.id === slotId);
    if (!targetMeta) return;

    try {
      let joinedAsBench = false;
      await runTransaction(db, async (tx) => {
        const roomRef = doc(db, 'rooms', roomId);
        const snap = await tx.get(roomRef);
        if (!snap.exists()) throw new Error('Oda bulunamadı.');
        const cur = snap.data() as MatchRoom;
        const tplSlots = buildRosterTemplate(cur.capacity || 14, cur.formation).slots;
        const map = { ...(cur.roster || {}) };

        const duplicate = Object.values(map).some(
          (s) => s && s.status === 'occupied' && s.uid === user.uid
        );
        if (duplicate) {
          throw new Error('Bu odanın kadrosunda zaten yeriniz bulunuyor.');
        }

        const currentFieldCount = Object.values(tplSlots)
          .filter((s) => s.team !== 'bench')
          .filter((s) => map[s.id]?.status === 'occupied' && map[s.id]?.name).length;

        const fieldFull = currentFieldCount >= (cur.capacity || 14);
        let chosenMeta = tplSlots[slotId] || targetMeta;

        if (fieldFull && chosenMeta.team !== 'bench') {
          const freeBenchMeta = Object.values(tplSlots)
            .filter((s) => s.team === 'bench')
            .sort((a, b) => a.order - b.order)
            .find((b) => !(map[b.id]?.status === 'occupied' && map[b.id]?.name));

          if (!freeBenchMeta) {
            throw new Error('Asıl kadro ve yedek kulübesi tamamen dolu.');
          }
          chosenMeta = freeBenchMeta;
          joinedAsBench = true;
        } else if (chosenMeta.team === 'bench') {
          joinedAsBench = true;
        }

        if (map[chosenMeta.id]?.status === 'occupied' && map[chosenMeta.id]?.name) {
          throw new Error('Bu yuva başka bir oyuncu tarafından alındı.');
        }

        map[chosenMeta.id] = buildPlayerObj(chosenMeta, user.uid);
        tx.update(roomRef, {
          roster: map,
          occupiedCount: computeOccupiedCount(map),
          updatedAt: serverTimestamp(),
        });
      });

      showToast(
        joinedAsBench
          ? 'Asıl kadro dolu; yedek listesine alındınız. Yer açılınca otomatik terfi edeceksiniz!'
          : 'Kadroya başarıyla katıldınız!',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Katılım başarısız.', 'warn');
    }
  };

  const leaveMySlot = async () => {
    if (!user || !mySlot) return;
    try {
      let promotedPlayer: string | null = null;
      await runTransaction(db, async (tx) => {
        const roomRef = doc(db, 'rooms', roomId);
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const cur = snap.data() as MatchRoom;
        const tplSlots = buildRosterTemplate(cur.capacity || 14, cur.formation).slots;
        const map = { ...(cur.roster || {}) };
        const existingSlot = map[mySlot.id];
        if (!existingSlot || existingSlot.uid !== user.uid) return;

        const baseMeta = tplSlots[mySlot.id] || mySlot;
        map[mySlot.id] = {
          ...baseMeta,
          status: 'empty',
          uid: null,
          name: '',
          photoData: '',
          paid: false,
        };

        const promo = promoteFirstBenchPlayerIfNeeded(map, tplSlots, baseMeta);
        promotedPlayer = promo.promotedName;

        tx.update(roomRef, {
          roster: map,
          occupiedCount: computeOccupiedCount(map),
          updatedAt: serverTimestamp(),
        });
      });

      showToast(
        promotedPlayer
          ? `Kadrodan ayrıldınız. Yedekten ${promotedPlayer} otomatik asıl kadroya geçti!`
          : 'Kadrodan ayrıldınız.',
        'info'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rooms/${roomId}`);
    }
  };

  const executeSwapTransaction = async (sourceId: string, targetId: string) => {
    if (!user || !isVerified || sourceId === targetId) return;
    const srcSlot = normalizedSlots.find((s) => s.id === sourceId);
    const dstSlot = normalizedSlots.find((s) => s.id === targetId);
    if (!srcSlot || !dstSlot) return;

    if (!canManageRoom) {
      if (srcSlot.uid !== user.uid || dstSlot.status === 'occupied') {
        showToast('Diğer oyuncuların yerini yalnızca oda yöneticisi değiştirebilir.', 'warn');
        return;
      }
    }

    try {
      await runTransaction(db, async (tx) => {
        const roomRef = doc(db, 'rooms', roomId);
        const snap = await tx.get(roomRef);
        if (!snap.exists()) throw new Error('Oda bulunamadı.');
        const cur = snap.data() as MatchRoom;
        const tpl = buildRosterTemplate(cur.capacity || 14, cur.formation).slots;
        const srcMeta = tpl[sourceId];
        const dstMeta = tpl[targetId];
        if (!srcMeta || !dstMeta) throw new Error('Geçersiz mevki.');

        const map = { ...(cur.roster || {}) };
        const srcVal = map[sourceId] || srcMeta;
        const dstVal = map[targetId] || dstMeta;
        if (srcVal.status !== 'occupied') return;

        map[sourceId] =
          dstVal.status === 'occupied'
            ? {
                ...dstVal,
                id: srcMeta.id,
                team: srcMeta.team,
                pos: srcMeta.pos,
                order: srcMeta.order,
              }
            : { ...srcMeta, status: 'empty', uid: null, name: '', photoData: '', paid: false };

        map[targetId] = {
          ...srcVal,
          id: dstMeta.id,
          team: dstMeta.team,
          pos: dstMeta.pos,
          order: dstMeta.order,
        };

        tx.update(roomRef, {
          roster: map,
          occupiedCount: computeOccupiedCount(map),
          updatedAt: serverTimestamp(),
        });
      });
      showToast('Taktik yerleşimi güncellendi.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Yer değiştirme başarısız.', 'error');
    }
  };

  const handleSlotClick = async (slot: RosterSlot) => {
    if (swapSourceId) {
      if (swapSourceId === slot.id) {
        setSwapSourceId(null);
        return;
      }
      const src = swapSourceId;
      setSwapSourceId(null);
      await executeSwapTransaction(src, slot.id);
      return;
    }

    if (!user) {
      showToast('Kadroya katılmak için giriş yapmalısınız.', 'warn');
      onOpenAuth();
      return;
    }

    if (slot.status !== 'occupied') {
      if (canManageRoom) {
        setEditingSlot(slot);
        setPlayerModalOpen(true);
      } else {
        await joinEmptySlot(slot.id);
      }
      return;
    }

    if (canManageRoom || slot.uid === user.uid) {
      setEditingSlot(slot);
      setPlayerModalOpen(true);
    } else {
      showToast(
        `${slot.name} (${POS_META[slot.pos]?.name || slot.pos}) · ${slot.ovr} GEN`,
        'info'
      );
    }
  };

  const handleTogglePaid = async (targetSlot: RosterSlot) => {
    if (!user || !isVerified) {
      showToast('Ödeme güncellemek için giriş yapmalısınız.', 'warn');
      onOpenAuth();
      return;
    }
    const canToggleThis = canManageRoom || targetSlot.uid === user.uid;
    if (!canToggleThis) {
      showToast('Yalnızca oda yöneticisi veya ilgili oyuncu ödeme durumunu değiştirebilir.', 'warn');
      return;
    }

    setTogglingPaidId(targetSlot.id);
    try {
      let nextPaidState = !Boolean(targetSlot.paid);
      await runTransaction(db, async (tx) => {
        const roomRef = doc(db, 'rooms', roomId);
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const cur = snap.data() as MatchRoom;
        const map = { ...(cur.roster || {}) };
        const existing = map[targetSlot.id];
        if (!existing || existing.status !== 'occupied') return;
        nextPaidState = !Boolean(existing.paid);
        map[targetSlot.id] = {
          ...existing,
          paid: nextPaidState,
        };
        tx.update(roomRef, {
          roster: map,
          updatedAt: serverTimestamp(),
        });
      });
      showToast(
        nextPaidState
          ? `${targetSlot.name} için ödeme "Ödendi" işaretlendi.`
          : `${targetSlot.name} için ödeme "Bekliyor" olarak güncellendi.`,
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rooms/${roomId}`);
    } finally {
      setTogglingPaidId(null);
    }
  };

  const handleSaveModalPlayer = async (targetSlotId: string, updated: RosterSlot) => {
    try {
      await runTransaction(db, async (tx) => {
        const roomRef = doc(db, 'rooms', roomId);
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const cur = snap.data() as MatchRoom;
        const map = { ...(cur.roster || {}), [targetSlotId]: updated };
        tx.update(roomRef, {
          roster: map,
          occupiedCount: computeOccupiedCount(map),
          updatedAt: serverTimestamp(),
        });
      });
      showToast('Oyuncu kartı kaydedildi.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rooms/${roomId}`);
    }
  };

  const handleRemoveModalPlayer = async (slotId: string) => {
    const base = normalizedSlots.find((s) => s.id === slotId);
    if (!base) return;
    try {
      let promotedPlayer: string | null = null;
      await runTransaction(db, async (tx) => {
        const roomRef = doc(db, 'rooms', roomId);
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const cur = snap.data() as MatchRoom;
        const tplSlots = buildRosterTemplate(cur.capacity || 14, cur.formation).slots;
        const map = { ...(cur.roster || {}) };
        const baseMeta = tplSlots[slotId] || base;

        map[slotId] = {
          ...baseMeta,
          status: 'empty' as const,
          uid: null,
          name: '',
          photoData: '',
          paid: false,
        };

        const promo = promoteFirstBenchPlayerIfNeeded(map, tplSlots, baseMeta);
        promotedPlayer = promo.promotedName;

        tx.update(roomRef, {
          roster: map,
          occupiedCount: computeOccupiedCount(map),
          updatedAt: serverTimestamp(),
        });
      });

      showToast(
        promotedPlayer
          ? `Oyuncu çıkarıldı; yedekten ${promotedPlayer} asıl kadroya alındı.`
          : 'Oyuncu kadrodan çıkarıldı.',
        'info'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rooms/${roomId}`);
    }
  };

  const applyFormationOrCapacity = async (newCap: 10 | 12 | 14 | 16, newForm?: string) => {
    if (!canManageRoom) return;
    const tpl = buildRosterTemplate(newCap, newForm);
    const nextRoster = { ...tpl.slots };
    (['home', 'away', 'bench'] as const).forEach((team) => {
      const currentPlayers = normalizedSlots.filter(
        (s) => s.team === team && s.status === 'occupied'
      );
      const targets = Object.values(nextRoster)
        .filter((s) => s.team === team)
        .sort((a, b) => a.order - b.order);
      currentPlayers.forEach((p, idx) => {
        if (targets[idx]) {
          nextRoster[targets[idx].id] = {
            ...p,
            id: targets[idx].id,
            pos: targets[idx].pos,
            order: targets[idx].order,
          };
        }
      });
    });

    try {
      await updateDoc(doc(db, 'rooms', roomId), {
        capacity: newCap,
        formation: tpl.formationId,
        roster: nextRoster,
        occupiedCount: computeOccupiedCount(nextRoster),
        updatedAt: serverTimestamp(),
      });
      showToast(`Taktik ${tpl.formationId} (${newCap} kişi) olarak kaydedildi.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rooms/${roomId}`);
    }
  };

  const handleScheduleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageRoom) return;
    const matchAt = new Date(`${editDate}T${editStart}`).getTime();
    const matchEndAt = new Date(`${editDate}T${editEnd}`).getTime();
    if (!Number.isFinite(matchAt) || !Number.isFinite(matchEndAt) || matchEndAt <= matchAt) {
      showToast('Bitiş saati başlama saatinden sonra olmalıdır.', 'error');
      return;
    }
    try {
      await updateDoc(doc(db, 'rooms', roomId), {
        matchDate: editDate,
        startTime: editStart,
        endTime: editEnd,
        matchAt,
        matchEndAt,
        updatedAt: serverTimestamp(),
      });
      showToast('Maç tarihi ve saati güncellendi.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rooms/${roomId}`);
    }
  };

  const handleResetRoster = async () => {
    if (!canManageRoom) return;
    const tpl = buildRosterTemplate(room.capacity || 14, room.formation);
    try {
      await updateDoc(doc(db, 'rooms', roomId), {
        roster: tpl.slots,
        occupiedCount: 0,
        updatedAt: serverTimestamp(),
      });
      showToast('Kadro sıfırlandı.', 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rooms/${roomId}`);
    }
  };

  const handleDeleteRoom = async () => {
    if (!canManageRoom) return;
    try {
      await deleteDoc(doc(db, 'rooms', roomId));
      showToast('Oda silindi.', 'info');
      onBack();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `rooms/${roomId}`);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isVerified) {
      showToast('Mesaj yazmak için doğrulanmış hesapla giriş yapın.', 'warn');
      onOpenAuth();
      return;
    }
    const text = chatText.trim();
    if (!text || text.length > 300) return;
    try {
      await addDoc(collection(db, 'rooms', roomId, 'messages'), {
        uid: user.uid,
        sender: (profile?.name || user.displayName || 'Oyuncu').slice(0, 60),
        photoData: profile?.photoData || '',
        roomId,
        text,
        createdAt: serverTimestamp(),
      });
      setChatText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `rooms/${roomId}/messages`);
    }
  };

  const handleDeleteChat = async (msgId: string) => {
    try {
      await deleteDoc(doc(db, 'rooms', roomId, 'messages', msgId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `rooms/${roomId}/messages/${msgId}`);
    }
  };

  const renderTeamRows = (team: 'home' | 'away', reverse: boolean) => {
    const order: PitchPosition[] = reverse
      ? ['FWD', 'MID', 'DEF', 'GK']
      : ['GK', 'DEF', 'MID', 'FWD'];
    const teamSlots = normalizedSlots.filter((s) => s.team === team);
    return (
      <div className="flex flex-col gap-3 relative z-10">
        {order.map((pos) => {
          const row = teamSlots.filter((s) => s.pos === pos);
          if (!row.length) return null;
          return (
            <div key={pos} className="flex justify-center items-center flex-wrap gap-1.5 sm:gap-3">
              {row.map((slot) => (
                <FcCard
                  key={slot.id}
                  slot={slot}
                  canDrag={
                    slot.status === 'occupied' &&
                    Boolean(user && (canManageRoom || slot.uid === user.uid))
                  }
                  isSwapSelected={swapSourceId === slot.id}
                  onClick={() => handleSlotClick(slot)}
                  onDragStart={(e) => {
                    setDragSourceId(slot.id);
                    e.dataTransfer.setData('text/plain', slot.id);
                  }}
                  onDropSlot={(e) => {
                    const src = e.dataTransfer.getData('text/plain') || dragSourceId;
                    setDragSourceId(null);
                    if (src && src !== slot.id) executeSwapTransaction(src, slot.id);
                  }}
                />
              ))}
            </div>
          );
        })}
      </div>
    );
  };

  const copyShareLink = async () => {
    const url = `${window.location.origin}/?room=${encodeURIComponent(room.id)}`;
    await navigator.clipboard?.writeText(url).catch(() => {});
    showToast('Oda davet linki kopyalandı.', 'success');
  };

  const buildWhatsAppShareText = () => {
    const url = `${window.location.origin}/?room=${encodeURIComponent(room.id)}`;
    const missingCount = Math.max(0, (room.capacity || 14) - fieldOccupied);
    const homeNames = normalizedSlots
      .filter((s) => s.team === 'home' && s.status === 'occupied' && s.name)
      .map((s) => `#${s.jersey} ${s.name} (${s.pos})`)
      .join(', ');
    const awayNames = normalizedSlots
      .filter((s) => s.team === 'away' && s.status === 'occupied' && s.name)
      .map((s) => `#${s.jersey} ${s.name} (${s.pos})`)
      .join(', ');
    const benchNames = benchSlots
      .filter((s) => s.status === 'occupied' && s.name)
      .map((s, idx) => `Y${idx + 1}: ${s.name}`)
      .join(', ');

    return [
      `⚽ *${room.title}* (#${room.id})`,
      `🏟️ *Saha:* ${room.pitchName} (${room.district || ''}/${room.region || ''})`,
      `📅 *Tarih & Saat:* ${room.matchDate} · ${room.startTime}-${room.endTime}`,
      `👥 *Kadro:* ${fieldOccupied}/${room.capacity} dolu${
        missingCount > 0 ? ` (${missingCount} kişi eksik!)` : ' (Tam kadro!)'
      }`,
      totalPitchPrice > 0
        ? `💸 *Ücret:* Kişi başı ~${capacityFeePerPerson} ₺ (Toplam ${totalPitchPrice} ₺)`
        : '',
      homeNames ? `🟢 *${room.homeTeam}:* ${homeNames}` : '',
      awayNames ? `🔴 *${room.awayTeam}:* ${awayNames}` : '',
      benchNames ? `🪑 *Yedek Sırası:* ${benchNames}` : '',
      `🔗 *Katıl / Kadro:* ${url}`,
    ]
      .filter(Boolean)
      .join('\n');
  };

  const handleWhatsAppShare = async () => {
    const text = buildWhatsAppShareText();
    await navigator.clipboard?.writeText(text).catch(() => {});
    const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
    showToast('WhatsApp paylaşım kartı hazırlandı ve kopyalandı.', 'success');
  };

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-5">
      {/* Room Header */}
      <div className="glass-panel rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 text-slate-200 hover:text-emerald-400 font-bold"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Odalar
            </button>
            <span>·</span>
            <span className="font-mono-num text-emerald-300 font-bold">#{room.id}</span>
            <span>·</span>
            <span className="font-mono-num text-white font-bold">
              {fieldOccupied}/{room.capacity} Dolu
            </span>
            {benchOccupied > 0 && (
              <>
                <span>·</span>
                <span className="font-mono-num text-amber-300 font-bold">
                  {benchOccupied} Yedek Sırada
                </span>
              </>
            )}
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white truncate">
            {room.title}
          </h2>
          <p className="text-xs text-slate-300">
            {room.pitchName} · {room.region} / {room.district} · {room.matchDate}{' '}
            {room.startTime}-{room.endTime}
          </p>
          {room.description && <p className="text-xs text-slate-400">{room.description}</p>}
          {countdown && (
            <p className="font-mono-num text-xs font-bold text-amber-300 pt-1">{countdown}</p>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={copyShareLink}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-emerald-500/20 border border-white/15 text-xs font-bold text-emerald-300"
          >
            <Share2 className="w-3.5 h-3.5" />
            Davet Linki
          </button>
          <button
            type="button"
            onClick={handleWhatsAppShare}
            className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold"
          >
            WhatsApp Kartı Paylaş
          </button>
          {mySlot && (
            <button
              type="button"
              onClick={leaveMySlot}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-xs font-bold text-rose-200"
            >
              <LogOut className="w-3.5 h-3.5" />
              Kadrodan Ayrıl
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: 3D Pitch + Bench + Owner Tools */}
        <div className="xl:col-span-8 space-y-5">
          <div className="glass-panel rounded-3xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-white">3D Taktik Halı Saha</h3>
                <p className="text-xs text-slate-400">
                  Boş yuvaya dokunarak kadroya katıl · Kartları sürükle-bırak veya &quot;Yer
                  Değiştir&quot; ile taktik kur
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono-num text-xs font-bold text-emerald-300">
                  Diziliş: {room.formation}
                </span>
                {swapSourceId && (
                  <button
                    type="button"
                    onClick={() => setSwapSourceId(null)}
                    className="px-3 py-1 rounded-lg bg-amber-400 text-slate-950 text-xs font-extrabold"
                  >
                    Takası İptal Et
                  </button>
                )}
              </div>
            </div>

            <div className="pitch-perspective">
              <div className="pitch-3d">
                <div className="mx-auto w-36 h-5 border-2 border-t-0 border-white/75 rounded-b-lg bg-white/5 flex items-center justify-center text-[9px] font-extrabold tracking-widest text-white/85">
                  EV SAHİBİ KALESİ
                </div>

                <div className="py-3 space-y-2">
                  <div className="text-center">
                    <span className="text-xs font-extrabold tracking-wider text-emerald-200 bg-[#090D16]/75 px-3 py-1 rounded-md border border-emerald-400/40">
                      {room.homeTeam.toUpperCase()}
                    </span>
                  </div>
                  {renderTeamRows('home', false)}
                </div>

                <div className="relative h-0.5 my-4 bg-white/75 flex items-center justify-center">
                  <div className="absolute w-16 h-16 sm:w-20 sm:h-20 rounded-full border-2 border-white/75 pointer-events-none" />
                  <span className="relative z-10 px-3 py-0.5 bg-[#09351b] border border-white/40 text-[10px] font-extrabold tracking-widest text-white rounded">
                    ORTA SAHA
                  </span>
                </div>

                <div className="py-3 space-y-2">
                  <div className="text-center">
                    <span className="text-xs font-extrabold tracking-wider text-rose-200 bg-[#090D16]/75 px-3 py-1 rounded-md border border-rose-400/40">
                      {room.awayTeam.toUpperCase()}
                    </span>
                  </div>
                  {renderTeamRows('away', true)}
                </div>

                <div className="mx-auto w-36 h-5 border-2 border-b-0 border-white/75 rounded-t-lg bg-white/5 flex items-center justify-center text-[9px] font-extrabold tracking-widest text-white/85">
                  DEPLASMAN KALESİ
                </div>
              </div>
            </div>

            {/* Bench / Waitlist */}
            <div className="rounded-2xl border border-white/10 bg-[#090D16]/75 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-extrabold text-amber-300 flex items-center gap-1.5">
                    <Users className="w-4 h-4" />
                    Yedek Kulübesi &amp; Otomatik Terfi Sırası
                  </h4>
                  <p className="text-xs text-slate-400">
                    Kadro dolduğunda sıraya giren yedekler, asıl kadrodan biri çıktığında sırayla
                    otomatik sahaya geçer.
                  </p>
                </div>
                <span className="font-mono-num text-xs font-bold text-amber-200">
                  {benchOccupied} / {benchSlots.length} Yedek
                </span>
              </div>
              <div className="flex flex-wrap gap-3 justify-center sm:justify-start">
                {benchSlots.map((slot, index) => (
                  <div key={slot.id} className="space-y-1 text-center">
                    <span className="inline-block text-[10px] font-extrabold px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-400/30">
                      Yedek #{index + 1}
                    </span>
                    <FcCard
                      slot={slot}
                      canDrag={
                        slot.status === 'occupied' &&
                        Boolean(user && (canManageRoom || slot.uid === user.uid))
                      }
                      isSwapSelected={swapSourceId === slot.id}
                      onClick={() => handleSlotClick(slot)}
                      onDragStart={(e) => {
                        setDragSourceId(slot.id);
                        e.dataTransfer.setData('text/plain', slot.id);
                      }}
                      onDropSlot={(e) => {
                        const src = e.dataTransfer.getData('text/plain') || dragSourceId;
                        setDragSourceId(null);
                        if (src && src !== slot.id) executeSwapTransaction(src, slot.id);
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Room Owner Management Tools */}
          {canManageRoom && (
            <div className="glass-panel rounded-3xl p-5 space-y-4 border-amber-400/30">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-extrabold text-amber-300">
                    Oda Yönetici Araçları
                  </h3>
                  <p className="text-xs text-slate-400">
                    Taktik, kapasite, tarih/saat ve oyuncu listesini buradan yönetin.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDeleteRoom}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/40 text-rose-200 text-xs font-bold"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Odayı Sil
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="rounded-2xl border border-white/10 bg-[#090D16]/75 p-3.5 space-y-2">
                  <label className="block text-xs font-bold text-emerald-300">
                    Taktik Dizilişi
                  </label>
                  <select
                    value={editFormation}
                    onChange={(e) => setEditFormation(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                  >
                    {(FORMATIONS[room.capacity] || FORMATIONS[14]).map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => applyFormationOrCapacity(room.capacity, editFormation)}
                    className="w-full py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-extrabold"
                  >
                    Dizilişi Kaydet
                  </button>
                </div>

                <div className="rounded-2xl border border-white/10 bg-[#090D16]/75 p-3.5 space-y-2">
                  <label className="block text-xs font-bold text-sky-300">Kadro Kapasitesi</label>
                  <select
                    value={editCapacity}
                    onChange={(e) =>
                      setEditCapacity(Number(e.target.value) as 10 | 12 | 14 | 16)
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                  >
                    <option value={10}>10 Kişi (5v5)</option>
                    <option value={12}>12 Kişi (6v6)</option>
                    <option value={14}>14 Kişi (7v7)</option>
                    <option value={16}>16 Kişi (8v8)</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => applyFormationOrCapacity(editCapacity)}
                    className="w-full py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-extrabold"
                  >
                    Kapasiteyi Güncelle
                  </button>
                </div>

                <div className="rounded-2xl border border-white/10 bg-[#090D16]/75 p-3.5 space-y-2">
                  <span className="block text-xs font-bold text-amber-300">Hızlı İşlemler</span>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSlot(null);
                      setPlayerModalOpen(true);
                    }}
                    className="w-full py-2 rounded-xl bg-amber-400 text-slate-950 text-xs font-extrabold"
                  >
                    Sahaya Oyuncu Ekle
                  </button>
                  <button
                    type="button"
                    onClick={handleResetRoster}
                    className="w-full py-2 rounded-xl bg-rose-900/60 border border-rose-500/40 text-rose-200 text-xs font-bold"
                  >
                    Kadroyu Sıfırla
                  </button>
                </div>
              </div>

              <form
                onSubmit={handleScheduleSave}
                className="rounded-2xl border border-white/10 bg-[#090D16]/75 p-3.5 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end"
              >
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Maç Tarihi</label>
                  <input
                    type="date"
                    required
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-white/15 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Başlama</label>
                  <input
                    type="time"
                    required
                    value={editStart}
                    onChange={(e) => setEditStart(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-white/15 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Bitiş</label>
                  <input
                    type="time"
                    required
                    value={editEnd}
                    onChange={(e) => setEditEnd(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-white/15 text-xs text-white"
                  />
                </div>
                <button
                  type="submit"
                  className="py-2.5 px-4 rounded-lg bg-white/10 hover:bg-emerald-500 hover:text-slate-950 text-xs font-extrabold transition"
                >
                  Zamanı Kaydet
                </button>
              </form>
            </div>
          )}
        </div>

        {/* Right: Split Fee + Player List + Payment Info + In-Room Live Chat */}
        <div className="xl:col-span-4 space-y-4">
          <div className="glass-panel rounded-3xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-white flex items-center gap-1.5">
                <CircleDollarSign className="w-4 h-4 text-emerald-400" />
                Kişi Başı Ücret &amp; Kadro Ödemesi
              </h3>
              <span className="font-mono-num text-xs font-extrabold text-emerald-300">
                {capacityFeePerPerson} ₺ / kişi
              </span>
            </div>

            {totalPitchPrice > 0 && (
              <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/10 px-3 py-2 flex items-center justify-between text-[11px] text-emerald-100">
                <span>
                  Mevcut {occupiedAll.length} kişiye bölünürse:{' '}
                  <strong className="font-mono-num">{currentSplitFeePerPerson} ₺</strong>
                </span>
                <span className="font-mono-num font-bold">
                  {paidCount}/{occupiedAll.length} Ödedi
                </span>
              </div>
            )}

            <div className="rounded-xl border border-white/10 bg-[#090D16]/75 p-3 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <div className="text-[10px] font-bold text-slate-400">
                  {room.ibanOwner ? `ÖDEME IBAN (${room.ibanOwner})` : 'ÖDEME IBAN'}
                </div>
                <div className="font-mono-num text-white truncate select-all">
                  {room.iban || 'Belirtilmedi'}
                </div>
              </div>
              {room.iban && (
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard?.writeText(room.iban || '').catch(() => {});
                    showToast('IBAN kopyalandı.', 'success');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 text-xs font-bold shrink-0"
                >
                  <Copy className="w-3 h-3" />
                  Kopyala
                </button>
              )}
            </div>

            <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
              {occupiedAll.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-4">
                  Henüz kadroya katılan oyuncu yok.
                </p>
              ) : (
                occupiedAll.map((s) => {
                  const tLabel =
                    s.team === 'home' ? room.homeTeam : s.team === 'away' ? room.awayTeam : 'Yedek';
                  const canToggleRow = Boolean(user && (canManageRoom || s.uid === user.uid));
                  return (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[#090D16]/75 border border-white/10 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">
                          #{s.jersey} {s.name}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {tLabel} · {POS_META[s.pos]?.name || s.pos} · {s.ovr} GEN
                        </div>
                      </div>

                      {canToggleRow ? (
                        <button
                          type="button"
                          disabled={togglingPaidId === s.id}
                          onClick={() => handleTogglePaid(s)}
                          title="Ödeme durumunu değiştir"
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-extrabold border transition shrink-0 ${
                            s.paid
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40 hover:bg-emerald-500/30'
                              : 'bg-amber-500/15 text-amber-300 border-amber-400/35 hover:bg-amber-500/25'
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          {s.paid ? 'ÖDENDİ' : 'ÖDENDİ YAP'}
                        </button>
                      ) : (
                        <span
                          className={`text-[10px] font-extrabold shrink-0 ${
                            s.paid ? 'text-emerald-300' : 'text-amber-300'
                          }`}
                        >
                          {s.paid ? 'ÖDENDİ' : 'BEKLİYOR'}
                        </span>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* In-Room Live Chat */}
          <div className="glass-panel rounded-3xl p-5 flex flex-col h-[420px]">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-extrabold text-white">Oda İçi Canlı Sohbet</h3>
                <p className="text-xs text-slate-400">Bu maçtaki oyuncularla anlık yazış</p>
              </div>
              <span className="text-[11px] font-bold text-emerald-300">Canlı</span>
            </div>

            <div className="flex-1 overflow-y-auto rounded-2xl bg-[#090D16]/85 border border-white/10 p-3 space-y-2.5">
              {!user ? (
                <div className="text-center py-8 space-y-2">
                  <p className="text-xs text-slate-400">
                    Oda sohbetini görmek ve yazmak için giriş yapın.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-extrabold"
                  >
                    Giriş Yap
                  </button>
                </div>
              ) : messages.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  Henüz mesaj yok. İlk mesajı siz yazın!
                </p>
              ) : (
                messages.map((m) => {
                  const mine = m.uid === user.uid;
                  const canDel = mine || canManageRoom;
                  const avatar = safeImageUrl(m.photoData);
                  return (
                    <div
                      key={m.id}
                      className={`flex ${mine ? 'justify-end' : 'justify-start'} gap-2 items-end`}
                    >
                      {!mine && (
                        <div className="w-7 h-7 rounded-lg bg-slate-800 border border-white/10 flex items-center justify-center text-[10px] font-extrabold overflow-hidden shrink-0">
                          {avatar ? (
                            <img
                              src={avatar}
                              alt={m.sender}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            initialsOf(m.sender)
                          )}
                        </div>
                      )}
                      <div
                        className={`max-w-[82%] rounded-2xl px-3.5 py-2 ${
                          mine
                            ? 'bg-emerald-500/20 border border-emerald-400/35'
                            : 'bg-slate-900 border border-white/10'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 mb-0.5">
                          <span
                            className={`text-[10px] font-extrabold ${
                              mine ? 'text-emerald-300' : 'text-sky-300'
                            }`}
                          >
                            {m.sender}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono-num text-[9px] text-slate-500">
                              {formatFirestoreTimestamp(m.createdAt)}
                            </span>
                            {canDel && (
                              <button
                                type="button"
                                onClick={() => handleDeleteChat(m.id)}
                                className="text-[10px] text-rose-400 hover:text-rose-200"
                              >
                                ✕
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="text-xs text-slate-100 whitespace-pre-wrap break-words">
                          {m.text}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={chatEndRef} />
            </div>

            <form onSubmit={handleSendChat} className="mt-3 flex gap-2">
              <input
                type="text"
                maxLength={300}
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Odaya mesaj yaz..."
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
              />
              <button
                type="submit"
                aria-label="Gönder"
                className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1"
              >
                <Send className="w-3.5 h-3.5" />
                Gönder
              </button>
            </form>
          </div>
        </div>
      </div>

      <PlayerModal
        open={playerModalOpen}
        editingSlot={editingSlot}
        allSlots={normalizedSlots}
        canManageRoom={canManageRoom}
        onClose={() => setPlayerModalOpen(false)}
        onSave={handleSaveModalPlayer}
        onRemove={handleRemoveModalPlayer}
        onStartSwap={(slotId) => {
          setSwapSourceId(slotId);
          showToast('Şimdi değiştirmek istediğiniz hedef karta veya boş yuvaya dokunun.', 'info');
        }}
      />
    </section>
  );
}
