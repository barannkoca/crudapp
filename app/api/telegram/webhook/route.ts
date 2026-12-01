import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/mongodb';
import { Note } from '@/models/Note';
import { Customer } from '@/models/Customer';
import { OpportunityService } from '@/src/services/opportunity.service';
import { parseNoteAudio, parseNoteText, ParsedNoteResult } from '@/lib/gemini-notes';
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
            soyad: new RegExp(
              parts.slice(1).join(' ').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
              'i'
            ),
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
  const istanbulParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(now.getTime() + 24 * 60 * 60 * 1000));
  return new Date(`${istanbulParts}T09:00:00+03:00`);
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

async function sendNotesList(chatId: string | number, onlyToday: boolean) {
  const now = new Date();
  const endOfToday = getEndOfTodayIstanbul(now);

  const query: Record<string, unknown> = { durum: 'bekliyor' };
  if (onlyToday) {
    query.hatirlatma_tarihi = { $ne: null, $lte: endOfToday };
  }

  const notes = await Note.find(query)
    .sort({ hatirlatma_tarihi: 1, createdAt: -1 })
    .limit(15)
    .lean();

  if (notes.length === 0) {
    await sendTelegramMessage(
      chatId,
      onlyToday
        ? '✅ Bugün için bekleyen veya gecikmiş hatırlatmanız yok.'
        : '✅ Bekleyen notunuz bulunmuyor.'
    );
    return;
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
    `${onlyToday ? '📅 <b>Bugünkü & Geciken Hatırlatmalar</b>' : '📋 <b>Bekleyen Notlar</b>'}\n\n${lines.join('\n')}`
  );
}

async function sendExpiringList(chatId: string | number) {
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
    return;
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
}

async function sendSearchResults(chatId: string | number, queryText: string) {
  const escaped = queryText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(escaped, 'i');

  const notes = await Note.find({
    $or: [{ baslik: regex }, { icerik: regex }, { kisi_adi: regex }],
  })
    .sort({ createdAt: -1 })
    .limit(10)
    .lean();

  if (notes.length === 0) {
    await sendTelegramMessage(
      chatId,
      `🔍 "<b>${escapeHtml(queryText)}</b>" ile ilgili kayıtlı not bulunamadı.`
    );
    return;
  }

  const lines = notes.map((n: any, i: number) => {
    const statusIcon = n.durum === 'tamamlandi' ? '✅' : '📌';
    const dateStr = n.hatirlatma_tarihi
      ? `\n    ⏰ ${formatIstanbulDate(n.hatirlatma_tarihi)}`
      : '';
    return `${i + 1}. ${statusIcon} <b>${escapeHtml(n.baslik)}</b>\n    ${escapeHtml(String(n.icerik || '').slice(0, 140))}${dateStr}`;
  });

  await sendTelegramMessage(
    chatId,
    `🔍 <b>"${escapeHtml(queryText)}" için bulunan notlar:</b>\n\n${lines.join('\n\n')}`
  );
}

async function handleParsedAssistantResult(
  chatId: string | number,
  parsed: ParsedNoteResult,
  isVoice: boolean
) {
  if (parsed.intent === 'chat') {
    await sendTelegramMessage(
      chatId,
      escapeHtml(
        parsed.reply ||
          'Merhaba! Yeni not veya hatırlatma eklemek, bugünkü işlerini sormak ya da süresi yaklaşan izinleri görmek için bana yazabilir veya ses kaydı gönderebilirsin.'
      )
    );
    return;
  }

  if (parsed.intent === 'list_today') {
    await sendNotesList(chatId, true);
    return;
  }

  if (parsed.intent === 'list_all_notes') {
    await sendNotesList(chatId, false);
    return;
  }

  if (parsed.intent === 'list_expiring') {
    await sendExpiringList(chatId);
    return;
  }

  if (parsed.intent === 'search_notes' && parsed.search_query) {
    await sendSearchResults(chatId, parsed.search_query);
    return;
  }

  // Varsayılan: create_note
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
    isVoice ? '🎙 <b>Sesli not kaydedildi</b>' : '📝 <b>Not kaydedildi</b>',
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
          'Bana doğal dille <b>yazabilir</b> veya <b>sesli mesaj</b> gönderebilirsin:',
          '• <i>"Ahmet Bey ile görüştüm, yarın 14:00\'te evrakları iste"</i>',
          '• <i>"Bugün ne hatırlatmalarım var?"</i>',
          '• <i>"Süresi biten ikamet izni var mı?"</i>',
          '• <i>"Ahmet Bey ile ne konuşmuştuk?"</i>',
          '',
          '<b>Kısayol Komutlar:</b>',
          '/bugun · /liste · /bitenler',
        ].join('\n')
      );
      return NextResponse.json({ ok: true });
    }

    await connectDB();

    if (text === '/bitenler') {
      await sendExpiringList(chatId);
      return NextResponse.json({ ok: true });
    }

    if (text === '/bugun') {
      await sendNotesList(chatId, true);
      return NextResponse.json({ ok: true });
    }

    if (text === '/liste') {
      await sendNotesList(chatId, false);
      return NextResponse.json({ ok: true });
    }

    // 4. Sesli mesaj işleme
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
          '⚠️ Sesli not işlenemedi. Lütfen tekrar deneyin veya yazılı gönderin.'
        );
        return NextResponse.json({ ok: true });
      }

      await handleParsedAssistantResult(chatId, parsed, true);
      return NextResponse.json({ ok: true });
    }

    // 5. Yazılı mesaj işleme (akıllı niyet algılama)
    if (text) {
      const parsed = await parseNoteText(text);
      await handleParsedAssistantResult(chatId, parsed, false);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Telegram webhook hatası:', error);
    return NextResponse.json({ ok: true });
  }
}
