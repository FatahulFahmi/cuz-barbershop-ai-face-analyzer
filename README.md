# Cuz Barbershop — AI Face Analyzer Module

Modul Node.js untuk menganalisis bentuk wajah pelanggan dan merekomendasikan gaya rambut dari katalog **Cuz Barbershop** menggunakan **Gemini API** (`@google/genai`).

Kontrak input dan output modul ini sudah disesuaikan 100% dengan frontend [cuz-barbershop](https://github.com/DiahPL/cuz-barbershop).

---

## Struktur Folder

```text
cuz-barbershop-ai-face-analyzer/
├── src/
│   ├── data/
│   │   └── hairstyles.json   # Katalog resmi gaya rambut (ID & photo_url sesuai FE)
│   ├── faceAnalyzer.js       # Fungsi utama analyzeFace() & validasi wajah
│   └── index.js              # Entry point export modul
├── scripts/
│   ├── test-analyzer.js      # Skrip uji coba via terminal
│   └── dev-server.js         # Server uji coba lokal (tanpa framework tambahan)
├── .env.example
└── package.json
```

---

## Cara Menjalankan & Uji Coba Lokal

1. Salin `.env.example` menjadi `.env`, lalu isi `GEMINI_API_KEY` dari [Google AI Studio](https://aistudio.google.com/apikey):
   ```bash
   cp .env.example .env
   ```
2. Install dependency:
   ```bash
   npm install
   ```
3. Uji coba mode contoh (tanpa API key):
   ```bash
   npm test -- --sample 1
   ```
4. Uji coba dengan foto wajah asli (wajib isi `.env` dulu):
   ```bash
   node --env-file=.env scripts/test-analyzer.js path/ke/foto-wajah.jpg
   ```
5. Jalankan server uji coba di browser (`http://localhost:4000`):
   ```bash
   npm run dev
   ```

---

## Cara Integrasi ke Backend Node.js (Express / Fastify / Next.js)

Teman Backend cukup memanggil `analyzeFace()` di endpoint `POST /api/recommendations`:

```js
import express from 'express';
import multer from 'multer';
import { analyzeFace, InvalidFaceError } from 'cuz-barbershop-ai-face-analyzer';

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // Maksimal 5 MB
});

app.post('/api/recommendations', upload.single('photo'), async (req, res) => {
  try {
    const result = await analyzeFace({
      imageBuffer: req.file?.buffer,
      mimeType: req.file?.mimetype,
      sampleId: req.body?.sample_id,
    });
    res.json(result);
  } catch (err) {
    if (err instanceof InvalidFaceError) {
      return res.status(err.status).json({ error: err.message });
    }
    res.status(500).json({ error: 'Gagal menganalisis foto wajah.' });
  }
});
```

---

## Kontrak Output JSON (Sesuai Frontend)

```json
{
  "face_shape": "Oval",
  "styles": [
    {
      "hairstyle_id": 3,
      "name": "Side Part",
      "reason": "Belahan samping bikin wajah oval terlihat rapi dan tegas.",
      "photo_url": "/images/galeri/side-part.webp"
    }
  ]
}
```
