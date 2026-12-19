<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { ACTIVE_ANNUAL_CONFERENCE_EDITION } from '@/src/annual-conference';
import AnnualConferenceNav from '@/src/components/AnnualConferenceNav.vue';
import AnnualConferenceRegistrationPass from '@/src/components/AnnualConferenceRegistrationPass.vue';

const route = useRoute();
const year = computed(() => String(route.params.year ?? ACTIVE_ANNUAL_CONFERENCE_EDITION.year));
</script>

<template>
  <main class="editorial-page">
    <div class="editorial-wrap pass-page-wrap">
      <AnnualConferenceNav :show-page-heading="false" />
      <AnnualConferenceRegistrationPass :year="year" />
    </div>
  </main>
</template>

<style scoped>
.pass-page-wrap {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 20px;
}

.pass-page-wrap > * {
  min-width: 0;
}
</style>
