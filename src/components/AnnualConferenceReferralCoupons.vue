<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import {
  isValidCustomReferralCode,
  normalizeCustomReferralCode,
  referralBatchCodes,
  referralBatchList,
  referralBatchPauseResult,
  referralBatchRemoveResult,
  referralBatchReport,
  type ReferralBatchCodes,
  type ReferralBatchList,
  type ReferralBatchReport,
} from '@/lib/conference-referral-batches';
import { formatTicketMoney } from '@/lib/annual-conference-ticketing';
import AppPagination from '@/src/components/AppPagination.vue';
import AppCopyButton from '@/src/components/ui/AppCopyButton.vue';
import AppDatePicker from '@/src/components/ui/AppDatePicker.vue';
import { fetchJson } from '@/src/lib/api';
import { copyTextToClipboard } from '@/src/lib/clipboard';

type ReferralBatch = ReferralBatchList['batches'][number];

const props = defineProps<{ active: boolean }>();
const isBrowser = typeof document !== 'undefined';
const endpoint = '/api/annual-conference/2026/ticketing/referral-coupons';
const pageSize = 5;
const activityPageSize = 10;
const form = reactive({
  referrer: '',
  code_mode: 'generate' as 'generate' | 'custom',
  custom_distribution: 'shared' as 'shared' | 'unique',
  shared_custom_code: '',
  custom_codes: [''],
  discount_percent: 100,
  seats_per_code: 1,
  code_count: 1,
  expires_at: '',
});
const customCodeCount = computed(() => (
  Number.isInteger(form.code_count) && form.code_count >= 1 ? Math.min(form.code_count, 500) : 1
));

watch(customCodeCount, (count) => {
  while (form.custom_codes.length < count) {
    form.custom_codes.push('');
  }
}, { immediate: true });
const page = ref(1);
const activityPage = ref(1);
const batches = ref<ReferralBatchList | null>(null);
const activity = ref<ReferralBatchReport | null>(null);
const selectedBatch = ref<ReferralBatch | null>(null);
const createDrawerOpen = ref(false);
const batchPendingRemoval = ref<ReferralBatch | null>(null);
const codes = ref<ReferralBatchCodes | null>(null);
const codesReferrer = ref('');
const loading = ref(false);
const activityLoading = ref(false);
const codesLoading = ref(false);
const creating = ref(false);
const togglingBatchId = ref<string | null>(null);
const removing = ref(false);
const error = ref('');
const createError = ref('');
const actionError = ref('');
const activityError = ref('');
const codeError = ref('');
const feedback = ref('');
const copyState = ref<'idle' | 'copying' | 'copied'>('idle');
const singleCopyStates = reactive<Record<string, 'idle' | 'copying' | 'copied'>>({});
const drawerPanel = ref<HTMLElement | null>(null);
const drawerCloseButton = ref<HTMLButtonElement | null>(null);
const confirmDialogPanel = ref<HTMLElement | null>(null);
const confirmCancelButton = ref<HTMLButtonElement | null>(null);
const batchPageCount = computed(() => Math.max(1, Math.ceil((batches.value?.total ?? 0) / pageSize)));
const drawerOpen = computed(() => createDrawerOpen.value || Boolean(selectedBatch.value));
let listOperation = 0;
let activityOperation = 0;
let codesOperation = 0;
let requestFingerprint = '';
let requestKey = '';
let copyTimer: ReturnType<typeof setTimeout> | undefined;
const singleCopyTimers = new Map<string, ReturnType<typeof setTimeout>>();
let drawerTrigger: HTMLElement | null = null;
let confirmTrigger: HTMLElement | null = null;
let drawerAppWasInert = false;
let previousBodyOverflow = '';
let previousDocumentOverflow = '';
let pageLocked = false;
let mounted = true;

function lockOverlayPage() {
  if (!isBrowser || pageLocked) return;
  previousBodyOverflow = document.body.style.overflow;
  previousDocumentOverflow = document.documentElement.style.overflow;
  document.body.style.overflow = 'hidden';
  document.documentElement.style.overflow = 'hidden';

  const app = document.querySelector<HTMLElement>('#app');

  drawerAppWasInert = app?.hasAttribute('inert') ?? false;
  if (!drawerAppWasInert) app?.setAttribute('inert', '');
  pageLocked = true;
}

function unlockOverlayPageIfIdle() {
  if (!isBrowser || !pageLocked || drawerOpen.value || batchPendingRemoval.value) return;
  document.body.style.overflow = previousBodyOverflow;
  document.documentElement.style.overflow = previousDocumentOverflow;

  const app = document.querySelector<HTMLElement>('#app');

  if (!drawerAppWasInert) app?.removeAttribute('inert');
  pageLocked = false;
}

function restoreFocus(target: HTMLElement | null) {
  if (isBrowser && props.active && target?.isConnected && target.getClientRects().length) {
    target.focus();
  }
}

function resetCreateForm() {
  form.referrer = '';
  form.code_mode = 'generate';
  form.custom_distribution = 'shared';
  form.shared_custom_code = '';
  form.custom_codes = [''];
  form.discount_percent = 100;
  form.seats_per_code = 1;
  form.code_count = 1;
  form.expires_at = '';
  requestFingerprint = '';
  requestKey = '';
  createError.value = '';
}

function clearPrivateDetails(shouldRestoreFocus = false) {
  const wasCreateOpen = createDrawerOpen.value;
  const hadSelection = Boolean(selectedBatch.value) || wasCreateOpen;

  activityOperation += 1;
  codesOperation += 1;
  createDrawerOpen.value = false;
  if (wasCreateOpen) resetCreateForm();
  selectedBatch.value = null;
  activity.value = null;
  codes.value = null;
  codesReferrer.value = '';
  activityLoading.value = false;
  codesLoading.value = false;
  createError.value = '';
  actionError.value = '';
  activityError.value = '';
  codeError.value = '';
  copyState.value = 'idle';
  if (copyTimer) clearTimeout(copyTimer);
  for (const timer of singleCopyTimers.values()) clearTimeout(timer);
  singleCopyTimers.clear();
  for (const key of Object.keys(singleCopyStates)) delete singleCopyStates[key];
  unlockOverlayPageIfIdle();

  if (hadSelection && shouldRestoreFocus && !batchPendingRemoval.value) restoreFocus(drawerTrigger);
  drawerTrigger = null;
}

function closeDrawer(shouldRestoreFocus = true) {
  clearPrivateDetails(shouldRestoreFocus);
}

function closeAllOverlays(shouldRestoreFocus = false) {
  batchPendingRemoval.value = null;
  confirmTrigger = null;
  clearPrivateDetails(shouldRestoreFocus);
}

function trapFocus(container: HTMLElement | null, event: KeyboardEvent, onEscape: () => void) {
  if (event.key === 'Escape') {
    event.preventDefault();
    onEscape();

    return;
  }

  if (event.key !== 'Tab' || !container) return;

  const focusable = Array.from(container.querySelectorAll<HTMLElement>(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )).filter((element) => !element.hasAttribute('hidden'));

  if (!focusable.length) {
    event.preventDefault();
    container.focus();

    return;
  }

  const first = focusable[0];
  const last = focusable[focusable.length - 1];

  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function handleDrawerKeydown(event: KeyboardEvent) {
  if (batchPendingRemoval.value) return;
  trapFocus(drawerPanel.value, event, () => closeDrawer());
}

function handleConfirmKeydown(event: KeyboardEvent) {
  trapFocus(confirmDialogPanel.value, event, () => cancelRemoveBatch());
}

function batchTotalUses(batch: ReferralBatch) {
  return batch.code_count * (batch.max_uses_per_code ?? 1);
}

function batchStatus(batch: ReferralBatch): { label: string; tone: 'active' | 'paused' | 'muted' } {
  if (batch.paused) return { label: 'Paused', tone: 'paused' };
  if (batch.expires_at && Date.parse(batch.expires_at) <= Date.now()) return { label: 'Expired', tone: 'muted' };
  if (batch.redeemed_codes >= batchTotalUses(batch)) return { label: 'All used', tone: 'muted' };

  return { label: 'Active', tone: 'active' };
}

const unifiedCodeItems = computed(() => {
  if (!codes.value) return [];
  if (codes.value.items?.length) return codes.value.items;

  const fallbackRedemptions = activity.value?.redemptions ?? [];
  const maxUses = codes.value.max_uses_per_code ?? 1;

  return codes.value.codes.map((code, index) => {
    const normalizedHint = code.replaceAll('-', '').slice(-6);
    const matching = fallbackRedemptions.filter((item) => item.code_hint === normalizedHint);
    const redeemedCount = matching.filter((item) => ['paid', 'issued_free', 'refunded'].includes(item.state)).length;
    const pendingCount = matching.filter((item) => item.state === 'pending').length;

    return {
      code,
      position: index + 1,
      max_uses: maxUses,
      redeemed_count: redeemedCount,
      pending_count: pendingCount,
      redemptions: matching,
    };
  });
});

async function loadBatches() {
  if (!props.active) return;
  const operation = ++listOperation;

  loading.value = true;
  error.value = '';
  try {
    const result = referralBatchList.parse(await fetchJson<unknown>(`${endpoint}?page=${page.value}&page_size=${pageSize}`, {
      credentials: 'include',
      cache: 'no-store',
    }));

    if (operation === listOperation && props.active) {
      batches.value = result;
      if (selectedBatch.value) {
        const refreshed = result.batches.find((item) => item.id === selectedBatch.value?.id);

        if (refreshed) selectedBatch.value = refreshed;
      }
    }
  } catch (failure) {
    if (operation === listOperation && props.active) error.value = failure instanceof Error ? failure.message : 'Referral batches could not be loaded.';
  } finally {
    if (operation === listOperation) loading.value = false;
  }
}

async function loadActivity() {
  const batch = selectedBatch.value;

  if (!props.active || !batch) return;
  const operation = ++activityOperation;

  activityLoading.value = true;
  activityError.value = '';
  activity.value = null;
  try {
    const result = referralBatchReport.parse(await fetchJson<unknown>(`${endpoint}/${batch.id}/redemptions?page=${activityPage.value}`, {
      credentials: 'include',
      cache: 'no-store',
    }));

    if (operation === activityOperation && props.active && selectedBatch.value?.id === batch.id) activity.value = result;
  } catch (failure) {
    if (operation === activityOperation && props.active && selectedBatch.value?.id === batch.id) activityError.value = failure instanceof Error ? failure.message : 'Activity could not be loaded.';
  } finally {
    if (operation === activityOperation) activityLoading.value = false;
  }
}

async function showCodes(batch: ReferralBatch) {
  const operation = ++codesOperation;

  codes.value = null;
  codesReferrer.value = '';
  codesLoading.value = true;
  codeError.value = '';
  try {
    const result = referralBatchCodes.parse(await fetchJson<unknown>(`${endpoint}/${batch.id}/codes`, {
      credentials: 'include',
      cache: 'no-store',
    }));

    if (operation === codesOperation && props.active && selectedBatch.value?.id === batch.id) {
      codes.value = result;
      codesReferrer.value = batch.referrer;
    }
  } catch (failure) {
    if (operation === codesOperation && props.active && selectedBatch.value?.id === batch.id) codeError.value = failure instanceof Error ? failure.message : 'Codes could not be loaded.';
  } finally {
    if (operation === codesOperation) codesLoading.value = false;
  }
}

async function selectBatch(batch: ReferralBatch, preloadedCodes?: ReferralBatchCodes, trigger: HTMLElement | null = null) {
  clearPrivateDetails();
  selectedBatch.value = batch;
  drawerTrigger = trigger;
  lockOverlayPage();

  if (preloadedCodes) {
    codes.value = preloadedCodes;
    codesReferrer.value = batch.referrer;
  }

  const pageChanged = activityPage.value !== 1;

  activityPage.value = 1;
  await nextTick();
  if (props.active && selectedBatch.value?.id === batch.id) drawerCloseButton.value?.focus();

  await Promise.all([
    preloadedCodes ? Promise.resolve() : showCodes(batch),
    pageChanged ? Promise.resolve() : loadActivity(),
  ]);
}

async function openBatchDrawer(batch: ReferralBatch, event?: Event) {
  if (!props.active) return;
  const trigger = isBrowser && event?.currentTarget instanceof HTMLElement
    ? event.currentTarget.closest('tr')?.querySelector<HTMLElement>('button[data-batch-details]') ?? event.currentTarget
    : null;

  await selectBatch(batch, undefined, trigger);
}

async function openCreateDrawer(event?: Event) {
  if (!props.active) return;
  const trigger = isBrowser && event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;

  clearPrivateDetails();
  resetCreateForm();
  createDrawerOpen.value = true;
  lockOverlayPage();
  drawerTrigger = trigger;
  await nextTick();
  if (props.active && createDrawerOpen.value) drawerCloseButton.value?.focus();
}

async function createBatch() {
  if (creating.value || !props.active) return;
  const expiry = form.expires_at ? new Date(form.expires_at) : null;
  const isCustom = form.code_mode === 'custom';
  const requestedCount = form.code_count;
  const isSharedCustom = isCustom && (form.custom_distribution === 'shared' || requestedCount === 1);
  const codeCount = isSharedCustom ? 1 : requestedCount;
  const maxUsesPerCode = isSharedCustom ? requestedCount : 1;
  const customCodes = isCustom
    ? (isSharedCustom
      ? [normalizeCustomReferralCode(form.shared_custom_code)]
      : form.custom_codes.slice(0, Number.isInteger(codeCount) && codeCount > 0 ? codeCount : 0).map(normalizeCustomReferralCode))
    : null;

  if (customCodes) {
    if (customCodes.length !== codeCount || customCodes.some((code) => !isValidCustomReferralCode(code))) {
      createError.value = 'Enter 3 to 64 letters, numbers, or hyphens for every custom coupon code.';

      return;
    }

    const seen = new Set<string>();

    for (const code of customCodes) {
      const normalizedKey = code.replaceAll('-', '');

      if (seen.has(normalizedKey)) {
        createError.value = 'Each custom coupon code in the batch must be unique.';

        return;
      }

      seen.add(normalizedKey);
    }
  }

  if (!form.referrer.trim() || !Number.isInteger(form.discount_percent) || form.discount_percent < 1 || form.discount_percent > 100
    || !Number.isInteger(form.seats_per_code) || form.seats_per_code < 1 || form.seats_per_code > 100
    || !Number.isInteger(requestedCount) || requestedCount < 1 || requestedCount > 500
    || (expiry && (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now()))) {
    createError.value = 'Check the referrer, numbers and future expiry before creating the batch.';

    return;
  }
  const input = {
    referrer: form.referrer.trim(),
    discount_percent: form.discount_percent,
    seats_per_code: form.seats_per_code,
    code_count: codeCount,
    max_uses_per_code: maxUsesPerCode,
    custom_codes: customCodes,
    expires_at: expiry?.toISOString() ?? null,
  };
  const fingerprint = JSON.stringify(input);

  if (fingerprint !== requestFingerprint) {
    requestFingerprint = fingerprint;
    requestKey = crypto.randomUUID();
  }
  creating.value = true;
  createError.value = '';
  error.value = '';
  feedback.value = '';
  try {
    const result = referralBatchCodes.parse(await fetchJson<unknown>(endpoint, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...input, request_key: requestKey }),
    }));

    if (mounted && props.active) {
      const savedTrigger = drawerTrigger;
      const changedPage = page.value !== 1;

      if (changedPage) {
        page.value = 1;
        await nextTick();
      }
      if (!mounted || !props.active) return;
      feedback.value = `Created batch for ${input.referrer}.`;
      resetCreateForm();
      if (!changedPage) await loadBatches();
      const createdBatch = batches.value?.batches.find((item) => item.id === result.id) ?? {
        id: result.id,
        referrer: input.referrer,
        discount_percent: input.discount_percent,
        code_count: input.code_count,
        max_uses_per_code: input.max_uses_per_code,
        seats_per_code: input.seats_per_code,
        expires_at: input.expires_at,
        created_at: new Date().toISOString(),
        paused: false,
        redeemed_codes: 0,
        tickets_issued: 0,
        revenue_minor: 0,
      };

      await selectBatch(createdBatch, result, savedTrigger);
    }
  } catch (failure) {
    if (mounted && props.active) createError.value = failure instanceof Error ? failure.message : 'Creation could not be confirmed. Retry with the same details.';
  } finally {
    creating.value = false;
  }
}

async function toggleBatchPause(batch: ReferralBatch) {
  if (togglingBatchId.value || !props.active) return;
  togglingBatchId.value = batch.id;
  actionError.value = '';
  error.value = '';
  feedback.value = '';
  try {
    const result = referralBatchPauseResult.parse(await fetchJson<unknown>(`${endpoint}/${batch.id}`, {
      method: 'PATCH',
      credentials: 'include',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paused: !batch.paused }),
    }));

    if (mounted && props.active) {
      if (batches.value) {
        batches.value = {
          ...batches.value,
          batches: batches.value.batches.map((item) => (item.id === result.id ? { ...item, paused: result.paused } : item)),
        };
      }
      if (selectedBatch.value?.id === result.id) {
        selectedBatch.value = { ...selectedBatch.value, paused: result.paused };
      }
      feedback.value = result.paused
        ? `Paused codes for ${batch.referrer}.`
        : `Resumed codes for ${batch.referrer}.`;
    }
  } catch (failure) {
    const message = failure instanceof Error ? failure.message : 'Batch status could not be updated.';

    if (mounted && props.active) {
      if (selectedBatch.value?.id === batch.id) actionError.value = message;
      else error.value = message;
    }
  } finally {
    togglingBatchId.value = null;
  }
}

async function promptRemoveBatch(batch: ReferralBatch, event?: Event) {
  if (!props.active) return;
  confirmTrigger = isBrowser && event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  actionError.value = '';
  batchPendingRemoval.value = batch;
  lockOverlayPage();
  await nextTick();
  if (props.active && batchPendingRemoval.value?.id === batch.id) confirmCancelButton.value?.focus();
}

function cancelRemoveBatch(shouldRestoreFocus = true) {
  if (removing.value) return;
  const trigger = confirmTrigger;

  batchPendingRemoval.value = null;
  confirmTrigger = null;
  unlockOverlayPageIfIdle();
  if (shouldRestoreFocus) restoreFocus(trigger);
}

async function confirmRemoveBatch() {
  const batch = batchPendingRemoval.value;

  if (!batch || removing.value || !props.active) return;
  removing.value = true;
  actionError.value = '';
  error.value = '';
  feedback.value = '';
  try {
    referralBatchRemoveResult.parse(await fetchJson<unknown>(`${endpoint}/${batch.id}`, {
      method: 'DELETE',
      credentials: 'include',
      cache: 'no-store',
    }));

    if (mounted && props.active) {
      const wasSelected = selectedBatch.value?.id === batch.id;

      batchPendingRemoval.value = null;
      confirmTrigger = null;
      if (wasSelected) clearPrivateDetails(false);
      else unlockOverlayPageIfIdle();

      feedback.value = `Removed batch for ${batch.referrer}.`;
      const remainingOnPage = (batches.value?.batches.length ?? 1) - 1;

      if (remainingOnPage <= 0 && page.value > 1) page.value -= 1;
      else await loadBatches();
    }
  } catch (failure) {
    const message = failure instanceof Error ? failure.message : 'Batch could not be removed.';

    if (mounted && props.active) {
      if (selectedBatch.value?.id === batch.id) actionError.value = message;
      else error.value = message;
      batchPendingRemoval.value = null;
      confirmTrigger = null;
      unlockOverlayPageIfIdle();
    }
  } finally {
    removing.value = false;
  }
}

async function copyCodes() {
  if (!codes.value || copyState.value !== 'idle') return;
  copyState.value = 'copying';
  try {
    await copyTextToClipboard(codes.value.codes.join('\n'));
    copyState.value = 'copied';
    copyTimer = setTimeout(() => { copyState.value = 'idle'; }, 2000);
  } catch {
    copyState.value = 'idle';
    codeError.value = 'Could not copy. Select and copy the codes below.';
  }
}

async function copySingleCode(code: string) {
  if (singleCopyStates[code] && singleCopyStates[code] !== 'idle') return;
  singleCopyStates[code] = 'copying';
  try {
    await copyTextToClipboard(code);
    singleCopyStates[code] = 'copied';
    singleCopyTimers.set(code, setTimeout(() => {
      singleCopyStates[code] = 'idle';
      singleCopyTimers.delete(code);
    }, 1800));
  } catch {
    singleCopyStates[code] = 'idle';
    codeError.value = 'Could not copy. Select and copy the code manually.';
  }
}

function date(value: string | null) {
  return value ? new Date(value).toLocaleString('en-GH', { dateStyle: 'medium', timeStyle: 'short' }) : 'No expiry';
}

watch(() => props.active, (active) => {
  if (active) void loadBatches();
  else {
    listOperation += 1;
    loading.value = false;
    batches.value = null;
    feedback.value = '';
    error.value = '';
    closeAllOverlays(false);
  }
}, { immediate: true, flush: 'sync' });
watch(page, () => {
  clearPrivateDetails(false);
  void loadBatches();
});
watch(activityPage, () => void loadActivity());
onBeforeUnmount(() => {
  mounted = false;
  listOperation += 1;
  closeAllOverlays(false);
});
</script>

<template>
  <section class="rounded-lg border border-dc-border bg-dc-paper" aria-labelledby="referral-title">
    <header class="flex flex-wrap items-start justify-between gap-4 border-b border-dc-border px-5 py-5">
      <div>
        <p class="editorial-eyebrow">Live checkout · Owner only</p>
        <h2 id="referral-title" class="mt-1 text-xl font-semibold text-dc-ink">Referral coupons</h2>
        <p class="mt-1 text-sm leading-6 text-dc-gray">Create unique codes for a referrer and follow their ticket activity.</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="motion-press inline-flex min-h-11 items-center gap-1.5 rounded-md border border-dc-border px-3 py-2 font-mono text-[10px] font-semibold uppercase text-dc-gray hover:border-dc-ink hover:text-dc-ink disabled:cursor-not-allowed disabled:opacity-50" :disabled="loading" @click="loadBatches">
          <svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M4 12a8 8 0 0 1 13.66-5.66L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.66 5.66L4 15.5M4 20v-4.5h4.5" /></svg>
          <span>Refresh</span>
        </button>
        <button type="button" class="motion-press inline-flex min-h-11 items-center gap-1.5 rounded-md border-2 border-dc-ink bg-dc-yellow px-4 text-sm font-semibold text-dc-ink" @click="openCreateDrawer($event)">
          <svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path stroke-linecap="round" d="M12 5v14M5 12h14" /></svg>
          <span>Create batch</span>
        </button>
      </div>
    </header>

    <p v-if="error" class="border-b border-dc-border px-5 py-3 text-sm text-dc-pink" role="alert">{{ error }}</p>
    <p v-if="feedback" class="border-b border-dc-border px-5 py-3 text-sm text-dc-gray" role="status">{{ feedback }}</p>

    <div>
      <p v-if="loading && !batches" class="px-5 py-6 text-sm text-dc-gray" role="status">Loading referral batches…</p>
      <p v-else-if="!loading && !batches && !error" class="px-5 py-6 text-sm text-dc-gray">No batches available.</p>
      <div v-else-if="batches && !batches.batches.length" class="px-5 py-8 text-sm text-dc-gray">
        <p>No referral batches yet. Use <span class="font-semibold text-dc-ink">Create batch</span> to generate codes for a referrer.</p>
      </div>
      <template v-if="batches?.batches.length">
        <ul class="divide-y divide-dc-border border-b border-dc-border md:hidden" aria-label="Referral batches">
          <li v-for="batch in batches.batches" :key="batch.id" class="px-5 py-4">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="break-words font-semibold text-dc-ink">{{ batch.referrer }}</p>
                <p class="mt-1 text-xs text-dc-gray">Created {{ date(batch.created_at) }} · {{ batch.expires_at ? `Expires ${date(batch.expires_at)}` : 'No expiry' }}</p>
              </div>
              <span
                class="inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase leading-none tracking-wide"
                :class="batchStatus(batch).tone === 'paused' ? 'border-dc-pink/30 bg-dc-pink/5 text-dc-pink' : batchStatus(batch).tone === 'active' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-dc-border bg-dc-canvas/60 text-dc-gray'"
              >{{ batchStatus(batch).label }}</span>
            </div>
            <dl class="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <div><dt class="text-xs text-dc-gray">Discount</dt><dd class="font-medium tabular-nums text-dc-ink">{{ batch.discount_percent }}%</dd></div>
              <div><dt class="text-xs text-dc-gray">Seats / code</dt><dd class="font-medium tabular-nums text-dc-ink">{{ batch.seats_per_code }}</dd></div>
              <div><dt class="text-xs text-dc-gray">Tickets issued</dt><dd class="font-medium tabular-nums text-dc-ink">{{ batch.tickets_issued }}</dd></div>
              <div><dt class="text-xs text-dc-gray">Sales</dt><dd class="font-semibold tabular-nums text-dc-ink">{{ formatTicketMoney(batch.revenue_minor) }}</dd></div>
            </dl>
            <div class="mt-3 flex flex-wrap items-center gap-4">
              <button type="button" class="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-dc-ink underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-dc-pink" :aria-label="`Open referral batch details for ${batch.referrer}`" @click="openBatchDrawer(batch, $event)">
                <svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" /></svg>
                <span>Details</span>
              </button>
              <button type="button" class="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-dc-gray underline underline-offset-4 disabled:opacity-50" :disabled="togglingBatchId === batch.id" @click="toggleBatchPause(batch)">
                <svg v-if="batch.paused" class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4" stroke-linejoin="round" /></svg>
                <svg v-else class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" d="M9 5v14M15 5v14" /></svg>
                <span>{{ batch.paused ? 'Resume' : 'Pause' }}</span>
              </button>
              <button type="button" class="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-dc-pink underline underline-offset-4" @click="promptRemoveBatch(batch, $event)">
                <svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
                <span>Remove</span>
              </button>
            </div>
          </li>
        </ul>

        <div class="hidden overflow-x-auto md:block">
          <table class="w-full text-left text-sm" aria-label="Referral batches">
            <thead class="border-b border-dc-border font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-dc-gray">
              <tr>
                <th scope="col" class="px-5 py-3 pr-4">Referrer</th>
                <th scope="col" class="px-4 py-3">Status</th>
                <th scope="col" class="px-4 py-3 text-right">Discount</th>
                <th scope="col" class="px-4 py-3 text-right">Seats / code</th>
                <th scope="col" class="px-4 py-3 text-right">Tickets issued</th>
                <th scope="col" class="px-4 py-3 text-right">Sales</th>
                <th scope="col" class="px-5 py-3 pl-4 text-right"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody class="divide-y divide-dc-border">
              <tr v-for="batch in batches.batches" :key="batch.id" class="referral-batch-row cursor-pointer transition-colors" @click="openBatchDrawer(batch, $event)">
                <th scope="row" class="min-w-0 px-5 py-4 pr-4 font-normal">
                  <p class="break-words font-semibold text-dc-ink">{{ batch.referrer }}</p>
                  <p class="mt-1 text-xs text-dc-gray">Created {{ date(batch.created_at) }} · {{ batch.expires_at ? `Expires ${date(batch.expires_at)}` : 'No expiry' }}</p>
                </th>
                <td class="px-4 py-4">
                  <span
                    class="inline-flex items-center whitespace-nowrap rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase leading-none tracking-wide"
                    :class="batchStatus(batch).tone === 'paused' ? 'border-dc-pink/30 bg-dc-pink/5 text-dc-pink' : batchStatus(batch).tone === 'active' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-dc-border bg-dc-canvas/60 text-dc-gray'"
                  >{{ batchStatus(batch).label }}</span>
                </td>
                <td class="px-4 py-4 text-right tabular-nums text-dc-ink">{{ batch.discount_percent }}%</td>
                <td class="px-4 py-4 text-right tabular-nums text-dc-ink">{{ batch.seats_per_code }}</td>
                <td class="px-4 py-4 text-right tabular-nums text-dc-ink">{{ batch.tickets_issued }}</td>
                <td class="px-4 py-4 text-right font-semibold tabular-nums text-dc-ink">{{ formatTicketMoney(batch.revenue_minor) }}</td>
                <td class="px-5 py-4 pl-4 text-right">
                  <div class="inline-flex items-center gap-2">
                    <button type="button" class="motion-press inline-flex min-h-11 items-center gap-1.5 rounded-md border border-dc-border px-3 py-2 font-mono text-[10px] font-semibold uppercase text-dc-gray hover:border-dc-ink hover:text-dc-ink disabled:opacity-50" :disabled="togglingBatchId === batch.id" :aria-label="`${batch.paused ? 'Resume' : 'Pause'} referral batch for ${batch.referrer}`" @click.stop="toggleBatchPause(batch)">
                      <svg v-if="batch.paused" class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4" stroke-linejoin="round" /></svg>
                      <svg v-else class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" d="M9 5v14M15 5v14" /></svg>
                      <span>{{ batch.paused ? 'Resume' : 'Pause' }}</span>
                    </button>
                    <button type="button" class="motion-press inline-flex min-h-11 items-center gap-1.5 rounded-md border border-dc-border px-3 py-2 font-mono text-[10px] font-semibold uppercase text-dc-pink hover:border-dc-pink" :aria-label="`Remove referral batch for ${batch.referrer}`" @click.stop="promptRemoveBatch(batch, $event)">
                      <svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
                      <span>Remove</span>
                    </button>
                    <button type="button" data-batch-details class="motion-press inline-flex min-h-11 items-center gap-1.5 rounded-md border border-dc-border px-3 py-2 font-mono text-[10px] font-semibold uppercase text-dc-ink hover:border-dc-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-dc-pink" :aria-label="`Open referral batch details for ${batch.referrer}`" @click.stop="openBatchDrawer(batch, $event)">
                      <svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" /></svg>
                      <span>Details</span>
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
      <AppPagination v-model:page="page" :page-count="batchPageCount" :total="batches?.total ?? 0" :range-start="(page - 1) * pageSize + 1" :range-end="Math.min(page * pageSize, batches?.total ?? 0)" :disabled="loading" item-label="batches" aria-label="Referral batch pagination" />
    </div>
  </section>

  <Teleport to="body" :disabled="!isBrowser">
    <Transition name="referral-drawer" :css="isBrowser">
      <div v-if="drawerOpen" class="referral-drawer-backdrop fixed inset-0 z-[110] flex justify-end" role="presentation" @click.self="closeDrawer()">
        <aside ref="drawerPanel" class="referral-drawer flex h-full w-full max-w-xl flex-col bg-dc-paper shadow-2xl sm:border-l sm:border-dc-border" role="dialog" aria-modal="true" aria-labelledby="referral-drawer-title" aria-describedby="referral-drawer-description" tabindex="-1" @keydown="handleDrawerKeydown">
          <header class="flex shrink-0 items-start justify-between gap-3 border-b border-dc-border px-4 py-4 sm:gap-5 sm:px-6 sm:py-5">
            <div class="min-w-0">
              <p class="editorial-eyebrow">{{ createDrawerOpen ? 'Live checkout · New batch' : 'Live checkout · Referral batch' }}</p>
              <h2 id="referral-drawer-title" class="mt-1 break-words text-xl font-semibold text-dc-ink sm:text-2xl">{{ createDrawerOpen ? 'Create a referral batch' : selectedBatch?.referrer }}</h2>
              <p id="referral-drawer-description" class="mt-2 text-sm leading-6 text-dc-gray">
                <template v-if="createDrawerOpen">Generate single-use codes with a fixed discount and seat count.</template>
                <template v-else-if="selectedBatch">Created {{ date(selectedBatch.created_at) }} · {{ selectedBatch.expires_at ? `Expires ${date(selectedBatch.expires_at)}` : 'No expiry' }}</template>
              </p>
            </div>
            <button ref="drawerCloseButton" type="button" class="motion-press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-dc-border text-dc-gray hover:border-dc-ink hover:text-dc-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-dc-pink" :aria-label="createDrawerOpen ? 'Close create batch drawer' : 'Close referral batch details'" @click="closeDrawer()">
              <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path stroke-linecap="round" d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </header>

          <div v-if="createDrawerOpen" class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6 sm:py-6">
            <form class="space-y-6" @submit.prevent="createBatch">
              <fieldset :disabled="creating" class="min-w-0 space-y-6">
                <label class="block min-w-0">
                  <span class="editorial-label">Referrer</span>
                  <input id="referral-referrer" v-model="form.referrer" class="editorial-input mt-2 block w-full min-w-0" type="text" maxlength="120" required autocomplete="off" placeholder="e.g. KwekuTech">
                </label>
                <div>
                  <span class="editorial-label">Coupon code</span>
                  <div class="relative mt-2 grid grid-cols-2 rounded-md border border-dc-border bg-dc-canvas/70 p-1" role="group" aria-label="Coupon code mode">
                    <span
                      aria-hidden="true"
                      class="referral-code-mode-thumb pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded border border-dc-ink/25 bg-dc-yellow shadow-[0_1px_0_rgba(17,17,17,0.14)]"
                      :class="form.code_mode === 'custom' ? 'translate-x-full' : 'translate-x-0'"
                    />
                    <button
                      type="button"
                      class="motion-press relative z-10 min-h-11 rounded px-2 text-center text-xs font-semibold leading-tight transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-dc-pink sm:px-3 sm:text-sm"
                      :class="form.code_mode === 'generate' ? 'text-dc-ink' : 'text-dc-gray hover:text-dc-ink'"
                      :aria-pressed="form.code_mode === 'generate'"
                      @click="form.code_mode = 'generate'"
                    >
                      Generate codes
                    </button>
                    <button
                      type="button"
                      class="motion-press relative z-10 min-h-11 rounded px-2 text-center text-xs font-semibold leading-tight transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-dc-pink sm:px-3 sm:text-sm"
                      :class="form.code_mode === 'custom' ? 'text-dc-ink' : 'text-dc-gray hover:text-dc-ink'"
                      :aria-pressed="form.code_mode === 'custom'"
                      @click="form.code_mode = 'custom'"
                    >
                      Enter custom codes
                    </button>
                  </div>
                </div>
                <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <label class="block min-w-0">
                    <span class="editorial-label">Discount (%)</span>
                    <input v-model.number="form.discount_percent" class="editorial-input mt-2 block w-full min-w-0" type="number" inputmode="numeric" min="1" max="100" step="1" required>
                  </label>
                  <label class="block min-w-0">
                    <span class="editorial-label">Seats per code</span>
                    <input v-model.number="form.seats_per_code" class="editorial-input mt-2 block w-full min-w-0" type="number" inputmode="numeric" min="1" max="100" step="1" required>
                  </label>
                  <label class="block min-w-0">
                    <span class="editorial-label">Codes in batch</span>
                    <input v-model.number="form.code_count" class="editorial-input mt-2 block w-full min-w-0" type="number" inputmode="numeric" min="1" max="500" step="1" required>
                  </label>
                </div>
                <div v-if="form.code_mode === 'custom'" class="space-y-5">
                  <div v-if="customCodeCount > 1">
                    <span class="editorial-label">Custom code distribution</span>
                    <div class="relative mt-2 grid grid-cols-2 rounded-md border border-dc-border bg-dc-canvas/70 p-1" role="group" aria-label="Custom code distribution">
                      <span
                        aria-hidden="true"
                        class="referral-code-mode-thumb pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded border border-dc-ink/25 bg-dc-yellow shadow-[0_1px_0_rgba(17,17,17,0.14)]"
                        :class="form.custom_distribution === 'unique' ? 'translate-x-full' : 'translate-x-0'"
                      />
                      <button
                        type="button"
                        class="motion-press relative z-10 min-h-11 rounded px-2 text-center text-xs font-semibold leading-tight transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-dc-pink sm:px-3 sm:text-sm"
                        :class="form.custom_distribution === 'shared' ? 'text-dc-ink' : 'text-dc-gray hover:text-dc-ink'"
                        :aria-pressed="form.custom_distribution === 'shared'"
                        @click="form.custom_distribution = 'shared'"
                      >
                        One shared code
                      </button>
                      <button
                        type="button"
                        class="motion-press relative z-10 min-h-11 rounded px-2 text-center text-xs font-semibold leading-tight transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-dc-pink sm:px-3 sm:text-sm"
                        :class="form.custom_distribution === 'unique' ? 'text-dc-ink' : 'text-dc-gray hover:text-dc-ink'"
                        :aria-pressed="form.custom_distribution === 'unique'"
                        @click="form.custom_distribution = 'unique'"
                      >
                        Unique code per slot
                      </button>
                    </div>
                  </div>
                  <div class="space-y-2">
                    <div class="flex flex-wrap items-baseline justify-between gap-2">
                      <span class="editorial-label">{{ form.custom_distribution === 'shared' || customCodeCount === 1 ? 'Custom code' : 'Custom codes' }}</span>
                      <span class="text-xs text-dc-gray">3 to 64 letters, numbers, or hyphens</span>
                    </div>
                    <div v-if="form.custom_distribution === 'shared' || customCodeCount === 1" class="space-y-1.5">
                    <input
                      id="referral-shared-custom-code"
                      v-model="form.shared_custom_code"
                      class="editorial-input block w-full min-w-0 font-mono uppercase"
                      type="text"
                      minlength="3"
                      maxlength="64"
                      required
                      autocomplete="off"
                      autocapitalize="characters"
                      spellcheck="false"
                      placeholder="e.g. SEDEM20"
                    >
                    <p class="text-xs text-dc-gray">
                      {{ customCodeCount === 1 ? 'Single-use code for one checkout.' : `One code usable up to ${customCodeCount} times across separate checkouts.` }}
                    </p>
                  </div>
                  <div v-else class="max-h-64 space-y-2 overflow-y-auto pr-1">
                    <label
                      v-for="(_, index) in customCodeCount"
                      :key="index"
                      :for="`referral-custom-code-${index + 1}`"
                      class="flex items-center gap-2.5"
                    >
                      <span class="w-14 shrink-0 font-mono text-xs font-semibold text-dc-gray">Code {{ index + 1 }}</span>
                      <input
                        :id="`referral-custom-code-${index + 1}`"
                        v-model="form.custom_codes[index]"
                        class="editorial-input block w-full min-w-0 font-mono uppercase"
                        type="text"
                        minlength="3"
                        maxlength="64"
                        required
                        autocomplete="off"
                        autocapitalize="characters"
                        spellcheck="false"
                        :placeholder="`e.g. DEVCON-${index + 1}`"
                      >
                    </label>
                    </div>
                  </div>
                </div>
                <AppDatePicker :key="`referral-expiry-${active}`" v-model="form.expires_at" label="Expiry (optional)" mode="datetime" density="field" :disabled="creating" />
              </fieldset>
              <p class="text-sm text-dc-gray">Each code covers exactly the selected number of named attendees.</p>
              <p v-if="createError" class="text-sm text-dc-pink" role="alert">{{ createError }}</p>
              <div class="flex flex-wrap items-center gap-3 pt-2">
                <button class="motion-press min-h-11 rounded-md border-2 border-dc-ink bg-dc-yellow px-4 text-sm font-semibold text-dc-ink disabled:opacity-50" :disabled="creating" type="submit">{{ creating ? 'Creating…' : 'Create referral batch' }}</button>
                <button type="button" class="min-h-11 rounded-md border border-dc-border px-4 text-sm font-semibold text-dc-gray hover:border-dc-ink hover:text-dc-ink" @click="closeDrawer()">Cancel</button>
              </div>
            </form>
          </div>

          <div v-else-if="selectedBatch" class="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
            <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dc-border bg-dc-warm/40 px-4 py-3">
              <div class="flex items-center gap-2">
                <span class="text-xs font-semibold uppercase tracking-wider text-dc-gray">Status</span>
                <span
                  class="inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase leading-none tracking-wide"
                  :class="batchStatus(selectedBatch).tone === 'paused' ? 'border-dc-pink/30 bg-dc-pink/5 text-dc-pink' : batchStatus(selectedBatch).tone === 'active' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-dc-border bg-dc-paper text-dc-gray'"
                >{{ batchStatus(selectedBatch).label }}</span>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <button type="button" class="motion-press inline-flex min-h-11 items-center gap-1.5 rounded-md border border-dc-border bg-dc-paper px-3 py-2 text-xs font-semibold text-dc-ink hover:border-dc-ink disabled:opacity-50" :disabled="togglingBatchId === selectedBatch.id" @click="toggleBatchPause(selectedBatch)">
                  <svg v-if="selectedBatch.paused" class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4" stroke-linejoin="round" /></svg>
                  <svg v-else class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" d="M9 5v14M15 5v14" /></svg>
                  <span>{{ selectedBatch.paused ? 'Resume batch' : 'Pause batch' }}</span>
                </button>
                <button type="button" class="motion-press inline-flex min-h-11 items-center gap-1.5 rounded-md border border-dc-border bg-dc-paper px-3 py-2 text-xs font-semibold text-dc-pink hover:border-dc-pink" @click="promptRemoveBatch(selectedBatch, $event)">
                  <svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
                  <span>Remove batch</span>
                </button>
              </div>
            </div>
            <p v-if="actionError" class="text-sm text-dc-pink" role="alert">{{ actionError }}</p>

            <dl class="grid grid-cols-2 gap-4 rounded-lg border border-dc-border p-4 sm:grid-cols-3">
              <div><dt class="text-xs text-dc-gray">Discount</dt><dd class="mt-1 text-lg font-semibold tabular-nums text-dc-ink">{{ selectedBatch.discount_percent }}%</dd></div>
              <div><dt class="text-xs text-dc-gray">Seats per code</dt><dd class="mt-1 text-lg font-semibold tabular-nums text-dc-ink">{{ selectedBatch.seats_per_code }}</dd></div>
              <div><dt class="text-xs text-dc-gray">{{ (selectedBatch.max_uses_per_code ?? 1) > 1 ? 'Redemptions' : 'Codes used' }}</dt><dd class="mt-1 text-lg font-semibold tabular-nums text-dc-ink">{{ selectedBatch.redeemed_codes }} of {{ batchTotalUses(selectedBatch) }}</dd></div>
              <div><dt class="text-xs text-dc-gray">Tickets issued</dt><dd class="mt-1 text-lg font-semibold tabular-nums text-dc-ink">{{ selectedBatch.tickets_issued }}</dd></div>
              <div class="col-span-2 sm:col-span-2"><dt class="text-xs text-dc-gray">Sales before refunds</dt><dd class="mt-1 text-lg font-semibold tabular-nums text-dc-ink">{{ formatTicketMoney(selectedBatch.revenue_minor) }}</dd></div>
            </dl>

            <section aria-labelledby="referral-codes-title">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <h3 id="referral-codes-title" class="text-base font-semibold text-dc-ink">{{ codes && codes.codes.length === 1 ? 'Referral code' : 'Referral codes' }}</h3>
                <AppCopyButton v-if="codes && codes.codes.length > 1" class="min-h-11 rounded-md border border-dc-border px-3 py-2 text-sm font-semibold" :state="copyState" label="Copy all codes" @click="copyCodes" />
              </div>
              <p v-if="codesLoading" class="mt-2 text-sm text-dc-gray" role="status">Loading codes…</p>
              <p v-else-if="codeError" class="mt-2 text-sm text-dc-pink" role="alert">{{ codeError }} <button type="button" class="underline" @click="showCodes(selectedBatch)">Try again</button></p>
              <ul v-else-if="unifiedCodeItems.length" class="referral-codes-scroll mt-3 max-h-96 divide-y divide-dc-border overflow-y-auto rounded-xl border border-dc-border bg-dc-paper" aria-label="Referral codes and redemptions">
                <li v-for="item in unifiedCodeItems" :key="item.code" class="px-4 py-3.5">
                  <div class="flex flex-wrap items-center justify-between gap-3">
                    <div class="flex min-w-0 flex-wrap items-center gap-2">
                      <span
                        class="select-all break-all font-mono text-sm font-semibold tracking-wide"
                        :class="item.redeemed_count >= item.max_uses ? 'line-through text-dc-gray' : 'text-dc-ink'"
                      >{{ item.code }}</span>
                      <span
                        v-if="item.max_uses > 1"
                        class="inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide"
                        :class="item.redeemed_count >= item.max_uses ? 'border-dc-border bg-dc-canvas/70 text-dc-gray' : 'border-emerald-200 bg-emerald-50 text-emerald-700'"
                      >{{ item.redeemed_count }} / {{ item.max_uses }} used</span>
                      <span
                        v-else-if="item.redeemed_count >= 1"
                        class="inline-flex items-center rounded-full border border-dc-border bg-dc-canvas/70 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-dc-gray"
                      >Redeemed</span>
                      <span
                        v-else-if="item.pending_count > 0"
                        class="inline-flex items-center rounded-full border border-dc-pink/30 bg-dc-pink/5 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-dc-pink"
                      >Pending</span>
                    </div>
                    <AppCopyButton
                      class="min-h-11 shrink-0 rounded-md border border-dc-border px-3 py-2 text-xs font-semibold text-dc-ink hover:border-dc-ink"
                      :state="singleCopyStates[item.code] ?? 'idle'"
                      label="Copy"
                      copied-label="Copied"
                      @click="copySingleCode(item.code)"
                    />
                  </div>
                  <div v-if="item.redemptions.length" class="mt-2.5 space-y-2 border-l-2 border-dc-border pl-3">
                    <div v-for="redemption in item.redemptions" :key="redemption.id" class="text-sm">
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <span class="font-medium text-dc-ink">{{ redemption.buyer_name }}</span>
                        <span class="rounded border border-dc-border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-dc-gray">{{ redemption.state.replaceAll('_', ' ') }}</span>
                      </div>
                      <p class="break-all text-xs text-dc-gray">{{ redemption.buyer_email }} · {{ formatTicketMoney(redemption.ticket_amount_minor) }} · {{ date(redemption.created_at) }}</p>
                      <ul class="mt-1 space-y-0.5 text-xs text-dc-gray">
                        <li v-for="attendee in redemption.attendees" :key="attendee.email" class="break-words">{{ attendee.name }} · {{ attendee.email }}</li>
                      </ul>
                    </div>
                  </div>
                </li>
              </ul>
            </section>
          </div>
        </aside>
      </div>
    </Transition>

    <div v-if="batchPendingRemoval" class="fixed inset-0 z-[120] flex items-center justify-center bg-dc-ink/35 p-4 backdrop-blur-[1px]" role="presentation" @click.self="cancelRemoveBatch()">
      <div ref="confirmDialogPanel" class="w-full max-w-md rounded-lg border border-dc-border bg-dc-paper p-6 shadow-2xl" role="alertdialog" aria-modal="true" aria-labelledby="remove-batch-title" aria-describedby="remove-batch-description" tabindex="-1" @keydown="handleConfirmKeydown">
        <p class="editorial-eyebrow">Confirm removal</p>
        <h3 id="remove-batch-title" class="mt-1 text-xl font-semibold text-dc-ink">Remove referral batch?</h3>
        <p id="remove-batch-description" class="mt-2 text-sm leading-6 text-dc-gray">Removing <span class="font-semibold text-dc-ink">{{ batchPendingRemoval.referrer }}</span> hides this batch from the table and stops any unused codes from working. Existing issued tickets remain valid.</p>
        <div class="mt-5 flex flex-wrap justify-end gap-3">
          <button ref="confirmCancelButton" type="button" class="min-h-11 rounded-md border border-dc-border px-4 text-sm font-semibold text-dc-ink hover:border-dc-ink disabled:opacity-50" :disabled="removing" @click="cancelRemoveBatch()">Cancel</button>
          <button type="button" class="motion-press min-h-11 rounded-md bg-dc-pink px-4 text-sm font-semibold text-white disabled:opacity-50" :disabled="removing" @click="confirmRemoveBatch()">{{ removing ? 'Removing…' : 'Remove batch' }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.referral-drawer {
  padding-top: env(safe-area-inset-top);
  padding-bottom: env(safe-area-inset-bottom);
}

.referral-codes-scroll {
  scrollbar-gutter: stable;
}

.referral-code-mode-thumb {
  transition: transform 220ms var(--motion-smooth);
  will-change: transform;
}

.referral-batch-row {
  transition: background-color 150ms cubic-bezier(0.4, 0, 0.2, 1);
}

@media (hover: hover) and (pointer: fine) {
  .referral-batch-row:hover {
    background-color: var(--dc-paper-warm, rgb(250 247 239));
  }
}

.referral-drawer-backdrop {
  background: linear-gradient(270deg, rgb(28 28 28 / 14%), rgb(28 28 28 / 8%));
  backdrop-filter: blur(2px);
}

.referral-drawer-enter-active,
.referral-drawer-leave-active {
  transition: opacity 180ms cubic-bezier(0.4, 0, 0.2, 1);
}

.referral-drawer-enter-active .referral-drawer,
.referral-drawer-leave-active .referral-drawer {
  transition: transform 250ms cubic-bezier(0.16, 1, 0.3, 1);
}

.referral-drawer-enter-from,
.referral-drawer-leave-to {
  opacity: 0;
}

.referral-drawer-enter-from .referral-drawer,
.referral-drawer-leave-to .referral-drawer {
  transform: translateX(100%);
}

@media (prefers-reduced-motion: reduce) {
  .referral-code-mode-thumb,
  .referral-batch-row,
  .referral-drawer-enter-active,
  .referral-drawer-leave-active,
  .referral-drawer-enter-active .referral-drawer,
  .referral-drawer-leave-active .referral-drawer {
    transition-duration: 0.01ms;
    transition-delay: 0ms;
  }

  .referral-drawer-enter-from .referral-drawer,
  .referral-drawer-leave-to .referral-drawer {
    transform: none;
  }
}
</style>
