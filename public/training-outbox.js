/* Shared by the dashboard and its service worker. Only explicit training edits enter this queue. */
(() => {
  const tag = 'gps-training-selections';
  let database;
  function open() {
    if (!database) database = new Promise((resolve, reject) => {
      const request = indexedDB.open(tag, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('edits', {keyPath:'key'});
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => { database = undefined; reject(request.error); };
    });
    return database;
  }

  async function transaction(mode, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('edits', mode);
      const result = action(tx.objectStore('edits'));
      tx.oncomplete = () => resolve(result?.result);
      tx.onabort = () => reject(tx.error || new Error('Zapis nije spremljen.'));
    });
  }

  const entries = () => transaction('readonly', store => store.getAll());
  async function pending(day) {
    const edits = (await entries()).filter(edit => edit.day === day);
    return Object.assign({}, ...edits.map(edit => edit.patch));
  }
  async function save(day, patch) {
    const field = patch.intent !== undefined ? 'intent' : 'feeling';
    const token = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    await transaction('readwrite', store => store.put({key:day+'/'+field, day, token, patch}));
    // The device can have Wi-Fi while the dashboard is unreachable. Schedule every
    // committed edit before reporting success, even if a foreground send has started.
    if (navigator.onLine) void wake();
    return registerSync();
  }

  async function deliver() {
    const byDay = new Map();
    for (const edit of await entries()) {
      if (!byDay.has(edit.day)) byDay.set(edit.day, []);
      byDay.get(edit.day).push(edit);
    }
    for (const [day, edits] of byDay) {
      const patch = Object.assign({}, ...edits.map(edit => edit.patch));
      const response = await fetch('/api/analytics/training-selection/'+day, {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(patch),
        signal:AbortSignal.timeout(15000)
      });
      if (!response.ok || !(await response.json()).ok) throw new Error('Spremanje nije potvrđeno.');
      await transaction('readwrite', store => {
        for (const edit of edits) {
          const current = store.get(edit.key);
          current.onsuccess = () => {
            if (current.result?.token === edit.token) store.delete(edit.key);
          };
        }
      });
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(tag,{detail:day}));
      else for (const client of await self.clients.matchAll({type:'window',includeUncontrolled:true}))
        client.postMessage({type:tag,day});
    }
  }

  // Serialize delivery across tabs and the background worker.
  const flush = () => navigator.locks ? navigator.locks.request(tag, deliver) : deliver();
  let timer, delay = 1000, running = false, again = false;
  async function registerSync() {
    try {
      if (!('SyncManager' in self) || !navigator.serviceWorker) return false;
      const workers = navigator.serviceWorker;
      const registration = await workers.getRegistration() ?? await workers.register('/service-worker.js');
      // The standalone offline form can be the first page to install the worker.
      if (!registration.active && !await Promise.race([
        workers.ready,
        new Promise(resolve => setTimeout(() => resolve(false), 5000))
      ])) return false;
      await registration.sync.register(tag);
      return true;
    } catch { return false; }
  }
  async function wake() {
    clearTimeout(timer);
    if (running) { again = true; return; }
    running = true;
    try {
      if (!(await entries()).length) return;
      if (!navigator.onLine) throw new Error('Offline');
      await flush();
      delay = 1000;
    } catch {
      void registerSync();
      if (navigator.onLine) {
        timer = setTimeout(wake, delay);
        delay = Math.min(delay*2, 60000);
      }
    } finally {
      running = false;
      if (again) { again = false; void wake(); }
    }
  }

  self.trainingOutbox = {tag, pending, save, flush, wake};
  if (typeof window !== 'undefined') {
    window.addEventListener('online', wake);
    window.addEventListener('pageshow', wake);
    document.addEventListener('visibilitychange', async () => {
      if (!document.hidden) void wake();
      else if ((await entries().catch(()=>[])).length) void registerSync();
    });
    navigator.serviceWorker?.addEventListener('message', e => {
      if (e.data?.type === tag) window.dispatchEvent(new CustomEvent(tag,{detail:e.data.day}));
    });
  }
})();
