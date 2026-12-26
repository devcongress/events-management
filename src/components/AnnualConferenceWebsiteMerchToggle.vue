<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import {
  clearAnnualConferenceWebsiteMerchImage,
  fetchAnnualConferenceWebsiteMerch,
  fetchAnnualConferenceWebsiteMerchOrders,
  fulfillAnnualConferenceWebsiteMerchOrder,
  queryKeys,
  updateAnnualConferenceWebsiteMerch,
  updateAnnualConferenceWebsiteMerchItem,
  uploadAnnualConferenceWebsiteMerchImage,
  type AnnualConferenceMerchOrder,
  type AnnualConferenceMerchOrdersResponse,
  type AnnualConferenceWebsiteMerchItem,
  type AnnualConferenceWebsiteMerchResponse,
} from '@/src/lib/api';
import { notify } from '@/src/lib/notify';

const props = withDefaults(defineProps<{
  year: string;
  showOrders?: boolean;
  showHeader?: boolean;
}>(), {
  showOrders: true,
  showHeader: true,
});

const queryClient = useQueryClient();
const busyItemId = ref<string | null>(null);
const savingPricingItemId = ref<string | null>(null);
const fulfillingOrderId = ref<string | null>(null);

const itemDrafts = reactive<Record<string, { priceText: string; availableForSale: boolean }>>({});

const merchQuery = useQuery({
  queryKey: computed(() => queryKeys.annualConferenceWebsiteMerch(props.year)),
  queryFn: () => fetchAnnualConferenceWebsiteMerch(props.year),
});

const ordersQuery = useQuery({
  queryKey: computed(() => queryKeys.annualConferenceWebsiteMerchOrders(props.year)),
  queryFn: () => fetchAnnualConferenceWebsiteMerchOrders(props.year),
  enabled: computed(() => props.showOrders),
});

const toggleMutation = useMutation({
  mutationFn: (visible: boolean) => updateAnnualConferenceWebsiteMerch(props.year, visible),
  onSuccess: (data: AnnualConferenceWebsiteMerchResponse) => {
    queryClient.setQueryData(queryKeys.annualConferenceWebsiteMerch(props.year), data);
    notify.success(
      data.visible
        ? 'Merch section is now live on the DevCon26 website.'
        : 'Merch section is now hidden on the DevCon26 website.',
    );
  },
  onError: (error: unknown) => {
    const message = error instanceof Error ? error.message : 'Unable to update merch visibility.';

    notify.error(message);
  },
});

const isVisible = computed(() => merchQuery.data.value?.visible === true);
const isBusy = computed(() => merchQuery.isLoading.value || toggleMutation.isPending.value);
const items = computed<AnnualConferenceWebsiteMerchItem[]>(() => merchQuery.data.value?.items ?? []);
const paidOrders = computed<AnnualConferenceMerchOrder[]>(() => (
  (ordersQuery.data.value?.orders ?? []).filter((order) => order.status === 'paid')
));

function formatPriceInput(priceMinor: number | null): string {
  if (priceMinor === null || !Number.isFinite(priceMinor)) return '';

  return (priceMinor / 100).toFixed(2);
}

function formatGhs(minor: number): string {
  return `GHS ${(minor / 100).toFixed(2)}`;
}

watch(
  items,
  (nextItems) => {
    for (const item of nextItems) {
      itemDrafts[item.id] = {
        priceText: formatPriceInput(item.priceMinor),
        availableForSale: item.availableForSale,
      };
    }
  },
  { immediate: true },
);

const statusSummary = computed(() => {
  if (merchQuery.isLoading.value) return 'Checking current website setting…';
  if (merchQuery.isError.value) return 'Could not load current merch setting.';

  return isVisible.value
    ? 'Shown on devcongress.org/devcon26 immediately.'
    : 'Hidden on devcongress.org/devcon26 until you turn it on.';
});

function patchCachedItem(updated: AnnualConferenceWebsiteMerchItem) {
  const current = queryClient.getQueryData<AnnualConferenceWebsiteMerchResponse>(
    queryKeys.annualConferenceWebsiteMerch(props.year),
  );

  if (!current) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.annualConferenceWebsiteMerch(props.year) });

    return;
  }

  queryClient.setQueryData<AnnualConferenceWebsiteMerchResponse>(
    queryKeys.annualConferenceWebsiteMerch(props.year),
    {
      ...current,
      items: current.items.map((item) => (item.id === updated.id ? updated : item)),
    },
  );
}

function patchCachedOrder(updated: AnnualConferenceMerchOrder) {
  const current = queryClient.getQueryData<AnnualConferenceMerchOrdersResponse>(
    queryKeys.annualConferenceWebsiteMerchOrders(props.year),
  );

  if (!current) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.annualConferenceWebsiteMerchOrders(props.year) });

    return;
  }

  queryClient.setQueryData<AnnualConferenceMerchOrdersResponse>(
    queryKeys.annualConferenceWebsiteMerchOrders(props.year),
    {
      ...current,
      orders: current.orders.map((order) => (order.id === updated.id ? updated : order)),
    },
  );
}

function toggleMerchVisibility() {
  if (isBusy.value || merchQuery.isError.value) return;
  toggleMutation.mutate(!isVisible.value);
}

async function onImageSelected(item: AnnualConferenceWebsiteMerchItem, event: Event) {
  const input = event.target as HTMLInputElement | null;
  const file = input?.files?.[0];

  if (input) input.value = '';
  if (!file || busyItemId.value) return;

  busyItemId.value = item.id;
  try {
    const response = await uploadAnnualConferenceWebsiteMerchImage(props.year, item.id, file);

    patchCachedItem(response.item);
    notify.success(`Updated image for ${item.name}.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to upload merch image.';

    notify.error(message);
  } finally {
    busyItemId.value = null;
  }
}

async function onClearImage(item: AnnualConferenceWebsiteMerchItem) {
  if (!item.imageUrl || busyItemId.value) return;

  busyItemId.value = item.id;
  try {
    const response = await clearAnnualConferenceWebsiteMerchImage(props.year, item.id);

    patchCachedItem(response.item);
    notify.success(`Removed image for ${item.name}.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to remove merch image.';

    notify.error(message);
  } finally {
    busyItemId.value = null;
  }
}

function parsePriceMinor(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim();

  if (!trimmed) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return 'invalid';

  const minor = Math.round(Number(trimmed) * 100);

  if (!Number.isSafeInteger(minor) || minor < 0 || minor > 100_000_000) return 'invalid';

  return minor;
}

async function onSaveItemPricing(item: AnnualConferenceWebsiteMerchItem) {
  if (savingPricingItemId.value) return;
  const draft = itemDrafts[item.id];

  if (!draft) return;

  const parsedPrice = parsePriceMinor(draft.priceText);

  if (parsedPrice === 'invalid') {
    notify.error('Enter a valid GHS price such as 150.00.');

    return;
  }

  savingPricingItemId.value = item.id;
  try {
    const response = await updateAnnualConferenceWebsiteMerchItem(props.year, item.id, {
      priceMinor: parsedPrice,
      availableForSale: draft.availableForSale,
    });

    patchCachedItem(response.item);
    itemDrafts[item.id] = {
      priceText: formatPriceInput(response.item.priceMinor),
      availableForSale: response.item.availableForSale,
    };
    notify.success(`Saved pricing for ${item.name}.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to save merch pricing.';

    notify.error(message);
  } finally {
    savingPricingItemId.value = null;
  }
}

async function onToggleFulfilled(order: AnnualConferenceMerchOrder) {
  if (fulfillingOrderId.value) return;

  const nextFulfilled = !order.fulfilledAt;

  fulfillingOrderId.value = order.id;
  try {
    const response = await fulfillAnnualConferenceWebsiteMerchOrder(props.year, order.id, nextFulfilled);

    patchCachedOrder(response.order);
    notify.success(
      nextFulfilled
        ? `Marked ${order.pickupCode} as picked up.`
        : `Cleared pickup status for ${order.pickupCode}.`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to update pickup status.';

    notify.error(message);
  } finally {
    fulfillingOrderId.value = null;
  }
}
</script>

<template>
  <section class="website-merch-card" aria-labelledby="website-merch-title">
    <div v-if="showHeader" class="website-merch-card__header">
      <div class="website-merch-card__copy">
        <p class="website-merch-card__eyebrow">Website visibility</p>
        <h3 id="website-merch-title">Show merch on website</h3>
        <p class="website-merch-card__status">{{ statusSummary }}</p>
      </div>

      <div class="website-merch-card__control">
        <span
          class="website-merch-card__badge"
          :class="{ 'website-merch-card__badge--live': isVisible }"
        >
          {{ isVisible ? 'Live' : 'Hidden' }}
        </span>
        <button
          type="button"
          role="switch"
          class="website-merch-switch motion-press"
          :class="{ 'website-merch-switch--on': isVisible }"
          :aria-checked="isVisible"
          :aria-label="isVisible ? 'Hide merch on website' : 'Show merch on website'"
          :disabled="isBusy || merchQuery.isError.value"
          @click="toggleMerchVisibility"
        >
          <span class="website-merch-switch__thumb" aria-hidden="true" />
        </button>
      </div>
    </div>

    <div v-if="items.length" class="website-merch-grid" aria-label="Website merch items">
      <article v-for="(item, index) in items" :key="item.id" class="website-merch-slot">
        <div class="website-merch-slot__preview">
          <span class="website-merch-slot__order">0{{ index + 1 }}</span>
          <img
            v-if="item.imageUrl"
            :src="item.imageUrl"
            :alt="item.name"
            class="website-merch-slot__img"
          />
          <span v-else class="website-merch-slot__empty">
            {{ item.kind === 'tote' ? 'Tote bag photo' : 'T-shirt photo' }}
          </span>
        </div>

        <div class="website-merch-slot__body">
          <h4>{{ item.name }}</h4>
          <div class="website-merch-slot__actions">
            <label
              class="website-merch-slot__upload motion-press"
              :class="{ 'website-merch-slot__upload--disabled': busyItemId !== null }"
            >
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                class="sr-only"
                :disabled="busyItemId !== null"
                @change="onImageSelected(item, $event)"
              />
              <span>{{ busyItemId === item.id ? 'Saving…' : item.imageUrl ? 'Replace photo' : 'Upload photo' }}</span>
            </label>

            <button
              v-if="item.imageUrl"
              type="button"
              class="website-merch-slot__remove motion-press"
              :disabled="busyItemId !== null"
              @click="onClearImage(item)"
            >
              Remove
            </button>
          </div>

          <form
            v-if="itemDrafts[item.id]"
            class="website-merch-pricing"
            @submit.prevent="onSaveItemPricing(item)"
          >
            <label class="website-merch-pricing__field">
              <span class="website-merch-pricing__label">Price (GHS)</span>
              <input
                v-model="itemDrafts[item.id].priceText"
                type="text"
                inputmode="decimal"
                placeholder="150.00"
                class="app-form-control website-merch-pricing__input"
                :disabled="savingPricingItemId !== null"
              />
            </label>

            <div class="website-merch-pricing__row">
              <label class="website-merch-pricing__check">
                <input
                  v-model="itemDrafts[item.id].availableForSale"
                  type="checkbox"
                  class="website-merch-pricing__checkbox"
                  :disabled="savingPricingItemId !== null"
                />
                <span>Available to buy</span>
              </label>

              <button
                type="submit"
                class="website-merch-pricing__save motion-press"
                :disabled="savingPricingItemId !== null"
              >
                {{ savingPricingItemId === item.id ? 'Saving…' : 'Save' }}
              </button>
            </div>
          </form>
        </div>
      </article>
    </div>

    <div v-if="showOrders" class="website-merch-orders" aria-labelledby="website-merch-orders-title">
      <div class="website-merch-orders__header">
        <div>
          <p class="website-merch-card__eyebrow">Orders & pickup</p>
          <h4 id="website-merch-orders-title">Merch orders</h4>
        </div>
        <span class="website-merch-orders__count">
          {{ paidOrders.length }} paid
        </span>
      </div>

      <p v-if="ordersQuery.isLoading.value" class="website-merch-orders__empty">
        Loading merch orders…
      </p>
      <p v-else-if="ordersQuery.isError.value" class="website-merch-orders__empty">
        Could not load merch orders.
      </p>
      <p v-else-if="paidOrders.length === 0" class="website-merch-orders__empty">
        No paid merch orders yet.
      </p>

      <ul v-else class="website-merch-orders__list">
        <li v-for="order in paidOrders" :key="order.id" class="website-merch-order">
          <div class="website-merch-order__main">
            <div class="website-merch-order__top">
              <code class="website-merch-order__code">{{ order.pickupCode }}</code>
              <span v-if="order.paymentMode === 'test'" class="website-merch-order__test-pill">Test</span>
              <span class="website-merch-order__total">{{ formatGhs(order.totalMinor) }}</span>
            </div>
            <p class="website-merch-order__buyer">
              <strong>{{ order.buyerName }}</strong>
              · {{ order.buyerEmail }}
              · {{ order.buyerPhone }}
            </p>
            <p class="website-merch-order__items">
              <span v-for="(line, idx) in order.items" :key="`${order.id}-${idx}`">
                {{ line.quantity }}× {{ line.item_name }}<template v-if="line.size"> ({{ line.size }})</template><template v-if="idx < order.items.length - 1">, </template>
              </span>
            </p>
          </div>

          <div class="website-merch-order__actions">
            <button
              type="button"
              class="website-merch-order__fulfill motion-press"
              :class="{ 'website-merch-order__fulfill--done': Boolean(order.fulfilledAt) }"
              :disabled="fulfillingOrderId !== null"
              @click="onToggleFulfilled(order)"
            >
              {{
                fulfillingOrderId === order.id
                  ? 'Updating…'
                  : order.fulfilledAt
                    ? 'Picked up'
                    : 'Mark picked up'
              }}
            </button>
          </div>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.website-merch-card {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  margin-top: 1.5rem;
  padding: 1.15rem 1.35rem;
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  background: var(--surface-warm);
}

.website-merch-card__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 1rem 1.5rem;
}

.website-merch-card__copy {
  min-width: 0;
  flex: 1 1 16rem;
}

.website-merch-card__eyebrow {
  margin: 0 0 0.2rem;
  color: #667782;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.website-merch-card__copy h3 {
  margin: 0;
  color: #1f2428;
  font-size: 1rem;
  font-weight: 700;
  line-height: 1.3;
}

.website-merch-card__status {
  margin: 0.25rem 0 0;
  color: #53626c;
  font-size: 0.875rem;
  line-height: 1.4;
}

.website-merch-card__control {
  display: inline-flex;
  align-items: center;
  gap: 0.75rem;
}

.website-merch-card__badge {
  display: inline-flex;
  align-items: center;
  padding: 0.2rem 0.55rem;
  border-radius: 999px;
  background: #e5e8eb;
  color: #46525b;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  transition: background-color 180ms cubic-bezier(0.16, 1, 0.3, 1), color 180ms cubic-bezier(0.16, 1, 0.3, 1);
}

.website-merch-card__badge--live {
  background: #d8f3e3;
  color: #145a32;
}

.website-merch-switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 52px;
  height: 30px;
  padding: 3px;
  border: 1px solid #aeb8bf;
  border-radius: 999px;
  background: #d7dde2;
  cursor: pointer;
  transition:
    background-color 180ms cubic-bezier(0.16, 1, 0.3, 1),
    border-color 180ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.website-merch-switch--on {
  border-color: #187a42;
  background: #1d8f4e;
}

.website-merch-switch:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.website-merch-switch:active:not(:disabled) {
  transform: scale(0.97);
}

.website-merch-switch:focus-visible {
  outline: 2px solid #1f2428;
  outline-offset: 2px;
}

.website-merch-switch__thumb {
  width: 22px;
  height: 22px;
  border-radius: 999px;
  background: #ffffff;
  box-shadow: 0 1px 2px rgb(0 0 0 / 22%);
  transform: translateX(0);
  transition: transform 200ms cubic-bezier(0.34, 1.56, 0.64, 1);
}

.website-merch-switch--on .website-merch-switch__thumb {
  transform: translateX(22px);
}

.website-merch-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.9rem;
  padding-top: 1rem;
  border-top: 1px solid var(--border-subtle);
}

.website-merch-slot {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: #ffffff;
}

.website-merch-slot__preview {
  position: relative;
  display: grid;
  place-items: center;
  aspect-ratio: 4 / 3;
  background: #f5f3ee;
  border-bottom: 1px solid var(--border-subtle);
  overflow: hidden;
}

.website-merch-slot__order {
  position: absolute;
  top: 0.45rem;
  left: 0.55rem;
  z-index: 1;
  padding: 0.1rem 0.35rem;
  border-radius: 4px;
  background: rgb(255 255 255 / 86%);
  color: #53626c;
  font-size: 0.7rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.website-merch-slot__img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.website-merch-slot__empty {
  color: #7c8992;
  font-size: 0.8rem;
  font-weight: 500;
}

.website-merch-slot__body {
  display: flex;
  flex-direction: column;
  gap: 0.7rem;
  padding: 0.8rem;
}

.website-merch-slot__body h4 {
  margin: 0;
  color: #1f2428;
  font-size: 0.875rem;
  font-weight: 600;
  line-height: 1.3;
}

.website-merch-slot__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.website-merch-slot__upload,
.website-merch-slot__remove,
.website-merch-pricing__save,
.website-merch-order__fulfill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 34px;
  padding: 0.25rem 0.7rem;
  border-radius: 6px;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 160ms cubic-bezier(0.16, 1, 0.3, 1), border-color 160ms cubic-bezier(0.16, 1, 0.3, 1), transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.website-merch-slot__upload {
  border: 1px solid var(--dc-ink, #111111);
  background: var(--dc-paper, #ffffff);
  color: var(--dc-ink, #111111);
}

.website-merch-slot__upload--disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.website-merch-slot__remove {
  border: 1px solid var(--border-subtle);
  background: transparent;
  color: #53626c;
}

.website-merch-slot__remove:disabled,
.website-merch-pricing__save:disabled,
.website-merch-order__fulfill:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.website-merch-pricing {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  padding-top: 0.65rem;
  border-top: 1px solid var(--border-subtle);
}

.website-merch-pricing__field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.website-merch-pricing__label {
  color: #53626c;
  font-size: 0.75rem;
  font-weight: 600;
}

.website-merch-pricing__input {
  width: 100%;
  min-height: 36px;
  padding: 0.35rem 0.55rem;
  border: 1px solid var(--border-subtle);
  border-radius: 6px;
  background: #ffffff;
  color: #1f2428;
  font-size: 1rem;
  font-variant-numeric: tabular-nums;
}

.website-merch-pricing__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.website-merch-pricing__check {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  color: #1f2428;
  font-size: 0.82rem;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}

.website-merch-pricing__checkbox {
  appearance: none;
  -webkit-appearance: none;
  width: 18px;
  height: 18px;
  flex: none;
  margin: 0;
  border: 1.5px solid var(--dc-border, #cfc9bc);
  border-radius: 5px;
  background-color: #ffffff;
  background-position: center;
  background-repeat: no-repeat;
  background-size: 12px 12px;
  cursor: pointer;
  transition: background-color 140ms cubic-bezier(0.4, 0, 0.2, 1), border-color 140ms cubic-bezier(0.4, 0, 0.2, 1);
}

.website-merch-pricing__checkbox:checked {
  border-color: var(--dc-pink, #e8117f);
  background-color: var(--dc-pink, #e8117f);
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none'%3E%3Cpath d='M2.5 6.2 5 8.7 9.5 3.3' stroke='%23ffffff' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
}

.website-merch-pricing__checkbox:focus-visible {
  outline: 2px solid var(--dc-pink, #e8117f);
  outline-offset: 2px;
}

.website-merch-pricing__checkbox:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.website-merch-pricing__save {
  flex: none;
  border: 2px solid var(--dc-ink, #111111);
  background: var(--dc-yellow, #f9e44c);
  color: var(--dc-ink, #111111);
}

.website-merch-orders {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding-top: 1rem;
  border-top: 1px solid var(--border-subtle);
}

.website-merch-orders__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.website-merch-orders__header h4 {
  margin: 0;
  color: #1f2428;
  font-size: 0.95rem;
  font-weight: 700;
}

.website-merch-orders__count {
  padding: 0.15rem 0.55rem;
  border-radius: 999px;
  background: #e5e8eb;
  color: #46525b;
  font-size: 0.75rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.website-merch-orders__empty {
  margin: 0;
  color: #53626c;
  font-size: 0.875rem;
}

.website-merch-orders__list {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.website-merch-order {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem 1rem;
  padding: 0.8rem 0.95rem;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: #ffffff;
}

.website-merch-order__main {
  min-width: 0;
  flex: 1 1 18rem;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.website-merch-order__top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.website-merch-order__code {
  padding: 0.1rem 0.45rem;
  border-radius: 4px;
  background: #f5f3ee;
  color: #1f2428;
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.04em;
}

.website-merch-order__test-pill {
  padding: 0.1rem 0.4rem;
  border-radius: 4px;
  background: #fef3c7;
  color: #92400e;
  font-size: 0.7rem;
  font-weight: 700;
  text-transform: uppercase;
}

.website-merch-order__total {
  color: #1f2428;
  font-size: 0.85rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.website-merch-order__buyer,
.website-merch-order__items {
  margin: 0;
  color: #53626c;
  font-size: 0.82rem;
  line-height: 1.4;
}

.website-merch-order__items {
  color: #1f2428;
}

.website-merch-order__fulfill {
  border: 1px solid #1f2428;
  background: #1f2428;
  color: #ffffff;
}

.website-merch-order__fulfill--done {
  border-color: #187a42;
  background: #d8f3e3;
  color: #145a32;
}

@media (hover: hover) and (pointer: fine) {
  .website-merch-switch:hover:not(:disabled) {
    border-color: #667782;
  }

  .website-merch-switch--on:hover:not(:disabled) {
    border-color: #125c32;
  }

  .website-merch-slot__upload:hover:not(.website-merch-slot__upload--disabled),
  .website-merch-order__fulfill:hover:not(:disabled):not(.website-merch-order__fulfill--done) {
    background: var(--dc-canvas, #f5f2e8);
  }

  .website-merch-slot__remove:hover:not(:disabled) {
    background: var(--dc-canvas, #f5f2e8);
  }

  .website-merch-pricing__save:hover:not(:disabled) {
    background: #f3d72c;
  }
}

@media (max-width: 780px) {
  .website-merch-grid {
    grid-template-columns: 1fr;
  }
}

@media (prefers-reduced-motion: reduce) {
  .website-merch-card__badge,
  .website-merch-switch,
  .website-merch-switch__thumb,
  .website-merch-slot__upload,
  .website-merch-slot__remove,
  .website-merch-pricing__save,
  .website-merch-order__fulfill {
    transition: none;
  }
}
</style>
