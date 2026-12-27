import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const BUNDLE = fileURLToPath(new URL('../lib/client.js', import.meta.url));
const SLOT = 'settings.section';

/**
 * Execute the browser bundle the way the page's module loader does: define
 * `window.__ModuleLoader__.load`, run the script, then call the captured
 * factory with a `require` that answers the platform seed words.
 */
function loadClientBundle(environment = {}) {
  const source = readFileSync(BUNDLE, 'utf8');
  let registration;
  const fakeWindow = {
    __ModuleLoader__: {
      load(value) {
        registration = value;
      },
    },
  };
  // eslint-disable-next-line no-new-func -- the bundle is a classic script by design
  new Function('window', 'fetch', 'setInterval', 'clearInterval', 'navigator', source)(
    fakeWindow,
    environment.fetch ?? globalThis.fetch,
    environment.setInterval ?? globalThis.setInterval,
    environment.clearInterval ?? globalThis.clearInterval,
    environment.navigator ?? { language: 'zh-CN' },
  );
  assert.ok(registration, 'the bundle must self-register through window.__ModuleLoader__.load');
  assert.equal(registration.id, 'dsh-cindy-host', 'client module identity must match the npm bundle name');

  const moduleExports = registration.factory((specifier) => {
    if (specifier === 'react') return environment.react ?? React;
    if (specifier === 'react/jsx-runtime') return require('react/jsx-runtime');
    throw new Error(`client bundle required an unavailable module: ${specifier}`);
  });
  return { registration, moduleExports };
}

/**
 * A slot registry that behaves like the real one in the one way that matters
 * here: `register` throws for a slot no parent has declared yet, and `inject`
 * defers until it is declared. Plugin activation order is not something a
 * plugin may assume, and getting it wrong is exactly the failure
 * `slot "settings.plugin.item" is not declared` reports.
 */
function makeSlots() {
  const declared = new Set();
  const waiting = new Map();
  return {
    registrations: [],
    register(options, component) {
      if (!declared.has(options.name)) {
        throw new Error(`slot "${options.name}" is not declared (a parent entry's children table must declare it)`);
      }
      this.registrations.push({ options, component });
      return () => {};
    },
    inject(name, run) {
      const attempt = () => {
        const produced = run();
        // A generator yields one registration per slot child; a plain function
        // returns a single one. The shipped plugins use both forms.
        if (produced !== null && typeof produced === 'object' && typeof produced[Symbol.iterator] === 'function') {
          for (const ignored of produced) void ignored;
        }
      };
      if (declared.has(name)) attempt();
      else waiting.set(name, [...(waiting.get(name) ?? []), attempt]);
      return () => {};
    },
    /** What the declaring parent does when it publishes the slot. */
    declare(name) {
      declared.add(name);
      for (const attempt of waiting.get(name) ?? []) attempt();
      waiting.delete(name);
    },
  };
}

/** A settings-scope double whose snapshots are cached, as React requires. */
function makeScope(value, overrides = {}) {
  const snapshot = { status: 'ready', value, base: undefined, user: undefined, revision: 1, writable: true, mode: 'host', ...overrides };
  return {
    written: [],
    getSnapshot: () => snapshot,
    subscribe: () => () => {},
    async set(field, next) {
      this.written.push([field, next]);
    },
  };
}

/**
 * The settings-service double for one DSH generation.
 *
 * The two names are mutually exclusive in the field: 0.1.x provides `settingsScope`
 * (whose `bind({ namespace })` returns a scope), 0.2 provides `configForms` (whose
 * `get(entryId)` returns the controller). The bundle must resolve whichever exists
 * through a **non-blocking** `ctx.inject`, so the harness models exactly that: only a
 * service this deployment provides ever runs the callback.
 * @param kind - which generation's service to provide.
 * @param scope - the controller both shapes hand back.
 * @returns the provided services and a record of what the callback captured.
 */
function provideSettings(kind, scope) {
  const captured = { bound: null };
  if (kind === 'none') return { captured, services: {} };
  if (kind === 'configForms') {
    return {
      captured,
      services: {
        configForms: {
          get(entryId) {
            captured.bound = { entryId };
            return scope;
          },
        },
      },
    };
  }
  return {
    captured,
    services: {
      settingsScope: {
        bind(spec) {
          captured.bound = spec;
          return scope;
        },
      },
    },
  };
}

/** Mount `apply` against a fake plugin context, without declaring any slot yet. */
function mount(scope, slots = makeSlots(), kind = 'settingsScope') {
  const { captured, services } = provideSettings(kind, scope);
  const injected = [];
  const ctx = {
    slots,
    effect(run) {
      return run();
    },
    /**
     * Non-blocking, like Cordis: a service this deployment does not provide simply
     * never runs its callback. A module-level `inject` is the blocking form, and the
     * harness deliberately has no way to satisfy one.
     */
    inject(names, run) {
      const [name] = names;
      if (!Object.hasOwn(services, name)) return () => {};
      injected.push(name);
      run({ ...services });
      return () => {};
    },
  };
  const { moduleExports } = loadClientBundle();
  moduleExports.apply(ctx);
  return { captured, moduleExports, injected, provided: Object.keys(services) };
}

/** Mount and let the Plugins tab publish the slot, as it does in the real app. */
function mountDeclared(scope, kind = 'settingsScope') {
  const slots = makeSlots();
  const mounted = mount(scope, slots, kind);
  slots.declare(SLOT);
  return { ...mounted, slots };
}

/** Render one element to static markup. */
function render(element) {
  return renderToStaticMarkup(element);
}

test('waits for the Plugins tab to declare the slot instead of failing to mount', () => {
  const scope = makeScope({});
  const slots = makeSlots();
  mount(scope, slots);
  // The tab has not activated yet: nothing may be registered, and nothing may throw.
  assert.equal(slots.registrations.length, 0, 'an undeclared slot must not be registered into eagerly');

  slots.declare(SLOT);
  assert.equal(slots.registrations.length, 1, 'the deferred registration must land once the slot exists');
});

test('follows the slot declaration when it arrives before the card', () => {
  const scope = makeScope({});
  const slots = makeSlots();
  slots.declare(SLOT);
  mount(scope, slots);
  assert.equal(slots.registrations.length, 1);
});

test('the bundle registers one settings page under its own namespace', () => {
  const scope = makeScope({});
  const { captured, moduleExports, slots, injected } = mountDeclared(scope);
  // The module-level list may only name services **every** supported DSH provides.
  // 0.1.x provides `settingsScope` and 0.2 provides `configForms`; a blocking entry on
  // either name is exactly what kept this half from activating on the other generation
  // (0.2 reported it as the entry that refused to come up).
  assert.deepEqual(moduleExports.inject, ['slots']);
  assert.equal(moduleExports.inject.includes('settingsScope'), false, 'a 0.2 deployment does not provide settingsScope');
  assert.equal(moduleExports.inject.includes('configForms'), false, 'a 0.1.x deployment does not provide configForms');
  // Resolved through the non-blocking form instead, which is why an absent provider is
  // survivable.
  assert.deepEqual(injected, ['settingsScope']);
  assert.deepEqual(captured.bound, { namespace: 'dsh-cindy-host' });
  assert.equal(slots.registrations.length, 1);
  const options = slots.registrations[0].options;
  assert.equal(options.name, SLOT);
  // A list slot keys its entries by `id`, not by a keyed slot's `key`.
  assert.equal(options.key, undefined);
  assert.equal(options.id, 'dsh-cindy-host');
  assert.equal(options.order, moduleExports.__internals.SECTION_ORDER);
  assert.equal(options.order > 20, true, 'sits after agent-presets (order 20)');
  assert.equal(options.label(), moduleExports.__internals.TEXT.title);
  assert.equal(typeof slots.registrations[0].component, 'function');
});

test('0.2: resolves the same page through configForms.get(entryId)', () => {
  const scope = makeScope({ transportEnabled: true });
  const { captured, moduleExports, slots, injected, provided } = mountDeclared(scope, 'configForms');
  assert.deepEqual(provided, ['configForms']);
  assert.deepEqual(injected, ['configForms']);
  assert.deepEqual(captured.bound, { entryId: 'dsh-cindy-host' });
  assert.equal(slots.registrations.length, 1);
  assert.equal(slots.registrations[0].options.id, 'dsh-cindy-host', 'same section id on both generations');
  assert.equal(slots.registrations[0].options.order, moduleExports.__internals.SECTION_ORDER);
  const html = render(React.createElement(slots.registrations[0].component, null));
  assert.match(html, /role="switch"/);
  assert.match(html, /aria-checked="true"/, 'the switch mirrors the controller snapshot on 0.2 too');
});

test('a deployment with neither settings service still activates and simply shows no page', () => {
  const slots = makeSlots();
  const { moduleExports, injected, provided } = mount(makeScope({}), slots, 'none');
  slots.declare(SLOT);
  assert.deepEqual(provided, [], 'this deployment provides neither name');
  assert.deepEqual(injected, [], 'neither non-blocking inject may fire');
  assert.equal(slots.registrations.length, 0, 'without a settings controller the page must not register');
  // The point of the fix: activation needs `slots` alone, so nothing here may throw or
  // hang waiting for a service that will never arrive.
  assert.deepEqual(moduleExports.inject, ['slots']);
});

test('registers no plugin card, so the Plugins tab shows no duplicate', () => {
  const source = readFileSync(BUNDLE, 'utf8');
  assert.equal(source.includes('"settings.plugin.item"'), false);
});

test('renders the switch, the state, the device section and the host id', () => {
  const { slots } = mountDeclared(makeScope({ transportEnabled: true }));
  const html = render(React.createElement(slots.registrations[0].component, null));
  assert.match(html, /Cindy 手机连接/);
  assert.match(html, /role="switch"/);
  assert.match(html, /aria-checked="true"/, 'the switch mirrors the settings value');
  assert.match(html, /正在读取连接状态/);
  assert.doesNotMatch(html, /未连接|国内版|国际版/);
  assert.match(html, /账号设备/);
});

test('the switch renders off when the settings say so', () => {
  const { slots } = mountDeclared(makeScope({ transportEnabled: false, remoteControlEnabled: false }));
  const html = render(React.createElement(slots.registrations[0].component, null));
  assert.match(html, /aria-checked="false"/);
  assert.match(html, /手机连接已关闭/);
});

test('renders nothing operational when the namespace is unavailable', () => {
  const { slots } = mountDeclared(makeScope({}, { status: 'unavailable' }));
  const html = render(React.createElement(slots.registrations[0].component, null));
  assert.match(html, /命名空间不可用/);
  assert.doesNotMatch(html, /role="switch"/);
});

test('maps every connection state to its label and color', () => {
  const { moduleExports } = loadClientBundle();
  const { stateText, stateColor, resolveCardView } = moduleExports.__internals;
  assert.equal(stateText('disconnected'), '未连接');
  assert.equal(stateText('authenticating'), '登录中');
  // The state a lost connection sits in while it retries by itself: showing it as
  // `failed` is what made the owner of the phone think the Host was gone.
  assert.equal(stateText('connecting'), '正在重连');
  assert.equal(stateText('waiting'), '等待手机连接');
  assert.equal(stateText('connected'), '已连接');
  assert.equal(stateText('failed'), '连接失败');
  assert.equal(stateText('unknown-state', 'fallback'), 'fallback');
  assert.match(stateColor('connected'), /success/);
  assert.match(stateColor('failed'), /error/);
  assert.match(stateColor('connecting'), /warn/);
  assert.match(stateColor('waiting'), /warn/);
  assert.match(stateColor('disconnected'), /tertiary/);

  const view = resolveCardView(
    { state: 'failed', message: 'boom', devices: [{ deviceId: 'p1' }], login: { authenticated: true, required: false } },
    { status: 'ready', value: { transportEnabled: true }, writable: true },
  );
  assert.equal(view.stateLabel, '连接失败');
  assert.equal(view.message, 'boom');
  assert.equal(view.showReconnect, true);
  assert.equal(view.showLogin, false);
  assert.equal(view.devices.length, 1);
});

test('startup, restore and unavailable credentials do not prompt for another login', () => {
  const { resolveCardView } = loadClientBundle().moduleExports.__internals;
  const on = { status: 'ready', value: { remoteControlEnabled: true } };
  const off = { status: 'ready', value: {} };
  const login = { authenticated: false, required: false };
  for (const snapshot of [on, off]) {
    assert.equal(resolveCardView(null, snapshot).showLogin, false);
    for (const state of ['authenticating', 'failed', 'connecting']) {
      assert.equal(resolveCardView({ state, login }, snapshot).showLogin, false);
    }
  }
  const idle = { state: 'disconnected', login };
  assert.equal(resolveCardView(idle, on).showLogin, false);
  assert.equal(resolveCardView(idle, { status: 'loading' }).showLogin, false);
  assert.equal(resolveCardView(idle, off).showLogin, true, 'explicit offline sign-in remains possible');
});

test('a Host that needs a login shows the form instead of a reconnect', () => {
  const { moduleExports } = loadClientBundle();
  const { resolveCardView } = moduleExports.__internals;
  const view = resolveCardView(
    { state: 'disconnected', devices: [], login: { authenticated: false, required: true } },
    { status: 'ready', value: { transportEnabled: true }, writable: true },
  );
  assert.equal(view.showLogin, true);
  assert.equal(view.showReconnect, false);
});

test('renders region selection before loading provider-backed sign-in options', () => {
  const { moduleExports } = loadClientBundle();
  const { LoginForm } = moduleExports.__internals;
  const html = render(React.createElement(LoginForm, { flow: null, fields: { region: 'cn' }, error: '验证码错误' }));
  assert.match(html, /登录 Cindy/); assert.match(html, /国内版/); assert.match(html, /国际版/);
  assert.match(html, /账号区域/); assert.match(html, /验证码错误/);
  assert.doesNotMatch(html, /<select|加载登录方式/);
  const starts = [];
  const tree = LoginForm({ onStart: (...args) => starts.push(args) });
  for (const label of ['国内版', '国际版']) {
    findElement(tree, el => el.type === 'button' && el.props.children[0] === label).props.onClick();
  }
  assert.deepEqual(starts, [['cn', false], ['global', false]]);
  assert.match(render(React.createElement(LoginForm, { busy: true })), /正在加载登录方式/);
  assert.doesNotMatch(html, /Apple 登录/, 'providers must be discovered before showing methods');
});

test('renders backend-owned multi-account choices without browser tickets', () => {
  const { moduleExports } = loadClientBundle();
  const { LoginForm } = moduleExports.__internals;
  const html = render(React.createElement(LoginForm, { flow: { region: 'global', step: 'account-selection', accounts: [
    { id: 'p1', displayName: '个人账户' }, { id: 'o1', displayName: '公司账户', orgName: '公司' },
  ] } }));
  assert.match(html, /请选择要登录的账户/); assert.match(html, /个人账户/); assert.match(html, /公司账户/);
  assert.doesNotMatch(html, /loginTicket|bindTicket|accessToken/);
});

test('host locale selects login copy and sealed steps have no restart controls', () => {
  const { moduleExports } = loadClientBundle();
  let active = 'en-US', sync;
  moduleExports.apply({
    get: () => ({ getLocale: () => ({ active }), subscribe: listener => { sync = listener; } }),
    effect: callback => callback(), inject() {},
  });
  const draw = flow => render(React.createElement(moduleExports.__internals.LoginForm, { flow }));
  assert.match(draw(null), /Mainland China/);
  assert.match(draw({ step: 'verification-code', kind: 'email' }), /Change email/);
  for (const step of ['committing', 'completed']) assert.doesNotMatch(draw({ step }), /<button/);
  active = 'zh-CN'; sync();
  assert.match(draw(null), /国内版/);
});

test('renders each device with its name, platform and id', () => {
  const { moduleExports } = loadClientBundle();
  const { DeviceRow, platformText } = moduleExports.__internals;
  const html = render(
    React.createElement(DeviceRow, { device: { deviceId: 'dev-1234567890', name: 'Pixel 8', platform: 'android', online: true } }),
  );
  assert.match(html, /Pixel 8/);
  assert.match(html, /Android/);
  assert.match(html, /dev-1234567890/);
  assert.match(html, /在线/);

  const offline = render(
    React.createElement(DeviceRow, { device: { deviceId: 'dev-2', name: '', platform: null, online: false } }),
  );
  assert.match(offline, /dev-2/);
  assert.match(offline, /离线/);
  assert.match(offline, /未知平台/);

  assert.equal(platformText('ios'), 'iOS');
  assert.equal(platformText('darwin'), 'macOS');
  assert.equal(platformText('win32'), 'Windows');
  assert.equal(platformText('linux'), 'Linux');
  assert.equal(platformText('plan9'), 'plan9');
});

test('device deletion requires explicit confirmation and remains offline-only', () => {
  let confirming = false;
  const { moduleExports } = loadClientBundle({ react: { ...React, useState: () => [confirming, (next) => { confirming = next; }] } });
  const { DeviceRow } = moduleExports.__internals;
  const deleted = [];
  const device = { deviceId: 'old-phone', name: 'Phone', online: false };
  const draw = (extra = {}) => DeviceRow({ device, onDelete: (id) => deleted.push(id), ...extra });
  const buttons = (tree) => {
    if (!tree || typeof tree !== 'object') return [];
    return [...(tree.type === 'button' ? [tree] : []), ...React.Children.toArray(tree.props?.children).flatMap(buttons)];
  };
  buttons(draw())[0].props.onClick();
  assert.deepEqual(deleted, []);
  assert.equal(buttons(draw()).length, 2);
  buttons(draw())[1].props.onClick();
  assert.equal(confirming, false);
  buttons(draw())[0].props.onClick();
  buttons(draw())[0].props.onClick();
  assert.deepEqual(deleted, ['old-phone']);
  assert.equal(buttons(draw({ busy: true }))[0].props.disabled, true);
  assert.equal(buttons(draw({ device: { ...device, online: true } }))[0].props.disabled, true);
  assert.equal(buttons(draw({ device: { deviceId: 'unknown' } }))[0].props.disabled, true);
  assert.equal(buttons(draw({ onDelete: undefined })).length, 0);
});

test('the switch reports the flipped value, not the current one', () => {
  const toggles = [];
  const { moduleExports } = loadClientBundle();
  const Switch = moduleExports.__internals.Switch;
  const element = Switch({ checked: false, disabled: false, onChange: (next) => toggles.push(next), label: 'x' });
  element.props.onClick();
  assert.deepEqual(toggles, [true]);
});

test('the switch writes both settings spellings through the legacy bound scope', async () => {
  const scope = makeScope({ transportEnabled: false });
  const { moduleExports } = loadClientBundle();
  await moduleExports.__internals.writeSwitch(scope, true);
  assert.deepEqual(scope.written, [
    ['transportEnabled', true],
    ['remoteControlEnabled', true],
  ]);
  await moduleExports.__internals.writeSwitch(scope, false);
  assert.deepEqual(scope.written.slice(2), [
    ['transportEnabled', false],
    ['remoteControlEnabled', false],
  ]);
});

test('the switch atomically mutates both flags without calling set', async () => {
  const { writeSwitch } = loadClientBundle().moduleExports.__internals;
  const calls = [];
  const scope = {
    async mutate(ops) { assert.equal(this, scope); calls.push(ops); return true; },
    set() { assert.fail('atomic controllers must not use individual writes'); },
  };
  for (const next of [true, false]) {
    await writeSwitch(scope, next);
    assert.deepEqual(calls.at(-1), [
      { op: 'set', path: ['transportEnabled'], value: next },
      { op: 'set', path: ['remoteControlEnabled'], value: next },
    ]);
  }
  assert.equal(calls.length, 2);
});

test('atomic rejection and exceptions propagate without legacy fallback', async () => {
  const { writeSwitch } = loadClientBundle().moduleExports.__internals;
  const scope = { mutate: async () => false, set() { assert.fail('must not retry rejected atomic writes'); } };
  await assert.rejects(writeSwitch(scope, true), /Settings write rejected/);
  scope.mutate = async () => { throw new Error('offline'); };
  await assert.rejects(writeSwitch(scope, false), /offline/);
});

test('legacy writes reject false from either field and stop at rejection', async () => {
  const { writeSwitch } = loadClientBundle().moduleExports.__internals;
  for (const rejected of ['transportEnabled', 'remoteControlEnabled']) {
    const calls = [];
    const scope = { async set(field) { calls.push(field); return field !== rejected; } };
    await assert.rejects(writeSwitch(scope, false), /Settings write rejected/);
    assert.deepEqual(calls, rejected === 'transportEnabled' ? [rejected] : ['transportEnabled', rejected]);
  }
});

test('status reads reject HTTP, application, malformed and network failures', async () => {
  const valid = { state: 'waiting', login: { authenticated: true } };
  let response;
  const { readStatus } = loadClientBundle({ fetch: async (url, options) => {
    assert.equal(url, '/api/dsh-cindy-host/status');
    assert.equal(options.headers.accept, 'application/json');
    if (response instanceof Error) throw response;
    return response;
  } }).moduleExports.__internals;
  for (const [ok, body] of [
    [false, { ok: true, status: valid }],
    [true, { ok: false, status: valid }],
    [true, {}], [true, null], [true, { status: null }],
    [true, { status: {} }], [true, { status: [] }], [true, { status: 'disconnected' }],
  ]) {
    response = { ok, json: async () => body };
    await assert.rejects(readStatus());
  }
  response = { ok: true, json: async () => { throw new Error('invalid JSON'); } };
  await assert.rejects(readStatus(), /invalid JSON/);
  response = new Error('offline');
  await assert.rejects(readStatus(), /offline/);
  response = { ok: true, json: async () => ({ ok: true, status: valid }) };
  assert.equal(await readStatus(), valid);
});

test('login UI shows enabled regional providers, continuation steps and safe official links only', () => {
  const { LoginForm, safeLoginUrl } = loadClientBundle().moduleExports.__internals;
  for (const region of ['cn', 'global']) {
    const providers = { phone: region === 'cn', email: region === 'global', social: region === 'cn' ? ['apple', 'wechat'] : ['apple', 'google'] };
    const html = render(React.createElement(LoginForm, { flow: { region, step: 'identifier', providers }, fields: { kind: 'phone' } }));
    assert.match(html, /Apple 登录/); assert.match(html, /企业 SSO/);
    assert.doesNotMatch(html, /组织 ID/);
    const enterprise = render(React.createElement(LoginForm, { flow: { region, step: 'identifier', providers }, fields: { kind: 'org' } }));
    assert.match(enterprise, /企业 SSO 登录/); assert.match(enterprise, /组织 ID/);
    assert.doesNotMatch(enterprise, /autoComplete="(tel|email)"/i);
    assert.equal(html.includes('微信登录'), region === 'cn'); assert.equal(html.includes('Google'), region === 'global');
  }
  for (const [step, extra, expected] of [
    ['binding', { bindType: 'email' }, /绑定联系方式/],
    ['sso-verification', { targetMasked: 'p***@example.com' }, /额外验证/],
    ['region-confirmation', { targetRegion: 'global' }, /确认切换区域/],
    ['captcha', { challengeUrl: 'https://auth.cindy.app/captcha/turnstile' }, /无法自动读取/],
    ['browser', { authorizationUrl: 'https://auth.cindy.app/api/auth/social/apple/authorize' }, /noopener noreferrer/],
  ]) assert.match(render(React.createElement(LoginForm, { flow: { region: 'global', step, ...extra } })), expected);
  assert.equal(safeLoginUrl('javascript:alert(1)', 'global'), null);
  assert.equal(safeLoginUrl('https://auth.cindy.com.cn/x', 'global'), null);
  assert.equal(safeLoginUrl('https://user:secret@auth.cindy.app/x', 'global'), null);
  const unsafe = render(React.createElement(LoginForm, { flow: { region: 'cn', step: 'browser', authorizationUrl: 'https://auth.cindy.app/' } }));
  assert.doesNotMatch(unsafe, /href=/); assert.match(unsafe, /官方链接不可用/);
});

function authPanelHarness(fetch) {
  const hooks = []; let cursor = 0; const ticks = new Map(); let tickId = 0;
  const react = { ...React,
    useState(initial) { const i = cursor++; if (!(i in hooks)) hooks[i] = initial; return [hooks[i], value => { hooks[i] = typeof value === 'function' ? value(hooks[i]) : value; }]; },
    useRef(initial) { const i = cursor++; if (!(i in hooks)) hooks[i] = { current: initial }; return hooks[i]; },
    useEffect(callback, deps) { const i = cursor++; const old = hooks[i]; if (!old || deps.some((value, n) => value !== old.deps[n])) { old?.cleanup?.(); hooks[i] = { deps, pending: callback }; } },
  };
  const { AuthLoginPanel } = loadClientBundle({ react, fetch,
    setInterval: callback => { ticks.set(++tickId, callback); return tickId; }, clearInterval: id => ticks.delete(id),
  }).moduleExports.__internals;
  let completions = 0;
  const tree = () => { cursor = 0; const element = AuthLoginPanel({ onAuthenticated: () => { completions++; } });
    for (const hook of hooks) if (hook?.pending) { const run = hook.pending; hook.pending = null; hook.cleanup = run(); } return element; };
  return { tree, get completions() { return completions; }, unmount() { for (const hook of hooks) hook?.cleanup?.(); } };
}

test('login form submits only the chosen method and clears unrelated input', async () => {
  const calls = [];
  const h = authPanelHarness(async (_url, init) => {
    const body = JSON.parse(init.body); calls.push(body);
    return { json: async () => ({ ok: true, view: { attemptId: 'test', revision: calls.length, region: 'cn', step: 'identifier', providers: { phone: true, email: true } } }) };
  });
  const draw = () => { const el = h.tree(); return el.type(el.props); };
  const submit = () => findElement(draw(), el => el.type === 'form').props.onSubmit({ preventDefault() {} });
  try {
    await h.tree().props.onStart('cn', false);
    submit(); assert.equal(calls.length, 1);
    h.tree().props.onField('identifier', '12345');
    findElement(draw(), el => el.type === 'button' && el.props.children[1] === '邮箱').props.onClick();
    assert.equal(findElement(draw(), el => el.type === 'input').props.value, '');
    h.tree().props.onField('identifier', 'test@example.com');
    submit(); submit();
    assert.deepEqual(calls.slice(1), [{ action: 'discover_email', attemptId: 'test', revision: 1, identifier: 'test@example.com', kind: 'email' }]);
  } finally { h.unmount(); }
});

test('changing email stays in the same region and method without taking over another login', async () => {
  const calls = [];
  const h = authPanelHarness(async (_url, init) => {
    const body = JSON.parse(init.body); calls.push(body);
    const step = { start: 'identifier', personal_email: 'verification-code', cancel: 'cancelled' }[body.action];
    const view = { region: 'cn', attemptId: 'test', step, kind: 'email', revision: calls.length, providers: { phone: true, email: true } };
    return { json: async () => ({ ok: true, view }) };
  });
  try {
    await h.tree().props.onStart('cn', false);
    await h.tree().props.onAction('personal_email');
    const screen = h.tree();
    await findElement(screen.type(screen.props), el => el.type === 'button' && el.props.children === '更换邮箱').props.onClick();
    assert.equal(h.tree().props.fields.kind, 'email');
    assert.deepEqual(calls.slice(-2), [{ action: 'cancel', attemptId: 'test' }, { action: 'start', region: 'cn', takeover: false }]);
  } finally { h.unmount(); }
});

test('binding and SSO verification reveal the code field only after delivery; resend and cancel clear secrets', async () => {
  for (const [step, action] of [['binding', 'binding_request'], ['sso-verification', 'sso_request']]) {
    let revision = 0;
    const h = authPanelHarness(async (_url, init) => {
      const { action: command } = JSON.parse(init.body);
      const view = { region: 'global', attemptId: 'test', step: command === 'cancel' ? 'cancelled' : step, revision: ++revision, bindType: 'email' };
      return { json: async () => ({ ok: revision !== 2, view, code: revision === 2 ? 'REQUEST_TIMEOUT' : undefined }) };
    });
    try {
      await h.tree().props.onStart('global', false);
      const data = step === 'binding' ? { identifier: 'test@example.com' } : {};
      if (data.identifier) h.tree().props.onField('binding', data.identifier);
      await h.tree().props.onAction(action, data);
      assert.doesNotMatch(render(h.tree()), /<input[^>]*one-time-code|验证码已发送/);
      await h.tree().props.onAction(action, data);
      assert.match(render(h.tree()), /<input[^>]*one-time-code/); assert.match(render(h.tree()), /验证码已发送/);
      if (data.identifier) { assert.match(render(h.tree()), /验证并绑定/); assert.doesNotMatch(render(h.tree()), /test@example.com/); }
      h.tree().props.onField('code', '123456');
      await h.tree().props.onAction(action, data);
      assert.equal(h.tree().props.fields.code, '');
      assert.match(render(h.tree()), /验证码已重新发送/);
      await h.tree().props.onAction('cancel');
      assert.deepEqual(h.tree().props.fields, { region: 'global' });
      assert.match(render(h.tree()), /账号区域/);
    } finally { h.unmount(); }
  }
});

test('login UI ignores an old poll after cancel and never stores backend tickets', async () => {
  let finishRead; const delayed = new Promise(resolve => { finishRead = resolve; }); const calls = [];
  const view = (step, revision) => ({ attemptId: 'owned', revision, region: 'global', step, providers: { phone: false, email: true, social: ['apple'] } });
  const h = authPanelHarness(async (_url, init) => {
    const body = JSON.parse(init.body); calls.push(body);
    const result = body.action === 'read' ? await delayed : { ok: true, view: view(body.action === 'start' ? 'identifier' : body.action === 'cancel' ? 'cancelled' : 'browser', calls.length) };
    return { ok: true, json: async () => result };
  });
  try {
    await h.tree().props.onStart('global', false);
    await h.tree().props.onAction('start_browser', { kind: 'social', providerOrConnectionId: 'apple' });
    const poll = h.tree().props.onAction('read');
    await h.tree().props.onAction('cancel'); finishRead({ ok: true, view: view('completed', 100) }); await poll;
    assert.equal(h.tree().props.flow.step, 'cancelled'); assert.equal(h.completions, 0);
    assert.doesNotMatch(JSON.stringify(calls), /loginTicket|bindTicket|accessToken|codeVerifier/);
  } finally { h.unmount(); }
});

/** Run page hooks without a DOM so effects, handlers and subsequent renders are exercised. */
function pageHarness(scope, fetch) {
  const states = [];
  let cursor = 0;
  let effect;
  let tick;
  const react = {
    ...React,
    useState(initial) {
      const index = cursor++;
      if (!(index in states)) states[index] = initial;
      return [states[index], (value) => { states[index] = typeof value === 'function' ? value(states[index]) : value; }];
    },
    useRef(initial) { const index = cursor++; if (!(index in states)) states[index] = { current: initial }; return states[index]; },
    useCallback: (callback) => callback,
    useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
    useEffect: (callback) => { effect = callback; },
  };
  const { createCindySettingsPage } = loadClientBundle({
    react, fetch,
    setInterval: (callback) => { tick = callback; return 1; },
    clearInterval() {},
  }).moduleExports.__internals;
  const Page = createCindySettingsPage(scope);
  const tree = () => { cursor = 0; return Page(); };
  tree();
  return {
    tree,
    html: () => render(tree()),
    async start() {
      const cleanup = effect();
      await new Promise((resolve) => setImmediate(resolve));
      return cleanup;
    },
    poll: () => tick(),
  };
}

function findElement(element, predicate) {
  if (!React.isValidElement(element)) return undefined;
  if (predicate(element)) return element;
  for (const child of React.Children.toArray(element.props.children)) {
    const match = findElement(child, predicate);
    if (match) return match;
  }
}

test('removed-device card offers explicit rejoin, hides reconnect and blocks duplicate submissions', async () => {
  let requests = 0, finish;
  const status = { state: 'failed', login: { authenticated: true }, deviceRecovery: { required: true, rejoining: false } };
  const scope = makeScope({ transportEnabled: true });
  const page = pageHarness(scope, async (url, init) => {
    if (url.endsWith('/status')) return { ok: true, json: async () => ({ ok: true, status }) };
    assert.equal(url, '/api/dsh-cindy-host/rejoin'); assert.equal(init.body, '{}'); requests++;
    await new Promise(resolve => { finish = resolve; });
    return { ok: false, json: async () => ({ ok: false, message: '服务不支持重新加入' }) };
  });
  const cleanup = await page.start();
  try {
    assert.match(page.html(), /重新加入此设备/); assert.doesNotMatch(page.html(), />重新连接</);
    const button = findElement(page.tree(), node => node.type === 'button' && node.props.children === '重新加入此设备');
    const first = button.props.onClick(); await button.props.onClick(); assert.equal(requests, 1);
    finish(); await first; assert.match(page.html(), /服务不支持重新加入/);
    scope.getSnapshot().value.transportEnabled = false;
    assert.equal(findElement(page.tree(), node => node.type === 'button' && node.props.children === '重新加入此设备').props.disabled, true);
    assert.match(page.html(), /请先打开连接开关/);
  } finally { cleanup(); }
});

test('poll failures show an error rather than disconnected, and recover on a valid poll', async () => {
  let body = { ok: false };
  const page = pageHarness(makeScope({ transportEnabled: true }), async () => ({ ok: true, json: async () => body }));
  const cleanup = await page.start();
  try {
    assert.match(page.html(), /读取 Host 状态失败/);
    assert.doesNotMatch(page.html(), /未连接/);
    body = { ok: true, status: { state: 'connected' } };
    await page.poll();
    assert.doesNotMatch(page.html(), /读取 Host 状态失败/);
    assert.match(page.html(), />已连接</);
    body = {};
    await page.poll();
    assert.match(page.html(), /读取 Host 状态失败/);
    assert.doesNotMatch(page.html(), />已连接<|未连接/);
  } finally { cleanup(); }
});

test('the page surfaces a rejected atomic switch write', async () => {
  const scope = makeScope({ transportEnabled: false });
  scope.mutate = async () => false;
  const page = pageHarness(scope, async () => { throw new Error('unused'); });
  const toggle = findElement(page.tree(), (element) => element.type.name === 'Switch');
  toggle.props.onChange(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(page.html(), /写入设置失败/);
  assert.match(page.html(), /aria-checked="false"/);
  assert.deepEqual(scope.written, []);
});

test('connected and waiting accounts show only masked identifiers and a working logout', async () => {
  for (const [state, identifier, masked] of [
    ['connected', 'person@example.com', 'p***@example.com'],
    ['waiting', '+8613812345678', '***5678'],
    ['failed', null, null],
  ]) {
    const calls = [];
    const page = pageHarness(makeScope({ transportEnabled: true }), async (url, options) => {
      calls.push([url, options]);
      return { ok: true, json: async () => ({ ok: true, status: { state, login: { authenticated: true, identifier } } }) };
    });
    const cleanup = await page.start();
    try {
      const html = page.html();
      assert.match(html, /已登录 Cindy/);
      assert.equal((html.match(/退出登录/g) ?? []).length, 1);
      if (identifier) {
        assert.equal(html.includes(identifier), false);
        assert.equal(html.includes(masked), true);
      }
      const logout = findElement(page.tree(), (element) => element.type === 'button' && element.props.children === '退出登录');
      await logout.props.onClick();
      assert.equal(calls.at(-1)[0], '/api/dsh-cindy-host/logout');
      assert.equal(calls.at(-1)[1].method, 'POST');
    } finally { cleanup(); }
  }
});

test('host name editor is available offline and writes only the trimmed name setting', async () => {
  const scope = makeScope({ transportEnabled: false, deviceName: '原主机' });
  const { slots, moduleExports } = mountDeclared(scope);
  const html = render(React.createElement(slots.registrations[0].component));
  assert.match(html, /主机名称/);
  assert.match(html, /value="原主机"/);
  assert.match(html, /maxLength="64"/);
  assert.match(html, /保存名称/);
  await moduleExports.__internals.writeHostName(scope, '  工作站 🖥  ');
  assert.deepEqual(scope.written, [['deviceName', '工作站 🖥']]);
  for (const invalid of ['', '  ', 'a'.repeat(65), 'a\nb', 'a\tb']) {
    await assert.rejects(() => moduleExports.__internals.writeHostName(scope, invalid));
  }
  assert.equal(scope.written.length, 1);
  const failing = makeScope({}, { writable: true });
  failing.set = async () => { throw new Error('disk'); };
  await assert.rejects(() => moduleExports.__internals.writeHostName(failing, 'new'), /disk/);
});

test('name form preserves drafts across polls, prevents duplicate saves, and retains failed edits', async () => {
  const states = [];
  const refs = [];
  let cursor = 0;
  let refCursor = 0;
  const { moduleExports } = loadClientBundle({ react: { ...React,
    useState(initial) {
      const index = cursor++;
      if (!(index in states)) states[index] = initial;
      return [states[index], value => { states[index] = value; }];
    },
    useRef(initial) {
      const index = refCursor++;
      return refs[index] ??= { current: initial };
    },
  } });
  let value = '原主机';
  const scope = makeScope({});
  let reject;
  scope.set = (field, next) => {
    scope.written.push([field, next]);
    return new Promise((resolve, fail) => { reject = fail; });
  };
  const draw = () => {
    cursor = 0; refCursor = 0;
    return moduleExports.__internals.HostNameForm({ scope, value, writable: true });
  };
  const input = tree => tree.props.children[0].props.children[1];
  input(draw()).props.onChange({ target: { value: ' 新主机 ' } });
  assert.equal(input(draw()).props.value, ' 新主机 ');
  value = '来自另一个窗口的名称';
  assert.equal(input(draw()).props.value, ' 新主机 ', 'snapshots cannot erase an unsaved draft');
  const form = draw();
  const saving = form.props.onSubmit({ preventDefault() {} });
  await form.props.onSubmit({ preventDefault() {} });
  assert.equal(scope.written.length, 1, 'rapid double submit must not duplicate writes');
  assert.equal(input(draw()).props.disabled, true);
  reject(new Error('disk'));
  await saving;
  assert.equal(input(draw()).props.value, ' 新主机 ');
  assert.match(render(draw()), /保存失败/);
  assert.doesNotMatch(render(draw()), /主机名称已保存到本机/);
  scope.set = async (field, next) => { value = next; scope.written.push([field, next]); };
  await draw().props.onSubmit({ preventDefault() {} });
  assert.equal(input(draw()).props.value, '新主机');
  assert.match(render(draw()), /主机名称已保存到本机/);
});

test('name editor disables writes in read-only scopes and distinguishes failed cloud sync', () => {
  const { moduleExports } = loadClientBundle();
  const { HostNameForm } = moduleExports.__internals;
  const html = render(React.createElement(HostNameForm, {
    scope: makeScope({}), value: '主机', writable: false, sync: { state: 'failed', name: '主机' },
  }));
  assert.match(html, /<input[^>]*disabled/);
  assert.match(html, /<button[^>]*disabled/);
  assert.match(html, /本机名称已保存，但 Cindy 同步失败/);
  const pending = render(React.createElement(HostNameForm, {
    scope: makeScope({}), value: '主机', writable: true, sync: { state: 'pending', name: '主机' },
  }));
  assert.match(pending, /连接 Cindy 后会同步名称/);
});


test('host-name writes treat DSH 0.2 false as rejection', async () => {
  const { writeHostName } = loadClientBundle().moduleExports.__internals;
  await assert.rejects(() => writeHostName({ set: async () => false }, 'new name'));
});

test('host meta labels the Cindy handshake identity and shows the plugin release', async () => {
  const status = {
    state: 'connected',
    login: { authenticated: true },
    pluginVersion: '0.1.49',
    host: { deviceId: 'host-device', deviceName: 'DSH Host', appVersion: '0.1.82' },
  };
  const page = pageHarness(makeScope({ transportEnabled: true }), async () => ({ ok: true, json: async () => ({ ok: true, status }) }));
  const cleanup = await page.start();
  try {
    const html = page.html();
    assert.match(html, /Cindy 握手身份 0\.1\.82/);
    assert.match(html, /插件版本 0\.1\.49/);
    assert.doesNotMatch(html, /· Cindy 0\.1\.82/);
  } finally { cleanup(); }
});
