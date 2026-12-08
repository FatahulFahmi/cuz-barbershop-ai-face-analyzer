import { readFileSync } from 'node:fs';
import { Client } from '@gradio/client';
import { InvalidFaceError } from './faceAnalyzer.js';

const HAIRSTYLES = JSON.parse(
  readFileSync(new URL('./data/hairstyles.json', import.meta.url), 'utf8')
);

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

// 3 Space gratis di Hugging Face dengan urutan failover otomatis (FLUX Kontext terbukti stabil -> Qwen Edit)
const FREE_SPACES = [
  {
    id: 'black-forest-labs/FLUX.1-Kontext-Dev',
    endpoint: '/infer',
    buildArgs: (blob, prompt) => ({
      input_image: blob,
      prompt,
      seed: 0,
      randomize_seed: true,
      guidance_scale: 2.5,
      steps: 20,
    }),
  },
  {
    id: 'Qwen/Qwen-Image-Edit',
    endpoint: '/infer',
    buildArgs: (blob, prompt) => ({
      image: blob,
      prompt,
      seed: 0,
      randomize_seed: true,
      true_guidance_scale: 4,
      num_inference_steps: 24,
      rewrite_prompt: false,
    }),
  },
  {
    id: 'multimodalart/Qwen-Image-Edit-Fast',
    endpoint: '/infer',
    buildArgs: (blob, prompt) => ({
      image: blob,
      prompt,
      seed: 0,
      randomize_seed: true,
      true_guidance_scale: 1,
      num_inference_steps: 8,
      rewrite_prompt: false,
    }),
  },
];

// Pelacak rotasi multi-token & masa tunggu (cooldown) kuota per token
const QUOTA_COOLDOWN_MS = 30 * 60 * 1000; // 30 menit
const tokenCooldownUntil = new Map();
let roundRobinCursor = 0;

function parseHfTokens(explicitTokens) {
  const rawSources = [
    explicitTokens,
    process.env.HF_TOKENS,
    process.env.HF_TOKEN,
  ]
    .filter(Boolean)
    .join(',');

  const tokens = rawSources
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter((t) => t.startsWith('hf_') && t.length > 8);

  return [...new Set(tokens)];
}

function getOrderedCandidateTokens(tokens) {
  if (tokens.length === 0) return [null]; // Mode anonim jika belum isi token

  const now = Date.now();
  const rotated = [];
  for (let i = 0; i < tokens.length; i++) {
    rotated.push(tokens[(roundRobinCursor + i) % tokens.length]);
  }
  roundRobinCursor = (roundRobinCursor + 1) % tokens.length;

  const healthy = rotated.filter((t) => (tokenCooldownUntil.get(t) || 0) <= now);
  const cooling = rotated.filter((t) => (tokenCooldownUntil.get(t) || 0) > now);
  // Prioritaskan token yang kuotanya masih sehat; jika semua sedang cooldown, tetap coba lagi
  return [...healthy, ...cooling];
}

function isQuotaError(err) {
  const text = `${err?.message || ''} ${err?.title || ''}`.toLowerCase();
  return (
    text.includes('zerogpu') && (text.includes('limit') || text.includes('quota') || text.includes('exceeded'))
  ) || text.includes('exceeded your gpu quota');
}

function maskToken(token) {
  if (!token) return 'anonymous (tanpa HF_TOKEN)';
  return `hf_...${token.slice(-4)}`;
}

function resolveEditPrompt(hairstyleId, styleName) {
  const byId = hairstyleId ? HAIRSTYLES.find((h) => h.id === Number(hairstyleId)) : null;
  const byName =
    !byId && styleName
      ? HAIRSTYLES.find((h) => h.name.toLowerCase() === String(styleName).trim().toLowerCase())
      : null;
  const matched = byId || byName;

  if (matched?.edit_prompt) {
    return { styleName: matched.name, prompt: matched.edit_prompt };
  }

  const cleanName = String(styleName || 'neat barbershop haircut').trim();
  return {
    styleName: cleanName,
    prompt: `Change ONLY the person's hair into a clean men's ${cleanName} barbershop haircut. Keep the exact same face, facial features, skin tone, expression, clothes, and background completely unchanged.`,
  };
}

async function fetchResultAsDataUrl(imageOut, token) {
  if (!imageOut) throw new Error('Model tidak mengembalikan gambar hasil.');
  const url = typeof imageOut === 'string' ? imageOut : imageOut.url;
  if (!url) throw new Error('URL gambar hasil tidak ditemukan.');
  if (url.startsWith('data:image/')) return url;

  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`Gagal mengunduh gambar hasil (${res.status}).`);
  const contentType = res.headers.get('content-type') || imageOut.mime_type || 'image/webp';
  const buf = Buffer.from(await res.arrayBuffer());
  return `data:${contentType};base64,${buf.toString('base64')}`;
}

/**
 * Menghasilkan simulasi potongan rambut baru pada foto asli pelanggan menggunakan
 * Hugging Face Spaces gratis dengan rotasi multi-token (HF_TOKENS) & failover 3 Space.
 *
 * @param {object} params
 * @param {Buffer} params.imageBuffer
 * @param {string} params.mimeType
 * @param {number|string} [params.hairstyleId]
 * @param {string} [params.styleName]
 * @param {string} [params.hfToken] - Satu atau beberapa token dipisah koma (hf_xxx,hf_yyy)
 */
export async function generateHairPreview({
  imageBuffer,
  mimeType,
  hairstyleId,
  styleName,
  hfToken,
} = {}) {
  if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
    throw new InvalidFaceError('Foto wajah wajib dikirim untuk simulasi rambut.', 400);
  }

  const normalizedMime = String(mimeType || 'image/jpeg').toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
    throw new InvalidFaceError('Format foto harus JPG, PNG, atau WEBP.', 400);
  }

  const tokens = parseHfTokens(hfToken);
  const candidateTokens = getOrderedCandidateTokens(tokens);

  const { styleName: resolvedName, prompt } = resolveEditPrompt(hairstyleId, styleName);
  const blobType = normalizedMime === 'image/jpg' ? 'image/jpeg' : normalizedMime;
  const imageBlob = new Blob([imageBuffer], { type: blobType });
  const startedAt = Date.now();
  const errors = [];

  for (const space of FREE_SPACES) {
    for (const activeToken of candidateTokens) {
      try {
        const connectOpts = activeToken ? { token: activeToken } : {};
        const app = await Client.connect(space.id, connectOpts);
        const prediction = await app.predict(space.endpoint, space.buildArgs(imageBlob, prompt));
        const firstOutput = Array.isArray(prediction?.data) ? prediction.data[0] : prediction?.data;
        const dataUrl = await fetchResultAsDataUrl(firstOutput, activeToken);

        return {
          style_name: resolvedName,
          preview_url: dataUrl,
          model_space: space.id,
          token_used: maskToken(activeToken),
          token_pool_size: tokens.length,
          latency_ms: Date.now() - startedAt,
        };
      } catch (err) {
        const msg = err?.message || err?.title || String(err);
        errors.push(`${space.id} [${maskToken(activeToken)}]: ${msg}`);

        if (isQuotaError(err)) {
          if (activeToken) {
            // Tandai token ini sedang habis kuota selama 30 menit, lalu langsung coba token berikutnya!
            tokenCooldownUntil.set(activeToken, Date.now() + QUOTA_COOLDOWN_MS);
            continue;
          }
          // Jika mode anonim kena limit ZeroGPU, Space ZeroGPU lain juga berbagi kuota IP yang sama -> hentikan lebih cepat
          break;
        }
        // Jika Space sedang mati / worker error (bukan kuota token), langsung pindah ke Space cadangan berikutnya
        break;
      }
    }
  }

  const hint =
    tokens.length === 0
      ? 'Belum ada HF_TOKEN di .env! Tambahkan HF_TOKEN=hf_... gratis dari https://huggingface.co/settings/tokens'
      : `Semua ${tokens.length} HF_TOKEN sedang mencapai batas kuota ZeroGPU.`;

  throw new Error(`${hint} (${errors[0] || 'Unavailable'})`);
}
