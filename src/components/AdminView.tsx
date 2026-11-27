import React, { useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { RefreshCw, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AnnouncementData,
  ChatMessage,
  ContactMessageItem,
  MatchRoom,
  SponsorItem,
  Tournament,
  UserProfile,
} from '../types';
import { formatFirestoreTimestamp } from '../utils/helpers';

interface AdminViewProps {
  rooms: MatchRoom[];
  tournaments: Tournament[];
  sponsors: SponsorItem[];
  generalMessages: ChatMessage[];
  announcement: AnnouncementData | null;
  onOpenRoom: (roomId: string) => void;
}

export function AdminView({
  rooms,
  tournaments,
  sponsors,
  generalMessages,
  announcement,
  onOpenRoom,
}: AdminViewProps) {
  const { user, isAdmin } = useAuth();
  const { showToast } = useToast();

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [contactMessages, setContactMessages] = useState<ContactMessageItem[]>([]);
  const [annText, setAnnText] = useState(announcement?.text || '');
  const [spTitle, setSpTitle] = useState('');
  const [spImage, setSpImage] = useState('');
  const [spLink, setSpLink] = useState('');
  const [spDesc, setSpDesc] = useState('');
  const [spActive, setSpActive] = useState(true);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setAnnText(announcement?.text || '');
  }, [announcement?.text]);

  const loadAdminData = async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const [usersSnap, contactSnap] = await Promise.all([
        getDocs(collection(db, 'users')),
        getDocs(query(collection(db, 'contactMessages'), orderBy('createdAt', 'desc'))),
      ]);
      setUsers(usersSnap.docs.map((d) => d.data() as UserProfile));
      setContactMessages(
        contactSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ContactMessageItem, 'id'>),
        }))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'adminDashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAdmin) loadAdminData();
  }, [isAdmin]);

  if (!isAdmin) return null;

  const saveAnnouncement = async () => {
    if (!user) return;
    const clean = annText.trim().slice(0, 240);
    try {
      await setDoc(doc(db, 'announcements', 'current'), {
        text: clean,
        active: Boolean(clean),
        updatedByUid: user.uid,
        updatedAt: serverTimestamp(),
      });
      showToast(clean ? 'Site duyurusu yayınlandı.' : 'Site duyurusu kaldırıldı.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'announcements/current');
    }
  };

  const addSponsor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!spTitle.trim()) return;
    try {
      await addDoc(collection(db, 'sponsors'), {
        title: spTitle.trim().slice(0, 70),
        imageUrl: spImage.trim().slice(0, 400),
        linkUrl: spLink.trim().slice(0, 400),
        description: spDesc.trim().slice(0, 160),
        active: spActive,
        createdAt: serverTimestamp(),
      });
      setSpTitle('');
      setSpImage('');
      setSpLink('');
      setSpDesc('');
      showToast('Sponsor eklendi.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'sponsors');
    }
  };

  const deleteSponsor = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'sponsors', id));
      showToast('Sponsor silindi.', 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `sponsors/${id}`);
    }
  };

  const toggleContactReviewed = async (item: ContactMessageItem) => {
    const nextStatus = item.status === 'reviewed' ? 'new' : 'reviewed';
    try {
      await updateDoc(doc(db, 'contactMessages', item.id), { status: nextStatus });
      setContactMessages((prev) =>
        prev.map((m) => (m.id === item.id ? { ...m, status: nextStatus } : m))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `contactMessages/${item.id}`);
    }
  };

  const deleteContact = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'contactMessages', id));
      setContactMessages((prev) => prev.filter((m) => m.id !== id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `contactMessages/${id}`);
    }
  };

  const deleteRoom = async (roomId: string) => {
    try {
      await deleteDoc(doc(db, 'rooms', roomId));
      showToast('Oda silindi.', 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `rooms/${roomId}`);
    }
  };

  const deleteTournament = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'tournaments', id));
      showToast('Turnuva silindi.', 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `tournaments/${id}`);
    }
  };

  const deleteChat = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'generalChat', id));
      showToast('Sohbet mesajı silindi.', 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `generalChat/${id}`);
    }
  };

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="glass-panel rounded-3xl p-5 sm:p-6 border-amber-400/40 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold text-amber-300">Yetkilendirilmiş Yönetim</p>
          <h2 className="font-display text-3xl font-extrabold text-white">
            KadroKur Yönetim Paneli
          </h2>
          <p className="text-xs text-slate-400">
            Admin yetkisi yalnızca Firestore Security Rules ve doğrulanmış kimlik üzerinden
            denetlenir.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAdminData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 text-slate-950 text-xs font-extrabold"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Verileri Yenile
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Announcement & Sponsors */}
        <div className="glass-panel rounded-3xl p-5 space-y-4">
          <h3 className="text-base font-extrabold text-emerald-300">Site Duyurusu Yayınla</h3>
          <div className="flex gap-2">
            <input
              type="text"
              maxLength={240}
              value={annText}
              onChange={(e) => setAnnText(e.target.value)}
              placeholder="Duyuru metni (boş bırakıp kaydet = duyuruyu gizle)"
              className="flex-1 px-3 py-2.5 rounded-xl bg-[#090D16] border border-white/15 text-xs text-white"
            />
            <button
              type="button"
              onClick={saveAnnouncement}
              className="px-4 py-2.5 rounded-xl bg-emerald-500 text-slate-950 text-xs font-extrabold"
            >
              Yayınla
            </button>
          </div>

          <hr className="border-white/10" />

          <h3 className="text-base font-extrabold text-amber-300">Sponsor Yönetimi</h3>
          <form onSubmit={addSponsor} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              required
              maxLength={70}
              value={spTitle}
              onChange={(e) => setSpTitle(e.target.value)}
              placeholder="Sponsor Adı"
              className="px-3 py-2 rounded-lg bg-[#090D16] border border-white/15 text-xs text-white"
            />
            <input
              type="url"
              maxLength={400}
              value={spImage}
              onChange={(e) => setSpImage(e.target.value)}
              placeholder="Görsel URL (isteğe bağlı)"
              className="px-3 py-2 rounded-lg bg-[#090D16] border border-white/15 text-xs text-white"
            />
            <input
              type="url"
              maxLength={400}
              value={spLink}
              onChange={(e) => setSpLink(e.target.value)}
              placeholder="Web Sitesi URL"
              className="px-3 py-2 rounded-lg bg-[#090D16] border border-white/15 text-xs text-white sm:col-span-2"
            />
            <input
              type="text"
              maxLength={160}
              value={spDesc}
              onChange={(e) => setSpDesc(e.target.value)}
              placeholder="Kısa açıklama"
              className="px-3 py-2 rounded-lg bg-[#090D16] border border-white/15 text-xs text-white sm:col-span-2"
            />
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={spActive}
                onChange={(e) => setSpActive(e.target.checked)}
              />
              Aktif Göster
            </label>
            <button
              type="submit"
              className="py-2 rounded-lg bg-amber-400 text-slate-950 text-xs font-extrabold"
            >
              Sponsor Ekle
            </button>
          </form>

          <div className="space-y-2 max-h-40 overflow-y-auto">
            {sponsors.map((sp) => (
              <div
                key={sp.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-[#090D16]/75 border border-white/10 px-3 py-2 text-xs"
              >
                <span className="truncate font-bold text-white">{sp.title}</span>
                <button
                  type="button"
                  onClick={() => deleteSponsor(sp.id)}
                  className="text-rose-400 hover:text-rose-200 font-bold"
                >
                  Sil
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Users & Contact Messages */}
        <div className="glass-panel rounded-3xl p-5 space-y-4">
          <h3 className="text-base font-extrabold text-white">
            Kayıtlı Kullanıcılar ({users.length})
          </h3>
          <div className="space-y-2 max-h-44 overflow-y-auto text-xs">
            {users.map((u) => (
              <div
                key={u.uid}
                className="flex items-center justify-between gap-2 rounded-xl bg-[#090D16]/75 border border-white/10 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="font-bold text-white truncate">{u.name}</div>
                  <div className="text-[11px] text-slate-400 truncate">{u.email}</div>
                </div>
                <span className="font-mono-num text-[11px] text-emerald-300">{u.role}</span>
              </div>
            ))}
          </div>

          <hr className="border-white/10" />

          <h3 className="text-base font-extrabold text-sky-300">
            Gelen İletişim Mesajları ({contactMessages.length})
          </h3>
          <div className="space-y-2 max-h-56 overflow-y-auto text-xs">
            {contactMessages.length === 0 ? (
              <p className="text-slate-500">Henüz mesaj yok.</p>
            ) : (
              contactMessages.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl bg-[#090D16]/75 border border-white/10 p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white">
                      {c.name} · {c.email}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleContactReviewed(c)}
                        className="text-[11px] font-bold text-emerald-300"
                      >
                        {c.status === 'reviewed' ? 'İncelendi' : 'Yeni'}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteContact(c.id)}
                        className="text-rose-400 hover:text-rose-200"
                      >
                        Sil
                      </button>
                    </div>
                  </div>
                  <p className="text-slate-300">{c.message}</p>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Rooms & Tournaments Moderation */}
        <div className="glass-panel rounded-3xl p-5 space-y-4">
          <h3 className="text-base font-extrabold text-white">
            Odalar ({rooms.length}) ve Turnuvalar ({tournaments.length})
          </h3>
          <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
            {rooms.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-[#090D16]/75 border border-white/10 px-3 py-2"
              >
                <button
                  type="button"
                  onClick={() => onOpenRoom(r.id)}
                  className="text-left min-w-0 flex-1 hover:text-emerald-300"
                >
                  <div className="font-bold text-white truncate">{r.title}</div>
                  <div className="text-[11px] text-slate-400">
                    #{r.id} · {r.occupiedCount}/{r.capacity} · {r.ownerName}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => deleteRoom(r.id)}
                  aria-label="Odayı sil"
                  className="text-rose-400 hover:text-rose-200 p-1"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
            {tournaments.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-[#090D16]/75 border border-amber-400/20 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="font-bold text-amber-200 truncate">Turnuva: {t.title}</div>
                  <div className="text-[11px] text-slate-400">
                    {Object.keys(t.teams || {}).length} Takım · {t.status}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => deleteTournament(t.id)}
                  aria-label="Turnuvayı sil"
                  className="text-rose-400 hover:text-rose-200 p-1"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Chat Moderation */}
        <div className="glass-panel rounded-3xl p-5 space-y-3">
          <h3 className="text-base font-extrabold text-rose-300">
            Genel Sohbet Denetimi ({generalMessages.length})
          </h3>
          <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
            {generalMessages.map((m) => (
              <div
                key={m.id}
                className="flex items-start justify-between gap-2 rounded-xl bg-[#090D16]/75 border border-white/10 p-3"
              >
                <div className="min-w-0">
                  <div className="font-bold text-sky-300">
                    {m.sender} ·{' '}
                    <span className="font-mono-num text-[10px] text-slate-500">
                      {formatFirestoreTimestamp(m.createdAt)}
                    </span>
                  </div>
                  <p className="text-slate-200 break-words mt-0.5">{m.text}</p>
                </div>
                <button
                  type="button"
                  onClick={() => deleteChat(m.id)}
                  className="text-rose-400 hover:text-rose-200 shrink-0 font-bold"
                >
                  Sil
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
