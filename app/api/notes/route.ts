import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import mongoose from 'mongoose';
import connectDB from '@/lib/mongodb';
import { Note } from '@/models/Note';
import '@/models/Customer';
import { checkAuthAccess, createAuthErrorResponse } from '@/lib/auth-guard';

const createNoteSchema = z.object({
  baslik: z.string().trim().min(1, 'Başlık zorunludur').max(200),
  icerik: z.string().trim().min(1, 'Not içeriği zorunludur').max(5000),
  musteri_id: z.string().optional().nullable(),
  kisi_adi: z.string().trim().max(150).optional().nullable(),
  hatirlatma_tarihi: z.string().optional().nullable(),
  oncelik: z.enum(['dusuk', 'normal', 'yuksek']).optional().default('normal'),
  durum: z.enum(['bekliyor', 'tamamlandi', 'iptal']).optional().default('bekliyor'),
});

export async function GET(request: NextRequest) {
  try {
    const authCheck = await checkAuthAccess();
    if (!authCheck.allowed) {
      return createAuthErrorResponse(authCheck.error || 'Yetkisiz erişim');
    }

    await connectDB();

    const { searchParams } = new URL(request.url);
    const durum = searchParams.get('durum');
    const search = searchParams.get('search')?.trim();
    const musteriId = searchParams.get('musteri_id');
    const limit = Math.min(Number(searchParams.get('limit')) || 100, 200);

    const filter: Record<string, unknown> = {};

    if (durum === 'geciken') {
      filter.durum = 'bekliyor';
      filter.hatirlatma_tarihi = { $ne: null, $lte: new Date() };
    } else if (durum && ['bekliyor', 'tamamlandi', 'iptal'].includes(durum)) {
      filter.durum = durum;
    }

    if (musteriId && mongoose.Types.ObjectId.isValid(musteriId)) {
      filter.musteri_id = new mongoose.Types.ObjectId(musteriId);
    }

    if (search) {
      const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ baslik: regex }, { icerik: regex }, { kisi_adi: regex }];
    }

    const notes = await Note.find(filter)
      .populate('musteri_id', 'ad soyad telefon_no')
      .sort({ durum: 1, hatirlatma_tarihi: 1, createdAt: -1 })
      .limit(limit)
      .lean();

    return NextResponse.json({
      success: true,
      data: notes,
    });
  } catch (error) {
    console.error('GET /api/notes hatası:', error);
    return NextResponse.json(
      { success: false, error: 'Notlar yüklenirken bir hata oluştu' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const authCheck = await checkAuthAccess();
    if (!authCheck.allowed) {
      return createAuthErrorResponse(authCheck.error || 'Yetkisiz erişim');
    }

    await connectDB();

    const body = await request.json();
    const parsed = createNoteSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.errors[0]?.message || 'Geçersiz veri',
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    let parsedReminderDate: Date | null = null;
    if (data.hatirlatma_tarihi) {
      const d = new Date(data.hatirlatma_tarihi);
      if (Number.isNaN(d.getTime())) {
        return NextResponse.json(
          { success: false, error: 'Geçersiz hatırlatma tarihi' },
          { status: 400 }
        );
      }
      parsedReminderDate = d;
    }

    const validCustomerId =
      data.musteri_id && mongoose.Types.ObjectId.isValid(data.musteri_id)
        ? data.musteri_id
        : null;

    const created = await Note.create({
      baslik: data.baslik,
      icerik: data.icerik,
      musteri_id: validCustomerId,
      kisi_adi: data.kisi_adi || null,
      hatirlatma_tarihi: parsedReminderDate,
      oncelik: data.oncelik,
      durum: data.durum,
      kaynak: 'web',
      olusturan_email: authCheck.user?.email || null,
    });

    const populated = await Note.findById(created._id)
      .populate('musteri_id', 'ad soyad telefon_no')
      .lean();

    return NextResponse.json(
      { success: true, data: populated },
      { status: 201 }
    );
  } catch (error) {
    console.error('POST /api/notes hatası:', error);
    return NextResponse.json(
      { success: false, error: 'Not oluşturulurken bir hata oluştu' },
      { status: 500 }
    );
  }
}
