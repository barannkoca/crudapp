import mongoose, { Document, Model, Schema, Types } from 'mongoose';

export interface INoteDocument extends Document {
  baslik: string;
  icerik: string;
  musteri_id?: Types.ObjectId | null;
  kisi_adi?: string | null;
  hatirlatma_tarihi?: Date | null;
  durum: 'bekliyor' | 'tamamlandi' | 'iptal';
  oncelik: 'dusuk' | 'normal' | 'yuksek';
  kaynak: 'web' | 'telegram';
  son_hatirlatma_tarihi?: Date | null;
  hatirlatma_sayisi: number;
  olusturan_email?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const noteSchema = new Schema<INoteDocument>(
  {
    baslik: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    icerik: {
      type: String,
      required: true,
      trim: true,
      maxlength: 5000,
    },
    musteri_id: {
      type: Schema.Types.ObjectId,
      ref: 'Customer',
      default: null,
    },
    kisi_adi: {
      type: String,
      trim: true,
      default: null,
    },
    hatirlatma_tarihi: {
      type: Date,
      default: null,
    },
    durum: {
      type: String,
      enum: ['bekliyor', 'tamamlandi', 'iptal'],
      default: 'bekliyor',
    },
    oncelik: {
      type: String,
      enum: ['dusuk', 'normal', 'yuksek'],
      default: 'normal',
    },
    kaynak: {
      type: String,
      enum: ['web', 'telegram'],
      default: 'web',
    },
    son_hatirlatma_tarihi: {
      type: Date,
      default: null,
    },
    hatirlatma_sayisi: {
      type: Number,
      default: 0,
      min: 0,
    },
    olusturan_email: {
      type: String,
      trim: true,
      lowercase: true,
      default: null,
    },
  },
  {
    timestamps: true,
    strict: true,
  }
);

// Hatırlatma cron sorgusu ve dashboard listesi için bileşik indeks
noteSchema.index({ durum: 1, hatirlatma_tarihi: 1 });
noteSchema.index({ musteri_id: 1 });
noteSchema.index({ createdAt: -1 });

export const Note: Model<INoteDocument> =
  (mongoose.models.Note as Model<INoteDocument>) ||
  mongoose.model<INoteDocument>('Note', noteSchema);
