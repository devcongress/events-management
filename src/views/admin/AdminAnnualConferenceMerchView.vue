<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { useRoute, useRouter } from 'vue-router';
import AnnualConferenceNav from '@/src/components/AnnualConferenceNav.vue';
import AnnualConferenceWebsiteMerchToggle from '@/src/components/AnnualConferenceWebsiteMerchToggle.vue';
import { ACTIVE_ANNUAL_CONFERENCE_EDITION } from '@/src/annual-conference';
import {
  fetchAnnualConferenceWebsiteMerchOrders,
  fulfillAnnualConferenceWebsiteMerchOrder,
  queryKeys,
  type AnnualConferenceMerchOrder,
  type AnnualConferenceMerchOrdersResponse,
} from '@/src/lib/api';
import { notify } from '@/src/lib/notify';

type MerchSection = 'orders' | 'catalog';
type StatusFilter = 'paid' | 'pending' | 'failed' | 'all';

const route = useRoute();
const router = useRouter();
const queryClient = useQueryClient();

const year = computed(() => String(route.params.year ?? ACTIVE_ANNUAL_CONFERENCE_EDITION.year));
const activeSection = ref<MerchSection>(route.query.section === 'catalog' ? 'catalog' : 'orders');
const statusFilter = ref<StatusFilter>('paid');
const searchQuery = ref('');
const fulfillingOrderId = ref<string | null>(null);

watch(
  () => route.query.section,
  (section) => {
    activeSection.value = section === 'catalog' ? 'catalog' : 'orders';
  },
);

function selectSection(section: MerchSection) {
  activeSection.value = section;
  void router.replace({
    query: {
      ...route.query,
      section: section === 'catalog' ? 'catalog' : undefined,
    },
  });
}

const ordersQuery = useQuery({
  queryKey: computed(() => queryKeys.annualConferenceWebsiteMerchOrders(year.value)),
  queryFn: () => fetchAnnualConferenceWebsiteMerchOrders(year.value),
  refetchInterval: 30_000,
});

const allOrders = computed<AnnualConferenceMerchOrder[]>(() => ordersQuery.data.value?.orders ?? []);
const livePaidOrders = computed(() => allOrders.value.filter((order) => order.status === 'paid' && order.paymentMode === 'live'));
const allPaidOrders = computed(() => allOrders.value.filter((order) => order.status === 'paid'));
const pendingOrdersCount = computed(() => allOrders.value.filter((order) => order.status === 'pending').length);
const failedOrdersCount = computed(() => allOrders.value.filter((order) => order.status === 'failed').length);
const testPaidCount = computed(() => allOrders.value.filter((order) => order.status === 'paid' && order.paymentMode === 'test').length);

const liveRevenueSubtotalMinor = computed(() => (
  livePaidOrders.value.reduce((sum, order) => sum + order.subtotalMinor, 0)
));

const liveItemsSoldCount = computed(() => (
  livePaidOrders.value.reduce(
    (sum, order) => sum + order.items.reduce((itemSum, item) => itemSum + item.quantity, 0),
    0,
  )
));

const pendingPickupCount = computed(() => (
  allPaidOrders.value.filter((order) => !order.fulfilledAt).length
));

const filteredOrders = computed(() => {
  const query = searchQuery.value.trim().toLowerCase();

  return allOrders.value.filter((order) => {
    if (statusFilter.value !== 'all' && order.status !== statusFilter.value) {
      return false;
    }

    if (!query) return true;

    const haystack = [
      order.pickupCode,
      order.reference,
      order.buyerName,
      order.buyerEmail,
      order.buyerPhone,
      ...order.items.map((item) => `${item.item_name} ${item.size ?? ''}`),
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(query);
  });
});

function formatGhs(minor: number): string {
  return `GH₵${(minor / 100).toLocaleString('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDateTime(value: string | null): string {
  if (!value) return '—';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '—';

  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Africa/Accra',
  }).format(date);
}

function patchCachedOrder(updated: AnnualConferenceMerchOrder) {
  const current = queryClient.getQueryData<AnnualConferenceMerchOrdersResponse>(
    queryKeys.annualConferenceWebsiteMerchOrders(year.value),
  );

  if (!current) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.annualConferenceWebsiteMerchOrders(year.value) });

    return;
  }

  queryClient.setQueryData<AnnualConferenceMerchOrdersResponse>(
    queryKeys.annualConferenceWebsiteMerchOrders(year.value),
    {
      ...current,
      orders: current.orders.map((order) => (order.id === updated.id ? updated : order)),
    },
  );
}

const fulfillMutation = useMutation({
  mutationFn: ({ orderId, fulfilled }: { orderId: string; fulfilled: boolean }) => (
    fulfillAnnualConferenceWebsiteMerchOrder(year.value, orderId, fulfilled)
  ),
  onSuccess: (response, variables) => {
    patchCachedOrder(response.order);
    notify.success(
      variables.fulfilled
        ? `Marked ${response.order.pickupCode} as picked up.`
        : `Cleared pickup status for ${response.order.pickupCode}.`,
    );
  },
  onError: (error: unknown) => {
    notify.error(error instanceof Error ? error.message : 'Unable to update pickup status.');
  },
  onSettled: () => {
    fulfillingOrderId.value = null;
  },
});

function toggleFulfilled(order: AnnualConferenceMerchOrder) {
  if (fulfillingOrderId.value) return;

  fulfillingOrderId.value = order.id;
  fulfillMutation.mutate({ orderId: order.id, fulfilled: !order.fulfilledAt });
}

function refreshOrders() {
  void ordersQuery.refetch();
}
</script>

<template>
  <div class="merch-workspace">
    <AnnualConferenceNav
      title="Merch"
      description="Track DevCon26 merch orders, venue pickups, pricing, and website visibility."
    />

    <section class="merch-stats" aria-label="Merch summary">
      <article class="merch-stat">
        <p class="merch-stat__label">Paid orders</p>
        <p class="merch-stat__value">{{ livePaidOrders.length }}</p>
        <p class="merch-stat__hint">
          <template v-if="testPaidCount > 0">Live ({{ testPaidCount }} test paid)</template>
          <template v-else>Live website orders</template>
        </p>
      </article>

      <article class="merch-stat">
        <p class="merch-stat__label">Merch revenue</p>
        <p class="merch-stat__value">{{ formatGhs(liveRevenueSubtotalMinor) }}</p>
        <p class="merch-stat__hint">Subtotal before processing fee</p>
      </article>

      <article class="merch-stat">
        <p class="merch-stat__label">Items sold</p>
        <p class="merch-stat__value">{{ liveItemsSoldCount }}</p>
        <p class="merch-stat__hint">Units across live paid orders</p>
      </article>

      <article class="merch-stat">
        <p class="merch-stat__label">Awaiting pickup</p>
        <p class="merch-stat__value">{{ pendingPickupCount }}</p>
        <p class="merch-stat__hint">Paid orders not yet handed over</p>
      </article>
    </section>

    <div class="merch-tabs" role="tablist" aria-label="Merch sections">
      <button
        type="button"
        role="tab"
        class="merch-tab motion-press"
        :class="{ 'merch-tab--active': activeSection === 'orders' }"
        :aria-selected="activeSection === 'orders'"
        @click="selectSection('orders')"
      >
        Orders
        <span class="merch-tab__count">{{ allPaidOrders.length }}</span>
      </button>
      <button
        type="button"
        role="tab"
        class="merch-tab motion-press"
        :class="{ 'merch-tab--active': activeSection === 'catalog' }"
        :aria-selected="activeSection === 'catalog'"
        @click="selectSection('catalog')"
      >
        Catalog &amp; visibility
      </button>
    </div>

    <section v-if="activeSection === 'orders'" class="merch-orders-panel" aria-labelledby="merch-orders-heading">
      <div class="merch-orders-toolbar">
        <div class="merch-filter-group" role="group" aria-label="Filter merch orders by status">
          <button
            type="button"
            class="merch-filter-pill motion-press"
            :class="{ 'merch-filter-pill--active': statusFilter === 'paid' }"
            @click="statusFilter = 'paid'"
          >
            Paid ({{ allPaidOrders.length }})
          </button>
          <button
            type="button"
            class="merch-filter-pill motion-press"
            :class="{ 'merch-filter-pill--active': statusFilter === 'pending' }"
            @click="statusFilter = 'pending'"
          >
            Pending ({{ pendingOrdersCount }})
          </button>
          <button
            type="button"
            class="merch-filter-pill motion-press"
            :class="{ 'merch-filter-pill--active': statusFilter === 'failed' }"
            @click="statusFilter = 'failed'"
          >
            Failed ({{ failedOrdersCount }})
          </button>
          <button
            type="button"
            class="merch-filter-pill motion-press"
            :class="{ 'merch-filter-pill--active': statusFilter === 'all' }"
            @click="statusFilter = 'all'"
          >
            All ({{ allOrders.length }})
          </button>
        </div>

        <div class="merch-toolbar-actions">
          <label class="sr-only" for="merch-orders-search">Search merch orders</label>
          <input
            id="merch-orders-search"
            v-model="searchQuery"
            type="search"
            class="app-form-control merch-search-input"
            placeholder="Search name, pickup code, phone…"
          />
          <button
            type="button"
            class="merch-refresh-btn motion-press"
            :disabled="ordersQuery.isFetching.value"
            @click="refreshOrders"
          >
            {{ ordersQuery.isFetching.value ? 'Refreshing…' : 'Refresh' }}
          </button>
        </div>
      </div>

      <h2 id="merch-orders-heading" class="sr-only">Merch orders list</h2>

      <div v-if="ordersQuery.isLoading.value" class="merch-empty">
        Loading merch orders…
      </div>
      <div v-else-if="ordersQuery.isError.value" class="merch-empty">
        Could not load merch orders. Try refreshing.
      </div>
      <div v-else-if="filteredOrders.length === 0" class="merch-empty">
        <template v-if="searchQuery.trim()">No orders match “{{ searchQuery.trim() }}”.</template>
        <template v-else-if="statusFilter === 'paid'">No paid merch orders yet.</template>
        <template v-else>No {{ statusFilter === 'all' ? '' : `${statusFilter} ` }}merch orders yet.</template>
      </div>

      <div v-else class="merch-table-wrap">
        <table class="merch-table">
          <thead>
            <tr>
              <th scope="col">Pickup code</th>
              <th scope="col">Buyer</th>
              <th scope="col">Items</th>
              <th scope="col" class="text-right">Total</th>
              <th scope="col">Status</th>
              <th scope="col">Date</th>
              <th scope="col" class="text-right">Pickup</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="order in filteredOrders" :key="order.id">
              <td>
                <code class="merch-code">{{ order.pickupCode }}</code>
                <span v-if="order.paymentMode === 'test'" class="merch-mode-pill">Test</span>
              </td>
              <td>
                <p class="merch-buyer-name">{{ order.buyerName }}</p>
                <p class="merch-buyer-meta">{{ order.buyerEmail }} · {{ order.buyerPhone }}</p>
              </td>
              <td>
                <ul class="merch-items-list">
                  <li v-for="(line, idx) in order.items" :key="`${order.id}-${idx}`">
                    {{ line.quantity }}× {{ line.item_name }}<template v-if="line.size"> · {{ line.size }}</template>
                  </li>
                </ul>
              </td>
              <td class="text-right merch-amount">{{ formatGhs(order.totalMinor) }}</td>
              <td>
                <span class="merch-status-badge" :class="`merch-status-badge--${order.status}`">
                  {{ order.status }}
                </span>
              </td>
              <td class="merch-date">{{ formatDateTime(order.paidAt ?? order.createdAt) }}</td>
              <td class="text-right">
                <button
                  v-if="order.status === 'paid'"
                  type="button"
                  class="merch-fulfill-btn motion-press"
                  :class="{ 'merch-fulfill-btn--done': Boolean(order.fulfilledAt) }"
                  :disabled="fulfillingOrderId !== null"
                  @click="toggleFulfilled(order)"
                >
                  {{
                    fulfillingOrderId === order.id
                      ? 'Saving…'
                      : order.fulfilledAt
                        ? 'Picked up'
                        : 'Mark picked up'
                  }}
                </button>
                <span v-else class="merch-na">—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-else class="merch-catalog-panel" aria-label="Merch catalog and website visibility">
      <AnnualConferenceWebsiteMerchToggle :year="year" :show-orders="false" />
    </section>
  </div>
</template>

<style scoped>
.merch-workspace {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.merch-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.9rem;
}

.merch-stat {
  border: 1px solid var(--border-subtle, rgb(17 17 17 / 10%));
  border-radius: 12px;
  padding: 1rem 1.1rem;
  background: var(--surface-card, #ffffff);
}

.merch-stat__label {
  margin: 0;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--text-muted, #5c6370);
}

.merch-stat__value {
  margin: 0.35rem 0 0;
  font-size: 1.55rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--text-primary, #111827);
  font-variant-numeric: tabular-nums;
}

.merch-stat__hint {
  margin: 0.25rem 0 0;
  font-size: 0.75rem;
  color: var(--text-muted, #6b7280);
}

.merch-tabs {
  display: flex;
  gap: 0.35rem;
  border-bottom: 1px solid var(--border-subtle, rgb(17 17 17 / 12%));
}

.merch-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  min-height: 46px;
  padding: 0 0.9rem;
  border: 0;
  background: transparent;
  color: var(--text-muted, #5c6370);
  font-size: 0.9rem;
  font-weight: 600;
  cursor: pointer;
  transition: color 150ms cubic-bezier(0.4, 0, 0.2, 1);
}

.merch-tab--active {
  color: var(--text-primary, #111827);
}

.merch-tab--active::after {
  content: '';
  position: absolute;
  inset: auto 0 0;
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--dc-pink, #d6006d);
}

.merch-tab__count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.3rem;
  height: 1.3rem;
  padding: 0 0.35rem;
  border-radius: 999px;
  background: rgb(17 17 17 / 7%);
  font-size: 0.72rem;
  font-variant-numeric: tabular-nums;
}

.merch-orders-panel {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.merch-orders-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.merch-filter-group {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.merch-filter-pill {
  min-height: 36px;
  padding: 0 0.8rem;
  border: 1px solid var(--border-subtle, rgb(17 17 17 / 14%));
  border-radius: 999px;
  background: var(--surface-card, #ffffff);
  color: var(--text-muted, #4b5563);
  font-size: 0.8rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: border-color 150ms cubic-bezier(0.4, 0, 0.2, 1), background-color 150ms cubic-bezier(0.4, 0, 0.2, 1), color 150ms cubic-bezier(0.4, 0, 0.2, 1);
}

.merch-filter-pill--active {
  border-color: var(--text-primary, #111827);
  background: var(--text-primary, #111827);
  color: #ffffff;
}

.merch-toolbar-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.merch-search-input {
  min-width: 240px;
  min-height: 36px;
  font-size: 0.85rem;
}

.merch-refresh-btn {
  min-height: 36px;
  padding: 0 0.85rem;
  border: 1px solid var(--border-subtle, rgb(17 17 17 / 14%));
  border-radius: 8px;
  background: var(--surface-card, #ffffff);
  color: var(--text-primary, #111827);
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 150ms cubic-bezier(0.4, 0, 0.2, 1), border-color 150ms cubic-bezier(0.4, 0, 0.2, 1);
}

.merch-empty {
  border: 1px dashed var(--border-subtle, rgb(17 17 17 / 18%));
  border-radius: 12px;
  padding: 2rem 1.25rem;
  text-align: center;
  color: var(--text-muted, #6b7280);
  font-size: 0.9rem;
}

.merch-table-wrap {
  overflow-x: auto;
  border: 1px solid var(--border-subtle, rgb(17 17 17 / 10%));
  border-radius: 12px;
  background: var(--surface-card, #ffffff);
}

.merch-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.85rem;
}

.merch-table th {
  padding: 0.7rem 0.9rem;
  border-bottom: 1px solid var(--border-subtle, rgb(17 17 17 / 10%));
  text-align: left;
  font-size: 0.74rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted, #6b7280);
  white-space: nowrap;
}

.merch-table td {
  padding: 0.8rem 0.9rem;
  border-bottom: 1px solid var(--border-subtle, rgb(17 17 17 / 7%));
  vertical-align: top;
}

.merch-table tbody tr:last-child td {
  border-bottom: 0;
}

.text-right {
  text-align: right;
}

.merch-code {
  display: inline-block;
  padding: 0.16rem 0.45rem;
  border-radius: 6px;
  background: rgb(17 17 17 / 6%);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.78rem;
  font-weight: 700;
}

.merch-mode-pill {
  display: inline-block;
  margin-left: 0.35rem;
  padding: 0.1rem 0.35rem;
  border-radius: 4px;
  background: #fef3c7;
  color: #92400e;
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
}

.merch-buyer-name {
  margin: 0;
  font-weight: 600;
  color: var(--text-primary, #111827);
}

.merch-buyer-meta {
  margin: 0.15rem 0 0;
  font-size: 0.78rem;
  color: var(--text-muted, #6b7280);
}

.merch-items-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  color: var(--text-primary, #1f2937);
}

.merch-amount {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.merch-status-badge {
  display: inline-flex;
  align-items: center;
  padding: 0.18rem 0.5rem;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: capitalize;
}

.merch-status-badge--paid {
  background: #dcfce7;
  color: #166534;
}

.merch-status-badge--pending {
  background: #fef3c7;
  color: #92400e;
}

.merch-status-badge--failed {
  background: #fee2e2;
  color: #991b1b;
}

.merch-date {
  white-space: nowrap;
  font-size: 0.78rem;
  color: var(--text-muted, #6b7280);
  font-variant-numeric: tabular-nums;
}

.merch-fulfill-btn {
  min-height: 32px;
  padding: 0 0.7rem;
  border: 1px solid var(--border-subtle, rgb(17 17 17 / 16%));
  border-radius: 7px;
  background: var(--surface-card, #ffffff);
  color: var(--text-primary, #111827);
  font-size: 0.76rem;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 150ms cubic-bezier(0.4, 0, 0.2, 1), border-color 150ms cubic-bezier(0.4, 0, 0.2, 1), color 150ms cubic-bezier(0.4, 0, 0.2, 1);
}

.merch-fulfill-btn--done {
  border-color: #16a34a;
  background: #f0fdf4;
  color: #166534;
}

.merch-na {
  color: var(--text-muted, #9ca3af);
}

@media (hover: hover) and (pointer: fine) {
  .merch-filter-pill:hover:not(.merch-filter-pill--active),
  .merch-refresh-btn:hover:not(:disabled),
  .merch-fulfill-btn:hover:not(:disabled):not(.merch-fulfill-btn--done) {
    background: rgb(17 17 17 / 4%);
  }
}

@media (max-width: 960px) {
  .merch-stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 640px) {
  .merch-toolbar-actions {
    width: 100%;
  }

  .merch-search-input {
    min-width: 0;
    flex: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .merch-tab,
  .merch-filter-pill,
  .merch-refresh-btn,
  .merch-fulfill-btn {
    transition: none;
  }
}
</style>
