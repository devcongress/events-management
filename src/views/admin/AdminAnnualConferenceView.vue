<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useQuery } from '@tanstack/vue-query';
import { useRoute, useRouter } from 'vue-router';
import VolunteerBadge from '@/src/components/VolunteerBadge.vue';
import AnnualConferenceNav from '@/src/components/AnnualConferenceNav.vue';
import AnnualConferenceWebsiteMerchToggle from '@/src/components/AnnualConferenceWebsiteMerchToggle.vue';
import NaviiAvatar from '@/src/components/NaviiAvatar.vue';
import { annualConferenceOwnerAvatarSeed, annualConferenceOwnerAvatarSeeds } from '@/lib/annual-conference-owner-avatar';
import BoneyardPageSkeleton from '@/src/components/ui/BoneyardPageSkeleton.vue';
import {
  ANNUAL_CONFERENCE_STATUS_LABELS,
  createAnnualConferenceOwnerDirectory,
  summarizeAnnualConferenceDependencies,
  summarizeAnnualConferenceTasksByOwner,
  summarizeAnnualConferenceWorkPlan,
  type AnnualConferenceTask,
} from '@/lib/annual-conference-work-plan';
import {
  ACTIVE_ANNUAL_CONFERENCE_EDITION,
  annualConferencePath,
  canCreateConferenceBadge,
  canManageWebsiteMerch as canManageConferenceWebsiteMerch,
} from '@/src/annual-conference';
import { fetchAdminOrganizers, fetchAdminSession, fetchAnnualConferenceWorkPlan, queryKeys } from '@/src/lib/api';

const route = useRoute();
const router = useRouter();
const year = computed(() => String(route.params.year ?? ACTIVE_ANNUAL_CONFERENCE_EDITION.year));
const factsOpen = ref(false);
const factsDisclosure = ref<HTMLElement | null>(null);
const factsTrigger = ref<HTMLButtonElement | null>(null);
const workPlanQuery = useQuery({
  queryKey: computed(() => queryKeys.annualConferenceWorkPlan(year.value)),
  queryFn: () => fetchAnnualConferenceWorkPlan(year.value),
});

const tasks = computed(() => workPlanQuery.data.value?.tasks ?? []);
const edition = computed(() => workPlanQuery.data.value?.edition);
const summary = computed(() => summarizeAnnualConferenceWorkPlan(tasks.value));
const dependencySummary = computed(() => summarizeAnnualConferenceDependencies(tasks.value));
const assignedAccess = computed(() => workPlanQuery.data.value?.permissions.access_scope === 'assigned');
const sessionQuery = useQuery({
  queryKey: queryKeys.adminSession,
  queryFn: fetchAdminSession,
});
const badgeEligible = computed(() => sessionQuery.data.value?.authenticated === true
  && canCreateConferenceBadge(year.value, sessionQuery.data.value.user?.role));
const canManageWebsiteMerch = computed(() => sessionQuery.data.value?.authenticated === true
  && canManageConferenceWebsiteMerch(year.value, sessionQuery.data.value.user?.role));
const badgeSelected = computed(() => route.query.section === 'badge' && badgeEligible.value);
const badgeVisited = ref(false);

watch([year, () => sessionQuery.data.value?.user?.email], () => {
  badgeVisited.value = badgeSelected.value;
}, { flush: 'sync' });
watch(badgeSelected, (selected) => {
  if (selected) {
    badgeVisited.value = true;
    closeFacts();
  }
}, { immediate: true });
watch([() => route.query.section, year, () => sessionQuery.data.value], ([section, currentYear, session]) => {
  if (section === 'badge' && session && (!session.authenticated || !canCreateConferenceBadge(currentYear, session.user?.role))) {
    const query = { ...route.query };

    delete query.section;
    void router.replace({ path: route.path, query });
  }
}, { immediate: true });
const loadingAssignedAccess = computed(() => assignedAccess.value || (
  !workPlanQuery.data.value && sessionQuery.data.value?.user?.role === 'volunteer'
));
const organizersQuery = useQuery({
  queryKey: queryKeys.adminOrganizers,
  queryFn: fetchAdminOrganizers,
  enabled: computed(() => Boolean(workPlanQuery.data.value) && !assignedAccess.value),
});
const ownerAvatarSeeds = computed(() => {
  const members = organizersQuery.data.value?.organizers ?? [];
  const directory = createAnnualConferenceOwnerDirectory(members);
  const aliases = [
    ...members.flatMap((member) => [member.email, member.display_name ?? '', member.email.split('@')[0] ?? '']),
    ...tasks.value.map((task) => task.accountable_owner ?? ''),
  ].filter((owner) => owner.trim());

  // Use the full board roster, including people without pending tasks, so the
  // collision-resistant seed allocation matches the work plan exactly.
  return annualConferenceOwnerAvatarSeeds(aliases.map((owner) => directory.resolve(owner).filter_value));
});

const taskCompletionByPerson = computed(() => {
  const activeMembers = (organizersQuery.data.value?.organizers ?? [])
    .filter((member) => member.status === 'active');

  return summarizeAnnualConferenceTasksByOwner(tasks.value, activeMembers)
    .map((person) => ({
      ...person,
      email: person.key,
      name: person.label,
      filterOwner: person.filter_owner,
    }))
    .filter((person) => person.pending > 0)
    .sort((a, b) => (
      b.pending - a.pending || b.total - a.total || a.name.localeCompare(b.name)
    ));
});

function formatConferenceDate(value: string | null | undefined): string {
  if (!value) return 'To be confirmed';

  return new Intl.DateTimeFormat('en-GH', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${value}T12:00:00`));
}

function taskStatusLabel(task: AnnualConferenceTask): string {
  return ANNUAL_CONFERENCE_STATUS_LABELS[task.status];
}

function personCompletionPercent(person: { complete: number; total: number }): number {
  return person.total > 0 ? Math.round((person.complete / person.total) * 100) : 0;
}

function workPlanTarget(query: Record<string, string> = {}) {
  return {
    path: annualConferencePath('work-plan', year.value),
    query: { phase: 'all', ...query },
  };
}

function closeFacts(restoreFocus = false) {
  factsOpen.value = false;
  if (restoreFocus) void nextTick(() => factsTrigger.value?.focus());
}

function handleDocumentPointerDown(event: PointerEvent) {
  if (!factsOpen.value || !(event.target instanceof Node)) return;
  if (!factsDisclosure.value?.contains(event.target)) closeFacts();
}

onMounted(() => {
  document.addEventListener('pointerdown', handleDocumentPointerDown);
});

onUnmounted(() => {
  document.removeEventListener('pointerdown', handleDocumentPointerDown);
});
</script>

<template>
  <div class="editorial-page">
    <div class="editorial-wrap">
      <AnnualConferenceNav :show-page-heading="false" />

      <VolunteerBadge v-if="badgeVisited && badgeEligible" v-show="badgeSelected" :key="`${year}-${sessionQuery.data.value?.user?.email}`" :display-name="sessionQuery.data.value?.user?.display_name" :user-role="sessionQuery.data.value?.user?.role" />

      <section v-if="!badgeSelected && workPlanQuery.isError.value" class="editorial-panel mb-6 border-dc-pink p-6">
        <p class="text-lg font-semibold text-dc-ink">Conference planning data is temporarily unavailable.</p>
        <button
          type="button"
          class="motion-press mt-4 min-h-11 rounded-md border-2 border-dc-ink bg-dc-yellow px-4 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.12em]"
          @click="workPlanQuery.refetch()"
        >
          Try again
        </button>
      </section>

      <BoneyardPageSkeleton v-else-if="!badgeSelected && workPlanQuery.isLoading.value" :name="loadingAssignedAccess ? 'annual-conference-overview-assigned' : 'annual-conference-overview'" label="annual conference" layout="workspace" />

      <section v-else-if="!badgeSelected" :class="['conference-brief', { 'conference-brief--volunteer': assignedAccess }]" aria-labelledby="conference-brief-date">
        <header class="conference-brief__masthead">
          <div class="conference-brief__date">
            <div class="conference-brief__edition-meta">
              <p class="conference-brief__eyebrow">{{ assignedAccess ? 'Your conference work' : `${edition?.label ?? year} edition` }}</p>
              <span :class="['conference-brief__status', { 'conference-brief__status--volunteer': assignedAccess }]">
                <span aria-hidden="true" />
                {{ assignedAccess ? 'Volunteer workspace' : 'Provisional' }}
              </span>
            </div>
            <h1 id="conference-brief-date">Your conference</h1>
            <p class="conference-brief__calendar"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 19 20.5H5A1.5 1.5 0 0 1 3.5 19V6A1.5 1.5 0 0 1 5 4.5ZM7.5 2.5v4M16.5 2.5v4M3.5 9h17" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /></svg> {{ formatConferenceDate(edition?.provisional_date) }}</p>
            <p v-if="assignedAccess" class="conference-brief__volunteer-lede">Your assigned tasks and progress, in one focused place.</p>
          </div>

          <div
            v-if="!assignedAccess"
            ref="factsDisclosure"
            class="conference-notes"
            @keydown.esc.stop.prevent="closeFacts(true)"
          >
            <button
              ref="factsTrigger"
              type="button"
              class="conference-notes__trigger motion-press text-action"
              :aria-expanded="factsOpen"
              aria-controls="annual-conference-edition-facts"
              @click="factsOpen = !factsOpen"
            >
              <span>Planning notes</span>
              <span class="conference-notes__count" aria-hidden="true">02</span>
              <svg
                viewBox="0 0 20 20"
                class="conference-notes__chevron"
                :class="{ 'conference-notes__chevron--open': factsOpen }"
                fill="none"
                aria-hidden="true"
              >
                <path d="m5.5 7.5 4.5 4.5 4.5-4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>

            <Transition name="conference-facts-popover">
              <aside
                v-if="factsOpen"
                id="annual-conference-edition-facts"
                class="conference-notes__popover"
                role="region"
                aria-labelledby="conference-notes-title"
              >
                <div class="conference-notes__heading">
                  <div>
                    <p class="conference-brief__eyebrow">Planning notes</p>
                    <h3 id="conference-notes-title">Venue &amp; keynote</h3>
                  </div>
                  <button
                    type="button"
                    class="conference-notes__close motion-press"
                    aria-label="Close planning notes"
                    @click="closeFacts(true)"
                  >
                    ×
                  </button>
                </div>
                <dl>
                  <div>
                    <dt>Venue</dt>
                    <dd>{{ edition?.venue_note ?? 'UPSA or Accra Digital Centre under consideration.' }}</dd>
                  </div>
                  <div>
                    <dt>Keynote</dt>
                    <dd>{{ edition?.keynote_note ?? 'Patrick G. Awuah is preferred.' }}</dd>
                  </div>
                </dl>
              </aside>
            </Transition>
          </div>
        </header>

        <section v-if="assignedAccess && summary.total === 0" class="conference-volunteer-empty" aria-labelledby="conference-volunteer-empty-title">
          <span class="conference-volunteer-empty__mark" aria-hidden="true">
            <svg viewBox="0 0 32 32"><path d="M9 8.5h14v15H9zM12.5 5.5h7v5h-7zM12.5 15.5l2.2 2.2 4.8-5" /></svg>
          </span>
          <div class="conference-volunteer-empty__copy">
            <p class="conference-brief__eyebrow">Assigned work</p>
            <h2 id="conference-volunteer-empty-title">No tasks assigned yet</h2>
            <p>When an organizer assigns work to you, it will appear here and in My tasks.</p>
          </div>
          <RouterLink v-if="badgeEligible" :to="{ path: route.path, query: { ...route.query, section: 'badge' } }" class="conference-volunteer-empty__action">Create your conference badge <span aria-hidden="true">→</span></RouterLink>
        </section>

        <div v-else class="conference-brief__delivery">
          <div class="conference-delivery">
            <div class="conference-delivery__headline">
              <div>
              <p class="conference-brief__eyebrow">{{ assignedAccess ? 'Your work' : 'Delivery' }}</p>
                <h3>
                  <strong>{{ summary.done }}</strong>
                  <span> / {{ summary.total }} tasks complete</span>
                </h3>
              </div>
              <p class="conference-delivery__percent">{{ summary.completion_percent }}%</p>
            </div>

            <div
              class="conference-delivery__progress"
              role="progressbar"
              aria-label="Annual conference work plan completion"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-valuenow="summary.completion_percent"
            >
              <span :style="{ transform: `scaleX(${summary.completion_percent / 100})` }" />
            </div>

            <div class="conference-delivery__signals">
              <span v-if="assignedAccess">
                {{ summary.total }} {{ summary.total === 1 ? 'task assigned to you' : 'tasks assigned to you' }}
              </span>
              <RouterLink
                v-else-if="summary.unassigned > 0"
                :to="workPlanTarget({ owner: 'unassigned' })"
                class="conference-delivery__signal conference-delivery__attention"
              >
                {{ summary.unassigned }} need {{ summary.unassigned === 1 ? 'an owner' : 'owners' }}
              </RouterLink>
              <span v-else>Every task has an owner</span>
              <RouterLink
                v-if="summary.blocked > 0"
                :to="workPlanTarget({ status: 'blocked' })"
                class="conference-delivery__signal"
              >
                {{ summary.blocked }} {{ summary.blocked === 1 ? 'task blocked' : 'tasks blocked' }}
              </RouterLink>
            </div>
          </div>

          <RouterLink
            :to="annualConferencePath('work-plan', year)"
            class="conference-brief__primary-action motion-press"
          >
            <span>Open work plan</span>
            <span class="conference-brief__action-arrow" aria-hidden="true">→</span>
          </RouterLink>
        </div>

        <section v-if="!assignedAccess" class="conference-dependencies" aria-labelledby="conference-dependencies-title">
          <div class="conference-dependencies__heading">
            <div>
              <p class="conference-brief__eyebrow">Dependency pulse</p>
              <h3 id="conference-dependencies-title">What needs to happen next</h3>
            </div>
            <RouterLink
              :to="annualConferencePath('work-plan', year)"
              class="conference-dependencies__action motion-press text-action"
            >
              Manage dependencies <span aria-hidden="true">→</span>
            </RouterLink>
          </div>

          <template v-if="dependencySummary.total_links">
            <p class="conference-dependencies__summary">
              <span v-if="dependencySummary.waiting_tasks.length">
                {{ dependencySummary.waiting_tasks.length }} {{ dependencySummary.waiting_tasks.length === 1 ? 'task is' : 'tasks are' }} waiting on unfinished work.
              </span>
              <span v-else>
                Every linked task is clear to move when its status allows.
              </span>
              <span v-if="dependencySummary.ready_tasks.length" class="conference-dependencies__follow-up">
                {{ dependencySummary.ready_tasks.length }} {{ dependencySummary.ready_tasks.length === 1 ? 'task is' : 'tasks are' }} ready to start.
              </span>
            </p>

            <dl class="conference-dependencies__metrics">
              <div>
                <dt>Links</dt>
                <dd>{{ dependencySummary.total_links }}</dd>
              </div>
              <div>
                <dt>Waiting</dt>
                <dd>{{ dependencySummary.waiting_tasks.length }}</dd>
              </div>
              <div>
                <dt>Ready</dt>
                <dd>{{ dependencySummary.ready_tasks.length }}</dd>
              </div>
            </dl>

            <div v-if="dependencySummary.blockers.length" class="conference-dependency-graph" aria-label="Task dependency paths">
              <div v-for="blocker in dependencySummary.blockers.slice(0, 3)" :key="blocker.prerequisite.id" class="conference-dependency-path">
                <RouterLink
                  :to="workPlanTarget({ task: blocker.prerequisite.id })"
                  class="conference-dependency-node motion-press"
                  :aria-label="`Open blocker ${blocker.prerequisite.title} in the work plan`"
                >
                  <span class="conference-dependency-node__label">Prerequisite</span>
                  <strong>{{ blocker.prerequisite.title }}</strong>
                  <span>{{ taskStatusLabel(blocker.prerequisite) }}</span>
                </RouterLink>
                <span class="conference-dependency-path__arrow" aria-hidden="true">→</span>
                <div class="conference-dependency-dependents">
                  <span class="conference-dependency-node__label">Unblocks</span>
                  <RouterLink
                    v-for="dependent in blocker.dependents.slice(0, 3)"
                    :key="dependent.id"
                    :to="workPlanTarget({ task: dependent.id })"
                    class="conference-dependency-dependent"
                  >
                    {{ dependent.title }}
                  </RouterLink>
                  <span v-if="blocker.dependents.length > 3" class="conference-dependency-dependent conference-dependency-dependent--more">
                    +{{ blocker.dependents.length - 3 }} more
                  </span>
                </div>
              </div>
            </div>
            <p v-else class="conference-dependencies__clear-paths">
              All linked prerequisite paths are complete. Keep task status current as delivery moves forward.
            </p>
          </template>

          <div v-else class="conference-dependencies__empty">
            <span class="conference-dependencies__empty-mark" aria-hidden="true">↗</span>
            <p><strong>No dependency paths yet.</strong> In Work plan, choose the task or tasks that each piece of work depends on. This Overview will then show what is waiting and what each completed task unlocks.</p>
          </div>
        </section>

        <section v-if="!assignedAccess" class="conference-workload" aria-labelledby="conference-workload-title">
          <div class="conference-workload__heading">
            <div>
              <h3 id="conference-workload-title">Team progress</h3>
              <p class="conference-workload__caption">People with pending tasks</p>
            </div>
          </div>

          <div v-if="taskCompletionByPerson.length" class="conference-workload__list" aria-label="Task completion by person">
            <div class="conference-workload__columns" aria-hidden="true">
              <span>Assignee</span>
              <span class="conference-workload__completed-label">Completed</span>
              <span class="conference-workload__pending-label">Pending</span>
            </div>
            <RouterLink
              v-for="person in taskCompletionByPerson"
              :key="person.email"
              :to="{
                path: annualConferencePath('work-plan', year),
                query: { owner: person.filterOwner },
              }"
              class="conference-workload__person"
              :aria-label="`View ${person.name}'s tasks in the work plan`"
            >
              <div class="conference-workload__name">
                <NaviiAvatar :seed="annualConferenceOwnerAvatarSeed(person.filterOwner, ownerAvatarSeeds)" :size="32" title="" aria-hidden="true" />
                <span>{{ person.name }}</span>
              </div>
              <div class="conference-workload__meter" role="progressbar" :aria-label="`${person.name} task completion`" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="personCompletionPercent(person)" :aria-valuetext="`${person.complete} of ${person.total} tasks complete`">
                <span :style="{ transform: `scaleX(${personCompletionPercent(person) / 100})` }" />
              </div>
              <span class="conference-workload__detail"><strong>{{ person.complete }}</strong><span class="conference-workload__total"> / {{ person.total }}</span><span class="sr-only"> tasks complete</span></span>
              <span class="conference-workload__pending">{{ person.pending }}<span class="sr-only"> pending tasks</span></span>
              <svg class="conference-workload__open" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>
            </RouterLink>
          </div>
          <p v-else class="conference-workload__empty">There are no outstanding tasks with an accountable owner.</p>
        </section>

        <AnnualConferenceWebsiteMerchToggle v-if="canManageWebsiteMerch" :year="year" />
      </section>
    </div>
  </div>
</template>

<style scoped>
.conference-brief {
  position: relative;
  margin-bottom: 2.5rem;
}

.conference-brief--volunteer {
  font-family: var(--font-sans), system-ui, sans-serif;
}

.conference-brief--volunteer .conference-brief__masthead {
  grid-template-columns: minmax(0, 1fr);
  padding: 2rem 0 1.5rem;
}

.conference-brief--volunteer .conference-brief__date h1 {
  color: #2f3437;
  font-size: clamp(2rem, 3vw, 2.75rem);
  line-height: 1.1;
  letter-spacing: -0.02em;
}

.conference-brief__calendar {
  display: flex;
  width: fit-content;
  max-width: 100%;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.55rem;
  margin: 1rem 0 0;
  border: 1px solid var(--border-subtle);
  border-radius: 6px;
  background: var(--surface-warm);
  padding: 0.4rem 0.65rem;
  color: #46525b;
  font-size: 0.95rem;
  font-weight: 600;
}

.conference-brief__calendar svg {
  width: 1.15rem;
  height: 1.15rem;
  color: #667782;
}

.conference-brief__masthead {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: end;
  gap: clamp(2rem, 5vw, 5rem);
  padding: 2rem 0 1.5rem;
}

.conference-brief__edition-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.7rem 1rem;
}

.conference-brief__eyebrow {
  margin: 0;
  color: #646464;
  font-family: var(--font-mono), monospace;
  font-size: 0.625rem;
  font-weight: var(--font-weight-label);
  letter-spacing: 0.15em;
  line-height: 1.3;
  text-transform: uppercase;
}

.conference-brief__date h1 {
  max-width: 22ch;
  margin: 0;
  margin-top: 0.85rem;
  color: #111111;
  font-size: clamp(2rem, 3vw, 2.75rem);
  font-weight: var(--font-weight-display);
  letter-spacing: -0.055em;
  line-height: 1.1;
}

.conference-brief__status {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  color: #555555;
  font-family: var(--font-mono), monospace;
  font-size: 0.58rem;
  font-weight: var(--font-weight-label);
  letter-spacing: 0.11em;
  text-transform: uppercase;
}

.conference-brief__status > span {
  width: 0.55rem;
  height: 0.55rem;
  border: 1px solid #111111;
  border-radius: 50%;
  background: #f5e642;
}

.conference-brief__status--volunteer {
  border-radius: 999px;
  background: #fbf3db;
  padding: 0.38rem 0.55rem;
  color: #956400;
}

.conference-brief__status--volunteer > span {
  border-color: #956400;
  background: #ffffff;
}

.conference-brief__volunteer-lede {
  max-width: 38rem;
  margin: 1.15rem 0 0;
  color: #787774;
  font-size: clamp(0.95rem, 1.35vw, 1.08rem);
  font-weight: 500;
  line-height: 1.6;
}

.conference-notes {
  position: relative;
  z-index: 10;
  justify-self: end;
}

.conference-notes__trigger {
  display: inline-flex;
  min-height: 2.75rem;
  align-items: center;
  gap: 0.65rem;
  border: 0;
  border-bottom: 1px solid #a8a49a;
  background: transparent;
  padding: 0.45rem 0;
  color: #555555;
  font-family: var(--font-mono), monospace;
  font-size: 0.62rem;
  font-weight: var(--font-weight-label);
  letter-spacing: 0.11em;
  text-transform: uppercase;
  white-space: nowrap;
}

.conference-notes__count {
  color: #e8117f;
}

.conference-notes__chevron {
  width: 0.9rem;
  height: 0.9rem;
  flex: 0 0 auto;
  color: #111111;
  transition: transform 150ms cubic-bezier(0.4, 0, 0.2, 1);
}

.conference-notes__chevron--open {
  transform: rotate(180deg);
}

.conference-notes__popover {
  position: absolute;
  top: calc(100% + 0.65rem);
  right: 0;
  width: min(22rem, calc(100vw - 3rem));
  border: 1px solid #111111;
  border-radius: 6px;
  background: #ffffff;
  padding: 1.15rem;
  box-shadow: 0 18px 40px rgba(17, 17, 17, 0.15);
  transform-origin: top right;
}

.conference-notes__heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  padding-bottom: 0.9rem;
  border-bottom: 1px solid #d9d5cc;
}

.conference-notes__heading h3 {
  margin: 0.35rem 0 0;
  color: #111111;
  font-size: 1.05rem;
  font-weight: var(--font-weight-heading);
  line-height: 1.2;
}

.conference-notes__close {
  display: inline-grid;
  width: 2rem;
  height: 2rem;
  flex: 0 0 auto;
  place-items: center;
  border: 1px solid #a8a49a;
  border-radius: 6px;
  background: #ffffff;
  color: #111111;
  font-size: 1.1rem;
  font-weight: var(--font-weight-label);
  line-height: 1;
}

.conference-notes__popover dl {
  margin: 0;
}

.conference-notes__popover dl > div {
  padding-top: 0.9rem;
}

.conference-notes__popover dt {
  color: #646464;
  font-family: var(--font-mono), monospace;
  font-size: 0.58rem;
  font-weight: var(--font-weight-label);
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.conference-notes__popover dd {
  margin: 0.3rem 0 0;
  color: #111111;
  font-size: 0.9rem;
  font-weight: var(--font-weight-emphasis);
  line-height: 1.5;
}

.conference-brief__delivery {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: clamp(2rem, 5vw, 5.5rem);
  border-top: 1px solid var(--border-subtle);
  padding: 1.5rem 0;
}

.conference-volunteer-empty {
  display: grid;
  grid-template-columns: 4rem minmax(0, 1fr) auto;
  align-items: center;
  gap: 1.25rem 1.5rem;
  border: 1px solid #eaeaea;
  border-radius: 12px;
  background: #ffffff;
  padding: clamp(1.5rem, 3vw, 2.25rem);
}

.conference-volunteer-empty__mark {
  display: grid;
  width: 4rem;
  height: 4rem;
  place-items: center;
  border-radius: 8px;
  background: #e9edee;
  color: #526772;
}

.conference-volunteer-empty__mark svg {
  width: 1.8rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.conference-volunteer-empty__copy h2 {
  margin: 0.4rem 0 0;
  color: #2f3437;
  font-family: var(--font-sans), system-ui, sans-serif;
  font-size: clamp(1.45rem, 2.4vw, 2rem);
  font-weight: var(--font-weight-heading);
  letter-spacing: -0.035em;
  line-height: 1.05;
}

.conference-volunteer-empty__copy > p:last-child {
  max-width: 44rem;
  margin: 0.55rem 0 0;
  color: #787774;
  font-size: 0.9rem;
  line-height: 1.6;
}

.conference-volunteer-empty__action {
  display: inline-flex;
  min-height: 44px;
  align-items: center;
  gap: 0.75rem;
  color: #344d5b;
  font-size: 0.9rem;
  font-weight: 700;
  text-decoration: underline;
  text-underline-offset: 0.2em;
}

.conference-delivery {
  min-width: 0;
}

.conference-delivery__headline {
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: 1.5rem;
}

.conference-delivery__headline h3 {
  margin: 0.45rem 0 0;
  color: #111111;
  font-size: clamp(1.4rem, 2.25vw, 2rem);
  font-weight: var(--font-weight-heading);
  letter-spacing: -0.035em;
  line-height: 1.1;
}

.conference-delivery__headline h3 strong {
  color: #e8117f;
}

.conference-delivery__percent {
  margin: 0;
  color: #111111;
  font-family: var(--font-mono), monospace;
  font-size: 0.72rem;
  font-weight: var(--font-weight-label);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.conference-delivery__progress {
  height: 4px;
  margin-top: 0.8rem;
  overflow: hidden;
  border-radius: 999px;
  background: #e4e0d7;
}

.conference-delivery__progress span {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: #e8117f;
  transform-origin: left center;
  transition: transform 220ms cubic-bezier(0.16, 1, 0.3, 1);
}

.conference-delivery__signals {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem 1rem;
  margin-top: 0.75rem;
  color: #666666;
  font-family: var(--font-mono), monospace;
  font-size: 0.58rem;
  font-weight: var(--font-weight-label);
  letter-spacing: 0.07em;
  text-transform: uppercase;
}

.conference-delivery__signal {
  color: inherit;
  text-decoration: underline;
  text-decoration-color: #a8a49a;
  text-decoration-thickness: 1px;
  text-underline-offset: 0.22rem;
}

.conference-delivery__signal.conference-delivery__attention {
  color: #e8117f;
}

.conference-delivery__signal:hover,
.conference-delivery__signal:focus-visible {
  color: #e8117f;
  text-decoration-color: currentColor;
}

.conference-brief__primary-action {
  display: inline-flex;
  min-height: 3rem;
  align-items: center;
  justify-content: center;
  gap: 1rem;
  border: 2px solid #111111;
  border-radius: 6px;
  background: #e8117f;
  padding: 0.7rem 1rem;
  color: #ffffff;
  box-shadow: 2px 2px 0 #111111;
  font-family: var(--font-mono), monospace;
  font-size: 0.68rem;
  font-weight: var(--font-weight-label);
  letter-spacing: 0.1em;
  text-transform: uppercase;
  white-space: nowrap;
}

.conference-dependencies {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 1.5rem 3rem;
  border-top: 1px solid var(--border-subtle);
  padding: 1.5rem 0;
}

.conference-dependencies__heading {
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: 1rem;
}

.conference-dependencies__heading h3 {
  margin: 0;
  color: #111111;
  font-size: 1.5rem;
  font-weight: var(--font-weight-heading);
  letter-spacing: -0.015em;
  line-height: 1.3;
}

.conference-dependencies__action {
  display: inline-flex;
  align-items: center;
  gap: 0.65rem;
  border-bottom: 1px solid #a8a49a;
  color: #111111;
  font-family: var(--font-mono), monospace;
  font-size: 0.62rem;
  font-weight: var(--font-weight-label);
  letter-spacing: 0.1em;
  text-transform: uppercase;
  white-space: nowrap;
}

.conference-dependencies__summary {
  grid-column: 1 / -1;
  max-width: 74ch;
  margin: -0.7rem 0 0;
  color: #555555;
  font-size: 0.9rem;
  font-weight: var(--font-weight-emphasis);
  line-height: 1.55;
}

.conference-dependencies__follow-up {
  margin-left: 0.25rem;
}

.conference-dependencies__metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0;
  margin: 0;
  border: 1px solid #d9d5cc;
  background: #fffdf6;
}

.conference-dependencies__metrics > div {
  min-width: 4.5rem;
  padding: 0.8rem 1rem;
}

.conference-dependencies__metrics > div + div {
  border-left: 1px solid #d9d5cc;
}

.conference-dependencies__metrics dt,
.conference-dependency-node__label {
  color: #646464;
  font-family: var(--font-mono), monospace;
  font-size: 0.54rem;
  font-weight: var(--font-weight-label);
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.conference-dependencies__metrics dd {
  margin: 0.25rem 0 0;
  color: #111111;
  font-size: 1.3rem;
  font-weight: var(--font-weight-heading);
  letter-spacing: -0.04em;
  line-height: 1;
}

.conference-dependency-graph {
  display: grid;
  grid-column: 2;
  gap: 0.65rem;
  min-width: min(100%, 28rem);
}

.conference-dependencies__clear-paths {
  grid-column: 2;
  align-self: start;
  max-width: 28rem;
  margin: 0;
  border-left: 3px solid #f8e53b;
  background: #fffdf6;
  padding: 0.85rem 1rem;
  color: #555555;
  font-size: 0.82rem;
  font-weight: var(--font-weight-emphasis);
  line-height: 1.5;
}

.conference-dependency-path {
  display: grid;
  grid-template-columns: minmax(8rem, 1fr) auto minmax(9rem, 1.15fr);
  align-items: stretch;
  gap: 0.7rem;
}

.conference-dependency-node,
.conference-dependency-dependents {
  display: grid;
  align-content: start;
  gap: 0.32rem;
  border: 1px solid #d9d5cc;
  background: #fffdf6;
  padding: 0.72rem 0.8rem;
}

.conference-dependency-node {
  border-left: 3px solid #e8117f;
  color: inherit;
  text-decoration: none;
}

.conference-dependency-node:hover,
.conference-dependency-node:focus-visible {
  border-color: #e8117f;
}

.conference-dependency-node strong {
  color: #111111;
  font-size: 0.78rem;
  font-weight: var(--font-weight-heading);
  line-height: 1.25;
}

.conference-dependency-node > span:last-child {
  color: #666666;
  font-family: var(--font-mono), monospace;
  font-size: 0.52rem;
  font-weight: var(--font-weight-label);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.conference-dependency-path__arrow {
  align-self: center;
  color: #e8117f;
  font-size: 1rem;
  font-weight: 700;
}

.conference-dependency-dependent {
  color: #333333;
  font-size: 0.72rem;
  font-weight: var(--font-weight-emphasis);
  line-height: 1.3;
  text-decoration-color: #a8a49a;
  text-underline-offset: 0.16rem;
}

.conference-dependency-dependent:hover,
.conference-dependency-dependent:focus-visible {
  color: #e8117f;
}

.conference-dependency-dependent--more {
  color: #e8117f;
  font-family: var(--font-mono), monospace;
  font-size: 0.58rem;
  font-weight: var(--font-weight-label);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.conference-dependencies__empty {
  display: flex;
  grid-column: 1 / -1;
  align-items: flex-start;
  gap: 0.85rem;
  border: 1px dashed #b8b2a8;
  background: #fffdf6;
  padding: 0.9rem 1rem;
}

.conference-dependencies__empty-mark {
  display: grid;
  width: 1.55rem;
  height: 1.55rem;
  flex: 0 0 auto;
  place-items: center;
  border: 1px solid #111111;
  border-radius: 50%;
  color: #e8117f;
  font-weight: 700;
}

.conference-dependencies__empty p {
  max-width: 72ch;
  margin: 0;
  color: #646464;
  font-size: 0.86rem;
  font-weight: var(--font-weight-emphasis);
  line-height: 1.55;
}

.conference-dependencies__empty strong {
  color: #111111;
}

.conference-workload {
  border-top: 1px solid var(--border-subtle);
  padding: 1.5rem 0;
}

.conference-workload__heading {
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: 1rem;
}

.conference-workload__heading h3 {
  margin: 0;
  color: #111111;
  font-size: 1.5rem;
  font-weight: var(--font-weight-heading);
  letter-spacing: -0.015em;
  line-height: 1.3;
}

.conference-workload__caption {
  margin: 0.5rem 0 0;
  color: #666666;
  font-size: 0.9rem;
}

.conference-workload__list {
  display: grid;
  width: 100%;
  margin-top: 1rem;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--surface-paper);
}

.conference-workload__columns,
.conference-workload__person {
  display: grid;
  grid-template-columns: minmax(10rem, 1.1fr) minmax(5rem, 2fr) 3.5rem 4.5rem 1rem;
  grid-template-areas: "name bar complete pending arrow";
  align-items: center;
  gap: 1.25rem;
  min-height: 56px;
  min-width: 0;
  padding: 0.75rem 1.25rem;
  border-bottom: 1px solid var(--border-subtle);
  color: inherit;
  text-decoration: none;
  transition: transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.conference-workload__columns {
  min-height: 40px;
  border-radius: 8px 8px 0 0;
  background: var(--surface-soft);
  color: #555555;
  font-size: 0.875rem;
  font-weight: 600;
}

.conference-workload__completed-label {
  grid-column: 2 / 4;
}

.conference-workload__pending-label {
  grid-column: 4;
  text-align: right;
}

.conference-workload__person:last-child {
  border-bottom: 0;
  border-radius: 0 0 8px 8px;
}

.conference-workload__person:focus-visible {
  outline: 2px solid #b80761;
  outline-offset: 3px;
  border-radius: 6px;
}

.conference-workload__person:active {
  transform: scale(0.99);
}

.conference-workload__name {
  grid-area: name;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
  color: #111111;
  font-size: 1rem;
  font-weight: var(--font-weight-heading);
  line-height: 1.4;
}

.conference-workload__meter {
  grid-area: bar;
  height: 8px;
  overflow: hidden;
  border-radius: 6px;
  background: var(--surface-soft);
}

.conference-workload__meter span {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: #e8117f;
  transform-origin: left center;
  transition: transform 220ms cubic-bezier(0.16, 1, 0.3, 1);
}

.conference-workload__detail,
.conference-workload__pending {
  margin: 0;
  color: #555555;
  font-size: 1rem;
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}

.conference-workload__detail {
  grid-area: complete;
}

.conference-workload__detail strong {
  color: #111111;
  font-weight: 600;
}

.conference-workload__pending {
  grid-area: pending;
}

.conference-workload__open {
  grid-area: arrow;
  color: #666666;
  text-align: right;
}

@media (max-width: 760px) {
  .conference-workload__columns {
    display: none;
  }

  .conference-workload__person {
    grid-template-columns: minmax(0, 1fr) auto 1rem;
    grid-template-areas: "name pending arrow" "bar complete complete";
    gap: 0.65rem 0.85rem;
    padding-block: 1rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .conference-workload__person:active {
    transform: none;
  }
}

.conference-workload__empty {
  margin: 0.9rem 0 0;
  color: #646464;
  font-size: 0.86rem;
  font-weight: var(--font-weight-emphasis);
  line-height: 1.55;
}

.conference-brief__action-arrow {
  display: inline-block;
  transition: transform 150ms cubic-bezier(0.4, 0, 0.2, 1);
}

.conference-facts-popover-enter-active {
  transition:
    opacity 180ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 180ms cubic-bezier(0.16, 1, 0.3, 1);
}

.conference-facts-popover-leave-active {
  transition:
    opacity 120ms cubic-bezier(0.4, 0, 0.2, 1),
    transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.conference-facts-popover-enter-from,
.conference-facts-popover-leave-to {
  opacity: 0;
  transform: translate3d(0, -4px, 0) scale(0.985);
}

@media (hover: hover) and (pointer: fine) {
  .conference-notes__trigger:hover,
  .conference-dependencies__action:hover {
    color: #111111;
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }

  .conference-brief__primary-action:hover .conference-brief__action-arrow,
  .conference-dependencies__action:hover .conference-brief__action-arrow {
    transform: translate3d(3px, 0, 0);
  }

  .conference-workload__person:hover {
    background: var(--surface-warm);
  }

  .conference-workload__person:hover .conference-workload__open {
    color: #b80761;
  }
}

@media (max-width: 760px) {
  .conference-brief__masthead {
    grid-template-columns: 1fr;
    align-items: start;
    gap: 1.5rem;
  }

  .conference-brief__date h1 {
    max-width: none;
    font-size: clamp(2.15rem, 9vw, 3.4rem);
  }

  .conference-notes {
    justify-self: start;
  }

  .conference-notes__popover {
    right: auto;
    left: 0;
  }

  .conference-brief__delivery {
    grid-template-columns: 1fr;
    gap: 1.3rem;
  }

  .conference-brief__primary-action {
    width: fit-content;
  }

  .conference-volunteer-empty {
    grid-template-columns: 3.25rem minmax(0, 1fr);
  }

  .conference-volunteer-empty__mark {
    width: 3.25rem;
    height: 3.25rem;
  }

  .conference-volunteer-empty__action {
    grid-column: 2;
    width: fit-content;
  }

  .conference-workload__heading {
    align-items: flex-start;
    flex-direction: column;
  }

  .conference-dependencies {
    grid-template-columns: 1fr;
  }

  .conference-dependency-graph {
    grid-column: auto;
    min-width: 0;
  }

  .conference-dependencies__clear-paths {
    grid-column: auto;
    max-width: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .conference-facts-popover-enter-active,
  .conference-facts-popover-leave-active,
  .conference-notes__chevron,
  .conference-delivery__progress span,
  .conference-workload__meter span,
  .conference-workload__person,
  .conference-workload__open,
  .conference-brief__action-arrow {
    transition-duration: 1ms;
  }

  .conference-facts-popover-enter-from,
  .conference-facts-popover-leave-to,
  .conference-notes__chevron--open {
    transform: none;
  }
}
</style>
