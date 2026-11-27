import type { PitchPosition, RosterSlot } from '../types';

export const ISTANBUL_LOCATIONS: Record<string, Record<string, string[]>> = {
  'İstanbul - Avrupa Yakası': {
    Arnavutköy: ['Bolluca Halı Saha', 'Tellioğlu Halı Saha', 'Hadımköy Sosyal Tesis Halı Sahası'],
    Avcılar: ['Avcılar Sahil Halı Saha', 'Firuzköy Halı Saha'],
    Bağcılar: ['Ayar Halı Saha', 'Euro Futbol Halı Saha'],
    Başakşehir: ['Ergün Pembe Halı Sahaları', 'Başakşehir Halı Saha', 'Ekol Halı Saha'],
    Beşiktaş: ['Beşiktaş Akat Halı Saha', 'Ortaköy Sahil Halı Saha'],
    Beylikdüzü: ['Beylikdüzü Merkez Halı Saha', 'Gürpınar Spor Tesisi'],
    Çatalca: ['Atatürk Spor Kompleksi', 'Arena Halı Saha'],
    Eyüpsultan: ['Göktürk Spor Tesisi', 'Alibeyköy Halı Saha'],
    Küçükçekmece: ['Halkalı Halı Saha', 'Sefaköy Spor Tesisi'],
    Sarıyer: ['Maslak Spor Tesisi', 'Tarabya Halı Saha'],
    Şişli: ['Mecidiyeköy Halı Saha', 'Bomonti Spor Tesisi'],
  },
  'İstanbul - Anadolu Yakası': {
    Ataşehir: ['Atapark Halı Saha', 'Doğa Lise Arena'],
    Beykoz: ['Kavacık Halı Saha', 'Paşabahçe Spor Tesisi'],
    Çekmeköy: ['Taşdelen Halı Saha', 'Madenler Halı Saha'],
    Kadıköy: ['Fikirtepe Halı Saha', 'Göztepe Spor Tesisi'],
    Kartal: ['Kartal Sahil Halı Saha', 'Soğanlık Spor Tesisi'],
    Maltepe: ['Maltepe Sahil Halı Saha', 'Kaan Halı Saha'],
    Pendik: ['Pendik Sahil Halı Saha', 'Kurtköy Spor Tesisi'],
    Ümraniye: ['Stadyum Halı Saha', 'Dudullu Spor Tesisi'],
    Üsküdar: ['Vezir Spor Halı Saha', 'Selimiye Spor Halı Saha', 'Küçüksu Halı Saha'],
  },
  'Diğer Şehir / Genel': {
    Merkez: ['Belediye Halı Saha Tesisleri', 'Şehir Arena Halı Saha'],
  },
};

export interface FormationDef {
  id: string;
  label: string;
  slots: [PitchPosition, number][];
}

export const FORMATIONS: Record<number, FormationDef[]> = {
  10: [
    { id: '2-1-1', label: '2-1-1 (Dengeli 5v5)', slots: [['GK', 1], ['DEF', 2], ['MID', 1], ['FWD', 1]] },
    { id: '1-2-1', label: '1-2-1 (Orta Saha 5v5)', slots: [['GK', 1], ['DEF', 1], ['MID', 2], ['FWD', 1]] },
  ],
  12: [
    { id: '2-2-1', label: '2-2-1 (Dengeli 6v6)', slots: [['GK', 1], ['DEF', 2], ['MID', 2], ['FWD', 1]] },
    { id: '2-1-2', label: '2-1-2 (Hücum 6v6)', slots: [['GK', 1], ['DEF', 2], ['MID', 1], ['FWD', 2]] },
  ],
  14: [
    { id: '2-3-1', label: '2-3-1 (Klasik 7v7)', slots: [['GK', 1], ['DEF', 2], ['MID', 3], ['FWD', 1]] },
    { id: '3-2-1', label: '3-2-1 (Savunma 7v7)', slots: [['GK', 1], ['DEF', 3], ['MID', 2], ['FWD', 1]] },
    { id: '2-2-2', label: '2-2-2 (Çift Forvet 7v7)', slots: [['GK', 1], ['DEF', 2], ['MID', 2], ['FWD', 2]] },
    { id: '3-1-2', label: '3-1-2 (Kontra 7v7)', slots: [['GK', 1], ['DEF', 3], ['MID', 1], ['FWD', 2]] },
  ],
  16: [
    { id: '3-2-2', label: '3-2-2 (Dengeli 8v8)', slots: [['GK', 1], ['DEF', 3], ['MID', 2], ['FWD', 2]] },
    { id: '3-3-1', label: '3-3-1 (Orta Saha 8v8)', slots: [['GK', 1], ['DEF', 3], ['MID', 3], ['FWD', 1]] },
  ],
};

export const POS_META: Record<PitchPosition, { short: string; name: string }> = {
  GK: { short: 'KL', name: 'Kaleci' },
  DEF: { short: 'STP', name: 'Defans' },
  MID: { short: 'MO', name: 'Orta Saha' },
  FWD: { short: 'SNT', name: 'Forvet' },
  SUB: { short: 'YDK', name: 'Yedek' },
};

export function buildRosterTemplate(capacity: number, formationId?: string): {
  formationId: string;
  slots: Record<string, RosterSlot>;
} {
  const cap = [10, 12, 14, 16].includes(Number(capacity)) ? Number(capacity) : 14;
  const list = FORMATIONS[cap] || FORMATIONS[14];
  const formation = list.find((f) => f.id === formationId) || list[0];
  const slots: Record<string, RosterSlot> = {};

  for (const team of ['home', 'away'] as const) {
    const prefix = team === 'home' ? 'h' : 'a';
    let idx = 0;
    for (const [pos, count] of formation.slots) {
      for (let i = 1; i <= count; i++) {
        idx++;
        const id = `${prefix}${idx}`;
        slots[id] = {
          id,
          team,
          pos,
          order: idx,
          status: 'empty',
          uid: null,
          name: '',
          jersey: idx,
          ovr: 78,
          pac: 78,
          sho: 75,
          pas: 76,
          dri: 78,
          def: 68,
          phy: 75,
          theme: 'gold',
          photoData: '',
          paid: false,
        };
      }
    }
  }

  for (let b = 1; b <= 2; b++) {
    const id = `sub${b}`;
    slots[id] = {
      id,
      team: 'bench',
      pos: 'SUB',
      order: 90 + b,
      status: 'empty',
      uid: null,
      name: '',
      jersey: 11 + b,
      ovr: 75,
      pac: 75,
      sho: 72,
      pas: 74,
      dri: 75,
      def: 65,
      phy: 72,
      theme: 'silver',
      photoData: '',
      paid: false,
    };
  }

  return { formationId: formation.id, slots };
}
