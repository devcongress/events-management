import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { DEVCON26_SOCIAL_CARD_BUCKET } from '../lib/annual-conference-social-cards';
import { sniffRasterImageType } from '../server/http/storage-edge-cache';

const DEFAULT_THRESHOLD_BYTES = 200 * 1024;
const DEFAULT_MAX_EDGE = 960;
const DEFAULT_TARGET_MAX_BYTES = 180 * 1024;

export type OptimizeHeadshotsArguments = {
  apply: boolean;
  help: boolean;
  maxEdge: number;
  thresholdBytes: number;
};

type CandidatePhoto =
  | {
    kind: 'session-headshot';
    id: string;
    label: string;
    path: string;
    revision: number;
  }
  | {
    kind: 'programme-photo';
    id: string;
    label: string;
    path: string;
  };

export function parseOptimizeHeadshotsArguments(args: string[]): OptimizeHeadshotsArguments {
  let apply = false;
  let help = false;
  let thresholdBytes = DEFAULT_THRESHOLD_BYTES;
  let maxEdge = DEFAULT_MAX_EDGE;

  for (const argument of args) {
    if (argument === '--') continue;
    if (argument === '--apply') {
      apply = true;
      continue;
    }
    if (argument === '--dry-run') {
      apply = false;
      continue;
    }
    if (argument === '--help' || argument === '-h') {
      help = true;
      continue;
    }
    if (argument.startsWith('--threshold-kb=')) {
      const value = Number(argument.slice('--threshold-kb='.length));

      if (!Number.isInteger(value) || value < 32 || value > 5120) {
        throw new Error('--threshold-kb must be an integer between 32 and 5120.');
      }
      thresholdBytes = value * 1024;
      continue;
    }
    if (argument.startsWith('--max-edge=')) {
      const value = Number(argument.slice('--max-edge='.length));

      if (!Number.isInteger(value) || value < 256 || value > 2048) {
        throw new Error('--max-edge must be an integer between 256 and 2048.');
      }
      maxEdge = value;
      continue;
    }

    throw new Error(`Unknown argument: ${argument}`);
  }

  return { apply, help, maxEdge, thresholdBytes };
}

function loadLocalEnv(): Record<string, string> {
  const envPath = resolve(process.cwd(), '.env.local');

  if (!existsSync(envPath)) return {};

  const entries: Array<[string, string]> = [];

  for (const rawLine of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();

    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');

    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const rawValue = line.slice(eq + 1).trim();
    const unquoted = (rawValue.startsWith('"') && rawValue.endsWith('"'))
      || (rawValue.startsWith('\'') && rawValue.endsWith('\''))
      ? rawValue.slice(1, -1)
      : rawValue;

    entries.push([key, unquoted]);
  }

  return Object.fromEntries(entries);
}

function formatKb(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;

  return `${Math.round(bytes / 1024)} KB`;
}

async function main() {
  const args = parseOptimizeHeadshotsArguments(process.argv.slice(2));

  if (args.help) {
    console.log('Usage: pnpm optimize:headshots [-- --apply] [--threshold-kb=200] [--max-edge=960]');

    return;
  }

  const localEnv = loadLocalEnv();
  const supabaseUrl = (process.env.VITE_SUPABASE_URL ?? localEnv.VITE_SUPABASE_URL ?? '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? localEnv.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  }

  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const sessionsQuery = await client
    .from('annual_conference_sessions')
    .select('id, speaker_name, headshot_photo_path, headshot_revision')
    .not('headshot_photo_path', 'is', null);

  if (sessionsQuery.error) throw new Error(sessionsQuery.error.message);

  const profilesQuery = await client
    .from('annual_conference_speaker_profiles')
    .select('id, programme_photo_path')
    .not('programme_photo_path', 'is', null);

  if (profilesQuery.error) throw new Error(profilesQuery.error.message);

  const candidates: CandidatePhoto[] = [];

  for (const row of sessionsQuery.data ?? []) {
    if (typeof row.headshot_photo_path === 'string' && row.headshot_photo_path) {
      candidates.push({
        kind: 'session-headshot',
        id: String(row.id),
        label: String(row.speaker_name ?? row.id),
        path: row.headshot_photo_path,
        revision: Number(row.headshot_revision ?? 0),
      });
    }
  }

  for (const row of profilesQuery.data ?? []) {
    if (typeof row.programme_photo_path === 'string' && row.programme_photo_path) {
      candidates.push({
        kind: 'programme-photo',
        id: String(row.id),
        label: String(row.id),
        path: row.programme_photo_path,
      });
    }
  }

  console.log(
    `Mode: ${args.apply ? 'APPLY' : 'DRY-RUN'} | Active speaker photo references: ${candidates.length} | Threshold: ${formatKb(args.thresholdBytes)}`,
  );

  if (candidates.length === 0) return;

  const browser = await chromium.launch({ headless: true });

  try {
    const page = await browser.newPage();
    let totalBefore = 0;
    let totalAfter = 0;
    let optimizedCount = 0;

    for (const candidate of candidates) {
      const downloaded = await client.storage.from(DEVCON26_SOCIAL_CARD_BUCKET).download(candidate.path);

      if (downloaded.error || !downloaded.data) {
        console.warn(`Skipping missing blob ${candidate.path} (${candidate.label})`);
        continue;
      }

      const originalBytes = new Uint8Array(await downloaded.data.arrayBuffer());
      const detectedMime = sniffRasterImageType(originalBytes);

      totalBefore += originalBytes.byteLength;
      if (!detectedMime || originalBytes.byteLength <= args.thresholdBytes) {
        totalAfter += originalBytes.byteLength;
        continue;
      }

      const base64Input = Buffer.from(originalBytes).toString('base64');
      const encoded = await page.evaluate(
        async ({ base64, mimeType, maxEdge, targetMaxBytes }) => {
          const binary = atob(base64);
          const bytes = new Uint8Array(binary.length);

          for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);

          const blob = new Blob([bytes], { type: mimeType });
          const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
          const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
          const width = Math.max(1, Math.round(bitmap.width * scale));
          const height = Math.max(1, Math.round(bitmap.height * scale));
          const canvas = document.createElement('canvas');

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');

          if (!ctx) {
            bitmap.close();

            throw new Error('Canvas 2D unavailable');
          }
          ctx.drawImage(bitmap, 0, 0, width, height);
          bitmap.close();

          let chosen: Blob | null = null;

          for (const quality of [0.82, 0.74, 0.66, 0.58]) {
            const nextBlob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', quality));

            if (!nextBlob) break;
            chosen = nextBlob;
            if (nextBlob.size <= targetMaxBytes) break;
          }

          if (!chosen) throw new Error('WebP encoding failed');
          const outBuffer = new Uint8Array(await chosen.arrayBuffer());
          let outBinary = '';

          for (let offset = 0; offset < outBuffer.length; offset += 8192) {
            outBinary += String.fromCharCode(...outBuffer.subarray(offset, offset + 8192));
          }

          return {
            base64Out: btoa(outBinary),
            width,
            height,
          };
        },
        {
          base64: base64Input,
          mimeType: detectedMime,
          maxEdge: args.maxEdge,
          targetMaxBytes: DEFAULT_TARGET_MAX_BYTES,
        },
      );

      const compressedBytes = new Uint8Array(Buffer.from(encoded.base64Out, 'base64'));

      if (compressedBytes.byteLength >= originalBytes.byteLength * 0.85) {
        totalAfter += originalBytes.byteLength;
        continue;
      }

      totalAfter += compressedBytes.byteLength;
      optimizedCount += 1;
      console.log(
        `[${candidate.kind}] ${candidate.label}: ${formatKb(originalBytes.byteLength)} -> ${formatKb(compressedBytes.byteLength)} (${encoded.width}x${encoded.height} WebP)`,
      );

      if (!args.apply) continue;

      const nextPath = candidate.kind === 'session-headshot'
        ? `headshots/${candidate.id}/${randomUUID()}`
        : `programme-speakers/${candidate.id}/${randomUUID()}`;

      const upload = await client.storage
        .from(DEVCON26_SOCIAL_CARD_BUCKET)
        .upload(nextPath, compressedBytes, {
          contentType: 'image/webp',
          cacheControl: '31536000',
          upsert: false,
        });

      if (upload.error) {
        throw new Error(`Upload failed for ${nextPath}: ${upload.error.message}`);
      }

      if (candidate.kind === 'session-headshot') {
        const update = await client
          .from('annual_conference_sessions')
          .update({
            headshot_photo_path: nextPath,
            headshot_revision: candidate.revision + 1,
            updated_at: new Date().toISOString(),
          })
          .eq('id', candidate.id)
          .eq('headshot_photo_path', candidate.path)
          .eq('headshot_revision', candidate.revision)
          .select('id')
          .maybeSingle();

        if (update.error || !update.data) {
          await client.storage.from(DEVCON26_SOCIAL_CARD_BUCKET).remove([nextPath]);
          console.warn(`Skipped ${candidate.label}: concurrent session headshot update detected.`);
          continue;
        }
      } else {
        const update = await client
          .from('annual_conference_speaker_profiles')
          .update({ programme_photo_path: nextPath })
          .eq('id', candidate.id)
          .eq('programme_photo_path', candidate.path)
          .select('id')
          .maybeSingle();

        if (update.error || !update.data) {
          await client.storage.from(DEVCON26_SOCIAL_CARD_BUCKET).remove([nextPath]);
          console.warn(`Skipped ${candidate.label}: concurrent programme photo update detected.`);
          continue;
        }
      }

      await client.storage.from(DEVCON26_SOCIAL_CARD_BUCKET).remove([candidate.path]);
    }

    console.log(
      `Summary (${args.apply ? 'applied' : 'dry-run'}): ${optimizedCount} photo(s) eligible | ${formatKb(totalBefore)} -> ${formatKb(totalAfter)} (saved ${formatKb(Math.max(0, totalBefore - totalAfter))})`,
    );
  } finally {
    await browser.close();
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : '';

if (import.meta.url === invokedPath) {
  main().catch((error) => {
    console.error(error instanceof Error ? `Headshot optimization failed: ${error.message}` : 'Headshot optimization failed.');
    process.exitCode = 1;
  });
}
