<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, useId, watch } from 'vue';
import type { CSSProperties } from 'vue';
import { calculateFloatingPosition, type FloatingPlacement } from '@/src/lib/floating-placement';

let activeDatePickerId: string | null = null;

const props = withDefaults(defineProps<{
  modelValue: string;
  label?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  mode?: 'date' | 'datetime';
  defaultTime?: string;
  density?: 'default' | 'field';
  error?: string;
}>(), {
  label: '',
  placeholder: '',
  required: false,
  disabled: false,
  mode: 'date',
  defaultTime: '',
  density: 'default',
  error: '',
});

const emit = defineEmits<{
  'update:modelValue': [value: string];
}>();

const open = ref(false);
const root = ref<HTMLElement | null>(null);
const triggerButton = ref<HTMLButtonElement | null>(null);
const calendarPanel = ref<HTMLElement | null>(null);
const placement = ref<FloatingPlacement>('bottom');
const panelStyle = ref<CSSProperties>({});
const datePickerId = `app-date-picker-${useId()}`;
let placementFrame: number | null = null;

function parseDate(value: string): Date | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);

  if (!match) return null;
  const [, yearValue, monthValue, dayValue] = match;
  const year = Number(yearValue);
  const month = Number(monthValue) - 1;
  const day = Number(dayValue);
  const parsed = new Date(year, month, day);

  if (
    Number.isNaN(parsed.getTime())
    || parsed.getFullYear() !== year
    || parsed.getMonth() !== month
    || parsed.getDate() !== day
  ) {
    return null;
  }

  return parsed;
}

function parseTime(value: string): { hour: string; minute: string } | null {
  const match = /T(\d{2}):(\d{2})/.exec(value);

  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);

  if (hour > 23 || minute > 59) return null;

  return { hour: match[1], minute: match[2] };
}

function toDateValue(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function twoDigits(value: number): string {
  return `${value}`.padStart(2, '0');
}

const selectedDate = computed(() => parseDate(props.modelValue));
const selectedTime = computed(() => parseTime(props.modelValue));
const defaultTime = computed(() => parseTime(`T${props.defaultTime}`));
const resolvedPlaceholder = computed(() => (
  props.placeholder || (props.mode === 'datetime' ? 'Choose date and time' : 'dd / mm / yyyy')
));
const displayValue = computed(() => {
  if (!selectedDate.value) return resolvedPlaceholder.value;
  const formattedDate = [
    twoDigits(selectedDate.value.getDate()),
    twoDigits(selectedDate.value.getMonth() + 1),
    selectedDate.value.getFullYear(),
  ].join('/');

  if (props.mode === 'date') return formattedDate;
  const time = selectedTime.value;

  return `${formattedDate} · ${time?.hour ?? '00'}:${time?.minute ?? '00'}`;
});

const triggerClasses = computed(() => props.density === 'field'
  ? 'min-h-[50px] border-2 px-4 py-3 text-base'
  : 'min-h-11 border px-3 py-2.5 text-sm');
const triggerSpacingClass = computed(() => props.density === 'field' ? 'mt-1.5' : 'mt-2');

const monthCursor = ref<Date>(selectedDate.value ?? new Date());
const activeDate = ref<Date>(selectedDate.value ?? new Date());
const draftDate = ref<Date | null>(selectedDate.value);
const draftHour = ref('09');
const draftMinute = ref('00');
const datetimeDirty = ref(false);
const calendarSelection = computed(() => (
  props.mode === 'datetime' && open.value ? draftDate.value : selectedDate.value
));

watch(selectedDate, (value) => {
  if (value && !open.value) {
    monthCursor.value = new Date(value.getFullYear(), value.getMonth(), 1);
  }
}, { immediate: true });

const monthLabel = computed(() => new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
}).format(monthCursor.value));

const weekdayLabels = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

const calendarDays = computed(() => {
  const year = monthCursor.value.getFullYear();
  const month = monthCursor.value.getMonth();
  const firstDay = new Date(year, month, 1);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPreviousMonth = new Date(year, month, 0).getDate();

  return Array.from({ length: 42 }, (_, index) => {
    const dayNumber = index - startOffset + 1;

    if (dayNumber <= 0) {
      const date = new Date(year, month - 1, daysInPreviousMonth + dayNumber);

      return { date, currentMonth: false };
    }

    if (dayNumber > daysInMonth) {
      const date = new Date(year, month + 1, dayNumber - daysInMonth);

      return { date, currentMonth: false };
    }

    const date = new Date(year, month, dayNumber);

    return { date, currentMonth: true };
  });
});

function isSameDay(a: Date | null, b: Date | null): boolean {
  if (!a || !b) return false;

  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function isToday(date: Date): boolean {
  return isSameDay(date, new Date());
}

function dateAriaLabel(date: Date): string {
  const label = new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);

  return isToday(date) ? `${label}, today` : label;
}

function calendarDayClass(day: { date: Date; currentMonth: boolean }): string {
  if (isSameDay(day.date, calendarSelection.value)) {
    return 'border-dc-ink bg-dc-yellow font-bold text-dc-ink shadow-[2px_2px_0_#111111]';
  }

  if (isToday(day.date)) {
    return 'border-dc-pink bg-dc-pink/10 font-bold text-dc-pink hover:bg-dc-pink/20';
  }

  return day.currentMonth
    ? 'border-transparent bg-transparent text-dc-ink hover:border-dc-ink hover:bg-dc-paper-warm'
    : 'border-transparent bg-transparent text-dc-gray-light hover:border-dc-border hover:bg-dc-paper-warm';
}

async function focusDate(date: Date) {
  if (props.disabled) return;
  activeDate.value = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  if (
    monthCursor.value.getFullYear() !== date.getFullYear()
    || monthCursor.value.getMonth() !== date.getMonth()
  ) {
    monthCursor.value = new Date(date.getFullYear(), date.getMonth(), 1);
  }

  await nextTick();
  calendarPanel.value
    ?.querySelector<HTMLButtonElement>(`[data-date="${toDateValue(date)}"]`)
    ?.focus();
}

function setActiveDate(date: Date) {
  if (props.disabled) return;
  activeDate.value = new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function chooseDate(date: Date) {
  if (props.disabled) return;
  const nextDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());

  monthCursor.value = new Date(date.getFullYear(), date.getMonth(), 1);
  if (props.mode === 'datetime') {
    draftDate.value = nextDate;
    activeDate.value = nextDate;
    datetimeDirty.value = true;
    void focusDate(nextDate);
    schedulePlacementUpdate();

    return;
  }
  emit('update:modelValue', toDateValue(nextDate));
  closePicker(true);
}

function chooseToday() {
  if (props.disabled) return;
  const now = new Date();

  if (props.mode === 'datetime') {
    draftDate.value = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    draftHour.value = defaultTime.value?.hour ?? twoDigits(now.getHours());
    draftMinute.value = defaultTime.value?.minute ?? twoDigits(now.getMinutes());
    datetimeDirty.value = true;
    void focusDate(now);
    schedulePlacementUpdate();

    return;
  }
  chooseDate(now);
}

function clearDate() {
  if (props.disabled) return;
  emit('update:modelValue', '');
  closePicker(true);
}

function normalizeTimeValue(value: string, maximum: number): string {
  const number = Number(value.replace(/\D/g, ''));

  if (!Number.isFinite(number)) return '00';

  return twoDigits(Math.min(Math.max(number, 0), maximum));
}

function updateDraftTime(event: Event, part: 'hour' | 'minute') {
  if (props.disabled) return;
  const value = (event.target as HTMLInputElement).value.replace(/\D/g, '').slice(0, 2);

  if (part === 'hour') {
    draftHour.value = value;
  } else {
    draftMinute.value = value;
  }
  datetimeDirty.value = true;
}

function normalizeDraftTime() {
  draftHour.value = normalizeTimeValue(draftHour.value, 23);
  draftMinute.value = normalizeTimeValue(draftMinute.value, 59);
}

function commitDirtyDateTimeIfNeeded() {
  if (props.disabled || props.mode !== 'datetime' || !datetimeDirty.value || !draftDate.value) return;
  normalizeDraftTime();
  const nextValue = `${toDateValue(draftDate.value)}T${draftHour.value}:${draftMinute.value}`;

  datetimeDirty.value = false;
  if (nextValue !== props.modelValue) {
    emit('update:modelValue', nextValue);
  }
}

function applyDateTime() {
  if (props.disabled) return;
  if (!draftDate.value) return;
  normalizeDraftTime();
  datetimeDirty.value = false;
  emit(
    'update:modelValue',
    `${toDateValue(draftDate.value)}T${draftHour.value}:${draftMinute.value}`,
  );
  closePicker(true);
}

function shiftVisibleMonth(offset: number) {
  if (props.disabled) return;
  const targetMonth = new Date(
    monthCursor.value.getFullYear(),
    monthCursor.value.getMonth() + offset,
    1,
  );
  const lastDay = new Date(targetMonth.getFullYear(), targetMonth.getMonth() + 1, 0).getDate();

  activeDate.value = new Date(
    targetMonth.getFullYear(),
    targetMonth.getMonth(),
    Math.min(activeDate.value.getDate(), lastDay),
  );
  monthCursor.value = targetMonth;
}

function previousMonth() {
  shiftVisibleMonth(-1);
}

function nextMonth() {
  shiftVisibleMonth(1);
}

function closePicker(restoreFocus = false) {
  open.value = false;
  datetimeDirty.value = false;
  if (placementFrame !== null) {
    window.cancelAnimationFrame(placementFrame);
    placementFrame = null;
  }
  if (activeDatePickerId === datePickerId) {
    activeDatePickerId = null;
  }
  if (restoreFocus) {
    void nextTick(() => triggerButton.value?.focus());
  }
}

function togglePicker() {
  if (props.disabled) return;
  if (open.value) {
    commitDirtyDateTimeIfNeeded();
    closePicker();
  } else {
    document.dispatchEvent(new CustomEvent('app-dropdown:open', { detail: { id: datePickerId } }));
    document.dispatchEvent(new CustomEvent('app-date-picker:open', { detail: { id: datePickerId } }));
    activeDatePickerId = datePickerId;
    open.value = true;
  }
}

function viewportBounds() {
  const visualViewport = window.visualViewport;

  return visualViewport
    ? {
        top: visualViewport.offsetTop,
        left: visualViewport.offsetLeft,
        width: visualViewport.width,
        height: visualViewport.height,
      }
    : { top: 0, left: 0, width: window.innerWidth, height: window.innerHeight };
}

function updatePlacement() {
  if (!triggerButton.value || !open.value) return;
  const position = calculateFloatingPosition({
    anchor: triggerButton.value.getBoundingClientRect(),
    viewport: viewportBounds(),
    panelHeight: calendarPanel.value?.scrollHeight ?? (props.mode === 'datetime' ? 350 : 290),
    preferredWidth: props.mode === 'datetime' ? 296 : 284,
    maxWidth: 304,
  });

  placement.value = position.placement;
  panelStyle.value = {
    position: 'fixed',
    top: `${position.top}px`,
    left: `${position.left}px`,
    width: `${position.width}px`,
    maxHeight: `${position.maxHeight}px`,
    transformOrigin: position.placement === 'top' ? 'bottom left' : 'top left',
  };
}

function schedulePlacementUpdate() {
  if (!open.value) return;
  updatePlacement();
  if (placementFrame !== null) {
    window.cancelAnimationFrame(placementFrame);
  }
  placementFrame = window.requestAnimationFrame(() => {
    placementFrame = null;
    updatePlacement();
  });
}

function moveActiveDate(dayOffset: number) {
  const nextDate = new Date(activeDate.value);

  nextDate.setDate(nextDate.getDate() + dayOffset);
  void focusDate(nextDate);
}

function moveActiveMonth(monthOffset: number) {
  const targetMonth = new Date(
    activeDate.value.getFullYear(),
    activeDate.value.getMonth() + monthOffset,
    1,
  );
  const lastDay = new Date(targetMonth.getFullYear(), targetMonth.getMonth() + 1, 0).getDate();
  const nextDate = new Date(
    targetMonth.getFullYear(),
    targetMonth.getMonth(),
    Math.min(activeDate.value.getDate(), lastDay),
  );

  void focusDate(nextDate);
}

function handleCalendarKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closePicker(true);

    return;
  }
  if (!(event.target instanceof HTMLElement) || !event.target.hasAttribute('data-date')) return;

  const moves: Record<string, () => void> = {
    ArrowLeft: () => moveActiveDate(-1),
    ArrowRight: () => moveActiveDate(1),
    ArrowUp: () => moveActiveDate(-7),
    ArrowDown: () => moveActiveDate(7),
    Home: () => moveActiveDate(-((activeDate.value.getDay() + 6) % 7)),
    End: () => moveActiveDate(6 - ((activeDate.value.getDay() + 6) % 7)),
    PageUp: () => moveActiveMonth(-1),
    PageDown: () => moveActiveMonth(1),
  };
  const move = moves[event.key];

  if (!move) return;
  event.preventDefault();
  move();
}

function eventIsInsidePicker(event: Event): boolean {
  const target = event.target as Node;

  return Boolean(root.value?.contains(target) || calendarPanel.value?.contains(target));
}

function handleDocumentClick(event: MouseEvent) {
  if (!open.value || eventIsInsidePicker(event)) return;
  commitDirtyDateTimeIfNeeded();
  closePicker();
}

function handleDocumentPointerDown(event: PointerEvent) {
  if (!open.value || eventIsInsidePicker(event)) return;
  commitDirtyDateTimeIfNeeded();
  closePicker();
}

function handleEscape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !open.value) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  closePicker(true);
}

function handlePickerOpen(event: Event) {
  const detail = (event as CustomEvent<{ id?: string }>).detail;

  if (detail?.id !== datePickerId) {
    commitDirtyDateTimeIfNeeded();
    closePicker();
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', handleDocumentPointerDown, true);
  document.addEventListener('click', handleDocumentClick);
  document.addEventListener('keydown', handleEscape);
  document.addEventListener('app-date-picker:open', handlePickerOpen as EventListener);
  document.addEventListener('app-dropdown:open', handlePickerOpen as EventListener);
  window.addEventListener('resize', schedulePlacementUpdate);
  window.addEventListener('scroll', schedulePlacementUpdate, true);
  window.visualViewport?.addEventListener('resize', schedulePlacementUpdate);
  window.visualViewport?.addEventListener('scroll', schedulePlacementUpdate);
});

onUnmounted(() => {
  document.removeEventListener('pointerdown', handleDocumentPointerDown, true);
  document.removeEventListener('click', handleDocumentClick);
  document.removeEventListener('keydown', handleEscape);
  document.removeEventListener('app-date-picker:open', handlePickerOpen as EventListener);
  document.removeEventListener('app-dropdown:open', handlePickerOpen as EventListener);
  window.removeEventListener('resize', schedulePlacementUpdate);
  window.removeEventListener('scroll', schedulePlacementUpdate, true);
  window.visualViewport?.removeEventListener('resize', schedulePlacementUpdate);
  window.visualViewport?.removeEventListener('scroll', schedulePlacementUpdate);
  if (placementFrame !== null) {
    window.cancelAnimationFrame(placementFrame);
  }
  if (activeDatePickerId === datePickerId) {
    activeDatePickerId = null;
  }
});

watch(() => props.disabled, (disabled) => {
  if (disabled) closePicker();
});

watch(open, async (isOpen) => {
  if (isOpen) {
    const now = new Date();
    const initialDate = selectedDate.value ?? now;
    const initialTime = selectedTime.value;

    draftDate.value = new Date(initialDate.getFullYear(), initialDate.getMonth(), initialDate.getDate());
    draftHour.value = initialTime?.hour ?? defaultTime.value?.hour ?? twoDigits(now.getHours());
    draftMinute.value = initialTime?.minute ?? defaultTime.value?.minute ?? twoDigits(now.getMinutes());
    datetimeDirty.value = false;
    activeDate.value = new Date(initialDate.getFullYear(), initialDate.getMonth(), initialDate.getDate());
    monthCursor.value = new Date(initialDate.getFullYear(), initialDate.getMonth(), 1);
    await nextTick();
    schedulePlacementUpdate();
    await focusDate(initialDate);
    schedulePlacementUpdate();
  } else {
    placement.value = 'bottom';
    panelStyle.value = {};
  }
});
</script>

<template>
  <div ref="root" class="relative block">
    <span v-if="label" :id="`${datePickerId}-label`" class="editorial-label">
      {{ label }}
      <span v-if="required" class="ml-1 text-red-600">*</span>
    </span>
    <button
      ref="triggerButton"
      type="button"
      class="motion-press flex w-full items-center justify-between gap-3 rounded-md bg-dc-paper text-left font-medium text-dc-ink outline-none hover:bg-dc-paper-warm focus:border-dc-pink focus:shadow-[0_0_0_3px_rgba(17,17,17,0.16)]"
      :class="[
        'app-form-control',
        triggerClasses,
        label ? triggerSpacingClass : '',
        open
          ? 'border-dc-pink shadow-[0_0_0_3px_rgba(17,17,17,0.16)]'
          : error
            ? 'border-red-500'
            : 'border-dc-border',
      ]"
      :aria-expanded="open"
      :disabled="disabled"
      :data-form-density="density"
      :aria-controls="`${datePickerId}-calendar`"
      :aria-labelledby="label ? `${datePickerId}-label ${datePickerId}-value` : `${datePickerId}-value`"
      :aria-required="required ? 'true' : undefined"
      :aria-invalid="error ? 'true' : undefined"
      :aria-describedby="error ? `${datePickerId}-error` : undefined"
      aria-haspopup="dialog"
      @click.stop="togglePicker"
    >
      <span :id="`${datePickerId}-value`" class="min-w-0 truncate" :class="selectedDate ? 'text-dc-ink' : 'font-normal text-dc-gray-light'">
        {{ displayValue }}
      </span>
      <span class="grid size-5 shrink-0 place-items-center text-dc-gray">
        <svg viewBox="0 0 20 20" class="size-4" fill="none" aria-hidden="true">
          <path d="M5.5 3.5v2M14.5 3.5v2M4 7.5h12M6 2.75h8a1.75 1.75 0 0 1 1.75 1.75v10.5A1.75 1.75 0 0 1 14 16.75H6A1.75 1.75 0 0 1 4.25 15V4.5A1.75 1.75 0 0 1 6 2.75Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </span>
    </button>
    <p v-if="error" :id="`${datePickerId}-error`" class="mt-2 text-xs font-semibold leading-5 text-red-700" role="alert">
      {{ error }}
    </p>

    <Teleport to="body">
      <Transition name="dropdown-menu">
        <div
          v-if="open"
          ref="calendarPanel"
          :id="`${datePickerId}-calendar`"
          class="app-dropdown-menu z-[160] overflow-y-auto overscroll-contain rounded-md border border-dc-border bg-dc-paper shadow-[0_18px_36px_rgba(17,17,17,0.14)]"
          :data-placement="placement"
          :style="panelStyle"
          role="dialog"
          :aria-label="mode === 'datetime' ? 'Choose date and time' : 'Choose date'"
          @keydown="handleCalendarKeydown"
        >
          <div class="sticky top-0 z-10 border-b border-dc-border bg-dc-paper px-3 py-2">
            <div class="flex items-center justify-between gap-2">
              <p class="text-sm font-semibold tracking-[-0.01em] text-dc-ink">{{ monthLabel }}</p>
              <div class="flex items-center gap-1">
                <button type="button" class="motion-press grid size-7 place-items-center rounded-md text-dc-gray hover:bg-dc-paper-warm hover:text-dc-ink" aria-label="Previous month" @click="previousMonth">
                  <svg viewBox="0 0 20 20" class="size-4" fill="none" aria-hidden="true">
                    <path d="m12.5 4.5-5.5 5.5 5.5 5.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </button>
                <button type="button" class="motion-press grid size-7 place-items-center rounded-md text-dc-gray hover:bg-dc-paper-warm hover:text-dc-ink" aria-label="Next month" @click="nextMonth">
                  <svg viewBox="0 0 20 20" class="size-4" fill="none" aria-hidden="true">
                    <path d="m7.5 4.5 5.5 5.5-5.5 5.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </button>
              </div>
            </div>
          </div>

          <div class="p-2.5">
            <div v-if="mode === 'datetime'" class="mb-2 border-b border-dc-border pb-2">
              <div class="flex items-center justify-between gap-2">
                <div>
                  <p class="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-dc-gray">Time · 24 hour</p>
                  <p class="text-[11px] text-dc-gray">Hour and minute</p>
                </div>
                <div class="flex items-center gap-1">
                  <label>
                    <span class="sr-only">Hour</span>
                    <input
                      :value="draftHour"
                      type="text"
                      inputmode="numeric"
                      maxlength="2"
                      class="h-8 w-10 rounded-md border border-dc-border bg-white text-center font-mono text-xs font-semibold text-dc-ink outline-none focus:border-dc-pink focus:shadow-[0_0_0_2px_rgba(232,17,127,0.2)]"
                      aria-label="Hour, 00 to 23"
                      @input="updateDraftTime($event, 'hour')"
                      @blur="normalizeDraftTime"
                      @keydown.enter.prevent.stop="applyDateTime"
                    >
                  </label>
                  <span class="font-mono font-bold text-dc-gray">:</span>
                  <label>
                    <span class="sr-only">Minute</span>
                    <input
                      :value="draftMinute"
                      type="text"
                      inputmode="numeric"
                      maxlength="2"
                      class="h-8 w-10 rounded-md border border-dc-border bg-white text-center font-mono text-xs font-semibold text-dc-ink outline-none focus:border-dc-pink focus:shadow-[0_0_0_2px_rgba(232,17,127,0.2)]"
                      aria-label="Minute, 00 to 59"
                      @input="updateDraftTime($event, 'minute')"
                      @blur="normalizeDraftTime"
                      @keydown.enter.prevent.stop="applyDateTime"
                    >
                  </label>
                </div>
              </div>
            </div>

            <div class="mb-0.5 grid grid-cols-7 gap-0.5">
              <span v-for="(weekday, index) in weekdayLabels" :key="`${weekday}-${index}`" class="grid h-5 place-items-center font-mono text-[10px] font-semibold uppercase tracking-wide text-dc-gray">
                {{ weekday }}
              </span>
            </div>

            <div class="grid grid-cols-7 gap-0.5">
              <button
                v-for="day in calendarDays"
                :key="toDateValue(day.date)"
                type="button"
                class="motion-press relative grid h-8 place-items-center rounded-md border text-[13px] font-medium outline-none focus-visible:border-dc-pink focus-visible:shadow-[0_0_0_2px_rgba(232,17,127,0.35)]"
                :data-date="toDateValue(day.date)"
                :tabindex="isSameDay(day.date, activeDate) ? 0 : -1"
                :aria-label="dateAriaLabel(day.date)"
                :aria-pressed="isSameDay(day.date, calendarSelection)"
                :aria-current="isToday(day.date) ? 'date' : undefined"
                :class="calendarDayClass(day)"
                @focus="setActiveDate(day.date)"
                @click="chooseDate(day.date)"
              >
                <span>{{ day.date.getDate() }}</span>
                <span v-if="isToday(day.date)" class="absolute bottom-0.5 size-1 rounded-full bg-dc-pink" aria-hidden="true" />
              </button>
            </div>

            <div class="sticky bottom-0 z-10 mt-2 flex items-center justify-between border-t border-dc-border bg-dc-paper pt-2">
              <button type="button" class="motion-press rounded-md px-1 py-1 text-xs font-semibold text-dc-gray hover:bg-dc-paper-warm hover:text-dc-ink" @click="clearDate">
                Clear
              </button>
              <button type="button" class="motion-press rounded-md px-1 py-1 text-xs font-semibold text-dc-pink hover:bg-dc-paper-warm hover:text-dc-ink" @click="chooseToday">
                {{ mode === 'datetime' ? 'Now' : 'Today' }}
              </button>
              <button
                v-if="mode === 'datetime'"
                type="button"
                class="motion-press rounded-md border border-dc-ink bg-dc-pink px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-white shadow-[2px_2px_0_#111111] disabled:cursor-not-allowed disabled:opacity-50"
                :disabled="!draftDate"
                @click="applyDateTime"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
