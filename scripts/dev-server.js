import http from 'node:http';
import { Readable } from 'node:stream';
import { analyzeFace, InvalidFaceError } from '../src/index.js';

const PORT = Number(process.env.PORT || 4000);

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': '*',
  });
  res.end(JSON.stringify(data, null, 2));
}

const TEST_HTML = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Test AI Face Analyzer — Cuz Barbershop</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 820px; margin: 2rem auto; padding: 0 1rem 3rem; background: #121110; color: #ede6da; }
    h1, h2, h3 { color: #e3b36b; margin-top: 0; }
    .grid { display: grid; gap: 1.25rem; grid-template-columns: 1fr; }
    @media (min-width: 700px) { .grid { grid-template-columns: 280px 1fr; } }
    .card { border: 1px solid #3a3631; padding: 1.25rem; border-radius: 16px; background: #1b1917; }
    .frame { position: relative; width: 100%; aspect-ratio: 4 / 5; border-radius: 20px; overflow: hidden; border: 2px solid #3a3631; background: #0e0d0b; display: flex; align-items: center; justify-content: center; }
    .frame video, .frame img { width: 100%; height: 100%; object-fit: cover; }
    .frame video { transform: scaleX(-1); }
    .guide { position: absolute; inset: 12% 16%; border: 2px dashed #e3b36b; border-radius: 50%; pointer-events: none; }
    .placeholder { color: #8c8378; font-size: 0.9rem; text-align: center; padding: 1rem; }
    .btns { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.75rem; }
    button, .btn-label { background: #e3b36b; color: #121110; border: 0; padding: 0.65rem 1.1rem; border-radius: 999px; font-weight: 700; font-size: 0.9rem; cursor: pointer; display: inline-block; }
    button.outline, .btn-label.outline { background: transparent; color: #ede6da; border: 1px solid #3a3631; }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
    input[type="file"] { display: none; }
    select { background: #121110; color: #ede6da; border: 1px solid #3a3631; padding: 0.5rem; border-radius: 8px; width: 100%; margin-top: 0.4rem; }
    .badge { display: inline-block; padding: 0.25rem 0.65rem; border-radius: 999px; font-size: 0.78rem; font-weight: 700; background: #2b2518; color: #e3b36b; border: 1px solid #e3b36b55; }
    .proof { margin-top: 1rem; border: 1px solid #3d5a3b; background: #142014; padding: 1rem; border-radius: 12px; font-size: 0.9rem; line-height: 1.5; }
    .proof strong { color: #8ce99a; }
    .error-box { margin-top: 1rem; border: 1px solid #7a2e2e; background: #261313; color: #ffa8a8; padding: 1rem; border-radius: 12px; }
    pre { background: #0e0d0b; border: 1px solid #2a2724; padding: 1rem; border-radius: 12px; overflow-x: auto; font-size: 0.85rem; line-height: 1.45; }
  </style>
</head>
<body>
  <h1>Lab Uji Coba AI Face Analyzer</h1>
  <p style="color:#b9b0a3;margin-top:-0.5rem;">Halaman khusus pengujian modul AI (kamera langsung / unggah foto + bukti respons live Gemini API).</p>

  <div class="grid">
    <div class="card">
      <div class="frame" id="frame">
        <video id="video" autoplay playsinline muted style="display:none;"></video>
        <div id="guide" class="guide" style="display:none;"></div>
        <img id="preview" alt="Pratinjau foto" style="display:none;" />
        <div id="placeholder" class="placeholder">Belum ada foto.<br/>Buka kamera atau pilih file.</div>
      </div>

      <div class="btns">
        <button type="button" id="btnCam">Buka Kamera</button>
        <button type="button" id="btnSnap" style="display:none;">Potret</button>
        <button type="button" id="btnCloseCam" class="outline" style="display:none;">Tutup</button>
        <label class="btn-label outline" for="fileInput">Unggah Foto</label>
        <input id="fileInput" type="file" accept="image/jpeg,image/png,image/webp" />
      </div>
    </div>

    <div class="card">
      <h3>Pengaturan Uji</h3>
      <p style="font-size:0.9rem;color:#b9b0a3;margin-top:0;">Jika memakai foto kamera/unggahan, request dikirim langsung ke <strong>Gemini API</strong>.</p>

      <label style="font-size:0.85rem;color:#b9b0a3;">Mode Sample Statis (opsional, tanpa Gemini):
        <select id="sampleSelect">
          <option value="">-- Gunakan Foto Kamera / Unggahan (Live Gemini) --</option>
          <option value="1">Sample Statis 1 (Oval)</option>
          <option value="2">Sample Statis 2 (Kotak)</option>
        </select>
      </label>

      <div class="btns" style="margin-top:1.1rem;">
        <button type="button" id="btnAnalyze">Analisis Wajah Sekarang</button>
        <button type="button" id="btnReset" class="outline">Reset</button>
      </div>

      <div id="statusArea"></div>
    </div>
  </div>

  <h3 style="margin-top:1.5rem;">Output Kontrak JSON (yang diterima Frontend / Backend):</h3>
  <pre id="out">Belum ada hasil.</pre>

  <script>
    const video = document.getElementById('video');
    const guide = document.getElementById('guide');
    const preview = document.getElementById('preview');
    const placeholder = document.getElementById('placeholder');
    const btnCam = document.getElementById('btnCam');
    const btnSnap = document.getElementById('btnSnap');
    const btnCloseCam = document.getElementById('btnCloseCam');
    const fileInput = document.getElementById('fileInput');
    const sampleSelect = document.getElementById('sampleSelect');
    const btnAnalyze = document.getElementById('btnAnalyze');
    const btnReset = document.getElementById('btnReset');
    const statusArea = document.getElementById('statusArea');
    const out = document.getElementById('out');

    let stream = null;
    let currentBlob = null;

    function stopCamera() {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        stream = null;
      }
      video.style.display = 'none';
      guide.style.display = 'none';
      btnSnap.style.display = 'none';
      btnCloseCam.style.display = 'none';
      btnCam.style.display = 'inline-block';
    }

    function showPreview(blob) {
      currentBlob = blob;
      sampleSelect.value = '';
      preview.src = URL.createObjectURL(blob);
      preview.style.display = 'block';
      placeholder.style.display = 'none';
    }

    btnCam.addEventListener('click', async () => {
      statusArea.innerHTML = '';
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 1600 } },
          audio: false,
        });
        video.srcObject = stream;
        video.style.display = 'block';
        guide.style.display = 'block';
        preview.style.display = 'none';
        placeholder.style.display = 'none';
        btnCam.style.display = 'none';
        btnSnap.style.display = 'inline-block';
        btnCloseCam.style.display = 'inline-block';
      } catch (err) {
        statusArea.innerHTML = '<div class="error-box">Gagal membuka kamera: ' + err.message + '</div>';
      }
    });

    btnCloseCam.addEventListener('click', () => {
      stopCamera();
      if (!currentBlob) placeholder.style.display = 'block';
      else preview.style.display = 'block';
    });

    btnSnap.addEventListener('click', () => {
      if (!video.videoWidth) return;
      const h = video.videoHeight;
      const w = Math.min(video.videoWidth, Math.round(h * 0.8));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = Math.round(w * 1.25);
      const ctx = canvas.getContext('2d');
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, (video.videoWidth - w) / 2, (h - canvas.height) / 2, w, canvas.height, 0, 0, w, canvas.height);
      canvas.toBlob((blob) => {
        stopCamera();
        if (blob) showPreview(new File([blob], 'kamera.jpg', { type: 'image/jpeg' }));
      }, 'image/jpeg', 0.9);
    });

    fileInput.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      stopCamera();
      showPreview(file);
      fileInput.value = '';
    });

    btnReset.addEventListener('click', () => {
      stopCamera();
      currentBlob = null;
      sampleSelect.value = '';
      preview.style.display = 'none';
      placeholder.style.display = 'block';
      statusArea.innerHTML = '';
      out.textContent = 'Belum ada hasil.';
    });

    btnAnalyze.addEventListener('click', async () => {
      const sampleId = sampleSelect.value;
      if (!sampleId && !currentBlob) {
        statusArea.innerHTML = '<div class="error-box">Potret wajah dari kamera atau unggah foto terlebih dahulu!</div>';
        return;
      }

      btnAnalyze.disabled = true;
      statusArea.innerHTML = '<p><span class="badge">Sedang mengirim ke AI...</span></p>';
      out.textContent = 'Memproses...';

      try {
        const fd = new FormData();
        if (sampleId) fd.append('sample_id', sampleId);
        else fd.append('photo', currentBlob, currentBlob.name || 'kamera.jpg');

        const res = await fetch('/api/recommendations?debug=1', { method: 'POST', body: fd });
        const data = await res.json();

        if (!res.ok) {
          statusArea.innerHTML = '<div class="error-box">Error (' + res.status + '): ' + (data.error || 'Gagal') + '</div>';
          out.textContent = JSON.stringify(data, null, 2);
          return;
        }

        const debug = data._debug;
        const cleanContract = { face_shape: data.face_shape, styles: data.styles };
        out.textContent = JSON.stringify(cleanContract, null, 2);

        if (debug) {
          statusArea.innerHTML =
            '<div class="proof">' +
            '<strong>BUKTI LIVE GEMINI API</strong><br/>' +
            '<b>Model:</b> ' + debug.model + ' &nbsp;|&nbsp; <b>Waktu:</b> ' + debug.latency_ms + ' ms<br/>' +
            '<b>Bentuk Wajah:</b> ' + data.face_shape + '<br/>' +
            '<b>Catatan Pengamatan Visual Gemini:</b><br/>' +
            '<em>"' + (debug.facial_observations || '-') + '"</em>' +
            '</div>';
        } else {
          statusArea.innerHTML = '<p><span class="badge">Mode Sample Statis (Tanpa Gemini API)</span></p>';
        }
      } catch (err) {
        statusArea.innerHTML = '<div class="error-box">Gagal menghubungi server: ' + err.message + '</div>';
      } finally {
        btnAnalyze.disabled = false;
      }
    });
  </script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    return sendJson(res, 204, {});
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(TEST_HTML);
  }

  if (req.method === 'POST' && url.pathname === '/api/recommendations') {
    try {
      const includeDebug = url.searchParams.get('debug') === '1';
      const formData = await new Response(Readable.toWeb(req), {
        headers: req.headers,
      }).formData();
      const sampleId = formData.get('sample_id');
      const photo = formData.get('photo');

      let imageBuffer;
      let mimeType;
      if (photo && typeof photo.arrayBuffer === 'function') {
        imageBuffer = Buffer.from(await photo.arrayBuffer());
        mimeType = photo.type;
      }

      console.log(`[POST /api/recommendations] sampleId=${sampleId ?? '-'} photo=${imageBuffer ? `${imageBuffer.length} bytes (${mimeType})` : '-'}`);

      const result = await analyzeFace({ imageBuffer, mimeType, sampleId, includeDebug: true });
      const { _debug, ...cleanResult } = result;

      console.log(`[200 OK] face_shape=${cleanResult.face_shape}, styles=${cleanResult.styles.map((s) => s.name).join(', ')}`);
      if (_debug?.facial_observations) {
        console.log(`         pengamatan_gemini="${_debug.facial_observations}" (${_debug.latency_ms} ms)`);
      }

      return sendJson(res, 200, includeDebug ? result : cleanResult);
    } catch (err) {
      if (err instanceof InvalidFaceError) {
        console.warn(`[${err.status} InvalidFace] ${err.message}`);
        return sendJson(res, err.status, { error: err.message });
      }
      console.error('[500 Error]', err);
      return sendJson(res, 500, { error: err.message || 'Terjadi kesalahan server AI.' });
    }
  }

  return sendJson(res, 404, { error: 'Endpoint tidak ditemukan.' });
});

server.listen(PORT, () => {
  console.log(`Server uji coba AI berjalan di http://localhost:${PORT}`);
});
