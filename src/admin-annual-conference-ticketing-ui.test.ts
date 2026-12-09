import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ticketingSource = readFileSync(
  new URL('./views/admin/AdminAnnualConferenceTicketingView.vue', import.meta.url),
  'utf8',
);
const navSource = readFileSync(
  new URL('./components/AnnualConferenceNav.vue', import.meta.url),
  'utf8',
);
const registrationSource = readFileSync(
  new URL('./views/admin/AdminAnnualConferenceRegistrationsView.vue', import.meta.url),
  'utf8',
);
const checkInSource = readFileSync(
  new URL('./views/admin/AdminAnnualConferenceCheckInView.vue', import.meta.url),
  'utf8',
);
const routerSource = readFileSync(
  new URL('./router.ts', import.meta.url),
  'utf8',
);
const mobileSource = readFileSync(
  new URL('./views/admin/AdminMobileAnnualConferenceView.vue', import.meta.url),
  'utf8',
);

describe('annual conference ticketing operations UI', () => {
  it('keeps the general Finance link disabled and allows the scoped member route', () => {
    expect(navSource).toContain("label: 'Finance', icon: 'finance' as const, disabled: true");
    expect(navSource.indexOf("label: 'Registration'")).toBeLessThan(navSource.indexOf("label: 'Finance'"));
    expect(navSource).not.toContain('>Disabled</span>');
    expect(mobileSource).not.toContain('<small>Disabled</small>');
    expect(mobileSource).not.toContain("<span>Finance</span>");
    expect(routerSource).toMatch(/name: "admin-annual-conference-finance",\s*component:[^\n]+\s*beforeEnter: \(to\) => restrictedConferenceSession\(\)/);
    expect(readFileSync(new URL('./views/admin/AdminAnnualConferenceFinanceView.vue', import.meta.url), 'utf8')).toContain('fetchAnnualConferenceFinance');
  });

  it('keeps check-in independent and opens Ticketing for any section viewer', () => {
    expect(navSource).toContain("label: 'Ticketing'");
    expect(navSource).toContain("label: 'Ticketing', icon: 'tickets' as const }");
    expect(navSource).toContain(':aria-disabled="link.disabled ? \'true\' : undefined"');
    expect(navSource).toContain("label: 'Registration'");
    expect(mobileSource).not.toContain("<span>Ticketing</span>");
    expect(mobileSource).toContain('v-if="canViewSpeakers"');
    expect(mobileSource).toContain(':to="annualConferencePath(\'speakers\', year)"');
    expect(registrationSource).toContain('AnnualConferenceRegistrationNav :active="activeSection"');
    expect(checkInSource).toContain("['ticketing.check_in']");
    expect(routerSource).toContain('component: () => import("./views/admin/AdminAnnualConferenceTicketingView.vue")');
    expect(routerSource).toContain('canOpenAnnualConferenceTicketingRoute(year)');
    expect(routerSource).toContain('hasAnyAnnualConferenceCapability(workspace.permissions.capabilities, TICKETING_VIEW_CAPABILITIES)');
    expect(registrationSource).toContain('updateAnnualConferenceTicketingCapacity');
    expect(registrationSource).toContain('canManageRegistration');
  });

  it('gates section queries and actions by their own capabilities', () => {
    expect(ticketingSource).toContain("activeSection.value === 'overview' && capabilities.value.includes('ticketing.overview.view')");
    expect(ticketingSource).toContain("activeSection.value === 'orders' && capabilities.value.includes('ticketing.orders.view')");
    expect(ticketingSource).toContain("activeSection.value === 'delivery' && capabilities.value.includes('ticketing.delivery.view')");
    expect(ticketingSource).toContain("activeSection.value === 'sponsors' && capabilities.value.includes('ticketing.sponsors.view')");
    expect(ticketingSource).toContain('resolveAllowedTicketingSection(route.query.section, year.value, capabilities.value)');
    expect(ticketingSource).toContain("capabilities.value.includes('ticketing.delivery.retry')");
    expect(ticketingSource).not.toContain("'ticketing.manage'");
  });

  it('keeps visited subsection drafts mounted during overview loading and errors', () => {
    const workspace = ticketingSource.slice(ticketingSource.indexOf('<section v-else-if="allowedSections.length"'));

    expect(ticketingSource).toContain('<BoneyardPageSkeleton v-if="workPlan.isPending.value"');
    expect(workspace).toContain(`<BoneyardPageSkeleton v-if="activeSection === 'overview' && ticketingQuery.isLoading.value"`);
    expect(workspace).toContain(`<section v-else-if="activeSection === 'overview' && ticketingQuery.isError.value"`);
    expect(workspace).toContain(`v-if="year === '2026' && testingVisited && capabilities.includes('ticketing.coupons.view')" v-show="activeSection === 'testing'"`);
    expect(workspace).toContain(`v-if="complimentaryVisited && year === '2026' && capabilities.includes('ticketing.complimentary.view')" v-show="activeSection === 'complimentary'"`);
  });

  it('reconciles every seat reservation in the inventory ledger', () => {
    expect(ticketingSource).toContain("['Capacity', ticketing.inventory.public_capacity");
    expect(ticketingSource).toContain("['Reserved', ticketing.inventory.reduction_floor");
    expect(ticketingSource).toContain("['Available', ticketing.inventory.remaining_public_seats");
    expect(ticketingSource).toContain("['Paid total', formatTicketMoney(ticketing.inventory.paid_ticket_amount_minor ?? 0, ticketing.settings.currency)");
    expect(ticketingSource).toContain("['Active checkout holds', ticketing.value.inventory.checkout_seats_held]");
  });

  it('requires a changed, valid capacity before saving', () => {
    expect(ticketingSource).toContain('Current capacity:');
    expect(ticketingSource).toContain('New capacity');
    expect(ticketingSource).toContain('capacityHasChanged');
    expect(ticketingSource).toContain('capacityCanSave');
    expect(ticketingSource).toContain("capacity.value > 5000");
    expect(ticketingSource).toContain("'Saving…'");
  });

  it('keeps sponsor errors local, named, and announced', () => {
    expect(ticketingSource).toContain('const capacityError = ref');
    expect(ticketingSource).toContain('const sponsorStatus = ref');
    expect(ticketingSource).toContain('name="sponsor_name"');
    expect(ticketingSource).toContain('autocomplete="organization"');
    expect(ticketingSource).toContain('spellcheck="false"');
    expect(ticketingSource).toContain('focusFirstSponsorFormError');
    expect(ticketingSource).toContain('aria-live="polite"');
  });

  it('keeps sponsor inventory primary across desktop and mobile layouts', () => {
    expect(ticketingSource).toContain('<table class="hidden w-full text-left text-sm md:table">');
    expect(ticketingSource).toContain('md:hidden');
    expect(ticketingSource).toContain('<details');
    expect(ticketingSource).toContain('Public passes');
    expect(ticketingSource).toContain('Activation status');
  });

  it('allows unpublished closed prices before orders, behind an accessible drawer', () => {
    expect(ticketingSource).toContain("ticketing.value?.settings.ticket_sales_status === 'draft'");
    expect(ticketingSource).toContain("ticketing.value?.settings.ticket_sales_status === 'closed' && ticketing.value.settings.public_mode === 'free'");
    expect(ticketingSource).toContain('openPricingEditor');
    expect(ticketingSource).toContain('closePricingEditor');
    expect(ticketingSource).toContain('Set ticket prices');
    expect(ticketingSource).toContain('Save prices');
    expect(ticketingSource).toContain('The first checkout order locks them.');
    expect(ticketingSource).toContain('ticket-prices-error');
    expect(ticketingSource).toContain('<Teleport to="body">');
    expect(ticketingSource).toContain('pricing-drawer-enter-active');
    expect(ticketingSource).toContain('handlePricingDrawerKeydown');
    expect(ticketingSource).toContain("app?.setAttribute('inert', '')");
    expect(ticketingSource).toContain('pricingDrawerTrigger?.focus()');
  });

  it('keeps currency context in labels without an overlapping input prefix', () => {
    expect(ticketingSource).toContain('{{ tier.label }} (GHS)');
    expect(ticketingSource).not.toContain('pointer-events-none absolute inset-y-0 left-3');
    expect(ticketingSource).not.toContain('class="editorial-input pl-12"');
  });

  it('renders sponsor fetch failures separately and protects narrow allocation rows', () => {
    expect(ticketingSource).toContain('sponsorQuery.isError.value');
    expect(ticketingSource).toContain('Sponsor allocations could not be loaded.');
    expect(ticketingSource).toContain('break-words');
    expect(ticketingSource).toContain('break-all');
    expect(ticketingSource).toContain('shrink-0');
  });

  it('keeps the phone overflow cue scoped to the tab viewport and reveals deep-linked tabs', () => {
    expect(navSource).toContain('annual-conference-nav-viewport');
    expect(navSource).toContain('.annual-conference-nav-viewport::after');
    expect(navSource).toContain('pointer-events: none');
    expect(navSource).toContain('scrollIntoView');
    expect(navSource).toContain("behavior: 'auto'");
  });

  it('returns from an out-of-range filtered delivery page after a retry changes the result set', () => {
    expect(ticketingSource).toContain('refreshEmailDeliveriesAfterRetry');
    expect(ticketingSource).toContain('const finalPage = Math.max(1, Math.ceil((refreshed.data?.total ?? 0) / 8));');
    expect(ticketingSource).toContain('emailDeliveryPage.value = finalPage');
    expect(ticketingSource).toContain('await emailDeliveryQuery.refetch();');
  });

  it('places an app-owned status dropdown beside Refresh instead of status pills', () => {
    const deliverySection = ticketingSource.slice(ticketingSource.indexOf('aria-labelledby="email-delivery-title"'));
    const header = deliverySection.match(/<header\b[\s\S]*?<\/header>/)?.[0] ?? '';
    const dropdown = header.match(/<AppDropdown\b[\s\S]*?\/>/)?.[0] ?? '';

    expect(ticketingSource).toContain("import AppDropdown from '@/src/components/AppDropdown.vue'");
    expect(header).toContain('role="group" aria-label="Delivery health controls"');
    expect(header).toContain('flex w-full flex-wrap items-center gap-2 sm:w-auto');
    expect(dropdown).toContain(':model-value="emailDeliveryStatus"');
    expect(dropdown).toContain(':options="emailDeliveryFilters"');
    expect(dropdown).toContain('aria-label="Filter ticket email deliveries by status"');
    expect(dropdown).toContain('density="compact"');
    expect(dropdown).toContain('trigger-class="min-h-11"');
    expect(dropdown).toContain('menu-class="[&_button]:min-h-11"');
    expect(dropdown).toContain('menu-align="right"');
    expect(dropdown).toContain('teleport');
    expect(dropdown).toContain('@update:model-value="setEmailDeliveryStatus"');
    expect(header).toMatch(/<button\b[^>]*min-h-11[^>]*:disabled="emailDeliveryQuery.isFetching.value"[^>]*@click="emailDeliveryQuery.refetch\(\)">Refresh<\/button>/);
    expect(header.indexOf('<AppDropdown')).toBeLessThan(header.indexOf('>Refresh</button>'));
    expect(ticketingSource).not.toContain('v-for="filter in emailDeliveryFilters"');
    expect(ticketingSource).not.toContain(':aria-pressed="emailDeliveryStatus === filter.value"');
  });

  it('preserves status choices, filtered counts, and page resets through the dropdown', () => {
    for (const [value, label] of [
      ['all', 'All'], ['failed', 'Failed'], ['queued', 'Queued'], ['accepted', 'Accepted'], ['delivered', 'Delivered'],
    ]) {
      expect(ticketingSource).toContain(`{ value: '${value}', label: '${label}' }`);
    }
    expect(ticketingSource).toContain("status: emailDeliveryStatus.value === 'all' ? undefined : emailDeliveryStatus.value");
    expect(ticketingSource).toMatch(/watch\(\[emailDeliveryStatus, year\], \(\) => \{\s*emailDeliveryPage.value = 1;/);
    expect(ticketingSource).toContain('function setEmailDeliveryStatus(value: string | number)');
    expect(ticketingSource).toContain('emailDeliveryFilters.find((option) => option.value === value)');
    expect(ticketingSource).toMatch(/if \(!filter\) return;\s*emailDeliveryStatus.value = filter.value;/);
    expect(ticketingSource).toContain('emailDeliveryQuery.data.value?.total ?? 0');
    expect(ticketingSource).toContain('emailDeliverySummary.failed');
    expect(ticketingSource).toContain('emailDeliverySummary.delivered');
  });
});
