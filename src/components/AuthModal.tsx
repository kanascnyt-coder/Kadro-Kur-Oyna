import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { compressImageFile, formatFirestoreTimestamp, initialsOf, safeImageUrl } from '../utils/helpers';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
}

type AuthTab = 'login' | 'register' | 'reset';

export function AuthModal({ open, onClose }: AuthModalProps) {
  const {
    user,
    profile,
    isAdmin,
    loginWithGoogle,
    loginWithEmail,
    registerWithEmail,
    sendResetEmail,
    updateUserProfile,
    logout,
  } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<AuthTab>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [editName, setEditName] = useState('');
  const [editPhoto, setEditPhoto] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (profile) {
      setEditName(profile.name);
      setEditPhoto(profile.photoData || '');
    }
    setFeedback('');
  }, [profile, open]);

  if (!open) return null;

  const handleGoogle = async () => {
    setBusy(true);
    setFeedback('');
    try {
      await loginWithGoogle();
      showToast('Google hesabıyla oturum açıldı.', 'success');
      onClose();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Google girişi başarısız.');
    } finally {
      setBusy(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback('');
    try {
      await loginWithEmail(email.trim(), password);
      showToast('Giriş başarılı.', 'success');
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('operation-not-allowed')) {
        setFeedback(
          'E-posta/Şifre girişi Firebase Console > Authentication bölümünde henüz etkinleştirilmemiş. Google ile tek tıkla giriş yapabilirsiniz.'
        );
      } else {
        setFeedback('Giriş hatası: ' + msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6) {
      setFeedback('Şifre en az 6 karakter olmalıdır.');
      return;
    }
    setBusy(true);
    setFeedback('');
    try {
      await registerWithEmail(name.trim(), email.trim(), password);
      showToast('Kayıt oluşturuldu! E-posta doğrulama bağlantısı gönderildi.', 'success');
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('operation-not-allowed')) {
        setFeedback(
          'E-posta/Şifre kaydı Firebase Console > Authentication bölümünde kapalı görünüyor. Google ile giriş yapabilirsiniz.'
        );
      } else {
        setFeedback('Kayıt hatası: ' + msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback('');
    try {
      await sendResetEmail(email.trim());
      setFeedback('Şifre sıfırlama bağlantısı e-posta adresinize gönderildi.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Şifre sıfırlama gönderilemedi.');
    } finally {
      setBusy(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 300);
      setEditPhoto(compressed);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Fotoğraf işlenemedi.', 'error');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback('');
    try {
      await updateUserProfile(editName, editPhoto);
      showToast('Profil güncellendi.', 'success');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Profil kaydedilemedi.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    showToast('Güvenli çıkış yapıldı.', 'info');
    onClose();
  };

  const avatarSrc = safeImageUrl(editPhoto);

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm p-4 flex items-center justify-center overflow-y-auto">
      <div className="glass-panel rounded-3xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-white">
            {user ? 'Profilim ve Hesap Ayarları' : 'Üye Girişi ve Kayıt'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!user ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={handleGoogle}
              className="w-full py-3 px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 transition"
            >
              Google Hesabı ile Hızlı Giriş Yap
            </button>

            <div className="flex items-center gap-3 text-xs text-slate-400">
              <div className="h-px flex-1 bg-white/10" />
              <span>veya e-posta ile</span>
              <div className="h-px flex-1 bg-white/10" />
            </div>

            <div className="grid grid-cols-3 gap-1.5 bg-[#090D16] p-1 rounded-xl border border-white/10">
              {(
                [
                  ['login', 'Giriş Yap'],
                  ['register', 'Üye Ol'],
                  ['reset', 'Şifre Sıfırla'],
                ] as [AuthTab, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setTab(key);
                    setFeedback('');
                  }}
                  className={`py-2 rounded-lg text-xs font-bold transition ${
                    tab === key
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === 'login' && (
              <form onSubmit={handleEmailLogin} className="space-y-3">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="E-posta adresiniz"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Şifreniz"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm transition"
                >
                  Giriş Yap
                </button>
              </form>
            )}

            {tab === 'register' && (
              <form onSubmit={handleRegister} className="space-y-3">
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Kullanıcı Adı / Ad Soyad"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="E-posta adresiniz"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Şifre (en az 6 karakter)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm transition"
                >
                  Hesap Oluştur
                </button>
              </form>
            )}

            {tab === 'reset' && (
              <form onSubmit={handleReset} className="space-y-3">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Kayıtlı e-posta adresiniz"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-sm transition"
                >
                  Sıfırlama Bağlantısı Gönder
                </button>
              </form>
            )}
          </>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-3.5 rounded-2xl bg-[#090D16]/80 border border-white/10 p-4">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center font-extrabold text-lg overflow-hidden shrink-0">
                {avatarSrc ? (
                  <img
                    src={avatarSrc}
                    alt={profile?.name || 'Profil'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  initialsOf(profile?.name)
                )}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-white truncate">{profile?.name}</div>
                <div className="text-xs text-slate-400 truncate">{profile?.email}</div>
                <div className="text-[11px] text-emerald-300 mt-1">
                  Rol: {isAdmin ? 'Admin' : 'Normal Kullanıcı'} · Kayıt:{' '}
                  {formatFirestoreTimestamp(profile?.createdAt) || 'Yeni'}
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">
                  Kullanıcı Adı
                </label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white"
                />
              </div>
              <div className="flex gap-2">
                <label className="flex-1 cursor-pointer px-3 py-2.5 rounded-xl bg-slate-900 border border-white/15 text-xs font-bold text-emerald-300 text-center hover:bg-emerald-500/15 transition">
                  Profil Fotoğrafı Seç (Opsiyonel)
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handlePhotoUpload}
                  />
                </label>
                {editPhoto && (
                  <button
                    type="button"
                    onClick={() => setEditPhoto('')}
                    className="px-3 py-2.5 rounded-xl bg-slate-800 text-xs font-bold text-slate-300"
                  >
                    Kaldır
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="submit"
                  disabled={busy}
                  className="py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition"
                >
                  Profili Güncelle
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="py-2.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 text-xs font-bold transition"
                >
                  Güvenli Çıkış
                </button>
              </div>
            </form>
          </div>
        )}

        {feedback && <p className="text-xs text-amber-300">{feedback}</p>}
      </div>
    </div>
  );
}
