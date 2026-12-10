import { readFileSync } from 'node:fs';
import { compile, createRenderer, nextTick, ssrContextKey } from 'vue';
import { compileScript, parse } from 'vue/compiler-sfc';
import { describe, expect, it, vi } from 'vitest';
import { fetchJson } from './lib/api';
import ReferralCoupons from './components/AnnualConferenceReferralCoupons.vue';

vi.mock('./lib/api', async (importOriginal) => ({ ...await importOriginal<typeof import('./lib/api')>(), fetchJson: vi.fn() }));
vi.mock('./components/AppPagination.vue', () => ({ default: { render: () => null } }));
vi.mock('./components/ui/AppDatePicker.vue', () => ({ default: { render: () => null } }));
vi.mock('./components/ui/AppCopyButton.vue', () => ({ default: { render: () => null } }));

const { descriptor } = parse(readFileSync(new URL('./components/AnnualConferenceReferralCoupons.vue', import.meta.url), 'utf8'));
const bindings = compileScript(descriptor, { id: 'referral-test' }).bindings;
const mountedComponent = { ...ReferralCoupons, render: compile(descriptor.template!.content, { bindingMetadata: bindings, prefixIdentifiers: true }) };

interface TestNode {
  tag: string;
  tagName: string;
  text: string;
  props: Record<string, unknown>;
  children: TestNode[];
  parent: TestNode | null;
  addEventListener: () => void;
  getRootNode: () => { activeElement: null };
  style: Record<string, string>;
  classList: { add: () => void; remove: () => void };
  focus: () => void;
}

function node(tag: string, text = ''): TestNode {
  return {
    tag,
    tagName: tag.toUpperCase(),
    text,
    props: {},
    children: [],
    parent: null,
    addEventListener: () => {},
    getRootNode: () => ({ activeElement: null }),
    style: {},
    classList: { add: () => {}, remove: () => {} },
    focus: () => {},
  };
}

function insert(child: TestNode, parent: TestNode, anchor?: TestNode | null) {
  remove(child);
  child.parent = parent;
  const index = anchor ? parent.children.indexOf(anchor) : -1;

  parent.children.splice(index < 0 ? parent.children.length : index, 0, child);
}

function remove(child: TestNode) {
  if (!child.parent) return;
  const siblings = child.parent.children;

  siblings.splice(siblings.indexOf(child), 1);
  child.parent = null;
}

// A minimal Vue host tests real component events and query updates without a DOM dependency.
const renderer = createRenderer<TestNode, TestNode>({
  createElement: (tag) => node(tag),
  createText: (text) => node('#text', text),
  createComment: (text) => node('#comment', text),
  setText: (element, text) => { element.text = text; },
  setElementText: (element, text) => {
    element.text = text;
    element.children = [];
  },
  patchProp: (element, key, _previous, value) => { element.props[key] = value; },
  parentNode: (element) => element.parent,
  nextSibling: (element) => {
    const siblings = element.parent?.children ?? [];

    return siblings[siblings.indexOf(element) + 1] ?? null;
  },
  insert,
  remove,
  querySelector: () => null,
  insertStaticContent: (content, parent, anchor) => {
    const element = node('#static', content);

    insert(element, parent, anchor);

    return [element, element];
  },
});

function descendants(root: TestNode): TestNode[] {
  return [root, ...root.children.flatMap(descendants)];
}

function textContent(root: TestNode): string {
  return root.text + root.children.map(textContent).join('');
}

interface ReferralState {
  form: {
    referrer: string;
    code_mode: 'generate' | 'custom';
    custom_distribution: 'shared' | 'unique';
    shared_custom_code: string;
    custom_codes: string[];
    discount_percent: number;
    seats_per_code: number;
    code_count: number;
    expires_at: string;
  };
  createDrawerOpen: boolean;
  openCreateDrawer: () => Promise<void>;
  error: string;
  createError: string;
  page: number;
  codes: { codes: string[] } | null;
  codesReferrer: string;
  batches: { total: number; batches: Array<typeof batch> } | null;
  batchPendingRemoval: typeof batch | null;
  createBatch: () => Promise<void>;
  selectBatch: (value: typeof batch) => Promise<void>;
  showCodes: (value: typeof batch) => Promise<void>;
  toggleBatchPause: (value: typeof batch) => Promise<void>;
  promptRemoveBatch: (value: typeof batch) => Promise<void>;
  confirmRemoveBatch: () => Promise<void>;
  clearPrivateDetails: () => void;
}

const batch = {
  id: '11111111-1111-4111-8111-111111111111', referrer: 'Community', discount_percent: 50,
  code_count: 1, seats_per_code: 2, expires_at: null, created_at: '2026-01-01T00:00:00Z',
  paused: false, redeemed_codes: 1, tickets_issued: 2, revenue_minor: 15000,
};
const codes = { id: batch.id, codes: ['ABCDEF-ABCDEF-ABCDEF-ABCDEF'] };
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

vi.stubGlobal('Document', class {});
vi.stubGlobal('ShadowRoot', class {});

describe('Referral coupon owner UI', () => {
  it('retains the request key on failure, presents codes and loads private activity on demand', async () => {
    const mock = vi.mocked(fetchJson);
    const requests: Array<{ path: string; body?: Record<string, unknown> }> = [];
    let posts = 0;

    mock.mockImplementation(async (input, options) => {
      const path = String(input);
      const method = options?.method ?? 'GET';
      const body = options?.body ? JSON.parse(String(options.body)) as Record<string, unknown> : undefined;

      requests.push({ path, body });
      if (method === 'PATCH') return { id: batch.id, paused: Boolean(body?.paused) };
      if (method === 'DELETE') return { id: batch.id, deleted_at: batch.created_at };
      if (body) {
        posts += 1;
        if (posts === 1) throw new Error('Could not confirm');

        return codes;
      }
      if (path.includes('/redemptions')) return { total: 1, redemptions: [{ id: batch.id, buyer_name: 'Buyer', buyer_email: 'buyer@example.test', code_hint: 'ABCDEF', attendees: [{ name: 'Guest', email: 'guest@example.test' }], state: 'paid', ticket_amount_minor: 15000, created_at: batch.created_at }] };
      if (path.endsWith('/codes')) return codes;

      return { total: 1, batches: [batch] };
    });
    const app = renderer.createApp(mountedComponent, { active: true });
    const root = node('root');

    app.provide(ssrContextKey, {});
    const instance = app.mount(root);
    const state = (instance.$ as unknown as { setupState: ReferralState }).setupState;

    await settle();
    state.page = 2;
    await nextTick();
    state.form.referrer = 'Community';
    state.form.discount_percent = 50;
    state.form.seats_per_code = 2;
    await state.createBatch();
    expect(state.createError).toContain('Could not confirm');
    await state.createBatch();
    const writes = requests.filter(request => request.body);

    expect(writes).toHaveLength(2);
    expect(writes[0].body?.request_key).toBe(writes[1].body?.request_key);
    expect(state.codes?.codes).toEqual(codes.codes);
    expect(state.codesReferrer).toBe('Community');
    expect(state.page).toBe(1);
    expect(textContent(root)).toContain('Community');
    await state.selectBatch(batch);
    await nextTick();
    expect(textContent(root)).toContain('buyer@example.test');
    expect(textContent(root)).toContain('guest@example.test');
    expect(textContent(root)).toContain('paid');
    await state.toggleBatchPause(batch);
    expect(state.batches?.batches[0].paused).toBe(true);
    await state.promptRemoveBatch(batch);
    await nextTick();
    expect(state.batchPendingRemoval?.id).toBe(batch.id);
    await state.confirmRemoveBatch();
    expect(state.batchPendingRemoval).toBeNull();
    state.clearPrivateDetails();
    await nextTick();
    expect(textContent(root)).not.toContain('buyer@example.test');
    expect(state.codes).toBeNull();
    app.unmount();
  });

  it('ignores a delayed code response after the section becomes inactive', async () => {
    const mock = vi.mocked(fetchJson);
    let release: (value: unknown) => void = () => {};
    const delayed = new Promise(resolve => { release = resolve; });

    mock.mockImplementation(async (input) => String(input).endsWith('/codes') ? delayed : { total: 1, batches: [batch] });
    const app = renderer.createApp(mountedComponent, { active: true });
    const root = node('root');

    app.provide(ssrContextKey, {});
    const instance = app.mount(root);
    const state = (instance.$ as unknown as { setupState: ReferralState }).setupState;

    await settle();
    const pending = state.selectBatch(batch);

    instance.$.props.active = false;
    await nextTick();
    release(codes);
    await pending;
    expect(state.codes).toBeNull();
    expect(state.batches).toBeNull();
    app.unmount();
  });

  it('supports entering multiple custom coupon codes in one batch and rejects duplicates', async () => {
    const mock = vi.mocked(fetchJson);
    const postedBodies: Array<Record<string, unknown>> = [];

    mock.mockImplementation(async (_input, options) => {
      if (options?.body) {
        const body = JSON.parse(String(options.body)) as Record<string, unknown>;

        postedBodies.push(body);

        return { id: batch.id, codes: body.custom_codes };
      }

      return { total: 1, batches: [batch] };
    });

    const app = renderer.createApp(mountedComponent, { active: true });
    const root = node('root');

    app.provide(ssrContextKey, {});
    const instance = app.mount(root);
    const state = (instance.$ as unknown as { setupState: ReferralState }).setupState;

    await settle();
    state.form.referrer = 'DevCon Students';
    state.form.code_mode = 'custom';
    state.form.custom_distribution = 'unique';
    state.form.code_count = 3;
    await nextTick();
    state.form.custom_codes = ['devcon-ada', 'devcon-ada', 'devcon-kwame'];
    await state.createBatch();
    expect(state.createError).toContain('unique');
    expect(postedBodies).toHaveLength(0);

    state.form.custom_codes = [' devcon-ada ', 'devcon-kofi', 'devcon-kwame'];
    await state.createBatch();
    expect(postedBodies).toHaveLength(1);
    expect(postedBodies[0].code_count).toBe(3);
    expect(postedBodies[0].max_uses_per_code).toBe(1);
    expect(postedBodies[0].custom_codes).toEqual(['DEVCON-ADA', 'DEVCON-KOFI', 'DEVCON-KWAME']);
    app.unmount();
  });

  it('supports one shared multi-use custom code and resets form on cancel', async () => {
    const mock = vi.mocked(fetchJson);
    const postedBodies: Array<Record<string, unknown>> = [];

    mock.mockImplementation(async (_input, options) => {
      if (options?.body) {
        const body = JSON.parse(String(options.body)) as Record<string, unknown>;

        postedBodies.push(body);

        return { id: batch.id, max_uses_per_code: 100, codes: body.custom_codes };
      }

      return { total: 1, batches: [batch] };
    });

    const app = renderer.createApp(mountedComponent, { active: true });
    const root = node('root');

    app.provide(ssrContextKey, {});
    const instance = app.mount(root);
    const state = (instance.$ as unknown as { setupState: ReferralState }).setupState;

    await settle();
    await state.openCreateDrawer();
    state.form.referrer = 'Sedem - Code&Cocktails';
    state.form.code_mode = 'custom';
    state.form.custom_distribution = 'shared';
    state.form.discount_percent = 20;
    state.form.code_count = 100;
    state.form.shared_custom_code = ' sedem20 ';
    state.clearPrivateDetails();
    await nextTick();
    expect(state.form.referrer).toBe('');
    expect(state.form.shared_custom_code).toBe('');
    expect(state.form.code_count).toBe(1);

    await state.openCreateDrawer();
    state.form.referrer = 'Sedem - Code&Cocktails';
    state.form.code_mode = 'custom';
    state.form.custom_distribution = 'shared';
    state.form.discount_percent = 20;
    state.form.code_count = 100;
    state.form.shared_custom_code = ' sedem20 ';
    await state.createBatch();
    expect(postedBodies).toHaveLength(1);
    expect(postedBodies[0].code_count).toBe(1);
    expect(postedBodies[0].max_uses_per_code).toBe(100);
    expect(postedBodies[0].custom_codes).toEqual(['SEDEM20']);
    app.unmount();
  });
});
