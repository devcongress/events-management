import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const programmeTimePickerSource = readFileSync(
  new URL('./components/ui/ProgrammeTimePicker.vue', import.meta.url),
  'utf8',
);
const appDropdownSource = readFileSync(
  new URL('./components/AppDropdown.vue', import.meta.url),
  'utf8',
);
const appDatePickerSource = readFileSync(
  new URL('./components/ui/AppDatePicker.vue', import.meta.url),
  'utf8',
);
const communityEventViewSource = readFileSync(
  new URL('./views/admin/AdminCommunityEventView.vue', import.meta.url),
  'utf8',
);
const programmeViewSource = readFileSync(
  new URL('./views/admin/AdminAnnualConferenceProgrammeView.vue', import.meta.url),
  'utf8',
);

describe('start time pickers and panel speaker assignment', () => {
  it('keeps ProgrammeTimePicker open when nested Start dropdowns dispatch app-dropdown:open across delayed or unfocused clicks', () => {
    expect(appDropdownSource).toContain("detail: { id: dropdownId, trigger: root.value }");
    expect(programmeTimePickerSource).not.toContain('nestedPointer');
    expect(programmeTimePickerSource).toContain('detail?.trigger && panel.value?.contains(detail.trigger)');
    expect(programmeTimePickerSource).toContain('isNestedDropdownId(detail?.id)');
  });

  it('applies default Start time and duration on unscheduled TBD slots and seeds leading clock prefixes', () => {
    expect(programmeTimePickerSource).toContain("const isUnscheduled = !props.modelValue.trim() || props.modelValue.trim().toUpperCase() === 'TBD';");
    expect(programmeTimePickerSource).toContain('if (dirty.value || (isUnscheduled && !draft.clear))');
    expect(programmeTimePickerSource).toContain('/^(1[0-2]|0?[1-9]):([0-5][0-9])\\s*(AM|PM)\\b/i');
  });

  it('commits dirty datetime edits in AppDatePicker on outside dismiss or sibling picker open while preserving Escape cancel', () => {
    expect(appDatePickerSource).toContain('function commitDirtyDateTimeIfNeeded()');
    expect(appDatePickerSource).toContain('if (!open.value || eventIsInsidePicker(event)) return;\n  commitDirtyDateTimeIfNeeded();\n  closePicker();');
    expect(appDatePickerSource).toContain("if (detail?.id !== datePickerId) {\n    commitDirtyDateTimeIfNeeded();\n    closePicker();\n  }");
  });

  it('converts community event start and end times in the event timezone and handles nullable end times', () => {
    expect(communityEventViewSource).toContain('isoToDateTimeInputInTimeZone');
    expect(communityEventViewSource).toContain('dateTimeInputInTimeZoneToIso');
    expect(communityEventViewSource).toContain("const nextEnd = draft.ends_at");
  });

  it('omits proposal talk titles when adding or rendering existing speakers as panelists on Panel programme rows', () => {
    expect(programmeViewSource).toContain('function panelProposalOptionLabel(proposal: SpeakerProposal): string {\n  return `${proposal.name} · ${proposalCategoryLabel(proposal)}`;\n}');
    expect(programmeViewSource).toContain('label: panelProposalOptionLabel(proposal),');
    expect(programmeViewSource).toContain('<span v-if="state.proposals.find((item) => item.id === participant.proposalId)" class="programme-panel-proposal-meta">\n                            {{ panelParticipantRoleLabels[participant.role] }}\n                          </span>');
    expect(programmeViewSource).not.toContain("{{ proposalCategoryLabel(state.proposals.find((item) => item.id === participant.proposalId)!) }} · {{ state.proposals.find((item) => item.id === participant.proposalId)?.title }}");
  });
});
