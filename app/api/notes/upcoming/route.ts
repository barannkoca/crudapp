import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import { Note } from '@/models/Note';
import '@/models/Customer';
import { checkAuthAccess, createAuthErrorResponse } from '@/lib/auth-guard';

export async function GET() {
  try {
    const authCheck = await checkAuthAccess();
    if (!authCheck.allowed) {
      return createAuthErrorResponse(authCheck.error || 'Yetkisiz erişim');
    }

    await connectDB();

    const now = new Date();
    const endOfToday = new Date(now);
    endOfToday.setHours(23, 59, 59, 999);

    const pendingNotes = await Note.find({
      durum: 'bekliyor',
      hatirlatma_tarihi: { $ne: null },
    })
      .populate('musteri_id', 'ad soyad telefon_no')
      .sort({ hatirlatma_tarihi: 1 })
      .limit(15)
      .lean();

    const [overdueCount, todayCount, totalPending] = await Promise.all([
      Note.countDocuments({
        durum: 'bekliyor',
        hatirlatma_tarihi: { $ne: null, $lt: now },
      }),
      Note.countDocuments({
        durum: 'bekliyor',
        hatirlatma_tarihi: { $gte: now, $lte: endOfToday },
      }),
      Note.countDocuments({ durum: 'bekliyor' }),
    ]);

    return NextResponse.json({
      success: true,
      data: pendingNotes,
      meta: {
        overdueCount,
        todayCount,
        totalPending,
      },
    });
  } catch (error) {
    console.error('GET /api/notes/upcoming hatası:', error);
    return NextResponse.json(
      { success: false, error: 'Yaklaşan notlar yüklenemedi' },
      { status: 500 }
    );
  }
}
