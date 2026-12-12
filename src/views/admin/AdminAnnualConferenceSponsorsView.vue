<script setup lang="ts">
import { computed, nextTick, onUnmounted, reactive, ref, watch } from 'vue';
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { useRoute } from 'vue-router';
import AnnualConferenceNav from '@/src/components/AnnualConferenceNav.vue';
import AppDropdown from '@/src/components/AppDropdown.vue';
import ConfirmDialog from '@/src/components/ui/ConfirmDialog.vue';
import {
  WEBSITE_SPONSOR_CATEGORY_META,
  WEBSITE_SPONSOR_HEX_COLOR_PATTERN,
  type WebsiteSponsorCategory,
} from '@/lib/annual-conference-website-sponsors';
import {
  WebsiteSponsorProgrammeConflictError,
  clearAnnualConferenceWebsiteSponsorLogo,
  createAnnualConferenceWebsiteSponsor,
  deleteAnnualConferenceWebsiteSponsor,
  fetchAnnualConferenceWebsiteSponsors,
  queryKeys,
  reorderAnnualConferenceWebsiteSponsors,
  updateAnnualConferenceWebsiteSponsor,
  uploadAnnualConferenceWebsiteSponsorLogo,
  type AnnualConferenceWebsiteSponsorItem,
} from '@/src/lib/api';
import { notify } from '@/src/lib/notify';

const COLOR_PRESETS = [
  { label: 'No fill', value: '' },
  { label: 'White', value: '#FFFFFF' },
  { label: 'Warm stone', value: '#F2F0EA' },
  { label: 'Ink', value: '#000000' },
] as const;

const route = useRoute();
const queryClient = useQueryClient();
const year = computed(() => String(route.params.year ?? '2026'));

const sponsorsQuery = useQuery({
  queryKey: computed(() => queryKeys.annualConferenceWebsiteSponsors(year.value)),
  queryFn: () => fetchAnnualConferenceWebsiteSponsors(year.value),
});

const chapters = computed(() => {
  const all = sponsorsQuery.data.value?.sponsors ?? [];

  return WEBSITE_SPONSOR_CATEGORY_META.map((meta) => ({
    ...meta,
    items: all.filter((sponsor) => sponsor.category === meta.id),
  }));
});

const categoryOptions = WEBSITE_SPONSOR_CATEGORY_META.map((meta) => ({
  value: meta.id,
  label: meta.label,
}));

const drawerOpen = ref(false);
const editingSponsor = ref<AnnualConferenceWebsiteSponsorItem | null>(null);
const drawerPanel = ref<HTMLElement | null>(null);
const drawerCloseButton = ref<HTMLButtonElement | null>(null);
const primaryAddButton = ref<HTMLButtonElement | null>(null);
const logoFileInput = ref<HTMLInputElement | null>(null);
let drawerTrigger: HTMLElement | null = null;
let previousBodyOverflow = '';
let previousDocumentOverflow = '';
let appWasInert = false;

const saving = ref(false);
const revertingLogo = ref(false);
const reorderingCategory = ref<WebsiteSponsorCategory | null>(null);
const formError = ref('');
const selectedFile = ref<File | null>(null);
const selectedFilePreviewUrl = ref<string | null>(null);

const form = reactive({
  category: 'sponsors' as WebsiteSponsorCategory,
  name: '',
  url: '',
  backgroundColor: '#FFFFFF',
  logoUrl: '',
});

const pendingDelete = ref<{
  sponsor: AnnualConferenceWebsiteSponsorItem;
  conflictMessage: string | null;
  referencingSessions: string[];
} | null>(null);
const deleting = ref(false);

const normalizedPreviewBg = computed(() => {
  const trimmed = form.backgroundColor.trim();

  if (!trimmed) return null;
  const prefixed = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;

  return WEBSITE_SPONSOR_HEX_COLOR_PATTERN.test(prefixed) ? prefixed : null;
});

const colorInputHex = computed(() => {
  const bg = normalizedPreviewBg.value;

  if (!bg) return '#ffffff';
  if (bg.length === 4) {
    return `#${bg[1]}${bg[1]}${bg[2]}${bg[2]}${bg[3]}${bg[3]}`.toLowerCase();
  }
  if (bg.length >= 7) return bg.slice(0, 7).toLowerCase();

  return '#ffffff';
});

const previewLogoSrc = computed(() => {
  if (selectedFilePreviewUrl.value) return selectedFilePreviewUrl.value;
  if (form.logoUrl.trim().startsWith('https://')) return form.logoUrl.trim();

  return editingSponsor.value?.logoUrl ?? null;
});

function revokeFilePreview() {
  if (selectedFilePreviewUrl.value) {
    URL.revokeObjectURL(selectedFilePreviewUrl.value);
    selectedFilePreviewUrl.value = null;
  }
}

function resetForm(category: WebsiteSponsorCategory = 'sponsors', sponsor: AnnualConferenceWebsiteSponsorItem | null = null) {
  revokeFilePreview();
  selectedFile.value = null;
  if (logoFileInput.value) logoFileInput.value.value = '';
  formError.value = '';

  if (sponsor) {
    form.category = sponsor.category;
    form.name = sponsor.name;
    form.url = sponsor.url ?? '';
    form.backgroundColor = sponsor.backgroundColor ?? '';
    form.logoUrl = sponsor.seedLogoUrl?.startsWith('https://') ? sponsor.seedLogoUrl : '';
  } else {
    form.category = category;
    form.name = '';
    form.url = '';
    form.backgroundColor = '#FFFFFF';
    form.logoUrl = '';
  }
}

function openCreateDrawer(category: WebsiteSponsorCategory = 'sponsors', event?: Event) {
  drawerTrigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : document.activeElement instanceof HTMLElement ? document.activeElement : null;
  editingSponsor.value = null;
  resetForm(category, null);
  drawerOpen.value = true;
}

function openEditDrawer(sponsor: AnnualConferenceWebsiteSponsorItem, event?: Event) {
  drawerTrigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : document.activeElement instanceof HTMLElement ? document.activeElement : null;
  editingSponsor.value = sponsor;
  resetForm(sponsor.category, sponsor);
  drawerOpen.value = true;
}

function closeDrawer() {
  if (saving.value || revertingLogo.value) return;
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
    if (drawerOpen.value) drawerCloseButton.value?.focus();
  } else if (!open && wasOpen) {
    unlockPage();
    revokeFilePreview();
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
  revokeFilePreview();
});

function onFileSelected(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] ?? null;

  revokeFilePreview();
  formError.value = '';

  if (!file) {
    selectedFile.value = null;

    return;
  }

  if (file.size > 2 * 1024 * 1024) {
    selectedFile.value = null;
    input.value = '';
    formError.value = 'Logo image must be 2 MB or smaller.';

    return;
  }

  selectedFile.value = file;
  selectedFilePreviewUrl.value = URL.createObjectURL(file);
}

function setCategory(value: string | number) {
  if (value === 'sponsors' || value === 'media' || value === 'community') {
    form.category = value;
  }
}

function onNativeColorInput(event: Event) {
  const target = event.target as HTMLInputElement;

  form.backgroundColor = target.value.toUpperCase();
}

async function invalidateSponsors() {
  await queryClient.invalidateQueries({ queryKey: queryKeys.annualConferenceWebsiteSponsors(year.value) });
}

async function saveSponsor() {
  if (saving.value) return;
  formError.value = '';

  const name = form.name.trim();
  const url = form.url.trim();
  const bg = form.backgroundColor.trim();
  const externalLogoUrl = form.logoUrl.trim();

  if (!name) {
    formError.value = 'Enter the sponsor or partner name.';

    return;
  }

  if (url) {
    try {
      const parsed = new URL(url);

      if (!['http:', 'https:'].includes(parsed.protocol)) {
        formError.value = 'Enter a valid http:// or https:// website link.';

        return;
      }
    } catch {
      formError.value = 'Enter a valid http:// or https:// website link.';

      return;
    }
  }

  if (bg) {
    const candidate = bg.startsWith('#') ? bg : `#${bg}`;

    if (!WEBSITE_SPONSOR_HEX_COLOR_PATTERN.test(candidate)) {
      formError.value = 'Enter a valid hex color such as #F2F0EA or leave blank for no background.';

      return;
    }
  }

  if (!editingSponsor.value && !selectedFile.value && !externalLogoUrl) {
    formError.value = 'Upload a logo image or provide an https:// logo URL.';

    return;
  }

  if (
    editingSponsor.value
    && !editingSponsor.value.hasUploadedLogo
    && editingSponsor.value.seedLogoUrl?.startsWith('https://')
    && !selectedFile.value
    && !externalLogoUrl
  ) {
    formError.value = 'Upload a replacement logo image or keep a valid https:// logo URL.';

    return;
  }

  saving.value = true;

  try {
    if (!editingSponsor.value) {
      const payload = new FormData();

      payload.set('name', name);
      payload.set('category', form.category);
      payload.set('url', url);
      payload.set('backgroundColor', bg);
      if (externalLogoUrl) payload.set('logoUrl', externalLogoUrl);
      if (selectedFile.value) payload.set('logo', selectedFile.value);

      await createAnnualConferenceWebsiteSponsor(year.value, payload);
      await invalidateSponsors();
      drawerOpen.value = false;
      notify.success(`Added ${name} to the website lineup.`);

      return;
    }

    let hasUploaded = editingSponsor.value.hasUploadedLogo;

    if (selectedFile.value) {
      const uploadedResult = await uploadAnnualConferenceWebsiteSponsorLogo(
        year.value,
        editingSponsor.value.id,
        selectedFile.value,
      );

      hasUploaded = uploadedResult.sponsor.hasUploadedLogo;
    }

    const patchPayload: {
      name: string;
      category: WebsiteSponsorCategory;
      url: string | null;
      backgroundColor: string | null;
      logoUrl?: string | null;
    } = {
      name,
      category: form.category,
      url: url || null,
      backgroundColor: bg || null,
    };

    if (externalLogoUrl) {
      patchPayload.logoUrl = externalLogoUrl;
    } else if (editingSponsor.value.seedLogoUrl?.startsWith('https://') && hasUploaded) {
      patchPayload.logoUrl = null;
    }

    await updateAnnualConferenceWebsiteSponsor(year.value, editingSponsor.value.id, patchPayload);

    await invalidateSponsors();
    drawerOpen.value = false;
    notify.success(`Saved changes to ${name}.`);
  } catch (error) {
    formError.value = error instanceof Error ? error.message : 'Unable to save sponsor changes.';
  } finally {
    saving.value = false;
  }
}

async function revertUploadedLogo() {
  if (!editingSponsor.value || revertingLogo.value) return;
  revertingLogo.value = true;
  formError.value = '';

  try {
    const result = await clearAnnualConferenceWebsiteSponsorLogo(year.value, editingSponsor.value.id);

    editingSponsor.value = result.sponsor;
    revokeFilePreview();
    selectedFile.value = null;
    if (logoFileInput.value) logoFileInput.value.value = '';
    await invalidateSponsors();
    notify.success(`Reverted ${result.sponsor.name} to its default logo.`);
  } catch (error) {
    formError.value = error instanceof Error ? error.message : 'Unable to revert logo.';
  } finally {
    revertingLogo.value = false;
  }
}

async function moveSponsor(category: WebsiteSponsorCategory, items: AnnualConferenceWebsiteSponsorItem[], index: number, direction: -1 | 1) {
  const targetIndex = index + direction;

  if (reorderingCategory.value || targetIndex < 0 || targetIndex >= items.length) return;
  const orderedIds = items.map((item) => item.id);
  const [moved] = orderedIds.splice(index, 1);

  orderedIds.splice(targetIndex, 0, moved);
  reorderingCategory.value = category;

  try {
    await reorderAnnualConferenceWebsiteSponsors(year.value, category, orderedIds);
    await invalidateSponsors();
  } catch (error) {
    notify.error(error instanceof Error ? error.message : 'Unable to reorder sponsors.');
  } finally {
    reorderingCategory.value = null;
  }
}

function requestDelete(sponsor: AnnualConferenceWebsiteSponsorItem) {
  pendingDelete.value = {
    sponsor,
    conflictMessage: null,
    referencingSessions: [],
  };
}

const deleteDialogMessage = computed(() => {
  const target = pendingDelete.value;

  if (!target) return '';
  if (target.conflictMessage) {
    const list = target.referencingSessions.length
      ? ` Linked sessions: ${target.referencingSessions.join(', ')}.`
      : '';

    return `${target.conflictMessage}${list}`;
  }

  return `Remove ${target.sponsor.name} from the public DevCon26 page? Changes take effect on devcongress.org/devcon26 within about a minute.`;
});

async function confirmDelete() {
  const target = pendingDelete.value;

  if (!target || deleting.value) return;
  deleting.value = true;

  try {
    await deleteAnnualConferenceWebsiteSponsor(
      year.value,
      target.sponsor.id,
      Boolean(target.conflictMessage),
    );
    pendingDelete.value = null;
    if (editingSponsor.value?.id === target.sponsor.id) {
      drawerOpen.value = false;
    }
    await invalidateSponsors();
    notify.success(`Removed ${target.sponsor.name} from the website.`);
  } catch (error) {
    if (error instanceof WebsiteSponsorProgrammeConflictError) {
      pendingDelete.value = {
        sponsor: target.sponsor,
        conflictMessage: error.message,
        referencingSessions: error.referencingSessions,
      };

      return;
    }

    notify.error(error instanceof Error ? error.message : 'Unable to remove sponsor.');
    pendingDelete.value = null;
  } finally {
    deleting.value = false;
  }
}
</script>

<template>
  <div class="editorial-page">
    <div class="editorial-wrap">
      <AnnualConferenceNav :show-page-heading="false" />

      <section class="space-y-6" aria-labelledby="website-sponsors-heading">
        <header class="flex flex-wrap items-end justify-between gap-4 border-b border-dc-border pb-5">
          <div>
            <p class="editorial-eyebrow">Public conference website</p>
            <h1 id="website-sponsors-heading" class="mt-1 text-2xl font-semibold text-dc-ink sm:text-3xl">Website sponsors &amp; partners</h1>
            <p class="mt-2 max-w-2xl text-sm leading-6 text-dc-gray">
              Manage the Sponsors, Media Partners, and Community Partners displayed on devcongress.org/devcon26 and linked inside programme sessions.
            </p>
          </div>
          <button
            ref="primaryAddButton"
            type="button"
            class="sponsor-press min-h-11 rounded-md border-2 border-dc-ink bg-dc-yellow px-4 py-2 font-mono text-xs font-semibold uppercase text-dc-ink"
            @click="openCreateDrawer('sponsors', $event)"
          >
            Add sponsor or partner
          </button>
        </header>

        <div
          v-if="sponsorsQuery.isLoading.value && !sponsorsQuery.data.value"
          class="space-y-6"
          role="status"
          aria-busy="true"
          aria-label="Loading website sponsors"
        >
          <span class="sr-only">Loading website sponsors…</span>
          <section v-for="placeholderChapter in 2" :key="placeholderChapter" class="rounded-lg border-2 border-dc-ink bg-dc-paper p-5">
            <div class="flex flex-wrap items-center justify-between gap-3 border-b border-dc-border pb-4">
              <div class="space-y-2">
                <span class="block h-5 w-36 animate-pulse rounded bg-dc-border/80" />
                <span class="block h-3.5 w-64 max-w-full animate-pulse rounded bg-dc-border/60" />
              </div>
              <span class="block h-9 w-28 animate-pulse rounded-md bg-dc-border/70" />
            </div>
            <div class="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div v-for="card in 3" :key="card" class="rounded-lg border border-dc-border p-4">
                <span class="block h-28 w-full animate-pulse rounded-md bg-dc-border/60" />
                <div class="mt-3 flex items-center justify-between gap-2">
                  <span class="block h-4 w-28 animate-pulse rounded bg-dc-border/80" />
                  <span class="block h-3.5 w-16 animate-pulse rounded bg-dc-border/60" />
                </div>
                <div class="mt-3 flex items-center gap-2 border-t border-dc-border pt-3">
                  <span class="block h-8 w-16 animate-pulse rounded bg-dc-border/70" />
                  <span class="block h-8 w-16 animate-pulse rounded bg-dc-border/60" />
                </div>
              </div>
            </div>
          </section>
        </div>

        <section v-else-if="sponsorsQuery.isError.value" class="editorial-panel border-dc-pink p-6">
          <h2 class="text-lg font-semibold text-dc-ink">Website sponsors could not be loaded.</h2>
          <p class="mt-2 text-sm text-dc-gray">
            {{ sponsorsQuery.error.value instanceof Error ? sponsorsQuery.error.value.message : 'Check that the website sponsors migration is applied, then try again.' }}
          </p>
          <button
            type="button"
            class="sponsor-press mt-4 min-h-11 rounded-md border-2 border-dc-ink bg-dc-yellow px-4 py-2 font-mono text-xs font-semibold uppercase"
            @click="sponsorsQuery.refetch()"
          >
            Try again
          </button>
        </section>

        <div v-else class="space-y-6">
          <section
            v-for="chapter in chapters"
            :key="chapter.id"
            class="rounded-lg border-2 border-dc-ink bg-dc-paper p-5"
            :aria-labelledby="`chapter-heading-${chapter.id}`"
          >
            <div class="flex flex-wrap items-start justify-between gap-3 border-b border-dc-border pb-4">
              <div>
                <div class="flex items-center gap-2.5">
                  <h2 :id="`chapter-heading-${chapter.id}`" class="text-xl font-semibold text-dc-ink">{{ chapter.label }}</h2>
                  <span class="rounded-full border border-dc-border bg-dc-canvas px-2.5 py-0.5 font-mono text-xs font-semibold text-dc-ink">
                    {{ chapter.items.length }}
                  </span>
                </div>
                <p class="mt-1 text-sm text-dc-gray">{{ chapter.description }}</p>
              </div>
              <button
                type="button"
                class="sponsor-press min-h-10 rounded-md border border-dc-ink bg-dc-paper px-3.5 py-2 font-mono text-[11px] font-semibold uppercase text-dc-ink hover:bg-dc-canvas"
                @click="openCreateDrawer(chapter.id, $event)"
              >
                + Add {{ chapter.singularLabel.toLowerCase() }}
              </button>
            </div>

            <p v-if="!chapter.items.length" class="mt-4 rounded-md border border-dashed border-dc-border bg-dc-canvas/50 px-4 py-6 text-center text-sm text-dc-gray">
              No {{ chapter.label.toLowerCase() }} listed right now. An empty group stays hidden on the public DevCon26 page.
            </p>

            <ul v-else class="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" :aria-label="chapter.label">
              <li
                v-for="(sponsor, index) in chapter.items"
                :key="sponsor.id"
                class="sponsor-card flex flex-col justify-between rounded-lg border border-dc-border bg-dc-paper p-4"
              >
                <div>
                  <div
                    class="sponsor-logo-preview flex h-32 items-center justify-center rounded-md border border-dc-border p-4"
                    :style="sponsor.backgroundColor ? { backgroundColor: sponsor.backgroundColor } : { backgroundColor: 'transparent' }"
                  >
                    <img
                      :src="sponsor.logoUrl"
                      :alt="`${sponsor.name} logo`"
                      class="max-h-20 max-w-full object-contain"
                      loading="lazy"
                      decoding="async"
                    >
                  </div>

                  <div class="mt-3 flex items-start justify-between gap-2">
                    <div class="min-w-0">
                      <h3 class="truncate text-base font-semibold text-dc-ink">{{ sponsor.name }}</h3>
                      <a
                        v-if="sponsor.url"
                        :href="sponsor.url"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="mt-0.5 block truncate text-xs text-dc-gray underline decoration-dc-border underline-offset-2 hover:text-dc-ink"
                      >
                        {{ sponsor.url.replace(/^https?:\/\//, '').replace(/\/$/, '') }} ↗
                      </a>
                      <p v-else class="mt-0.5 text-xs text-dc-gray">No link</p>
                    </div>
                    <span
                      v-if="sponsor.backgroundColor"
                      class="inline-flex shrink-0 items-center gap-1.5 rounded border border-dc-border px-2 py-0.5 font-mono text-[10px] uppercase text-dc-gray"
                      :title="`Tile color ${sponsor.backgroundColor}`"
                    >
                      <span class="h-2.5 w-2.5 rounded-sm border border-dc-ink/20" :style="{ backgroundColor: sponsor.backgroundColor }" />
                      {{ sponsor.backgroundColor }}
                    </span>
                  </div>
                </div>

                <div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-dc-border pt-3">
                  <div class="flex items-center gap-1">
                    <button
                      type="button"
                      class="sponsor-press inline-flex min-h-9 min-w-9 items-center justify-center rounded border border-dc-border text-dc-ink hover:border-dc-ink disabled:cursor-not-allowed disabled:opacity-40"
                      :disabled="index === 0 || reorderingCategory === chapter.id"
                      :aria-label="`Move ${sponsor.name} earlier in ${chapter.label}`"
                      title="Move earlier"
                      @click="moveSponsor(chapter.id, chapter.items, index, -1)"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      class="sponsor-press inline-flex min-h-9 min-w-9 items-center justify-center rounded border border-dc-border text-dc-ink hover:border-dc-ink disabled:cursor-not-allowed disabled:opacity-40"
                      :disabled="index === chapter.items.length - 1 || reorderingCategory === chapter.id"
                      :aria-label="`Move ${sponsor.name} later in ${chapter.label}`"
                      title="Move later"
                      @click="moveSponsor(chapter.id, chapter.items, index, 1)"
                    >
                      ↓
                    </button>
                  </div>

                  <div class="flex items-center gap-2">
                    <button
                      type="button"
                      class="sponsor-press min-h-9 rounded border border-dc-ink px-3 font-mono text-[11px] font-semibold uppercase text-dc-ink hover:bg-dc-canvas"
                      @click="openEditDrawer(sponsor, $event)"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      class="sponsor-press min-h-9 rounded border border-dc-border px-3 font-mono text-[11px] font-semibold uppercase text-dc-pink hover:border-dc-pink"
                      @click="requestDelete(sponsor)"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </li>
            </ul>
          </section>
        </div>
      </section>
    </div>

    <Teleport to="body">
      <Transition name="sponsor-drawer">
        <div
          v-if="drawerOpen"
          class="fixed inset-0 z-50 flex justify-end bg-dc-ink/40"
          @click.self="closeDrawer"
        >
          <section
            ref="drawerPanel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sponsor-drawer-title"
            class="sponsor-drawer-panel flex h-full w-full max-w-lg flex-col overflow-y-auto border-l-2 border-dc-ink bg-dc-paper p-5 sm:p-6"
          >
            <header class="flex items-start justify-between gap-3 border-b border-dc-border pb-4">
              <div>
                <p class="editorial-eyebrow">{{ editingSponsor ? 'Edit partner tile' : 'New partner tile' }}</p>
                <h2 id="sponsor-drawer-title" class="mt-1 text-xl font-semibold text-dc-ink">
                  {{ editingSponsor ? editingSponsor.name : 'Add to website' }}
                </h2>
              </div>
              <button
                ref="drawerCloseButton"
                type="button"
                class="sponsor-press inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-dc-border text-lg text-dc-ink hover:border-dc-ink"
                aria-label="Close sponsor editor"
                :disabled="saving || revertingLogo"
                @click="closeDrawer"
              >
                ×
              </button>
            </header>

            <form class="mt-5 flex flex-1 flex-col justify-between gap-6" novalidate @submit.prevent="saveSponsor">
              <div class="space-y-5">
                <div>
                  <span class="editorial-label">Website tile preview</span>
                  <div class="mt-2 rounded-lg border-2 border-dc-ink bg-dc-canvas p-4">
                    <div class="mx-auto max-w-xs rounded-lg border-2 border-dc-ink bg-dc-paper p-3">
                      <div
                        class="flex h-28 items-center justify-center rounded-md border border-dc-border p-4"
                        :style="normalizedPreviewBg ? { backgroundColor: normalizedPreviewBg } : { backgroundColor: 'transparent' }"
                      >
                        <img
                          v-if="previewLogoSrc"
                          :src="previewLogoSrc"
                          :alt="form.name.trim() || 'Sponsor logo preview'"
                          class="max-h-16 max-w-full object-contain"
                        >
                        <span v-else class="text-xs text-dc-gray">Upload a logo below</span>
                      </div>
                      <div class="mt-2.5 flex items-center justify-between gap-2 px-1 text-sm font-semibold text-dc-ink">
                        <span class="truncate">{{ form.name.trim() || 'Organisation name' }}</span>
                        <span v-if="form.url.trim()" aria-hidden="true">↗</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div>
                  <AppDropdown
                    :model-value="form.category"
                    :options="categoryOptions"
                    label="Group on website"
                    :teleport="true"
                    @update:model-value="setCategory"
                  />
                </div>

                <label class="block" for="website-sponsor-name">
                  <span class="editorial-label">Name</span>
                  <input
                    id="website-sponsor-name"
                    v-model="form.name"
                    type="text"
                    maxlength="160"
                    required
                    placeholder="e.g. Appyl"
                    class="editorial-input mt-2"
                    @input="formError = ''"
                  >
                </label>

                <label class="block" for="website-sponsor-url">
                  <span class="editorial-label">Website link (optional)</span>
                  <input
                    id="website-sponsor-url"
                    v-model="form.url"
                    type="url"
                    maxlength="2048"
                    spellcheck="false"
                    placeholder="https://appyl.ai"
                    class="editorial-input mt-2"
                    @input="formError = ''"
                  >
                </label>

                <div>
                  <label class="block" for="website-sponsor-logo-file">
                    <span class="editorial-label">{{ editingSponsor ? 'Replace logo image' : 'Logo image' }}</span>
                    <input
                      id="website-sponsor-logo-file"
                      ref="logoFileInput"
                      type="file"
                      accept="image/png,image/webp,image/jpeg,image/avif"
                      class="mt-2 block w-full text-sm text-dc-ink file:mr-3 file:min-h-10 file:cursor-pointer file:rounded-md file:border file:border-dc-ink file:bg-dc-canvas file:px-3.5 file:py-1.5 file:font-mono file:text-xs file:font-semibold file:uppercase file:text-dc-ink"
                      @change="onFileSelected"
                    >
                  </label>
                  <p class="mt-1.5 text-xs text-dc-gray">PNG, WebP, JPG, or AVIF up to 2 MB.</p>
                  <button
                    v-if="editingSponsor?.hasUploadedLogo && editingSponsor.seedLogoUrl"
                    type="button"
                    class="sponsor-press mt-2 text-xs font-semibold text-dc-pink underline underline-offset-2"
                    :disabled="revertingLogo || saving"
                    @click="revertUploadedLogo"
                  >
                    {{ revertingLogo ? 'Reverting…' : 'Revert to default logo' }}
                  </button>

                  <label v-if="!editingSponsor || editingSponsor.seedLogoUrl?.startsWith('https://')" class="mt-3 block" for="website-sponsor-logo-url">
                    <span class="editorial-label">Or external HTTPS logo URL (optional)</span>
                    <input
                      id="website-sponsor-logo-url"
                      v-model="form.logoUrl"
                      type="url"
                      maxlength="2048"
                      spellcheck="false"
                      placeholder="https://example.com/logo.png"
                      class="editorial-input mt-2"
                      @input="formError = ''"
                    >
                  </label>
                </div>

                <div>
                  <label class="block" for="website-sponsor-bg">
                    <span class="editorial-label">Logo rectangle color (optional)</span>
                  </label>
                  <div class="mt-2 flex items-center gap-2.5">
                    <input
                      aria-label="Pick logo rectangle color"
                      type="color"
                      :value="colorInputHex"
                      class="app-form-control sponsor-color-picker h-[50px] w-14 shrink-0 cursor-pointer rounded-md border border-dc-border bg-dc-paper p-1"
                      @input="onNativeColorInput"
                    >
                    <input
                      id="website-sponsor-bg"
                      v-model="form.backgroundColor"
                      type="text"
                      maxlength="16"
                      spellcheck="false"
                      placeholder="#F2F0EA or leave blank"
                      class="editorial-input flex-1 font-mono"
                      @input="formError = ''"
                    >
                  </div>
                  <div class="mt-2.5 flex flex-wrap gap-2">
                    <button
                      v-for="preset in COLOR_PRESETS"
                      :key="preset.label"
                      type="button"
                      class="sponsor-press inline-flex min-h-9 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium"
                      :class="form.backgroundColor.trim().toUpperCase() === preset.value.toUpperCase() ? 'border-dc-ink bg-dc-yellow text-dc-ink' : 'border-dc-border bg-dc-paper text-dc-gray hover:border-dc-ink hover:text-dc-ink'"
                      @click="form.backgroundColor = preset.value"
                    >
                      <span
                        v-if="preset.value"
                        class="h-3 w-3 rounded-sm border border-dc-ink/30"
                        :style="{ backgroundColor: preset.value }"
                      />
                      {{ preset.label }}
                    </button>
                  </div>
                </div>

                <p v-if="formError" class="rounded-md border border-dc-pink bg-dc-pink/5 px-3.5 py-2.5 text-sm font-medium text-dc-pink" role="alert">
                  {{ formError }}
                </p>
              </div>

              <div class="flex flex-wrap items-center justify-end gap-3 border-t border-dc-border pt-4">
                <button
                  type="button"
                  class="sponsor-press min-h-11 rounded-md border border-dc-border px-4 font-mono text-xs font-semibold uppercase text-dc-ink hover:border-dc-ink"
                  :disabled="saving || revertingLogo"
                  @click="closeDrawer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  class="sponsor-press min-h-11 rounded-md border-2 border-dc-ink bg-dc-yellow px-5 font-mono text-xs font-semibold uppercase text-dc-ink disabled:cursor-not-allowed disabled:opacity-50"
                  :disabled="saving || revertingLogo"
                >
                  {{ saving ? 'Saving…' : editingSponsor ? 'Save changes' : 'Add to website' }}
                </button>
              </div>
            </form>
          </section>
        </div>
      </Transition>
    </Teleport>

    <ConfirmDialog
      :open="Boolean(pendingDelete)"
      :title="pendingDelete?.conflictMessage ? `Unlink and remove ${pendingDelete.sponsor.name}?` : `Remove ${pendingDelete?.sponsor.name ?? 'sponsor'}?`"
      :message="deleteDialogMessage"
      :confirm-label="pendingDelete?.conflictMessage ? 'Unlink and remove' : 'Remove'"
      busy-label="Removing…"
      :busy="deleting"
      :danger="true"
      :above-drawer="true"
      @cancel="pendingDelete = null"
      @confirm="confirmDelete"
    />
  </div>
</template>

<style scoped>
.sponsor-press {
  transition:
    transform 120ms cubic-bezier(0.4, 0, 0.2, 1),
    background-color 160ms cubic-bezier(0.16, 1, 0.3, 1),
    border-color 160ms cubic-bezier(0.16, 1, 0.3, 1),
    color 160ms cubic-bezier(0.16, 1, 0.3, 1);
}

.sponsor-press:active:not(:disabled) {
  transform: scale(0.97);
}

.sponsor-card {
  transition: border-color 180ms cubic-bezier(0.16, 1, 0.3, 1);
}

@media (hover: hover) and (pointer: fine) {
  .sponsor-card:hover {
    border-color: #111111;
  }
}

.sponsor-drawer-enter-active,
.sponsor-drawer-leave-active {
  transition: opacity 220ms cubic-bezier(0.16, 1, 0.3, 1);
}

.sponsor-drawer-enter-active .sponsor-drawer-panel,
.sponsor-drawer-leave-active .sponsor-drawer-panel {
  transition: transform 240ms cubic-bezier(0.16, 1, 0.3, 1);
}

.sponsor-drawer-enter-from,
.sponsor-drawer-leave-to {
  opacity: 0;
}

.sponsor-drawer-enter-from .sponsor-drawer-panel,
.sponsor-drawer-leave-to .sponsor-drawer-panel {
  transform: translateX(24px);
}

@media (prefers-reduced-motion: reduce) {
  .sponsor-press,
  .sponsor-card,
  .sponsor-drawer-enter-active,
  .sponsor-drawer-leave-active,
  .sponsor-drawer-enter-active .sponsor-drawer-panel,
  .sponsor-drawer-leave-active .sponsor-drawer-panel {
    transition: none;
  }

  .sponsor-press:active:not(:disabled),
  .sponsor-drawer-enter-from .sponsor-drawer-panel,
  .sponsor-drawer-leave-to .sponsor-drawer-panel {
    transform: none;
  }
}
</style>
