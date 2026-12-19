<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  formatFinanceMoney,
  type AnnualConferenceFinanceCategory,
  type AnnualConferenceFinanceSummary,
} from '@/lib/annual-conference-finance';

const props = withDefaults(defineProps<{
  summary: AnnualConferenceFinanceSummary;
  includePaystack?: boolean;
}>(), {
  includePaystack: false,
});

const emit = defineEmits<{
  'select-category': [category: AnnualConferenceFinanceCategory];
}>();

const view = ref<'expenses' | 'income'>('expenses');

const PALETTE = ['#E8117F', '#0F766E', '#C69214', '#15803D', '#D86BA1', '#8D8576'];

const expenseRows = computed(() => props.summary.categories.slice(0, 6).map((item, idx) => ({
  key: item.category,
  label: item.label,
  amount_minor: item.budgeted_cost_minor,
  paid_minor: item.actual_paid_minor,
  paid_percent: item.paid_percent,
  share_percent: item.share_percent,
  color: PALETTE[idx % PALETTE.length],
})));

const incomeRows = computed(() => {
  const total = Math.max(1, props.summary.total_income_received_minor);
  const rows = [
    {
      key: 'manual',
      label: 'Donations & sponsors',
      amount_minor: props.summary.manual_income_received_minor,
      share_percent: props.summary.manual_income_received_minor > 0
        ? Math.round((props.summary.manual_income_received_minor / total) * 100)
        : 0,
      color: '#0F766E',
      meta: `${props.summary.active_manual_income_count} entries`,
      excluded: false,
    },
    {
      key: 'tickets',
      label: 'Live Paystack tickets',
      amount_minor: props.summary.live_ticket_revenue_minor,
      share_percent: props.includePaystack && props.summary.live_ticket_revenue_minor > 0
        ? Math.round((props.summary.live_ticket_revenue_minor / total) * 100)
        : 0,
      color: '#E8117F',
      meta: props.includePaystack
        ? `${props.summary.live_tickets_sold_count} tickets · included in totals`
        : `${props.summary.live_tickets_sold_count} tickets · excluded from totals`,
      excluded: !props.includePaystack,
    },
  ];

  if (props.summary.manual_income_expected_minor > 0) {
    rows.push({
      key: 'pledged',
      label: 'Expected pledges (not yet received)',
      amount_minor: props.summary.manual_income_expected_minor,
      share_percent: 0,
      color: '#C69214',
      meta: 'Pending',
      excluded: false,
    });
  }

  return rows;
});

const segments = computed(() => {
  if (view.value === 'income') {
    const total = props.summary.total_income_received_minor;

    if (total <= 0) return [];

    return [
      { key: 'manual', width: (props.summary.manual_income_received_minor / total) * 100, color: '#0F766E' },
      ...(props.includePaystack
        ? [{ key: 'tickets', width: (props.summary.live_ticket_revenue_minor / total) * 100, color: '#E8117F' }]
        : []),
    ].filter((seg) => seg.width > 0);
  }

  const total = props.summary.total_budgeted_cost_minor;

  if (total <= 0) return [];

  return expenseRows.value.map((row) => ({
    key: row.key,
    width: (row.amount_minor / total) * 100,
    color: row.color,
  })).filter((seg) => seg.width > 0);
});
</script>

<template>
  <section class="finance-panel">
    <header class="finance-panel__header">
      <div>
        <p class="finance-panel__eyebrow">Breakdown</p>
        <strong class="finance-panel__total finance-tabular">
          {{ view === 'expenses'
            ? formatFinanceMoney(summary.total_budgeted_cost_minor)
            : formatFinanceMoney(summary.total_income_received_minor) }}
        </strong>
      </div>
      <div class="finance-segmented" role="group" aria-label="Breakdown mode">
        <button
          type="button"
          class="finance-segmented__btn"
          :class="{ 'is-active': view === 'expenses' }"
          :aria-pressed="view === 'expenses'"
          @click="view = 'expenses'"
        >
          Spend
        </button>
        <button
          type="button"
          class="finance-segmented__btn"
          :class="{ 'is-active': view === 'income' }"
          :aria-pressed="view === 'income'"
          @click="view = 'income'"
        >
          Funding
        </button>
      </div>
    </header>

    <div class="finance-segbar" aria-hidden="true">
      <span
        v-for="seg in segments"
        :key="seg.key"
        class="finance-segbar__slice"
        :style="{ width: `${Math.max(seg.width, 2)}%`, backgroundColor: seg.color }"
      />
    </div>

    <ul v-if="view === 'expenses'" class="finance-breakdown-list">
      <li v-for="row in expenseRows" :key="row.key">
        <button
          type="button"
          class="finance-breakdown-item"
          @click="emit('select-category', row.key)"
        >
          <span class="finance-breakdown-item__top">
            <span class="finance-breakdown-item__label">
              <span class="finance-dot" :style="{ backgroundColor: row.color }" aria-hidden="true" />
              {{ row.label }}
            </span>
            <span class="finance-breakdown-item__amount finance-tabular">
              <strong>{{ formatFinanceMoney(row.amount_minor) }}</strong>
              <small>{{ row.share_percent }}%</small>
            </span>
          </span>
          <span class="finance-breakdown-item__bar">
            <span
              class="finance-breakdown-item__fill"
              :style="{ width: `${row.paid_percent}%`, backgroundColor: row.color }"
            />
          </span>
          <span class="finance-breakdown-item__sub finance-tabular">
            Paid {{ formatFinanceMoney(row.paid_minor) }} · {{ row.paid_percent }}% settled
          </span>
        </button>
      </li>
      <li v-if="expenseRows.length === 0" class="finance-breakdown-empty">
        No expense categories yet.
      </li>
    </ul>

    <ul v-else class="finance-breakdown-list">
      <li
        v-for="row in incomeRows"
        :key="row.key"
        class="finance-breakdown-static"
        :class="{ 'is-excluded': row.excluded }"
      >
        <div class="finance-breakdown-item__top">
          <span class="finance-breakdown-item__label">
            <span class="finance-dot" :style="{ backgroundColor: row.color }" aria-hidden="true" />
            {{ row.label }}
          </span>
          <span class="finance-breakdown-item__amount finance-tabular">
            <strong>{{ formatFinanceMoney(row.amount_minor) }}</strong>
            <small v-if="row.share_percent > 0">{{ row.share_percent }}%</small>
          </span>
        </div>
        <span class="finance-breakdown-item__sub">{{ row.meta }}</span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.finance-panel {
  border: 1px solid #e0ddd4;
  border-radius: 8px;
  background: #ffffff;
  padding: 20px;
}

.finance-panel__header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.finance-panel__eyebrow {
  margin: 0;
  color: #555555;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.02em;
  text-transform: uppercase;
}

.finance-panel__total {
  display: block;
  margin-top: 4px;
  color: #111111;
  font-family: 'Bricolage Grotesque Variable', system-ui, sans-serif;
  font-size: 24px;
  font-weight: 600;
  line-height: 1.15;
}

.finance-segmented {
  display: inline-flex;
  align-items: center;
  border: 1px solid #e6e2d8;
  border-radius: 7px;
  background: #f5f2e8;
  padding: 2px;
  gap: 2px;
}

.finance-segmented__btn {
  min-height: 32px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  padding: 0 11px;
  color: #6b6860;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color 150ms cubic-bezier(0.16, 1, 0.3, 1),
    color 150ms cubic-bezier(0.16, 1, 0.3, 1),
    box-shadow 150ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.finance-segmented__btn.is-active {
  background: #ffffff;
  color: #111111;
  box-shadow: 0 1px 2px rgb(17 17 17 / 8%), 0 0 0 1px rgb(216 212 200 / 75%);
}

@media (hover: hover) and (pointer: fine) {
  .finance-segmented__btn:not(.is-active):hover {
    color: #111111;
  }
}

@media (pointer: coarse) {
  .finance-segmented__btn {
    min-height: 36px;
  }
}

.finance-segmented__btn:active {
  transform: scale(0.97);
}

.finance-segmented__btn:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: 2px;
}

.finance-segbar {
  display: flex;
  height: 10px;
  gap: 3px;
  margin: 16px 0;
  border-radius: 999px;
  background: #f0ece2;
  overflow: hidden;
}

.finance-segbar__slice {
  height: 100%;
  border-radius: 999px;
}

.finance-breakdown-list {
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.finance-breakdown-item,
.finance-breakdown-static {
  display: grid;
  width: 100%;
  gap: 6px;
  border: 1px solid #efece3;
  border-radius: 6px;
  background: #faf9f5;
  padding: 10px 12px;
  text-align: left;
}

.finance-breakdown-static.is-excluded {
  border-style: dashed;
  background: #ffffff;
  opacity: 0.72;
}

.finance-breakdown-item {
  cursor: pointer;
  transition: background-color 150ms cubic-bezier(0.16, 1, 0.3, 1), border-color 150ms cubic-bezier(0.16, 1, 0.3, 1), transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

@media (hover: hover) and (pointer: fine) {
  .finance-breakdown-item:hover {
    background: #fefce8;
    border-color: #d6d2c6;
  }
}

.finance-breakdown-item:active {
  transform: scale(0.99);
}

.finance-breakdown-item:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: 2px;
}

.finance-breakdown-item__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.finance-breakdown-item__label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: #111111;
  font-size: 14px;
  font-weight: 600;
}

.finance-dot {
  width: 8px;
  height: 8px;
  border-radius: 2px;
  flex: none;
}

.finance-breakdown-item__amount {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  color: #111111;
  font-size: 14px;
}

.finance-breakdown-item__amount small {
  color: #555555;
  font-size: 12px;
}

.finance-breakdown-item__bar {
  display: block;
  height: 5px;
  border-radius: 999px;
  background: #e7e3d8;
  overflow: hidden;
}

.finance-breakdown-item__fill {
  display: block;
  height: 100%;
  border-radius: 999px;
}

.finance-breakdown-item__sub {
  color: #555555;
  font-size: 12px;
}

.finance-breakdown-empty {
  color: #555555;
  font-size: 14px;
  padding: 12px 0;
}

.finance-tabular {
  font-variant-numeric: tabular-nums;
}

@media (prefers-reduced-motion: reduce) {
  .finance-segmented__btn,
  .finance-breakdown-item {
    transition: none;
  }
}
</style>
