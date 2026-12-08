/**
 * Modul Browser MediaPipe Face Landmarker (478 titik wajah)
 * Fungsi:
 * 1. Quality Gate: Memastikan tepat 1 wajah, menghadap lurus (yaw & roll aman), ukuran cukup, tidak terpotong.
 * 2. Geometric Extractor: Menghitung rasio matematis panjang wajah, lebar dahi, tulang pipi, rahang, dan sudut rahang.
 *
 * Dapat dipakai langsung di browser (via CDN ESM) maupun di-import di proyek Next.js/React (@mediapipe/tasks-vision).
 */

const DEFAULT_VISION_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18';
const DEFAULT_WASM_ROOT = `${DEFAULT_VISION_CDN}/wasm`;
const DEFAULT_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

// Indeks titik kanonik MediaPipe 478 Face Mesh
export const LANDMARK_INDICES = {
  foreheadTop: 10,
  chinBottom: 152,
  noseTip: 1,
  leftEyeOuter: 33,
  rightEyeOuter: 263,
  leftForehead: 54,
  rightForehead: 284,
  leftCheekbone: 234,
  rightCheekbone: 454,
  leftJawCorner: 172,
  rightJawCorner: 397,
};

let landmarkerImagePromise = null;
let landmarkerVideoPromise = null;
let lastVideoTimestamp = 0;

function isHarmlessWasmInfo(msg) {
  return (
    typeof msg === 'string' &&
    (msg.startsWith('INFO:') ||
      /^[IW]\d{4}\s/.test(msg) ||
      msg.includes('XNNPACK delegate') ||
      msg.includes('NORM_RECT without IMAGE_DIMENSIONS') ||
      msg.includes('GL version:'))
  );
}

async function withCleanWasmConsole(fn) {
  const origError = console.error;
  console.error = (...args) => {
    if (isHarmlessWasmInfo(args[0])) {
      console.info(...args);
      return;
    }
    origError.apply(console, args);
  };
  try {
    return await fn();
  } finally {
    console.error = origError;
  }
}

async function loadVisionModule(cdnUrl = DEFAULT_VISION_CDN) {
  return new Function('u', 'return import(u)')(`${cdnUrl}/vision_bundle.mjs`);
}

/**
 * Inisialisasi singleton MediaPipe FaceLandmarker untuk mode IMAGE atau VIDEO.
 * @param {'IMAGE' | 'VIDEO'} runningMode
 */
export async function getFaceLandmarker(runningMode = 'IMAGE') {
  if (runningMode === 'VIDEO') {
    if (!landmarkerVideoPromise) {
      landmarkerVideoPromise = createLandmarker('VIDEO').catch((err) => {
        landmarkerVideoPromise = null;
        throw err;
      });
    }
    return landmarkerVideoPromise;
  }

  if (!landmarkerImagePromise) {
    landmarkerImagePromise = createLandmarker('IMAGE').catch((err) => {
      landmarkerImagePromise = null;
      throw err;
    });
  }
  return landmarkerImagePromise;
}

async function createLandmarker(runningMode) {
  const { FaceLandmarker, FilesetResolver } = await loadVisionModule();
  return withCleanWasmConsole(async () => {
    const vision = await FilesetResolver.forVisionTasks(DEFAULT_WASM_ROOT);
    return FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: DEFAULT_MODEL_URL,
        delegate: 'GPU',
      },
      runningMode,
      numFaces: 2, // Set 2 agar kita bisa mendeteksi jika ada >1 orang di dalam frame
      outputFaceBlendshapes: false,
      outputFacialTransformationMatrixes: false,
    });
  });
}

function toPixel(lm, width, height) {
  return { x: lm.x * width, y: lm.y * height };
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function angleDeg(a, vertex, c) {
  const v1x = a.x - vertex.x;
  const v1y = a.y - vertex.y;
  const v2x = c.x - vertex.x;
  const v2y = c.y - vertex.y;
  const dot = v1x * v2x + v1y * v2y;
  const mag = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (!mag) return 0;
  const cos = Math.min(1, Math.max(-1, dot / mag));
  return (Math.acos(cos) * 180) / Math.PI;
}

function round(num, digits = 3) {
  return Number(num.toFixed(digits));
}

/**
 * Mengevaluasi hasil landmarks dari MediaPipe menjadi status validasi + metrik geometri wajah.
 */
export function evaluateLandmarks(faceLandmarksList, width, height) {
  const faceCount = faceLandmarksList?.length || 0;

  if (faceCount === 0) {
    return {
      valid: false,
      code: 'NO_FACE',
      message: 'Wajah tidak terdeteksi. Pastikan wajah menghadap kamera dengan cahaya cukup.',
      faceCount: 0,
      metrics: null,
      landmarks: null,
    };
  }

  if (faceCount > 1) {
    return {
      valid: false,
      code: 'MULTIPLE_FACES',
      message: 'Terdeteksi lebih dari 1 wajah. Pastikan hanya ada 1 wajah di dalam bingkai.',
      faceCount,
      metrics: null,
      landmarks: faceLandmarksList[0],
    };
  }

  const lms = faceLandmarksList[0];
  const p = {
    foreheadTop: toPixel(lms[LANDMARK_INDICES.foreheadTop], width, height),
    chinBottom: toPixel(lms[LANDMARK_INDICES.chinBottom], width, height),
    noseTip: toPixel(lms[LANDMARK_INDICES.noseTip], width, height),
    leftEyeOuter: toPixel(lms[LANDMARK_INDICES.leftEyeOuter], width, height),
    rightEyeOuter: toPixel(lms[LANDMARK_INDICES.rightEyeOuter], width, height),
    leftForehead: toPixel(lms[LANDMARK_INDICES.leftForehead], width, height),
    rightForehead: toPixel(lms[LANDMARK_INDICES.rightForehead], width, height),
    leftCheekbone: toPixel(lms[LANDMARK_INDICES.leftCheekbone], width, height),
    rightCheekbone: toPixel(lms[LANDMARK_INDICES.rightCheekbone], width, height),
    leftJawCorner: toPixel(lms[LANDMARK_INDICES.leftJawCorner], width, height),
    rightJawCorner: toPixel(lms[LANDMARK_INDICES.rightJawCorner], width, height),
  };

  // Cek batas tepi frame (apakah dagu/dahi/pipi terpotong)
  const marginX = width * 0.015;
  const marginY = height * 0.015;
  const keyPoints = [p.noseTip, p.leftEyeOuter, p.rightEyeOuter, p.chinBottom];
  const isClipped = keyPoints.some(
    (pt) => pt.x < marginX || pt.x > width - marginX || pt.y < marginY || pt.y > height - marginY
  );
  if (isClipped) {
    return {
      valid: false,
      code: 'FACE_CLIPPED',
      message: 'Sebagian wajah terlalu dekat ke tepi bingkai. Posisikan wajah di tengah.',
      faceCount: 1,
      metrics: null,
      landmarks: lms,
    };
  }

  const cheekboneWidth = dist(p.leftCheekbone, p.rightCheekbone);
  const faceSizeRatio = cheekboneWidth / Math.min(width, height);
  if (faceSizeRatio < 0.22) {
    return {
      valid: false,
      code: 'FACE_TOO_FAR',
      message: 'Wajah terlalu jauh. Dekatkan sedikit wajahmu ke kamera.',
      faceCount: 1,
      metrics: null,
      landmarks: lms,
    };
  }

  // Cek kemiringan kepala (Roll) dari garis kedua sudut mata
  const eyeDx = p.rightEyeOuter.x - p.leftEyeOuter.x;
  const eyeDy = p.rightEyeOuter.y - p.leftEyeOuter.y;
  const rollDeg = Math.abs((Math.atan2(eyeDy, Math.abs(eyeDx)) * 180) / Math.PI);
  if (rollDeg > 14) {
    return {
      valid: false,
      code: 'HEAD_TILTED',
      message: 'Kepala terlalu miring. Tegakkan posisi kepala agar analisis akurat.',
      faceCount: 1,
      metrics: null,
      landmarks: lms,
    };
  }

  // Cek tolehan wajah kiri/kanan (Yaw) dari keseimbangan jarak hidung ke pipi kiri vs kanan
  const distNoseLeft = dist(p.noseTip, p.leftCheekbone);
  const distNoseRight = dist(p.noseTip, p.rightCheekbone);
  const yawAsymmetry = Math.abs(distNoseLeft - distNoseRight) / (distNoseLeft + distNoseRight);
  if (yawAsymmetry > 0.2) {
    return {
      valid: false,
      code: 'HEAD_TURNED',
      message: 'Wajah menoleh ke samping. Hadapkan wajah lurus ke depan kamera.',
      faceCount: 1,
      metrics: null,
      landmarks: lms,
    };
  }

  // Hitung metrik proporsi anatomi wajah
  // Catatan: titik #10 berada di dahi atas dekat garis rambut; tambahkan estimasi kecil (~8%) untuk puncak garis rambut
  const rawMeshHeight = dist(p.foreheadTop, p.chinBottom);
  const estimatedFaceLength = rawMeshHeight * 1.08;
  const foreheadWidth = dist(p.leftForehead, p.rightForehead);
  const jawWidth = dist(p.leftJawCorner, p.rightJawCorner);

  const leftJawAngle = angleDeg(p.leftCheekbone, p.leftJawCorner, p.chinBottom);
  const rightJawAngle = angleDeg(p.rightCheekbone, p.rightJawCorner, p.chinBottom);
  const avgJawAngle = (leftJawAngle + rightJawAngle) / 2;

  const lengthToWidth = estimatedFaceLength / cheekboneWidth;
  const foreheadToCheekbone = foreheadWidth / cheekboneWidth;
  const jawToCheekbone = jawWidth / cheekboneWidth;
  const jawToForehead = jawWidth / foreheadWidth;

  const metrics = {
    landmark_count: lms.length,
    length_to_width_ratio: round(lengthToWidth),
    forehead_to_cheekbone_ratio: round(foreheadToCheekbone),
    jaw_to_cheekbone_ratio: round(jawToCheekbone),
    jaw_to_forehead_ratio: round(jawToForehead),
    jaw_angle_deg: round(avgJawAngle, 1),
    head_roll_deg: round(rollDeg, 1),
    yaw_asymmetry: round(yawAsymmetry, 3),
    geometric_hint: deriveGeometricHint({
      lengthToWidth,
      foreheadToCheekbone,
      jawToCheekbone,
      jawToForehead,
      avgJawAngle,
    }),
  };

  return {
    valid: true,
    code: 'OK',
    message: 'Posisi wajah lurus & jelas. Siap dianalisis!',
    faceCount: 1,
    metrics,
    landmarks: lms,
  };
}

function deriveGeometricHint({
  lengthToWidth,
  foreheadToCheekbone,
  jawToCheekbone,
  jawToForehead,
  avgJawAngle,
}) {
  if (lengthToWidth >= 1.52) {
    return 'Rasio panjang terhadap lebar tinggi (>=1.52), indikasi kuat arah Lonjong ( atau Oval memanjang).';
  }
  if (foreheadToCheekbone < 0.84 && jawToCheekbone < 0.78) {
    return 'Tulang pipi jauh lebih lebar dibanding dahi dan rahang, indikasi arah Diamond.';
  }
  if (jawToForehead < 0.83 && jawToCheekbone < 0.78) {
    return 'Dahi jauh lebih lebar daripada rahang yang meruncing, indikasi arah Hati.';
  }
  if (jawToCheekbone >= 0.86 && avgJawAngle <= 128) {
    return 'Rahang lebar dengan sudut rahang tegas/tajam, indikasi arah Kotak.';
  }
  if (lengthToWidth <= 1.24 && avgJawAngle > 128) {
    return 'Panjang dan lebar wajah hampir setara dengan rahang melengkung lembut, indikasi arah Bulat.';
  }
  return 'Proporsi panjang dan lebar seimbang dengan transisi dahi-pipi-rahang halus (indikasi Oval / seimbang).';
}

/**
 * Validasi 1 elemen gambar statis (HTMLImageElement / HTMLCanvasElement / ImageBitmap).
 */
export async function validateImageElement(imageEl) {
  const landmarker = await getFaceLandmarker('IMAGE');
  const width = imageEl.naturalWidth || imageEl.width;
  const height = imageEl.naturalHeight || imageEl.height;
  const res = landmarker.detect(imageEl);
  return evaluateLandmarks(res.faceLandmarks, width, height);
}

/**
 * Validasi File/Blob gambar di browser sebelum dikirim ke Backend.
 */
export async function validateImageBlob(blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    const landmarker = await getFaceLandmarker('IMAGE');
    const res = await withCleanWasmConsole(() => landmarker.detect(bitmap));
    return evaluateLandmarks(res.faceLandmarks, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

/**
 * Validasi frame live kamera (<video>) pada timestamp tertentu.
 */
export async function validateVideoFrame(videoEl, timestampMs = performance.now()) {
  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
    return { valid: false, code: 'NO_VIDEO', message: 'Kamera belum siap.', faceCount: 0, metrics: null };
  }
  const landmarker = await getFaceLandmarker('VIDEO');
  const safeTimestamp = Math.max(Math.floor(timestampMs), lastVideoTimestamp + 1);
  lastVideoTimestamp = safeTimestamp;
  const res = await withCleanWasmConsole(() => landmarker.detectForVideo(videoEl, safeTimestamp));
  return evaluateLandmarks(res.faceLandmarks, videoEl.videoWidth, videoEl.videoHeight);
}
