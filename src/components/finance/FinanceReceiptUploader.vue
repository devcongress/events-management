<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import AppDropdown from '@/src/components/AppDropdown.vue';
import { uploadAnnualConferenceFinanceReceipt } from '@/src/lib/api';
import {
  compressFinanceReceiptImage,
  FINANCE_RECEIPT_RAW_IMAGE_MAX_BYTES,
} from '@/src/lib/finance-receipt-image-compress';
import {
  FINANCE_RECEIPT_MAX_BATCH_FILES,
  FINANCE_RECEIPT_MAX_BYTES,
  financeReceiptExtension,
  formatFinanceReceiptSize,
  isFinanceReceiptImageType,
  validateFinanceReceiptFileMeta,
  type AnnualConferenceFinanceReceipt,
} from '@/lib/annual-conference-finance-receipts';
import type { AnnualConferenceFinanceEntry } from '@/lib/annual-conference-finance';

type QueueStatus = 'ready' | 'invalid' | 'optimizing' | 'uploading' | 'saving' | 'uploaded' | 'error';

interface QueueItem {
  id: string;
  file: File;
  originalBytes: number;
  compressed: boolean;
  needsCompression: boolean;
  previewUrl: string | null;
  status: QueueStatus;
  progress: number;
  error: string;
}

const props = withDefaults(defineProps<{
  year: string;
  entries?: AnnualConferenceFinanceEntry[];
  lockedEntryId?: string | null;
  compact?: boolean;
}>(), {
  entries: () => [],
  lockedEntryId: null,
  compact: false,
});

const emit = defineEmits<{
  uploaded: [receipt: AnnualConferenceFinanceReceipt];
  'batch-complete': [uploadedCount: number];
}>();

const fileInput = ref<HTMLInputElement | null>(null);
const selectedEntryId = ref<string>('');
const isDragging = ref(false);
const batchNotice = ref('');
const uploading = ref(false);
const queue = ref<QueueItem[]>([]);

const entryOptions = computed(() => [
  { value: '', label: 'Unlinked (attach to an entry later)' },
  ...props.entries.map((entry) => ({
    value: entry.id,
    label: `${entry.kind === 'expense' ? 'Expense' : 'Income'} · ${entry.description}`,
  })),
]);

const uploadableItems = computed(() => queue.value.filter(
  (item) => item.status === 'ready' || item.status === 'error',
));

const activeBatchItems = computed(() => queue.value.filter(
  (item) => item.status !== 'invalid',
));

const uploadedCount = computed(() => queue.value.filter((item) => item.status === 'uploaded').length);

const remainingSlots = computed(() => Math.max(0, FINANCE_RECEIPT_MAX_BATCH_FILES - queue.value.length));

const overallProgress = computed(() => {
  const items = activeBatchItems.value;

  if (items.length === 0) return 0;
  const totalBytes = items.reduce((sum, item) => sum + Math.max(1, item.file.size), 0);
  const loadedBytes = items.reduce((sum, item) => {
    const ratio = item.status === 'uploaded'
      ? 1
      : item.status === 'saving'
        ? 0.96
        : Math.max(0, Math.min(1, item.progress / 100));

    return sum + Math.max(1, item.file.size) * ratio;
  }, 0);

  return Math.min(100, Math.round((loadedBytes / totalBytes) * 100));
});

const showOverallProgress = computed(() => (
  activeBatchItems.value.length > 0
  && (uploading.value || uploadedCount.value > 0)
));

function revokePreview(item: QueueItem) {
  if (item.previewUrl) {
    URL.revokeObjectURL(item.previewUrl);
    item.previewUrl = null;
  }
}

onBeforeUnmount(() => {
  queue.value.forEach(revokePreview);
});

function createQueueItem(file: File): QueueItem {
  const ext = financeReceiptExtension(file.name);
  const isImageCandidate = ext === 'jpg' || ext === 'jpeg' || ext === 'png' || ext === 'webp';
  const validation = validateFinanceReceiptFileMeta(file);

  // Allow large phone camera photos up to 24 MB to enter the queue so browser compression can shrink them under 8 MB.
  const canOptimizeOversizedImage = (
    !validation.ok
    && isImageCandidate
    && file.size > FINANCE_RECEIPT_MAX_BYTES
    && file.size <= FINANCE_RECEIPT_RAW_IMAGE_MAX_BYTES
  );
  const isReady = validation.ok || canOptimizeOversizedImage;
  const isImage = (validation.ok && isFinanceReceiptImageType(validation.contentType)) || canOptimizeOversizedImage;

  return {
    id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
    file,
    originalBytes: file.size,
    compressed: false,
    needsCompression: canOptimizeOversizedImage,
    previewUrl: isImage ? URL.createObjectURL(file) : null,
    status: isReady ? 'ready' : 'invalid',
    progress: 0,
    error: isReady ? '' : validation.error,
  };
}

function addFiles(fileList: FileList | File[]) {
  if (uploading.value) return;
  batchNotice.value = '';

  // Clear previously finished items automatically if the user picks a fresh batch.
  if (queue.value.length > 0 && queue.value.every((item) => item.status === 'uploaded')) {
    clearQueue();
  }

  const incoming = Array.from(fileList);

  if (incoming.length === 0) return;

  const available = FINANCE_RECEIPT_MAX_BATCH_FILES - queue.value.length;

  if (available <= 0) {
    batchNotice.value = `You can upload at most ${FINANCE_RECEIPT_MAX_BATCH_FILES} receipts at a time. Upload or clear the current list first.`;

    return;
  }

  const accepted = incoming.slice(0, available);

  if (incoming.length > available) {
    batchNotice.value = `Only the first ${available} ${available === 1 ? 'file was' : 'files were'} added. Upload at most ${FINANCE_RECEIPT_MAX_BATCH_FILES} receipts at a time.`;
  }

  queue.value = [...queue.value, ...accepted.map(createQueueItem)];
}

function handleFileChange(event: Event) {
  const input = event.target as HTMLInputElement;

  if (input.files) addFiles(input.files);
  input.value = '';
}

function handleDragActive() {
  if (!uploading.value) {
    isDragging.value = true;
  }
}

function handleDrop(event: DragEvent) {
  isDragging.value = false;
  if (uploading.value) return;
  if (event.dataTransfer?.files?.length) {
    addFiles(event.dataTransfer.files);
  }
}

function openFilePicker() {
  if (uploading.value) return;
  fileInput.value?.click();
}

function removeItem(id: string) {
  if (uploading.value) return;
  const target = queue.value.find((item) => item.id === id);

  if (target) revokePreview(target);
  queue.value = queue.value.filter((item) => item.id !== id);
  if (queue.value.length === 0) batchNotice.value = '';
}

function clearQueue() {
  if (uploading.value) return;
  queue.value.forEach(revokePreview);
  queue.value = [];
  batchNotice.value = '';
}

async function uploadSingleItem(item: QueueItem): Promise<boolean> {
  item.progress = 0;
  item.error = '';

  try {
    if (!item.compressed) {
      item.status = 'optimizing';
      const optimized = await compressFinanceReceiptImage(item.file);

      item.file = optimized.file;
      item.compressed = optimized.compressed;
      item.needsCompression = false;
    }

    const finalValidation = validateFinanceReceiptFileMeta(item.file);

    if (!finalValidation.ok) {
      item.status = 'invalid';
      item.error = finalValidation.error;

      return false;
    }

    item.status = 'uploading';
    const entryId = props.lockedEntryId ?? (selectedEntryId.value || null);
    const response = await uploadAnnualConferenceFinanceReceipt(props.year, item.file, {
      entryId,
      onProgress: (percent) => {
        if (percent === null) return;
        item.progress = percent;
        if (percent >= 100 && item.status === 'uploading') {
          item.status = 'saving';
        }
      },
    });

    item.progress = 100;
    item.status = 'uploaded';
    emit('uploaded', response.receipt);

    return true;
  } catch (cause) {
    item.status = 'error';
    item.error = cause instanceof Error ? cause.message : 'Unable to upload this receipt.';

    return false;
  }
}

async function startUpload() {
  if (uploading.value) return;
  const pending = uploadableItems.value;

  if (pending.length === 0) return;

  uploading.value = true;
  batchNotice.value = '';
  let succeeded = 0;

  // Upload up to 2 receipts concurrently so mobile networks stay responsive and progress stays smooth.
  const work = [...pending];
  const workerCount = Math.min(2, work.length);

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (work.length > 0) {
        const next = work.shift();

        if (!next) break;
        const ok = await uploadSingleItem(next);

        if (ok) succeeded += 1;
      }
    }),
  );

  uploading.value = false;
  if (succeeded > 0) {
    emit('batch-complete', succeeded);
  }
}

async function retryItem(item: QueueItem) {
  if (uploading.value || item.status !== 'error') return;
  uploading.value = true;
  const ok = await uploadSingleItem(item);

  uploading.value = false;
  if (ok) emit('batch-complete', 1);
}

function itemStatusLabel(item: QueueItem): string {
  if (item.status === 'ready') return 'Ready';
  if (item.status === 'optimizing') return 'Optimizing…';
  if (item.status === 'uploading') return `Uploading ${item.progress}%`;
  if (item.status === 'saving') return 'Saving…';
  if (item.status === 'uploaded') return 'Uploaded';
  if (item.status === 'invalid') return 'Cannot upload';

  return 'Failed';
}
</script>

<template>
  <div class="receipt-uploader" :class="{ 'is-compact': compact }">
    <input
      ref="fileInput"
      type="file"
      class="sr-only"
      multiple
      accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf"
      :disabled="uploading"
      @change="handleFileChange"
    >

    <div
      class="receipt-dropzone"
      :class="{ 'is-dragging': isDragging, 'is-disabled': uploading || remainingSlots === 0 }"
      @dragenter.prevent="handleDragActive"
      @dragover.prevent="handleDragActive"
      @dragleave.prevent="isDragging = false"
      @drop.prevent="handleDrop"
    >
      <div class="receipt-dropzone__icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <path d="M12 16V5m0 0-4 4m4-4 4 4" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M4 16.5v1.25A2.25 2.25 0 0 0 6.25 20h11.5A2.25 2.25 0 0 0 20 17.75V16.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
        </svg>
      </div>
      <div class="receipt-dropzone__copy">
        <strong>{{ compact ? 'Add payment receipts' : 'Upload payment receipts' }}</strong>
        <p>JPG, PNG, WebP, or PDF · Up to {{ FINANCE_RECEIPT_MAX_BATCH_FILES }} files at a time · Max 8 MB each · Photos optimized automatically</p>
      </div>
      <button
        type="button"
        class="receipt-choose-btn"
        :disabled="uploading || remainingSlots === 0"
        @click="openFilePicker"
      >
        {{ queue.length > 0 ? `Add more (${remainingSlots} left)` : 'Choose files' }}
      </button>
    </div>

    <div v-if="!lockedEntryId && entries.length > 0" class="receipt-entry-link">
      <AppDropdown
        v-model="selectedEntryId"
        label="Attach batch to entry (optional)"
        :options="entryOptions"
        :disabled="uploading"
        density="compact"
        :teleport="compact"
      />
    </div>

    <p v-if="batchNotice" class="receipt-notice" role="status">
      {{ batchNotice }}
    </p>

    <div v-if="showOverallProgress" class="receipt-overall-progress">
      <div class="receipt-overall-progress__top finance-tabular">
        <span>
          <template v-if="uploading">
            Uploading {{ uploadedCount }} of {{ activeBatchItems.length }} {{ activeBatchItems.length === 1 ? 'receipt' : 'receipts' }}…
          </template>
          <template v-else-if="uploadedCount === activeBatchItems.length">
            Uploaded {{ uploadedCount }} {{ uploadedCount === 1 ? 'receipt' : 'receipts' }}
          </template>
          <template v-else>
            {{ uploadedCount }} of {{ activeBatchItems.length }} uploaded
          </template>
        </span>
        <strong>{{ overallProgress }}%</strong>
      </div>
      <div
        class="receipt-progress-track receipt-progress-track--lg"
        role="progressbar"
        aria-label="Overall receipt upload progress"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="overallProgress"
      >
        <span
          class="receipt-progress-fill"
          :class="{ 'is-complete': !uploading && uploadedCount === activeBatchItems.length }"
          :style="{ transform: `scaleX(${overallProgress / 100})` }"
        />
      </div>
    </div>

    <ul v-if="queue.length > 0" class="receipt-queue" aria-label="Selected receipts">
      <li
        v-for="item in queue"
        :key="item.id"
        class="receipt-queue-row"
        :class="`is-${item.status}`"
      >
        <div class="receipt-queue-row__thumb">
          <img
            v-if="item.previewUrl"
            :src="item.previewUrl"
            alt=""
            loading="lazy"
          >
          <span v-else class="receipt-pdf-badge" aria-hidden="true">PDF</span>
        </div>

        <div class="receipt-queue-row__body">
          <div class="receipt-queue-row__head">
            <strong class="receipt-queue-row__name" :title="item.file.name">{{ item.file.name }}</strong>
            <span class="receipt-queue-row__status finance-tabular" :class="`is-${item.status}`">
              {{ itemStatusLabel(item) }}
            </span>
          </div>
          <p class="receipt-queue-row__meta finance-tabular">
            <template v-if="item.compressed && item.originalBytes > item.file.size">
              {{ formatFinanceReceiptSize(item.originalBytes) }} → {{ formatFinanceReceiptSize(item.file.size) }}
            </template>
            <template v-else>
              {{ formatFinanceReceiptSize(item.file.size) }}
            </template>
            <template v-if="item.needsCompression && !item.error"> · Will optimize under 8 MB before upload</template>
            <template v-if="item.error"> · <span class="receipt-queue-row__error">{{ item.error }}</span></template>
          </p>
          <div
            v-if="item.status === 'optimizing' || item.status === 'uploading' || item.status === 'saving' || item.status === 'uploaded'"
            class="receipt-progress-track"
            role="progressbar"
            :aria-label="`Upload progress for ${item.file.name}`"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-valuenow="item.progress"
          >
            <span
              class="receipt-progress-fill"
              :class="{ 'is-complete': item.status === 'uploaded' }"
              :style="{ transform: `scaleX(${item.progress / 100})` }"
            />
          </div>
        </div>

        <div class="receipt-queue-row__actions">
          <button
            v-if="item.status === 'error'"
            type="button"
            class="receipt-mini-btn"
            :disabled="uploading"
            @click="retryItem(item)"
          >
            Retry
          </button>
          <button
            v-if="!uploading && item.status !== 'uploaded'"
            type="button"
            class="receipt-icon-remove"
            :aria-label="`Remove ${item.file.name}`"
            @click="removeItem(item.id)"
          >
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4.25 4.25 11.75 11.75M11.75 4.25 4.25 11.75" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
            </svg>
          </button>
        </div>
      </li>
    </ul>

    <div v-if="queue.length > 0" class="receipt-uploader__actions">
      <button
        type="button"
        class="receipt-clear-btn"
        :disabled="uploading"
        @click="clearQueue"
      >
        {{ uploadedCount === queue.length ? 'Done' : 'Clear list' }}
      </button>
      <button
        v-if="uploadableItems.length > 0"
        type="button"
        class="receipt-submit-btn"
        :disabled="uploading"
        @click="startUpload"
      >
        <svg class="receipt-submit-btn__icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M10 13.25V4m0 0-3.25 3.25M10 4l3.25 3.25M4.25 15.75h11.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span>
          {{ uploading
            ? 'Uploading…'
            : `Upload ${uploadableItems.length} ${uploadableItems.length === 1 ? 'receipt' : 'receipts'}` }}
        </span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.receipt-uploader {
  display: grid;
  gap: 14px;
}

.receipt-dropzone {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 16px;
  border: 1.5px dashed #d5d0c4;
  border-radius: 8px;
  background: #faf9f5;
  padding: 16px 18px;
  transition:
    background-color 150ms cubic-bezier(0.16, 1, 0.3, 1),
    border-color 150ms cubic-bezier(0.16, 1, 0.3, 1);
}

.receipt-uploader.is-compact .receipt-dropzone {
  padding: 12px 14px;
}

.receipt-dropzone.is-dragging {
  border-color: #e8117f;
  background: #fdf2f8;
}

.receipt-dropzone.is-disabled {
  opacity: 0.72;
}

.receipt-dropzone__icon {
  display: grid;
  width: 40px;
  height: 40px;
  place-items: center;
  border: 1px solid #e4e0d6;
  border-radius: 8px;
  background: #ffffff;
  color: #e8117f;
  flex: none;
}

.receipt-dropzone__icon svg {
  width: 20px;
  height: 20px;
}

.receipt-dropzone__copy {
  flex: 1 1 200px;
  min-width: 0;
}

.receipt-dropzone__copy strong {
  display: block;
  color: #111111;
  font-size: 15px;
  font-weight: 600;
}

.receipt-dropzone__copy p {
  margin: 2px 0 0;
  color: #555555;
  font-size: 13px;
}

.receipt-choose-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  border: 1px solid #d8d4c8;
  border-radius: 6px;
  background: #ffffff;
  padding: 0 14px;
  color: #111111;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 140ms cubic-bezier(0.16, 1, 0.3, 1),
    border-color 140ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.receipt-choose-btn:active:not(:disabled) {
  transform: scale(0.97);
}

.receipt-choose-btn:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: 2px;
}

.receipt-choose-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.receipt-entry-link {
  max-width: 460px;
}

.receipt-notice {
  margin: 0;
  border: 1px solid #e7df9a;
  border-radius: 6px;
  background: #fefce8;
  padding: 9px 12px;
  color: #854d0e;
  font-size: 13px;
  font-weight: 600;
}

.receipt-overall-progress {
  display: grid;
  gap: 6px;
  border: 1px solid #e6e2d8;
  border-radius: 8px;
  background: #ffffff;
  padding: 12px 14px;
}

.receipt-overall-progress__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
  color: #333333;
}

.receipt-overall-progress__top strong {
  color: #111111;
  font-weight: 700;
}

.receipt-progress-track {
  position: relative;
  height: 4px;
  width: 100%;
  border-radius: 999px;
  background: #eae6dc;
  overflow: hidden;
}

.receipt-progress-track--lg {
  height: 7px;
}

.receipt-progress-fill {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 999px;
  background: #e8117f;
  transform-origin: left center;
  transition: transform 140ms cubic-bezier(0.16, 1, 0.3, 1), background-color 180ms cubic-bezier(0.16, 1, 0.3, 1);
}

.receipt-progress-fill.is-complete {
  background: #15803d;
}

.receipt-queue {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.receipt-queue-row {
  display: flex;
  align-items: center;
  gap: 12px;
  border: 1px solid #e6e2d8;
  border-radius: 8px;
  background: #ffffff;
  padding: 10px 12px;
}

.receipt-queue-row.is-invalid,
.receipt-queue-row.is-error {
  border-color: #f3c4c0;
  background: #fff9f8;
}

.receipt-queue-row.is-uploaded {
  border-color: #cde8d5;
  background: #f9fdf9;
}

.receipt-queue-row__thumb {
  display: grid;
  width: 40px;
  height: 40px;
  place-items: center;
  border: 1px solid #e6e2d8;
  border-radius: 6px;
  background: #faf9f5;
  overflow: hidden;
  flex: none;
}

.receipt-queue-row__thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.receipt-pdf-badge {
  color: #b42318;
  font-family: 'IBM Plex Mono', ui-monospace, monospace;
  font-size: 11px;
  font-weight: 700;
}

.receipt-queue-row__body {
  display: grid;
  gap: 4px;
  flex: 1;
  min-width: 0;
}

.receipt-queue-row__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.receipt-queue-row__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #111111;
  font-size: 14px;
  font-weight: 600;
}

.receipt-queue-row__status {
  flex: none;
  color: #555555;
  font-size: 12px;
  font-weight: 600;
}

.receipt-queue-row__status.is-optimizing,
.receipt-queue-row__status.is-uploading,
.receipt-queue-row__status.is-saving {
  color: #b10d62;
}

.receipt-queue-row__status.is-uploaded {
  color: #15803d;
}

.receipt-queue-row__status.is-invalid,
.receipt-queue-row__status.is-error {
  color: #b42318;
}

.receipt-queue-row__meta {
  margin: 0;
  color: #6b6860;
  font-size: 12px;
}

.receipt-queue-row__error {
  color: #b42318;
  font-weight: 600;
}

.receipt-queue-row__actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.receipt-mini-btn {
  min-height: 36px;
  border: 1px solid #d8d4c8;
  border-radius: 6px;
  background: #ffffff;
  padding: 0 10px;
  color: #111111;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.receipt-icon-remove {
  display: grid;
  width: 36px;
  height: 36px;
  place-items: center;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: #6b6860;
  cursor: pointer;
}

.receipt-icon-remove svg {
  width: 15px;
  height: 15px;
}

.receipt-icon-remove:focus-visible,
.receipt-mini-btn:focus-visible,
.receipt-clear-btn:focus-visible,
.receipt-submit-btn:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: 2px;
}

.receipt-uploader__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.receipt-clear-btn,
.receipt-submit-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 44px;
  border-radius: 6px;
  padding: 0 16px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color 140ms cubic-bezier(0.16, 1, 0.3, 1),
    border-color 140ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.receipt-clear-btn {
  border: 1px solid #d8d4c8;
  background: #ffffff;
  color: #111111;
}

.receipt-submit-btn {
  border: 0;
  background: #e8117f;
  color: #ffffff;
}

.receipt-submit-btn__icon {
  width: 16px;
  height: 16px;
  flex: none;
}

.receipt-clear-btn:active:not(:disabled),
.receipt-submit-btn:active:not(:disabled) {
  transform: scale(0.97);
}

.receipt-clear-btn:disabled,
.receipt-submit-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

@media (hover: hover) and (pointer: fine) {
  .receipt-choose-btn:hover:not(:disabled),
  .receipt-clear-btn:hover:not(:disabled),
  .receipt-mini-btn:hover:not(:disabled) {
    border-color: #e8117f;
    background: #fdf2f8;
  }

  .receipt-submit-btn:hover:not(:disabled) {
    background: #c80e6d;
  }

  .receipt-icon-remove:hover {
    background: #f5f2e8;
    color: #111111;
  }
}

@media (max-width: 767px) {
  .receipt-choose-btn {
    width: 100%;
  }

  .receipt-uploader__actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .receipt-uploader__actions > :only-child {
    grid-column: 1 / -1;
  }

  .receipt-icon-remove {
    width: 44px;
    height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .receipt-dropzone,
  .receipt-choose-btn,
  .receipt-clear-btn,
  .receipt-submit-btn,
  .receipt-progress-fill {
    transition: none;
  }
}
</style>
