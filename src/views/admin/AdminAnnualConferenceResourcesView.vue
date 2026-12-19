<script setup lang="ts">
import { computed, nextTick, onUnmounted, reactive, ref, watch } from 'vue';
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { useRoute } from 'vue-router';
import AnnualConferenceNav from '@/src/components/AnnualConferenceNav.vue';
import AppDropdown from '@/src/components/AppDropdown.vue';
import ConfirmDialog from '@/src/components/ui/ConfirmDialog.vue';
import {
  WEBSITE_RESOURCE_KIND_META,
  WEBSITE_RESOURCE_KINDS,
  inferWebsiteResourceKind,
  websiteResourceKindLabel,
  websiteResourceKindShortLabel,
  type OrganizerWebsiteResource,
  type WebsiteResourceKind,
} from '@/lib/annual-conference-website-resources';
import { safePublicResourceUrl } from '@/lib/safe-url';
import {
  createAnnualConferenceWebsiteResource,
  deleteAnnualConferenceWebsiteResource,
  fetchAnnualConferenceWebsiteResources,
  queryKeys,
  reorderAnnualConferenceWebsiteResources,
  updateAnnualConferenceWebsiteResource,
} from '@/src/lib/api';
import { notify } from '@/src/lib/notify';

const route = useRoute();
const queryClient = useQueryClient();
const year = computed(() => String(route.params.year ?? '2026'));

const publicResourcesUrl = computed(() => {
  const shortYear = year.value.slice(-2);

  return `https://devcongress.org/devcon${shortYear}/resources`;
});

const resourcesQuery = useQuery({
  queryKey: computed(() => queryKeys.annualConferenceWebsiteResources(year.value)),
  queryFn: () => fetchAnnualConferenceWebsiteResources(year.value),
});

const resources = computed(() => resourcesQuery.data.value?.resources ?? []);
const publishedCount = computed(() => resources.value.filter((item) => item.published).length);
const featuredCount = computed(() => resources.value.filter((item) => item.featured).length);

const kindOptions = WEBSITE_RESOURCE_KIND_META.map((meta) => ({
  value: meta.id,
  label: meta.label,
}));

const drawerOpen = ref(false);
const editingResource = ref<OrganizerWebsiteResource | null>(null);
const drawerPanel = ref<HTMLElement | null>(null);
const drawerCloseButton = ref<HTMLButtonElement | null>(null);
const primaryAddButton = ref<HTMLButtonElement | null>(null);
const urlInput = ref<HTMLInputElement | null>(null);
let drawerTrigger: HTMLElement | null = null;
let previousBodyOverflow = '';
let previousDocumentOverflow = '';
let appWasInert = false;

const saving = ref(false);
const reordering = ref(false);
const togglingId = ref<string | null>(null);
const formError = ref('');
const kindManuallySelected = ref(false);
const copyingPublicLink = ref(false);

const form = reactive({
  url: '',
  kind: 'link' as WebsiteResourceKind,
  title: '',
  description: '',
  category: '',
  featured: false,
  published: true,
});

const pendingDelete = ref<OrganizerWebsiteResource | null>(null);
const deleting = ref(false);

const detectedKind = computed(() => inferWebsiteResourceKind(form.url));
const showAutoDetectedHint = computed(() => (
  !kindManuallySelected.value
  && form.url.trim().length > 0
  && detectedKind.value !== 'link'
  && form.kind === detectedKind.value
));

function resetForm(resource: OrganizerWebsiteResource | null = null) {
  formError.value = '';

  if (resource) {
    form.url = resource.url;
    form.kind = resource.kind;
    form.title = resource.title;
    form.description = resource.description ?? '';
    form.category = resource.category ?? '';
    form.featured = resource.featured;
    form.published = resource.published;
    kindManuallySelected.value = true;
  } else {
    form.url = '';
    form.kind = 'link';
    form.title = '';
    form.description = '';
    form.category = '';
    form.featured = false;
    form.published = true;
    kindManuallySelected.value = false;
  }
}

function openCreateDrawer(event?: Event) {
  drawerTrigger = event?.currentTarget instanceof HTMLElement
    ? event.currentTarget
    : document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  editingResource.value = null;
  resetForm(null);
  drawerOpen.value = true;
}

function openEditDrawer(resource: OrganizerWebsiteResource, event?: Event) {
  drawerTrigger = event?.currentTarget instanceof HTMLElement
    ? event.currentTarget
    : document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  editingResource.value = resource;
  resetForm(resource);
  drawerOpen.value = true;
}

function closeDrawer() {
  if (saving.value) return;
  drawerOpen.value = false;
}

function handleDrawerKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    const openDropdown = drawerPanel.value?.querySelector<HTMLButtonElement>('button[aria-haspopup="listbox"][aria-expanded="true"]');

    if (openDropdown) {
      openDropdown.click();
      openDropdown.focus();
    } else {
      event.preventDefault();
      closeDrawer();
    }

    return;
  }

  if (event.key !== 'Tab' || !drawerPanel.value) return;
  const focusable = Array.from(
    drawerPanel.value.querySelectorAll<HTMLElement>(
      'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => element.getClientRects().length > 0);
  const first = focusable[0];
  const last = focusable.at(-1);

  if (first && !drawerPanel.value.contains(document.activeElement)) {
    event.preventDefault();
    first.focus();
  } else if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}

function unlockPage() {
  document.body.style.overflow = previousBodyOverflow;
  document.documentElement.style.overflow = previousDocumentOverflow;
  if (!appWasInert) document.querySelector<HTMLElement>('#app')?.removeAttribute('inert');
  document.removeEventListener('keydown', handleDrawerKeydown);
}

watch(drawerOpen, async (open, wasOpen) => {
  if (open && !wasOpen) {
    previousBodyOverflow = document.body.style.overflow;
    previousDocumentOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const app = document.querySelector<HTMLElement>('#app');

    appWasInert = app?.hasAttribute('inert') ?? false;
    if (!appWasInert) app?.setAttribute('inert', '');
    document.addEventListener('keydown', handleDrawerKeydown);
    await nextTick();
    if (drawerOpen.value) {
      if (editingResource.value) {
        drawerCloseButton.value?.focus();
      } else {
        urlInput.value?.focus();
      }
    }
  } else if (!open && wasOpen) {
    unlockPage();
    await nextTick();
    if (drawerOpen.value || pendingDelete.value) return;
    if (drawerTrigger?.isConnected && !drawerTrigger.matches(':disabled') && !drawerTrigger.closest('[inert]')) {
      drawerTrigger.focus();
    } else {
      primaryAddButton.value?.focus();
    }
    drawerTrigger = null;
  }
}, { flush: 'sync' });

onUnmounted(() => {
  if (drawerOpen.value) unlockPage();
});

watch(() => form.url, (nextUrl) => {
  if (!kindManuallySelected.value) {
    form.kind = inferWebsiteResourceKind(nextUrl);
  }
});

function setKind(value: string | number) {
  if (typeof value === 'string' && (WEBSITE_RESOURCE_KINDS as readonly string[]).includes(value)) {
    form.kind = value as WebsiteResourceKind;
    kindManuallySelected.value = true;
  }
}

async function invalidateResources() {
  await queryClient.invalidateQueries({ queryKey: queryKeys.annualConferenceWebsiteResources(year.value) });
}

async function copyPublicPageLink() {
  if (copyingPublicLink.value) return;
  copyingPublicLink.value = true;

  try {
    await navigator.clipboard.writeText(publicResourcesUrl.value);
    notify.success(`Copied ${publicResourcesUrl.value}`);
  } catch {
    notify.error('Could not copy link. Copy it from the address shown.');
  } finally {
    copyingPublicLink.value = false;
  }
}

async function saveResource() {
  if (saving.value) return;
  formError.value = '';

  const trimmedUrl = form.url.trim();
  const title = form.title.trim();
  const description = form.description.trim();
  const category = form.category.trim();

  if (!trimmedUrl) {
    formError.value = 'Paste a resource URL.';

    return;
  }

  const safeUrl = safePublicResourceUrl(trimmedUrl);

  if (!safeUrl) {
    formError.value = 'Enter a valid public https:// URL without credentials.';

    return;
  }

  if (!title) {
    formError.value = 'Enter a title for this resource.';

    return;
  }

  saving.value = true;

  try {
    const payload = {
      title,
      description: description || null,
      url: safeUrl,
      kind: form.kind,
      category: category || null,
      featured: form.featured,
      published: form.published,
    };

    if (editingResource.value) {
      await updateAnnualConferenceWebsiteResource(year.value, editingResource.value.id, payload);
      await invalidateResources();
      drawerOpen.value = false;
      notify.success(`Saved changes to ${title}.`);
    } else {
      await createAnnualConferenceWebsiteResource(year.value, payload);
      await invalidateResources();
      drawerOpen.value = false;
      notify.success(`Added ${title} to conference resources.`);
    }
  } catch (error) {
    formError.value = error instanceof Error ? error.message : 'Unable to save resource.';
  } finally {
    saving.value = false;
  }
}

async function togglePublished(resource: OrganizerWebsiteResource) {
  if (togglingId.value) return;
  togglingId.value = resource.id;

  try {
    const nextPublished = !resource.published;

    await updateAnnualConferenceWebsiteResource(year.value, resource.id, { published: nextPublished });
    await invalidateResources();
    notify.success(nextPublished ? `Published ${resource.title}.` : `Unpublished ${resource.title}.`);
  } catch (error) {
    notify.error(error instanceof Error ? error.message : 'Unable to update publication status.');
  } finally {
    togglingId.value = null;
  }
}

async function toggleFeatured(resource: OrganizerWebsiteResource) {
  if (togglingId.value) return;
  togglingId.value = resource.id;

  try {
    const nextFeatured = !resource.featured;

    await updateAnnualConferenceWebsiteResource(year.value, resource.id, { featured: nextFeatured });
    await invalidateResources();
    notify.success(nextFeatured ? `Featured ${resource.title}.` : `Unfeatured ${resource.title}.`);
  } catch (error) {
    notify.error(error instanceof Error ? error.message : 'Unable to update featured status.');
  } finally {
    togglingId.value = null;
  }
}

function canMoveResource(index: number, direction: -1 | 1): boolean {
  const targetIndex = index + direction;

  if (targetIndex < 0 || targetIndex >= resources.value.length) return false;

  return resources.value[index]?.featured === resources.value[targetIndex]?.featured;
}

async function moveResource(index: number, direction: -1 | 1) {
  if (reordering.value || !canMoveResource(index, direction)) return;
  const targetIndex = index + direction;
  const orderedIds = resources.value.map((item) => item.id);
  const [moved] = orderedIds.splice(index, 1);

  orderedIds.splice(targetIndex, 0, moved);
  reordering.value = true;

  try {
    await reorderAnnualConferenceWebsiteResources(year.value, orderedIds);
    await invalidateResources();
  } catch (error) {
    notify.error(error instanceof Error ? error.message : 'Unable to reorder resources.');
  } finally {
    reordering.value = false;
  }
}

async function confirmDelete() {
  const target = pendingDelete.value;

  if (!target || deleting.value) return;
  deleting.value = true;

  try {
    await deleteAnnualConferenceWebsiteResource(year.value, target.id);
    pendingDelete.value = null;
    if (editingResource.value?.id === target.id) {
      drawerOpen.value = false;
    }
    await invalidateResources();
    notify.success(`Removed ${target.title}.`);
  } catch (error) {
    notify.error(error instanceof Error ? error.message : 'Unable to delete resource.');
    pendingDelete.value = null;
  } finally {
    deleting.value = false;
  }
}

function displayHostPath(rawUrl: string): string {
  return rawUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
}
</script>

<template>
  <div class="editorial-page">
    <div class="editorial-wrap">
      <AnnualConferenceNav :show-page-heading="false" />

      <section class="space-y-6" aria-labelledby="website-resources-heading">
        <header class="flex flex-wrap items-end justify-between gap-4 border-b border-dc-border pb-5">
          <div>
            <p class="editorial-eyebrow">Public conference website</p>
            <h1 id="website-resources-heading" class="mt-1 text-2xl font-semibold text-dc-ink sm:text-3xl">Website resources</h1>
            <p class="mt-2 max-w-2xl text-sm leading-6 text-dc-gray">
              Curate Google Docs, Sheets, Slides, Drive folders, Forms, and links shown live at
              <a
                :href="publicResourcesUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="font-medium text-dc-ink underline decoration-dc-border underline-offset-2 hover:decoration-dc-ink"
              >{{ displayHostPath(publicResourcesUrl) }} ↗</a>.
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              class="resource-press min-h-11 rounded-md border border-dc-ink bg-dc-paper px-3.5 py-2 font-mono text-xs font-semibold uppercase text-dc-ink hover:bg-dc-canvas"
              :disabled="copyingPublicLink"
              @click="copyPublicPageLink"
            >
              Copy public link
            </button>
            <button
              ref="primaryAddButton"
              type="button"
              class="resource-press min-h-11 rounded-md border-2 border-dc-ink bg-dc-yellow px-4 py-2 font-mono text-xs font-semibold uppercase text-dc-ink"
              @click="openCreateDrawer($event)"
            >
              Add resource
            </button>
          </div>
        </header>

        <div
          v-if="resourcesQuery.isLoading.value && !resourcesQuery.data.value"
          class="rounded-lg border-2 border-dc-ink bg-dc-paper p-5"
          role="status"
          aria-busy="true"
          aria-label="Loading website resources"
        >
          <span class="sr-only">Loading website resources…</span>
          <div class="flex flex-wrap items-center justify-between gap-3 border-b border-dc-border pb-4">
            <span class="block h-5 w-44 animate-pulse rounded bg-dc-border/80" />
            <span class="block h-4 w-28 animate-pulse rounded bg-dc-border/60" />
          </div>
          <div class="mt-4 divide-y divide-dc-border">
            <div v-for="placeholderRow in 3" :key="placeholderRow" class="flex flex-wrap items-start justify-between gap-4 py-4">
              <div class="min-w-0 flex-1 space-y-2">
                <div class="flex items-center gap-2">
                  <span class="block h-5 w-16 animate-pulse rounded bg-dc-border/70" />
                  <span class="block h-5 w-20 animate-pulse rounded bg-dc-border/60" />
                </div>
                <span class="block h-5 w-64 max-w-full animate-pulse rounded bg-dc-border/80" />
                <span class="block h-4 w-96 max-w-full animate-pulse rounded bg-dc-border/60" />
              </div>
              <div class="flex items-center gap-2">
                <span class="block h-9 w-20 animate-pulse rounded bg-dc-border/70" />
                <span class="block h-9 w-16 animate-pulse rounded bg-dc-border/60" />
              </div>
            </div>
          </div>
        </div>

        <section v-else-if="resourcesQuery.isError.value" class="editorial-panel border-dc-pink p-6">
          <h2 class="text-lg font-semibold text-dc-ink">Website resources could not be loaded.</h2>
          <p class="mt-2 text-sm text-dc-gray">
            {{ resourcesQuery.error.value instanceof Error ? resourcesQuery.error.value.message : 'Check that the website resources migration is applied, then try again.' }}
          </p>
          <button
            type="button"
            class="resource-press mt-4 min-h-11 rounded-md border-2 border-dc-ink bg-dc-yellow px-4 py-2 font-mono text-xs font-semibold uppercase"
            @click="resourcesQuery.refetch()"
          >
            Try again
          </button>
        </section>

        <section v-else class="rounded-lg border-2 border-dc-ink bg-dc-paper p-5">
          <div class="flex flex-wrap items-center justify-between gap-3 border-b border-dc-border pb-4">
            <div class="flex flex-wrap items-center gap-2.5">
              <h2 class="text-xl font-semibold text-dc-ink">Resource links</h2>
              <span class="rounded-full border border-dc-border bg-dc-canvas px-2.5 py-0.5 font-mono text-xs font-semibold text-dc-ink">
                {{ resources.length }} total
              </span>
              <span class="rounded-full border border-dc-border bg-dc-paper px-2.5 py-0.5 font-mono text-xs text-dc-gray">
                {{ publishedCount }} published
              </span>
              <span v-if="featuredCount > 0" class="rounded-full border border-dc-ink bg-dc-yellow px-2.5 py-0.5 font-mono text-xs font-semibold text-dc-ink">
                {{ featuredCount }} featured
              </span>
            </div>
            <p class="text-xs text-dc-gray">
              Featured items stay pinned first. Reorder items within Featured or Standard using the arrows.
            </p>
          </div>

          <div v-if="!resources.length" class="mt-5 rounded-md border border-dashed border-dc-border bg-dc-canvas/50 px-5 py-10 text-center">
            <p class="text-sm font-medium text-dc-ink">No conference resources added yet.</p>
            <p class="mt-1 text-sm text-dc-gray">
              Paste a Google Doc, Sheet, Slides deck, Drive folder, Form, or external link to publish it on devcongress.org/devcon26/resources.
            </p>
            <button
              type="button"
              class="resource-press mt-4 min-h-11 rounded-md border-2 border-dc-ink bg-dc-yellow px-4 py-2 font-mono text-xs font-semibold uppercase text-dc-ink"
              @click="openCreateDrawer($event)"
            >
              Add first resource
            </button>
          </div>

          <ul v-else class="mt-2 divide-y divide-dc-border" aria-label="Conference website resources">
            <li
              v-for="(resource, index) in resources"
              :key="resource.id"
              class="resource-row flex flex-col gap-4 py-4 sm:flex-row sm:items-start sm:justify-between"
            >
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="inline-flex items-center rounded border border-dc-ink bg-dc-canvas px-2 py-0.5 font-mono text-[11px] font-semibold uppercase text-dc-ink">
                    {{ websiteResourceKindShortLabel(resource.kind) }}
                  </span>
                  <span
                    v-if="resource.featured"
                    class="inline-flex items-center rounded border border-dc-ink bg-dc-yellow px-2 py-0.5 font-mono text-[11px] font-semibold uppercase text-dc-ink"
                  >
                    Featured
                  </span>
                  <span
                    class="inline-flex items-center rounded border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase"
                    :class="resource.published ? 'border-emerald-700/30 bg-emerald-50 text-emerald-900' : 'border-dc-border bg-dc-canvas text-dc-gray'"
                  >
                    {{ resource.published ? 'Published' : 'Hidden' }}
                  </span>
                  <span
                    v-if="resource.category"
                    class="inline-flex items-center rounded border border-dc-border bg-dc-paper px-2 py-0.5 text-xs font-medium text-dc-gray"
                  >
                    {{ resource.category }}
                  </span>
                </div>

                <h3 class="mt-2 text-base font-semibold text-dc-ink">{{ resource.title }}</h3>
                <p v-if="resource.description" class="mt-1 text-sm leading-6 text-dc-gray">
                  {{ resource.description }}
                </p>
                <div class="mt-1.5 flex flex-wrap items-center gap-3 text-xs">
                  <a
                    :href="resource.url"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="max-w-full truncate text-dc-gray underline decoration-dc-border underline-offset-2 hover:text-dc-ink"
                  >
                    {{ displayHostPath(resource.url) }} ↗
                  </a>
                </div>
              </div>

              <div class="flex shrink-0 flex-wrap items-center gap-2">
                <div class="flex items-center gap-1">
                  <button
                    type="button"
                    class="resource-press inline-flex min-h-9 min-w-9 items-center justify-center rounded border border-dc-border text-dc-ink hover:border-dc-ink disabled:cursor-not-allowed disabled:opacity-40"
                    :disabled="!canMoveResource(index, -1) || reordering"
                    :aria-label="`Move ${resource.title} earlier`"
                    title="Move earlier"
                    @click="moveResource(index, -1)"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    class="resource-press inline-flex min-h-9 min-w-9 items-center justify-center rounded border border-dc-border text-dc-ink hover:border-dc-ink disabled:cursor-not-allowed disabled:opacity-40"
                    :disabled="!canMoveResource(index, 1) || reordering"
                    :aria-label="`Move ${resource.title} later`"
                    title="Move later"
                    @click="moveResource(index, 1)"
                  >
                    ↓
                  </button>
                </div>

                <button
                  type="button"
                  class="resource-press min-h-9 rounded border px-2.5 font-mono text-[11px] font-semibold uppercase"
                  :class="resource.featured ? 'border-dc-ink bg-dc-yellow text-dc-ink' : 'border-dc-border bg-dc-paper text-dc-gray hover:border-dc-ink hover:text-dc-ink'"
                  :disabled="togglingId === resource.id"
                  @click="toggleFeatured(resource)"
                >
                  {{ resource.featured ? 'Featured' : 'Feature' }}
                </button>

                <button
                  type="button"
                  class="resource-press min-h-9 rounded border px-2.5 font-mono text-[11px] font-semibold uppercase"
                  :class="resource.published ? 'border-dc-border bg-dc-paper text-dc-ink hover:border-dc-ink' : 'border-dc-pink bg-dc-paper text-dc-pink'"
                  :disabled="togglingId === resource.id"
                  @click="togglePublished(resource)"
                >
                  {{ resource.published ? 'Unpublish' : 'Publish' }}
                </button>

                <a
                  :href="resource.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="resource-press inline-flex min-h-9 items-center rounded border border-dc-border px-2.5 font-mono text-[11px] font-semibold uppercase text-dc-ink hover:border-dc-ink"
                >
                  Open ↗
                </a>

                <button
                  type="button"
                  class="resource-press min-h-9 rounded border border-dc-ink px-3 font-mono text-[11px] font-semibold uppercase text-dc-ink hover:bg-dc-canvas"
                  @click="openEditDrawer(resource, $event)"
                >
                  Edit
                </button>

                <button
                  type="button"
                  class="resource-press min-h-9 rounded border border-dc-border px-3 font-mono text-[11px] font-semibold uppercase text-dc-pink hover:border-dc-pink"
                  @click="pendingDelete = resource"
                >
                  Delete
                </button>
              </div>
            </li>
          </ul>
        </section>
      </section>
    </div>

    <Teleport to="body">
      <Transition name="resource-drawer">
        <div
          v-if="drawerOpen"
          class="fixed inset-0 z-50 flex justify-end bg-dc-ink/40"
          @click.self="closeDrawer"
        >
          <section
            ref="drawerPanel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="resource-drawer-title"
            class="resource-drawer-panel flex h-full w-full max-w-lg flex-col overflow-y-auto border-l-2 border-dc-ink bg-dc-paper p-5 sm:p-6"
          >
            <header class="flex items-start justify-between gap-3 border-b border-dc-border pb-4">
              <div>
                <p class="editorial-eyebrow">{{ editingResource ? 'Edit conference resource' : 'New conference resource' }}</p>
                <h2 id="resource-drawer-title" class="mt-1 text-xl font-semibold text-dc-ink">
                  {{ editingResource ? editingResource.title : 'Add resource link' }}
                </h2>
              </div>
              <button
                ref="drawerCloseButton"
                type="button"
                class="resource-press inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-dc-border text-lg text-dc-ink hover:border-dc-ink"
                aria-label="Close resource editor"
                :disabled="saving"
                @click="closeDrawer"
              >
                ×
              </button>
            </header>

            <form class="mt-5 flex flex-1 flex-col justify-between gap-6" novalidate @submit.prevent="saveResource">
              <div class="space-y-5">
                <label class="block" for="website-resource-url">
                  <span class="editorial-label">Resource URL</span>
                  <input
                    id="website-resource-url"
                    ref="urlInput"
                    v-model="form.url"
                    type="url"
                    maxlength="2048"
                    required
                    spellcheck="false"
                    placeholder="https://docs.google.com/document/d/..."
                    class="editorial-input mt-2"
                    @input="formError = ''"
                  >
                </label>

                <div>
                  <AppDropdown
                    :model-value="form.kind"
                    :options="kindOptions"
                    label="Resource type"
                    :teleport="true"
                    @update:model-value="setKind"
                  />
                  <p v-if="showAutoDetectedHint" class="mt-1.5 text-xs text-dc-gray">
                    Auto-detected as {{ websiteResourceKindLabel(form.kind) }} from URL.
                  </p>
                </div>

                <label class="block" for="website-resource-title">
                  <span class="editorial-label">Title</span>
                  <input
                    id="website-resource-title"
                    v-model="form.title"
                    type="text"
                    maxlength="160"
                    required
                    placeholder="e.g. Speaker Handbook & Slide Guidelines"
                    class="editorial-input mt-2"
                    @input="formError = ''"
                  >
                </label>

                <label class="block" for="website-resource-description">
                  <span class="editorial-label">Description (optional)</span>
                  <textarea
                    id="website-resource-description"
                    v-model="form.description"
                    rows="3"
                    maxlength="500"
                    placeholder="Brief context shown below the resource title on devcongress.org."
                    class="editorial-input mt-2"
                    @input="formError = ''"
                  />
                </label>

                <label class="block" for="website-resource-category">
                  <span class="editorial-label">Category (optional)</span>
                  <input
                    id="website-resource-category"
                    v-model="form.category"
                    type="text"
                    maxlength="80"
                    placeholder="e.g. Speakers, Volunteers, Logistics"
                    class="editorial-input mt-2"
                    @input="formError = ''"
                  >
                </label>

                <div class="space-y-3 rounded-lg border border-dc-border bg-dc-canvas/50 p-3.5">
                  <label class="flex min-h-11 cursor-pointer items-center justify-between gap-3">
                    <span>
                      <span class="block text-sm font-semibold text-dc-ink">Feature at top of resources</span>
                      <span class="block text-xs text-dc-gray">Pinned resources appear ahead of standard links.</span>
                    </span>
                    <input
                      v-model="form.featured"
                      type="checkbox"
                      class="h-5 w-5 shrink-0 accent-dc-pink"
                    >
                  </label>

                  <label class="flex min-h-11 cursor-pointer items-center justify-between gap-3 border-t border-dc-border pt-3">
                    <span>
                      <span class="block text-sm font-semibold text-dc-ink">Published on devcongress.org</span>
                      <span class="block text-xs text-dc-gray">Uncheck to keep this link saved as a hidden draft.</span>
                    </span>
                    <input
                      v-model="form.published"
                      type="checkbox"
                      class="h-5 w-5 shrink-0 accent-dc-pink"
                    >
                  </label>
                </div>

                <p v-if="formError" class="rounded-md border border-dc-pink bg-dc-pink/5 px-3.5 py-2.5 text-sm font-medium text-dc-pink" role="alert">
                  {{ formError }}
                </p>
              </div>

              <div class="flex flex-wrap items-center justify-end gap-3 border-t border-dc-border pt-4">
                <button
                  type="button"
                  class="resource-press min-h-11 rounded-md border border-dc-border px-4 font-mono text-xs font-semibold uppercase text-dc-ink hover:border-dc-ink"
                  :disabled="saving"
                  @click="closeDrawer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  class="resource-press min-h-11 rounded-md border-2 border-dc-ink bg-dc-yellow px-5 font-mono text-xs font-semibold uppercase text-dc-ink disabled:cursor-not-allowed disabled:opacity-50"
                  :disabled="saving"
                >
                  {{ saving ? 'Saving…' : editingResource ? 'Save changes' : 'Add resource' }}
                </button>
              </div>
            </form>
          </section>
        </div>
      </Transition>
    </Teleport>

    <ConfirmDialog
      :open="Boolean(pendingDelete)"
      :title="`Remove ${pendingDelete?.title ?? 'resource'}?`"
      message="Remove this resource link from DevCon26? Changes take effect on devcongress.org/devcon26/resources within about a minute."
      confirm-label="Delete"
      busy-label="Deleting…"
      :busy="deleting"
      :danger="true"
      :above-drawer="true"
      @cancel="pendingDelete = null"
      @confirm="confirmDelete"
    />
  </div>
</template>

<style scoped>
.resource-press {
  transition:
    transform 120ms cubic-bezier(0.4, 0, 0.2, 1),
    background-color 160ms cubic-bezier(0.16, 1, 0.3, 1),
    border-color 160ms cubic-bezier(0.16, 1, 0.3, 1),
    color 160ms cubic-bezier(0.16, 1, 0.3, 1);
}

.resource-press:active:not(:disabled) {
  transform: scale(0.97);
}

.resource-row {
  transition: background-color 180ms cubic-bezier(0.16, 1, 0.3, 1);
}

.resource-drawer-enter-active,
.resource-drawer-leave-active {
  transition: opacity 220ms cubic-bezier(0.16, 1, 0.3, 1);
}

.resource-drawer-enter-active .resource-drawer-panel,
.resource-drawer-leave-active .resource-drawer-panel {
  transition: transform 240ms cubic-bezier(0.16, 1, 0.3, 1);
}

.resource-drawer-enter-from,
.resource-drawer-leave-to {
  opacity: 0;
}

.resource-drawer-enter-from .resource-drawer-panel,
.resource-drawer-leave-to .resource-drawer-panel {
  transform: translateX(24px);
}

@media (prefers-reduced-motion: reduce) {
  .resource-press,
  .resource-row,
  .resource-drawer-enter-active,
  .resource-drawer-leave-active,
  .resource-drawer-enter-active .resource-drawer-panel,
  .resource-drawer-leave-active .resource-drawer-panel {
    transition: none;
  }

  .resource-press:active:not(:disabled),
  .resource-drawer-enter-from .resource-drawer-panel,
  .resource-drawer-leave-to .resource-drawer-panel {
    transform: none;
  }
}
</style>
