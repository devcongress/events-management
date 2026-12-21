<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import AppDropdown from '@/src/components/AppDropdown.vue';
import AppDatePicker from '@/src/components/ui/AppDatePicker.vue';
import FinanceReceiptUploader from '@/src/components/finance/FinanceReceiptUploader.vue';
import { annualConferenceFinanceReceiptFileUrl } from '@/src/lib/api';
import {
  financeReceiptTypeBadge,
  formatFinanceReceiptSize,
  isFinanceReceiptImageType,
  type AnnualConferenceFinanceReceipt,
} from '@/lib/annual-conference-finance-receipts';
import {
  ANNUAL_CONFERENCE_FINANCE_CATEGORIES,
  ANNUAL_CONFERENCE_FINANCE_CATEGORY_LABELS,
  formatFinanceMoney,
  parseGhsInputToMinor,
  type AnnualConferenceFinanceCategory,
  type AnnualConferenceFinanceEntry,
  type AnnualConferenceFinanceEntryInput,
  type AnnualConferenceFinanceEntryKind,
  type AnnualConferenceFinanceExpenseStatus,
  type AnnualConferenceFinanceIncomeStatus,
} from '@/lib/annual-conference-finance';

const props = defineProps<{
  open: boolean;
  year: string;
  mode: 'create' | 'edit';
  initialKind: AnnualConferenceFinanceEntryKind;
  entry?: AnnualConferenceFinanceEntry | null;
  receipts?: AnnualConferenceFinanceReceipt[];
  canManageReceipts?: boolean;
  saving: boolean;
}>();

const emit = defineEmits<{
  close: [];
  submit: [payload: { entryId?: string; input: AnnualConferenceFinanceEntryInput }];
  'receipt-uploaded': [receipt: AnnualConferenceFinanceReceipt];
  'preview-receipt': [receipt: AnnualConferenceFinanceReceipt];
  'delete-receipt': [receipt: AnnualConferenceFinanceReceipt];
  'delete-entry': [entry: AnnualConferenceFinanceEntry];
}>();

const titleInput = ref<HTMLInputElement | null>(null);
const closeButton = ref<HTMLButtonElement | null>(null);
const errorMessage = ref('');

const form = reactive({
  kind: 'expense' as AnnualConferenceFinanceEntryKind,
  category: 'other' as AnnualConferenceFinanceCategory,
  description: '',
  amount: '',
  paidAmount: '',
  expenseStatus: 'committed' as AnnualConferenceFinanceExpenseStatus,
  incomeStatus: 'received' as AnnualConferenceFinanceIncomeStatus,
  vendor: '',
  entryDate: '',
  notes: '',
});

const categoryOptions = ANNUAL_CONFERENCE_FINANCE_CATEGORIES.map((category) => ({
  value: category,
  label: ANNUAL_CONFERENCE_FINANCE_CATEGORY_LABELS[category],
}));

const expenseStatusOptions = [
  { value: 'committed', label: 'Unpaid (Committed)' },
  { value: 'partially_paid', label: 'Partially paid' },
  { value: 'paid', label: 'Paid in full' },
  { value: 'draft', label: 'Draft / Estimate' },
  { value: 'cancelled', label: 'Cancelled' },
];

const incomeStatusOptions = [
  { value: 'received', label: 'Received' },
  { value: 'expected', label: 'Expected / Pledged' },
  { value: 'cancelled', label: 'Cancelled' },
];

function todayAccra(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Accra',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  return `${parts.find((p) => p.type === 'year')?.value ?? '2026'}-${parts.find((p) => p.type === 'month')?.value ?? '12'}-${parts.find((p) => p.type === 'day')?.value ?? '19'}`;
}

function minorToInputString(minor: number): string {
  if (!minor) return '';
  const value = minor / 100;

  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function hydrateForm() {
  errorMessage.value = '';
  if (props.mode === 'edit' && props.entry) {
    form.kind = props.entry.kind;
    form.category = props.entry.category;
    form.description = props.entry.description;
    form.amount = minorToInputString(props.entry.amount_minor);
    form.paidAmount = props.entry.kind === 'expense' ? minorToInputString(props.entry.paid_amount_minor) : '';
    form.expenseStatus = (props.entry.kind === 'expense' ? props.entry.status : 'committed') as AnnualConferenceFinanceExpenseStatus;
    form.incomeStatus = (props.entry.kind === 'income'
      ? (props.entry.status === 'partially_received' ? 'expected' : props.entry.status)
      : 'received') as AnnualConferenceFinanceIncomeStatus;
    form.vendor = props.entry.vendor ?? '';
    form.entryDate = props.entry.entry_date ?? '';
    form.notes = props.entry.notes ?? '';

    return;
  }

  form.kind = props.initialKind;
  form.category = props.initialKind === 'expense' ? 'venue' : 'other';
  form.description = '';
  form.amount = '';
  form.paidAmount = '';
  form.expenseStatus = 'committed';
  form.incomeStatus = 'received';
  form.vendor = '';
  form.entryDate = todayAccra();
  form.notes = '';
}

watch(() => [props.open, props.mode, props.initialKind, props.entry?.id] as const, ([isOpen]) => {
  if (isOpen) {
    hydrateForm();
    document.body.style.overflow = 'hidden';
    void nextTick(() => titleInput.value?.focus());
  } else {
    document.body.style.overflow = '';
  }
});

onUnmounted(() => {
  document.body.style.overflow = '';
  document.removeEventListener('keydown', handleKeydown, true);
});

function handleKeydown(event: KeyboardEvent) {
  if (!props.open) return;
  if (event.key === 'Escape' && !document.querySelector('.app-dropdown-trigger[aria-expanded="true"]')) {
    event.preventDefault();
    emit('close');
  }
}

onMounted(() => {
  document.addEventListener('keydown', handleKeydown, true);
});

const parsedBudgetMinor = computed(() => parseGhsInputToMinor(form.amount));
const parsedPaidMinor = computed(() => (form.paidAmount.trim() === '' ? 0 : parseGhsInputToMinor(form.paidAmount)));

const liveBalanceDue = computed(() => {
  if (form.kind !== 'expense' || parsedBudgetMinor.value === null || parsedPaidMinor.value === null) return null;

  return Math.max(0, parsedBudgetMinor.value - parsedPaidMinor.value);
});

function applyPaidPreset(ratio: number) {
  const budget = parsedBudgetMinor.value;

  if (budget === null || budget <= 0) return;
  const nextPaid = Math.round(budget * ratio);

  form.paidAmount = nextPaid > 0 ? minorToInputString(nextPaid) : '';
  if (ratio <= 0) form.expenseStatus = 'committed';
  else if (ratio >= 1) form.expenseStatus = 'paid';
  else form.expenseStatus = 'partially_paid';
}

function handleExpenseStatusChange(next: string | number) {
  const status = String(next) as AnnualConferenceFinanceExpenseStatus;

  form.expenseStatus = status;
  if (status === 'paid' && parsedBudgetMinor.value && (!parsedPaidMinor.value || parsedPaidMinor.value < parsedBudgetMinor.value)) {
    form.paidAmount = minorToInputString(parsedBudgetMinor.value);
  } else if (status === 'committed' || status === 'draft' || status === 'cancelled') {
    form.paidAmount = '';
  }
}

function handleSubmit() {
  errorMessage.value = '';
  const description = form.description.trim();

  if (!description) {
    errorMessage.value = form.kind === 'expense' ? 'Enter an expense item name.' : 'Enter a donor or income source.';

    return;
  }

  const amountMinor = parseGhsInputToMinor(form.amount);

  if (amountMinor === null || amountMinor <= 0) {
    errorMessage.value = form.kind === 'expense'
      ? 'Enter a valid budgeted cost in GHS.'
      : 'Enter a valid income amount in GHS.';

    return;
  }

  if (form.kind === 'expense') {
    const paidMinor = form.paidAmount.trim() === '' ? 0 : parseGhsInputToMinor(form.paidAmount);

    if (paidMinor === null || paidMinor < 0) {
      errorMessage.value = 'Enter a valid actual paid amount in GHS (or leave blank for 0).';

      return;
    }

    const derivedStatus: AnnualConferenceFinanceExpenseStatus = form.expenseStatus === 'cancelled'
      ? 'cancelled'
      : paidMinor >= amountMinor
        ? 'paid'
        : paidMinor > 0
          ? 'partially_paid'
          : form.expenseStatus === 'draft'
            ? 'draft'
            : 'committed';

    emit('submit', {
      entryId: props.mode === 'edit' ? props.entry?.id : undefined,
      input: {
        kind: 'expense',
        category: form.category,
        description,
        amount_minor: amountMinor,
        paid_amount_minor: derivedStatus === 'cancelled' ? 0 : paidMinor,
        status: derivedStatus,
        vendor: form.vendor.trim() || null,
        entry_date: form.entryDate || null,
        notes: form.notes.trim() || null,
      },
    });

    return;
  }

  emit('submit', {
    entryId: props.mode === 'edit' ? props.entry?.id : undefined,
    input: {
      kind: 'income',
      category: form.category,
      description,
      amount_minor: amountMinor,
      status: form.incomeStatus,
      vendor: form.vendor.trim() || null,
      entry_date: form.entryDate || null,
      notes: form.notes.trim() || null,
    },
  });
}
</script>

<template>
  <Teleport to="body">
    <Transition name="finance-drawer">
      <div
        v-if="open"
        class="finance-drawer-backdrop"
        @click.self="emit('close')"
      >
        <section
          class="finance-drawer-panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="finance-drawer-title"
        >
          <header class="finance-drawer-header">
            <div>
              <p class="finance-drawer-eyebrow">
                {{ mode === 'edit' ? 'Adjust record' : 'New finance record' }}
              </p>
              <h2 id="finance-drawer-title">
                {{ mode === 'edit'
                  ? (form.kind === 'expense' ? 'Edit expense' : 'Edit income')
                  : (form.kind === 'expense' ? 'Add expense' : 'Add income or donation') }}
              </h2>
            </div>
            <button
              ref="closeButton"
              type="button"
              class="finance-drawer-close"
              aria-label="Close panel"
              @click="emit('close')"
            >
              ×
            </button>
          </header>

          <form class="finance-drawer-form" @submit.prevent="handleSubmit">
            <div class="finance-drawer-body">
              <div v-if="mode === 'create'" class="finance-kind-toggle" role="group" aria-label="Record type">
                <button
                  type="button"
                  class="finance-kind-toggle__btn"
                  :class="{ 'is-active': form.kind === 'expense' }"
                  :aria-pressed="form.kind === 'expense'"
                  @click="form.kind = 'expense'"
                >
                  Expense
                </button>
                <button
                  type="button"
                  class="finance-kind-toggle__btn"
                  :class="{ 'is-active': form.kind === 'income' }"
                  :aria-pressed="form.kind === 'income'"
                  @click="form.kind = 'income'"
                >
                  Income / Donation
                </button>
              </div>

              <p v-if="errorMessage" class="finance-drawer-error" role="alert">
                {{ errorMessage }}
              </p>

              <label class="finance-field">
                <span class="editorial-label">
                  {{ form.kind === 'expense' ? 'Expense item' : 'Donor or source name' }}
                </span>
                <input
                  ref="titleInput"
                  v-model="form.description"
                  type="text"
                  class="editorial-input finance-text-input"
                  maxlength="180"
                  :placeholder="form.kind === 'expense' ? 'e.g. Stage setup, Venue, Printables' : 'e.g. Sponsor name or donor'"
                  required
                >
              </label>

              <div class="finance-field-row">
                <label class="finance-field">
                  <span class="editorial-label">
                    {{ form.kind === 'expense' ? 'Budgeted cost (GHS)' : 'Amount (GHS)' }}
                  </span>
                  <input
                    v-model="form.amount"
                    type="text"
                    inputmode="decimal"
                    class="editorial-input finance-text-input finance-tabular"
                    placeholder="0.00"
                    required
                  >
                </label>

                <label v-if="form.kind === 'expense'" class="finance-field">
                  <span class="editorial-label">Actual paid (GHS)</span>
                  <input
                    v-model="form.paidAmount"
                    type="text"
                    inputmode="decimal"
                    class="editorial-input finance-text-input finance-tabular"
                    placeholder="0.00"
                  >
                </label>
              </div>

              <div v-if="form.kind === 'expense'" class="finance-presets">
                <div class="finance-presets__row">
                  <span class="finance-presets__label">Quick fill paid:</span>
                  <button type="button" class="finance-preset-btn" :disabled="!parsedBudgetMinor" @click="applyPaidPreset(0)">0%</button>
                  <button type="button" class="finance-preset-btn" :disabled="!parsedBudgetMinor" @click="applyPaidPreset(0.5)">50%</button>
                  <button type="button" class="finance-preset-btn" :disabled="!parsedBudgetMinor" @click="applyPaidPreset(0.7)">70%</button>
                  <button type="button" class="finance-preset-btn finance-preset-btn--full" :disabled="!parsedBudgetMinor" @click="applyPaidPreset(1)">Paid 100%</button>
                </div>
                <p v-if="liveBalanceDue !== null" class="finance-presets__due finance-tabular">
                  Balance due: <strong>{{ formatFinanceMoney(liveBalanceDue) }}</strong>
                </p>
              </div>

              <div class="finance-field-row">
                <AppDropdown
                  v-model="form.category"
                  label="Category"
                  :options="categoryOptions"
                  :teleport="true"
                />

                <AppDropdown
                  v-if="form.kind === 'expense'"
                  :model-value="form.expenseStatus"
                  label="Payment status"
                  :options="expenseStatusOptions"
                  :teleport="true"
                  @update:model-value="handleExpenseStatusChange"
                />

                <AppDropdown
                  v-else
                  v-model="form.incomeStatus"
                  label="Receipt status"
                  :options="incomeStatusOptions"
                  :teleport="true"
                />
              </div>

              <div class="finance-field-row">
                <label class="finance-field">
                  <span class="editorial-label">
                    {{ form.kind === 'expense' ? 'Vendor or payee (optional)' : 'Contact or organization (optional)' }}
                  </span>
                  <input
                    v-model="form.vendor"
                    type="text"
                    class="editorial-input finance-text-input"
                    maxlength="120"
                    placeholder="Optional"
                  >
                </label>

                <AppDatePicker
                  v-model="form.entryDate"
                  label="Date"
                  density="field"
                />
              </div>

              <label class="finance-field">
                <span class="editorial-label">Notes (optional)</span>
                <textarea
                  v-model="form.notes"
                  rows="3"
                  class="editorial-input finance-textarea"
                  maxlength="500"
                  placeholder="Payment breakdown, receipt reference, or breakdown like 12 volunteers x GHS 150"
                />
              </label>

              <section v-if="mode === 'edit' && entry" class="finance-drawer-receipts">
                <div class="finance-drawer-receipts__head">
                  <span class="editorial-label">Payment receipts</span>
                  <span class="finance-drawer-receipts__count">
                    {{ (receipts ?? []).length }} {{ (receipts ?? []).length === 1 ? 'file' : 'files' }}
                  </span>
                </div>

                <ul v-if="(receipts ?? []).length > 0" class="finance-drawer-receipt-list">
                  <li
                    v-for="receipt in receipts"
                    :key="receipt.id"
                    class="finance-drawer-receipt-item"
                  >
                    <button
                      v-if="isFinanceReceiptImageType(receipt.content_type)"
                      type="button"
                      class="finance-drawer-receipt-item__link finance-drawer-receipt-item__btn"
                      @click="emit('preview-receipt', receipt)"
                    >
                      <span class="finance-drawer-receipt-item__thumb">
                        <span class="finance-drawer-receipt-item__badge">
                          {{ financeReceiptTypeBadge(receipt.content_type) }}
                        </span>
                      </span>
                      <span class="finance-drawer-receipt-item__info">
                        <strong>{{ receipt.file_name }}</strong>
                        <span>{{ formatFinanceReceiptSize(receipt.size_bytes) }} · Tap to preview</span>
                      </span>
                    </button>
                    <a
                      v-else
                      :href="annualConferenceFinanceReceiptFileUrl(year, receipt.id)"
                      class="finance-drawer-receipt-item__link"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span class="finance-drawer-receipt-item__thumb">
                        <span class="finance-drawer-receipt-item__pdf">PDF</span>
                      </span>
                      <span class="finance-drawer-receipt-item__info">
                        <strong>{{ receipt.file_name }}</strong>
                        <span>{{ formatFinanceReceiptSize(receipt.size_bytes) }}</span>
                      </span>
                    </a>
                    <button
                      v-if="canManageReceipts"
                      type="button"
                      class="finance-drawer-receipt-item__remove"
                      :aria-label="`Remove ${receipt.file_name}`"
                      @click="emit('delete-receipt', receipt)"
                    >
                      Remove
                    </button>
                  </li>
                </ul>

                <FinanceReceiptUploader
                  v-if="canManageReceipts"
                  :year="year"
                  :locked-entry-id="entry.id"
                  compact
                  @uploaded="emit('receipt-uploaded', $event)"
                />
              </section>
            </div>

            <footer class="finance-drawer-footer">
              <button
                v-if="mode === 'edit' && entry && entry.source_type === 'manual' && entry.status !== 'cancelled'"
                type="button"
                class="finance-btn finance-btn--danger"
                :disabled="saving"
                @click="emit('delete-entry', entry)"
              >
                <svg class="finance-btn-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M4.5 6h11M8 6V4.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V6m-6 0 .75 9.5a1.25 1.25 0 0 0 1.25 1.15h4a1.25 1.25 0 0 0 1.25-1.15L14 6" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
                <span>{{ entry.kind === 'expense' ? 'Remove expense' : 'Remove income' }}</span>
              </button>
              <button
                type="button"
                class="finance-btn finance-btn--secondary"
                :disabled="saving"
                @click="emit('close')"
              >
                <svg class="finance-btn-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M5.5 5.5 14.5 14.5M14.5 5.5 5.5 14.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
                </svg>
                <span>Cancel</span>
              </button>
              <button
                type="submit"
                class="finance-btn finance-btn--primary"
                :disabled="saving"
              >
                <svg class="finance-btn-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M4.5 10.5 8.25 14.25 15.5 6.25" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
                <span>{{ saving ? 'Saving…' : mode === 'edit' ? 'Save changes' : (form.kind === 'expense' ? 'Save expense' : 'Save income') }}</span>
              </button>
            </footer>
          </form>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.finance-drawer-backdrop {
  position: fixed;
  inset: 0;
  z-index: var(--layer-app-modal, 60);
  display: flex;
  justify-content: flex-end;
  background: rgb(17 17 17 / 38%);
}

.finance-drawer-panel {
  display: flex;
  width: min(520px, 100%);
  height: 100%;
  flex-direction: column;
  background: #ffffff;
  border-left: 1px solid #e0ddd4;
  box-shadow: -8px 0 28px rgb(17 17 17 / 14%);
}

.finance-drawer-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1px solid #e0ddd4;
  padding: 18px 20px;
}

.finance-drawer-eyebrow {
  margin: 0;
  color: #555555;
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.finance-drawer-header h2 {
  margin: 2px 0 0;
  color: #111111;
  font-family: 'Bricolage Grotesque Variable', system-ui, sans-serif;
  font-size: 22px;
  font-weight: 600;
}

.finance-drawer-close {
  display: grid;
  width: 44px;
  height: 44px;
  place-items: center;
  border: 1px solid #e0ddd4;
  border-radius: 6px;
  background: #faf9f5;
  color: #111111;
  font-size: 24px;
  cursor: pointer;
}

.finance-drawer-close:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: 2px;
}

.finance-drawer-form {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
}

.finance-drawer-body {
  display: grid;
  align-content: start;
  gap: 18px;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 20px;
}

.finance-kind-toggle {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  border: 1px solid #e6e2d8;
  border-radius: 8px;
  background: #f5f2e8;
  padding: 3px;
}

.finance-kind-toggle__btn {
  min-height: 40px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: #6b6860;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color 150ms cubic-bezier(0.16, 1, 0.3, 1),
    color 150ms cubic-bezier(0.16, 1, 0.3, 1),
    box-shadow 150ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.finance-kind-toggle__btn.is-active {
  background: #ffffff;
  color: #111111;
  box-shadow: 0 1px 2px rgb(17 17 17 / 8%), 0 0 0 1px rgb(216 212 200 / 75%);
}

@media (hover: hover) and (pointer: fine) {
  .finance-kind-toggle__btn:not(.is-active):hover {
    color: #111111;
  }
}

.finance-kind-toggle__btn:active {
  transform: scale(0.98);
}

.finance-drawer-error {
  margin: 0;
  border: 1px solid #f5c2c7;
  border-radius: 6px;
  background: #fff5f5;
  padding: 10px 12px;
  color: #b42318;
  font-size: 14px;
  font-weight: 600;
}

.finance-field {
  display: block;
  min-width: 0;
}

.finance-text-input {
  min-height: 50px;
}

.finance-field-row {
  display: grid;
  align-items: end;
  gap: 12px;
}

.finance-field-row :deep(.app-form-control) {
  min-height: 50px;
  border-width: 1px;
}

@media (min-width: 520px) {
  .finance-field-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.finance-presets {
  display: grid;
  gap: 8px;
  border: 1px solid #ece8df;
  border-radius: 8px;
  background: #faf9f5;
  padding: 10px 12px;
}

.finance-presets__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.finance-presets__label {
  color: #555555;
  font-size: 12px;
  font-weight: 600;
}

.finance-preset-btn {
  min-height: 36px;
  border: 1px solid #d8d4c8;
  border-radius: 6px;
  background: #ffffff;
  padding: 0 10px;
  color: #111111;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 140ms cubic-bezier(0.16, 1, 0.3, 1), transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.finance-preset-btn--full {
  background: #fefce8;
  border-color: #dfd686;
}

.finance-preset-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.finance-preset-btn:active:not(:disabled) {
  transform: scale(0.97);
}

.finance-presets__due {
  margin: 0;
  color: #555555;
  font-size: 13px;
}

.finance-presets__due strong {
  color: #111111;
}

.finance-drawer-footer {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  border-top: 1px solid #e0ddd4;
  background: #faf9f5;
  padding: 14px 20px;
  padding-bottom: max(14px, env(safe-area-inset-bottom));
}

.finance-btn {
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
    background-color 150ms cubic-bezier(0.16, 1, 0.3, 1),
    border-color 150ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.finance-btn-icon {
  width: 16px;
  height: 16px;
  flex: none;
}

.finance-btn:active:not(:disabled) {
  transform: scale(0.97);
}

.finance-btn:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: 2px;
}

.finance-btn--secondary {
  border: 1px solid #d8d4c8;
  background: #ffffff;
  color: #111111;
}

.finance-btn--primary {
  border: 0;
  background: #e8117f;
  color: #ffffff;
}

@media (hover: hover) and (pointer: fine) {
  .finance-btn--secondary:hover:not(:disabled) {
    border-color: #e8117f;
    background: #fdf2f8;
    color: #111111;
  }

  .finance-btn--primary:hover:not(:disabled) {
    background: #c80e6d;
  }
}

.finance-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.finance-tabular {
  font-variant-numeric: tabular-nums;
}

.finance-drawer-enter-active,
.finance-drawer-leave-active {
  transition: opacity 200ms cubic-bezier(0.16, 1, 0.3, 1);
}

.finance-drawer-enter-active .finance-drawer-panel,
.finance-drawer-leave-active .finance-drawer-panel {
  transition: transform 220ms cubic-bezier(0.16, 1, 0.3, 1);
}

.finance-drawer-enter-from,
.finance-drawer-leave-to {
  opacity: 0;
}

.finance-drawer-enter-from .finance-drawer-panel,
.finance-drawer-leave-to .finance-drawer-panel {
  transform: translateX(100%);
}

@media (max-width: 767px) {
  .finance-drawer-backdrop {
    align-items: flex-end;
    justify-content: center;
  }

  .finance-drawer-panel {
    width: 100%;
    height: auto;
    max-height: min(92dvh, 760px);
    border-left: 0;
    border-top: 1px solid #e0ddd4;
    border-radius: 14px 14px 0 0;
  }

  .finance-drawer-enter-from .finance-drawer-panel,
  .finance-drawer-leave-to .finance-drawer-panel {
    transform: translateY(100%);
  }

  .finance-drawer-footer {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }

  .finance-btn--danger {
    grid-column: 1 / -1;
    margin-right: 0;
  }
}

.finance-btn--danger {
  margin-right: auto;
  border: 1px solid #fecaca;
  background: #fef2f2;
  color: #b42318;
}

@media (hover: hover) and (pointer: fine) {
  .finance-btn--danger:not(:disabled):hover {
    border-color: #f87171;
    background: #fee2e2;
  }
}

.finance-drawer-receipts {
  display: grid;
  gap: 10px;
  border-top: 1px solid #efece3;
  padding-top: 16px;
}

.finance-drawer-receipts__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.finance-drawer-receipts__count {
  color: #6b6860;
  font-size: 12px;
  font-weight: 600;
}

.finance-drawer-receipt-list {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.finance-drawer-receipt-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  border: 1px solid #e6e2d8;
  border-radius: 6px;
  background: #faf9f5;
  padding: 8px 10px;
}

.finance-drawer-receipt-item__link {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
  color: inherit;
  text-decoration: none;
}

.finance-drawer-receipt-item__btn {
  border: 0;
  background: transparent;
  padding: 0;
  text-align: left;
  cursor: pointer;
}

.finance-drawer-receipt-item__thumb {
  display: grid;
  width: 36px;
  height: 36px;
  place-items: center;
  border: 1px solid #e0ddd4;
  border-radius: 5px;
  background: #ffffff;
  overflow: hidden;
  flex: none;
}

.finance-drawer-receipt-item__badge {
  color: #3f3d38;
  font-family: 'IBM Plex Mono', ui-monospace, monospace;
  font-size: 10px;
  font-weight: 700;
}

.finance-drawer-receipt-item__pdf {
  color: #b42318;
  font-family: 'IBM Plex Mono', ui-monospace, monospace;
  font-size: 10px;
  font-weight: 700;
}

.finance-drawer-receipt-item__info {
  display: grid;
  min-width: 0;
}

.finance-drawer-receipt-item__info strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #111111;
  font-size: 13px;
  font-weight: 600;
}

.finance-drawer-receipt-item__info span {
  color: #6b6860;
  font-size: 12px;
}

.finance-drawer-receipt-item__remove {
  min-height: 36px;
  border: 1px solid #e0ddd4;
  border-radius: 6px;
  background: #ffffff;
  padding: 0 10px;
  color: #b42318;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  flex: none;
}

.finance-drawer-receipt-item__remove:focus-visible,
.finance-drawer-receipt-item__link:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .finance-drawer-enter-active,
  .finance-drawer-leave-active,
  .finance-drawer-enter-active .finance-drawer-panel,
  .finance-drawer-leave-active .finance-drawer-panel,
  .finance-kind-toggle__btn,
  .finance-preset-btn,
  .finance-btn {
    transition: none;
  }
}
</style>
