import { readFileSync } from 'node:fs';
import { GoogleGenAI, Type } from '@google/genai';

const HAIRSTYLES = JSON.parse(
  readFileSync(new URL('./data/hairstyles.json', import.meta.url), 'utf8')
);

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const FACE_SHAPES = ['Oval', 'Bulat', 'Kotak', 'Diamond', 'Hati', 'Lonjong'];

const SAMPLE_RECOMMENDATIONS = {
  1: {
    face_shape: 'Oval',
    styles: [
      buildStyle(3, 'Belahan samping bikin wajah oval terlihat rapi dan tegas. Pas buat kuliah, kerja, atau acara resmi.'),
      buildStyle(1, 'Samping menipis halus dari bawah, atas tetap bervolume. Proporsi wajah oval jadi makin seimbang.'),
      buildStyle(4, 'Lebih rapi dan segar, gampang dirawat. Tiap 3 minggu tinggal rapikan sampingnya.'),
    ],
  },
  2: {
    face_shape: 'Kotak',
    styles: [
      buildStyle(1, 'Gradasi tipis di bawah melembutkan sudut rahang yang tegas tanpa mengurangi kesan maskulin.'),
      buildStyle(3, 'Belahan samping memberi dimensi asimetris yang menyeimbangkan lebar dahi dan rahang.'),
      buildStyle(6, 'Potongan cepak bersih menonjolkan karakter rahang kotak yang kuat dan praktis dirawat.'),
    ],
  },
};

export class InvalidFaceError extends Error {
  constructor(message, status = 422) {
    super(message);
    this.name = 'InvalidFaceError';
    this.status = status;
  }
}

function buildStyle(hairstyleId, reason) {
  const item = HAIRSTYLES.find((h) => h.id === Number(hairstyleId));
  if (!item) return null;
  return {
    hairstyle_id: item.id,
    name: item.name,
    reason,
    photo_url: item.photo_url,
  };
}

function normalizeFaceMetrics(faceMetrics) {
  if (!faceMetrics) return null;
  let obj = faceMetrics;
  if (typeof faceMetrics === 'string') {
    try {
      obj = JSON.parse(faceMetrics);
    } catch {
      return null;
    }
  }
  if (typeof obj !== 'object' || Array.isArray(obj)) return null;
  if (typeof obj.length_to_width_ratio !== 'number') return null;
  return {
    landmark_count: Number(obj.landmark_count) || 478,
    length_to_width_ratio: Number(obj.length_to_width_ratio),
    forehead_to_cheekbone_ratio: Number(obj.forehead_to_cheekbone_ratio),
    jaw_to_cheekbone_ratio: Number(obj.jaw_to_cheekbone_ratio),
    jaw_to_forehead_ratio: Number(obj.jaw_to_forehead_ratio),
    jaw_angle_deg: Number(obj.jaw_angle_deg),
    geometric_hint: String(obj.geometric_hint || ''),
  };
}

function buildPrompt(faceMetrics = null) {
  const catalogText = HAIRSTYLES.map(
    (h) => `- id: ${h.id}, name: "${h.name}", desc: "${h.description}"`
  ).join('\n');

  const metricsBlock = faceMetrics
    ? `\nData Pengukuran Geometri MediaPipe Face Landmarker (${faceMetrics.landmark_count} titik wajah):
- Rasio Panjang Wajah / Lebar Tulang Pipi: ${faceMetrics.length_to_width_ratio}
- Rasio Lebar Dahi / Lebar Tulang Pipi: ${faceMetrics.forehead_to_cheekbone_ratio}
- Rasio Lebar Rahang / Lebar Tulang Pipi: ${faceMetrics.jaw_to_cheekbone_ratio}
- Rasio Lebar Rahang / Lebar Dahi: ${faceMetrics.jaw_to_forehead_ratio}
- Sudut Rahang (Gonion Angle): ${faceMetrics.jaw_angle_deg} derajat
- Indikasi Geometri Awal: ${faceMetrics.geometric_hint}
Gunakan angka pengukuran MediaPipe di atas sebagai referensi matematis utama lalu padukan dengan pengamatan visual garis rambut, pipi, dan dagu pada foto.\n`
    : '';

  return `Kamu adalah konsultan barber profesional di Cuz Barbershop.
Analisis foto yang diberikan secara objektif untuk menentukan bentuk wajah pelanggan dan rekomendasikan 3 gaya rambut terbaik HANYA dari katalog resmi di bawah ini.
${metricsBlock}
Aturan validasi foto:
1. Jika foto TIDAK berisi wajah manusia yang jelas (benda, hewan, terlalu gelap/blur, wajah tertutup penuh, atau lebih dari 1 wajah), set "valid_face": false dan isi "error_message" dalam bahasa Indonesia yang sopan.
2. Jika wajah jelas, amati dulu proporsi anatomi wajah di "facial_observations" (perbandingan panjang vs lebar wajah, lebar dahi vs tulang pipi vs rahang, serta ketegasan sudut rahang & dagu). JANGAN langsung menebak "Oval" sebagai jawaban aman! Gunakan kriteria berikut:
   - "Bulat": Panjang dan lebar wajah hampir sama, pipi penuh, garis rahang & dagu membulat lembut tanpa sudut tajam.
   - "Kotak": Rahang tegas bersudut tajam, lebar dahi, tulang pipi, dan rahang hampir sejajar.
   - "Diamond": Tulang pipi adalah bagian paling lebar, sedangkan dahi lebih sempit dan dagu meruncing.
   - "Hati": Area dahi/pelipis paling lebar lalu menyempit jelas menuju dagu yang lancip.
   - "Lonjong": Wajah tampak jelas jauh lebih panjang daripada lebarnya (dahi, pipi, rahang relatif sejajar memanjang).
   - "Oval": Proporsi seimbang (panjang sekitar 1.3–1.5x lebar), tulang pipi sedikit lebih lebar dari dahi/rahang, dagu melengkung halus tanpa sudut kotak atau pipi bulat penuh.
3. Pilih TEPAT 3 gaya rambut paling cocok dari katalog berikut (urutkan dari yang paling direkomendasikan):
${catalogText}

Aturan penulisan "reason" tiap gaya rambut:
- Bahasa Indonesia yang wajar, ringkas, dan seperti capster barbershop bicara langsung ke pelanggan (maksimal 2 kalimat, tanpa emoji).
- Jelaskan kenapa potongan itu pas dengan bentuk wajah dan karakter rambut di foto.`;
}

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    valid_face: { type: Type.BOOLEAN },
    error_message: { type: Type.STRING },
    facial_observations: { type: Type.STRING },
    face_shape: {
      type: Type.STRING,
      enum: FACE_SHAPES,
    },
    styles: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          hairstyle_id: { type: Type.INTEGER },
          reason: { type: Type.STRING },
        },
        required: ['hairstyle_id', 'reason'],
      },
    },
  },
  required: ['valid_face'],
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function generateWithRetry(ai, params, maxRetries = 2) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await ai.models.generateContent(params);
    } catch (err) {
      const status = err?.status ?? err?.code;
      const isTransient = status === 503 || status === 429;
      if (!isTransient || attempt === maxRetries) throw err;
      await sleep(1200 * (attempt + 1));
    }
  }
}

/**
 * Menganalisis foto wajah atau sample_id dan mengembalikan rekomendasi gaya rambut
 * sesuai kontrak JSON Frontend Cuz Barbershop.
 *
 * @param {object} params
 * @param {Buffer} [params.imageBuffer] - Buffer gambar foto wajah.
 * @param {string} [params.mimeType] - MIME type gambar (image/jpeg, image/png, image/webp).
 * @param {number|string} [params.sampleId] - ID foto contoh dari frontend (1 atau 2).
 * @param {string} [params.apiKey] - Gemini API Key (default: process.env.GEMINI_API_KEY).
 * @param {string} [params.model] - Model Gemini (default: process.env.GEMINI_MODEL || 'gemini-2.5-flash').
 * @returns {Promise<{ face_shape: string, styles: Array<{ hairstyle_id: number, name: string, reason: string, photo_url: string }> }>}
 */
export async function analyzeFace({
  imageBuffer,
  mimeType,
  sampleId,
  faceMetrics,
  apiKey = process.env.GEMINI_API_KEY,
  model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  includeDebug = false,
} = {}) {
  if (sampleId !== undefined && sampleId !== null && sampleId !== '') {
    const sample = SAMPLE_RECOMMENDATIONS[Number(sampleId)];
    if (!sample) {
      throw new InvalidFaceError('Foto contoh tidak ditemukan.', 400);
    }
    return sample;
  }

  if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
    throw new InvalidFaceError('Foto wajah wajib diunggah.', 400);
  }

  const normalizedMime = String(mimeType || '').toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
    throw new InvalidFaceError('Format foto harus JPG, PNG, atau WEBP.', 400);
  }

  if (!apiKey) {
    throw new Error('GEMINI_API_KEY belum diatur di environment variable.');
  }

  const normalizedMetrics = normalizeFaceMetrics(faceMetrics);
  const startedAt = Date.now();
  const ai = new GoogleGenAI({ apiKey });
  const response = await generateWithRetry(ai, {
    model,
    contents: [
      {
        inlineData: {
          mimeType: normalizedMime === 'image/jpg' ? 'image/jpeg' : normalizedMime,
          data: imageBuffer.toString('base64'),
        },
      },
      buildPrompt(normalizedMetrics),
    ],
    config: {
      responseMimeType: 'application/json',
      responseSchema: RESPONSE_SCHEMA,
      temperature: 0.3,
    },
  });

  let parsed;
  try {
    parsed = JSON.parse(response.text);
  } catch {
    throw new Error('Respons AI tidak berbentuk JSON yang valid.');
  }

  if (!parsed.valid_face) {
    throw new InvalidFaceError(
      parsed.error_message ||
        'Wajah tidak terdeteksi jelas. Gunakan foto wajah yang terang dan menghadap depan.',
      422
    );
  }

  const styles = (parsed.styles || [])
    .map((item) => buildStyle(item.hairstyle_id, item.reason))
    .filter(Boolean)
    .slice(0, 3);

  if (styles.length === 0) {
    throw new Error('AI tidak mengembalikan rekomendasi gaya rambut yang valid.');
  }

  const result = {
    face_shape: FACE_SHAPES.includes(parsed.face_shape) ? parsed.face_shape : 'Oval',
    styles,
  };

  if (includeDebug) {
    result._debug = {
      source: normalizedMetrics ? 'hybrid-mediapipe-gemini' : 'gemini-api-live',
      model,
      latency_ms: Date.now() - startedAt,
      timestamp: new Date().toISOString(),
      facial_observations: parsed.facial_observations || '',
      mediapipe_metrics: normalizedMetrics,
    };
  }

  return result;
}

export { HAIRSTYLES };
