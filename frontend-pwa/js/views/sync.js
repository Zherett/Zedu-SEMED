// ============================================================================
// Fila Offline e Sincronização em Lote (IndexedDB -> Apps Script)
// Inclui trava de concorrência (mutex), chunking em lotes de 50 e isolamento por usuário.
// ============================================================================

import { apiCall } from '../api.js';
import {
  countOtherUsersQueue, listSyncQueue, removeSyncQueueItem,
  saveLocalResult, updateSyncQueueItem
} from '../offline-db.js';
import { icon } from '../icons.js';
import { esc, formatDateTime, showToast } from '../utils.js';

const SYNC_CHUNK_SIZE = 50;
let isSyncing = false;

export function splitIntoChunks(arr, size = SYNC_CHUNK_SIZE) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

export async function runOfflineSyncBatch(ctx, { silent = false } = {}) {
  if (isSyncing) {
    if (!silent) showToast('Sincronização já está em andamento...', 'info');
    return { synced: 0, conflicts: 0, skipped: true };
  }
  if (!navigator.onLine) {
    if (!silent) showToast('Sem conexão com a internet no momento.', 'warning');
    return { synced: 0, conflicts: 0 };
  }

  const uid = ctx.user?.usuario_id || '';
  const queue = await listSyncQueue(uid);
  const pending = queue.filter((q) => q.status === 'PENDING' || q.status === 'ERROR');
  if (pending.length === 0) {
    if (!silent) showToast('Não há pendências para sincronizar.', 'info');
    return { synced: 0, conflicts: 0 };
  }

  isSyncing = true;
  let synced = 0;
  let conflicts = 0;

  try {
    const chunks = splitIntoChunks(pending, SYNC_CHUNK_SIZE);

    for (const chunk of chunks) {
      const res = await apiCall('enviarResultadosLote', {
        origem: 'SYNC_OFFLINE',
        itens: chunk.map((q) => q.payload)
      });

      const byClientId = new Map((res.itens || []).map((i) => [i.client_id, i]));

      for (const q of chunk) {
        const outcome = byClientId.get(q.client_id);
        if (!outcome) continue;

        if (outcome.ok) {
          await removeSyncQueueItem(q.client_id);
          if (outcome.resultado) {
            await saveLocalResult(outcome.resultado, uid);
          }
          synced++;
        } else if (outcome.code === 'CONFLITO_JA_APROVADO') {
          q.status = 'CONFLICT_APPROVED';
          q.last_error = outcome.error;
          q.updated_at = new Date().toISOString();
          await updateSyncQueueItem(q);
          conflicts++;
        } else {
          q.status = 'ERROR';
          q.last_error = outcome.error || 'Erro ao sincronizar.';
          q.updated_at = new Date().toISOString();
          await updateSyncQueueItem(q);
        }
      }
    }

    await ctx.updateSyncIndicator();
    if (synced > 0) {
      await ctx.refreshBootstrap();
    }

    if (!silent) {
      if (conflicts > 0) {
        showToast(`${synced} sincronizado(s), mas ${conflicts} item(ns) com conflito (já aprovados pela SEMED).`, 'warning', 5500);
      } else {
        showToast(`${synced} resultado(s) sincronizado(s) com sucesso!`, 'success');
      }
    }
    return { synced, conflicts };
  } catch (err) {
    if (!silent) showToast(`Falha na sincronização: ${err.message}`, 'danger');
    return { synced, conflicts, error: err.message };
  } finally {
    isSyncing = false;
  }
}

export async function renderSyncView(container, ctx) {
  const uid = ctx.user?.usuario_id || '';
  const queue = await listSyncQueue(uid);
  const pendingCount = queue.filter((q) => q.status === 'PENDING' || q.status === 'ERROR').length;
  const othersCount = uid ? await countOtherUsersQueue(uid) : 0;

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Fila Offline & Sincronização (${queue.length})</h3>
          <p class="card-subtitle">
            Status atual: <strong class="inline-icon-text"><span class="status-dot ${navigator.onLine ? '' : 'offline'}"></span> ${navigator.onLine ? 'Online' : 'Offline'}</strong>.
            Os resultados lançados sem internet ficam isolados para o seu usuário no IndexedDB e são enviados em lotes de até ${SYNC_CHUNK_SIZE}.
          </p>
        </div>
        <button class="btn btn-primary" id="btn-sync-now" ${!navigator.onLine || pendingCount === 0 ? 'disabled' : ''}>
          ${icon('cloud-sync', { size: 16 })} Sincronizar Agora${pendingCount > 0 ? ` (${pendingCount})` : ''}
        </button>
      </div>

      ${othersCount > 0 ? `
        <div class="alert-banner info" style="margin-bottom:12px;font-size:12.5px;">
          <span style="color:var(--accent);margin-top:1px;">${icon('info', { size: 16 })}</span>
          <span>Existem ${othersCount} registro(s) offline pertencentes a outro usuário neste aparelho (isolados por segurança; serão sincronizados quando aquele usuário entrar).</span>
        </div>
      ` : ''}

      ${queue.length === 0 ? `
        <div style="padding:28px;text-align:center;color:var(--text-secondary);display:flex;flex-direction:column;align-items:center;gap:8px;">
          <span style="color:var(--success);">${icon('check-circle', { size: 28 })}</span>
          <span>Tudo sincronizado! Nenhuma correção pendente para o seu usuário neste dispositivo.</span>
        </div>
      ` : `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Aluno / Prova</th>
                <th>Situação / Origem</th>
                <th>Status na Fila</th>
                <th>Salvo em</th>
                <th>Ação</th>
              </tr>
            </thead>
            <tbody>
              ${queue.map((q) => `
                <tr>
                  <td>
                    <strong>${esc(q.meta?.aluno_nome || q.payload.aluno_id)}</strong>
                    <div style="font-size:12px;color:var(--text-secondary);">${esc(q.meta?.prova_titulo || q.payload.prova_id)} • ${esc(q.meta?.turma_nome || '')}</div>
                  </td>
                  <td>
                    <span class="badge badge-neutral">${esc(q.payload.situacao_prova)}</span>
                    <span class="badge badge-accent">${esc(q.payload.origem_correcao)}</span>
                  </td>
                  <td>
                    ${q.status === 'CONFLICT_APPROVED'
                      ? `<span class="badge badge-danger"><span class="badge-dot"></span>Conflito: Já Aprovado</span><div style="font-size:11px;color:var(--danger-text);margin-top:3px;">${esc(q.last_error)}</div>`
                      : q.status === 'ERROR'
                        ? `<span class="badge badge-warning"><span class="badge-dot"></span>Erro</span><div style="font-size:11px;color:var(--warning-text);margin-top:3px;">${esc(q.last_error)}</div>`
                        : `<span class="badge badge-warning"><span class="badge-dot"></span>Aguardando Envio</span>`}
                  </td>
                  <td class="tabular-nums" style="font-size:12px;">${esc(formatDateTime(q.updated_at))}</td>
                  <td>
                    <button class="btn btn-sm btn-danger" data-drop-sync="${esc(q.client_id)}" data-local-key="${esc(q.local_key || q.registro_id)}">Descartar</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `}
    </div>
  `;

  container.querySelector('#btn-sync-now')?.addEventListener('click', async () => {
    const btn = container.querySelector('#btn-sync-now');
    btn.disabled = true;
    btn.textContent = 'Sincronizando...';
    await runOfflineSyncBatch(ctx);
    renderSyncView(container, ctx);
  });

  container.querySelectorAll('[data-drop-sync]').forEach((b) => {
    b.addEventListener('click', async () => {
      if (!confirm('Descartar este item da fila offline local?')) return;
      await removeSyncQueueItem(b.dataset.dropSync, b.dataset.localKey);
      await ctx.updateSyncIndicator();
      showToast('Item removido da fila e do cache local.', 'info');
      renderSyncView(container, ctx);
    });
  });
}
