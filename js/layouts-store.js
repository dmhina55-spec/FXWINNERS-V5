/* ==========================================================================
   FXWINNERS v3.1 — Modular Saved Chart Layouts Store (IndexedDB)
   - Shared persistence engine for BOTH Live Chart and Pro Chart.
   - NO Supabase auth required, NO Pine Script dependency, NO paid cloud.
   - Persists real JSON chart state & drawing coordinates (NOT screenshots).
   - Modular sync adapter hook for optional future Supabase synchronization.
   ========================================================================== */

(function (global) {
  const DB_NAME = 'fxw_layouts_db';
  const DB_VERSION = 1;
  const STORE_NAME = 'layouts';

  let syncAdapter = null; // Optional future cloud sync adapter: { save, remove, list }

  const openDB = () =>
    new Promise((resolve, reject) => {
      if (!global.indexedDB) {
        reject(new Error('IndexedDB is not supported in this browser.'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (evt) => {
        const db = evt.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
          store.createIndex('symbol', 'symbol', { unique: false });
          store.createIndex('scope', 'scope', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed to open layouts database.'));
    });

  let dbPromise = null;
  function getDB() {
    if (!dbPromise) dbPromise = openDB();
    return dbPromise;
  }

  function makeId() {
    return 'ly_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function cloneSafe(val) {
    try { return JSON.parse(JSON.stringify(val)); } catch (e) { return null; }
  }

  function normalizeLayout(raw) {
    const now = Date.now();
    return {
      id: raw.id || makeId(),
      name: String(raw.name || 'Untitled Layout').trim().slice(0, 80) || 'Untitled Layout',
      scope: raw.scope === 'live' ? 'live' : raw.scope === 'pro' ? 'pro' : 'shared',
      symbol: String(raw.symbol || 'EURUSD'),
      timeframe: String(raw.timeframe || 'M15'),
      source: String(raw.source || 'deriv'),
      visibleRange: cloneSafe(raw.visibleRange) || null, // { from, to }
      candleSettings: cloneSafe(raw.candleSettings) || {
        upColor: '#22d3a6',
        downColor: '#ff5450',
        wickUpColor: '#22d3a6',
        wickDownColor: '#ff5450',
        gridVisible: true,
      },
      // Actual drawing objects & coordinates keyed by symbol
      drawings: cloneSafe(raw.drawings) || {},
      // Multi-pane terminal configuration (Pro Chart)
      layoutCount: Number(raw.layoutCount) || 1,
      panes: cloneSafe(raw.panes) || [],
      // Favourite tools & toolbar preferences
      favTool: Array.isArray(raw.favTool) ? raw.favTool.slice() : [],
      favTF: Array.isArray(raw.favTF) ? raw.favTF.slice() : [],
      toolbarPrefs: cloneSafe(raw.toolbarPrefs) || {
        magnet: false,
        stayDraw: false,
        hideDraw: false,
        lockDraw: false,
      },
      sync: Boolean(raw.sync),
      replay: cloneSafe(raw.replay) || null,
      notes: String(raw.notes || '').slice(0, 500),
      createdAt: raw.createdAt || now,
      updatedAt: now,
      version: 1,
    };
  }

  async function withStore(mode, fn) {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const store = tx.objectStore(STORE_NAME);
      let req;
      try {
        req = fn(store);
      } catch (err) {
        reject(err);
        return;
      }
      tx.oncomplete = () => resolve(req && 'result' in req ? req.result : true);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed.'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted.'));
    });
  }

  async function list() {
    const rows = await withStore('readonly', (s) => s.getAll());
    return (Array.isArray(rows) ? rows : []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  async function get(id) {
    if (!id) return null;
    return withStore('readonly', (s) => s.get(id));
  }

  async function save(input) {
    const record = normalizeLayout(input);
    await withStore('readwrite', (s) => s.put(record));
    if (syncAdapter && typeof syncAdapter.save === 'function') {
      Promise.resolve(syncAdapter.save(record)).catch(() => {});
    }
    return record;
  }

  async function update(id, patch) {
    const existing = await get(id);
    if (!existing) throw new Error('Layout not found.');
    const merged = normalizeLayout(Object.assign({}, existing, patch, { id: existing.id, createdAt: existing.createdAt }));
    await withStore('readwrite', (s) => s.put(merged));
    if (syncAdapter && typeof syncAdapter.save === 'function') {
      Promise.resolve(syncAdapter.save(merged)).catch(() => {});
    }
    return merged;
  }

  async function rename(id, newName) {
    const cleaned = String(newName || '').trim();
    if (!cleaned) throw new Error('Layout name cannot be empty.');
    return update(id, { name: cleaned });
  }

  async function duplicate(id) {
    const existing = await get(id);
    if (!existing) throw new Error('Layout not found.');
    const copy = normalizeLayout(
      Object.assign({}, existing, {
        id: makeId(),
        name: `${existing.name} (Copy)`,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      })
    );
    await withStore('readwrite', (s) => s.put(copy));
    if (syncAdapter && typeof syncAdapter.save === 'function') {
      Promise.resolve(syncAdapter.save(copy)).catch(() => {});
    }
    return copy;
  }

  async function remove(id) {
    if (!id) return false;
    await withStore('readwrite', (s) => s.delete(id));
    if (syncAdapter && typeof syncAdapter.remove === 'function') {
      Promise.resolve(syncAdapter.remove(id)).catch(() => {});
    }
    return true;
  }

  async function exportAllJSON() {
    const items = await list();
    return JSON.stringify({ app: 'FXWINNERS', schema: 'layouts-v1', exportedAt: new Date().toISOString(), layouts: items }, null, 2);
  }

  async function importJSON(rawText) {
    const parsed = JSON.parse(rawText);
    const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed.layouts) ? parsed.layouts : [];
    let count = 0;
    for (const item of items) {
      await save(Object.assign({}, item, { id: makeId() }));
      count++;
    }
    return count;
  }

  function registerSyncAdapter(adapter) {
    syncAdapter = adapter || null;
  }

  function countDrawings(layout) {
    if (!layout || !layout.drawings || typeof layout.drawings !== 'object') return 0;
    return Object.values(layout.drawings).reduce((sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0), 0);
  }

  global.FXWLayouts = {
    DB_NAME,
    STORE_NAME,
    list,
    get,
    save,
    update,
    rename,
    duplicate,
    remove,
    exportAllJSON,
    importJSON,
    registerSyncAdapter,
    countDrawings,
  };
})(window);
