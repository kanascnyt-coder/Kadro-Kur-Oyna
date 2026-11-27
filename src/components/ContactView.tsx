import React, { useEffect, useState } from 'react';
import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { db, handleFirestoreError, OperationType } from '../firebase';

interface ContactViewProps {
  onOpenAuth: () => void;
}

export function ContactView({ onOpenAuth }: ContactViewProps) {
  const { user, profile, isVerified } = useAuth();
  const { showToast } = useToast();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (profile) {
      if (!name) setName(profile.name || '');
      if (!email) setEmail(profile.email || '');
    }
  }, [profile]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isVerified) {
      showToast('Spam koruması nedeniyle mesaj göndermek için oturum açmalısınız.', 'warn');
      onOpenAuth();
      return;
    }

    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanMessage = message.trim();
    if (cleanName.length < 2 || cleanMessage.length < 10) {
      setStatusMsg('Lütfen geçerli bir ad soyad ve en az 10 karakterlik bir mesaj yazın.');
      return;
    }

    setBusy(true);
    setStatusMsg('');
    try {
      const batch = writeBatch(db);
      const msgRef = doc(collection(db, 'contactMessages'));
      const rateRef = doc(db, 'contactRateLimits', user.uid);

      batch.set(rateRef, {
        uid: user.uid,
        lastSentAt: serverTimestamp(),
      });
      batch.set(msgRef, {
        uid: user.uid,
        name: cleanName.slice(0, 80),
        email: cleanEmail.slice(0, 160),
        message: cleanMessage.slice(0, 1500),
        status: 'new',
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      setMessage('');
      setStatusMsg('Mesajınız alındı! Ekibimiz en kısa sürede inceleyecektir.');
      showToast('İletişim mesajınız gönderildi.', 'success');
    } catch (err) {
      const txt = err instanceof Error ? err.message : String(err);
      if (txt.includes('permission-denied') || txt.includes('insufficient permissions')) {
        setStatusMsg('Spam koruması: Yeni bir mesaj göndermeden önce 60 saniye bekleyin.');
      } else {
        handleFirestoreError(err, OperationType.WRITE, 'contactMessages');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="max-w-[1000px] mx-auto px-4 sm:px-6 py-8">
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
        <div className="md:col-span-5 glass-panel rounded-3xl p-6 space-y-4">
          <p className="text-xs font-bold text-emerald-400">Bize Ulaşın</p>
          <h2 className="font-display text-3xl font-extrabold text-white">İletişim</h2>
          <p className="text-xs text-slate-300 leading-relaxed">
            Saha iş birlikleri, sponsorluk talepleri, hata bildirimleri ve önerileriniz için bize
            mesaj bırakabilirsiniz.
          </p>
          <div className="space-y-2.5 text-xs text-slate-300 pt-2">
            <div className="rounded-xl border border-white/10 bg-[#090D16]/75 p-3">
              İstanbul · Halı Saha Organizasyon Ağı
            </div>
            <div className="rounded-xl border border-white/10 bg-[#090D16]/75 p-3">
              Ortalama dönüş süresi: 24 saat
            </div>
            <div className="rounded-xl border border-white/10 bg-[#090D16]/75 p-3">
              Spam koruması: Doğrulanmış oturum ve 60 sn hız sınırı aktif
            </div>
          </div>
        </div>

        <div className="md:col-span-7 glass-panel rounded-3xl p-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">Ad Soyad</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Adınız Soyadınız"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">E-posta</label>
              <input
                type="email"
                required
                maxLength={160}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ornek@mail.com"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                Mesajınız (en az 10 karakter)
              </label>
              <textarea
                required
                minLength={10}
                maxLength={1500}
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Mesajınızı buraya yazın..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white"
              />
            </div>
            {statusMsg && <p className="text-xs text-amber-300">{statusMsg}</p>}
            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-extrabold transition"
            >
              {busy ? 'Gönderiliyor...' : 'Mesajı Gönder'}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
