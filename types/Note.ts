export type NoteStatus = 'bekliyor' | 'tamamlandi' | 'iptal';
export type NotePriority = 'dusuk' | 'normal' | 'yuksek';
export type NoteSource = 'web' | 'telegram';

export interface INoteCustomerRef {
  _id: string;
  ad: string;
  soyad: string;
  telefon_no?: string;
}

export interface INote {
  _id: string;
  baslik: string;
  icerik: string;
  musteri_id?: string | INoteCustomerRef | null;
  kisi_adi?: string | null;
  hatirlatma_tarihi?: string | null;
  durum: NoteStatus;
  oncelik: NotePriority;
  kaynak: NoteSource;
  son_hatirlatma_tarihi?: string | null;
  hatirlatma_sayisi: number;
  olusturan_email?: string | null;
  createdAt: string;
  updatedAt: string;
}
