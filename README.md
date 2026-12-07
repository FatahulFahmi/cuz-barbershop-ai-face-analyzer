# Cuz Barbershop — Hybrid AI Face Analyzer Module (v1.1)

Modul **Hybrid AI** (**MediaPipe 478 Face Landmarker + Gemini API**) untuk menganalisis bentuk wajah pelanggan secara presisi dan merekomendasikan gaya rambut resmi dari katalog **Cuz Barbershop**.

Kontrak input dan output modul ini sudah disesuaikan 100% dengan frontend [cuz-barbershop](https://github.com/DiahPL/cuz-barbershop).

---

## Arsitektur Hybrid AI (Opsi C)

1. **Tahap 1 — Browser Quality Gate & Geometric Extractor (`src/browser/mediapipeValidator.js`):**
   - Menggunakan **Google MediaPipe Face Landmarker** (478 titik koordinat wajah) langsung di browser secara *real-time* dan **100% gratis**.
   - Menolak foto kosong, lebih dari 1 wajah, wajah terlalu jauh, kepala miring (*roll*), atau wajah menoleh ke samping (*yaw*) **sebelum** memanggil API (menghemat kuota Gemini API).
   - Menghitung rasio matematis wajah: `length_to_width_ratio`, `forehead_to_cheekbone_ratio`, `jaw_to_cheekbone_ratio`, `jaw_to_forehead_ratio`, dan `jaw_angle_deg`.
2. **Tahap 2 — Multimodal Barber Consultant (`src/faceAnalyzer.js`):**
   - Menggunakan **Gemini API** (`gemini-3.5-flash-lite`) dengan *Structured JSON Output* + *Auto-Retry*.
   - Memadukan foto asli pelanggan (tekstur rambut & kontur wajah) dengan angka rasio geometri MediaPipe untuk menentukan bentuk wajah (`Oval`, `Bulat`, `Kotak`, `Diamond`, `Hati`, `Lonjong`) serta memilih 3 gaya rambut paling cocok.

---

## Struktur Folder

```text
cuz-barbershop-ai-face-analyzer/
├── src/
│   ├── browser/
│   │   └── mediapipeValidator.js # Validasi kamera/foto & ekstraksi 478 titik MediaPipe
│   ├── data/
│   │   └── hairstyles.json       # Katalog resmi gaya rambut (ID & photo_url sesuai FE)
│   ├── faceAnalyzer.js           # Fungsi utama analyzeFace() (Gemini API + fusi metrik)
│   └── index.js                  # Entry point export modul Backend
├── scripts/
│   ├── test-analyzer.js          # Skrip uji coba via terminal
│   └── dev-server.js             # Lab Uji Hybrid AI lokal (http://localhost:4000)
├── .env.example
└── package.json
```

---

## Cara Menjalankan & Uji Coba Lokal

1. Salin `.env.example` menjadi `.env`, lalu isi `GEMINI_API_KEY` dari [Google AI Studio](https://aistudio.google.com/apikey).
2. Install dependency:
   ```bash
   npm install
   ```
3. Jalankan **Lab Uji Hybrid AI** di browser (`http://localhost:4000`):
   ```bash
   npm run dev
   ```
   Buka `http://localhost:4000` untuk mencoba deteksi jaring 478 titik wajah MediaPipe secara *live* di kamera maupun unggah foto!

---

## Cara Integrasi ke Backend Node.js (Express)

```js
import express from 'express';
import multer from 'multer';
import { analyzeFace, InvalidFaceError } from 'cuz-barbershop-ai-face-analyzer';

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

app.post('/api/recommendations', upload.single('photo'), async (req, res) => {
  try {
    const result = await analyzeFace({
      imageBuffer: req.file?.buffer,
      mimeType: req.file?.mimetype,
      sampleId: req.body?.sample_id,
      faceMetrics: req.body?.face_metrics, // Opsional: JSON rasio dari MediaPipe FE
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
  "face_shape": "Kotak",
  "styles": [
    {
      "hairstyle_id": 1,
      "name": "Low Fade",
      "reason": "Gradasi tipis di bawah melembutkan sudut rahang tegas tanpa mengurangi kesan rapi.",
      "photo_url": "/images/galeri/low-fade.webp"
    }
  ]
}
```
