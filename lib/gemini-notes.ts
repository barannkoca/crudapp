export interface ParsedNoteResult {
  baslik: string;
  icerik: string;
  kisi_adi: string | null;
  hatirlatma_tarihi: string | null; // ISO 8601 string or null
  oncelik: 'dusuk' | 'normal' | 'yuksek';
  usedAI: boolean;
  aiError?: string;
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
        'Hatırlatma tarih ve saati ISO 8601 formatında +03:00 saat dilimiyle (ör: 2026-11-27T22:24:00+03:00). Tarih veya saat belirtilmemişse null. Sadece gün verilmişse saat 09:00:00+03:00 kullan.',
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
  const datePart = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const timePart = new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);
  const weekday = new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    weekday: 'long',
  }).format(now);

  return `${datePart} ${timePart} (${weekday}, UTC+03:00)`;
}

function buildPrompt(extraText?: string): string {
  const istanbulNow = getIstanbulNowString();
  return [
    'Sen bir danışmanlık ofisinin kişisel iş asistanısın.',
    `Şu anki yerel tarih ve saat (Europe/Istanbul): ${istanbulNow}`,
    'Kullanıcının mesajını veya ses kaydını analiz et ve Türkçe olarak yapılandırılmış JSON döndür.',
    'Kurallar:',
    '- Göreli tarih ve saatleri ("bugün 22.24", "yarın 14:00", "haftaya salı", "2 saat sonra", "cuma öğleden sonra") yukarıdaki güncel tarihe göre tam ISO 8601 (+03:00) formatına çevir.',
    '- Türkçe saat yazımlarını ("22.24", "22:24", "saat 10", "akşam 8") doğru saate çevir.',
    '- Tarih/zaman belirtilmemişse hatirlatma_tarihi alanını null bırak.',
    '- Sadece gün belirtilip saat belirtilmediyse varsayılan saat 09:00:00+03:00 olsun.',
    '- Başlık kısa ve net olsun (ör: "Toplantı", "Ahmet Bey\'i ara").',
    '- Acil, hemen, çok önemli gibi ifadeler varsa oncelik "yuksek", aksi halde "normal" olsun.',
    extraText ? `\nKullanıcı mesajı:\n"""${extraText}"""` : '\nEkteki ses kaydını dinleyip metne dökerek JSON oluştur.',
  ].join('\n');
}

function fallbackParse(text: string, aiError?: string): ParsedNoteResult {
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
    aiError,
  };
}

async function callGeminiStructured(
  parts: Array<Record<string, unknown>>
): Promise<{ result: ParsedNoteResult | null; error?: string }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return { result: null, error: 'GEMINI_API_KEY tanımlı değil' };
  }

  const model = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const generationConfig: Record<string, unknown> = {
    responseMimeType: 'application/json',
    responseSchema: NOTE_RESPONSE_SCHEMA,
    temperature: 0.1,
  };

  // 2.5 serisinde gereksiz düşünme gecikmesini kapatarak webhook yanıtını hızlandır
  if (model.includes('2.5')) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    console.error('Gemini API hatası:', response.status, errText);
    let shortReason = `HTTP ${response.status}`;
    try {
      const errJson = JSON.parse(errText);
      if (errJson?.error?.message) {
        shortReason = `HTTP ${response.status}: ${String(errJson.error.message).slice(0, 120)}`;
      }
    } catch {
      // ignore
    }
    return { result: null, error: shortReason };
  }

  const data = await response.json();
  const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawJson) {
    return { result: null, error: 'Gemini boş yanıt döndürdü' };
  }

  const parsed = JSON.parse(rawJson);
  let validDate: string | null = null;
  if (parsed.hatirlatma_tarihi && parsed.hatirlatma_tarihi !== 'null') {
    const d = new Date(parsed.hatirlatma_tarihi);
    if (!Number.isNaN(d.getTime())) {
      validDate = d.toISOString();
    }
  }

  return {
    result: {
      baslik: String(parsed.baslik || 'Yeni Not').slice(0, 200),
      icerik: String(parsed.icerik || parsed.baslik || '').slice(0, 5000),
      kisi_adi:
        parsed.kisi_adi && parsed.kisi_adi !== 'null'
          ? String(parsed.kisi_adi).trim()
          : null,
      hatirlatma_tarihi: validDate,
      oncelik: ['dusuk', 'normal', 'yuksek'].includes(parsed.oncelik)
        ? parsed.oncelik
        : 'normal',
      usedAI: true,
    },
  };
}

export async function parseNoteText(text: string): Promise<ParsedNoteResult> {
  try {
    const { result, error } = await callGeminiStructured([{ text: buildPrompt(text) }]);
    if (result) return result;
    return fallbackParse(text, error);
  } catch (error) {
    console.error('Gemini metin ayrıştırma hatası:', error);
    return fallbackParse(text, error instanceof Error ? error.message : 'Bilinmeyen hata');
  }
}

export async function parseNoteAudio(
  audioBase64: string,
  mimeType: string = 'audio/ogg'
): Promise<ParsedNoteResult | null> {
  try {
    const { result } = await callGeminiStructured([
      {
        inlineData: {
          mimeType,
          data: audioBase64,
        },
      },
      { text: buildPrompt() },
    ]);
    return result;
  } catch (error) {
    console.error('Gemini ses ayrıştırma hatası:', error);
    return null;
  }
}
