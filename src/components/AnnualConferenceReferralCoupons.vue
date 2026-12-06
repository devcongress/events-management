<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { referralBatchCodes, referralBatchList, referralBatchReport, type ReferralBatchCodes, type ReferralBatchList, type ReferralBatchReport } from '@/lib/conference-referral-batches';
import { formatTicketMoney } from '@/lib/annual-conference-ticketing';
import AppPagination from '@/src/components/AppPagination.vue';
import AppCopyButton from '@/src/components/ui/AppCopyButton.vue';
import AppDatePicker from '@/src/components/ui/AppDatePicker.vue';
import { fetchJson } from '@/src/lib/api';
import { copyTextToClipboard } from '@/src/lib/clipboard';

const props = defineProps<{ active: boolean }>();
const endpoint = '/api/annual-conference/2026/ticketing/referral-coupons';
const pageSize = 10;
const form = reactive({ referrer: '', discount_percent: 100, seats_per_code: 1, code_count: 1, expires_at: '' });
const page = ref(1);
const activityPage = ref(1);
const batches = ref<ReferralBatchList | null>(null);
const activity = ref<ReferralBatchReport | null>(null);
const selectedBatch = ref<ReferralBatchList['batches'][number] | null>(null);
const codes = ref<ReferralBatchCodes | null>(null);
const codesReferrer = ref('');
const loading = ref(false);
const activityLoading = ref(false);
const codesLoading = ref(false);
const creating = ref(false);
const error = ref('');
const activityError = ref('');
const codeError = ref('');
const feedback = ref('');
const copyState = ref<'idle' | 'copying' | 'copied'>('idle');
const batchPageCount = computed(() => Math.max(1, Math.ceil((batches.value?.total ?? 0) / pageSize)));
const activityPageCount = computed(() => Math.max(1, Math.ceil((activity.value?.total ?? 0) / pageSize)));
let listOperation = 0;
let activityOperation = 0;
let codesOperation = 0;
let requestFingerprint = '';
let requestKey = '';
let copyTimer: ReturnType<typeof setTimeout> | undefined;
let mounted = true;

function clearPrivateDetails() {
  activityOperation += 1;
  codesOperation += 1;
  selectedBatch.value = null;
  activity.value = null;
  codes.value = null;
  codesReferrer.value = '';
  activityLoading.value = false;
  codesLoading.value = false;
  activityError.value = '';
  codeError.value = '';
  copyState.value = 'idle';
  if (copyTimer) clearTimeout(copyTimer);
}

async function loadBatches() {
  if (!props.active) return;
  const operation = ++listOperation;

  loading.value = true;
  error.value = '';
  try {
    const result = referralBatchList.parse(await fetchJson<unknown>(`${endpoint}?page=${page.value}`, { credentials: 'include', cache: 'no-store' }));

    if (operation === listOperation && props.active) batches.value = result;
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
    const result = referralBatchReport.parse(await fetchJson<unknown>(`${endpoint}/${batch.id}/redemptions?page=${activityPage.value}`, { credentials: 'include', cache: 'no-store' }));

    if (operation === activityOperation && props.active) activity.value = result;
  } catch (failure) {
    if (operation === activityOperation && props.active) activityError.value = failure instanceof Error ? failure.message : 'Activity could not be loaded.';
  } finally {
    if (operation === activityOperation) activityLoading.value = false;
  }
}

async function selectBatch(batch: ReferralBatchList['batches'][number]) {
  clearPrivateDetails();
  selectedBatch.value = batch;
  const pageChanged = activityPage.value !== 1;

  activityPage.value = 1;
  if (!pageChanged) await loadActivity();
}

async function showCodes(batch: ReferralBatchList['batches'][number]) {
  const operation = ++codesOperation;

  codes.value = null;
  codesReferrer.value = '';
  codesLoading.value = true;
  codeError.value = '';
  try {
    const result = referralBatchCodes.parse(await fetchJson<unknown>(`${endpoint}/${batch.id}/codes`, { credentials: 'include', cache: 'no-store' }));

    if (operation === codesOperation && props.active) {
      codes.value = result;
      codesReferrer.value = batch.referrer;
    }
  } catch (failure) {
    if (operation === codesOperation && props.active) codeError.value = failure instanceof Error ? failure.message : 'Codes could not be loaded.';
  } finally {
    if (operation === codesOperation) codesLoading.value = false;
  }
}

async function createBatch() {
  if (creating.value || !props.active) return;
  const expiry = form.expires_at ? new Date(form.expires_at) : null;

  if (!form.referrer.trim() || !Number.isInteger(form.discount_percent) || form.discount_percent < 1 || form.discount_percent > 100
    || !Number.isInteger(form.seats_per_code) || form.seats_per_code < 1 || form.seats_per_code > 100
    || !Number.isInteger(form.code_count) || form.code_count < 1 || form.code_count > 500
    || (expiry && (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now()))) {
    error.value = 'Check the referrer, numbers and future expiry before creating the batch.';

    return;
  }
  const input = {
    referrer: form.referrer.trim(), discount_percent: form.discount_percent,
    seats_per_code: form.seats_per_code, code_count: form.code_count,
    expires_at: expiry?.toISOString() ?? null,
  };
  const fingerprint = JSON.stringify(input);

  if (fingerprint !== requestFingerprint) {
    requestFingerprint = fingerprint;
    requestKey = crypto.randomUUID();
  }
  creating.value = true;
  error.value = '';
  feedback.value = '';
  try {
    const result = referralBatchCodes.parse(await fetchJson<unknown>(endpoint, {
      method: 'POST', credentials: 'include', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...input, request_key: requestKey }),
    }));

    if (mounted && props.active) {
      const changedPage = page.value !== 1;

      if (changedPage) {
        page.value = 1;
        await nextTick();
      }
      if (!mounted || !props.active) return;
      clearPrivateDetails();
      codes.value = result;
      codesReferrer.value = input.referrer;
      feedback.value = 'Batch created. Copy the codes below or retrieve them from the batch later.';
      requestFingerprint = '';
      requestKey = '';
      if (!changedPage) await loadBatches();
    }
  } catch (failure) {
    if (mounted && props.active) error.value = failure instanceof Error ? failure.message : 'Creation could not be confirmed. Retry with the same details.';
  } finally {
    creating.value = false;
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

function selectCodes(event: FocusEvent) {
  if (event.target instanceof HTMLTextAreaElement) event.target.select();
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
    clearPrivateDetails();
  }
}, { immediate: true, flush: 'sync' });
watch(page, () => {
  clearPrivateDetails();
  void loadBatches();
});
watch(activityPage, () => void loadActivity());
onBeforeUnmount(() => {
  mounted = false;
  listOperation += 1;
  clearPrivateDetails();
});
</script>

<template>
  <section class="rounded-lg border border-dc-border bg-dc-paper" aria-labelledby="referral-title">
    <header class="border-b border-dc-border px-5 py-5">
      <p class="editorial-eyebrow">Live checkout · Owner only</p>
      <h2 id="referral-title" class="mt-1 text-xl font-semibold text-dc-ink">Referral coupons</h2>
      <p class="mt-1 text-sm leading-6 text-dc-gray">Create unique codes for a referrer and follow their ticket activity.</p>
    </header>

    <form class="space-y-4 border-b border-dc-border p-5" @submit.prevent="createBatch">
      <h3 class="text-base font-semibold">Create a batch</h3>
      <fieldset :disabled="creating" class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <label class="sm:col-span-2">
          <span class="editorial-label">Referrer</span>
          <input v-model="form.referrer" class="editorial-input mt-2 block" type="text" maxlength="120" required autocomplete="off">
        </label>
        <label>
          <span class="editorial-label">Discount (%)</span>
          <input v-model.number="form.discount_percent" class="editorial-input mt-2 block" type="number" min="1" max="100" step="1" required>
        </label>
        <label>
          <span class="editorial-label">Seats per code</span>
          <input v-model.number="form.seats_per_code" class="editorial-input mt-2 block" type="number" min="1" max="100" step="1" required>
        </label>
        <label>
          <span class="editorial-label">Codes in batch</span>
          <input v-model.number="form.code_count" class="editorial-input mt-2 block" type="number" min="1" max="500" step="1" required>
        </label>
        <AppDatePicker :key="`referral-expiry-${active}`" v-model="form.expires_at" label="Expiry (optional)" mode="datetime" density="field" :disabled="creating" />
      </fieldset>
      <p class="text-sm text-dc-gray">Each code covers exactly the selected number of named attendees.</p>
      <button class="motion-press min-h-11 rounded-md border-2 border-dc-ink bg-dc-yellow px-4 text-sm font-semibold disabled:opacity-50" :disabled="creating" type="submit">{{ creating ? 'Creating…' : 'Create referral batch' }}</button>
      <p v-if="error" class="text-sm text-dc-pink" role="alert">{{ error }}</p>
      <p v-if="feedback" class="text-sm text-dc-gray" role="status">{{ feedback }}</p>
    </form>

    <div v-if="codes || codesLoading || codeError" class="border-b border-dc-border p-5" aria-live="polite">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h3 class="font-semibold">Referral codes<template v-if="codesReferrer"> · {{ codesReferrer }}</template></h3>
        <button v-if="codes" type="button" class="min-h-11 text-sm font-semibold underline" @click="codes = null">Hide codes</button>
      </div>
      <p v-if="codesLoading" class="mt-2 text-sm text-dc-gray">Loading codes…</p>
      <p v-if="codeError" class="mt-2 text-sm text-dc-pink" role="alert">{{ codeError }}</p>
      <template v-if="codes">
        <AppCopyButton class="mt-3 rounded-md border border-dc-border px-3 py-2 text-sm font-semibold" :state="copyState" label="Copy all codes" @click="copyCodes" />
        <textarea class="editorial-input mt-3 block min-h-32 w-full font-mono text-sm" readonly aria-label="Referral codes" :value="codes.codes.join('\n')" @focus="selectCodes" />
      </template>
    </div>

    <div class="p-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h3 class="text-base font-semibold">Batches</h3>
        <button type="button" class="min-h-11 text-sm font-semibold underline" :disabled="loading" @click="loadBatches">Refresh</button>
      </div>
      <p v-if="loading && !batches" class="mt-3 text-sm text-dc-gray" role="status">Loading referral batches…</p>
      <p v-else-if="!loading && !batches && !error" class="mt-3 text-sm text-dc-gray">No batches available.</p>
      <p v-else-if="batches && !batches.batches.length" class="mt-3 text-sm text-dc-gray">No referral batches yet.</p>
      <div v-if="batches?.batches.length" class="mt-3 divide-y divide-dc-border border-y border-dc-border">
        <article v-for="batch in batches.batches" :key="batch.id" class="flex flex-wrap justify-between gap-3 py-4">
          <div class="min-w-0">
            <h4 class="break-words font-semibold">{{ batch.referrer }}</h4>
            <p class="text-sm text-dc-gray">{{ batch.discount_percent }}% off · {{ batch.seats_per_code }} seats per code · {{ batch.code_count }} codes</p>
            <p class="text-sm text-dc-gray">{{ batch.redeemed_codes }} redeemed · {{ batch.tickets_issued }} tickets · {{ formatTicketMoney(batch.revenue_minor) }} ticket sales before refunds</p>
            <p class="text-sm text-dc-gray">Created {{ date(batch.created_at) }} · {{ batch.expires_at ? `Expires ${date(batch.expires_at)}` : 'No expiry' }}</p>
          </div>
          <div class="flex flex-wrap items-start gap-3">
            <button type="button" class="min-h-11 text-sm font-semibold underline" :aria-pressed="selectedBatch?.id === batch.id" @click="selectBatch(batch)">View activity</button>
            <button type="button" class="min-h-11 text-sm font-semibold underline" :disabled="codesLoading" @click="showCodes(batch)">Show codes</button>
          </div>
        </article>
      </div>
      <AppPagination v-model:page="page" :page-count="batchPageCount" :total="batches?.total ?? 0" :range-start="(page - 1) * pageSize + 1" :range-end="Math.min(page * pageSize, batches?.total ?? 0)" :disabled="loading" item-label="batches" aria-label="Referral batch pagination" />
    </div>

    <section v-if="selectedBatch" class="border-t border-dc-border p-5" aria-labelledby="referral-activity-title">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h3 id="referral-activity-title" class="font-semibold">Activity · {{ selectedBatch.referrer }}</h3>
        <button type="button" class="min-h-11 text-sm font-semibold underline" @click="clearPrivateDetails">Close activity</button>
      </div>
      <p v-if="activityLoading" class="mt-3 text-sm text-dc-gray" role="status">Loading activity…</p>
      <p v-else-if="activityError" class="mt-3 text-sm text-dc-pink" role="alert">{{ activityError }} <button type="button" class="underline" @click="loadActivity">Try again</button></p>
      <p v-else-if="activity && !activity.redemptions.length" class="mt-3 text-sm text-dc-gray">No activity yet.</p>
      <div v-if="activity?.redemptions.length" class="mt-3 divide-y divide-dc-border border-y border-dc-border">
        <article v-for="redemption in activity.redemptions" :key="redemption.id" class="py-4">
          <div class="flex flex-wrap justify-between gap-2">
            <h4 class="font-semibold">{{ redemption.buyer_name }} · {{ redemption.code_hint }}</h4>
            <span class="text-sm font-semibold">{{ redemption.state.replaceAll('_', ' ') }}</span>
          </div>
          <p class="break-all text-sm text-dc-gray">{{ redemption.buyer_email }} · Ticket subtotal {{ formatTicketMoney(redemption.ticket_amount_minor) }} · {{ date(redemption.created_at) }}</p>
          <p class="mt-2 text-sm font-semibold">Attendees</p>
          <ul class="text-sm text-dc-gray">
            <li v-for="attendee in redemption.attendees" :key="attendee.email" class="break-words">{{ attendee.name }} · {{ attendee.email }}</li>
          </ul>
        </article>
      </div>
      <AppPagination v-model:page="activityPage" :page-count="activityPageCount" :total="activity?.total ?? 0" :range-start="(activityPage - 1) * pageSize + 1" :range-end="Math.min(activityPage * pageSize, activity?.total ?? 0)" :disabled="activityLoading" item-label="redemptions" aria-label="Referral activity pagination" />
    </section>
  </section>
</template>
