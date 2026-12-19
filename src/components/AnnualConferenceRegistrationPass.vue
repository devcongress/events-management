<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useQuery } from '@tanstack/vue-query';
import { RouterLink } from 'vue-router';
import { annualConferencePath } from '@/src/annual-conference';
import { fetchAnnualConferenceRegistrationPass, queryKeys } from '@/src/lib/api';
import { copyTextToClipboard } from '@/src/lib/clipboard';
import { notify } from '@/src/lib/notify';

const props = defineProps<{ year: string }>();

const passQuery = useQuery({
  queryKey: computed(() => queryKeys.annualConferenceRegistrationPass(props.year)),
  queryFn: () => fetchAnnualConferenceRegistrationPass(props.year),
  refetchOnWindowFocus: true,
});

const personalQrUrl = ref('');
const walkInQrUrl = ref('');
const qrError = ref('');
const copiedWalkIn = ref(false);
let qrGeneration = 0;

const passData = computed(() => passQuery.data.value ?? null);
const isCheckedIn = computed(() => passData.value?.pass.status === 'checked_in');
const checkInHref = computed(() => annualConferencePath('check-in', props.year));

const formattedDate = computed(() => {
  const value = passData.value?.edition.date;

  if (!value) return 'Saturday, 19 December 2026';

  return new Intl.DateTimeFormat('en-GH', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${value}T12:00:00`));
});

const formattedCheckedInAt = computed(() => {
  const value = passData.value?.pass.checked_in_at;

  if (!value) return '';
  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) return '';

  return new Intl.DateTimeFormat('en-GH', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Africa/Accra',
  }).format(date);
});

watch(
  () => [passData.value?.pass.qr_token ?? '', passData.value?.walk_in_registration.url ?? ''] as const,
  async ([token, walkInUrl]) => {
    const generation = ++qrGeneration;

    qrError.value = '';
    if (!token && !walkInUrl) {
      personalQrUrl.value = '';
      walkInQrUrl.value = '';

      return;
    }

    try {
      const { toDataURL } = await import('qrcode');
      const [personalImage, walkInImage] = await Promise.all([
        token
          ? toDataURL(token, {
              width: 720,
              margin: 4,
              errorCorrectionLevel: 'M',
              color: { dark: '#000000', light: '#ffffff' },
            })
          : Promise.resolve(''),
        walkInUrl
          ? toDataURL(walkInUrl, {
              width: 720,
              margin: 4,
              errorCorrectionLevel: 'M',
              color: { dark: '#000000', light: '#ffffff' },
            })
          : Promise.resolve(''),
      ]);

      if (generation !== qrGeneration) return;
      personalQrUrl.value = personalImage;
      walkInQrUrl.value = walkInImage;
    } catch {
      if (generation !== qrGeneration) return;
      qrError.value = 'Unable to render the QR codes right now. Try refreshing.';
    }
  },
  { immediate: true },
);

async function copyWalkInLink() {
  const url = passData.value?.walk_in_registration.url;

  if (!url) return;

  try {
    await copyTextToClipboard(url);
    copiedWalkIn.value = true;
    notify.success('Registration link copied.');
    setTimeout(() => {
      copiedWalkIn.value = false;
    }, 2200);
  } catch {
    notify.error('Unable to copy the link. Open or share it manually.');
  }
}
</script>

<template>
  <section class="reg-pass-shell" aria-labelledby="registration-pass-heading">
    <header class="reg-pass-header">
      <p class="editorial-eyebrow">DevCon{{ year.slice(-2) }} Registration</p>
      <h1 id="registration-pass-heading" class="reg-pass-title">My QR pass &amp; registration</h1>
      <p class="reg-pass-lead">
        Show your personal QR code at the entrance for check-in, or use the walk-in QR code below to help attendees register on the spot.
      </p>
    </header>

    <div v-if="passQuery.isPending.value && !passData" class="editorial-panel reg-pass-state" role="status">
      <p class="text-sm text-dc-gray">Preparing your registration QR pass…</p>
    </div>

    <div v-else-if="passQuery.isError.value && !passData" class="editorial-panel reg-pass-state border-dc-pink" role="alert">
      <p class="font-semibold text-dc-ink">We couldn’t load your registration QR pass.</p>
      <p class="mt-1 text-sm text-dc-gray">
        {{ passQuery.error.value instanceof Error ? passQuery.error.value.message : 'Check your connection and try again.' }}
      </p>
      <button type="button" class="editorial-action mt-4" @click="passQuery.refetch()">
        Try again
      </button>
    </div>

    <div v-else-if="passData" class="reg-pass-grid">
      <article class="reg-pass-card reg-pass-card--personal" aria-labelledby="personal-pass-title">
        <div class="reg-pass-card__bar" aria-hidden="true" />
        <div class="reg-pass-card__body">
          <div class="reg-pass-card__top">
            <div>
              <p class="reg-pass-card__eyebrow">Personal check-in pass</p>
              <h2 id="personal-pass-title" class="reg-pass-card__name">{{ passData.pass.name }}</h2>
              <p class="reg-pass-card__email">{{ passData.pass.email }}</p>
            </div>
            <span class="reg-pass-role-pill">{{ passData.pass.role_label }}</span>
          </div>

          <div class="reg-pass-status-row">
            <span :class="['reg-pass-status-pill', isCheckedIn ? 'reg-pass-status-pill--done' : 'reg-pass-status-pill--ready']">
              {{ isCheckedIn ? 'Checked in' : 'Ready for check-in' }}
            </span>
            <span v-if="isCheckedIn && formattedCheckedInAt" class="reg-pass-status-meta">
              Admitted at {{ formattedCheckedInAt }} GMT
            </span>
          </div>

          <div class="reg-pass-qr-frame">
            <img
              v-if="personalQrUrl"
              :src="personalQrUrl"
              :alt="`Personal check-in QR code for ${passData.pass.name}`"
              class="reg-pass-qr-img"
              width="260"
              height="260"
            >
            <div v-else class="reg-pass-qr-placeholder" aria-live="polite">
              Generating QR…
            </div>
          </div>

          <p v-if="qrError" class="mt-3 text-sm text-dc-pink" role="alert">{{ qrError }}</p>

          <dl class="reg-pass-meta">
            <div>
              <dt>Event</dt>
              <dd>{{ passData.edition.name }} ({{ passData.edition.year }})</dd>
            </div>
            <div>
              <dt>Date</dt>
              <dd>{{ formattedDate }}</dd>
            </div>
            <div>
              <dt>Venue</dt>
              <dd>{{ passData.edition.venue }}</dd>
            </div>
          </dl>

          <p class="reg-pass-note">
            Keep this pass private. Any check-in volunteer or organizer can scan it with the EMS Check-in scanner.
          </p>

          <div class="reg-pass-actions">
            <a
              v-if="personalQrUrl"
              :href="personalQrUrl"
              :download="`devcon${year.slice(-2)}-pass-${passData.pass.role_label.toLowerCase().replace(/\s+/g, '-')}.png`"
              class="editorial-action"
            >
              Save QR image
            </a>
            <button
              type="button"
              class="editorial-action editorial-action--neutral"
              :disabled="passQuery.isFetching.value"
              @click="passQuery.refetch()"
            >
              {{ passQuery.isFetching.value ? 'Refreshing…' : 'Refresh status' }}
            </button>
            <RouterLink
              v-if="passData.can_scan_check_in"
              :to="checkInHref"
              class="editorial-action editorial-action--neutral"
            >
              Open check-in scanner
            </RouterLink>
          </div>
        </div>
      </article>

      <article class="reg-pass-card" aria-labelledby="walk-in-registration-title">
        <div class="reg-pass-card__body">
          <p class="reg-pass-card__eyebrow">Desk helper · Registering people</p>
          <h2 id="walk-in-registration-title" class="reg-pass-card__heading">Walk-in attendee registration</h2>
          <p class="reg-pass-card__desc">
            Show this QR code to anyone who still needs a DevCon{{ year.slice(-2) }} ticket. Scanning opens the public registration and checkout page on their phone.
          </p>

          <div class="reg-pass-qr-frame reg-pass-qr-frame--compact">
            <img
              v-if="walkInQrUrl"
              :src="walkInQrUrl"
              :alt="`QR code to register for DevCon${year.slice(-2)}`"
              class="reg-pass-qr-img"
              width="220"
              height="220"
            >
            <div v-else class="reg-pass-qr-placeholder" aria-live="polite">
              Generating QR…
            </div>
          </div>

          <div class="reg-pass-url-box">
            <span class="reg-pass-url-label">Registration link</span>
            <a
              :href="passData.walk_in_registration.url"
              target="_blank"
              rel="noopener noreferrer"
              class="reg-pass-url-link"
            >
              {{ passData.walk_in_registration.url }}
            </a>
          </div>

          <div class="reg-pass-actions">
            <button type="button" class="editorial-action" @click="copyWalkInLink">
              {{ copiedWalkIn ? 'Copied link' : 'Copy link' }}
            </button>
            <a
              :href="passData.walk_in_registration.url"
              target="_blank"
              rel="noopener noreferrer"
              class="editorial-action editorial-action--neutral"
            >
              Open page
            </a>
            <a
              v-if="walkInQrUrl"
              :href="walkInQrUrl"
              :download="`devcon${year.slice(-2)}-walk-in-registration-qr.png`"
              class="editorial-action editorial-action--neutral"
            >
              Save walk-in QR
            </a>
          </div>

          <div class="reg-pass-tips">
            <h3>At the registration desk</h3>
            <ul>
              <li>Already have a ticket? Scan their ticket PDF QR in EMS Check-in or look up their name or email.</li>
              <li>Need a ticket on the spot? Have them scan the walk-in QR above to complete checkout.</li>
              <li>Complimentary or speaker guest? Ask an organizer with Ticketing access to issue a complimentary ticket.</li>
            </ul>
          </div>
        </div>
      </article>
    </div>
  </section>
</template>

<style scoped>
.reg-pass-shell {
  display: grid;
  gap: 20px;
}

.reg-pass-header {
  display: grid;
  gap: 6px;
}

.reg-pass-title {
  margin: 0;
  font-family: var(--font-display, 'Bricolage Grotesque Variable', system-ui, sans-serif);
  font-size: clamp(1.5rem, 3.2vw, 2rem);
  font-weight: 600;
  line-height: 1.25;
  color: var(--ink-primary, #111111);
}

.reg-pass-lead {
  margin: 0;
  max-width: 62ch;
  font-size: 0.95rem;
  line-height: 1.55;
  color: var(--ink-subtle, #555555);
}

.reg-pass-state {
  padding: 20px;
}

.reg-pass-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}

@media (min-width: 900px) {
  .reg-pass-grid {
    grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
  }
}

.reg-pass-card {
  border: 1px solid var(--border-subtle, #e0ddd4);
  border-radius: 10px;
  background: var(--surface-paper, #ffffff);
  overflow: hidden;
}

.reg-pass-card__bar {
  height: 5px;
  background: #e8117f;
}

.reg-pass-card__body {
  padding: 20px;
  display: grid;
  gap: 16px;
}

.reg-pass-card__top {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.reg-pass-card__eyebrow {
  margin: 0;
  font-family: var(--font-mono, 'IBM Plex Mono', monospace);
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: #e8117f;
}

.reg-pass-card__name,
.reg-pass-card__heading {
  margin: 4px 0 0;
  font-family: var(--font-display, 'Bricolage Grotesque Variable', system-ui, sans-serif);
  font-size: 1.35rem;
  font-weight: 600;
  line-height: 1.25;
  color: var(--ink-primary, #111111);
  overflow-wrap: anywhere;
}

.reg-pass-card__email {
  margin: 2px 0 0;
  font-size: 0.9rem;
  color: var(--ink-subtle, #555555);
  overflow-wrap: anywhere;
}

.reg-pass-card__desc {
  margin: 0;
  font-size: 0.93rem;
  line-height: 1.55;
  color: var(--ink-subtle, #555555);
}

.reg-pass-role-pill {
  display: inline-flex;
  align-items: center;
  padding: 5px 12px;
  border-radius: 999px;
  background: #f5e642;
  color: #111111;
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.reg-pass-status-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.reg-pass-status-pill {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 600;
}

.reg-pass-status-pill--ready {
  background: #fefce8;
  border: 1px solid #e0ddd4;
  color: #111111;
}

.reg-pass-status-pill--done {
  background: #dcfce7;
  border: 1px solid #86efac;
  color: #166534;
}

.reg-pass-status-meta {
  font-size: 0.82rem;
  color: var(--ink-subtle, #555555);
}

.reg-pass-qr-frame {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  border-radius: 8px;
  border: 1px solid var(--border-subtle, #e0ddd4);
  background: #ffffff;
}

.reg-pass-qr-img {
  display: block;
  width: min(100%, 260px);
  height: auto;
  aspect-ratio: 1 / 1;
  image-rendering: pixelated;
}

.reg-pass-qr-frame--compact .reg-pass-qr-img {
  width: min(100%, 220px);
}

.reg-pass-qr-placeholder {
  width: 220px;
  height: 220px;
  display: grid;
  place-items: center;
  font-size: 0.875rem;
  color: var(--ink-subtle, #555555);
}

.reg-pass-meta {
  margin: 0;
  padding: 12px 14px;
  border-radius: 8px;
  background: var(--surface-warm, #fefce8);
  border: 1px solid var(--border-subtle, #e0ddd4);
  display: grid;
  gap: 8px;
}

.reg-pass-meta > div {
  display: grid;
  gap: 2px;
}

.reg-pass-meta dt {
  font-size: 0.75rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--ink-subtle, #555555);
}

.reg-pass-meta dd {
  margin: 0;
  font-size: 0.92rem;
  color: var(--ink-primary, #111111);
}

.reg-pass-note {
  margin: 0;
  font-size: 0.85rem;
  line-height: 1.5;
  color: var(--ink-subtle, #555555);
}

.reg-pass-url-box {
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  border-radius: 6px;
  border: 1px solid var(--border-subtle, #e0ddd4);
  background: #f5f2e8;
}

.reg-pass-url-label {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--ink-subtle, #555555);
}

.reg-pass-url-link {
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--ink-primary, #111111);
  text-decoration: underline;
  text-underline-offset: 3px;
  word-break: break-all;
}

.reg-pass-actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.reg-pass-actions :deep(.editorial-action),
.reg-pass-actions .editorial-action {
  width: 100%;
  min-height: 44px;
  justify-content: center;
  text-align: center;
  text-decoration: none;
  transition: background-color 150ms cubic-bezier(0.4, 0, 0.2, 1), transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.reg-pass-actions .editorial-action:active {
  transform: scale(0.97);
}

@media (min-width: 560px) {
  .reg-pass-actions {
    flex-direction: row;
    flex-wrap: wrap;
  }

  .reg-pass-actions .editorial-action {
    width: auto;
  }
}

.reg-pass-tips {
  padding-top: 12px;
  border-top: 1px solid var(--border-subtle, #e0ddd4);
  display: grid;
  gap: 8px;
}

.reg-pass-tips h3 {
  margin: 0;
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--ink-primary, #111111);
}

.reg-pass-tips ul {
  margin: 0;
  padding-left: 18px;
  display: grid;
  gap: 6px;
  font-size: 0.875rem;
  line-height: 1.5;
  color: var(--ink-subtle, #555555);
}

@media (prefers-reduced-motion: reduce) {
  .reg-pass-actions .editorial-action {
    transition: none;
  }

  .reg-pass-actions .editorial-action:active {
    transform: none;
  }
}
</style>
