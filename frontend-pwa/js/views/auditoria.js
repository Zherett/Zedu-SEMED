// ============================================================================
// Tela de Auditoria (Logs_Auditoria) — ACESSO EXCLUSIVO PARA PERFIL ADM
// Inclui filtro por ação, paginação completa e inspeção de detalhes JSON.
// ============================================================================

import { apiCall } from '../api.js';
import { PERFIS } from '../config.js';
import { icon } from '../icons.js';
import { esc, exportToCsv, formatDateTime, openModal, safeJsonParse, showToast } from '../utils.js';

const ACOES_AUDITORIA = [
  'LOGIN_SUCESSO', 'LOGIN_FALHA', 'LOGIN_BLOQUEADO', 'ALTERAR_SENHA',
  'CRIAR_ESCOLA', 'EDITAR_ESCOLA', 'CRIAR_TURMA', 'EDITAR_TURMA',
  'CRIAR_MATERIA', 'EDITAR_MATERIA',
  'CRIAR_PROVA', 'EDITAR_PROVA', 'RECALCULAR_PROVA_EDICAO',
  'CRIAR_USUARIO', 'EDITAR_USUARIO', 'ALTERAR_STATUS_USUARIO', 'RESETAR_SENHA_USUARIO',
  'CADASTRAR_ALUNO', 'EDITAR_ALUNO', 'IMPORTAR_ALUNOS_LOTE', 'ALTERAR_MATRICULA_ALUNO',
  'ENVIAR_RESULTADO', 'SYNC_OFFLINE_LOTE', 'LANCAMENTO_DIRETO_OFICIAL',
  'APROVAR_RESULTADO', 'APROVAR_TURMA_LOTE', 'REJEITAR_RESULTADO', 'ESTORNAR_E_REJEITAR_OFICIAL',
  'EXPORTAR_CSV', 'IMPRIMIR_RELATORIO'
];

export async function renderAuditoriaView(container, ctx) {
  if (ctx.user.perfil !== PERFIS.ADM) {
    container.innerHTML = `
      <div class="card">
        <h3 class="card-title" style="color:var(--danger);">Acesso Restrito</h3>
        <p class="card-subtitle">A consulta de logs de auditoria é exclusiva para o perfil Administrador (ADM).</p>
      </div>
    `;
    return;
  }

  const escolas = ctx.catalog.escolas || [];
  const filtros = {
    data_inicio: '',
    data_fim: '',
    perfil: '',
    acao: '',
    escola_id: '',
    busca: '',
    limite: 50,
    pagina: 1
  };

  function readFiltrosFromDom() {
    return {
      data_inicio: container.querySelector('#aud-di')?.value || '',
      data_fim: container.querySelector('#aud-df')?.value || '',
      perfil: container.querySelector('#aud-perfil')?.value || '',
      acao: container.querySelector('#aud-acao')?.value || '',
      escola_id: container.querySelector('#aud-escola')?.value || '',
      busca: (container.querySelector('#aud-busca')?.value || '').trim()
    };
  }

  async function loadAndRender() {
    container.innerHTML = `
      <div class="filter-bar">
        <div class="field">
          <label>Data Início</label>
          <input class="input" type="date" id="aud-di" value="${esc(filtros.data_inicio)}" />
        </div>
        <div class="field">
          <label>Data Fim</label>
          <input class="input" type="date" id="aud-df" value="${esc(filtros.data_fim)}" />
        </div>
        <div class="field">
          <label>Perfil</label>
          <select class="select" id="aud-perfil">
            <option value="">Todos</option>
            <option value="ADM" ${filtros.perfil === 'ADM' ? 'selected' : ''}>ADM</option>
            <option value="TECNICO_SEMED" ${filtros.perfil === 'TECNICO_SEMED' ? 'selected' : ''}>TECNICO_SEMED</option>
            <option value="ESCOLA" ${filtros.perfil === 'ESCOLA' ? 'selected' : ''}>ESCOLA</option>
          </select>
        </div>
        <div class="field">
          <label>Ação</label>
          <select class="select" id="aud-acao">
            <option value="">Todas as ações</option>
            ${ACOES_AUDITORIA.map((a) => `<option value="${a}" ${filtros.acao === a ? 'selected' : ''}>${a}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Escola</label>
          <select class="select" id="aud-escola">
            <option value="">Todas</option>
            ${escolas.map((e) => `<option value="${esc(e.escola_id)}" ${filtros.escola_id === e.escola_id ? 'selected' : ''}>${esc(e.nome_escola)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Buscar (usuário, ID, resumo)</label>
          <input class="input" id="aud-busca" value="${esc(filtros.busca)}" placeholder="Palavra-chave..." />
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-primary" id="aud-filtrar">${icon('search', { size: 15 })} Filtrar</button>
          <button class="btn" id="aud-csv">${icon('download', { size: 15 })} CSV</button>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Logs de Auditoria (Append-Only)</h3>
            <p class="card-subtitle" id="aud-count-sub">Carregando registros...</p>
          </div>
          <div id="aud-pager" style="display:flex;gap:6px;align-items:center;"></div>
        </div>
        <div id="aud-table-slot"></div>
      </div>
    `;

    container.querySelector('#aud-filtrar').addEventListener('click', () => {
      Object.assign(filtros, readFiltrosFromDom());
      filtros.pagina = 1;
      loadAndRender();
    });
    container.querySelector('#aud-busca')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        Object.assign(filtros, readFiltrosFromDom());
        filtros.pagina = 1;
        loadAndRender();
      }
    });

    container.querySelector('#aud-csv').addEventListener('click', async () => {
      // Snapshot puro dos filtros visíveis na tela sem mutar a paginação atual da tabela
      const csvFiltros = readFiltrosFromDom();
      const btn = container.querySelector('#aud-csv');
      btn.disabled = true;
      try {
        // Busca até 500 registros respeitando os filtros visíveis atuais
        const expRes = await apiCall('listarLogsAuditoria', { ...csvFiltros, pagina: 1, limite: 500 });
        if (!expRes.logs?.length) return showToast('Nenhum log para exportar.', 'warning');
        exportToCsv(
          `logs_auditoria_zensus_${new Date().toISOString().slice(0, 10)}.csv`,
          ['log_id', 'timestamp', 'usuario_nome', 'perfil', 'escola_id', 'acao', 'entidade', 'entidade_id', 'resumo', 'origem', 'detalhes_json'],
          expRes.logs.map((l) => [
            l.log_id, l.timestamp, l.usuario_nome, l.perfil, l.escola_id, l.acao, l.entidade, l.entidade_id, l.resumo, l.origem, l.detalhes_json
          ])
        );
        apiCall('registrarEventoExportacao', {
          tipo: 'EXPORTAR_CSV',
          entidade: 'Logs_Auditoria',
          resumo: `Exportou CSV de auditoria (${expRes.logs.length} eventos)`,
          filtros: csvFiltros
        }).catch(() => {});
        showToast(`CSV exportado (${expRes.logs.length} evento(s))!`, 'success');
      } catch (err) {
        showToast(err.message, 'danger');
      } finally {
        btn.disabled = false;
      }
    });

    try {
      const res = await apiCall('listarLogsAuditoria', filtros);
      const totalPages = Math.max(1, Math.ceil((res.total || 0) / (res.limite || 50)));
      container.querySelector('#aud-count-sub').textContent =
        `${res.total} evento(s) — página ${res.pagina} de ${totalPages} (exibindo ${res.logs.length}).`;

      const pager = container.querySelector('#aud-pager');
      pager.innerHTML = `
        <button class="btn btn-sm" id="aud-prev" ${res.pagina <= 1 ? 'disabled' : ''}>${icon('arrow-left', { size: 14 })} Anterior</button>
        <span class="tabular-nums" style="font-size:12.5px;font-weight:700;">${res.pagina} / ${totalPages}</span>
        <button class="btn btn-sm" id="aud-next" ${res.pagina >= totalPages ? 'disabled' : ''}>Próxima ${icon('arrow-right', { size: 14 })}</button>
      `;
      pager.querySelector('#aud-prev')?.addEventListener('click', () => {
        if (filtros.pagina > 1) {
          filtros.pagina--;
          loadAndRender();
        }
      });
      pager.querySelector('#aud-next')?.addEventListener('click', () => {
        if (filtros.pagina < totalPages) {
          filtros.pagina++;
          loadAndRender();
        }
      });

      const slot = container.querySelector('#aud-table-slot');
      slot.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Data / Hora</th>
                <th>Usuário / Perfil</th>
                <th>Ação</th>
                <th>Resumo</th>
                <th>Origem</th>
                <th>Detalhes</th>
              </tr>
            </thead>
            <tbody>
              ${res.logs.length === 0 ? `<tr><td colspan="6" style="text-align:center;color:var(--text-secondary);">Nenhum log encontrado com estes filtros.</td></tr>` : ''}
              ${res.logs.map((l, idx) => `
                <tr>
                  <td class="tabular-nums" style="font-size:12px;white-space:nowrap;">${esc(formatDateTime(l.timestamp))}</td>
                  <td>
                    <strong>${esc(l.usuario_nome)}</strong>
                    <div><span class="badge badge-neutral">${esc(l.perfil)}</span></div>
                  </td>
                  <td><span class="badge ${String(l.acao).includes('FALHA') || String(l.acao).includes('BLOQUEADO') || String(l.acao).includes('REJEITAR') || String(l.acao).includes('ESTORNAR') ? 'badge-danger' : 'badge-accent'}">${esc(l.acao)}</span></td>
                  <td>
                    ${esc(l.resumo)}
                    <div style="font-size:11px;color:var(--text-secondary);">${esc(l.entidade)} • ${esc(l.entidade_id)}</div>
                  </td>
                  <td><span class="badge badge-neutral">${esc(l.origem)}</span></td>
                  <td><button class="btn btn-sm" data-log-idx="${idx}">Inspecionar</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;

      slot.querySelectorAll('[data-log-idx]').forEach((b) => {
        b.addEventListener('click', () => {
          const item = res.logs[Number(b.dataset.logIdx)];
          const parsed = safeJsonParse(item.detalhes_json, {});
          openModal({
            title: `Log ${item.log_id} — ${item.acao}`,
            bodyHtml: `
              <div style="font-size:13px;display:grid;gap:6px;margin-bottom:12px;">
                <div><strong>Data/Hora:</strong> ${esc(formatDateTime(item.timestamp))}</div>
                <div><strong>Autor:</strong> ${esc(item.usuario_nome)} (${esc(item.perfil)}) — ID ${esc(item.usuario_id)}</div>
                <div><strong>Entidade:</strong> ${esc(item.entidade)} (${esc(item.entidade_id)})</div>
                <div><strong>Resumo:</strong> ${esc(item.resumo)}</div>
              </div>
              <pre style="background:var(--bg-input);border:1px solid var(--border);padding:12px;border-radius:8px;overflow:auto;font-size:12px;max-height:300px;">${esc(JSON.stringify(parsed, null, 2))}</pre>
            `,
            footerHtml: `<button class="btn btn-primary" id="close-log-det">Fechar</button>`,
            onMount: (r, close) => r.querySelector('#close-log-det').addEventListener('click', close)
          });
        });
      });
    } catch (err) {
      container.querySelector('#aud-table-slot').innerHTML = `<p style="color:var(--danger);">${esc(err.message)}</p>`;
    }
  }

  await loadAndRender();
}
