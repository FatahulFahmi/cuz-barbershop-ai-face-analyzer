import http from 'node:http';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { analyzeFace, generateHairPreview, InvalidFaceError } from '../src/index.js';

const PORT = Number(process.env.PORT || 4000);
const MEDIAPIPE_SCRIPT_PATH = new URL('../src/browser/mediapipeValidator.js', import.meta.url);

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
  <title>Test Hybrid AI (MediaPipe + Gemini) — Cuz Barbershop</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 900px; margin: 2rem auto; padding: 0 1rem 3rem; background: #121110; color: #ede6da; }
    h1, h2, h3 { color: #e3b36b; margin-top: 0; }
    .grid { display: grid; gap: 1.25rem; grid-template-columns: 1fr; }
    @media (min-width: 740px) { .grid { grid-template-columns: 320px 1fr; } }
    .card { border: 1px solid #3a3631; padding: 1.25rem; border-radius: 16px; background: #1b1917; }
    .frame { position: relative; width: 100%; aspect-ratio: 4 / 5; border-radius: 20px; overflow: hidden; border: 2px solid #3a3631; background: #0e0d0b; display: flex; align-items: center; justify-content: center; transition: border-color 0.2s; }
    .frame.valid { border-color: #51cf66; }
    .frame.invalid { border-color: #ff6b6b; }
    .frame video, .frame img { width: 100%; height: 100%; object-fit: cover; }
    .frame video { transform: scaleX(-1); }
    .frame canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
    .guide { position: absolute; inset: 12% 16%; border: 2px dashed #e3b36b88; border-radius: 50%; pointer-events: none; }
    .placeholder { color: #8c8378; font-size: 0.9rem; text-align: center; padding: 1rem; }
    .mp-pill { margin-top: 0.65rem; padding: 0.5rem 0.75rem; border-radius: 10px; font-size: 0.82rem; font-weight: 600; background: #151412; border: 1px solid #3a3631; color: #b9b0a3; }
    .mp-pill.ok { background: #132415; border-color: #3d6b42; color: #8ce99a; }
    .mp-pill.warn { background: #261815; border-color: #7a3535; color: #ffa8a8; }
    .btns { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.75rem; }
    button, .btn-label { background: #e3b36b; color: #121110; border: 0; padding: 0.65rem 1.1rem; border-radius: 999px; font-weight: 700; font-size: 0.88rem; cursor: pointer; display: inline-block; }
    button.outline, .btn-label.outline { background: transparent; color: #ede6da; border: 1px solid #3a3631; }
    button:disabled { opacity: 0.45; cursor: not-allowed; }
    input[type="file"] { display: none; }
    select { background: #121110; color: #ede6da; border: 1px solid #3a3631; padding: 0.5rem; border-radius: 8px; width: 100%; margin-top: 0.4rem; }
    .badge { display: inline-block; padding: 0.25rem 0.65rem; border-radius: 999px; font-size: 0.78rem; font-weight: 700; background: #2b2518; color: #e3b36b; border: 1px solid #e3b36b55; }
    .mp-box { margin-top: 0.9rem; border: 1px solid #364f6b; background: #121c26; padding: 0.85rem 1rem; border-radius: 12px; font-size: 0.84rem; line-height: 1.5; }
    .mp-box strong { color: #74c0fc; }
    .proof { margin-top: 0.9rem; border: 1px solid #3d5a3b; background: #142014; padding: 1rem; border-radius: 12px; font-size: 0.88rem; line-height: 1.5; }
    .proof strong { color: #8ce99a; }
    .error-box { margin-top: 0.9rem; border: 1px solid #7a2e2e; background: #261313; color: #ffa8a8; padding: 0.9rem 1rem; border-radius: 12px; font-size: 0.88rem; }
    pre { background: #0e0d0b; border: 1px solid #2a2724; padding: 1rem; border-radius: 12px; overflow-x: auto; font-size: 0.84rem; line-height: 1.45; }
  </style>
</head>
<body>
  <h1>Lab Uji Hybrid AI (MediaPipe 478 Titik + Gemini)</h1>
  <p style="color:#b9b0a3;margin-top:-0.5rem;">Tahap 1: MediaPipe memvalidasi posisi wajah & mengukur rasio geometri di browser (gratis). Tahap 2: Gemini menganalisis foto + rasio geometri untuk rekomendasi gaya rambut.</p>

  <div class="grid">
    <div class="card">
      <div class="frame" id="frame">
        <video id="video" autoplay playsinline muted style="display:none;"></video>
        <img id="preview" alt="Pratinjau foto" style="display:none;" />
        <canvas id="overlay"></canvas>
        <div id="guide" class="guide" style="display:none;"></div>
        <div id="placeholder" class="placeholder">Belum ada foto.<br/>Buka kamera atau pilih file.</div>
      </div>

      <div id="mpStatus" class="mp-pill">MediaPipe: Menunggu kamera atau foto...</div>

      <div class="btns">
        <button type="button" id="btnCam">Buka Kamera</button>
        <button type="button" id="btnSnap" style="display:none;" disabled>Potret</button>
        <button type="button" id="btnCloseCam" class="outline" style="display:none;">Tutup</button>
        <label class="btn-label outline" for="fileInput">Unggah Foto</label>
        <input id="fileInput" type="file" accept="image/jpeg,image/png,image/webp" />
      </div>
    </div>

    <div class="card">
      <h3>Kontrol & Pengukuran Geometri</h3>

      <label style="font-size:0.84rem;color:#b9b0a3;">Mode Sample Statis (opsional, lewati kamera & Gemini):
        <select id="sampleSelect">
          <option value="">-- Mode Hybrid Live (MediaPipe + Gemini API) --</option>
          <option value="1">Sample Statis 1 (Oval)</option>
          <option value="2">Sample Statis 2 (Kotak)</option>
        </select>
      </label>

      <div id="metricsArea"></div>

      <div class="btns" style="margin-top:1rem;">
        <button type="button" id="btnAnalyze">Analisis Wajah Sekarang</button>
        <button type="button" id="btnReset" class="outline">Reset</button>
      </div>

      <div id="statusArea"></div>
    </div>
  </div>

  <h3 style="margin-top:1.5rem;">Output Kontrak JSON (yang diterima Frontend / Backend):</h3>
  <pre id="out">Belum ada hasil.</pre>

  <script type="module">
    import {
      LANDMARK_INDICES,
      getFaceLandmarker,
      validateImageBlob,
      validateVideoFrame,
    } from '/browser/mediapipeValidator.js';

    const frame = document.getElementById('frame');
    const video = document.getElementById('video');
    const overlay = document.getElementById('overlay');
    const guide = document.getElementById('guide');
    const preview = document.getElementById('preview');
    const placeholder = document.getElementById('placeholder');
    const mpStatus = document.getElementById('mpStatus');
    const metricsArea = document.getElementById('metricsArea');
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
    let rafId = null;
    let lastDetectTs = 0;
    let currentBlob = null;
    let currentMetrics = null;
    let currentPhotoValid = false;

    function clearOverlay() {
      const ctx = overlay.getContext('2d');
      ctx.clearRect(0, 0, overlay.width, overlay.height);
      frame.classList.remove('valid', 'invalid');
    }

    function setMpPill(state, text) {
      mpStatus.className = 'mp-pill' + (state === 'ok' ? ' ok' : state === 'warn' ? ' warn' : '');
      mpStatus.textContent = text;
    }

    function renderMetricsBox(metrics) {
      if (!metrics) {
        metricsArea.innerHTML = '';
        return;
      }
      metricsArea.innerHTML =
        '<div class="mp-box">' +
        '<strong>PENGUKURAN GEOMETRI MEDIAPIPE (' + metrics.landmark_count + ' Titik)</strong><br/>' +
        'Panjang / Lebar Pipi: <b>' + metrics.length_to_width_ratio + '</b> &nbsp;|&nbsp; ' +
        'Dahi / Pipi: <b>' + metrics.forehead_to_cheekbone_ratio + '</b><br/>' +
        'Rahang / Pipi: <b>' + metrics.jaw_to_cheekbone_ratio + '</b> &nbsp;|&nbsp; ' +
        'Sudut Rahang: <b>' + metrics.jaw_angle_deg + '&deg;</b><br/>' +
        '<em>' + metrics.geometric_hint + '</em>' +
        '</div>';
    }

    function drawLandmarks(landmarks, isMirrored, isValid, srcW, srcH) {
      const rect = frame.getBoundingClientRect();
      overlay.width = Math.round(rect.width);
      overlay.height = Math.round(rect.height);
      const ctx = overlay.getContext('2d');
      ctx.clearRect(0, 0, overlay.width, overlay.height);
      if (!landmarks || !srcW || !srcH) return;

      // Sesuaikan dengan object-fit: cover agar titik pas 100% di webcam 16:9 maupun foto 4:5
      const scale = Math.max(overlay.width / srcW, overlay.height / srcH);
      const renderedW = srcW * scale;
      const renderedH = srcH * scale;
      const offsetX = (overlay.width - renderedW) / 2;
      const offsetY = (overlay.height - renderedH) / 2;

      const mapX = (x) => offsetX + (isMirrored ? (1 - x) : x) * renderedW;
      const mapY = (y) => offsetY + y * renderedH;

      // Gambar 478 titik mesh halus
      ctx.fillStyle = isValid ? 'rgba(140, 233, 154, 0.42)' : 'rgba(255, 168, 168, 0.42)';
      for (const lm of landmarks) {
        ctx.fillRect(mapX(lm.x) - 1, mapY(lm.y) - 1, 2, 2);
      }

      // Garis ukur utama (dahi-dagu, lebar dahi, lebar pipi, garis rahang)
      const pt = (idx) => ({ x: mapX(landmarks[idx].x), y: mapY(landmarks[idx].y) });
      const lines = [
        [LANDMARK_INDICES.foreheadTop, LANDMARK_INDICES.chinBottom],
        [LANDMARK_INDICES.leftForehead, LANDMARK_INDICES.rightForehead],
        [LANDMARK_INDICES.leftCheekbone, LANDMARK_INDICES.rightCheekbone],
        [LANDMARK_INDICES.leftCheekbone, LANDMARK_INDICES.leftJawCorner],
        [LANDMARK_INDICES.leftJawCorner, LANDMARK_INDICES.chinBottom],
        [LANDMARK_INDICES.rightCheekbone, LANDMARK_INDICES.rightJawCorner],
        [LANDMARK_INDICES.rightJawCorner, LANDMARK_INDICES.chinBottom],
      ];

      ctx.strokeStyle = '#e3b36b';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      for (const [aIdx, bIdx] of lines) {
        const a = pt(aIdx);
        const b = pt(bIdx);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Titik anatomi utama berwarna emas
      ctx.fillStyle = '#e3b36b';
      for (const idx of Object.values(LANDMARK_INDICES)) {
        const p = pt(idx);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function stopCamera() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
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

    async function runLiveDetectionLoop() {
      if (!stream) return;
      const now = performance.now();
      if (video.readyState >= 2 && now - lastDetectTs >= 90) {
        lastDetectTs = now;
        try {
          const check = await validateVideoFrame(video, now);
          drawLandmarks(check.landmarks, true, check.valid, video.videoWidth, video.videoHeight);
          frame.classList.toggle('valid', check.valid);
          frame.classList.toggle('invalid', !check.valid);
          btnSnap.disabled = !check.valid;
          setMpPill(check.valid ? 'ok' : 'warn', 'MediaPipe Live: ' + check.message);
          if (check.valid) renderMetricsBox(check.metrics);
        } catch (err) {
          setMpPill('warn', 'Gagal memuat MediaPipe: ' + err.message);
        }
      }
      rafId = requestAnimationFrame(runLiveDetectionLoop);
    }

    async function processSelectedBlob(fileOrBlob) {
      currentBlob = fileOrBlob;
      currentMetrics = null;
      currentPhotoValid = false;
      sampleSelect.value = '';
      preview.src = URL.createObjectURL(fileOrBlob);
      preview.style.display = 'block';
      placeholder.style.display = 'none';
      clearOverlay();
      setMpPill('', 'MediaPipe: Memeriksa 478 titik wajah pada foto...');

      try {
        const bitmap = await createImageBitmap(fileOrBlob);
        const imgW = bitmap.width;
        const imgH = bitmap.height;
        bitmap.close();
        const check = await validateImageBlob(fileOrBlob);
        drawLandmarks(check.landmarks, false, check.valid, imgW, imgH);
        frame.classList.toggle('valid', check.valid);
        frame.classList.toggle('invalid', !check.valid);
        currentPhotoValid = check.valid;
        currentMetrics = check.metrics;
        setMpPill(check.valid ? 'ok' : 'warn', 'MediaPipe Foto: ' + check.message);
        renderMetricsBox(check.metrics);
        if (!check.valid) {
          statusArea.innerHTML =
            '<div class="error-box"><strong>Ditolak oleh Satpam MediaPipe (0 Kuota Gemini Terpakai):</strong><br/>' +
            check.message + '</div>';
        } else {
          statusArea.innerHTML = '';
        }
      } catch (err) {
        // Fallback jika offline dari CDN MediaPipe: tetap izinkan kirim ke Gemini
        currentPhotoValid = true;
        setMpPill('warn', 'MediaPipe tidak dapat dimuat (' + err.message + '), lanjut mode Gemini saja.');
      }
    }

    btnCam.addEventListener('click', async () => {
      statusArea.innerHTML = '';
      clearOverlay();
      setMpPill('', 'Menyiapkan kamera & memuat model MediaPipe...');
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
        btnSnap.disabled = true;
        btnCloseCam.style.display = 'inline-block';

        await getFaceLandmarker('VIDEO');
        runLiveDetectionLoop();
      } catch (err) {
        statusArea.innerHTML = '<div class="error-box">Gagal membuka kamera: ' + err.message + '</div>';
      }
    });

    btnCloseCam.addEventListener('click', () => {
      stopCamera();
      clearOverlay();
      if (!currentBlob) {
        placeholder.style.display = 'block';
        setMpPill('', 'MediaPipe: Menunggu kamera atau foto...');
      } else {
        preview.style.display = 'block';
      }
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
        if (blob) processSelectedBlob(new File([blob], 'kamera.jpg', { type: 'image/jpeg' }));
      }, 'image/jpeg', 0.92);
    });

    fileInput.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      stopCamera();
      processSelectedBlob(file);
      fileInput.value = '';
    });

    btnReset.addEventListener('click', () => {
      stopCamera();
      clearOverlay();
      currentBlob = null;
      currentMetrics = null;
      currentPhotoValid = false;
      sampleSelect.value = '';
      preview.style.display = 'none';
      placeholder.style.display = 'block';
      setMpPill('', 'MediaPipe: Menunggu kamera atau foto...');
      metricsArea.innerHTML = '';
      statusArea.innerHTML = '';
      out.textContent = 'Belum ada hasil.';
    });

    btnAnalyze.addEventListener('click', async () => {
      const sampleId = sampleSelect.value;
      if (!sampleId && !currentBlob) {
        statusArea.innerHTML = '<div class="error-box">Potret wajah dari kamera atau unggah foto terlebih dahulu!</div>';
        return;
      }

      if (!sampleId && !currentPhotoValid) {
        statusArea.innerHTML =
          '<div class="error-box">Foto belum lolos validasi MediaPipe. Gunakan foto wajah yang jelas, lurus, dan hanya 1 orang agar tidak membuang kuota Gemini API.</div>';
        return;
      }

      btnAnalyze.disabled = true;
      statusArea.innerHTML = '<p><span class="badge">Mengirim Foto + Rasio Geometri MediaPipe ke Gemini API...</span></p>';
      out.textContent = 'Memproses...';

      try {
        const fd = new FormData();
        if (sampleId) {
          fd.append('sample_id', sampleId);
        } else {
          fd.append('photo', currentBlob, currentBlob.name || 'kamera.jpg');
          if (currentMetrics) {
            fd.append('face_metrics', JSON.stringify(currentMetrics));
          }
        }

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
            '<strong>BUKTI HYBRID AI (' + debug.source.toUpperCase() + ')</strong><br/>' +
            '<b>Model:</b> ' + debug.model + ' &nbsp;|&nbsp; <b>Waktu:</b> ' + debug.latency_ms + ' ms<br/>' +
            '<b>Keputusan Bentuk Wajah:</b> ' + data.face_shape + '<br/>' +
            '<b>Catatan Pengamatan Gemini (Visual + Rasio MediaPipe):</b><br/>' +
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

  if (req.method === 'GET' && url.pathname === '/browser/mediapipeValidator.js') {
    const js = readFileSync(MEDIAPIPE_SCRIPT_PATH, 'utf8');
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
    return res.end(js);
  }

  if (req.method === 'POST' && url.pathname === '/api/recommendations') {
    try {
      const includeDebug = url.searchParams.get('debug') === '1';
      const formData = await new Response(Readable.toWeb(req), {
        headers: req.headers,
      }).formData();
      const sampleId = formData.get('sample_id');
      const photo = formData.get('photo');
      const faceMetrics = formData.get('face_metrics');

      let imageBuffer;
      let mimeType;
      if (photo && typeof photo.arrayBuffer === 'function') {
        imageBuffer = Buffer.from(await photo.arrayBuffer());
        mimeType = photo.type;
      }

      console.log(
        `[POST /api/recommendations] sampleId=${sampleId ?? '-'} photo=${imageBuffer ? `${imageBuffer.length} bytes (${mimeType})` : '-'} mediapipe=${faceMetrics ? 'YES' : 'NO'}`
      );

      const result = await analyzeFace({
        imageBuffer,
        mimeType,
        sampleId,
        faceMetrics,
        includeDebug: true,
      });
      const { _debug, ...cleanResult } = result;

      console.log(`[200 OK] source=${_debug?.source ?? 'sample'} face_shape=${cleanResult.face_shape}, styles=${cleanResult.styles.map((s) => s.name).join(', ')}`);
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

  if (req.method === 'POST' && url.pathname === '/api/hair-preview') {
    try {
      const formData = await new Response(Readable.toWeb(req), {
        headers: req.headers,
      }).formData();
      const hairstyleId = formData.get('hairstyle_id');
      const styleName = formData.get('style_name');
      const photo = formData.get('photo');

      let imageBuffer;
      let mimeType;
      if (photo && typeof photo.arrayBuffer === 'function') {
        imageBuffer = Buffer.from(await photo.arrayBuffer());
        mimeType = photo.type;
      }

      console.log(
        `[POST /api/hair-preview] style="${styleName || hairstyleId}" photo=${imageBuffer ? `${imageBuffer.length} bytes (${mimeType})` : '-'}`
      );

      const preview = await generateHairPreview({
        imageBuffer,
        mimeType,
        hairstyleId,
        styleName,
      });

      console.log(
        `[200 HairPreview OK] space=${preview.model_space} token=${preview.token_used} (pool=${preview.token_pool_size}) style="${preview.style_name}" (${preview.latency_ms} ms)`
      );
      return sendJson(res, 200, preview);
    } catch (err) {
      if (err instanceof InvalidFaceError) {
        return sendJson(res, err.status, { error: err.message });
      }
      console.error('[500 HairPreview Error]', err.message);
      return sendJson(res, 500, { error: err.message || 'Gagal membuat simulasi rambut AI.' });
    }
  }

  return sendJson(res, 404, { error: 'Endpoint tidak ditemukan.' });
});

server.listen(PORT, () => {
  console.log(`Server uji coba Hybrid AI berjalan di http://localhost:${PORT}`);
});
