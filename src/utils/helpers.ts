export function safeImageUrl(url?: string | null): string {
  const val = String(url || '').trim();
  if (!val) return '';
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[a-z0-9+/=]+$/i.test(val)) return val;
  if (val.startsWith('/src/assets/')) return val;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : '';
  } catch {
    return '';
  }
}

export function safeHttpUrl(url?: string | null): string {
  const val = String(url || '').trim();
  if (!val) return '';
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : '';
  } catch {
    return '';
  }
}

export function initialsOf(name?: string | null): string {
  const parts = String(name || 'KK')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return 'KK';
  return parts
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function randomHex(bytesLen = 8): string {
  const arr = new Uint8Array(bytesLen);
  crypto.getRandomValues(arr);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function compressImageFile(file: File, maxSize = 320): Promise<string> {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Geçerli bir görsel dosyası seçin.');
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error("Görsel boyutu 8 MB'dan küçük olmalıdır.");
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Görsel işlenemedi.');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.78);
}

export function extractRoomCode(raw: string): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (val.includes('room=')) {
    try {
      return new URL(val).searchParams.get('room') || '';
    } catch {
      // fall through
    }
  }
  return val.replace(/^#/, '').replace(/[.$#[\]/]/g, '');
}

export function formatFirestoreTimestamp(ts: unknown): string {
  if (!ts) return '';
  try {
    if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
      return (ts as { toDate: () => Date }).toDate().toLocaleString('tr-TR', {
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
      });
    }
    if (typeof ts === 'number') {
      return new Date(ts).toLocaleString('tr-TR', {
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
      });
    }
  } catch {
    return '';
  }
  return '';
}

export function getPinUnlockMap(): Record<string, string> {
  try {
    return JSON.parse(sessionStorage.getItem('kk_pin_unlocks') || '{}');
  } catch {
    return {};
  }
}

export function markPinUnlocked(roomId: string, proof: string): void {
  try {
    const m = getPinUnlockMap();
    m[roomId] = proof;
    sessionStorage.setItem('kk_pin_unlocks', JSON.stringify(m));
  } catch {
    // ignore storage errors
  }
}
