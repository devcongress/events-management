<script setup lang="ts">
import { computed } from 'vue';
import {
  formatFinanceMoney,
  type AnnualConferenceFinanceSummary,
} from '@/lib/annual-conference-finance';

const props = defineProps<{
  summary: AnnualConferenceFinanceSummary;
}>();

const RADIUS = 88;
const ARC_LENGTH = Math.PI * RADIUS;

const paidRatio = computed(() => {
  if (props.summary.total_budgeted_cost_minor <= 0) return 0;

  return Math.min(1, props.summary.total_actual_paid_minor / props.summary.total_budgeted_cost_minor);
});

const dashOffset = computed(() => ARC_LENGTH * (1 - paidRatio.value));
</script>

<template>
  <section class="finance-gauge-card">
    <header class="finance-gauge-card__header">
      <div>
        <p class="finance-gauge-card__eyebrow">Budget vs actual paid</p>
        <h2 class="finance-gauge-card__title">Expense settlement</h2>
      </div>
      <span class="finance-gauge-card__badge finance-tabular">
        {{ summary.expense_paid_percent }}% paid
      </span>
    </header>

    <div class="finance-gauge-arc">
      <svg viewBox="0 0 220 124" class="finance-gauge-svg" role="img" :aria-label="`${summary.expense_paid_percent}% of budgeted expenses paid`">
        <path
          d="M 22 110 A 88 88 0 0 1 198 110"
          fill="none"
          stroke="#EFECE3"
          stroke-width="14"
          stroke-linecap="round"
        />
        <path
          d="M 22 110 A 88 88 0 0 1 198 110"
          fill="none"
          stroke="#E8117F"
          stroke-width="14"
          stroke-linecap="round"
          :stroke-dasharray="ARC_LENGTH"
          :stroke-dashoffset="dashOffset"
          class="finance-gauge-fill"
        />
      </svg>

      <div class="finance-gauge-center">
        <strong class="finance-tabular">{{ formatFinanceMoney(summary.total_actual_paid_minor) }}</strong>
        <span class="finance-tabular">of {{ formatFinanceMoney(summary.total_budgeted_cost_minor) }} budgeted</span>
      </div>
    </div>

    <div class="finance-gauge-splits">
      <div class="finance-gauge-split">
        <span class="finance-gauge-split__label">Paid so far</span>
        <strong class="finance-tabular">{{ formatFinanceMoney(summary.total_actual_paid_minor) }}</strong>
        <span class="finance-gauge-split__pill finance-gauge-split__pill--done">
          {{ summary.paid_expense_count }} full · {{ summary.partial_expense_count }} partial
        </span>
      </div>
      <div class="finance-gauge-split">
        <span class="finance-gauge-split__label">Balance due</span>
        <strong class="finance-tabular">{{ formatFinanceMoney(summary.total_unpaid_expense_minor) }}</strong>
        <span class="finance-gauge-split__pill finance-gauge-split__pill--due">
          {{ summary.unpaid_expense_count }} unpaid
        </span>
      </div>
    </div>
  </section>
</template>

<style scoped>
.finance-gauge-card {
  border: 1px solid #e0ddd4;
  border-radius: 8px;
  background: #ffffff;
  padding: 20px;
}

.finance-gauge-card__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.finance-gauge-card__eyebrow {
  margin: 0;
  color: #555555;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.02em;
  text-transform: uppercase;
}

.finance-gauge-card__title {
  margin: 2px 0 0;
  color: #111111;
  font-family: 'Bricolage Grotesque Variable', system-ui, sans-serif;
  font-size: 19px;
  font-weight: 600;
}

.finance-gauge-card__badge {
  border-radius: 999px;
  background: #fdf2f8;
  border: 1px solid #f5c2dc;
  padding: 4px 10px;
  color: #b10d62;
  font-size: 12px;
  font-weight: 600;
}

.finance-gauge-arc {
  position: relative;
  display: grid;
  justify-items: center;
  margin: 14px 0 18px;
}

.finance-gauge-svg {
  width: min(260px, 100%);
  height: auto;
}

.finance-gauge-fill {
  transition: stroke-dashoffset 260ms cubic-bezier(0.16, 1, 0.3, 1);
}

.finance-gauge-center {
  position: absolute;
  bottom: 4px;
  display: grid;
  justify-items: center;
  text-align: center;
}

.finance-gauge-center strong {
  color: #111111;
  font-family: 'Bricolage Grotesque Variable', system-ui, sans-serif;
  font-size: 22px;
  font-weight: 600;
  line-height: 1.1;
}

.finance-gauge-center span {
  margin-top: 2px;
  color: #555555;
  font-size: 12px;
}

.finance-gauge-splits {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.finance-gauge-split {
  display: grid;
  gap: 4px;
  border: 1px solid #efece3;
  border-radius: 8px;
  background: #faf9f5;
  padding: 12px;
}

.finance-gauge-split__label {
  color: #555555;
  font-size: 12px;
  font-weight: 600;
}

.finance-gauge-split strong {
  color: #111111;
  font-size: 16px;
  font-weight: 700;
}

.finance-gauge-split__pill {
  justify-self: start;
  border-radius: 999px;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 700;
}

.finance-gauge-split__pill--done {
  background: #eefaf0;
  color: #166534;
}

.finance-gauge-split__pill--due {
  background: #fef3c7;
  color: #92400e;
}

.finance-tabular {
  font-variant-numeric: tabular-nums;
}

@media (prefers-reduced-motion: reduce) {
  .finance-gauge-fill {
    transition: none;
  }
}
</style>
