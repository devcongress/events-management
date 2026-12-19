<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { annualConferencePath } from '@/src/annual-conference';
import WorkspaceSectionNav from '@/src/components/WorkspaceSectionNav.vue';

const props = defineProps<{
  active: 'summary' | 'check-in' | 'form' | 'emails' | 'blasts' | 'community';
  sections: readonly string[];
}>();
const route = useRoute();
const year = computed(() => String(route.params.year ?? '2026'));
const tabs = computed(() => [
    { key: 'summary', label: 'Summary', icon: 'summary' },
    { key: 'check-in', label: 'Check-in', icon: 'check-in' },
    { key: 'form', label: 'Form & capacity', icon: 'form' },
    { key: 'emails', label: 'Emails', icon: 'emails' },
    { key: 'community', label: 'Community seats', icon: 'community' },
    { key: 'blasts', label: 'Blasts', icon: 'blasts' },
].filter((tab) => props.sections.includes(tab.key)));
const sectionItems = computed(() => tabs.value.map(tab => ({
  ...tab,
  to: { path: annualConferencePath('registrations', year.value), query: { section: tab.key } },
})));
</script>

<template>
  <header class="registration-page-header">
    <h1>Registration</h1>
    <p>Manage capacity, check-in, and confirmations for DevCon{{ year.slice(-2) }}.</p>
  </header>
  <WorkspaceSectionNav :active="active" label="Registration sections" :items="sectionItems">
    <template #icon="{ item: tab }">
      <svg class="registration-workspace-tab-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <template v-if="tab.icon === 'summary'">
          <rect x="3" y="3" width="5.5" height="5.5" rx="1" /><rect x="11.5" y="3" width="5.5" height="5.5" rx="1" />
          <rect x="3" y="11.5" width="5.5" height="5.5" rx="1" /><rect x="11.5" y="11.5" width="5.5" height="5.5" rx="1" />
        </template>
        <template v-else-if="tab.icon === 'check-in'">
          <path d="M3.5 7V5a1.5 1.5 0 0 1 1.5-1.5h2M13 3.5h2A1.5 1.5 0 0 1 16.5 5v2M16.5 13v2a1.5 1.5 0 0 1-1.5 1.5h-2M7 16.5H5A1.5 1.5 0 0 1 3.5 15v-2" />
          <path d="m7.25 10.25 2 2 3.75-4" />
        </template>
        <template v-else-if="tab.icon === 'form'">
          <rect x="4" y="2.75" width="12" height="14.5" rx="1.5" /><path d="M7 7h6M7 10.25h6M7 13.5h3.5" />
        </template>
        <template v-else-if="tab.icon === 'emails'">
          <rect x="2.75" y="4.25" width="14.5" height="11.5" rx="1.5" /><path d="m3.75 5.5 6.25 5 6.25-5" />
        </template>
        <template v-else-if="tab.icon === 'community'">
          <circle cx="7" cy="6" r="2" /><circle cx="13.5" cy="7" r="1.75" /><path d="M3.5 16c.3-2.6 1.6-4 3.5-4s3.2 1.4 3.5 4M11.5 12.5c1.8-.6 4 .3 4.5 3.5" />
        </template>
        <template v-else><path d="m3 10.75 10.25-5v8.5L3 10.75Z" /><path d="M13.25 8.25h1.25a2.5 2.5 0 0 1 0 5h-1.25M6.25 12.25l.75 4" /></template>
      </svg>
    </template>
  </WorkspaceSectionNav>
</template>

<style scoped src="@/src/styles/registration-workspace.css"></style>
