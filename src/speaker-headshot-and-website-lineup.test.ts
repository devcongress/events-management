import { readFileSync } from 'node:fs';
import { compile, createRenderer, defineComponent, h, nextTick, ssrContextKey } from 'vue';
import { compileScript, parse } from 'vue/compiler-sfc';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SpeakerHeadshotEditor from './components/SpeakerHeadshotEditor.vue';
import AnnualConferenceSpeakerDrawer from './components/AnnualConferenceSpeakerDrawer.vue';
import { compressMeetupImageForUpload } from './lib/meetup-media-client';
import { uploadMultipart } from './lib/upload-multipart';

vi.mock('./lib/meetup-media-client', () => ({
  SOURCE_IMAGE_MAX_BYTES: 15 * 1024 * 1024,
  HEADSHOT_DIRECT_UPLOAD_MAX_BYTES: 150 * 1024,
  HEADSHOT_MAX_EDGE: 960,
  HEADSHOT_TARGET_MAX_BYTES: 180 * 1024,
  validateMeetupImageFile: (file: File) => {
    if (file.size > 15 * 1024 * 1024) return 'Image must be 15MB or smaller before compression.';
    if (!['image/avif', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return 'Use an AVIF, JPEG, PNG, or WebP image.';

    return null;
  },
  compressMeetupImageForUpload: vi.fn(),
  formatFileSize: (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)}MB`,
}));
vi.mock('./lib/upload-multipart', () => ({ uploadMultipart: vi.fn() }));
vi.mock('./components/SpeakerUploadStatus.vue', () => ({
  default: defineComponent({
    props: { status: String, error: String },
    setup(props) {
      return () => h('div', [props.status, props.error].filter(Boolean).join(' '));
    },
  }),
}));
vi.mock('./components/SpeakerMaterialsOrganizer.vue', () => ({ default: { render: () => null } }));
vi.mock('./components/SpeakerBadgePreview.vue', () => ({ default: { render: () => null } }));

type Node = {
  tag: string;
  text: string;
  props: Record<string, unknown>;
  children: Node[];
  parent: Node | null;
  value?: string;
  files?: File[];
  focus: () => void;
  click: () => void;
  getRootNode: () => Node;
  addEventListener: () => void;
  removeEventListener: () => void;
};

function makeNode(tag: string, text = ''): Node {
  return {
    tag,
    text,
    props: {},
    children: [],
    parent: null,
    focus: vi.fn(),
    click: vi.fn(),
    getRootNode: () => body,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
}

function removeNode(child: Node) {
  if (!child.parent) return;
  const children = child.parent.children;

  children.splice(children.indexOf(child), 1);
  child.parent = null;
}

const body = makeNode('body');
const renderer = createRenderer<Node, Node>({
  createElement: tag => makeNode(tag),
  createText: text => makeNode('#text', text),
  createComment: text => makeNode('#comment', text),
  setText: (element, text) => { element.text = text; },
  setElementText: (element, text) => { element.text = text; element.children = []; },
  patchProp: (element, key, _previous, value) => { element.props[key] = value; },
  parentNode: element => element.parent,
  nextSibling: element => {
    const siblings = element.parent?.children ?? [];

    return siblings[siblings.indexOf(element) + 1] ?? null;
  },
  querySelector: () => body,
  insert(child, parent, anchor) {
    removeNode(child);
    child.parent = parent;
    const index = anchor ? parent.children.indexOf(anchor) : -1;

    parent.children.splice(index < 0 ? parent.children.length : index, 0, child);
  },
  remove: removeNode,
  insertStaticContent(content, parent) {
    const child = makeNode('#static', content);

    child.parent = parent;
    parent.children.push(child);

    return [child, child];
  },
});

function descendants(element: Node): Node[] {
  return [element, ...element.children.flatMap(descendants)];
}

function textContent(element: Node): string {
  return descendants(element).map(item => item.text).join(' ');
}

const unmount: Array<() => void> = [];

afterEach(() => {
  unmount.splice(0).forEach(stop => stop());
  body.children = [];
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

async function mountHeadshotEditor(initialHeadshot: { source: 'none' | 'link' | 'photo'; url: string | null; revision: number; photo_available: boolean }) {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => ({
    ok: true,
    status: 200,
    json: async () => ({
      headshot: initialHeadshot,
      badge_photo: { available: false, version: null },
    }),
  }));

  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('Document', class {});
  vi.stubGlobal('ShadowRoot', class {});
  vi.stubGlobal('HTMLElement', class {});
  vi.stubGlobal('document', { body: { style: {} }, documentElement: { style: {} }, addEventListener: vi.fn(), removeEventListener: vi.fn() });

  const { descriptor } = parse(readFileSync(new URL('./components/SpeakerHeadshotEditor.vue', import.meta.url), 'utf8'));
  const bindings = compileScript(descriptor, { id: 'headshot-editor-test' }).bindings;
  const app = renderer.createApp(
    { ...SpeakerHeadshotEditor, render: compile(descriptor.template!.content, { bindingMetadata: bindings, prefixIdentifiers: true }) },
    { year: 2026, token: 'tok' },
  );
  const root = makeNode('root');

  app.provide(ssrContextKey, {});
  app.mount(root);
  unmount.push(() => app.unmount());
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  await nextTick();

  return { root, fetchMock };
}

describe('SpeakerHeadshotEditor headshot validation and resizing', () => {
  it('warns on an existing cloud drive link and rejects saving a new Google Drive link', async () => {
    const { root, fetchMock } = await mountHeadshotEditor({
      source: 'link',
      url: 'https://drive.google.com/file/d/1h-uSqTGGbbgo5PMWMnSRP0f8UQZ4Zs4Y/view?usp=sharing',
      revision: 1,
      photo_available: false,
    });

    expect(textContent(root)).toContain('cannot load as an image');
    expect(descendants(root).filter(el => el.tag === 'img')).toHaveLength(0);

    const linkInput = descendants(root).find(el => el.tag === 'input' && el.props.inputmode === 'url')!;
    const saveButton = descendants(root).find(el => el.tag === 'button' && textContent(el).includes('Save headshot link'))!;

    (linkInput.props['onUpdate:modelValue'] as (value: string) => void)(
      'https://drive.google.com/file/d/1h-uSqTGGbbgo5PMWMnSRP0f8UQZ4Zs4Y/view?usp=sharing',
    );
    await nextTick();
    await (saveButton.props.onClick as () => Promise<void>)();
    await nextTick();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(textContent(root)).toContain('cloud drive viewer page');
  });

  it('probes direct image links in the browser before saving', async () => {
    let shouldLoad = false;

    vi.stubGlobal('Image', class {
      naturalWidth = 0;
      naturalHeight = 0;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => {
          if (shouldLoad) {
            this.naturalWidth = 800;
            this.naturalHeight = 800;
            this.onload?.();
          } else {
            this.onerror?.();
          }
        });
      }
    });

    const { root, fetchMock } = await mountHeadshotEditor({ source: 'none', url: null, revision: 1, photo_available: false });
    const linkInput = descendants(root).find(el => el.tag === 'input' && el.props.inputmode === 'url')!;
    const saveButton = descendants(root).find(el => el.tag === 'button' && textContent(el).includes('Save headshot link'))!;

    (linkInput.props['onUpdate:modelValue'] as (value: string) => void)('https://cdn.example.com/broken.jpg');
    await nextTick();
    await (saveButton.props.onClick as () => Promise<void>)();
    await nextTick();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(textContent(root)).toContain('did not load as an image');

    shouldLoad = true;
    (linkInput.props['onUpdate:modelValue'] as (value: string) => void)('https://cdn.example.com/speaker.jpg');
    await nextTick();
    await (saveButton.props.onClick as () => Promise<void>)();
    await nextTick();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: 'PATCH' });
  });

  it('automatically resizes photos over 5 MB before uploading', async () => {
    const resized = new File([new Uint8Array(1_200_000)], 'jesse.webp', { type: 'image/webp' });

    vi.mocked(compressMeetupImageForUpload).mockResolvedValue(resized);
    vi.mocked(uploadMultipart).mockResolvedValue({
      headshot: { source: 'photo', url: null, revision: 2, photo_available: true },
      badge_photo: { available: false, version: null },
    });

    const { root } = await mountHeadshotEditor({ source: 'none', url: null, revision: 1, photo_available: false });
    const fileInput = descendants(root).find(el => el.tag === 'input' && el.props.type === 'file')!;
    const oversized = new File([new Uint8Array(6_935_179)], 'jesse.jpg', { type: 'image/jpeg' });
    const fakeTarget = { files: [oversized], value: 'jesse.jpg' };

    await (fileInput.props.onChange as (event: unknown) => Promise<void>)({ target: fakeTarget });
    await nextTick();

    expect(compressMeetupImageForUpload).toHaveBeenCalledWith(oversized, {
      maxEdge: 960,
      targetMaxBytes: 180 * 1024,
    });
    expect(uploadMultipart).toHaveBeenCalledOnce();
    const sentForm = vi.mocked(uploadMultipart).mock.calls[0]?.[1] as FormData;

    expect(sentForm.get('file')).toBe(resized);
    expect(textContent(root)).toContain('resized from 6.6MB to 1.1MB');
  });

  it('compresses multi-megabyte headshots under 5 MB so raw camera files do not inflate egress', async () => {
    const resized = new File([new Uint8Array(68_000)], 'speaker.webp', { type: 'image/webp' });

    vi.mocked(compressMeetupImageForUpload).mockResolvedValue(resized);
    vi.mocked(uploadMultipart).mockResolvedValue({
      headshot: { source: 'photo', url: null, revision: 2, photo_available: true },
      badge_photo: { available: false, version: null },
    });

    const { root } = await mountHeadshotEditor({ source: 'none', url: null, revision: 1, photo_available: false });
    const fileInput = descendants(root).find(el => el.tag === 'input' && el.props.type === 'file')!;
    const subFiveMb = new File([new Uint8Array(2_921_921)], 'speaker.png', { type: 'image/png' });
    const fakeTarget = { files: [subFiveMb], value: 'speaker.png' };

    await (fileInput.props.onChange as (event: unknown) => Promise<void>)({ target: fakeTarget });
    await nextTick();

    expect(compressMeetupImageForUpload).toHaveBeenCalledWith(subFiveMb, {
      maxEdge: 960,
      targetMaxBytes: 180 * 1024,
    });
    const sentForm = vi.mocked(uploadMultipart).mock.calls[0]?.[1] as FormData;

    expect(sentForm.get('file')).toBe(resized);
  });
});

describe('AnnualConferenceSpeakerDrawer website lineup permissions', () => {
  const sampleSubmission = {
    id: 'sub-1',
    edition_id: 'ed-1',
    speaker_name: 'Jesse Murah',
    speaker_email: 'jesse@example.com',
    speaker_profile_id: null,
    proposal_schema_version: 2 as const,
    title: 'Building Fast Systems',
    topic: 'Systems',
    session_type: '25-minute short talk' as const,
    learning_outcomes: [],
    abstract: 'Abstract',
    bio: 'Bio',
    status: 'selected' as const,
    internal_note: null,
    selected_intake_link_id: 'link-1',
    selected_session_id: '3fa40773-0097-457c-bfa3-cce04e374c8c',
    decision_email_kind: null,
    decision_email_status: null,
    decision_email_recipient: null,
    decision_email_provider_id: null,
    decision_email_idempotency_key: null,
    decision_email_sent_at: null,
    decision_email_delivered_at: null,
    decision_email_last_attempt_at: null,
    decision_email_last_event_at: null,
    decision_email_last_error: null,
    decision_email_attempt_count: 0,
    decision_email_retryable: false,
    decided_at: null,
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
    workspace_access: 'active' as const,
    logistics: {
      slides_url: null,
      availability_confirmed: true,
      technical_requirements: null,
      accessibility_requirements: null,
      headshot_url: 'https://drive.google.com/file/d/1h-uSqTGGbbgo5PMWMnSRP0f8UQZ4Zs4Y/view?usp=sharing',
      headshot_photo_available: false,
      social_handle: null,
      workshop_prerequisites: null,
      required_software_equipment: null,
      participants_need_laptops: null,
      preferred_workshop_capacity: null,
      updated_at: null,
    },
    website_lineup: {
      featured: true,
      role: 'Engineer',
      organization: 'DevCo',
      featured_at: '2026-11-24T06:00:00.000Z',
    },
  };

  async function mountDrawer(canManageWebsiteLineup: boolean) {
    vi.stubGlobal('Document', class {});
    vi.stubGlobal('ShadowRoot', class {});
    vi.stubGlobal('HTMLElement', class {});
    vi.stubGlobal('document', {
      body: { style: {} },
      documentElement: { style: {} },
      querySelector: () => null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    const { descriptor } = parse(readFileSync(new URL('./components/AnnualConferenceSpeakerDrawer.vue', import.meta.url), 'utf8'));
    const bindings = compileScript(descriptor, { id: 'speaker-drawer-test' }).bindings;
    const onUpdateWebsiteLineup = vi.fn();
    const app = renderer.createApp(
      { ...AnnualConferenceSpeakerDrawer, render: compile(descriptor.template!.content, { bindingMetadata: bindings, prefixIdentifiers: true }) },
      {
        open: true,
        mode: 'participation',
        year: '2026',
        submission: sampleSubmission,
        canManage: true,
        canManageWebsiteLineup,
        onUpdateWebsiteLineup,
      },
    );
    const root = makeNode('root');

    app.provide(ssrContextKey, {});
    app.mount(root);
    unmount.push(() => app.unmount());
    await nextTick();

    return { root: body, onUpdateWebsiteLineup };
  }

  it('disables the show-on-website toggle for organizers while letting them save lineup details and warning about cloud viewer links', async () => {
    const { root, onUpdateWebsiteLineup } = await mountDrawer(false);
    const toggle = descendants(root).find(el => el.tag === 'button' && el.props.role === 'switch')!;
    const roleInput = descendants(root).find(el => el.tag === 'input' && el.props.placeholder === 'e.g. Software Architect')!;
    const orgInput = descendants(root).find(el => el.tag === 'input' && el.props.placeholder === 'e.g. Microsoft')!;
    const bioTextarea = descendants(root).find(el => el.tag === 'textarea')!;
    const formEl = descendants(root).find(el => el.tag === 'form')!;

    expect(toggle.props.disabled).toBe(true);
    expect(roleInput.props.disabled).toBe(false);
    expect(orgInput.props.disabled).toBe(false);
    expect(bioTextarea.props.disabled).toBe(false);
    expect(textContent(root)).toContain('Only an Owner can publish speakers');
    expect(textContent(root)).toContain('Cloud drive viewer links cannot render on /devcon26');

    (toggle.props.onClick as () => void)();
    expect(onUpdateWebsiteLineup).not.toHaveBeenCalled();

    (roleInput.props['onUpdate:modelValue'] as (value: string) => void)('Principal Architect');
    await nextTick();
    (formEl.props.onSubmit as (event: { preventDefault: () => void }) => void)({ preventDefault: () => {} });
    expect(onUpdateWebsiteLineup).toHaveBeenCalledWith(sampleSubmission, {
      featured: true,
      role: 'Principal Architect',
      organization: 'DevCo',
      bio: 'Bio',
      slides_url: null,
    });
  });

  it('allows an owner to toggle website lineup visibility', async () => {
    const { root, onUpdateWebsiteLineup } = await mountDrawer(true);
    const toggle = descendants(root).find(el => el.tag === 'button' && el.props.role === 'switch')!;

    expect(toggle.props.disabled).toBe(false);
    (toggle.props.onClick as () => void)();
    expect(onUpdateWebsiteLineup).toHaveBeenCalledWith(sampleSubmission, {
      featured: false,
      role: 'Engineer',
      organization: 'DevCo',
      bio: 'Bio',
      slides_url: null,
    });
  });
});
