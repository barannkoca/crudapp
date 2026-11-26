export interface ParsedNoteResult {
  baslik: string;
  icerik: string;
  kisi_adi: string | null;
  hatirlatma_tarihi: string | null; // ISO 8601 string or null
  oncelik: 'dusuk' | 'normal' | 'yuksek';
  usedAI: boolean;
}

const NOTE_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    baslik: {
      type: 'STRING',
      description: 'Notun kısa, net ve aksiyon odaklı başlığı (en fazla 100 karakter).',
    },
    icerik: {
      type: 'STRING',
      description: 'Konuşmanın veya notun düzenli tam metni / özeti.',
    },
    kisi_adi: {
      type: 'STRING',
      nullable: true,
      description: 'Not içinde geçen kişi veya müşteri adı. Yoksa null.',
    },
    hatirlatma_tarihi: {
      type: 'STRING',
      nullable: true,
      description:
        'Hatırlatma tarih ve saati ISO 8601 formatında +03:00 saat dilimiyle (ör: 2026-11-27T10:00:00+03:00). Tarih belirtilmemişse null. Sadece gün verilmişse saat 09:00:00+03:00 kullan.',
    },
    oncelik: {
      type: 'STRING',
      enum: ['dusuk', 'normal', 'yuksek'],
      description: 'Notun aciliyetine göre öncelik seviyesi.',
    },
  },
  required: ['baslik', 'icerik', 'oncelik'],
};

function getIstanbulNowString(): string {
  const now = new Date();
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'long',
  }).format(now);
}

function buildPrompt(extraText?: string): string {
  const istanbulNow = getIstanbulNowString();
  return [
    'Sen bir danışmanlık ofisinin kişisel iş asistanısın.',
    `Şu anki yerel tarih ve saat (Europe/Istanbul, UTC+03:00): ${istanbulNow}`,
    'Kullanıcının telefon görüşmesi sonrası bıraktığı notu veya ses kaydını analiz et ve Türkçe olarak yapılandırılmış JSON döndür.',
    'Kurallar:',
    '- Göreli tarihleri ("yarın", "haftaya salı", "2 saat sonra", "cuma öğleden sonra") yukarıdaki güncel tarihe göre doğru ISO 8601 (+03:00) tarihine çevir.',
    '- Tarih/zaman belirtilmemişse hatirlatma_tarihi alanını null bırak.',
    '- Sadece gün belirtilip saat belirtilmediyse varsayılan saat 09:00:00+03:00 olsun.',
    '- Acil, hemen, çok önemli gibi ifadeler varsa oncelik "yuksek", aksi halde "normal" olsun.',
    extraText ? `\nKullanıcı notu:\n"""${extraText}"""` : '\nEkteki ses kaydını dinleyip metne dökerek JSON oluştur.',
  ].join('\n');
}

function fallbackParse(text: string): ParsedNoteResult {
  const cleaned = text.trim();
  const firstLine = cleaned.split('\n')[0] || cleaned;
  const baslik = firstLine.length > 80 ? `${firstLine.slice(0, 77)}...` : firstLine;
  return {
    baslik: baslik || 'Yeni Not',
    icerik: cleaned,
    kisi_adi: null,
    hatirlatma_tarihi: null,
    oncelik: 'normal',
    usedAI: false,
  };
}

async function callGeminiStructured(parts: Array<Record<string, unknown>>): Promise<ParsedNoteResult | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }

  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: NOTE_RESPONSE_SCHEMA,
        temperature: 0.1,
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    console.error('Gemini API hatası:', response.status, errText);
    return null;
  }

  const data = await response.json();
  const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawJson) {
    return null;
  }

  const parsed = JSON.parse(rawJson);
  let validDate: string | null = null;
  if (parsed.hatirlatma_tarihi) {
    const d = new Date(parsed.hatirlatma_tarihi);
    if (!Number.isNaN(d.getTime())) {
      validDate = d.toISOString();
    }
  }

  return {
    baslik: String(parsed.baslik || 'Yeni Not').slice(0, 200),
    icerik: String(parsed.icerik || parsed.baslik || '').slice(0, 5000),
    kisi_adi: parsed.kisi_adi ? String(parsed.kisi_adi).trim() : null,
    hatirlatma_tarihi: validDate,
    oncelik: ['dusuk', 'normal', 'yuksek'].includes(parsed.oncelik) ? parsed.oncelik : 'normal',
    usedAI: true,
  };
}

export async function parseNoteText(text: string): Promise<ParsedNoteResult> {
  try {
    const aiResult = await callGeminiStructured([{ text: buildPrompt(text) }]);
    if (aiResult) return aiResult;
  } catch (error) {
    console.error('Gemini metin ayrıştırma hatası:', error);
  }
  return fallbackParse(text);
}

export async function parseNoteAudio(
  audioBase64: string,
  mimeType: string = 'audio/ogg'
): Promise<ParsedNoteResult | null> {
  try {
    return await callGeminiStructured([
      {
        inlineData: {
          mimeType,
          data: audioBase64,
        },
      },
      { text: buildPrompt() },
    ]);
  } catch (error) {
    console.error('Gemini ses ayrıştırma hatası:', error);
    return null;
  }
}
