import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { Award, Plus, Trash2, Trophy, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { Tournament, TournamentMatch } from '../types';
import { randomHex } from '../utils/helpers';

interface TournamentsViewProps {
  tournaments: Tournament[];
  onOpenAuth: () => void;
}

interface StandingRow {
  id: string;
  name: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  gd: number;
  pts: number;
}

export function TournamentsView({ tournaments, onOpenAuth }: TournamentsViewProps) {
  const { user, profile, isAdmin, isVerified } = useAuth();
  const { showToast } = useToast();

  const [selectedId, setSelectedId] = useState<string>('');
  const [createOpen, setCreateOpen] = useState(false);
  const [ctTitle, setCtTitle] = useState('');
  const [ctLocation, setCtLocation] = useState('');
  const [ctTeamsBulk, setCtTeamsBulk] = useState('');

  const [newTeamName, setNewTeamName] = useState('');
  const [playerTeamId, setPlayerTeamId] = useState('');
  const [newPlayerName, setNewPlayerName] = useState('');
  const [scoreDrafts, setScoreDrafts] = useState<Record<string, { h: string; a: string }>>({});

  useEffect(() => {
    if (!selectedId && tournaments.length > 0) {
      setSelectedId(tournaments[0].id);
    } else if (selectedId && !tournaments.some((t) => t.id === selectedId)) {
      setSelectedId(tournaments[0]?.id || '');
    }
  }, [tournaments, selectedId]);

  const activeTournament = useMemo(
    () => tournaments.find((t) => t.id === selectedId) || null,
    [tournaments, selectedId]
  );

  useEffect(() => {
    if (!activeTournament) return;
    const teamIds = Object.keys(activeTournament.teams || {});
    if (teamIds.length && (!playerTeamId || !activeTournament.teams[playerTeamId])) {
      setPlayerTeamId(teamIds[0]);
    }
    const drafts: Record<string, { h: string; a: string }> = {};
    Object.entries(activeTournament.matches || {}).forEach(([mid, m]) => {
      drafts[mid] = {
        h: m.homeScore !== null && m.homeScore !== undefined ? String(m.homeScore) : '',
        a: m.awayScore !== null && m.awayScore !== undefined ? String(m.awayScore) : '',
      };
    });
    setScoreDrafts(drafts);
  }, [activeTournament]);

  const standings: StandingRow[] = useMemo(() => {
    if (!activeTournament) return [];
    const map: Record<string, StandingRow> = {};
    Object.entries(activeTournament.teams || {}).forEach(([id, tm]) => {
      map[id] = {
        id,
        name: tm.name,
        played: 0,
        won: 0,
        drawn: 0,
        lost: 0,
        gf: 0,
        ga: 0,
        gd: 0,
        pts: 0,
      };
    });

    Object.values(activeTournament.matches || {}).forEach((m) => {
      if (!m.played) return;
      const hs = Number(m.homeScore);
      const as = Number(m.awayScore);
      const home = map[m.homeTeamId];
      const away = map[m.awayTeamId];
      if (!home || !away || !Number.isFinite(hs) || !Number.isFinite(as)) return;

      home.played++;
      away.played++;
      home.gf += hs;
      home.ga += as;
      away.gf += as;
      away.ga += hs;

      if (hs > as) {
        home.won++;
        home.pts += 3;
        away.lost++;
      } else if (hs < as) {
        away.won++;
        away.pts += 3;
        home.lost++;
      } else {
        home.drawn++;
        away.drawn++;
        home.pts += 1;
        away.pts += 1;
      }
    });

    return Object.values(map)
      .map((r) => ({ ...r, gd: r.gf - r.ga }))
      .sort((a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf || a.name.localeCompare(b.name, 'tr'));
  }, [activeTournament]);

  const canManage = Boolean(
    activeTournament &&
      user &&
      isVerified &&
      (isAdmin || (activeTournament.ownerUid === user.uid && activeTournament.status !== 'completed'))
  );

  const handleCreateTournament = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isVerified) {
      showToast('Turnuva oluşturmak için doğrulanmış hesapla giriş yapmalısınız.', 'warn');
      onOpenAuth();
      return;
    }
    const lines = ctTeamsBulk
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 16);

    const teams: Record<string, { name: string; players: string[] }> = {};
    lines.forEach((name) => {
      teams[`t_${randomHex(3)}`] = { name: name.slice(0, 40), players: [] };
    });

    try {
      const ref = await addDoc(collection(db, 'tournaments'), {
        title: ctTitle.trim().slice(0, 80),
        location: ctLocation.trim().slice(0, 80),
        status: 'active',
        ownerUid: user.uid,
        ownerName: (profile?.name || user.displayName || 'Organizatör').slice(0, 60),
        teams,
        matches: {},
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCtTitle('');
      setCtLocation('');
      setCtTeamsBulk('');
      setCreateOpen(false);
      setSelectedId(ref.id);
      showToast('Turnuva oluşturuldu!', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'tournaments');
    }
  };

  const handleAddTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTournament || !canManage || !newTeamName.trim()) return;
    const tid = `t_${randomHex(3)}`;
    const nextTeams = {
      ...(activeTournament.teams || {}),
      [tid]: { name: newTeamName.trim().slice(0, 40), players: [] },
    };
    try {
      await updateDoc(doc(db, 'tournaments', activeTournament.id), {
        teams: nextTeams,
        updatedAt: serverTimestamp(),
      });
      setNewTeamName('');
      showToast('Takım turnuvaya eklendi.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tournaments/${activeTournament.id}`);
    }
  };

  const handleAddPlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTournament || !canManage || !playerTeamId || !newPlayerName.trim()) return;
    const targetTeam = activeTournament.teams[playerTeamId];
    if (!targetTeam) return;

    const nextTeams = {
      ...activeTournament.teams,
      [playerTeamId]: {
        ...targetTeam,
        players: [...(targetTeam.players || []), newPlayerName.trim().slice(0, 40)],
      },
    };
    try {
      await updateDoc(doc(db, 'tournaments', activeTournament.id), {
        teams: nextTeams,
        updatedAt: serverTimestamp(),
      });
      setNewPlayerName('');
      showToast('Oyuncu takım kadrosuna eklendi.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tournaments/${activeTournament.id}`);
    }
  };

  const handleGenerateFixtures = async () => {
    if (!activeTournament || !canManage) return;
    const ids = Object.keys(activeTournament.teams || {});
    if (ids.length < 2) {
      showToast('Fikstür için en az 2 takım eklemelisiniz.', 'warn');
      return;
    }

    const matches: Record<string, TournamentMatch> = {};
    const list = [...ids];
    if (list.length % 2 !== 0) list.push('__BYE__');
    const rounds = list.length - 1;
    const half = list.length / 2;

    for (let r = 0; r < rounds; r++) {
      for (let i = 0; i < half; i++) {
        const home = list[i];
        const away = list[list.length - 1 - i];
        if (home !== '__BYE__' && away !== '__BYE__') {
          const mid = `m_${r + 1}_${i + 1}`;
          matches[mid] = {
            id: mid,
            round: r + 1,
            homeTeamId: home,
            awayTeamId: away,
            homeScore: null,
            awayScore: null,
            played: false,
          };
        }
      }
      list.splice(1, 0, list.pop()!);
    }

    try {
      await updateDoc(doc(db, 'tournaments', activeTournament.id), {
        matches,
        updatedAt: serverTimestamp(),
      });
      showToast('Fikstür oluşturuldu!', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tournaments/${activeTournament.id}`);
    }
  };

  const handleSaveScore = async (matchId: string) => {
    if (!activeTournament || !canManage || !user) return;
    const draft = scoreDrafts[matchId];
    const hs = Number(draft?.h);
    const as = Number(draft?.a);
    if (!Number.isInteger(hs) || hs < 0 || hs > 99 || !Number.isInteger(as) || as < 0 || as > 99) {
      showToast('Geçerli bir skor girin (0-99).', 'error');
      return;
    }
    const existingMatch = activeTournament.matches[matchId];
    if (!existingMatch) return;

    const nextMatches = {
      ...activeTournament.matches,
      [matchId]: {
        ...existingMatch,
        homeScore: hs,
        awayScore: as,
        played: true,
      },
    };

    try {
      await updateDoc(doc(db, 'tournaments', activeTournament.id), {
        matches: nextMatches,
        updatedAt: serverTimestamp(),
      });
      const homeName = activeTournament.teams[existingMatch.homeTeamId]?.name || 'Ev Sahibi';
      const awayName = activeTournament.teams[existingMatch.awayTeamId]?.name || 'Deplasman';
      await addDoc(collection(db, 'matchHistory'), {
        title: `${activeTournament.title} · ${existingMatch.round}. Hafta`,
        homeTeam: homeName.slice(0, 45),
        awayTeam: awayName.slice(0, 45),
        homeScore: hs,
        awayScore: as,
        pitchName: activeTournament.location || '',
        tournamentId: activeTournament.id,
        recordedByUid: user.uid,
        playedAt: new Date().toLocaleDateString('tr-TR'),
        createdAt: serverTimestamp(),
      });
      showToast('Maç sonucu kaydedildi ve puan tablosu güncellendi.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tournaments/${activeTournament.id}`);
    }
  };

  const handleToggleCompleted = async () => {
    if (!activeTournament || !user || !isVerified) return;
    if (!isAdmin && activeTournament.ownerUid !== user.uid) return;
    if (activeTournament.status === 'completed' && !isAdmin) {
      showToast('Tamamlanan bir turnuvayı yalnızca yöneticiler yeniden açabilir.', 'warn');
      return;
    }
    const nextStatus = activeTournament.status === 'completed' ? 'active' : 'completed';
    try {
      await updateDoc(doc(db, 'tournaments', activeTournament.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      showToast(
        nextStatus === 'completed'
          ? 'Turnuva tamamlandı ve şampiyon ilan edildi!'
          : 'Turnuva yeniden aktifleştirildi.',
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tournaments/${activeTournament.id}`);
    }
  };

  const handleDeleteTournament = async () => {
    if (!activeTournament || !user || !isVerified) return;
    if (!isAdmin && activeTournament.ownerUid !== user.uid) return;
    try {
      await deleteDoc(doc(db, 'tournaments', activeTournament.id));
      showToast('Turnuva silindi.', 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `tournaments/${activeTournament.id}`);
    }
  };

  const leader = standings[0];
  const matchesList = activeTournament
    ? Object.values(activeTournament.matches || {}).sort((a, b) => a.round - b.round)
    : [];

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header */}
      <div className="glass-panel rounded-3xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold text-amber-300">Lig ve Şampiyonluk Yönetimi</p>
          <h2 className="font-display text-3xl font-extrabold text-white mt-0.5">
            Turnuva Merkezi
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Turnuva kur, takım ekle, fikstür üret ve 3 / 1 / 0 puanlı canlı puan tablosunu yönet.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white min-w-[210px]"
          >
            <option value="">Turnuva Seçin ({tournaments.length})</option>
            {tournaments.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} ({Object.keys(t.teams || {}).length} Takım)
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              if (!user) {
                showToast('Turnuva oluşturmak için giriş yapmalısınız.', 'warn');
                onOpenAuth();
                return;
              }
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold"
          >
            <Plus className="w-4 h-4" />
            Yeni Turnuva
          </button>
        </div>
      </div>

      {!activeTournament ? (
        <div className="glass-panel rounded-3xl p-10 text-center space-y-3">
          <Trophy className="w-10 h-10 text-amber-300 mx-auto" />
          <h3 className="text-lg font-extrabold text-white">Henüz bir turnuva seçilmedi</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Yukarıdan mevcut bir turnuva seçebilir veya yeni bir halı saha ligi başlatabilirsiniz.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Champion / Leader Banner */}
          {leader && (
            <div className="glass-panel rounded-3xl p-5 border-amber-400/35 bg-gradient-to-r from-amber-500/15 via-[#101827] to-emerald-500/15 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-amber-400/20 border border-amber-400/45 flex items-center justify-center text-amber-300">
                  <Award className="w-7 h-7" />
                </div>
                <div>
                  <div className="text-xs font-extrabold text-amber-300">
                    {activeTournament.status === 'completed'
                      ? 'Turnuva Şampiyonu'
                      : 'Güncel Lider'}
                  </div>
                  <h3 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
                    {leader.name}
                  </h3>
                  <p className="font-mono-num text-xs text-slate-300">
                    {leader.pts} Puan · {leader.won}G {leader.drawn}B {leader.lost}M · Averaj:{' '}
                    {leader.gd >= 0 ? `+${leader.gd}` : leader.gd}
                  </p>
                </div>
              </div>
              <span className="text-xs font-extrabold text-emerald-300">
                {activeTournament.status === 'completed' ? 'Tamamlandı' : 'Devam Ediyor'}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left: Management + Fixtures */}
            <div className="lg:col-span-7 space-y-5">
              {(canManage || (user && isAdmin)) && (
                <div className="glass-panel rounded-3xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-emerald-300">Turnuva Yönetimi</h3>
                    <div className="flex flex-wrap gap-2">
                      {canManage && (
                        <button
                          type="button"
                          onClick={handleGenerateFixtures}
                          className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-extrabold"
                        >
                          Otomatik Fikstür Üret
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleToggleCompleted}
                        className="px-3 py-1.5 rounded-lg bg-amber-400/20 border border-amber-400/40 text-amber-200 text-xs font-bold"
                      >
                        {activeTournament.status === 'completed'
                          ? 'Turnuvayı Yeniden Aç'
                          : 'Turnuvayı Tamamla'}
                      </button>
                      <button
                        type="button"
                        onClick={handleDeleteTournament}
                        aria-label="Turnuvayı sil"
                        className="px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-200 text-xs font-bold"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {canManage && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <form
                        onSubmit={handleAddTeam}
                        className="rounded-2xl border border-white/10 bg-[#090D16]/75 p-3.5 space-y-2"
                      >
                        <label className="block text-xs font-bold text-white">Takım Ekle</label>
                        <input
                          type="text"
                          required
                          maxLength={40}
                          value={newTeamName}
                          onChange={(e) => setNewTeamName(e.target.value)}
                          placeholder="Takım adı (Örn: Yıldızlar FC)"
                          className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-white/15 text-xs text-white"
                        />
                        <button
                          type="submit"
                          className="w-full py-2 rounded-lg bg-emerald-500 text-slate-950 text-xs font-extrabold"
                        >
                          Takımı Ekle
                        </button>
                      </form>

                      <form
                        onSubmit={handleAddPlayer}
                        className="rounded-2xl border border-white/10 bg-[#090D16]/75 p-3.5 space-y-2"
                      >
                        <label className="block text-xs font-bold text-white">
                          Takıma Oyuncu Ekle
                        </label>
                        <select
                          required
                          value={playerTeamId}
                          onChange={(e) => setPlayerTeamId(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-white/15 text-xs text-white"
                        >
                          {Object.entries(activeTournament.teams || {}).map(([tid, tm]) => (
                            <option key={tid} value={tid}>
                              {tm.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          required
                          maxLength={40}
                          value={newPlayerName}
                          onChange={(e) => setNewPlayerName(e.target.value)}
                          placeholder="Oyuncu adı"
                          className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-white/15 text-xs text-white"
                        />
                        <button
                          type="submit"
                          className="w-full py-2 rounded-lg bg-sky-500 text-slate-950 text-xs font-extrabold"
                        >
                          Oyuncuyu Kaydet
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              )}

              {/* Fixtures */}
              <div className="glass-panel rounded-3xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-extrabold text-white">Fikstür ve Maç Sonuçları</h3>
                  <span className="font-mono-num text-xs text-slate-400">
                    {matchesList.length} Maç
                  </span>
                </div>

                {matchesList.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">
                    Henüz fikstür oluşturulmadı. Takımları ekleyip &quot;Otomatik Fikstür Üret&quot;
                    butonuna tıklayın.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {matchesList.map((m) => {
                      const homeName = activeTournament.teams[m.homeTeamId]?.name || 'Ev Sahibi';
                      const awayName = activeTournament.teams[m.awayTeamId]?.name || 'Deplasman';
                      const draft = scoreDrafts[m.id] || { h: '', a: '' };
                      return (
                        <div
                          key={m.id}
                          className="rounded-2xl border border-white/10 bg-[#090D16]/75 p-3.5 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="text-xs text-slate-400 font-mono-num">
                            {m.round}. Hafta
                          </div>
                          <div className="flex-1 min-w-[200px] flex items-center justify-center gap-2 text-xs font-extrabold text-white">
                            <span className="truncate max-w-[110px] text-right">{homeName}</span>
                            {canManage ? (
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  min={0}
                                  max={99}
                                  value={draft.h}
                                  onChange={(e) =>
                                    setScoreDrafts((prev) => ({
                                      ...prev,
                                      [m.id]: { ...draft, h: e.target.value },
                                    }))
                                  }
                                  className="w-11 px-1.5 py-1 rounded bg-[#090D16] border border-white/15 text-center font-mono-num text-xs text-white"
                                />
                                <span>-</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={99}
                                  value={draft.a}
                                  onChange={(e) =>
                                    setScoreDrafts((prev) => ({
                                      ...prev,
                                      [m.id]: { ...draft, a: e.target.value },
                                    }))
                                  }
                                  className="w-11 px-1.5 py-1 rounded bg-[#090D16] border border-white/15 text-center font-mono-num text-xs text-white"
                                />
                              </div>
                            ) : (
                              <span className="font-mono-num px-2.5 py-1 rounded bg-white/5 text-emerald-300">
                                {m.played ? `${m.homeScore} - ${m.awayScore}` : 'vs'}
                              </span>
                            )}
                            <span className="truncate max-w-[110px]">{awayName}</span>
                          </div>
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => handleSaveScore(m.id)}
                              className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold"
                            >
                              Kaydet
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Right: Standings & Team Rosters */}
            <div className="lg:col-span-5 space-y-5">
              <div className="glass-panel rounded-3xl p-5 space-y-3">
                <h3 className="text-base font-extrabold text-white">Canlı Puan Tablosu</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="text-slate-400 border-b border-white/10">
                      <tr>
                        <th className="py-2 pr-2">#</th>
                        <th className="py-2 pr-2">Takım</th>
                        <th className="py-2 px-1 text-right">O</th>
                        <th className="py-2 px-1 text-right">G</th>
                        <th className="py-2 px-1 text-right">B</th>
                        <th className="py-2 px-1 text-right">M</th>
                        <th className="py-2 px-1 text-right">AG</th>
                        <th className="py-2 px-1 text-right">YG</th>
                        <th className="py-2 px-1 text-right">AV</th>
                        <th className="py-2 pl-2 text-right text-emerald-300">P</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5 font-mono-num">
                      {standings.map((row, idx) => (
                        <tr key={row.id} className={idx === 0 ? 'bg-emerald-500/10' : ''}>
                          <td className="py-2.5 pr-2 font-bold text-slate-400">{idx + 1}</td>
                          <td className="py-2.5 pr-2 font-sans font-bold text-white truncate max-w-[120px]">
                            {row.name}
                          </td>
                          <td className="py-2.5 px-1 text-right">{row.played}</td>
                          <td className="py-2.5 px-1 text-right">{row.won}</td>
                          <td className="py-2.5 px-1 text-right">{row.drawn}</td>
                          <td className="py-2.5 px-1 text-right">{row.lost}</td>
                          <td className="py-2.5 px-1 text-right">{row.gf}</td>
                          <td className="py-2.5 px-1 text-right">{row.ga}</td>
                          <td className="py-2.5 px-1 text-right">
                            {row.gd > 0 ? `+${row.gd}` : row.gd}
                          </td>
                          <td className="py-2.5 pl-2 text-right font-extrabold text-emerald-300">
                            {row.pts}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="glass-panel rounded-3xl p-5 space-y-3">
                <h3 className="text-base font-extrabold text-white">Katılan Takımlar ve Oyuncular</h3>
                <div className="space-y-2.5">
                  {Object.entries(activeTournament.teams || {}).map(([tid, tm]) => (
                    <div
                      key={tid}
                      className="rounded-2xl border border-white/10 bg-[#090D16]/75 p-3.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-white">{tm.name}</span>
                        <span className="font-mono-num text-[11px] text-emerald-300">
                          {(tm.players || []).length} Oyuncu
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 mt-1">
                        {(tm.players || []).length
                          ? tm.players.join(', ')
                          : 'Henüz oyuncu eklenmedi.'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Tournament Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm p-4 flex items-center justify-center">
          <div className="glass-panel rounded-3xl p-6 w-full max-w-md space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">Yeni Turnuva Oluştur</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="w-8 h-8 rounded-lg bg-white/10 text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateTournament} className="space-y-3">
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={ctTitle}
                onChange={(e) => setCtTitle(e.target.value)}
                placeholder="Turnuva Adı (Örn: İstanbul Sonbahar Kupası)"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white"
              />
              <input
                type="text"
                maxLength={80}
                value={ctLocation}
                onChange={(e) => setCtLocation(e.target.value)}
                placeholder="Saha / Bölge (Örn: Arnavutköy)"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white"
              />
              <textarea
                rows={4}
                value={ctTeamsBulk}
                onChange={(e) => setCtTeamsBulk(e.target.value)}
                placeholder="Başlangıç takımları (Her satıra 1 takım adı yazabilirsiniz)"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
              />
              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold"
              >
                Turnuvayı Başlat
              </button>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
