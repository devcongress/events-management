<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import AppDropdown from '@/src/components/AppDropdown.vue';
import TurnstileWidget from '@/src/components/TurnstileWidget.vue';
import BoneyardPageSkeleton from '@/src/components/ui/BoneyardPageSkeleton.vue';
import { turnstileEnabled } from '@/src/lib/turnstile';
import { EVENT_FEEDBACK_TURNSTILE_ACTION } from '@/lib/turnstile';
import {
  EVENT_FEEDBACK_NOT_ATTENDED,
  isEventFeedbackAnswerPresent,
} from '@/lib/event-feedback';
import type { FeedbackCampaign, FeedbackQuestion } from '@/types';

interface FeedbackPublicResponse {
  event: {
    id: string;
    name: string;
    event_date: string;
  };
  campaign: {
    id: string;
    title: string;
    intro: string | null;
    questions: FeedbackQuestion[];
  };
  talks: {
    id: string;
    title: string;
    speaker_name: string;
  }[];
  preview_mode?: boolean;
}

interface PreviewDraftPayload {
  title: string;
  intro: string | null;
  questions: FeedbackCampaign['questions'];
}

const EVENT_FEEDBACK_COMMENT_MAX_CHARS = 1500;

const route = useRoute();
const loading = ref(true);
const submitting = ref(false);
const submitted = ref(false);
const duplicateSubmitted = ref(false);
const error = ref('');
const previewMode = ref(false);
const event = ref<FeedbackPublicResponse['event'] | null>(null);
const campaign = ref<FeedbackPublicResponse['campaign'] | null>(null);
const talks = ref<FeedbackPublicResponse['talks']>([]);
const answers = reactive<Record<string, string | number | boolean | null>>({});
const turnstileWidget = ref<InstanceType<typeof TurnstileWidget> | null>(null);
const turnstileToken = ref('');
const turnstileError = ref('');
const turnstileActive = turnstileEnabled();
const orderedQuestions = computed(() => [...(campaign.value?.questions ?? [])].sort((a, b) => a.order_index - b.order_index));
const talkOptions = computed(() => [
  { value: '', label: 'Choose a talk' },
  ...talks.value.map((talk) => ({ value: talk.id, label: `${talk.title} · ${talk.speaker_name}` })),
]);
const canSubmit = computed(() => (
  previewMode.value
  || (
    (!turnstileActive || turnstileToken.value.length > 0)
    && orderedQuestions.value.every((question) => (
      !question.required || isEventFeedbackAnswerPresent(answers[question.id])
    ))
  )
));

const isConferenceFeedback = computed(() => Boolean(route.params.year));

function feedbackTargetKey(): string {
  return isConferenceFeedback.value
    ? `conference:${String(route.params.year ?? '')}`
    : String(route.params.eventId ?? '');
}

function feedbackApiBasePath(): string {
  return isConferenceFeedback.value
    ? `/api/feedback/conferences/${encodeURIComponent(String(route.params.year ?? ''))}`
    : `/api/feedback/events/${encodeURIComponent(String(route.params.eventId ?? ''))}`;
}

function responseTokenStorageKey(): string {
  return `devcon:event-feedback:${feedbackTargetKey()}:token`;
}

function submittedStorageKey(): string {
  return `devcon:event-feedback:${feedbackTargetKey()}:submitted`;
}

function newResponseToken(): string {
  if (crypto.randomUUID) return crypto.randomUUID();

  const bytes = new Uint8Array(16);

  crypto.getRandomValues(bytes);

  return Array.from(bytes).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function getOrCreateResponseToken(): string {
  try {
    const existing = window.localStorage.getItem(responseTokenStorageKey());

    if (existing) return existing;

    const token = newResponseToken();

    window.localStorage.setItem(responseTokenStorageKey(), token);

    return token;
  } catch {
    return newResponseToken();
  }
}

function markSubmitted() {
  try {
    window.localStorage.setItem(submittedStorageKey(), '1');
  } catch {
    // Storage can be unavailable in private or locked-down browsers; server-side dedupe still applies.
  }
}

function hasSubmittedMarker(): boolean {
  try {
    return window.localStorage.getItem(submittedStorageKey()) === '1';
  } catch {
    return false;
  }
}

function answerValue(questionId: string): string | number {
  const value = answers[questionId];

  return typeof value === 'string' || typeof value === 'number' ? value : '';
}

function choiceOptions(options: string[]) {
  return [
    { value: '', label: 'Choose one' },
    ...options.map((option) => ({ value: option, label: option })),
  ];
}

function normalizeQuestionLabel(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      if (word === word.toUpperCase() && word.length > 1) {
        return word.charAt(0) + word.slice(1).toLowerCase();
      }

      return word;
    })
    .join(' ');
}

function previewDraftStorageKey(): string {
  return `devcon:event-feedback-preview:${feedbackTargetKey()}`;
}

function readPreviewDraft(): PreviewDraftPayload | null {
  try {
    const raw = window.localStorage.getItem(previewDraftStorageKey());

    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PreviewDraftPayload>;

    if (!parsed || !Array.isArray(parsed.questions)) return null;

    return {
      title: typeof parsed.title === 'string' ? parsed.title : '',
      intro: typeof parsed.intro === 'string' || parsed.intro === null ? parsed.intro : null,
      questions: parsed.questions,
    };
  } catch {
    return null;
  }
}

async function fetchFeedbackForm() {
  loading.value = true;
  error.value = '';
  submitted.value = false;
  duplicateSubmitted.value = false;

  const previewQuery = route.query.preview === '1' ? '?preview=1' : '';
  const response = await fetch(`${feedbackApiBasePath()}${previewQuery}`);

  if (response.ok) {
    const data = await response.json() as FeedbackPublicResponse;

    event.value = data.event;
    previewMode.value = Boolean(data.preview_mode);
    const previewDraft = previewMode.value ? readPreviewDraft() : null;

    campaign.value = previewDraft
      ? {
        ...data.campaign,
        title: previewDraft.title,
        intro: previewDraft.intro,
        questions: previewDraft.questions,
      }
      : data.campaign;
    talks.value = data.talks;
    for (const question of campaign.value.questions) {
      answers[question.id] = question.type === 'rating' ? null : '';
    }
    if (!previewMode.value && hasSubmittedMarker()) {
      duplicateSubmitted.value = true;
      submitted.value = true;
    }
  } else {
    const payload = await response.json().catch(() => ({}));

    error.value = payload.error ?? 'Feedback is not open for this event, or the 3-day response window has closed.';
  }

  loading.value = false;
}

async function submitFeedback() {
  if (!campaign.value || previewMode.value) return;

  submitting.value = true;
  error.value = '';

  const response = await fetch(`${feedbackApiBasePath()}/submissions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      response_token: getOrCreateResponseToken(),
      answers: orderedQuestions.value.map((question) => ({
        question_id: question.id,
        value: answers[question.id] ?? null,
      })),
      turnstile_action: turnstileActive ? EVENT_FEEDBACK_TURNSTILE_ACTION : undefined,
      turnstile_token: turnstileActive ? turnstileToken.value : undefined,
    }),
  });

  if (response.ok) {
    duplicateSubmitted.value = false;
    markSubmitted();
    submitted.value = true;
  } else if (response.status === 409) {
    duplicateSubmitted.value = true;
    markSubmitted();
    submitted.value = true;
  } else {
    const payload = await response.json().catch(() => ({}));

    error.value = payload.error ?? 'Unable to submit feedback';
    if (turnstileActive) {
      turnstileToken.value = '';
      turnstileWidget.value?.reset();
    }
  }

  submitting.value = false;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', { month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(value));
}

onMounted(fetchFeedbackForm);
watch(() => [route.params.eventId, route.params.year], () => {
  void fetchFeedbackForm();
});
</script>

<template>
  <div class="feedback-public-page">
    <div class="feedback-public-shell">
      <BoneyardPageSkeleton v-if="loading" name="public-feedback" label="feedback form" layout="form" />

      <section v-else-if="submitted" class="feedback-public-card feedback-public-state">
        <div class="feedback-public-state__badge" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none">
            <path d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <h1 class="feedback-public-state__title">{{ duplicateSubmitted ? 'Feedback already received' : 'Thanks for your feedback' }}</h1>
        <p class="feedback-public-state__copy">
          {{ duplicateSubmitted ? 'This browser has already submitted feedback for this event. Thanks for helping us keep the signal clean.' : 'Your notes help shape the next DevCongress community session. Every response is read by the organizers.' }}
        </p>
        <div class="feedback-public-state__actions">
          <a v-if="isConferenceFeedback" href="https://devcongress.org" class="feedback-public-secondary-btn motion-press">
            <span>Visit devcongress.org</span>
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M11.5 4.5h4v4M15.5 4.5l-6.5 6.5M14 11.5v3a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 4 14.5v-7A1.5 1.5 0 0 1 5.5 6h3" />
            </svg>
          </a>
          <RouterLink v-else to="/" class="feedback-public-secondary-btn motion-press">
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M12.5 5 7.5 10l5 5" />
            </svg>
            <span>Back Home</span>
          </RouterLink>
        </div>
      </section>

      <section v-else-if="error && !campaign" class="feedback-public-card feedback-public-state">
        <p class="feedback-public-eyebrow">Feedback</p>
        <h1 class="feedback-public-state__title">Form unavailable</h1>
        <p class="feedback-public-state__copy">{{ error }}</p>
      </section>

      <template v-else-if="event && campaign">
        <div v-if="previewMode" class="feedback-public-banner">
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M2.5 10s2.75-5 7.5-5 7.5 5 7.5 5-2.75 5-7.5 5-7.5-5-7.5-5Z" />
            <circle cx="10" cy="10" r="2.25" />
          </svg>
          <span>Preview mode — this is what attendees will see. Submission is disabled here.</span>
        </div>

        <article class="feedback-public-card">
          <header class="feedback-public-header">
            <div class="feedback-public-header__meta">
              <span class="feedback-public-eyebrow">{{ isConferenceFeedback ? 'Conference feedback' : 'Community feedback' }}</span>
              <span class="feedback-public-dot" aria-hidden="true">·</span>
              <span class="feedback-public-event-meta">{{ event.name }} · {{ formatDate(event.event_date) }}</span>
            </div>
            <h1 class="feedback-public-title">{{ campaign.title }}</h1>
            <p v-if="campaign.intro" class="feedback-public-intro">{{ campaign.intro }}</p>
            <p class="feedback-public-privacy">
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <rect x="4.5" y="9" width="11" height="7.5" rx="1.75" />
                <path d="M7 9V6.75a3 3 0 0 1 6 0V9" />
              </svg>
              <span>Anonymous — no name or email collected.</span>
            </p>
          </header>

          <form class="feedback-public-form" @submit.prevent="submitFeedback">
            <TransitionGroup name="feedback-question-list" tag="div" class="feedback-public-questions">
              <fieldset
                v-for="(question, index) in orderedQuestions"
                :key="question.id"
                class="feedback-public-item"
                :style="{ zIndex: orderedQuestions.length - index }"
              >
                <legend class="feedback-public-item__label">
                  <span class="feedback-public-item__number">{{ index + 1 }}</span>
                  <span class="feedback-public-item__text">
                    {{ normalizeQuestionLabel(question.label) }}
                    <span v-if="question.required" class="feedback-public-required" aria-hidden="true">*</span>
                  </span>
                </legend>

                <div v-if="question.type === 'rating'" class="feedback-rating-field">
                  <div class="feedback-rating-scale" role="group" :aria-label="normalizeQuestionLabel(question.label)">
                    <button
                      v-for="rating in [1, 2, 3, 4, 5]"
                      :key="rating"
                      type="button"
                      class="feedback-rating-cell motion-press"
                      :class="{ 'is-selected': answers[question.id] === rating }"
                      :aria-pressed="answers[question.id] === rating"
                      @click="answers[question.id] = rating"
                    >
                      {{ rating }}
                    </button>
                  </div>
                  <div class="feedback-rating-anchors" aria-hidden="true">
                    <span>Not satisfied</span>
                    <span>Extremely satisfied</span>
                  </div>
                  <button
                    v-if="!isConferenceFeedback"
                    type="button"
                    class="feedback-missed-toggle motion-press"
                    :class="{ 'is-selected': answers[question.id] === EVENT_FEEDBACK_NOT_ATTENDED }"
                    :aria-pressed="answers[question.id] === EVENT_FEEDBACK_NOT_ATTENDED"
                    @click="answers[question.id] = EVENT_FEEDBACK_NOT_ATTENDED"
                  >
                    <span class="feedback-missed-toggle__dot" aria-hidden="true" />
                    <span>Did not attend this session</span>
                  </button>
                </div>

                <div v-else-if="question.type === 'talk_select'" class="feedback-field-body">
                  <AppDropdown
                    :model-value="answerValue(question.id)"
                    :options="talkOptions"
                    menu-class="md:min-w-[32rem]"
                    @update:model-value="answers[question.id] = $event"
                  />
                </div>

                <div v-else-if="question.type === 'yes_no'" class="feedback-binary-grid" role="group" :aria-label="normalizeQuestionLabel(question.label)">
                  <button
                    type="button"
                    class="feedback-choice-card motion-press"
                    :class="{ 'is-selected': answers[question.id] === true }"
                    :aria-pressed="answers[question.id] === true"
                    @click="answers[question.id] = true"
                  >
                    <span class="feedback-choice-card__label">Yes</span>
                    <span class="feedback-choice-card__radio" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="feedback-choice-card motion-press"
                    :class="{ 'is-selected': answers[question.id] === false }"
                    :aria-pressed="answers[question.id] === false"
                    @click="answers[question.id] = false"
                  >
                    <span class="feedback-choice-card__label">No</span>
                    <span class="feedback-choice-card__radio" aria-hidden="true" />
                  </button>
                </div>

                <div v-else-if="question.type === 'choice'" class="feedback-field-body">
                  <AppDropdown
                    :model-value="answerValue(question.id)"
                    :options="choiceOptions(question.options)"
                    @update:model-value="answers[question.id] = $event"
                  />
                </div>

                <div v-else class="feedback-field-body">
                  <textarea
                    v-model="answers[question.id] as string"
                    class="editorial-input feedback-textarea"
                    :maxlength="question.type === 'text' ? EVENT_FEEDBACK_COMMENT_MAX_CHARS : undefined"
                    placeholder="Write a few honest lines..."
                  />
                  <p v-if="question.type === 'text'" class="feedback-char-count">
                    {{ String(answers[question.id] ?? '').length }} / {{ EVENT_FEEDBACK_COMMENT_MAX_CHARS }}
                  </p>
                </div>
              </fieldset>
            </TransitionGroup>

            <div class="feedback-public-footer">
              <TurnstileWidget
                v-if="turnstileActive && !previewMode"
                ref="turnstileWidget"
                :action="EVENT_FEEDBACK_TURNSTILE_ACTION"
                @token-change="turnstileToken = $event"
                @error="turnstileError = $event ?? ''"
              />

              <div v-if="error || turnstileError" role="alert" class="feedback-public-error">
                {{ error || turnstileError }}
              </div>

              <button
                type="submit"
                class="feedback-public-submit motion-press"
                :disabled="submitting || !canSubmit"
                :aria-describedby="!canSubmit && !submitting ? 'feedback-submit-help' : undefined"
              >
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M17 3 9.5 10.5M17 3l-4.75 14-2.75-6.5L3 7.75 17 3Z" />
                </svg>
                <span>{{ previewMode ? 'Preview only' : submitting ? 'Sending...' : 'Submit feedback' }}</span>
              </button>

              <p v-if="!canSubmit && !submitting" id="feedback-submit-help" class="feedback-public-help">
                {{ orderedQuestions.some(question => question.required && !isEventFeedbackAnswerPresent(answers[question.id])) ? 'Answer the required questions to submit your feedback.' : 'Complete the human check to submit your feedback.' }}
              </p>
            </div>
          </form>
        </article>
      </template>
    </div>
  </div>
</template>

<style scoped>
.feedback-public-page {
  min-height: 100vh;
  padding: clamp(1.5rem, 4vw, 3rem) 1rem 3.5rem;
  background: var(--dc-canvas, #f5f2e8);
}

.feedback-public-shell {
  width: 100%;
  max-width: 39rem;
  margin: 0 auto;
}

.feedback-public-banner {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  margin-bottom: 0.9rem;
  padding: 0.7rem 1rem;
  border: 1px solid rgb(232 17 127 / 24%);
  border-radius: 0.75rem;
  background: rgb(232 17 127 / 6%);
  color: #9d174d;
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 1.4;
}

.feedback-public-banner svg {
  width: 1rem;
  height: 1rem;
  flex: 0 0 auto;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.feedback-public-card {
  border: 1px solid var(--dc-border, #e0ddd4);
  border-radius: 1rem;
  background: #ffffff;
  box-shadow: 0 1px 2px rgb(17 17 17 / 4%), 0 12px 32px rgb(17 17 17 / 4%);
}

.feedback-public-header {
  padding: 1.75rem 1.75rem 1.4rem;
  border-bottom: 1px solid rgb(17 17 17 / 8%);
}

.feedback-public-header__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.75rem;
  line-height: 1.3;
}

.feedback-public-eyebrow {
  color: var(--dc-pink, #e8117f);
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.feedback-public-dot {
  color: var(--dc-gray-light, #8a867e);
}

.feedback-public-event-meta {
  color: var(--dc-gray, #555555);
  font-weight: 500;
}

.feedback-public-title {
  margin: 0.5rem 0 0;
  color: var(--dc-ink, #111111);
  font-family: var(--font-display, 'Bricolage Grotesque Variable', system-ui, sans-serif);
  font-size: clamp(1.5rem, 3vw, 1.875rem);
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.2;
}

.feedback-public-intro {
  margin: 0.55rem 0 0;
  color: var(--dc-gray, #555555);
  font-size: 0.9375rem;
  line-height: 1.55;
}

.feedback-public-privacy {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0.9rem 0 0;
  padding: 0.3rem 0.65rem;
  border-radius: 999px;
  background: var(--dc-canvas, #f5f2e8);
  color: var(--dc-gray, #555555);
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1.3;
}

.feedback-public-privacy svg {
  width: 0.9rem;
  height: 0.9rem;
  flex: 0 0 auto;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.feedback-public-form {
  display: flex;
  flex-direction: column;
}

.feedback-public-questions {
  display: flex;
  flex-direction: column;
}

.feedback-public-item {
  position: relative;
  margin: 0;
  padding: 1.5rem 1.75rem;
  border: 0;
  border-bottom: 1px solid rgb(17 17 17 / 8%);
}

.feedback-public-item__label {
  display: flex;
  align-items: baseline;
  gap: 0.6rem;
  width: 100%;
  margin: 0;
  padding: 0;
  color: var(--dc-ink, #111111);
  font-size: 1rem;
  font-weight: 600;
  line-height: 1.45;
}

.feedback-public-item__number {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.4rem;
  height: 1.4rem;
  flex: 0 0 auto;
  border-radius: 999px;
  background: var(--dc-canvas, #f5f2e8);
  color: var(--dc-gray, #555555);
  font-size: 0.75rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.feedback-public-item__text {
  min-width: 0;
}

.feedback-public-required {
  margin-left: 0.15rem;
  color: var(--dc-pink, #e8117f);
}

.feedback-rating-field {
  margin-top: 1rem;
}

.feedback-rating-scale {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  overflow: hidden;
  border: 1px solid var(--dc-border, #e0ddd4);
  border-radius: 0.65rem;
  background: #ffffff;
}

.feedback-rating-cell {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 3rem;
  border: 0;
  border-right: 1px solid var(--dc-border, #e0ddd4);
  background: transparent;
  color: var(--dc-ink, #111111);
  font-size: 0.9375rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  transition: background-color 140ms ease, color 140ms ease, transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.feedback-rating-cell:last-child {
  border-right: 0;
}

.feedback-rating-cell.is-selected {
  background: var(--dc-pink, #e8117f);
  color: #ffffff;
}

.feedback-rating-cell:focus-visible {
  position: relative;
  z-index: 1;
  outline: 2px solid var(--dc-pink, #e8117f);
  outline-offset: -2px;
}

.feedback-rating-anchors {
  display: flex;
  justify-content: space-between;
  margin-top: 0.45rem;
  color: var(--dc-gray, #555555);
  font-size: 0.75rem;
  line-height: 1.3;
}

.feedback-missed-toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  margin-top: 0.75rem;
  padding: 0.4rem 0.75rem;
  border: 1px solid var(--dc-border, #e0ddd4);
  border-radius: 999px;
  background: #ffffff;
  color: var(--dc-gray, #555555);
  font-size: 0.8125rem;
  font-weight: 500;
  transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease, transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.feedback-missed-toggle__dot {
  width: 0.55rem;
  height: 0.55rem;
  border: 1.5px solid currentColor;
  border-radius: 999px;
}

.feedback-missed-toggle.is-selected {
  border-color: var(--dc-ink, #111111);
  background: var(--dc-warm, #fefce8);
  color: var(--dc-ink, #111111);
  font-weight: 600;
}

.feedback-missed-toggle.is-selected .feedback-missed-toggle__dot {
  background: var(--dc-ink, #111111);
}

.feedback-binary-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.75rem;
  margin-top: 1rem;
}

.feedback-choice-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  min-height: 3rem;
  padding: 0.75rem 1rem;
  border: 1px solid var(--dc-border, #e0ddd4);
  border-radius: 0.65rem;
  background: #ffffff;
  color: var(--dc-ink, #111111);
  font-size: 0.9375rem;
  font-weight: 600;
  text-align: left;
  transition: border-color 140ms ease, background-color 140ms ease, transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.feedback-choice-card__radio {
  position: relative;
  width: 1.125rem;
  height: 1.125rem;
  flex: 0 0 auto;
  border: 1.5px solid var(--dc-border, #d0cdc3);
  border-radius: 999px;
  background: #ffffff;
  transition: border-color 140ms ease, background-color 140ms ease;
}

.feedback-choice-card.is-selected {
  border-color: var(--dc-pink, #e8117f);
  background: rgb(232 17 127 / 5%);
}

.feedback-choice-card.is-selected .feedback-choice-card__radio {
  border-color: var(--dc-pink, #e8117f);
  background: var(--dc-pink, #e8117f);
  box-shadow: inset 0 0 0 3px #ffffff;
}

.feedback-choice-card:focus-visible,
.feedback-missed-toggle:focus-visible {
  outline: 2px solid var(--dc-pink, #e8117f);
  outline-offset: 2px;
}

.feedback-field-body {
  margin-top: 0.9rem;
}

.feedback-textarea {
  display: block;
  width: 100%;
  min-height: 7rem;
  margin-top: 0;
  padding: 0.75rem 0.9rem;
  border: 1px solid var(--dc-border, #e0ddd4);
  border-radius: 0.65rem;
  background: #ffffff;
  color: var(--dc-ink, #111111);
  font-size: 1rem;
  line-height: 1.55;
  resize: vertical;
  box-shadow: none;
  transition: border-color 140ms ease, box-shadow 140ms ease;
}

.feedback-textarea::placeholder {
  color: #8a867e;
}

.feedback-textarea:focus {
  border-color: var(--dc-pink, #e8117f);
  outline: none;
  box-shadow: 0 0 0 3px rgb(232 17 127 / 12%);
}

.feedback-char-count {
  margin: 0.4rem 0 0;
  color: var(--dc-gray, #555555);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.feedback-public-footer {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 1.4rem 1.75rem 1.75rem;
}

.feedback-public-error {
  padding: 0.75rem 0.9rem;
  border: 1px solid #fecaca;
  border-radius: 0.65rem;
  background: #fef2f2;
  color: #b91c1c;
  font-size: 0.875rem;
  font-weight: 600;
}

.feedback-public-submit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  width: 100%;
  min-height: 3rem;
  padding: 0.75rem 1.25rem;
  border: 1px solid var(--dc-pink, #e8117f);
  border-radius: 0.65rem;
  background: var(--dc-pink, #e8117f);
  color: #ffffff;
  font-size: 0.9375rem;
  font-weight: 600;
  line-height: 1.25;
  transition: background-color 140ms ease, border-color 140ms ease, transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.feedback-public-submit svg {
  width: 1rem;
  height: 1rem;
  flex: 0 0 auto;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.feedback-public-submit:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.feedback-public-submit:focus-visible,
.feedback-public-secondary-btn:focus-visible {
  outline: 2px solid var(--dc-pink, #e8117f);
  outline-offset: 2px;
}

.feedback-public-help {
  margin: 0;
  color: var(--dc-gray, #555555);
  font-size: 0.8125rem;
  text-align: center;
}

.feedback-public-state {
  padding: 2.5rem 2rem;
  text-align: center;
}

.feedback-public-state__badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 3rem;
  height: 3rem;
  margin: 0 auto 1rem;
  border-radius: 999px;
  background: #e6f6ec;
  color: #15803d;
}

.feedback-public-state__badge svg {
  width: 1.5rem;
  height: 1.5rem;
  stroke: currentColor;
  stroke-width: 2.25;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.feedback-public-state__title {
  margin: 0;
  color: var(--dc-ink, #111111);
  font-family: var(--font-display, 'Bricolage Grotesque Variable', system-ui, sans-serif);
  font-size: 1.65rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.25;
}

.feedback-public-state__copy {
  max-width: 28rem;
  margin: 0.65rem auto 0;
  color: var(--dc-gray, #555555);
  font-size: 0.9375rem;
  line-height: 1.6;
}

.feedback-public-state__actions {
  display: flex;
  justify-content: center;
  margin-top: 1.5rem;
}

.feedback-public-secondary-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
  min-height: 2.75rem;
  padding: 0.6rem 1.15rem;
  border: 1px solid var(--dc-border, #e0ddd4);
  border-radius: 0.65rem;
  background: #ffffff;
  color: var(--dc-ink, #111111);
  font-size: 0.875rem;
  font-weight: 600;
  text-decoration: none;
  transition: background-color 140ms ease, border-color 140ms ease, transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.feedback-public-secondary-btn svg {
  width: 1rem;
  height: 1rem;
  flex: 0 0 auto;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@media (hover: hover) and (pointer: fine) {
  .feedback-rating-cell:not(.is-selected):hover {
    background: var(--dc-canvas, #f5f2e8);
  }

  .feedback-choice-card:not(.is-selected):hover,
  .feedback-missed-toggle:not(.is-selected):hover,
  .feedback-public-secondary-btn:hover {
    background: var(--dc-canvas, #f5f2e8);
  }

  .feedback-public-submit:not(:disabled):hover {
    border-color: #c80d6d;
    background: #c80d6d;
  }
}

@media (max-width: 640px) {
  .feedback-public-header,
  .feedback-public-item,
  .feedback-public-footer {
    padding-right: 1.15rem;
    padding-left: 1.15rem;
  }
}
</style>
