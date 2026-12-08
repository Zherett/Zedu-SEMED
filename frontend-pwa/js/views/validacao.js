// ============================================================================
// Homologação SEMED (Split-View por Turma + Aprovação em Lote + Inspeção + Estorno)
// Troca de turmas na coluna lateral é instantânea (zero re-fetch desnecessário).
// ============================================================================

import { apiCall } from '../api.js';
import { PERFIS, getSerieLabel } from '../config.js';
import { icon } from '../icons.js';
import {
  badgeForColeta, badgeForOficial, badgeForValidation, calcularMetricasPorArea,
  esc, formatNumber, getAreaForQuestion, getProvaAreas, openModal, safeJsonParse, showToast
} from '../utils.js';

export async function renderValidacaoView(container, ctx) {
  const { user, catalog } = ctx;
  const isApprover = user.perfil === PERFIS.ADM || user.perfil === PERFIS.TECNICO_SEMED;

  const escolasMap = new Map((catalog.escolas || []).map((e) => [e.escola_id, e]));
  const turmasMap = new Map((catalog.turmas || []).map((t) => [t.turma_id, t]));
  const provasMap = new Map((catalog.provas || []).map((p) => [p.prova_id, p]));

  let selectedProva = '';
  let selectedEscola = '';
  let selectedGroupKey = '';
  let data = { enviados: [], oficiais: [], status_turmas: [], alunos: [] };

  async function loadData() {
    container.innerHTML = `<div class="card"><p style="color:var(--text-secondary);">Carregando fila de validação...</p></div>`;
    try {
      data = await apiCall('listarResultados', { prova_id: selectedProva, incluir_alunos: true });
      return true;
    } catch (err) {
      container.innerHTML = `<div class="card"><p style="color:var(--danger);">${esc(err.message)}</p></div>`;
      return false;
    }
  }

  function renderUI() {
    const alunosMap = new Map((data.alunos || []).map((a) => [String(a.aluno_id), a]));
    const statusMap = new Map((data.status_turmas || []).map((s) => [String(s.chave_id), s]));

    const groupsMap = new Map();
    for (const r of data.enviados || []) {
      if (isApprover && selectedEscola && String(r.escola_id) !== String(selectedEscola)) continue;
      const key = `${r.prova_id}__${r.turma_id}`;
      if (!groupsMap.has(key)) {
        groupsMap.set(key, {
          key,
          prova_id: r.prova_id,
          escola_id: r.escola_id,
          turma_id: r.turma_id,
          itens: [],
          pendentes: 0,
          rejeitados: 0,
          aprovados: 0,
          ausentes: 0
        });
      }
      const g = groupsMap.get(key);
      g.itens.push(r);
      if (r.status_validacao === 'PENDENTE_APROVACAO') g.pendentes++;
      if (r.status_validacao === 'REJEITADO') g.rejeitados++;
      if (r.status_validacao === 'APROVADO') g.aprovados++;
      if (r.situacao_prova === 'AUSENTE' || r.situacao_prova === 'TRANSFERIDO') g.ausentes++;
    }

    const groups = Array.from(groupsMap.values()).sort((a, b) => (b.pendentes + b.rejeitados) - (a.pendentes + a.rejeitados));
    if (!groups.some((g) => g.key === selectedGroupKey)) {
      selectedGroupKey = groups[0]?.key || '';
    }
    const activeGroup = groups.find((g) => g.key === selectedGroupKey) || null;

    container.innerHTML = `
      <div class="filter-bar">
        <div class="field">
          <label>Filtrar por Prova</label>
          <select class="select" id="val-prova-sel">
            <option value="">Todas as provas</option>
            ${(catalog.provas || []).map((p) => `<option value="${esc(p.prova_id)}" ${p.prova_id === selectedProva ? 'selected' : ''}>${esc(p.titulo)} (${esc(getSerieLabel(p.serie))})</option>`).join('')}
          </select>
        </div>
        ${isApprover ? `
          <div class="field">
            <label>Filtrar por Escola</label>
            <select class="select" id="val-escola-sel">
              <option value="">Todas as escolas</option>
              ${(catalog.escolas || []).map((e) => `<option value="${esc(e.escola_id)}" ${e.escola_id === selectedEscola ? 'selected' : ''}>${esc(e.nome_escola)}</option>`).join('')}
            </select>
          </div>
        ` : ''}
        <button class="btn" id="val-reload-btn">${icon('refresh', { size: 15 })} Atualizar</button>
      </div>

      ${groups.length === 0 ? `
        <div class="card" style="text-align:center;padding:30px;color:var(--text-secondary);">
          Nenhum envio registrado para os filtros atuais.
        </div>
      ` : `
        <div class="split-view">
          <div class="card" style="padding:12px;">
            <h3 class="card-title" style="margin-bottom:10px;font-size:14px;">
              Turmas com Envios (${groups.length})
            </h3>
            ${groups.map((g) => {
              const escObj = escolasMap.get(g.escola_id);
              const trmObj = turmasMap.get(g.turma_id);
              const prvObj = provasMap.get(g.prova_id);
              const st = statusMap.get(g.key);
              return `
                <button class="turma-queue-item ${g.key === selectedGroupKey ? 'active' : ''}" data-grp="${esc(g.key)}">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;width:100%;">
                    <strong>${esc(trmObj?.nome_turma || g.turma_id)}</strong>
                    ${g.pendentes > 0 ? `<span class="badge badge-warning"><span class="badge-dot"></span>${g.pendentes} pend.</span>` : (g.rejeitados > 0 ? `<span class="badge badge-danger"><span class="badge-dot"></span>${g.rejeitados} rej.</span>` : `<span class="badge badge-success"><span class="badge-dot"></span>OK</span>`)}
                  </div>
                  <div style="font-size:12px;color:var(--text-secondary);">${esc(escObj?.nome_escola || g.escola_id)}</div>
                  <div style="font-size:11.5px;color:var(--text-secondary);">${esc(prvObj?.titulo || g.prova_id)}</div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:2px;">
                    ${st ? badgeForColeta(st.status_coleta) : ''}
                    ${st ? badgeForOficial(st.status_oficial) : ''}
                  </div>
                </button>
              `;
            }).join('')}
          </div>

          <div class="card">
            ${activeGroup ? renderGroupDetail(activeGroup, { escolasMap, turmasMap, provasMap, alunosMap, statusMap, isApprover }) : ''}
          </div>
        </div>
      `}
    `;

    container.querySelector('#val-prova-sel')?.addEventListener('change', async (e) => {
      selectedProva = e.target.value;
      selectedGroupKey = '';
      if (await loadData()) renderUI();
    });
    container.querySelector('#val-escola-sel')?.addEventListener('change', (e) => {
      selectedEscola = e.target.value;
      selectedGroupKey = '';
      renderUI();
    });
    container.querySelector('#val-reload-btn')?.addEventListener('click', async () => {
      if (await loadData()) renderUI();
    });

    // Troca de turma 100% instantânea em memória
    container.querySelectorAll('[data-grp]').forEach((b) => {
      b.addEventListener('click', () => {
        selectedGroupKey = b.dataset.grp;
        renderUI();
      });
    });

    if (activeGroup) {
      container.querySelector('#btn-approve-turma')?.addEventListener('click', async () => {
        if (!confirm(`Aprovar todos os ${activeGroup.pendentes} registros pendentes desta turma para Resultados Oficiais?`)) return;
        const btn = container.querySelector('#btn-approve-turma');
        const originalText = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'Homologando turma...';
        try {
          const res = await apiCall('aprovarResultadosLote', {
            prova_id: activeGroup.prova_id,
            turma_id: activeGroup.turma_id
          });
          showToast(`${res.aprovados} resultado(s) homologado(s) em Resultados Oficiais!`, 'success');
          await ctx.refreshBootstrap();
          if (await loadData()) renderUI();
        } catch (err) {
          showToast(err.message, 'danger');
          btn.disabled = false;
          btn.textContent = originalText;
        }
      });

      container.querySelectorAll('[data-inspect-res]').forEach((b) => {
        b.addEventListener('click', () => {
          const rec = activeGroup.itens.find((x) => x.registro_id === b.dataset.inspectRes);
          if (!rec) return;
          const aluno = alunosMap.get(String(rec.aluno_id));
          const prvObj = provasMap.get(String(rec.prova_id));
          const areas = prvObj ? getProvaAreas(prvObj) : [];
          const list = safeJsonParse(rec.respostas_lidas_json, []);
          const isMasked = rec.situacao_prova === 'PRESENTE' && (rec.nota === '' || rec.nota === null || rec.nota === undefined);
          const areaMetrics = (!isMasked && prvObj && areas.length > 1 && list.length > 0)
            ? calcularMetricasPorArea(prvObj, list)
            : [];
          openModal({
            title: `Respostas — ${aluno?.nome_completo || rec.aluno_id}`,
            bodyHtml: list.length === 0
              ? `<p style="color:var(--text-secondary);">Sem marcações registradas (Situação: <strong>${esc(rec.situacao_prova)}</strong>).</p>`
              : `
                <div style="font-size:13px;margin-bottom:12px;color:var(--text-secondary);">
                  ${isMasked
                    ? `<span class="badge badge-warning">${icon('lock', { size: 12 })} Gabarito sigiloso (prova em aplicação)</span> • Em Branco: <strong>${esc(rec.em_branco)}</strong> • Anuladas: <strong>${esc(rec.anuladas)}</strong>`
                    : `Acertos: <strong>${esc(rec.acertos)}</strong> • Erros: <strong>${esc(rec.erros)}</strong> • Em Branco: <strong>${esc(rec.em_branco)}</strong> • Anuladas: <strong>${esc(rec.anuladas)}</strong> • Nota: <strong>${formatNumber(rec.nota)}</strong> (${formatNumber(rec.aproveitamento_pct, 1)}%)`}
                </div>
                ${areaMetrics.length > 1 ? `
                  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
                    ${areaMetrics.map((am) => `
                      <span class="badge badge-neutral tabular-nums" style="border-color:${esc(am.cor_hex)};color:var(--text-primary);padding:4px 10px;">
                        <span style="width:7px;height:7px;border-radius:50%;background:${esc(am.cor_hex)};display:inline-block;"></span>
                        ${esc(am.nome)}: <strong>${am.acertos}/${am.total_questoes}</strong> (${formatNumber(am.aproveitamento_pct, 1)}%)
                      </span>
                    `).join('')}
                  </div>
                ` : ''}
                <div class="review-grid">
                  ${list.map((q) => {
                    const qArea = areas.length > 1 ? getAreaForQuestion(areas, q.numero) : null;
                    const cls = q.marcada === 'BRANCO' ? 'blank' : (q.marcada === 'ANULADA' ? 'err' : (q.acertou === true ? 'ok' : (q.acertou === false ? 'err' : 'blank')));
                    return `
                      <div class="review-chip ${cls}" style="cursor:default;${qArea ? `border-top:3px solid ${esc(qArea.cor_hex)};` : ''}">
                        <div style="display:flex;justify-content:space-between;width:100%;">
                          <strong class="tabular-nums">Q${String(q.numero).padStart(2, '0')}</strong>
                          <span>${q.acertou === true ? icon('check', { size: 13 }) : (q.acertou === false ? icon('x', { size: 13 }) : '')}</span>
                        </div>
                        ${qArea ? `<div style="font-size:10px;color:var(--text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(qArea.nome)}</div>` : ''}
                        <div style="font-weight:800;">${esc(q.marcada)}</div>
                        <div style="font-size:11px;color:var(--text-secondary);">Gab: ${esc(q.correta)}</div>
                      </div>
                    `;
                  }).join('')}
                </div>
              `,
            footerHtml: `<button class="btn btn-primary" id="close-insp">Fechar</button>`,
            onMount: (root, close) => root.querySelector('#close-insp').addEventListener('click', close)
          });
        });
      });

      container.querySelectorAll('[data-approve-one]').forEach((b) => {
        b.addEventListener('click', async () => {
          b.disabled = true;
          try {
            await apiCall('aprovarResultadosLote', { registro_ids: [b.dataset.approveOne] });
            showToast('Resultado aprovado para a tabela oficial!', 'success');
            await ctx.refreshBootstrap();
            if (await loadData()) renderUI();
          } catch (err) {
            showToast(err.message, 'danger');
            b.disabled = false;
          }
        });
      });

      container.querySelectorAll('[data-reject-one]').forEach((b) => {
        b.addEventListener('click', () => {
          const regId = b.dataset.rejectOne;
          const rec = activeGroup.itens.find((x) => x.registro_id === regId);
          const jaAprovado = rec?.status_validacao === 'APROVADO';

          openModal({
            title: jaAprovado ? 'Estornar e Rejeitar Resultado Oficial' : 'Rejeitar Resultado Enviado',
            bodyHtml: `
              ${jaAprovado ? `
                <div class="alert-banner danger" style="margin-bottom:12px;">
                  <span style="color:var(--danger-text);margin-top:1px;">${icon('alert-triangle', { size: 17 })}</span>
                  <div>
                    <strong style="color:var(--danger-text);font-size:12.5px;">Atenção: este registro já está em Resultados Oficiais!</strong>
                    <p style="margin:4px 0 0;font-size:12.5px;">Confirmar a rejeição removerá (estornará) automaticamente este aluno de <strong>Resultados_Oficiais</strong> e devolverá à escola com log de auditoria.</p>
                  </div>
                </div>
              ` : ''}
              <p style="margin-top:0;font-size:13px;color:var(--text-secondary);">
                Informe o motivo da rejeição. A escola verá esta observação e a turma voltará para status <strong>Com Rejeições</strong> até o reenvio.
              </p>
              <div class="field">
                <label>Observação SEMED (obrigatória) *</label>
                <textarea class="textarea" id="rej-obs-txt" placeholder="Ex.: Cartão ilegível nas questões 12 a 15, favor reescanear."></textarea>
              </div>
            `,
            footerHtml: `<button class="btn" id="cancel-rej">Cancelar</button><button class="btn btn-danger" id="ok-rej">${jaAprovado ? 'Estornar e Rejeitar' : 'Confirmar Rejeição'}</button>`,
            onMount: (root, close) => {
              root.querySelector('#cancel-rej').addEventListener('click', close);
              root.querySelector('#ok-rej').addEventListener('click', async () => {
                const obs = root.querySelector('#rej-obs-txt').value.trim();
                if (obs.length < 5) return showToast('Informe uma justificativa de pelo menos 5 caracteres.', 'warning');
                const btn = root.querySelector('#ok-rej');
                const origLabel = btn.textContent;
                btn.disabled = true;
                btn.textContent = 'Processando...';
                try {
                  const res = await apiCall('rejeitarResultado', { registro_id: regId, observacao_semed: obs });
                  showToast(
                    res.estornado_oficiais
                      ? 'Registro estornado de Resultados Oficiais e devolvido à escola.'
                      : 'Resultado rejeitado e devolvido à escola.',
                    'warning'
                  );
                  await ctx.refreshBootstrap();
                  close();
                  if (await loadData()) renderUI();
                } catch (err) {
                  showToast(err.message, 'danger');
                  btn.disabled = false;
                  btn.textContent = origLabel;
                }
              });
            }
          });
        });
      });

      container.querySelectorAll('[data-fix-escola]').forEach((b) => {
        b.addEventListener('click', () => {
          ctx.navigate('correcao', {
            provaId: activeGroup.prova_id,
            escolaId: activeGroup.escola_id,
            turmaId: activeGroup.turma_id
          });
        });
      });
    }
  }

  if (await loadData()) renderUI();
}

function renderGroupDetail(group, { escolasMap, turmasMap, provasMap, alunosMap, statusMap, isApprover }) {
  const escObj = escolasMap.get(group.escola_id);
  const trmObj = turmasMap.get(group.turma_id);
  const prvObj = provasMap.get(group.prova_id);
  const st = statusMap.get(group.key);

  const presentes = group.itens.filter((r) => r.situacao_prova === 'PRESENTE' && r.nota !== '');
  const mediaPresentes = presentes.length > 0
    ? presentes.reduce((s, r) => s + Number(r.nota || 0), 0) / presentes.length
    : null;

  return `
    <div class="card-header">
      <div>
        <h3 class="card-title">${esc(trmObj?.nome_turma || group.turma_id)} — ${esc(escObj?.nome_escola || group.escola_id)}</h3>
        <p class="card-subtitle">${esc(prvObj?.titulo || group.prova_id)} • ${group.itens.length} envio(s) • ${group.ausentes} ausente(s)/transf.</p>
      </div>
      ${isApprover && group.pendentes > 0 ? `
        <button class="btn btn-success" id="btn-approve-turma">${icon('check', { size: 15 })} Aprovar Turma Inteira (${group.pendentes})</button>
      ` : ''}
    </div>

    <div class="grid grid-4" style="margin-bottom:14px;">
      <div class="kpi-card">
        <span class="kpi-label">Média (Presentes)</span>
        <span class="kpi-value">${mediaPresentes !== null ? formatNumber(mediaPresentes) : '-'}</span>
        <span class="kpi-foot">${presentes.length} presente(s)</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Pendentes</span>
        <span class="kpi-value" style="color:var(--warning);">${group.pendentes}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Coleta</span>
        <div style="margin-top:4px;">${st ? badgeForColeta(st.status_coleta) : '-'}</div>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Homologação</span>
        <div style="margin-top:4px;">${st ? badgeForOficial(st.status_oficial) : '-'}</div>
      </div>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Aluno</th>
            <th>Situação / Origem</th>
            <th>Nota / %</th>
            <th>Status</th>
            <th>Ações</th>
          </tr>
        </thead>
        <tbody>
          ${group.itens.map((r) => {
            const aluno = alunosMap.get(String(r.aluno_id));
            const isMasked = r.situacao_prova === 'PRESENTE' && (r.nota === '' || r.nota === null || r.nota === undefined);
            return `
              <tr>
                <td>
                  <strong>${esc(aluno?.nome_completo || r.aluno_id)}</strong>
                  ${r.observacao_semed ? `<div style="font-size:11.5px;color:var(--danger);margin-top:3px;">Obs.: ${esc(r.observacao_semed)}</div>` : ''}
                </td>
                <td>
                  <span class="badge ${r.situacao_prova === 'PRESENTE' ? 'badge-accent' : 'badge-neutral'}">${esc(r.situacao_prova)}</span>
                  <span class="badge badge-neutral">${esc(r.origem_correcao)}</span>
                </td>
                <td class="tabular-nums">
                  ${r.situacao_prova !== 'PRESENTE'
                    ? '-'
                    : isMasked
                      ? `<span class="badge badge-warning">${icon('lock', { size: 12 })} Sigiloso</span>`
                      : `<strong>${formatNumber(r.nota)}</strong> (${formatNumber(r.aproveitamento_pct, 1)}%)`}
                </td>
                <td>${badgeForValidation(r.status_validacao)}</td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button class="btn btn-sm" data-inspect-res="${esc(r.registro_id)}" title="Ver marcações questão a questão">${icon('eye', { size: 14 })} Respostas</button>
                    ${isApprover ? `
                      ${r.status_validacao !== 'APROVADO' ? `<button class="btn btn-sm btn-success" data-approve-one="${esc(r.registro_id)}">Aprovar</button>` : ''}
                      ${r.status_validacao !== 'REJEITADO' ? `<button class="btn btn-sm btn-danger" data-reject-one="${esc(r.registro_id)}">${r.status_validacao === 'APROVADO' ? 'Estornar/Rejeitar' : 'Rejeitar'}</button>` : ''}
                    ` : `
                      ${r.status_validacao === 'REJEITADO' ? `<button class="btn btn-sm btn-primary" data-fix-escola="${esc(r.registro_id)}">Re-corrigir</button>` : ''}
                    `}
                  </div>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}
