import { deleteDoc, doc, updateDoc } from 'firebase/firestore';
import { Check, Trash2, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { NotificationItem } from '../types';
import { formatFirestoreTimestamp } from '../utils/helpers';

interface NotificationsModalProps {
  open: boolean;
  notifications: NotificationItem[];
  onClose: () => void;
}

export function NotificationsModal({
  open,
  notifications,
  onClose,
}: NotificationsModalProps) {
  if (!open) return null;

  const markRead = async (id: string) => {
    try {
      await updateDoc(doc(db, 'notifications', id), { read: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
    }
  };

  const removeItem = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'notifications', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `notifications/${id}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm p-4 flex items-center justify-center">
      <div className="glass-panel rounded-3xl p-6 w-full max-w-md max-h-[80vh] flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold text-white">Bildirimler</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/10 text-white flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2.5">
          {notifications.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-8">
              Henüz yeni bildiriminiz bulunmuyor.
            </p>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`rounded-2xl border p-3.5 space-y-1 ${
                  n.read
                    ? 'border-white/10 bg-[#090D16]/60'
                    : 'border-emerald-400/40 bg-emerald-500/10'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-white">{n.title}</span>
                  <div className="flex items-center gap-1.5">
                    {!n.read && (
                      <button
                        type="button"
                        onClick={() => markRead(n.id)}
                        aria-label="Okundu işaretle"
                        className="text-emerald-300 hover:text-white"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => removeItem(n.id)}
                      aria-label="Bildirimi sil"
                      className="text-rose-400 hover:text-rose-200"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-xs text-slate-300">{n.message}</p>
                <div className="font-mono-num text-[10px] text-slate-500">
                  {formatFirestoreTimestamp(n.createdAt)}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
