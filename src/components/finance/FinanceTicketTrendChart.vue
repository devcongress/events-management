<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  formatAccraDateTime,
  formatAccraShortDate,
  formatFinanceMoney,
  type AnnualConferenceFinanceLiveTickets,
} from '@/lib/annual-conference-finance';

const props = defineProps<{
  liveTickets: AnnualConferenceFinanceLiveTickets;
}>();

const mode = ref<'cumulative' | 'daily'>('cumulative');
const activeIndex = ref<number | null>(null);

const CHART_WIDTH = 640;
const CHART_HEIGHT = 220;
const PAD_LEFT = 64;
const PAD_RIGHT = 20;
const PAD_TOP = 18;
const PAD_BOTTOM = 34;

const plotWidth = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
const plotHeight = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

const series = computed(() => props.liveTickets.daily_series);

const values = computed(() => series.value.map((point) => (
  mode.value === 'cumulative' ? point.cumulative_amount_minor : point.amount_minor
)));

const maxValue = computed(() => {
  const peak = Math.max(0, ...values.value);

  if (peak <= 0) return 100_000;
  const magnitude = 10 ** Math.floor(Math.log10(peak));
  const step = magnitude / 2;

  return Math.ceil(peak / step) * step;
});

const yTicks = computed(() => [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
  const amount = Math.round(maxValue.value * ratio);
  const y = PAD_TOP + plotHeight - (plotHeight * ratio);

  return { amount, y, label: formatFinanceMoney(amount, { compact: true }) };
}));

const points = computed(() => {
  const list = series.value;

  if (list.length === 0) return [];

  return list.map((point, index) => {
    const val = mode.value === 'cumulative' ? point.cumulative_amount_minor : point.amount_minor;
    const x = list.length === 1
      ? PAD_LEFT + plotWidth / 2
      : PAD_LEFT + (index / (list.length - 1)) * plotWidth;
    const y = PAD_TOP + plotHeight - ((val / maxValue.value) * plotHeight);

    return {
      ...point,
      value_minor: val,
      x,
      y,
      short_date: formatAccraShortDate(point.date),
    };
  });
});

const linePath = computed(() => {
  const pts = points.value;

  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x - 24} ${pts[0].y} L ${pts[0].x + 24} ${pts[0].y}`;

  return pts.reduce((acc, pt, idx) => {
    if (idx === 0) return `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
    const prev = pts[idx - 1];
    const cx = ((prev.x + pt.x) / 2).toFixed(1);

    return `${acc} C ${cx} ${prev.y.toFixed(1)}, ${cx} ${pt.y.toFixed(1)}, ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
  }, '');
});

const areaPath = computed(() => {
  const pts = points.value;

  if (pts.length === 0) return '';
  const baseline = PAD_TOP + plotHeight;

  if (pts.length === 1) {
    return `M ${pts[0].x - 24} ${baseline} L ${pts[0].x - 24} ${pts[0].y} L ${pts[0].x + 24} ${pts[0].y} L ${pts[0].x + 24} ${baseline} Z`;
  }

  return `${linePath.value} L ${pts[pts.length - 1].x.toFixed(1)} ${baseline} L ${pts[0].x.toFixed(1)} ${baseline} Z`;
});

const xLabels = computed(() => {
  const pts = points.value;

  if (pts.length <= 6) return pts;
  const stride = Math.ceil(pts.length / 6);

  return pts.filter((_, index) => index === 0 || index === pts.length - 1 || index % stride === 0);
});

const selectedPoint = computed(() => {
  if (points.value.length === 0) return null;
  if (activeIndex.value !== null && points.value[activeIndex.value]) {
    return points.value[activeIndex.value];
  }

  return null;
});

const tooltipLeftPercent = computed(() => {
  if (!selectedPoint.value) return '50%';
  const raw = (selectedPoint.value.x / CHART_WIDTH) * 100;

  return `${Math.min(78, Math.max(22, raw))}%`;
});
</script>

<template>
  <section class="finance-panel">
    <header class="finance-panel__header">
      <div>
        <p class="finance-panel__eyebrow">Live Paystack ticket sales</p>
        <strong class="finance-panel__total finance-tabular">
          {{ formatFinanceMoney(liveTickets.ticket_proceeds_minor) }}
        </strong>
      </div>

      <div class="finance-segmented" role="group" aria-label="Ticket chart view">
        <button
          type="button"
          class="finance-segmented__btn"
          :class="{ 'is-active': mode === 'cumulative' }"
          :aria-pressed="mode === 'cumulative'"
          @click="mode = 'cumulative'"
        >
          Cumulative
        </button>
        <button
          type="button"
          class="finance-segmented__btn"
          :class="{ 'is-active': mode === 'daily' }"
          :aria-pressed="mode === 'daily'"
          @click="mode = 'daily'"
        >
          Daily
        </button>
      </div>
    </header>

    <div
      v-if="points.length > 0"
      class="finance-chart-wrap"
      @mouseleave="activeIndex = null"
    >
      <svg
        :viewBox="`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`"
        class="finance-chart-svg"
        role="img"
        :aria-label="`Paystack ticket sales ${mode} chart totaling ${formatFinanceMoney(liveTickets.ticket_proceeds_minor)}`"
      >
        <defs>
          <linearGradient id="finance-ticket-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#E8117F" stop-opacity="0.18" />
            <stop offset="100%" stop-color="#E8117F" stop-opacity="0.01" />
          </linearGradient>
        </defs>

        <g v-for="tick in yTicks" :key="tick.amount">
          <line
            :x1="PAD_LEFT"
            :x2="CHART_WIDTH - PAD_RIGHT"
            :y1="tick.y"
            :y2="tick.y"
            stroke="#ECE8DF"
            stroke-width="1"
            stroke-dasharray="3 3"
          />
          <text
            :x="PAD_LEFT - 10"
            :y="tick.y + 4"
            text-anchor="end"
            class="finance-chart-axis"
          >
            {{ tick.label }}
          </text>
        </g>

        <path :d="areaPath" fill="url(#finance-ticket-area)" />
        <path
          :d="linePath"
          fill="none"
          stroke="#E8117F"
          stroke-width="2.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />

        <line
          v-if="selectedPoint"
          :x1="selectedPoint.x"
          :x2="selectedPoint.x"
          :y1="PAD_TOP"
          :y2="PAD_TOP + plotHeight"
          stroke="#E8117F"
          stroke-opacity="0.28"
          stroke-width="1"
          stroke-dasharray="3 3"
        />

        <g v-for="(pt, idx) in points" :key="pt.date">
          <circle
            :cx="pt.x"
            :cy="pt.y"
            :r="activeIndex === idx ? 6 : 3.5"
            :fill="activeIndex === idx ? '#E8117F' : '#FFFFFF'"
            stroke="#E8117F"
            stroke-width="2"
            class="finance-chart-dot"
          />
          <circle
            :cx="pt.x"
            :cy="pt.y"
            r="16"
            fill="transparent"
            class="finance-chart-hit"
            tabindex="0"
            :aria-label="`${pt.short_date}: ${formatFinanceMoney(pt.value_minor)}, ${pt.tickets_count} tickets`"
            @mouseenter="activeIndex = idx"
            @focus="activeIndex = idx"
            @blur="activeIndex = null"
            @click="activeIndex = activeIndex === idx ? null : idx"
          />
        </g>

        <text
          v-for="pt in xLabels"
          :key="`label-${pt.date}`"
          :x="pt.x"
          :y="CHART_HEIGHT - 8"
          text-anchor="middle"
          class="finance-chart-axis"
        >
          {{ pt.short_date }}
        </text>
      </svg>

      <div
        v-if="selectedPoint"
        class="finance-chart-tooltip"
        :style="{ left: tooltipLeftPercent }"
      >
        <p class="finance-chart-tooltip__date">{{ selectedPoint.short_date }}</p>
        <div class="finance-chart-tooltip__row">
          <span>{{ mode === 'cumulative' ? 'Cumulative' : 'Day total' }}</span>
          <strong class="finance-tabular">{{ formatFinanceMoney(selectedPoint.value_minor) }}</strong>
        </div>
        <div class="finance-chart-tooltip__row">
          <span>Tickets paid</span>
          <strong class="finance-tabular">{{ selectedPoint.tickets_count }} ({{ selectedPoint.orders_count }} {{ selectedPoint.orders_count === 1 ? 'order' : 'orders' }})</strong>
        </div>
      </div>
    </div>

    <div v-else class="finance-chart-empty">
      <p>No confirmed Paystack ticket purchases yet for this edition.</p>
      <span>Live website ticket purchases will plot here automatically as payments clear.</span>
    </div>

    <dl class="finance-chart-stats">
      <div>
        <dt>Paid tickets</dt>
        <dd class="finance-tabular">{{ liveTickets.paid_tickets_count }}</dd>
      </div>
      <div>
        <dt>Paid orders</dt>
        <dd class="finance-tabular">{{ liveTickets.paid_orders_count }}</dd>
      </div>
      <div>
        <dt>Avg order</dt>
        <dd class="finance-tabular">{{ formatFinanceMoney(liveTickets.average_order_minor) }}</dd>
      </div>
      <div>
        <dt>Latest sale</dt>
        <dd>{{ liveTickets.last_paid_at ? formatAccraDateTime(liveTickets.last_paid_at) : 'Waiting' }}</dd>
      </div>
    </dl>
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
  gap: 12px;
  margin-bottom: 16px;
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

.finance-chart-wrap {
  position: relative;
}

.finance-chart-svg {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}

.finance-chart-axis {
  fill: #6b6860;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.finance-chart-dot {
  transition: r 150ms cubic-bezier(0.16, 1, 0.3, 1), fill 150ms cubic-bezier(0.16, 1, 0.3, 1);
}

.finance-chart-hit {
  cursor: pointer;
}

.finance-chart-hit:focus-visible {
  outline: none;
}

.finance-chart-tooltip {
  position: absolute;
  top: 8px;
  transform: translateX(-50%);
  min-width: 175px;
  border: 1px solid #e0ddd4;
  border-radius: 8px;
  background: #ffffff;
  padding: 10px 12px;
  box-shadow: 0 8px 20px rgb(17 17 17 / 10%);
  pointer-events: none;
  z-index: 4;
}

.finance-chart-tooltip__date {
  margin: 0 0 6px;
  color: #111111;
  font-size: 12px;
  font-weight: 700;
}

.finance-chart-tooltip__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
  color: #555555;
}

.finance-chart-tooltip__row strong {
  color: #111111;
}

.finance-chart-empty {
  display: grid;
  place-items: center;
  min-height: 170px;
  border: 1px dashed #d8d4c8;
  border-radius: 6px;
  background: #faf8f2;
  padding: 20px;
  text-align: center;
}

.finance-chart-empty p {
  margin: 0;
  color: #111111;
  font-size: 15px;
  font-weight: 600;
}

.finance-chart-empty span {
  margin-top: 4px;
  color: #555555;
  font-size: 13px;
}

.finance-chart-stats {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin: 16px 0 0;
  border-top: 1px solid #ece8df;
  padding-top: 14px;
}

@media (min-width: 640px) {
  .finance-chart-stats {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

.finance-chart-stats dt {
  color: #555555;
  font-size: 12px;
}

.finance-chart-stats dd {
  margin: 2px 0 0;
  color: #111111;
  font-size: 15px;
  font-weight: 700;
}

.finance-tabular {
  font-variant-numeric: tabular-nums;
}

@media (prefers-reduced-motion: reduce) {
  .finance-segmented__btn,
  .finance-chart-dot {
    transition: none;
  }
}
</style>
