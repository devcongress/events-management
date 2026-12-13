import {
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  createBackupStorageClient,
  isPathInside,
  listStorageObjectEntries,
  parseBucketNames,
  safeStorageDestination,
  type StorageObjectEntry,
} from './backup-supabase';
import { normalizePrefix } from './upload-supabase-backup';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OBJECT_ID_SAFE_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;

export type SyncStorageArguments = {
  dryRun: boolean;
  help: boolean;
  identityFile: string | null;
  inventoryFile: string | null;
  restoreTo: string | null;
};

type MirrorConfig = {
  accessKeyId: string;
  accountId: string;
  ageRecipient: string;
  bucket: string;
  concurrency: number;
  endpoint: string;
  mirrorRootPrefix: string;
  secretAccessKey: string;
  serviceRoleKey: string;
  storageBuckets: string[];
  supabaseUrl: string;
};

type RestoreConfig = {
  accessKeyId: string;
  accountId: string;
  bucket: string;
  endpoint: string;
  mirrorRootPrefix: string;
  secretAccessKey: string;
};

export function isSupportedBackupAgeRecipient(value: string): boolean {
  return /^(age1|age1pq1|ssh-)/.test(value.trim());
}

export function storageMirrorRootPrefix(prefix: string | undefined): string {
  return `${normalizePrefix(prefix)}-storage`;
}

export function parseSyncStorageArguments(args: string[]): SyncStorageArguments {
  let dryRun = false;
  let help = false;
  let identityFile: string | null = null;
  let inventoryFile: string | null = null;
  let restoreTo: string | null = null;

  for (const argument of args) {
    if (argument === '--') continue;
    if (argument === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (argument === '--help' || argument === '-h') {
      help = true;
      continue;
    }
    if (argument.startsWith('--inventory-file=')) {
      const value = argument.slice('--inventory-file='.length).trim();

      if (!value) throw new Error('--inventory-file requires a path.');
      inventoryFile = value;
      continue;
    }
    if (argument.startsWith('--restore-to=')) {
      const value = argument.slice('--restore-to='.length).trim();

      if (!value) throw new Error('--restore-to requires a directory path.');
      restoreTo = value;
      continue;
    }
    if (argument.startsWith('--identity=')) {
      const value = argument.slice('--identity='.length).trim();

      if (!value) throw new Error('--identity requires a private age identity file path.');
      identityFile = value;
      continue;
    }

    throw new Error(`Unknown argument: ${argument}`);
  }

  if (restoreTo && !identityFile) {
    throw new Error('--restore-to requires --identity=<private-age-key-file>.');
  }
  if (restoreTo && !inventoryFile) {
    throw new Error('--restore-to requires --inventory-file=<unpacked-storage-inventory.json>.');
  }

  return { dryRun, help, identityFile, inventoryFile, restoreTo };
}

export function validateStorageObjectPathForMirror(bucket: string, objectPath: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(bucket)) {
    throw new Error(`Invalid Storage bucket name: ${bucket}`);
  }
  safeStorageDestination('/virtual-mirror-root', objectPath);

  if (objectPath.includes('\\') || /[\0\r\n]/.test(objectPath)) {
    throw new Error(`Unsafe Storage object path: ${objectPath}`);
  }

  return objectPath;
}

export function storageObjectVersionStamp(entry: Pick<StorageObjectEntry, 'id' | 'size' | 'updatedAt'>): string {
  const trimmedId = entry.id.trim();

  if (!OBJECT_ID_SAFE_PATTERN.test(trimmedId)) {
    throw new Error(`Invalid Supabase Storage object ID: ${entry.id}`);
  }

  return createHash('sha256')
    .update(`${trimmedId}:${entry.size}:${entry.updatedAt ?? ''}`)
    .digest('hex')
    .slice(0, 20);
}

export function buildMirroredStorageObjectKey(
  prefix: string,
  bucket: string,
  entry: Pick<StorageObjectEntry, 'id' | 'path' | 'size' | 'updatedAt'>,
): string {
  const rootPrefix = storageMirrorRootPrefix(prefix);
  const safePath = validateStorageObjectPathForMirror(bucket, entry.path);
  const stamp = storageObjectVersionStamp(entry);

  return `${rootPrefix}/${bucket}/${safePath}--${stamp}.age`;
}

export function planIncrementalStorageDownloads(
  entries: readonly StorageObjectEntry[],
  existingR2Keys: ReadonlySet<string>,
  prefix: string,
  bucket: string,
): Array<{ entry: StorageObjectEntry; r2Key: string }> {
  const pending: Array<{ entry: StorageObjectEntry; r2Key: string }> = [];

  for (const entry of entries) {
    const r2Key = buildMirroredStorageObjectKey(prefix, bucket, entry);

    if (!existingR2Keys.has(r2Key)) {
      pending.push({ entry, r2Key });
    }
  }

  return pending;
}

function requireEnvironment(name: string): string {
  const value = process.env[name]?.trim();

  if (!value) throw new Error(`${name} is required.`);

  return value;
}

function loadR2BaseConfig(): RestoreConfig {
  const accountId = requireEnvironment('R2_ACCOUNT_ID');
  const bucket = requireEnvironment('R2_BACKUP_BUCKET');
  const accessKeyId = requireEnvironment('R2_ACCESS_KEY_ID');
  const secretAccessKey = requireEnvironment('R2_SECRET_ACCESS_KEY');

  if (!/^[a-f0-9]{32}$/i.test(accountId)) {
    throw new Error('R2_ACCOUNT_ID must be a 32-character hexadecimal account ID.');
  }
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) {
    throw new Error('R2_BACKUP_BUCKET must be a valid private R2 bucket name.');
  }

  return {
    accessKeyId,
    accountId,
    bucket,
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    mirrorRootPrefix: storageMirrorRootPrefix(process.env.R2_BACKUP_PREFIX),
    secretAccessKey,
  };
}

function loadMirrorConfig(): MirrorConfig {
  const r2Base = loadR2BaseConfig();
  const supabaseUrl = requireEnvironment('VITE_SUPABASE_URL');
  const serviceRoleKey = requireEnvironment('SUPABASE_SERVICE_ROLE_KEY');
  const ageRecipient = requireEnvironment('SUPABASE_BACKUP_AGE_RECIPIENT');

  if (!isSupportedBackupAgeRecipient(ageRecipient)) {
    throw new Error('SUPABASE_BACKUP_AGE_RECIPIENT must be an age or SSH public recipient.');
  }

  const parsedSupabase = new URL(supabaseUrl);

  if (parsedSupabase.protocol !== 'https:') {
    throw new Error('VITE_SUPABASE_URL must use https://.');
  }

  const rawConcurrency = Number(process.env.SUPABASE_BACKUP_STORAGE_CONCURRENCY ?? '4');
  const concurrency = Number.isInteger(rawConcurrency) && rawConcurrency >= 1 && rawConcurrency <= 8
    ? rawConcurrency
    : 4;

  return {
    ...r2Base,
    ageRecipient,
    concurrency,
    serviceRoleKey,
    storageBuckets: parseBucketNames(process.env.SUPABASE_BACKUP_BUCKETS),
    supabaseUrl,
  };
}

async function readInventoryFile(filename: string): Promise<Record<string, StorageObjectEntry[]>> {
  const parsed = JSON.parse(await readFile(resolve(filename), 'utf8')) as {
    buckets?: Record<string, StorageObjectEntry[]>;
  };

  if (!parsed || typeof parsed !== 'object' || !parsed.buckets || typeof parsed.buckets !== 'object') {
    throw new Error('Invalid Storage inventory JSON file.');
  }

  return parsed.buckets;
}

async function listExistingMirrorKeys(
  r2: S3Client,
  r2Bucket: string,
  mirrorPrefix: string,
): Promise<Set<string>> {
  const keys = new Set<string>();
  let continuationToken: string | undefined;

  do {
    const result = await r2.send(new ListObjectsV2Command({
      Bucket: r2Bucket,
      ContinuationToken: continuationToken,
      Prefix: mirrorPrefix,
    }));

    for (const object of result.Contents ?? []) {
      if (object.Key) keys.add(object.Key);
    }
    continuationToken = result.IsTruncated ? result.NextContinuationToken : undefined;
  } while (continuationToken);

  return keys;
}

function runAgeCommand(args: string[]): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn('age', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';

    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', rejectPromise);
    child.on('close', (code) => {
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`age exited with code ${code}: ${stderr.trim()}`));
    });
  });
}

async function sha256File(filename: string): Promise<{ base64: string; hex: string }> {
  const hash = createHash('sha256');

  await new Promise<void>((resolveHash, rejectHash) => {
    const stream = createReadStream(filename);

    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', rejectHash);
    stream.on('end', resolveHash);
  });

  const digest = hash.digest();

  return { base64: digest.toString('base64'), hex: digest.toString('hex') };
}

async function restoreMirroredStorage(
  restoreTo: string,
  identityFile: string,
  inventoryFile: string,
): Promise<void> {
  const resolvedDest = resolve(restoreTo);

  if (!isAbsolute(restoreTo) || isPathInside(REPO_ROOT, resolvedDest)) {
    throw new Error('--restore-to must be an absolute directory path outside this repository.');
  }

  const r2Config = loadR2BaseConfig();
  const rawPrefix = process.env.R2_BACKUP_PREFIX;
  const buckets = await readInventoryFile(inventoryFile);
  const r2 = new S3Client({
    credentials: {
      accessKeyId: r2Config.accessKeyId,
      secretAccessKey: r2Config.secretAccessKey,
    },
    endpoint: r2Config.endpoint,
    region: 'auto',
  });

  await mkdir(resolvedDest, { recursive: true, mode: 0o700 });
  const tempRoot = await mkdtemp(join(tmpdir(), `.ems-storage-restore-${randomUUID()}-`));

  await chmod(tempRoot, 0o700);
  try {
    let restoredCount = 0;

    for (const [storageBucket, entries] of Object.entries(buckets)) {
      const bucketDestRoot = join(resolvedDest, storageBucket);

      await mkdir(bucketDestRoot, { recursive: true, mode: 0o700 });
      for (const entry of entries) {
        const destination = safeStorageDestination(bucketDestRoot, entry.path);
        const r2Key = buildMirroredStorageObjectKey(rawPrefix ?? '', storageBucket, entry);
        const encryptedTemp = join(tempRoot, `${randomUUID()}.age`);

        const response = await r2.send(new GetObjectCommand({
          Bucket: r2Config.bucket,
          Key: r2Key,
        }));

        if (!response.Body) throw new Error(`Empty R2 body for ${r2Key}`);
        const encryptedBytes = await response.Body.transformToByteArray();

        await writeFile(encryptedTemp, encryptedBytes, { mode: 0o600 });
        await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
        await runAgeCommand(['--decrypt', '--identity', resolve(identityFile), '--output', destination, encryptedTemp]);
        await chmod(destination, 0o600);
        await rm(encryptedTemp, { force: true });
        restoredCount += 1;
      }
    }

    console.log(`Storage restore complete: ${restoredCount} object(s) decrypted into ${resolvedDest}`);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
}

async function main() {
  const args = parseSyncStorageArguments(process.argv.slice(2));

  if (args.help) {
    console.log(
      'Usage: pnpm backup:supabase:storage-r2 [-- --dry-run] [--inventory-file=<path>] [--restore-to=<abs-dir> --identity=<key-path> --inventory-file=<path>]',
    );

    return;
  }

  if (args.restoreTo && args.identityFile && args.inventoryFile) {
    await restoreMirroredStorage(args.restoreTo, args.identityFile, args.inventoryFile);

    return;
  }

  const config = loadMirrorConfig();
  const preloadedInventory = args.inventoryFile ? await readInventoryFile(args.inventoryFile) : null;
  const supabase = createBackupStorageClient(config.supabaseUrl, config.serviceRoleKey);
  const r2 = new S3Client({
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    endpoint: config.endpoint,
    region: 'auto',
  });

  const workRoot = await mkdtemp(join(tmpdir(), `.ems-storage-mirror-${randomUUID()}-`));

  await chmod(workRoot, 0o700);
  try {
    let totalSkipped = 0;
    let totalUploaded = 0;
    let totalDownloadedBytes = 0;
    const rawPrefix = process.env.R2_BACKUP_PREFIX ?? '';

    for (const storageBucket of config.storageBuckets) {
      const bucketPrefix = `${config.mirrorRootPrefix}/${storageBucket}/`;
      const [existingKeys, entries] = await Promise.all([
        listExistingMirrorKeys(r2, config.bucket, bucketPrefix),
        preloadedInventory?.[storageBucket]
          ? Promise.resolve(preloadedInventory[storageBucket]!)
          : listStorageObjectEntries(supabase, storageBucket),
      ]);
      const pending = planIncrementalStorageDownloads(entries, existingKeys, rawPrefix, storageBucket);
      const skippedCount = entries.length - pending.length;

      totalSkipped += skippedCount;
      if (args.dryRun || pending.length === 0) {
        console.log(
          `Storage R2 mirror${args.dryRun ? ' (dry-run)' : ''}: ${storageBucket} — ${skippedCount} already backed up, ${pending.length} pending`,
        );
        continue;
      }

      let nextIndex = 0;
      let bucketDownloadedBytes = 0;

      const worker = async () => {
        while (nextIndex < pending.length) {
          const item = pending[nextIndex]!;

          nextIndex += 1;
          const itemDir = join(workRoot, randomUUID());

          await mkdir(itemDir, { recursive: true, mode: 0o700 });
          const plainFile = join(itemDir, 'plain.bin');
          const encryptedFile = join(itemDir, 'encrypted.bin.age');

          try {
            const download = await supabase.storage.from(storageBucket).download(item.entry.path);

            if (download.error || !download.data) {
              throw new Error(`Unable to download ${storageBucket}/${item.entry.path}: ${download.error?.message ?? 'missing data'}`);
            }

            const plainBytes = Buffer.from(await download.data.arrayBuffer());
            const plainSha256 = createHash('sha256').update(plainBytes).digest('hex');

            await writeFile(plainFile, plainBytes, { mode: 0o600 });
            bucketDownloadedBytes += plainBytes.byteLength;

            await runAgeCommand(['--recipient', config.ageRecipient, '--output', encryptedFile, plainFile]);
            await rm(plainFile, { force: true });
            await chmod(encryptedFile, 0o600);

            const encryptedStats = await stat(encryptedFile);
            const encryptedSha = await sha256File(encryptedFile);

            await r2.send(new PutObjectCommand({
              Body: createReadStream(encryptedFile),
              Bucket: config.bucket,
              ChecksumSHA256: encryptedSha.base64,
              ContentLength: encryptedStats.size,
              ContentType: 'application/octet-stream',
              Key: item.r2Key,
              Metadata: {
                'encrypted-sha256': encryptedSha.hex,
                'plaintext-bytes': String(plainBytes.byteLength),
                'plaintext-sha256': plainSha256,
                'supabase-bucket': storageBucket,
                'supabase-object-id': item.entry.id,
              },
            }));

            const verified = await r2.send(new HeadObjectCommand({
              Bucket: config.bucket,
              Key: item.r2Key,
            }));

            if (verified.ContentLength !== encryptedStats.size || verified.Metadata?.['encrypted-sha256'] !== encryptedSha.hex) {
              throw new Error(`R2 verification failed for ${item.r2Key}`);
            }
          } finally {
            await rm(itemDir, { recursive: true, force: true });
          }
        }
      };

      const workers = await Promise.allSettled(
        Array.from({ length: Math.min(config.concurrency, pending.length) }, () => worker()),
      );
      const failure = workers.find((item): item is PromiseRejectedResult => item.status === 'rejected');

      if (failure) throw failure.reason;

      totalUploaded += pending.length;
      totalDownloadedBytes += bucketDownloadedBytes;
      console.log(
        `Storage R2 mirror: ${storageBucket} — ${skippedCount} already backed up, ${pending.length} newly uploaded (${bucketDownloadedBytes} bytes downloaded)`,
      );
    }

    console.log(
      `Storage R2 mirror complete: ${totalSkipped} skipped (0 egress), ${totalUploaded} uploaded (${totalDownloadedBytes} bytes downloaded)`,
    );
  } finally {
    await rm(workRoot, { recursive: true, force: true });
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : '';

if (import.meta.url === invokedPath) {
  main().catch((error) => {
    console.error(error instanceof Error ? `Storage R2 mirror failed: ${error.message}` : 'Storage R2 mirror failed.');
    process.exitCode = 1;
  });
}
