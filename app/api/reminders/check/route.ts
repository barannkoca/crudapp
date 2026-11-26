import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import { Note } from '@/models/Note';
import '@/models/Customer';
import { OpportunityService } from '@/src/services/opportunity.service';
import {
  buildReminderKeyboard,
  escapeHtml,
  formatIstanbulDate,
  sendTelegramMessage,
} from '@/lib/telegram';

function isAuthorizedCron(request: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return process.env.NODE_ENV !== 'production';
  }

  const authHeader = request.headers.get('authorization');
  if (authHeader === `Bearer ${cronSecret}`) {
    return true;
  }

  const { searchParams } = new URL(request.url);
  if (searchParams.get('secret') === cronSecret) {
    return true;
  }

  return false;
}

function getEndOfTodayIstanbul(now: Date): Date {
  const todayIstanbul = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return new Date(`${todayIstanbul}T23:59:59+03:00`);
}

function formatOperationType(type: string): string {
  if (type === 'ikamet_izni') return 'İkamet İzni';
  if (type === 'calisma_izni') return 'Çalışma İzni';
  return 'Diğer İşlem';
}

function formatTurkishShortDate(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

export async function GET(request: NextRequest) {
  try {
    if (!isAuthorizedCron(request)) {
      return NextResponse.json({ success: false, error: 'Yetkisiz cron isteği' }, { status: 401 });
    }

    const allowedChatIds = (process.env.TELEGRAM_ALLOWED_USER_ID || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (allowedChatIds.length === 0) {
      return NextResponse.json({
        success: false,
        error: 'TELEGRAM_ALLOWED_USER_ID tanımlı değil',
      });
    }

    await connectDB();
    const now = new Date();
    const endOfToday = getEndOfTodayIstanbul(now);

    // 1. Geciken + bugün 23:59'a kadar olan bekleyen notlar
    const dueNotes = await Note.find({
      durum: 'bekliyor',
      hatirlatma_tarihi: { $ne: null, $lte: endOfToday },
    })
      .populate('musteri_id', 'ad soyad telefon_no')
      .sort({ hatirlatma_tarihi: 1 })
      .limit(20);

    // 2. Dashboard ile aynı mantık: önümüzdeki 60 günde süresi dolacak (gizlenmemiş) işlemler
    const opportunityService = new OpportunityService();
    const expiringRes = await opportunityService.getExpiringOpportunities(60);
    const expiringList: any[] =
      expiringRes.success && Array.isArray(expiringRes.data)
        ? [...expiringRes.data].sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999))
        : [];

    if (dueNotes.length === 0 && expiringList.length === 0) {
      return NextResponse.json({
        success: true,
        notesChecked: 0,
        notesSent: 0,
        expiringCount: 0,
        message: 'Bugün için bekleyen not veya süresi yaklaşan işlem yok',
        timestamp: now.toISOString(),
      });
    }

    // Sabah özeti açılış mesajı
    const summaryParts: string[] = [];
    if (dueNotes.length > 0) summaryParts.push(`<b>${dueNotes.length}</b> bekleyen not`);
    if (expiringList.length > 0) {
      summaryParts.push(`<b>${expiringList.length}</b> süresi yaklaşan izin/işlem`);
    }

    for (const chatId of allowedChatIds) {
      await sendTelegramMessage(
        chatId,
        `☀️ <b>Günaydın!</b> Bugün ${summaryParts.join(' ve ')} var.`
      );
    }

    // 1. Süresi yaklaşan İkamet / Çalışma İzinleri özeti (tek temiz mesajda)
    let expiringSent = false;
    if (expiringList.length > 0) {
      const shown = expiringList.slice(0, 20);
      const lines = shown.map((opp, idx) => {
        const name = opp.musteri
          ? `${opp.musteri.ad || ''} ${opp.musteri.soyad || ''}`.trim()
          : 'Bilinmeyen Müşteri';
        const typeLabel = formatOperationType(opp.islem_turu);
        const days = typeof opp.daysLeft === 'number' ? opp.daysLeft : 0;
        const badge = days <= 7 ? '🔴' : days <= 30 ? '🟠' : '🟡';
        const dateStr = opp.expirationDate ? formatTurkishShortDate(opp.expirationDate) : '-';
        const phoneStr = opp.musteri?.telefon ? ` (${escapeHtml(opp.musteri.telefon)})` : '';
        return `${idx + 1}. ${badge} <b>${escapeHtml(name)}</b>${phoneStr} — ${typeLabel}\n    📅 ${dateStr} · <b>${days} gün kaldı</b>`;
      });

      const extraNote =
        expiringList.length > 20
          ? `\n\n<i>+ ${expiringList.length - 20} kayıt daha var (Dashboard'dan görebilirsiniz).</i>`
          : '';

      const expiringMessage = `⏳ <b>Süresi Yaklaşan İzinler (60 Gün)</b>\n\n${lines.join('\n\n')}${extraNote}`;

      for (const chatId of allowedChatIds) {
        const ok = await sendTelegramMessage(chatId, expiringMessage);
        if (ok) expiringSent = true;
      }
    }

    // 2. Bekleyen / geciken notlar (her biri aksiyon butonlarıyla)
    let notesSent = 0;

    for (const note of dueNotes) {
      const customer = note.musteri_id as unknown as {
        ad?: string;
        soyad?: string;
        telefon_no?: string;
      } | null;

      const personLabel = customer?.ad
        ? `${customer.ad} ${customer.soyad || ''}`.trim()
        : note.kisi_adi;

      const isOverdue = note.hatirlatma_tarihi && new Date(note.hatirlatma_tarihi) < now;
      const header = isOverdue ? '🔴 <b>Geciken Hatırlatma</b>' : '📅 <b>Bugünün Hatırlatması</b>';

      const messageLines = [
        header,
        '',
        `<b>${escapeHtml(note.baslik)}</b>`,
        note.icerik && note.icerik !== note.baslik
          ? `\n${escapeHtml(note.icerik.slice(0, 600))}`
          : null,
        personLabel ? `\n👤 <b>Kişi:</b> ${escapeHtml(personLabel)}` : null,
        customer?.telefon_no ? `📞 <b>Telefon:</b> ${escapeHtml(customer.telefon_no)}` : null,
        note.hatirlatma_tarihi
          ? `⏰ <b>Tarih:</b> ${formatIstanbulDate(note.hatirlatma_tarihi)}`
          : null,
      ].filter(Boolean);

      let anyDelivered = false;
      for (const chatId of allowedChatIds) {
        const ok = await sendTelegramMessage(
          chatId,
          messageLines.join('\n'),
          buildReminderKeyboard(String(note._id))
        );
        if (ok) anyDelivered = true;
      }

      if (anyDelivered) {
        note.son_hatirlatma_tarihi = now;
        note.hatirlatma_sayisi = (note.hatirlatma_sayisi || 0) + 1;
        await note.save();
        notesSent++;
      }
    }

    return NextResponse.json({
      success: true,
      notesChecked: dueNotes.length,
      notesSent,
      expiringCount: expiringList.length,
      expiringSent,
      timestamp: now.toISOString(),
    });
  } catch (error) {
    console.error('GET /api/reminders/check hatası:', error);
    return NextResponse.json(
      { success: false, error: 'Hatırlatma kontrolünde hata oluştu' },
      { status: 500 }
    );
  }
}
