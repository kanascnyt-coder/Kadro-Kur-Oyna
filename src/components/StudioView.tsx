import React, { useEffect, useState } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { Award, Download, Save, ShieldCheck, Trophy } from 'lucide-react';
import { POS_META } from '../constants/football';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { CardTheme, PitchPosition, PlayerCardPreset } from '../types';
import { compressImageFile, initialsOf, safeImageUrl } from '../utils/helpers';

interface StudioViewProps {
  onOpenAuth: () => void;
}

type MatchOutcome = 'win' | 'draw' | 'loss';

export function StudioView({ onOpenAuth }: StudioViewProps) {
  const { user, profile, isVerified, saveCardPreset } = useAuth();
  const { showToast } = useToast();

  const [name, setName] = useState('KAPTAN');
  const [theme, setTheme] = useState<CardTheme>('gold');
  const [pos, setPos] = useState<PitchPosition>('FWD');
  const [ovr, setOvr] = useState(86);
  const [jersey, setJersey] = useState(10);
  const [club, setClub] = useState('KK FC');
  const [pac, setPac] = useState(88);
  const [sho, setSho] = useState(85);
  const [pas, setPas] = useState(82);
  const [dri, setDri] = useState(87);
  const [def, setDef] = useState(54);
  const [phy, setPhy] = useState(79);
  const [photoData, setPhotoData] = useState('');
  const [busy, setBusy] = useState(false);

  // 3. Adım: Maç Sonu Skor, MVP ve Güven Puanı State'leri
  const [matchTitle, setMatchTitle] = useState('Akşam Halı Saha Maçı');
  const [pitchName, setPitchName] = useState('');
  const [homeTeamName, setHomeTeamName] = useState('Ev Sahibi');
  const [awayTeamName, setAwayTeamName] = useState('Deplasman');
  const [homeScore, setHomeScore] = useState(5);
  const [awayScore, setAwayScore] = useState(3);
  const [outcome, setOutcome] = useState<MatchOutcome>('win');
  const [mvpName, setMvpName] = useState('');
  const [trustScore, setTrustScore] = useState<1 | 2 | 3 | 4 | 5>(5);
  const [savingMatch, setSavingMatch] = useState(false);
  const [reliabilityPct, setReliabilityPct] = useState(96);

  useEffect(() => {
    if (profile?.savedCard) {
      const c = profile.savedCard;
      setName(c.name || profile.name || 'KAPTAN');
      setTheme(c.theme || 'gold');
      setPos(c.pos || 'FWD');
      setOvr(c.ovr || 86);
      setJersey(c.jersey || 10);
      setClub(c.club || 'KK FC');
      setPac(c.pac || 88);
      setSho(c.sho || 85);
      setPas(c.pas || 82);
      setDri(c.dri || 87);
      setDef(c.def || 54);
      setPhy(c.phy || 79);
      setPhotoData(c.photoData || '');
    } else if (profile?.name) {
      setName(profile.name.slice(0, 20));
    }
  }, [profile]);

  const clampStat = (v: number) => Math.max(1, Math.min(99, Math.round(v)));

  const handleApplyMatchFormToCard = () => {
    const isMvp =
      mvpName.trim().length > 0 &&
      mvpName.trim().toLowerCase() === name.trim().toLowerCase();

    const deltaMap: Record<MatchOutcome, number> = {
      win: 1,
      draw: 0,
      loss: -1,
    };
    const baseDelta = deltaMap[outcome] + (isMvp ? 1 : 0);

    setOvr((prev) => clampStat(prev + baseDelta));
    setSho((prev) => clampStat(prev + (outcome === 'win' ? 1 : 0)));
    setPas((prev) => clampStat(prev + (isMvp ? 1 : 0)));
    setDri((prev) => clampStat(prev + (isMvp ? 1 : 0)));
    setPhy((prev) => clampStat(prev + (trustScore >= 4 ? 1 : 0)));

    const nextRel = Math.min(
      100,
      Math.max(50, Math.round(((reliabilityPct * 4) + trustScore * 20) / 5))
    );
    setReliabilityPct(nextRel);

    showToast(
      isMvp
        ? 'MVP bonusu ve maç formu kart istatistiklerine yansıtıldı!'
        : 'Maç sonucu kart istatistiklerine uygulandı.',
      'success'
    );
  };

  const handleSaveMatchResult = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isVerified) {
      showToast('Maç sonucu kaydetmek için doğrulanmış hesapla giriş yapmalısınız.', 'warn');
      onOpenAuth();
      return;
    }

    setSavingMatch(true);
    try {
      await addDoc(collection(db, 'matchHistory'), {
        title: matchTitle.trim().slice(0, 80) || 'Halı Saha Maçı',
        pitchName: pitchName.trim().slice(0, 80),
        homeTeam: homeTeamName.trim().slice(0, 40) || 'Ev Sahibi',
        awayTeam: awayTeamName.trim().slice(0, 40) || 'Deplasman',
        homeScore: Math.max(0, Number(homeScore) || 0),
        awayScore: Math.max(0, Number(awayScore) || 0),
        outcome,
        mvpName: mvpName.trim().slice(0, 40),
        trustScore,
        submittedByUid: user.uid,
        createdAt: serverTimestamp(),
      });

      if (mvpName.trim() || trustScore) {
        await addDoc(collection(db, 'matchRatings'), {
          raterUid: user.uid,
          playerName: name.trim().slice(0, 40),
          mvpName: mvpName.trim().slice(0, 40),
          trustScore,
          outcome,
          createdAt: serverTimestamp(),
        });
      }

      showToast('Maç skoru, MVP ve güven puanı arşive kaydedildi!', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'matchHistory');
    } finally {
      setSavingMatch(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 360);
      setPhotoData(compressed);
      showToast('Kart fotoğrafı yüklendi.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Fotoğraf işlenemedi.', 'error');
    }
  };

  const handleSaveToProfile = async () => {
    if (!user || !isVerified) {
      showToast('Kartı kaydetmek için doğrulanmış hesapla giriş yapmalısınız.', 'warn');
      onOpenAuth();
      return;
    }
    setBusy(true);
    try {
      const preset: PlayerCardPreset = {
        name: name.trim().slice(0, 20) || 'OYUNCU',
        pos,
        ovr: Math.max(40, Math.min(99, ovr)),
        jersey: Math.max(1, Math.min(99, jersey)),
        club: club.trim().slice(0, 10) || 'KK FC',
        theme,
        pac,
        sho,
        pas,
        dri,
        def,
        phy,
        photoData,
      };
      await saveCardPreset(preset);
      showToast('Kart tasarımınız profilinize kaydedildi!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Kaydedilemedi.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadPng = async () => {
    const w = 480;
    const h = 700;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const palettes: Record<
      CardTheme,
      { stops: [string, string, string]; text: string; border: string }
    > = {
      gold: { stops: ['#fff6c7', '#e4b94d', '#8f631d'], text: '#241405', border: '#fde68a' },
      silver: { stops: ['#f8fafc', '#cbd5e1', '#64748b'], text: '#0f172a', border: '#f1f5f9' },
      bronze: { stops: ['#fce1c0', '#c88d55', '#6f4222'], text: '#261206', border: '#f3c18f' },
      special: { stops: ['#1d4ed8', '#6d28d9', '#db2777'], text: '#ffffff', border: '#f5d0fe' },
      elite: { stops: ['#27272a', '#09090b', '#b45309'], text: '#fef08a', border: '#fbbf24' },
    };
    const pal = palettes[theme] || palettes.gold;

    ctx.beginPath();
    ctx.roundRect(16, 16, w - 32, h - 32, 38);
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, pal.stops[0]);
    grad.addColorStop(0.5, pal.stops[1]);
    grad.addColorStop(1, pal.stops[2]);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = pal.border;
    ctx.stroke();

    ctx.beginPath();
    ctx.roundRect(28, 28, w - 56, h - 56, 28);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.stroke();

    ctx.fillStyle = pal.text;
    ctx.font = '800 68px sans-serif';
    ctx.fillText(String(ovr), 48, 108);

    ctx.font = '800 28px sans-serif';
    ctx.fillText(POS_META[pos]?.short || pos, 50, 144);

    ctx.font = '700 20px sans-serif';
    ctx.fillText(club.toUpperCase(), 50, 178);

    ctx.textAlign = 'right';
    ctx.font = '800 24px sans-serif';
    ctx.fillText(`#${jersey}`, w - 50, 92);

    const boxSize = 210;
    const boxX = (w - boxSize) / 2;
    const boxY = 175;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxSize, boxSize, 26);
    ctx.clip();
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(boxX, boxY, boxSize, boxSize);

    const safePhoto = safeImageUrl(photoData);
    if (safePhoto) {
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, boxX, boxY, boxSize, boxSize);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = safePhoto;
      });
    } else {
      ctx.fillStyle = pal.text;
      ctx.textAlign = 'center';
      ctx.font = '900 72px sans-serif';
      ctx.fillText(initialsOf(name), w / 2, boxY + 130);
    }
    ctx.restore();

    ctx.fillStyle = pal.text;
    ctx.textAlign = 'center';
    ctx.font = '900 34px sans-serif';
    ctx.fillText(name.toUpperCase().slice(0, 18), w / 2, 438);

    ctx.strokeStyle = 'rgba(0,0,0,0.2)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(52, 464);
    ctx.lineTo(w - 52, 464);
    ctx.stroke();

    const attrs = [
      ['HIZ', pac],
      ['ŞUT', sho],
      ['PAS', pas],
      ['DRİ', dri],
      ['DEF', def],
      ['FİZ', phy],
    ];
    ctx.textAlign = 'left';
    attrs.forEach(([label, val], idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const x = 58 + col * 130;
      const y = 524 + row * 70;
      ctx.font = '800 22px sans-serif';
      ctx.fillText(`${label} ${val}`, x, y);
    });

    const link = document.createElement('a');
    link.download = `kadrokur-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'kart'}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('Kartınız PNG olarak indirildi!', 'success');
  };

  const themeClass: Record<CardTheme, string> = {
    gold: 'fc-card-gold',
    silver: 'fc-card-silver',
    bronze: 'fc-card-bronze',
    special: 'fc-card-special',
    elite: 'fc-card-elite',
  };

  const safePhoto = safeImageUrl(photoData);

  return (
    <section className="max-w-[1320px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="glass-panel rounded-3xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold text-emerald-400">FC 27 Ultimate Team Stüdyosu</p>
          <h2 className="font-display text-3xl font-extrabold text-white mt-0.5">
            Oyuncu Kartı Tasarım &amp; Maç Performans Stüdyosu
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Kartını özelleştir, maç sonu skor/MVP/güven puanını kaydet ve kart istatistiklerini güncelle.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleDownloadPng}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition"
          >
            <Download className="w-4 h-4" />
            PNG Olarak İndir
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleSaveToProfile}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold transition"
          >
            <Save className="w-4 h-4" />
            Profilime Kaydet
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Live Preview + Trust Badge */}
        <div className="lg:col-span-5 glass-panel rounded-3xl p-6 flex flex-col items-center justify-center gap-4">
          <div
            className={`${themeClass[theme]} w-[260px] h-[380px] rounded-3xl p-4 flex flex-col justify-between relative overflow-hidden shadow-2xl`}
          >
            <div className="flex justify-between items-start z-10">
              <div className="text-left leading-none">
                <div className="font-mono-num text-4xl font-extrabold tracking-tighter">
                  {ovr}
                </div>
                <div className="text-sm font-extrabold mt-0.5">
                  {POS_META[pos]?.short || pos}
                </div>
                <div className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-black/25 mt-1 inline-block">
                  {club.toUpperCase()}
                </div>
              </div>
              <div className="font-mono-num text-xs font-extrabold px-2.5 py-1 rounded-full bg-black/25">
                #{jersey}
              </div>
            </div>

            <div className="flex flex-col items-center z-10 my-1">
              <div className="w-28 h-28 rounded-2xl overflow-hidden bg-black/20 border-2 border-white/40 flex items-center justify-center text-4xl font-extrabold shadow-inner">
                {safePhoto ? (
                  <img
                    src={safePhoto}
                    alt={name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  initialsOf(name)
                )}
              </div>
              <div className="mt-2.5 text-lg font-extrabold uppercase tracking-wide truncate max-w-full">
                {name || 'OYUNCU ADI'}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-x-3 gap-y-1.5 text-xs font-extrabold font-mono-num border-t border-black/15 pt-2.5 z-10">
              <div className="flex justify-between">
                <span>HIZ</span>
                <span>{pac}</span>
              </div>
              <div className="flex justify-between">
                <span>ŞUT</span>
                <span>{sho}</span>
              </div>
              <div className="flex justify-between">
                <span>PAS</span>
                <span>{pas}</span>
              </div>
              <div className="flex justify-between">
                <span>DRİ</span>
                <span>{dri}</span>
              </div>
              <div className="flex justify-between">
                <span>DEF</span>
                <span>{def}</span>
              </div>
              <div className="flex justify-between">
                <span>FİZ</span>
                <span>{phy}</span>
              </div>
            </div>
          </div>

          <div className="w-full rounded-2xl border border-emerald-400/25 bg-[#090D16]/75 px-4 py-3 flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 text-emerald-300 font-bold">
              <ShieldCheck className="w-4 h-4" />
              Katılım &amp; Güven Skoru
            </span>
            <span className="font-mono-num font-extrabold text-white">%{reliabilityPct}</span>
          </div>

          <p className="text-xs text-slate-400 text-center">
            Önizleme anlık güncellenir. PNG çıktısı 480×700 çözünürlükte indirilir.
          </p>
        </div>

        {/* Editor Form + Match End MVP & Score */}
        <div className="lg:col-span-7 space-y-5">
          <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Oyuncu Adı</label>
                <input
                  type="text"
                  maxLength={20}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Kart Teması</label>
                <select
                  value={theme}
                  onChange={(e) => setTheme(e.target.value as CardTheme)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white"
                >
                  <option value="gold">Gold (Altın)</option>
                  <option value="silver">Silver (Gümüş)</option>
                  <option value="bronze">Bronze (Bronz)</option>
                  <option value="special">Special (Neon Promo)</option>
                  <option value="elite">Elite (Siyah &amp; Altın)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Mevki</label>
                <select
                  value={pos}
                  onChange={(e) => setPos(e.target.value as PitchPosition)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white"
                >
                  <option value="GK">KL (Kaleci)</option>
                  <option value="DEF">STP (Defans)</option>
                  <option value="MID">MO (Orta Saha)</option>
                  <option value="FWD">SNT (Forvet)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Genel Puan</label>
                  <input
                    type="number"
                    min={40}
                    max={99}
                    value={ovr}
                    onChange={(e) => setOvr(Number(e.target.value))}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Forma No</label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={jersey}
                    onChange={(e) => setJersey(Number(e.target.value))}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white font-mono-num"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                Kulüp Kısaltması ve Opsiyonel Fotoğraf
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  maxLength={10}
                  value={club}
                  onChange={(e) => setClub(e.target.value)}
                  className="px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white"
                />
                <div className="flex gap-2">
                  <label className="flex-1 cursor-pointer px-3.5 py-2.5 rounded-xl bg-slate-900 border border-emerald-400/35 text-emerald-300 text-xs font-bold text-center hover:bg-emerald-500/15 transition">
                    Fotoğraf Seç
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handlePhotoUpload}
                    />
                  </label>
                  {photoData && (
                    <button
                      type="button"
                      onClick={() => setPhotoData('')}
                      className="px-3 py-2.5 rounded-xl bg-slate-800 text-xs font-bold text-slate-300"
                    >
                      Temizle
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2">
              {(
                [
                  ['Hız (HIZ)', pac, setPac],
                  ['Şut (ŞUT)', sho, setSho],
                  ['Pas (PAS)', pas, setPas],
                  ['Dripling (DRİ)', dri, setDri],
                  ['Defans (DEF)', def, setDef],
                  ['Fizik (FİZ)', phy, setPhy],
                ] as [string, number, (v: number) => void][]
              ).map(([label, val, setter]) => (
                <div key={label}>
                  <label className="text-xs font-bold text-slate-400">{label}</label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={val}
                    onChange={(e) => setter(Number(e.target.value))}
                    className="w-full mt-1 px-3 py-2 rounded-lg bg-[#090D16] border border-white/15 text-sm text-white font-mono-num"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* 3. Adım: Maç Sonu Skor, MVP ve Güven Puanı */}
          <form
            onSubmit={handleSaveMatchResult}
            className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4 border-amber-400/25"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-amber-300 flex items-center gap-2">
                  <Trophy className="w-4 h-4" />
                  Maç Sonu Skor, MVP &amp; Güven Puanı
                </h3>
                <p className="text-xs text-slate-400">
                  Biten maçın skorunu ve maçın adamını kaydet; dilersen kartına form etkisi uygula.
                </p>
              </div>
              <button
                type="button"
                onClick={handleApplyMatchFormToCard}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-200 text-xs font-extrabold transition"
              >
                <Award className="w-3.5 h-3.5" />
                Maç Formunu Karta Uygula
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Maç Başlığı</label>
                <input
                  type="text"
                  value={matchTitle}
                  onChange={(e) => setMatchTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Halı Saha</label>
                <input
                  type="text"
                  value={pitchName}
                  onChange={(e) => setPitchName(e.target.value)}
                  placeholder="Örn: Yıldız Halı Saha"
                  className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Ev Sahibi</label>
                <input
                  type="text"
                  value={homeTeamName}
                  onChange={(e) => setHomeTeamName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Ev Skoru</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={homeScore}
                  onChange={(e) => setHomeScore(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Deplasman</label>
                <input
                  type="text"
                  value={awayTeamName}
                  onChange={(e) => setAwayTeamName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Deplasman Skoru</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={awayScore}
                  onChange={(e) => setAwayScore(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white font-mono-num"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Maç Sonucun</label>
                <select
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value as MatchOutcome)}
                  className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                >
                  <option value="win">Galibiyet (+1 OVR)</option>
                  <option value="draw">Beraberlik (0 OVR)</option>
                  <option value="loss">Mağlubiyet (-1 OVR)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Maçın Adamı (MVP)</label>
                <input
                  type="text"
                  value={mvpName}
                  onChange={(e) => setMvpName(e.target.value)}
                  placeholder="Oyuncu adı"
                  className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Katılım &amp; Fair-Play (1-5)
                </label>
                <select
                  value={trustScore}
                  onChange={(e) => setTrustScore(Number(e.target.value) as 1 | 2 | 3 | 4 | 5)}
                  className="w-full px-3 py-2 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
                >
                  <option value={5}>5 ★ — Zamanında &amp; Fair-Play</option>
                  <option value={4}>4 ★ — İyi Katılım</option>
                  <option value={3}>3 ★ — Standart</option>
                  <option value={2}>2 ★ — Geç Katılım</option>
                  <option value={1}>1 ★ — Gelmedi / Sorunlu</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={savingMatch}
                className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition disabled:opacity-60"
              >
                {savingMatch ? 'Kaydediliyor...' : 'Maç Sonucu & MVP Kaydet'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}
