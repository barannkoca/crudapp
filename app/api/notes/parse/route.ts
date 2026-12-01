import { NextRequest, NextResponse } from 'next/server';
import { checkAuthAccess, createAuthErrorResponse } from '@/lib/auth-guard';
import { parseNoteText } from '@/lib/gemini-notes';

export async function POST(request: NextRequest) {
  try {
    const authCheck = await checkAuthAccess();
    if (!authCheck.allowed) {
      return createAuthErrorResponse(authCheck.error || 'Yetkisiz erişim');
    }

    const body = await request.json();
    const text = typeof body?.text === 'string' ? body.text.trim() : '';

    if (!text) {
      return NextResponse.json(
        { success: false, error: 'Ayrıştırılacak metin boş olamaz' },
        { status: 400 }
      );
    }

    const parsed = await parseNoteText(text);
    return NextResponse.json({
      success: true,
      data: parsed,
    });
  } catch (error) {
    console.error('POST /api/notes/parse hatası:', error);
    return NextResponse.json(
      { success: false, error: 'Metin ayrıştırılırken hata oluştu' },
      { status: 500 }
    );
  }
}
