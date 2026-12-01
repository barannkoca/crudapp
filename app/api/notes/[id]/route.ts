import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import mongoose from 'mongoose';
import connectDB from '@/lib/mongodb';
import { Note } from '@/models/Note';
import '@/models/Customer';
import { checkAuthAccess, createAuthErrorResponse } from '@/lib/auth-guard';

const updateNoteSchema = z.object({
  baslik: z.string().trim().min(1).max(200).optional(),
  icerik: z.string().trim().min(1).max(5000).optional(),
  musteri_id: z.string().nullable().optional(),
  kisi_adi: z.string().trim().max(150).nullable().optional(),
  hatirlatma_tarihi: z.string().nullable().optional(),
  durum: z.enum(['bekliyor', 'tamamlandi', 'iptal']).optional(),
  oncelik: z.enum(['dusuk', 'normal', 'yuksek']).optional(),
});

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await checkAuthAccess();
    if (!authCheck.allowed) {
      return createAuthErrorResponse(authCheck.error || 'Yetkisiz erişim');
    }

    const { id } = await context.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ success: false, error: 'Geçersiz not ID' }, { status: 400 });
    }

    await connectDB();
    const note = await Note.findById(id)
      .populate('musteri_id', 'ad soyad telefon_no')
      .lean();

    if (!note) {
      return NextResponse.json({ success: false, error: 'Not bulunamadı' }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: note });
  } catch (error) {
    console.error('GET /api/notes/[id] hatası:', error);
    return NextResponse.json(
      { success: false, error: 'Not getirilirken hata oluştu' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await checkAuthAccess();
    if (!authCheck.allowed) {
      return createAuthErrorResponse(authCheck.error || 'Yetkisiz erişim');
    }

    const { id } = await context.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ success: false, error: 'Geçersiz not ID' }, { status: 400 });
    }

    await connectDB();
    const body = await request.json();
    const parsed = updateNoteSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.errors[0]?.message || 'Geçersiz veri' },
        { status: 400 }
      );
    }

    const updatePayload: Record<string, unknown> = {};
    const data = parsed.data;

    if (data.baslik !== undefined) updatePayload.baslik = data.baslik;
    if (data.icerik !== undefined) updatePayload.icerik = data.icerik;
    if (data.kisi_adi !== undefined) updatePayload.kisi_adi = data.kisi_adi;
    if (data.durum !== undefined) updatePayload.durum = data.durum;
    if (data.oncelik !== undefined) updatePayload.oncelik = data.oncelik;

    if (data.musteri_id !== undefined) {
      updatePayload.musteri_id =
        data.musteri_id && mongoose.Types.ObjectId.isValid(data.musteri_id)
          ? data.musteri_id
          : null;
    }

    if (data.hatirlatma_tarihi !== undefined) {
      if (data.hatirlatma_tarihi === null || data.hatirlatma_tarihi === '') {
        updatePayload.hatirlatma_tarihi = null;
      } else {
        const d = new Date(data.hatirlatma_tarihi);
        if (Number.isNaN(d.getTime())) {
          return NextResponse.json(
            { success: false, error: 'Geçersiz hatırlatma tarihi' },
            { status: 400 }
          );
        }
        updatePayload.hatirlatma_tarihi = d;
        // Yeni bir tarih belirlendiğinde tekrar hatırlatılabilsin
        updatePayload.son_hatirlatma_tarihi = null;
      }
    }

    const updated = await Note.findByIdAndUpdate(id, updatePayload, {
      new: true,
      runValidators: true,
    })
      .populate('musteri_id', 'ad soyad telefon_no')
      .lean();

    if (!updated) {
      return NextResponse.json({ success: false, error: 'Not bulunamadı' }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    console.error('PATCH /api/notes/[id] hatası:', error);
    return NextResponse.json(
      { success: false, error: 'Not güncellenirken hata oluştu' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await checkAuthAccess();
    if (!authCheck.allowed) {
      return createAuthErrorResponse(authCheck.error || 'Yetkisiz erişim');
    }

    const { id } = await context.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ success: false, error: 'Geçersiz not ID' }, { status: 400 });
    }

    await connectDB();
    const deleted = await Note.findByIdAndDelete(id).lean();

    if (!deleted) {
      return NextResponse.json({ success: false, error: 'Not bulunamadı' }, { status: 404 });
    }

    return NextResponse.json({ success: true, message: 'Not silindi' });
  } catch (error) {
    console.error('DELETE /api/notes/[id] hatası:', error);
    return NextResponse.json(
      { success: false, error: 'Not silinirken hata oluştu' },
      { status: 500 }
    );
  }
}
