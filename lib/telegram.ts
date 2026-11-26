const TELEGRAM_API_BASE = 'https://api.telegram.org';

function getBotToken(): string | null {
  return process.env.TELEGRAM_BOT_TOKEN || null;
}

export interface InlineKeyboardMarkup {
  inline_keyboard: Array<Array<{ text: string; callback_data: string }>>;
}

export async function sendTelegramMessage(
  chatId: string | number,
  text: string,
  replyMarkup?: InlineKeyboardMarkup
): Promise<boolean> {
  const token = getBotToken();
  if (!token) {
    console.warn('TELEGRAM_BOT_TOKEN tanımlı değil, mesaj gönderilemedi.');
    return false;
  }

  const res = await fetch(`${TELEGRAM_API_BASE}/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    }),
  });

  if (!res.ok) {
    console.error('Telegram sendMessage hatası:', res.status, await res.text());
    return false;
  }

  return true;
}

export async function answerCallbackQuery(
  callbackQueryId: string,
  text?: string
): Promise<void> {
  const token = getBotToken();
  if (!token) return;

  await fetch(`${TELEGRAM_API_BASE}/bot${token}/answerCallbackQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      callback_query_id: callbackQueryId,
      ...(text ? { text } : {}),
    }),
  });
}

export async function editTelegramMessageText(
  chatId: string | number,
  messageId: number,
  text: string
): Promise<void> {
  const token = getBotToken();
  if (!token) return;

  await fetch(`${TELEGRAM_API_BASE}/bot${token}/editMessageText`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      message_id: messageId,
      text,
      parse_mode: 'HTML',
    }),
  });
}

export async function downloadTelegramFileAsBase64(
  fileId: string
): Promise<{ base64: string; mimeType: string } | null> {
  const token = getBotToken();
  if (!token) return null;

  const fileMetaRes = await fetch(
    `${TELEGRAM_API_BASE}/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`
  );
  if (!fileMetaRes.ok) return null;

  const fileMeta = await fileMetaRes.json();
  const filePath = fileMeta?.result?.file_path;
  if (!filePath) return null;

  const fileRes = await fetch(`${TELEGRAM_API_BASE}/file/bot${token}/${filePath}`);
  if (!fileRes.ok) return null;

  const arrayBuffer = await fileRes.arrayBuffer();
  const base64 = Buffer.from(arrayBuffer).toString('base64');
  const mimeType = filePath.endsWith('.mp3')
    ? 'audio/mpeg'
    : filePath.endsWith('.m4a')
      ? 'audio/mp4'
      : 'audio/ogg';

  return { base64, mimeType };
}

export function buildReminderKeyboard(noteId: string): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: '✅ Tamamlandı', callback_data: `done:${noteId}` },
        { text: '⏰ 1 Saat Ertele', callback_data: `snooze_1h:${noteId}` },
      ],
      [
        { text: '📅 Yarın 09:00', callback_data: `snooze_tomorrow:${noteId}` },
        { text: '🗑 Sil', callback_data: `delete:${noteId}` },
      ],
    ],
  };
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function formatIstanbulDate(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}
