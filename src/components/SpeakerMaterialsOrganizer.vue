<script setup lang="ts">
import { computed, ref, watch } from 'vue';

const props = defineProps<{ year: string | number; submissionId: string; canManage?: boolean }>();

type Material = { id: string; file_name: string; size_bytes: number; published: boolean };

const materials = ref<Material[]>([]);
const error = ref('');
const loading = ref(true);
const uploading = ref(false);
const busyId = ref<string | null>(null);
const endpoint = computed(() => `/api/annual-conference/${encodeURIComponent(String(props.year))}/speaker-submissions/${encodeURIComponent(props.submissionId)}/materials`);

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

async function loadMaterials(url: string) {
  materials.value = [];
  error.value = '';
  loading.value = true;
  try {
    const response = await fetch(url, { credentials: 'include' });
    const data = await response.json();

    if (!response.ok) throw new Error(data.error || 'Unable to load files.');
    materials.value = data.materials ?? [];
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Unable to load files.';
  } finally {
    loading.value = false;
  }
}

watch(endpoint, (url) => {
  void loadMaterials(url);
}, { immediate: true });

async function handleUpload(event: Event) {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];

  if (!file || uploading.value || !props.canManage) return;
  uploading.value = true;
  error.value = '';
  try {
    const body = new FormData();

    body.set('file', file);
    const response = await fetch(endpoint.value, {
      method: 'POST',
      credentials: 'include',
      body,
    });
    const data = await response.json().catch(() => ({})) as { material?: Material; error?: string };

    if (!response.ok || !data.material) throw new Error(data.error || 'Unable to upload the file.');
    materials.value = [...materials.value, data.material];
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Unable to upload the file.';
  } finally {
    uploading.value = false;
    target.value = '';
  }
}

async function togglePublished(material: Material) {
  if (busyId.value || !props.canManage) return;
  busyId.value = material.id;
  error.value = '';
  try {
    const response = await fetch(`${endpoint.value}/${encodeURIComponent(material.id)}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ published: !material.published }),
    });
    const data = await response.json().catch(() => ({})) as { material?: Material; error?: string };

    if (!response.ok || !data.material) throw new Error(data.error || 'Unable to update slide visibility.');
    materials.value = materials.value.map((item) => (item.id === material.id ? data.material! : item));
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Unable to update slide visibility.';
  } finally {
    busyId.value = null;
  }
}

async function removeMaterial(material: Material) {
  if (busyId.value || !props.canManage) return;
  busyId.value = material.id;
  error.value = '';
  try {
    const response = await fetch(`${endpoint.value}/${encodeURIComponent(material.id)}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    const data = await response.json().catch(() => ({})) as { error?: string };

    if (!response.ok) throw new Error(data.error || 'Unable to remove the file.');
    materials.value = materials.value.filter((item) => item.id !== material.id);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Unable to remove the file.';
  } finally {
    busyId.value = null;
  }
}
</script>

<template>
  <div class="space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="editorial-label">Slides &amp; uploaded files</p>
      <label
        v-if="canManage && materials.length < 5"
        class="motion-press inline-flex min-h-9 cursor-pointer items-center rounded-md border border-dc-ink bg-dc-paper px-3 text-xs font-semibold text-dc-ink hover:bg-dc-paper-warm"
        :class="{ 'pointer-events-none opacity-50': uploading }"
      >
        {{ uploading ? 'Uploading…' : 'Upload slides' }}
        <input
          type="file"
          accept=".pdf,.ppt,.pptx,application/pdf,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation"
          :disabled="uploading"
          class="sr-only"
          @change="handleUpload"
        >
      </label>
    </div>

    <p v-if="loading" class="text-sm text-dc-gray">Loading files…</p>
    <p v-if="error" role="alert" class="text-sm text-red-700">{{ error }}</p>

    <ul v-if="!loading && materials.length" class="space-y-2 text-sm">
      <li
        v-for="material in materials"
        :key="material.id"
        class="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dc-border bg-dc-paper px-3 py-2"
      >
        <div class="min-w-0 flex-1">
          <a :href="`${endpoint}/${encodeURIComponent(material.id)}`" class="block truncate font-semibold text-dc-pink underline">
            {{ material.file_name }}
          </a>
          <span class="text-xs text-dc-gray">
            {{ formatBytes(material.size_bytes) }} · {{ material.published ? 'Visible on website' : 'Private' }}
          </span>
        </div>

        <div v-if="canManage" class="flex shrink-0 items-center gap-2">
          <button
            type="button"
            :disabled="busyId === material.id"
            class="motion-press min-h-8 rounded border px-2.5 text-xs font-semibold transition-colors disabled:opacity-50"
            :class="material.published ? 'border-dc-pink bg-dc-pink/10 text-dc-pink' : 'border-dc-border bg-white text-dc-ink'"
            @click="togglePublished(material)"
          >
            {{ material.published ? 'Published' : 'Publish' }}
          </button>
          <button
            type="button"
            :disabled="busyId === material.id"
            class="text-action min-h-8 px-1.5 text-xs font-semibold text-red-700 underline disabled:opacity-50"
            @click="removeMaterial(material)"
          >
            Remove
          </button>
        </div>
      </li>
    </ul>

    <p v-else-if="!loading && !error" class="text-sm text-dc-gray">No files uploaded.</p>
    <p v-if="canManage" class="text-xs text-dc-gray">PDF, PPT, or PPTX up to 5 MB.</p>
  </div>
</template>
