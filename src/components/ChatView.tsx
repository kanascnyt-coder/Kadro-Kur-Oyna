import React, { useEffect, useRef, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp } from 'firebase/firestore';
import { Send } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { ChatMessage } from '../types';
import { formatFirestoreTimestamp, initialsOf, safeImageUrl } from '../utils/helpers';

interface ChatViewProps {
  messages: ChatMessage[];
  onOpenAuth: () => void;
}

export function ChatView({ messages, onOpenAuth }: ChatViewProps) {
  const { user, profile, isAdmin, isVerified } = useAuth();
  const { showToast } = useToast();
  const [text, setText] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isVerified) {
      showToast('Mesaj göndermek için doğrulanmış hesapla giriş yapmalısınız.', 'warn');
      onOpenAuth();
      return;
    }
    const clean = text.trim();
    if (!clean || clean.length > 300) return;

    try {
      await addDoc(collection(db, 'generalChat'), {
        uid: user.uid,
        sender: (profile?.name || user.displayName || 'Oyuncu').slice(0, 60),
        photoData: profile?.photoData || '',
        text: clean,
        createdAt: serverTimestamp(),
      });
      setText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'generalChat');
    }
  };

  const handleDelete = async (msgId: string) => {
    try {
      await deleteDoc(doc(db, 'generalChat', msgId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `generalChat/${msgId}`);
    }
  };

  return (
    <section className="max-w-[1000px] mx-auto px-4 sm:px-6 py-6">
      <div className="glass-panel rounded-3xl p-5 sm:p-6 flex flex-col h-[74vh] min-h-[480px]">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-display text-2xl font-extrabold text-white">
              KadroKur Genel Canlı Sohbet
            </h2>
            <p className="text-xs text-slate-400">
              Maç arayan oyuncular ve kaptanlarla anlık iletişim kurun.
            </p>
          </div>
          <span className="text-xs font-bold text-emerald-300">Canlı</span>
        </div>

        <div className="flex-1 overflow-y-auto rounded-2xl bg-[#090D16]/85 border border-white/10 p-4 space-y-3">
          {!user ? (
            <div className="text-center py-12 space-y-3">
              <p className="text-xs text-slate-400">
                Canlı sohbeti okumak ve mesaj göndermek için oturum açmalısınız.
              </p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="px-5 py-2.5 rounded-xl bg-emerald-500 text-slate-950 text-xs font-extrabold"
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
              const canDel = mine || isAdmin;
              const avatar = safeImageUrl(m.photoData);
              return (
                <div
                  key={m.id}
                  className={`flex ${mine ? 'justify-end' : 'justify-start'} gap-2 items-end`}
                >
                  {!mine && (
                    <div className="w-8 h-8 rounded-lg bg-slate-800 border border-white/10 flex items-center justify-center text-xs font-extrabold overflow-hidden shrink-0">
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
                    className={`max-w-[80%] rounded-2xl px-4 py-2.5 ${
                      mine
                        ? 'bg-emerald-500/20 border border-emerald-400/35'
                        : 'bg-slate-900 border border-white/10'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 mb-0.5">
                      <span
                        className={`text-[11px] font-extrabold ${
                          mine ? 'text-emerald-300' : 'text-sky-300'
                        }`}
                      >
                        {m.sender}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num text-[10px] text-slate-500">
                          {formatFirestoreTimestamp(m.createdAt)}
                        </span>
                        {canDel && (
                          <button
                            type="button"
                            onClick={() => handleDelete(m.id)}
                            className="text-[10px] text-rose-400 hover:text-rose-200"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-100 whitespace-pre-wrap break-words">
                      {m.text}
                    </p>
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {user && (
          <form onSubmit={handleSend} className="mt-3 flex gap-2">
            <input
              type="text"
              maxLength={300}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Mesajınızı yazın (en fazla 300 karakter)..."
              className="flex-1 px-4 py-3 rounded-xl bg-[#090D16] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition"
            >
              <Send className="w-3.5 h-3.5" />
              Gönder
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
