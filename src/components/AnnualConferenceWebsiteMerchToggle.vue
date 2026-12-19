<script setup lang="ts">
import { computed, ref } from 'vue';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import {
  clearAnnualConferenceWebsiteMerchImage,
  fetchAnnualConferenceWebsiteMerch,
  queryKeys,
  updateAnnualConferenceWebsiteMerch,
  uploadAnnualConferenceWebsiteMerchImage,
  type AnnualConferenceWebsiteMerchItem,
  type AnnualConferenceWebsiteMerchResponse,
} from '@/src/lib/api';
import { notify } from '@/src/lib/notify';

const props = defineProps<{
  year: string;
}>();

const queryClient = useQueryClient();
const busyItemId = ref<string | null>(null);

const merchQuery = useQuery({
  queryKey: computed(() => queryKeys.annualConferenceWebsiteMerch(props.year)),
  queryFn: () => fetchAnnualConferenceWebsiteMerch(props.year),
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
</script>

<template>
  <section class="website-merch-card" aria-labelledby="website-merch-title">
    <div class="website-merch-card__header">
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

    <div v-if="items.length" class="website-merch-grid" aria-label="Website merch item photos">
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
        </div>
      </article>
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
  gap: 0.6rem;
  padding: 0.75rem;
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
.website-merch-slot__remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 32px;
  padding: 0.25rem 0.65rem;
  border-radius: 6px;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 160ms cubic-bezier(0.16, 1, 0.3, 1), transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.website-merch-slot__upload {
  border: 1px solid #1f2428;
  background: #1f2428;
  color: #ffffff;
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

.website-merch-slot__remove:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

@media (hover: hover) and (pointer: fine) {
  .website-merch-switch:hover:not(:disabled) {
    border-color: #667782;
  }

  .website-merch-switch--on:hover:not(:disabled) {
    border-color: #125c32;
  }

  .website-merch-slot__upload:hover:not(.website-merch-slot__upload--disabled) {
    background: #353d44;
  }

  .website-merch-slot__remove:hover:not(:disabled) {
    background: #f2f4f6;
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
  .website-merch-slot__remove {
    transition: none;
  }
}
</style>
