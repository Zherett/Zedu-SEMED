// ============================================================================
// Camada Offline-First com IndexedDB (Isolamento por Usuário + Fila + Cache)
// ============================================================================

const DB_NAME = 'semed_omr_offline_v1';
const DB_VERSION = 1;

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('catalogs')) {
        db.createObjectStore('catalogs', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('sync_queue')) {
        const store = db.createObjectStore('sync_queue', { keyPath: 'client_id' });
        store.createIndex('registro_id', 'registro_id', { unique: false });
        store.createIndex('status', 'status', { unique: false });
      }
      if (!db.objectStoreNames.contains('local_results')) {
        db.createObjectStore('local_results', { keyPath: 'registro_id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function txRun(storeName, mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error || req?.error);
  }));
}

export async function cacheSet(key, value) {
  return txRun('catalogs', 'readwrite', (s) => s.put({ key, value, updated_at: new Date().toISOString() }));
}

export async function cacheGet(key) {
  const row = await txRun('catalogs', 'readonly', (s) => s.get(key));
  return row ? row.value : null;
}

export async function enqueueOfflineResult(itemPayload, meta = {}, owner = {}) {
  const ownerUid = String(owner.usuario_id || '');
  const ownerEscola = String(owner.escola_id || '');
  const registroId = `${itemPayload.prova_id}__${itemPayload.aluno_id}`;
  const localKey = `${ownerUid}__${registroId}`;

  // Atualiza entrada pendente existente do MESMO usuário para o mesmo aluno/prova
  const all = await listSyncQueue(ownerUid);
  const existing = all.find((q) => q.registro_id === registroId && q.status !== 'CONFLICT_APPROVED');
  const clientId = existing ? existing.client_id : `OFF_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const entry = {
    client_id: clientId,
    registro_id: registroId,
    local_key: localKey,
    owner_usuario_id: ownerUid,
    owner_escola_id: ownerEscola,
    payload: { ...itemPayload, client_id: clientId },
    meta,
    status: 'PENDING',
    last_error: '',
    created_at: existing ? existing.created_at : new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  await txRun('sync_queue', 'readwrite', (s) => s.put(entry));
  await saveLocalResult({
    registro_id: localKey,
    raw_registro_id: registroId,
    owner_usuario_id: ownerUid,
    prova_id: itemPayload.prova_id,
    aluno_id: itemPayload.aluno_id,
    turma_id: meta.turma_id || '',
    escola_id: meta.escola_id || '',
    situacao_prova: itemPayload.situacao_prova,
    origem_correcao: itemPayload.origem_correcao,
    respostas_lidas_json: JSON.stringify(itemPayload.respostas || []),
    nota: meta.nota ?? '',
    aproveitamento_pct: meta.aproveitamento_pct ?? '',
    status_validacao: 'OFFLINE_PENDENTE',
    enviado_em: entry.updated_at
  });

  return entry;
}

export async function listSyncQueue(ownerUid = '') {
  const rows = await txRun('sync_queue', 'readonly', (s) => s.getAll());
  const filtered = ownerUid
    ? (rows || []).filter((r) => !r.owner_usuario_id || String(r.owner_usuario_id) === String(ownerUid))
    : (rows || []);
  return filtered.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
}

export async function countOtherUsersQueue(ownerUid) {
  const rows = await txRun('sync_queue', 'readonly', (s) => s.getAll());
  return (rows || []).filter((r) => r.owner_usuario_id && String(r.owner_usuario_id) !== String(ownerUid)).length;
}

export async function updateSyncQueueItem(entry) {
  return txRun('sync_queue', 'readwrite', (s) => s.put(entry));
}

export async function removeSyncQueueItem(clientId, localKeyOrRegistroId = '') {
  await txRun('sync_queue', 'readwrite', (s) => s.delete(clientId));
  if (localKeyOrRegistroId) {
    await removeLocalResult(localKeyOrRegistroId);
  }
}

/**
 * Remove itens pendentes da sync_queue para um registro_id específico do mesmo usuário
 * (usado quando o usuário reenvia a correção online antes da fila offline rodar, evitando sobrescrita reversa).
 */
export async function removeSyncQueueByRegistro(registroId, ownerUid = '') {
  const queue = await listSyncQueue(ownerUid);
  const matches = queue.filter((q) => String(q.registro_id) === String(registroId));
  for (const m of matches) {
    await txRun('sync_queue', 'readwrite', (s) => s.delete(m.client_id));
  }
  return matches.length;
}

export async function saveLocalResult(record, ownerUid = '') {
  const key = ownerUid && !String(record.registro_id).startsWith(`${ownerUid}__`)
    ? `${ownerUid}__${record.registro_id}`
    : record.registro_id;
  const toSave = {
    ...record,
    raw_registro_id: record.raw_registro_id || record.registro_id,
    owner_usuario_id: record.owner_usuario_id || ownerUid || '',
    registro_id: key
  };
  return txRun('local_results', 'readwrite', (s) => s.put(toSave));
}

export async function removeLocalResult(key) {
  return txRun('local_results', 'readwrite', (s) => s.delete(key));
}

export async function listLocalResultsByProvaTurma(provaId, turmaId, ownerUid = '') {
  const all = await txRun('local_results', 'readonly', (s) => s.getAll());
  return (all || []).filter((r) => {
    if (ownerUid && r.owner_usuario_id && String(r.owner_usuario_id) !== String(ownerUid)) return false;
    return String(r.prova_id) === String(provaId) && String(r.turma_id) === String(turmaId);
  });
}

export async function clearOfflineDataForUser(ownerUid) {
  const db = await openDb();
  const clearMatching = (storeName, predicate) => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.openCursor();
    req.onsuccess = (ev) => {
      const cursor = ev.target.result;
      if (!cursor) return;
      if (predicate(cursor.key, cursor.value)) {
        cursor.delete();
      }
      cursor.continue();
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  const prefix = `USR_${ownerUid}_`;
  await clearMatching('catalogs', (k) => String(k).startsWith(prefix) || !String(k).startsWith('USR_'));
  await clearMatching('sync_queue', (_k, v) => !v.owner_usuario_id || String(v.owner_usuario_id) === String(ownerUid));
  await clearMatching('local_results', (_k, v) => !v.owner_usuario_id || String(v.owner_usuario_id) === String(ownerUid));
}

export async function clearAllOfflineData() {
  await txRun('catalogs', 'readwrite', (s) => s.clear());
  await txRun('sync_queue', 'readwrite', (s) => s.clear());
  await txRun('local_results', 'readwrite', (s) => s.clear());
}
