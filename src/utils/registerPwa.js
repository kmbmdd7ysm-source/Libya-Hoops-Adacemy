const listeners = new Set();
let registration = null,
  deferredPrompt = null;
let registering = false;
let listening = false;
const controllerChanged = () => emit('controller-changed');
export const onPwaEvent = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const emit = (type, detail = {}) => listeners.forEach((fn) => fn({ type, ...detail }));

function listenForInstall() {
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    emit('install-available');
  });
  addEventListener('appinstalled', () => {
    deferredPrompt = null;
    emit('installed');
  });
  listening = true;
}

async function registerWorker() {
  try {
    // The serviceWorker property itself can throw if storage is restricted.
    const workers = navigator.serviceWorker;
    if (!workers?.register) return;
    registering = true;
    if (!listening) listenForInstall();
    const reg = await workers.register('/sw.js', { scope: '/' });
    registration = reg;
    const observed = new WeakSet();
    const watchInstalling = () => {
      const worker = reg.installing;
      if (!worker || observed.has(worker)) return;
      observed.add(worker);
      worker.addEventListener('statechange', () => {
        // register() resolves before the install cache is populated. An
        // unsuccessful first install must be eligible on the next reconnect.
        if (worker.state === 'redundant' && !reg.active && registration === reg) {
          reg.removeEventListener('updatefound', watchInstalling);
          registration = null;
        }
        if (worker.state === 'installed' && workers.controller)
          emit('update-ready', { registration: reg });
      });
    };
    reg.addEventListener('updatefound', watchInstalling);
    // updatefound can fire before register() resolves.
    watchInstalling();
    workers.addEventListener('controllerchange', controllerChanged);
    if (reg.waiting) emit('update-ready', { registration: reg });
  } catch (error) {
    console.warn('PWA registration failed', error);
  } finally {
    registering = false;
  }
}

export function registerPwa() {
  if (import.meta.env.DEV || registering || registration) return;
  void registerWorker();
}

export async function promptInstall() {
  const current = deferredPrompt;
  if (!current) return false;
  // One browser event grants a single prompt. A later event has its own lifetime.
  deferredPrompt = null;
  try {
    await current.prompt();
    const { outcome } = await current.userChoice;
    return outcome === 'accepted';
  } catch {
    return false;
  }
}
export function applyPwaUpdate() {
  const w = registration?.waiting;
  if (w) w.postMessage({ type: 'SKIP_WAITING' });
}
export const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches ||
  /** @type {Navigator & {standalone?: boolean}} */ (navigator).standalone === true;
