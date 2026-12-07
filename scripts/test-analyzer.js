import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { analyzeFace } from '../src/index.js';

const MIME_MAP = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

async function main() {
  const arg = process.argv[2];

  if (!arg || arg === '--sample') {
    const sampleId = process.argv[3] || '1';
    console.log(`Menguji mode sample_id=${sampleId}...`);
    const result = await analyzeFace({ sampleId });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const ext = extname(arg).toLowerCase();
  const mimeType = MIME_MAP[ext];
  if (!mimeType) {
    console.error(`Format file tidak didukung: ${ext}. Gunakan .jpg, .png, atau .webp`);
    process.exit(1);
  }

  const imageBuffer = readFileSync(arg);
  console.log(`Menganalisis foto: ${arg} (${imageBuffer.length} bytes)...`);
  const result = await analyzeFace({ imageBuffer, mimeType });
  console.log(JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
