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

const cropTarget = ref<AnnualConferenceWebsiteMerchItem | null>(null);
const cropSrc = ref<string | null>(null);
const cropObjectUrl = ref<string | null>(null);
const cropNaturalWidth = ref(0);
const cropNaturalHeight = ref(0);
const cropZoom = ref(1);
const cropOffsetX = ref(0);
const cropOffsetY = ref(0);
const cropDragging = ref(false);
const cropStageRef = ref<HTMLElement | null>(null);
const cropSaving = ref(false);
let dragStartX = 0;
let dragStartY = 0;
let dragStartOffsetX = 0;
let dragStartOffsetY = 0;

const CROP_OUTPUT_WIDTH = 960;
const CROP_OUTPUT_HEIGHT = 1080;

const itemDrafts = reactive<Record<string, { priceText: string; availableForSale: boolean }>>({});
const pickupLocationDraft = ref('Accra Digital Center');
const savingPickupLocation = ref(false);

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

watch(
  () => merchQuery.data.value?.pickupLocation,
  (nextLocation) => {
    if (typeof nextLocation === 'string' && nextLocation.trim()) {
      pickupLocationDraft.value = nextLocation.trim();
    }
  },
  { immediate: true },
);

async function onSavePickupLocation() {
  const trimmed = pickupLocationDraft.value.trim();

  if (trimmed.length < 2 || savingPickupLocation.value) {
    notify.error('Enter a pickup location (at least 2 characters).');

    return;
  }

  savingPickupLocation.value = true;
  try {
    const response = await updateAnnualConferenceWebsiteMerch(props.year, { pickupLocation: trimmed });

    queryClient.setQueryData(queryKeys.annualConferenceWebsiteMerch(props.year), response);
    pickupLocationDraft.value = response.pickupLocation;
    notify.success('Pickup location updated.');
  } catch (error) {
    notify.error(error instanceof Error ? error.message : 'Unable to save pickup location.');
  } finally {
    savingPickupLocation.value = false;
  }
}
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

function closeCropper() {
  if (cropObjectUrl.value) {
    URL.revokeObjectURL(cropObjectUrl.value);
    cropObjectUrl.value = null;
  }

  cropTarget.value = null;
  cropSrc.value = null;
  cropNaturalWidth.value = 0;
  cropNaturalHeight.value = 0;
  cropZoom.value = 1;
  cropOffsetX.value = 0;
  cropOffsetY.value = 0;
  cropDragging.value = false;
}

function openCropperWithUrl(item: AnnualConferenceWebsiteMerchItem, src: string, isObjectUrl: boolean) {
  closeCropper();

  const img = new Image();

  img.crossOrigin = 'anonymous';
  img.onload = () => {
    cropNaturalWidth.value = img.naturalWidth || CROP_OUTPUT_WIDTH;
    cropNaturalHeight.value = img.naturalHeight || CROP_OUTPUT_HEIGHT;
    cropTarget.value = item;
    cropSrc.value = src;
    if (isObjectUrl) cropObjectUrl.value = src;
  };
  img.onerror = () => {
    if (isObjectUrl) URL.revokeObjectURL(src);
    notify.error('Could not open image for adjustment.');
  };
  img.src = src;
}

function onImageSelected(item: AnnualConferenceWebsiteMerchItem, event: Event) {
  const input = event.target as HTMLInputElement | null;
  const file = input?.files?.[0];

  if (input) input.value = '';
  if (!file || busyItemId.value) return;

  const objectUrl = URL.createObjectURL(file);

  openCropperWithUrl(item, objectUrl, true);
}

async function onAdjustExistingImage(item: AnnualConferenceWebsiteMerchItem) {
  if (!item.imageUrl || busyItemId.value) return;

  busyItemId.value = item.id;
  try {
    const response = await fetch(item.imageUrl, { mode: 'cors', cache: 'no-store' });

    if (!response.ok) throw new Error('Unable to load current image.');
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);

    openCropperWithUrl(item, objectUrl, true);
  } catch (error) {
    notify.error(error instanceof Error ? error.message : 'Unable to open current image.');
  } finally {
    busyItemId.value = null;
  }
}

function onCropPointerDown(event: PointerEvent) {
  if (!cropStageRef.value) return;

  cropDragging.value = true;
  dragStartX = event.clientX;
  dragStartY = event.clientY;
  dragStartOffsetX = cropOffsetX.value;
  dragStartOffsetY = cropOffsetY.value;
  cropStageRef.value.setPointerCapture(event.pointerId);
}

function onCropPointerMove(event: PointerEvent) {
  if (!cropDragging.value || !cropStageRef.value) return;

  const rect = cropStageRef.value.getBoundingClientRect();
  const dx = ((event.clientX - dragStartX) / rect.width) * 100;
  const dy = ((event.clientY - dragStartY) / rect.height) * 100;

  cropOffsetX.value = Math.max(-60, Math.min(60, dragStartOffsetX + dx));
  cropOffsetY.value = Math.max(-60, Math.min(60, dragStartOffsetY + dy));
}

function onCropPointerUp(event: PointerEvent) {
  cropDragging.value = false;
  cropStageRef.value?.releasePointerCapture?.(event.pointerId);
}

function resetCrop() {
  cropZoom.value = 1;
  cropOffsetX.value = 0;
  cropOffsetY.value = 0;
}

const cropImageStyle = computed(() => {
  const nw = cropNaturalWidth.value;
  const nh = cropNaturalHeight.value;

  if (!nw || !nh) return {};

  const targetRatio = CROP_OUTPUT_WIDTH / CROP_OUTPUT_HEIGHT;
  const imgRatio = nw / nh;
  const baseWidthPct = imgRatio > targetRatio ? (imgRatio / targetRatio) * 100 : 100;
  const baseHeightPct = imgRatio > targetRatio ? 100 : (targetRatio / imgRatio) * 100;

  return {
    width: `${baseWidthPct}%`,
    height: `${baseHeightPct}%`,
    transform: `translate(-50%, -50%) translate(${cropOffsetX.value}%, ${cropOffsetY.value}%) scale(${cropZoom.value})`,
  };
});

async function applyAndUploadCrop() {
  const item = cropTarget.value;
  const src = cropSrc.value;

  if (!item || !src || cropSaving.value) return;

  cropSaving.value = true;
  busyItemId.value = item.id;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();

      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read image for upload.'));
      el.src = src;
    });

    const canvas = document.createElement('canvas');

    canvas.width = CROP_OUTPUT_WIDTH;
    canvas.height = CROP_OUTPUT_HEIGHT;
    const ctx = canvas.getContext('2d');

    if (!ctx) throw new Error('Canvas is unavailable in this browser.');

    const targetRatio = CROP_OUTPUT_WIDTH / CROP_OUTPUT_HEIGHT;
    const imgRatio = img.naturalWidth / img.naturalHeight;
    const drawW = (imgRatio > targetRatio ? CROP_OUTPUT_HEIGHT * imgRatio : CROP_OUTPUT_WIDTH) * cropZoom.value;
    const drawH = (imgRatio > targetRatio ? CROP_OUTPUT_HEIGHT : CROP_OUTPUT_WIDTH / imgRatio) * cropZoom.value;
    const centerX = (CROP_OUTPUT_WIDTH / 2) + ((cropOffsetX.value / 100) * CROP_OUTPUT_WIDTH);
    const centerY = (CROP_OUTPUT_HEIGHT / 2) + ((cropOffsetY.value / 100) * CROP_OUTPUT_HEIGHT);

    ctx.fillStyle = '#f5f2e8';
    ctx.fillRect(0, 0, CROP_OUTPUT_WIDTH, CROP_OUTPUT_HEIGHT);
    ctx.drawImage(img, centerX - (drawW / 2), centerY - (drawH / 2), drawW, drawH);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error('Could not export adjusted image.'))),
        'image/webp',
        0.9,
      );
    });

    const file = new File([blob], `${item.id}.webp`, { type: 'image/webp' });
    const response = await uploadAnnualConferenceWebsiteMerchImage(props.year, item.id, file);

    patchCachedItem(response.item);
    notify.success(`Updated image for ${item.name}.`);
    closeCropper();
  } catch (error) {
    notify.error(error instanceof Error ? error.message : 'Unable to upload merch image.');
  } finally {
    cropSaving.value = false;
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

    <form class="website-merch-location" @submit.prevent="onSavePickupLocation">
      <label class="website-merch-location__field">
        <span class="website-merch-pricing__label">Pickup location</span>
        <span class="website-merch-location__hint">Shown to buyers choosing self pickup or arranging their own rider (Bolt, Yango, Uber).</span>
        <div class="website-merch-location__row">
          <input
            v-model="pickupLocationDraft"
            type="text"
            maxlength="160"
            placeholder="Accra Digital Center"
            class="app-form-control website-merch-location__input"
            :disabled="savingPickupLocation"
          />
          <button
            type="submit"
            class="website-merch-pricing__save motion-press"
            :disabled="savingPickupLocation"
          >
            {{ savingPickupLocation ? 'Saving…' : 'Save location' }}
          </button>
        </div>
      </label>
    </form>

    <div v-if="items.length" class="website-merch-grid" aria-label="Website merch items">
      <article v-for="item in items" :key="item.id" class="website-merch-slot">
        <div class="website-merch-slot__preview">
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
              @click="onAdjustExistingImage(item)"
            >
              Adjust
            </button>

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
    <Teleport to="body">
      <div
        v-if="cropTarget && cropSrc"
        class="merch-crop-backdrop"
        role="dialog"
        aria-modal="true"
        :aria-label="`Adjust photo for ${cropTarget.name}`"
        @click.self="closeCropper"
      >
        <div class="merch-crop-modal">
          <div class="merch-crop-modal__head">
            <div>
              <p class="website-merch-card__eyebrow">Adjust framing</p>
              <h4>{{ cropTarget.name }}</h4>
            </div>
            <button
              type="button"
              class="website-merch-slot__remove motion-press"
              :disabled="cropSaving"
              @click="closeCropper"
            >
              Cancel
            </button>
          </div>

          <p class="merch-crop-hint">Drag the photo to reposition. This frame matches the live website card.</p>

          <div
            ref="cropStageRef"
            class="merch-crop-stage"
            :class="{ 'merch-crop-stage--dragging': cropDragging }"
            @pointerdown="onCropPointerDown"
            @pointermove="onCropPointerMove"
            @pointerup="onCropPointerUp"
            @pointercancel="onCropPointerUp"
          >
            <img :src="cropSrc" :alt="cropTarget.name" class="merch-crop-stage__img" :style="cropImageStyle" draggable="false" />
          </div>

          <div class="merch-crop-controls">
            <label class="merch-crop-zoom">
              <span>Zoom</span>
              <input v-model.number="cropZoom" type="range" min="1" max="3" step="0.02" />
              <span class="merch-crop-zoom__val">{{ cropZoom.toFixed(1) }}×</span>
            </label>
          </div>

          <div class="merch-crop-actions">
            <button
              type="button"
              class="website-merch-slot__remove motion-press"
              :disabled="cropSaving"
              @click="resetCrop"
            >
              Reset
            </button>
            <button
              type="button"
              class="website-merch-pricing__save motion-press"
              :disabled="cropSaving"
              @click="applyAndUploadCrop"
            >
              {{ cropSaving ? 'Saving…' : 'Save photo' }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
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

.website-merch-location {
  padding: 0.9rem;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--dc-paper, #ffffff);
}

.website-merch-location__field {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.website-merch-location__hint {
  font-size: 0.78rem;
  color: var(--dc-gray, #6f6c65);
}

.website-merch-location__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6rem;
  margin-top: 0.2rem;
}

.website-merch-location__input {
  flex: 1;
  min-width: 220px;
  min-height: 36px;
}

.website-merch-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.9rem;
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
  aspect-ratio: 4 / 4.5;
  background: #f5f3ee;
  border-bottom: 1px solid var(--border-subtle);
  overflow: hidden;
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

.merch-crop-backdrop {
  position: fixed;
  inset: 0;
  z-index: 120;
  display: grid;
  place-items: center;
  padding: 1rem;
  background: rgba(17, 17, 17, 0.45);
  backdrop-filter: blur(2px);
}

.merch-crop-modal {
  width: min(100%, 420px);
  border: 2px solid var(--dc-ink, #111111);
  border-radius: 12px;
  padding: 1rem;
  background: var(--dc-paper, #ffffff);
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.merch-crop-modal__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
}

.merch-crop-modal__head h4 {
  margin: 0.15rem 0 0;
  color: var(--dc-ink, #111111);
  font-size: 1rem;
  font-weight: 700;
}

.merch-crop-hint {
  margin: 0;
  font-size: 0.78rem;
  color: var(--dc-gray, #6f6c65);
}

.merch-crop-stage {
  position: relative;
  width: 100%;
  aspect-ratio: 4 / 4.5;
  overflow: hidden;
  border: 1px solid var(--dc-border, #d6d2c8);
  border-radius: 8px;
  background: #f5f2e8;
  cursor: grab;
  touch-action: none;
  user-select: none;
}

.merch-crop-stage--dragging {
  cursor: grabbing;
}

.merch-crop-stage__img {
  position: absolute;
  top: 50%;
  left: 50%;
  max-width: none;
  max-height: none;
  pointer-events: none;
  user-select: none;
}

.merch-crop-controls {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.merch-crop-zoom {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 0.65rem;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--dc-gray, #6f6c65);
}

.merch-crop-zoom input[type='range'] {
  flex: 1;
  accent-color: var(--dc-pink, #e8117f);
}

.merch-crop-zoom__val {
  min-width: 2.5rem;
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--dc-ink, #111111);
}

.merch-crop-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.5rem;
  padding-top: 0.5rem;
  border-top: 1px solid var(--dc-border, #d6d2c8);
}

@media (max-width: 780px) {
  .website-merch-location {
  padding: 0.9rem;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--dc-paper, #ffffff);
}

.website-merch-location__field {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.website-merch-location__hint {
  font-size: 0.78rem;
  color: var(--dc-gray, #6f6c65);
}

.website-merch-location__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6rem;
  margin-top: 0.2rem;
}

.website-merch-location__input {
  flex: 1;
  min-width: 220px;
  min-height: 36px;
}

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
