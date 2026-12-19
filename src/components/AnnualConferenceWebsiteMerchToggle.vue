<script setup lang="ts">
import { computed } from 'vue';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import {
  fetchAnnualConferenceWebsiteMerch,
  queryKeys,
  updateAnnualConferenceWebsiteMerch,
  type AnnualConferenceWebsiteMerchResponse,
} from '@/src/lib/api';
import { notify } from '@/src/lib/notify';

const props = defineProps<{
  year: string;
}>();

const queryClient = useQueryClient();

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

const statusSummary = computed(() => {
  if (merchQuery.isLoading.value) return 'Checking current website setting…';
  if (merchQuery.isError.value) return 'Could not load current merch setting.';

  return isVisible.value
    ? 'Shown on devcongress.org/devcon26 immediately.'
    : 'Hidden on devcongress.org/devcon26 until you turn it on.';
});

function toggleMerchVisibility() {
  if (isBusy.value || merchQuery.isError.value) return;
  toggleMutation.mutate(!isVisible.value);
}
</script>

<template>
  <section class="website-merch-card" aria-labelledby="website-merch-title">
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
  </section>
</template>

<style scoped>
.website-merch-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 1rem 1.5rem;
  margin-top: 1.5rem;
  padding: 1.15rem 1.35rem;
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  background: var(--surface-warm);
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

@media (hover: hover) and (pointer: fine) {
  .website-merch-switch:hover:not(:disabled) {
    border-color: #667782;
  }

  .website-merch-switch--on:hover:not(:disabled) {
    border-color: #125c32;
  }
}

@media (prefers-reduced-motion: reduce) {
  .website-merch-card__badge,
  .website-merch-switch,
  .website-merch-switch__thumb {
    transition: none;
  }
}
</style>
