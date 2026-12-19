import { VueQueryPlugin, QueryClient } from '@tanstack/vue-query';
import { createRenderer, ssrContextKey } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

vi.mock('vue-router', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-router')>(),
  useRoute: () => ({ query: {} }),
}));

vi.mock('@/src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/api')>();
  const pending = () => new Promise<never>(() => undefined);

  return {
    ...actual,
    fetchAdminOrganizers: vi.fn(pending),
    fetchAdminSession: vi.fn(pending),
    fetchAnnualConferenceAccess: vi.fn(pending),
    fetchAnnualConferenceEditions: vi.fn(pending),
    fetchVolunteerApplications: vi.fn(pending),
  };
});

import AdminOrganizersView from './AdminOrganizersView.vue';
import { ANNUAL_CONFERENCE_CAPABILITIES, ANNUAL_CONFERENCE_CAPABILITY_DEFINITIONS, canDelegateAnnualConferenceCapability } from '@/lib/annual-conference-capabilities';

interface TestNode {
  children: TestNode[];
  parent: TestNode | null;
  text?: string;
  type: string;
}

function node(type: string, text?: string): TestNode {
  return { children: [], parent: null, text, type };
}

const renderer = createRenderer<TestNode, TestNode>({
  patchProp: () => undefined,
  insert(child, parent, anchor) {
    child.parent = parent;
    const anchorIndex = anchor ? parent.children.indexOf(anchor) : -1;

    if (anchorIndex >= 0) parent.children.splice(anchorIndex, 0, child);
    else parent.children.push(child);
  },
  remove(child) {
    if (!child.parent) return;
    const index = child.parent.children.indexOf(child);

    if (index >= 0) child.parent.children.splice(index, 1);
    child.parent = null;
  },
  createElement: (type) => node(type),
  createText: (text) => node('text', text),
  createComment: (text) => node('comment', text),
  setText(target, text) {
    target.text = text;
  },
  setElementText(target, text) {
    target.text = text;
    target.children = [];
  },
  parentNode: (target) => target.parent,
  nextSibling(target) {
    if (!target.parent) return null;
    const index = target.parent.children.indexOf(target);

    return target.parent.children[index + 1] ?? null;
  },
  querySelector: () => null,
  setScopeId: () => undefined,
  cloneNode: (target) => ({ ...target, children: [...target.children], parent: null }),
  insertStaticContent(content, parent, anchor) {
    const target = node('static', content);

    target.parent = parent;
    const anchorIndex = anchor ? parent.children.indexOf(anchor) : -1;

    if (anchorIndex >= 0) parent.children.splice(anchorIndex, 0, target);
    else parent.children.push(target);

    return [target, target];
  },
});

describe('AdminOrganizersView', () => {
  it('renders sub-tab switches with immediate-save and accessible state', async () => {
    const source = await readFile(fileURLToPath(new URL('./AdminOrganizersView.vue', import.meta.url)), 'utf8');

    expect(source).toContain('canDelegateAnnualConferenceCapability(capability, responsibilityMember.value.role)');
    expect(source).toContain('role="switch"');
    expect(source).toContain('responsibility-access-control flex min-h-16 w-full');
    expect(source).not.toContain('gap-3 border-t border-dc-border py-2');
    expect(source).toContain(':aria-checked="subsectionState(subsection).checked"');
    expect(source).toContain(':aria-describedby=');
    expect(source).toContain('Changes save immediately.');
    expect(source).toContain('updateAnnualConferenceAccessGrants(year, memberId, changes)');
    expect(source).toContain('watch([responsibilityMemberId, responsibilityYear], () => updateResponsibilityMutation.reset())');
    expect(source).not.toContain('content-visibility 160ms');
  });

  it('registers every leaf exactly once with usable hierarchy and filters volunteer access', () => {
    const values = ANNUAL_CONFERENCE_CAPABILITY_DEFINITIONS.map(({ value }) => value);

    expect(values).toHaveLength(ANNUAL_CONFERENCE_CAPABILITIES.length);
    expect(new Set(values)).toEqual(new Set(ANNUAL_CONFERENCE_CAPABILITIES));
    expect(ANNUAL_CONFERENCE_CAPABILITY_DEFINITIONS).toEqual(expect.arrayContaining([
      expect.objectContaining({ value: 'registration.form.manage', section: 'Registration', subsection: 'Form & capacity', action: 'Manage' }),
      expect.objectContaining({ value: 'speakers.outcomes.send', section: 'Speakers', subsection: 'Outcome messages', action: 'Send' }),
    ]));
    expect(values).toContain('finance.view');
    expect(values).toContain('finance.manage');
    expect(canDelegateAnnualConferenceCapability('finance.view', 'volunteer')).toBe(false);
    expect(canDelegateAnnualConferenceCapability('finance.manage', 'volunteer')).toBe(false);
    expect(canDelegateAnnualConferenceCapability('finance.manage', 'organizer')).toBe(true);
    expect(canDelegateAnnualConferenceCapability('programme.view', 'volunteer')).toBe(false);
    expect(canDelegateAnnualConferenceCapability('programme.view', 'member')).toBe(true);
    expect(canDelegateAnnualConferenceCapability('programme.view', 'owner')).toBe(false);
  });

  it('mounts before the authenticated role queries resolve', () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const app = renderer.createApp(AdminOrganizersView);

    app.use(VueQueryPlugin, { queryClient });
    app.provide(ssrContextKey, { modules: new Set<string>() });
    app.config.warnHandler = () => undefined;

    expect(() => app.mount(node('root'))).not.toThrow();

    app.unmount();
    queryClient.clear();
  });
});
