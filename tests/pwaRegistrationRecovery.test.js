import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const events = new Map();
const listen = vi.fn((type, handler) => events.set(type, handler));
const reg = { waiting: null, installing: null, addEventListener: vi.fn() };
let sw;
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('DEV', false);
  sw = { register: vi.fn().mockResolvedValue(reg), controller: {}, addEventListener: vi.fn() };
  vi.stubGlobal('navigator', { serviceWorker: sw });
  vi.stubGlobal('addEventListener', listen);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  events.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
it('lets remaining startup tasks run if browser policy denies ServiceWorker access', async () => {
  const mod = await import('../src/utils/registerPwa.js');
  vi.stubGlobal('navigator', {
    get serviceWorker() {
      throw new DOMException('Blocked', 'SecurityError');
    },
  });
  expect(() => mod.registerPwa()).not.toThrow();
  vi.stubGlobal('navigator', { serviceWorker: undefined });
  expect(() => mod.registerPwa()).not.toThrow();
  expect(listen).not.toHaveBeenCalled();
});
it('recovers after failed registration without duplicating update or install listeners', async () => {
  const mod = await import('../src/utils/registerPwa.js');
  sw.register.mockRejectedValueOnce(new Error('storage unavailable'));
  mod.registerPwa();
  mod.registerPwa();
  await vi.waitFor(() => expect(console.warn).toHaveBeenCalledOnce());
  mod.registerPwa();
  await vi.waitFor(() => expect(sw.addEventListener).toHaveBeenCalledOnce());
  mod.registerPwa();
  expect(sw.register).toHaveBeenCalledTimes(2);
  expect(listen).toHaveBeenCalledTimes(2);
});
it('observes the worker already installing when registration resolves exactly once', async () => {
  const mod = await import('../src/utils/registerPwa.js');
  const listeners = {};
  const worker = {
    state: 'installing',
    addEventListener: vi.fn((event, fn) => {
      listeners[event] = fn;
    }),
  };
  const registration = {
    ...reg,
    installing: worker,
    addEventListener: vi.fn((event, fn) => {
      listeners[event] = fn;
    }),
  };
  sw.register.mockResolvedValueOnce(registration);
  const status = vi.fn();
  mod.onPwaEvent(status);
  mod.registerPwa();
  await vi.waitFor(() => expect(sw.addEventListener).toHaveBeenCalledOnce());
  expect(worker.addEventListener).toHaveBeenCalledOnce();
  listeners.updatefound();
  listeners.statechange();
  expect(status).not.toHaveBeenCalled();
  registration.installing = null;
  listeners.updatefound();
  worker.state = 'installed';
  listeners.statechange();
  expect(status).toHaveBeenCalledOnce();
  expect(status).toHaveBeenCalledWith({ type: 'update-ready', registration });
  expect(worker.addEventListener).toHaveBeenCalledOnce();
});
it('claims a one-shot prompt before awaiting it and preserves a later prompt', async () => {
  const mod = await import('../src/utils/registerPwa.js');
  mod.registerPwa();
  const pending = Promise.withResolvers();
  const prompt = vi.fn().mockResolvedValue(undefined);
  const next = vi.fn().mockResolvedValue(undefined);
  events.get('beforeinstallprompt')({
    preventDefault: vi.fn(),
    prompt,
    userChoice: pending.promise,
  });
  const first = mod.promptInstall();
  const duplicate = mod.promptInstall();
  await Promise.resolve();
  events.get('beforeinstallprompt')({
    preventDefault: vi.fn(),
    prompt: next,
    userChoice: Promise.resolve({ outcome: 'accepted' }),
  });
  pending.resolve({ outcome: 'accepted' });
  expect(await first).toBe(true);
  expect(await duplicate).toBe(false);
  expect(prompt).toHaveBeenCalledOnce();
  expect(await mod.promptInstall()).toBe(true);
  expect(next).toHaveBeenCalledOnce();
});
it.each([false, true])(
  'retries failed installation only without an active worker (active %s)',
  async (active) => {
    const mod = await import('../src/utils/registerPwa.js');
    const worker = { state: 'installing', addEventListener: vi.fn() };
    const first = {
      ...reg,
      active: active ? {} : null,
      installing: worker,
      removeEventListener: vi.fn(),
    };
    sw.register.mockResolvedValueOnce(first);
    mod.registerPwa();
    await vi.waitFor(() => expect(worker.addEventListener).toHaveBeenCalledOnce());
    const stateChange = worker.addEventListener.mock.calls[0][1];
    worker.state = 'redundant';
    stateChange();
    stateChange();
    mod.registerPwa();
    expect(sw.register).toHaveBeenCalledTimes(active ? 1 : 2);
    expect(first.removeEventListener).toHaveBeenCalledTimes(active ? 0 : 1);
  },
);
it('retires a prompt rejected by the browser without throwing to the caller', async () => {
  const mod = await import('../src/utils/registerPwa.js');
  mod.registerPwa();
  const prompt = vi.fn().mockRejectedValue(new Error('unavailable'));
  events.get('beforeinstallprompt')({ preventDefault: vi.fn(), prompt });
  await expect(mod.promptInstall()).resolves.toBe(false);
  await expect(mod.promptInstall()).resolves.toBe(false);
  expect(prompt).toHaveBeenCalledOnce();
});
