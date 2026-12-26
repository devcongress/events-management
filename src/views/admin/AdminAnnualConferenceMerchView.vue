<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { useRoute, useRouter } from 'vue-router';
import AnnualConferenceNav from '@/src/components/AnnualConferenceNav.vue';
import AnnualConferenceWebsiteMerchToggle from '@/src/components/AnnualConferenceWebsiteMerchToggle.vue';
import { ACTIVE_ANNUAL_CONFERENCE_EDITION } from '@/src/annual-conference';
import {
  fetchAnnualConferenceWebsiteMerch,
  fetchAnnualConferenceWebsiteMerchOrders,
  fulfillAnnualConferenceWebsiteMerchOrder,
  queryKeys,
  updateAnnualConferenceWebsiteMerch,
  type AnnualConferenceMerchOrder,
  type AnnualConferenceMerchOrdersResponse,
  type AnnualConferenceWebsiteMerchResponse,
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

const publicMerchUrl = computed(() => `https://devcongress.org/devcon/${year.value}#merch`);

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

const merchQuery = useQuery({
  queryKey: computed(() => queryKeys.annualConferenceWebsiteMerch(year.value)),
  queryFn: () => fetchAnnualConferenceWebsiteMerch(year.value),
});

const visibilityMutation = useMutation({
  mutationFn: (visible: boolean) => updateAnnualConferenceWebsiteMerch(year.value, visible),
  onSuccess: (data: AnnualConferenceWebsiteMerchResponse) => {
    queryClient.setQueryData(queryKeys.annualConferenceWebsiteMerch(year.value), data);
    notify.success(
      data.visible
        ? 'Merch section is now live on the website.'
        : 'Merch section is now hidden on the website.',
    );
  },
  onError: (error: unknown) => {
    notify.error(error instanceof Error ? error.message : 'Unable to update merch visibility.');
  },
});

const isMerchVisible = computed(() => merchQuery.data.value?.visible === true);
const visibilityBusy = computed(() => merchQuery.isLoading.value || visibilityMutation.isPending.value);

function toggleVisibility() {
  if (visibilityBusy.value || merchQuery.isError.value) return;
  visibilityMutation.mutate(!isMerchVisible.value);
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
  <div class="editorial-page">
    <div class="editorial-wrap">
      <AnnualConferenceNav :show-page-heading="false" />

      <section class="space-y-6" aria-labelledby="conference-merch-heading">
        <header class="flex flex-wrap items-end justify-between gap-4 border-b border-dc-border pb-5">
          <div>
            <p class="editorial-eyebrow">Public conference website</p>
            <h1 id="conference-merch-heading" class="mt-1 text-2xl font-semibold text-dc-ink sm:text-3xl">
              Merch
            </h1>
            <p class="mt-2 max-w-2xl text-sm leading-6 text-dc-gray">
              Track orders, venue pickups, pricing, and images shown live at
              <a
                :href="publicMerchUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="font-medium text-dc-ink underline decoration-dc-border underline-offset-2 hover:decoration-dc-ink"
              >devcongress.org/devcon/{{ year }}#merch ↗</a>.
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-3">
            <div class="merch-visibility-control">
              <span
                class="merch-visibility-badge"
                :class="{ 'merch-visibility-badge--live': isMerchVisible }"
              >
                {{ isMerchVisible ? 'Live on site' : 'Hidden' }}
              </span>
              <button
                type="button"
                role="switch"
                class="merch-switch merch-press"
                :class="{ 'merch-switch--on': isMerchVisible }"
                :aria-checked="isMerchVisible"
                :aria-label="isMerchVisible ? 'Hide merch on website' : 'Show merch on website'"
                :disabled="visibilityBusy || merchQuery.isError.value"
                @click="toggleVisibility"
              >
                <span class="merch-switch__thumb" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              class="merch-press min-h-10 rounded-md border border-dc-border bg-dc-paper px-3.5 py-2 text-xs font-semibold text-dc-ink hover:bg-dc-canvas"
              :disabled="ordersQuery.isFetching.value"
              @click="refreshOrders"
            >
              {{ ordersQuery.isFetching.value ? 'Refreshing…' : 'Refresh' }}
            </button>
          </div>
        </header>

        <section class="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Merch summary">
          <article class="rounded-lg border border-dc-border bg-dc-paper p-4">
            <p class="text-xs font-semibold text-dc-gray">Paid orders</p>
            <p class="mt-1.5 text-2xl font-semibold text-dc-ink tabular-nums">{{ livePaidOrders.length }}</p>
            <p class="mt-1 text-xs text-dc-gray">
              <template v-if="testPaidCount > 0">Live ({{ testPaidCount }} test paid)</template>
              <template v-else>Live website orders</template>
            </p>
          </article>

          <article class="rounded-lg border border-dc-border bg-dc-paper p-4">
            <p class="text-xs font-semibold text-dc-gray">Merch revenue</p>
            <p class="mt-1.5 text-2xl font-semibold text-dc-ink tabular-nums">{{ formatGhs(liveRevenueSubtotalMinor) }}</p>
            <p class="mt-1 text-xs text-dc-gray">Before processing fee</p>
          </article>

          <article class="rounded-lg border border-dc-border bg-dc-paper p-4">
            <p class="text-xs font-semibold text-dc-gray">Items sold</p>
            <p class="mt-1.5 text-2xl font-semibold text-dc-ink tabular-nums">{{ liveItemsSoldCount }}</p>
            <p class="mt-1 text-xs text-dc-gray">Live paid units</p>
          </article>

          <article class="rounded-lg border border-dc-border bg-dc-paper p-4">
            <p class="text-xs font-semibold text-dc-gray">Awaiting pickup</p>
            <p class="mt-1.5 text-2xl font-semibold text-dc-ink tabular-nums">{{ pendingPickupCount }}</p>
            <p class="mt-1 text-xs text-dc-gray">Not yet handed over</p>
          </article>
        </section>

        <nav class="underline-section-nav flex gap-6" role="tablist" aria-label="Merch sections">
          <button
            type="button"
            role="tab"
            class="underline-section-tab"
            :aria-selected="activeSection === 'orders'"
            @click="selectSection('orders')"
          >
            <span class="underline-section-tab__content">
              <span>Orders</span>
              <span class="merch-tab-badge">{{ allPaidOrders.length }}</span>
            </span>
          </button>

          <button
            type="button"
            role="tab"
            class="underline-section-tab"
            :aria-selected="activeSection === 'catalog'"
            @click="selectSection('catalog')"
          >
            <span class="underline-section-tab__content">
              <span>Catalog &amp; images</span>
            </span>
          </button>
        </nav>

        <section v-if="activeSection === 'orders'" class="space-y-4" aria-labelledby="merch-orders-heading">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-2" role="group" aria-label="Filter merch orders by status">
              <button
                type="button"
                class="merch-filter merch-press"
                :class="{ 'merch-filter--active': statusFilter === 'paid' }"
                @click="statusFilter = 'paid'"
              >
                Paid <span class="merch-filter__count">{{ allPaidOrders.length }}</span>
              </button>
              <button
                type="button"
                class="merch-filter merch-press"
                :class="{ 'merch-filter--active': statusFilter === 'pending' }"
                @click="statusFilter = 'pending'"
              >
                Pending <span class="merch-filter__count">{{ pendingOrdersCount }}</span>
              </button>
              <button
                type="button"
                class="merch-filter merch-press"
                :class="{ 'merch-filter--active': statusFilter === 'failed' }"
                @click="statusFilter = 'failed'"
              >
                Failed <span class="merch-filter__count">{{ failedOrdersCount }}</span>
              </button>
              <button
                type="button"
                class="merch-filter merch-press"
                :class="{ 'merch-filter--active': statusFilter === 'all' }"
                @click="statusFilter = 'all'"
              >
                All <span class="merch-filter__count">{{ allOrders.length }}</span>
              </button>
            </div>

            <div class="w-full sm:w-auto">
              <label class="sr-only" for="merch-orders-search">Search merch orders</label>
              <input
                id="merch-orders-search"
                v-model="searchQuery"
                type="search"
                class="app-form-control merch-search"
                placeholder="Search buyer, pickup code, phone…"
              />
            </div>
          </div>

          <h2 id="merch-orders-heading" class="sr-only">Merch orders</h2>

          <div
            v-if="ordersQuery.isLoading.value && !ordersQuery.data.value"
            class="rounded-lg border border-dc-border bg-dc-paper p-5"
            role="status"
            aria-busy="true"
          >
            <div class="space-y-3">
              <div v-for="row in 3" :key="row" class="flex items-center justify-between gap-4 border-b border-dc-border/60 pb-3 last:border-b-0 last:pb-0">
                <span class="block h-5 w-24 animate-pulse rounded bg-dc-border/70" />
                <span class="block h-5 flex-1 animate-pulse rounded bg-dc-border/50" />
                <span class="block h-5 w-20 animate-pulse rounded bg-dc-border/70" />
              </div>
            </div>
          </div>

          <div v-else-if="ordersQuery.isError.value" class="rounded-lg border border-dc-pink/40 bg-dc-paper p-6 text-center">
            <p class="text-sm font-medium text-dc-ink">Could not load merch orders.</p>
            <button
              type="button"
              class="merch-press mt-3 min-h-10 rounded-md border-2 border-dc-ink bg-dc-yellow px-4 py-1.5 text-xs font-semibold text-dc-ink"
              @click="refreshOrders"
            >
              Try again
            </button>
          </div>

          <div v-else-if="filteredOrders.length === 0" class="rounded-lg border border-dashed border-dc-border bg-dc-paper px-6 py-10 text-center">
            <p class="text-sm text-dc-gray">
              <template v-if="searchQuery.trim()">No orders match “{{ searchQuery.trim() }}”.</template>
              <template v-else-if="statusFilter === 'paid'">No paid merch orders yet.</template>
              <template v-else>No {{ statusFilter === 'all' ? '' : `${statusFilter} ` }}merch orders yet.</template>
            </p>
          </div>

          <template v-else>
            <div class="hidden overflow-x-auto rounded-lg border border-dc-border bg-dc-paper md:block">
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
                      <p class="font-semibold text-dc-ink">{{ order.buyerName }}</p>
                      <p class="mt-0.5 text-xs text-dc-gray">{{ order.buyerEmail }} · {{ order.buyerPhone }}</p>
                    </td>
                    <td>
                      <ul class="space-y-0.5 text-sm text-dc-ink">
                        <li v-for="(line, idx) in order.items" :key="`${order.id}-${idx}`">
                          {{ line.quantity }}× {{ line.item_name }}<template v-if="line.size"> · {{ line.size }}</template>
                        </li>
                      </ul>
                    </td>
                    <td class="text-right font-semibold text-dc-ink tabular-nums whitespace-nowrap">
                      {{ formatGhs(order.totalMinor) }}
                    </td>
                    <td>
                      <span class="merch-status-badge" :class="`merch-status-badge--${order.status}`">
                        {{ order.status }}
                      </span>
                    </td>
                    <td class="text-xs text-dc-gray tabular-nums whitespace-nowrap">
                      {{ formatDateTime(order.paidAt ?? order.createdAt) }}
                    </td>
                    <td class="text-right">
                      <button
                        v-if="order.status === 'paid'"
                        type="button"
                        class="merch-fulfill-btn merch-press"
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
                      <span v-else class="text-dc-gray">—</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <ul class="space-y-3 md:hidden" aria-label="Merch orders list">
              <li
                v-for="order in filteredOrders"
                :key="order.id"
                class="rounded-lg border border-dc-border bg-dc-paper p-4 space-y-2.5"
              >
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2">
                    <code class="merch-code">{{ order.pickupCode }}</code>
                    <span v-if="order.paymentMode === 'test'" class="merch-mode-pill">Test</span>
                    <span class="merch-status-badge" :class="`merch-status-badge--${order.status}`">
                      {{ order.status }}
                    </span>
                  </div>
                  <span class="text-sm font-semibold text-dc-ink tabular-nums">{{ formatGhs(order.totalMinor) }}</span>
                </div>

                <div>
                  <p class="text-sm font-semibold text-dc-ink">{{ order.buyerName }}</p>
                  <p class="text-xs text-dc-gray">{{ order.buyerEmail }} · {{ order.buyerPhone }}</p>
                </div>

                <ul class="space-y-0.5 text-xs text-dc-ink">
                  <li v-for="(line, idx) in order.items" :key="`${order.id}-m-${idx}`">
                    {{ line.quantity }}× {{ line.item_name }}<template v-if="line.size"> · {{ line.size }}</template>
                  </li>
                </ul>

                <div class="flex items-center justify-between gap-2 border-t border-dc-border/60 pt-2.5">
                  <span class="text-xs text-dc-gray tabular-nums">{{ formatDateTime(order.paidAt ?? order.createdAt) }}</span>
                  <button
                    v-if="order.status === 'paid'"
                    type="button"
                    class="merch-fulfill-btn merch-press"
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
                </div>
              </li>
            </ul>
          </template>
        </section>

        <section v-else aria-label="Merch catalog, pricing, and images">
          <AnnualConferenceWebsiteMerchToggle :year="year" :show-orders="false" :show-header="false" />
        </section>
      </section>
    </div>
  </div>
</template>

<style scoped>
@import '../../styles/underline-section-nav.css';

.merch-visibility-control {
  display: inline-flex;
  align-items: center;
  gap: 0.6rem;
}

.merch-visibility-badge {
  display: inline-flex;
  align-items: center;
  min-height: 26px;
  padding: 0 0.6rem;
  border-radius: 999px;
  border: 1px solid var(--dc-border, #d6d2c8);
  background: var(--dc-paper, #ffffff);
  color: var(--dc-gray, #6f6c65);
  font-size: 0.72rem;
  font-weight: 600;
}

.merch-visibility-badge--live {
  border-color: #16a34a;
  background: #f0fdf4;
  color: #166534;
}

.merch-switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 44px;
  height: 26px;
  padding: 3px;
  border: 1px solid var(--dc-border, #d6d2c8);
  border-radius: 999px;
  background: #e5e2d9;
  cursor: pointer;
  transition: background-color 180ms cubic-bezier(0.4, 0, 0.2, 1), border-color 180ms cubic-bezier(0.4, 0, 0.2, 1);
}

.merch-switch--on {
  border-color: var(--dc-pink, #e8117f);
  background: var(--dc-pink, #e8117f);
}

.merch-switch__thumb {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  background: #ffffff;
  transform: translateX(0);
  transition: transform 200ms cubic-bezier(0.34, 1.56, 0.64, 1);
}

.merch-switch--on .merch-switch__thumb {
  transform: translateX(18px);
}

.merch-tab-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.25rem;
  height: 1.25rem;
  padding: 0 0.35rem;
  border-radius: 999px;
  background: rgba(17, 17, 17, 0.06);
  font-size: 0.7rem;
  font-variant-numeric: tabular-nums;
}

.merch-filter {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-height: 36px;
  padding: 0 0.85rem;
  border: 1px solid var(--dc-border, #d6d2c8);
  border-radius: 999px;
  background: var(--dc-paper, #ffffff);
  color: var(--dc-gray, #6f6c65);
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color 150ms cubic-bezier(0.4, 0, 0.2, 1),
    border-color 150ms cubic-bezier(0.4, 0, 0.2, 1),
    color 150ms cubic-bezier(0.4, 0, 0.2, 1);
}

.merch-filter--active {
  border-color: var(--dc-ink, #111111);
  background: var(--dc-yellow, #f9e44c);
  color: var(--dc-ink, #111111);
}

.merch-filter__count {
  font-variant-numeric: tabular-nums;
  opacity: 0.75;
}

.merch-search {
  min-width: 260px;
  min-height: 38px;
  font-size: 0.85rem;
}

.merch-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.85rem;
}

.merch-table th {
  padding: 0.75rem 1rem;
  border-bottom: 1px solid var(--dc-border, #d6d2c8);
  text-align: left;
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--dc-gray, #6f6c65);
  white-space: nowrap;
}

.merch-table td {
  padding: 0.85rem 1rem;
  border-bottom: 1px solid rgba(17, 17, 17, 0.07);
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
  border: 1px solid var(--dc-border, #d6d2c8);
  background: var(--dc-canvas, #f5f2e8);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.76rem;
  font-weight: 700;
  color: var(--dc-ink, #111111);
}

.merch-mode-pill {
  display: inline-block;
  margin-left: 0.35rem;
  padding: 0.1rem 0.4rem;
  border-radius: 999px;
  background: #fef3c7;
  color: #92400e;
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
}

.merch-status-badge {
  display: inline-flex;
  align-items: center;
  padding: 0.18rem 0.55rem;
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

.merch-fulfill-btn {
  min-height: 34px;
  padding: 0 0.75rem;
  border: 1px solid var(--dc-border, #d6d2c8);
  border-radius: 7px;
  background: var(--dc-paper, #ffffff);
  color: var(--dc-ink, #111111);
  font-size: 0.76rem;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color 150ms cubic-bezier(0.4, 0, 0.2, 1),
    border-color 150ms cubic-bezier(0.4, 0, 0.2, 1),
    color 150ms cubic-bezier(0.4, 0, 0.2, 1);
}

.merch-fulfill-btn--done {
  border-color: #16a34a;
  background: #f0fdf4;
  color: #166534;
}

.merch-press {
  transition: transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.merch-press:active:not(:disabled) {
  transform: scale(0.97);
}

@media (hover: hover) and (pointer: fine) {
  .merch-filter:hover:not(.merch-filter--active),
  .merch-fulfill-btn:hover:not(:disabled):not(.merch-fulfill-btn--done) {
    background: var(--dc-canvas, #f5f2e8);
    border-color: var(--dc-ink, #111111);
  }
}

@media (max-width: 640px) {
  .merch-search {
    min-width: 0;
    width: 100%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .merch-switch,
  .merch-switch__thumb,
  .merch-filter,
  .merch-fulfill-btn,
  .merch-press {
    transition: none;
  }

  .merch-press:active:not(:disabled) {
    transform: none;
  }
}
</style>
