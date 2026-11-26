import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/mongodb';
import { Note } from '@/models/Note';
import { Customer } from '@/models/Customer';
import { OpportunityService } from '@/src/services/opportunity.service';
import { parseNoteAudio, parseNoteText } from '@/lib/gemini-notes';
import {
  answerCallbackQuery,
  buildReminderKeyboard,
  downloadTelegramFileAsBase64,
  editTelegramMessageText,
  escapeHtml,
  formatIstanbulDate,
  sendTelegramMessage,
} from '@/lib/telegram';

function getAllowedUserIds(): string[] {
  const raw = process.env.TELEGRAM_ALLOWED_USER_ID || '';
  return raw
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
}

function isAuthorizedUser(userId?: number | string): boolean {
  if (!userId) return false;
  const allowed = getAllowedUserIds();
  if (allowed.length === 0) return false;
  return allowed.includes(String(userId));
}

async function tryMatchCustomer(kisiAdi: string | null): Promise<string | null> {
  if (!kisiAdi || kisiAdi.trim().length < 2) return null;
  try {
    const parts = kisiAdi.trim().split(/\s+/);
    const escapedFirst = parts[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const query =
      parts.length >= 2
        ? {
            ad: new RegExp(escapedFirst, 'i'),
            soyad: new RegExp(parts.slice(1).join(' ').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'),
          }
        : {
            $or: [
              { ad: new RegExp(escapedFirst, 'i') },
              { soyad: new RegExp(escapedFirst, 'i') },
            ],
          };

    const customer = await (Customer as any).findOne(query).select('_id').lean();
    return customer ? String((customer as { _id: unknown })._id) : null;
  } catch {
    return null;
  }
}

function getTomorrowAtNineIstanbul(): Date {
  const now = new Date();
  // Istanbul UTC+3: yarının tarihi + 09:00:00+03:00
  const istanbulParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(now.getTime() + 24 * 60 * 60 * 1000));
  return new Date(`${istanbulParts}T09:00:00+03:00`);
}

export async function POST(request: NextRequest) {
  try {
    // 1. Webhook secret kontrolü (üretimde zorunlu — dışarıdan sahte POST engellenir)
    const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (!expectedSecret && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ error: 'Webhook secret yapılandırılmamış' }, { status: 401 });
    }
    if (expectedSecret) {
      const incomingSecret = request.headers.get('x-telegram-bot-api-secret-token');
      if (incomingSecret !== expectedSecret) {
        return NextResponse.json({ error: 'Geçersiz secret token' }, { status: 401 });
      }
    }

    const update = await request.json();

    // 2. Inline buton tıklamaları (Callback Query)
    if (update.callback_query) {
      const cq = update.callback_query;
      const fromId = cq.from?.id;
      const chatId = cq.message?.chat?.id;
      const messageId = cq.message?.message_id;
      const data: string = cq.data || '';

      if (!isAuthorizedUser(fromId)) {
        await answerCallbackQuery(cq.id, 'Yetkisiz erişim.');
        return NextResponse.json({ ok: true });
      }

      const [action, noteId] = data.split(':');
      if (!noteId || !mongoose.Types.ObjectId.isValid(noteId)) {
        await answerCallbackQuery(cq.id, 'Geçersiz kayıt.');
        return NextResponse.json({ ok: true });
      }

      await connectDB();

      if (action === 'done') {
        const updated = await Note.findByIdAndUpdate(
          noteId,
          { durum: 'tamamlandi' },
          { new: true }
        ).lean();
        await answerCallbackQuery(cq.id, 'Tamamlandı olarak işaretlendi ✅');
        if (chatId && messageId && updated) {
          await editTelegramMessageText(
            chatId,
            messageId,
            `✅ <b>Tamamlandı:</b> ${escapeHtml((updated as any).baslik)}`
          );
        }
      } else if (action === 'snooze_1h') {
        const nextTime = new Date(Date.now() + 60 * 60 * 1000);
        const updated = await Note.findByIdAndUpdate(
          noteId,
          {
            durum: 'bekliyor',
            hatirlatma_tarihi: nextTime,
            son_hatirlatma_tarihi: null,
          },
          { new: true }
        ).lean();
        await answerCallbackQuery(cq.id, '1 saat ertelendi ⏰');
        if (chatId && messageId && updated) {
          await editTelegramMessageText(
            chatId,
            messageId,
            `⏰ <b>1 saat ertelendi:</b> ${escapeHtml((updated as any).baslik)}\nYeni zaman: ${formatIstanbulDate(nextTime)}`
          );
        }
      } else if (action === 'snooze_tomorrow') {
        const nextTime = getTomorrowAtNineIstanbul();
        const updated = await Note.findByIdAndUpdate(
          noteId,
          {
            durum: 'bekliyor',
            hatirlatma_tarihi: nextTime,
            son_hatirlatma_tarihi: null,
          },
          { new: true }
        ).lean();
        await answerCallbackQuery(cq.id, 'Yarın 09:00 olarak ertelendi 📅');
        if (chatId && messageId && updated) {
          await editTelegramMessageText(
            chatId,
            messageId,
            `📅 <b>Yarına ertelendi:</b> ${escapeHtml((updated as any).baslik)}\nYeni zaman: ${formatIstanbulDate(nextTime)}`
          );
        }
      } else if (action === 'delete') {
        await Note.findByIdAndDelete(noteId);
        await answerCallbackQuery(cq.id, 'Not silindi 🗑');
        if (chatId && messageId) {
          await editTelegramMessageText(chatId, messageId, '🗑 Not silindi.');
        }
      }

      return NextResponse.json({ ok: true });
    }

    // 3. Normal mesajlar (Metin / Komut / Sesli Mesaj)
    const message = update.message;
    if (!message) {
      return NextResponse.json({ ok: true });
    }

    const fromId = message.from?.id;
    const chatId = message.chat?.id;

    if (!isAuthorizedUser(fromId)) {
      console.warn(`Yetkisiz Telegram erişim denemesi: ${fromId}`);
      return NextResponse.json({ ok: true });
    }

    const text: string = (message.text || '').trim();

    if (text === '/start' || text === '/yardim') {
      await sendTelegramMessage(
        chatId,
        [
          '👋 <b>Turnalar Göç Asistan Bot</b>',
          '',
          'Bana doğrudan <b>yazılı</b> veya <b>sesli</b> not gönderebilirsiniz.',
          'Örnek: <i>"Ahmet Bey ile görüştüm, yarın saat 14:00\'te evrakları isteyeceğim"</i>',
          '',
          '<b>Komutlar:</b>',
          '/bugun — Bugünkü ve geciken hatırlatmalar',
          '/liste — Bekleyen tüm hatırlatmalar',
          '/bitenler — Süresi yaklaşan ikamet/çalışma izinleri',
        ].join('\n')
      );
      return NextResponse.json({ ok: true });
    }

    await connectDB();

    if (text === '/bitenler') {
      const opportunityService = new OpportunityService();
      const expiringRes = await opportunityService.getExpiringOpportunities(60);
      const expiringList: any[] =
        expiringRes.success && Array.isArray(expiringRes.data)
          ? [...expiringRes.data].sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999))
          : [];

      if (expiringList.length === 0) {
        await sendTelegramMessage(
          chatId,
          '✅ Önümüzdeki 60 gün içinde süresi dolacak izin/işlem bulunmuyor.'
        );
        return NextResponse.json({ ok: true });
      }

      const lines = expiringList.slice(0, 20).map((opp, idx) => {
        const name = opp.musteri
          ? `${opp.musteri.ad || ''} ${opp.musteri.soyad || ''}`.trim()
          : 'Bilinmeyen Müşteri';
        const typeLabel =
          opp.islem_turu === 'ikamet_izni'
            ? 'İkamet İzni'
            : opp.islem_turu === 'calisma_izni'
              ? 'Çalışma İzni'
              : 'Diğer İşlem';
        const days = typeof opp.daysLeft === 'number' ? opp.daysLeft : 0;
        const badge = days <= 7 ? '🔴' : days <= 30 ? '🟠' : '🟡';
        const dateStr = opp.expirationDate
          ? new Intl.DateTimeFormat('tr-TR', {
              timeZone: 'Europe/Istanbul',
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
            }).format(new Date(opp.expirationDate))
          : '-';
        return `${idx + 1}. ${badge} <b>${escapeHtml(name)}</b> — ${typeLabel}\n    📅 ${dateStr} · <b>${days} gün kaldı</b>`;
      });

      await sendTelegramMessage(
        chatId,
        `⏳ <b>Süresi Yaklaşan İzinler (60 Gün)</b>\n\n${lines.join('\n\n')}`
      );
      return NextResponse.json({ ok: true });
    }

    if (text === '/bugun' || text === '/liste') {
      const now = new Date();
      const endOfToday = new Date(now);
      endOfToday.setHours(23, 59, 59, 999);

      const query: Record<string, unknown> = { durum: 'bekliyor' };
      if (text === '/bugun') {
        query.hatirlatma_tarihi = { $ne: null, $lte: endOfToday };
      }

      const notes = await Note.find(query)
        .sort({ hatirlatma_tarihi: 1, createdAt: -1 })
        .limit(15)
        .lean();

      if (notes.length === 0) {
        await sendTelegramMessage(
          chatId,
          text === '/bugun'
            ? '✅ Bugün için bekleyen veya gecikmiş hatırlatmanız yok.'
            : '✅ Bekleyen notunuz bulunmuyor.'
        );
        return NextResponse.json({ ok: true });
      }

      const lines = notes.map((n: any, i: number) => {
        const dateStr = n.hatirlatma_tarihi
          ? ` — ⏰ ${formatIstanbulDate(n.hatirlatma_tarihi)}`
          : '';
        const isOverdue = n.hatirlatma_tarihi && new Date(n.hatirlatma_tarihi) < now;
        const prefix = isOverdue ? '🔴' : '📌';
        return `${i + 1}. ${prefix} <b>${escapeHtml(n.baslik)}</b>${dateStr}`;
      });

      await sendTelegramMessage(
        chatId,
        `${text === '/bugun' ? '📅 <b>Bugünkü & Geciken Hatırlatmalar</b>' : '📋 <b>Bekleyen Notlar</b>'}\n\n${lines.join('\n')}`
      );
      return NextResponse.json({ ok: true });
    }

    // 4. Sesli mesaj işleme (DB'ye ses dosyası kaydedilmez, sadece metin kaydedilir)
    if (message.voice?.file_id) {
      const audioFile = await downloadTelegramFileAsBase64(message.voice.file_id);
      if (!audioFile) {
        await sendTelegramMessage(chatId, '❌ Ses dosyası indirilemedi, lütfen tekrar deneyin.');
        return NextResponse.json({ ok: true });
      }

      const parsed = await parseNoteAudio(audioFile.base64, audioFile.mimeType);
      if (!parsed) {
        await sendTelegramMessage(
          chatId,
          '⚠️ Sesli not işlenemedi. GEMINI_API_KEY ayarını kontrol edin veya yazılı not gönderin.'
        );
        return NextResponse.json({ ok: true });
      }

      const matchedCustomerId = await tryMatchCustomer(parsed.kisi_adi);
      const created = await Note.create({
        baslik: parsed.baslik,
        icerik: parsed.icerik,
        musteri_id: matchedCustomerId,
        kisi_adi: parsed.kisi_adi,
        hatirlatma_tarihi: parsed.hatirlatma_tarihi ? new Date(parsed.hatirlatma_tarihi) : null,
        oncelik: parsed.oncelik,
        durum: 'bekliyor',
        kaynak: 'telegram',
      });

      const replyLines = [
        '🎙 <b>Sesli not kaydedildi</b>',
        `<b>Başlık:</b> ${escapeHtml(created.baslik)}`,
        parsed.kisi_adi ? `<b>Kişi:</b> ${escapeHtml(parsed.kisi_adi)}` : null,
        created.hatirlatma_tarihi
          ? `⏰ <b>Hatırlatma:</b> ${formatIstanbulDate(created.hatirlatma_tarihi)}`
          : '📌 Hatırlatma tarihi belirtilmedi (düz not).',
      ].filter(Boolean);

      await sendTelegramMessage(
        chatId,
        replyLines.join('\n'),
        buildReminderKeyboard(String(created._id))
      );
      return NextResponse.json({ ok: true });
    }

    // 5. Yazılı not işleme
    if (text) {
      const parsed = await parseNoteText(text);
      const matchedCustomerId = await tryMatchCustomer(parsed.kisi_adi);

      const created = await Note.create({
        baslik: parsed.baslik,
        icerik: parsed.icerik,
        musteri_id: matchedCustomerId,
        kisi_adi: parsed.kisi_adi,
        hatirlatma_tarihi: parsed.hatirlatma_tarihi ? new Date(parsed.hatirlatma_tarihi) : null,
        oncelik: parsed.oncelik,
        durum: 'bekliyor',
        kaynak: 'telegram',
      });

      const replyLines = [
        '📝 <b>Not kaydedildi</b>',
        `<b>Başlık:</b> ${escapeHtml(created.baslik)}`,
        parsed.kisi_adi ? `<b>Kişi:</b> ${escapeHtml(parsed.kisi_adi)}` : null,
        created.hatirlatma_tarihi
          ? `⏰ <b>Hatırlatma:</b> ${formatIstanbulDate(created.hatirlatma_tarihi)}`
          : '📌 Hatırlatma tarihi belirtilmedi (düz not).',
        !parsed.usedAI && parsed.aiError
          ? `\n⚠️ <i>AI ayrıştırma çalışmadı: ${escapeHtml(parsed.aiError)}</i>`
          : null,
      ].filter(Boolean);

      await sendTelegramMessage(
        chatId,
        replyLines.join('\n'),
        buildReminderKeyboard(String(created._id))
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Telegram webhook hatası:', error);
    // Telegram'ın sürekli retry yapmasını önlemek için 200 dönüyoruz
    return NextResponse.json({ ok: true });
  }
}
