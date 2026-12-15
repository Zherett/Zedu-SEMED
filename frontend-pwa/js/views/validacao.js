// ============================================================================
// Homologação SEMED (Split-View por Turma + Oficialização em Bloco + Reabertura)
// - Quem corrige valida/aprova a prova individual na tela de Correção
// - ADM / SEMED inspeciona a turma e oficializa o lote inteiro (exige 100% de coleta)
// - Somente após a oficialização da turma os dados entram em Resultados_Oficiais
// ============================================================================

import { apiCall } from '../api.js';
import { PERFIS, getSerieLabel } from '../config.js';
import { icon } from '../icons.js';
import {
  badgeForColeta, badgeForOficial, calcularMetricasPorArea,
  esc, formatNumber, formatQuestionLabel, getAreaForQuestion, getProvaAreas, openModal, safeJsonParse, showToast
} from '../utils.js';

export async function renderValidacaoView(container, ctx, preset = {}) {
  const { user, catalog } = ctx;
  const isApprover = user.perfil === PERFIS.ADM || user.perfil === PERFIS.TECNICO_SEMED;

  const escolasMap = new Map((catalog.escolas || []).map((e) => [e.escola_id, e]));
  const turmasMap = new Map((catalog.turmas || []).map((t) => [t.turma_id, t]));
  const provasMap = new Map((catalog.provas || []).map((p) => [p.prova_id, p]));

  let selectedProva = preset.provaId || '';
  let selectedEscola = isApprover ? (preset.escolaId || '') : '';
  let selectedGroupKey = preset.provaId && preset.turmaId ? `${preset.provaId}__${preset.turmaId}` : '';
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

    const ativosPorTurma = new Map();
    for (const a of data.alunos || []) {
      if (String(a.situacao_matricula) !== 'ATIVO') continue;
      const tid = String(a.turma_id);
      ativosPorTurma.set(tid, (ativosPorTurma.get(tid) || 0) + 1);
    }

    const oficiaisPorGrupo = new Map();
    for (const o of data.oficiais || []) {
      const key = `${o.prova_id}__${o.turma_id}`;
      oficiaisPorGrupo.set(key, (oficiaisPorGrupo.get(key) || 0) + 1);
    }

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
          rejeitados: 0,
          ausentes: 0
        });
      }
      const g = groupsMap.get(key);
      g.itens.push(r);
      if (r.status_validacao === 'REJEITADO') g.rejeitados++;
      if (r.situacao_prova === 'AUSENTE' || r.situacao_prova === 'TRANSFERIDO') g.ausentes++;
    }

    const groups = Array.from(groupsMap.values()).map((g) => {
      const st = statusMap.get(g.key);
      const totalAtivos = st ? Number(st.total_alunos_ativos || 0) : (ativosPorTurma.get(String(g.turma_id)) || 0);
      const totalLancados = st ? Number(st.total_enviados || 0) : g.itens.length;
      const faltantes = Math.max(0, totalAtivos - totalLancados);
      const coletaConcluida = totalAtivos > 0 && totalLancados >= totalAtivos && g.rejeitados === 0;
      const oficialCount = oficiaisPorGrupo.get(g.key) || 0;
      const isHomologada = Boolean(st?.status_oficial === 'HOMOLOGADA' && oficialCount > 0 && faltantes === 0 && g.rejeitados === 0);
      const hasOficiais = oficialCount > 0;
      g.itens.sort((a, b) => {
        const na = alunosMap.get(String(a.aluno_id))?.nome_completo || a.aluno_id;
        const nb = alunosMap.get(String(b.aluno_id))?.nome_completo || b.aluno_id;
        return String(na).localeCompare(String(nb), 'pt-BR');
      });
      return {
        ...g,
        st,
        totalAtivos,
        totalLancados,
        faltantes,
        coletaConcluida,
        oficialCount,
        isHomologada,
        hasOficiais
      };
    }).sort((a, b) => {
      const rank = (x) => {
        if (!x.isHomologada && x.coletaConcluida) return 0; // Prontas para oficializar primeiro
        if (!x.isHomologada) return 1;                      // Em coleta / parciais depois
        return 2;                                           // Já oficializadas por último
      };
      return rank(a) - rank(b);
    });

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
              const topBadge = g.isHomologada
                ? `<span class="badge badge-success"><span class="badge-dot"></span>Oficializada</span>`
                : g.rejeitados > 0
                  ? `<span class="badge badge-danger"><span class="badge-dot"></span>Com Rejeições</span>`
                  : g.coletaConcluida
                    ? `<span class="badge badge-warning"><span class="badge-dot"></span>Pendente</span>`
                    : `<span class="badge badge-neutral tabular-nums"><span class="badge-dot"></span>${g.totalLancados}/${g.totalAtivos}</span>`;
              return `
                <button class="turma-queue-item ${g.key === selectedGroupKey ? 'active' : ''}" data-grp="${esc(g.key)}">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;width:100%;">
                    <strong>${esc(trmObj?.nome_turma || g.turma_id)}</strong>
                    ${topBadge}
                  </div>
                  <div style="font-size:12px;color:var(--text-secondary);">${esc(escObj?.nome_escola || g.escola_id)}</div>
                  <div style="font-size:11.5px;color:var(--text-secondary);">${esc(prvObj?.titulo || g.prova_id)}</div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:2px;">
                    ${g.st ? badgeForColeta(g.st.status_coleta) : ''}
                    ${g.st ? badgeForOficial(g.st.status_oficial) : ''}
                  </div>
                </button>
              `;
            }).join('')}
          </div>

          <div class="card">
            ${activeGroup ? renderGroupDetail(activeGroup, { escolasMap, turmasMap, provasMap, alunosMap, isApprover }) : ''}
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
      const escObj = escolasMap.get(activeGroup.escola_id);
      const trmObj = turmasMap.get(activeGroup.turma_id);
      const prvObj = provasMap.get(activeGroup.prova_id);

      container.querySelector('#btn-approve-turma')?.addEventListener('click', () => {
        if (!activeGroup.coletaConcluida) {
          showToast(`A coleta precisa estar 100% concluída antes de oficializar (faltam ${activeGroup.faltantes} aluno(s) ativo(s)).`, 'warning', 4500);
          return;
        }
        const presentes = activeGroup.itens.filter((r) => r.situacao_prova === 'PRESENTE' && r.nota !== '');
        const mediaPresentes = presentes.length > 0
          ? presentes.reduce((s, r) => s + Number(r.nota || 0), 0) / presentes.length
          : null;

        openModal({
          title: 'Validar e Oficializar Turma',
          bodyHtml: `
            <p style="margin:0 0 10px;font-size:14px;">
              Deseja oficializar os resultados da turma <strong>${esc(trmObj?.nome_turma || activeGroup.turma_id)}</strong> (${esc(escObj?.nome_escola || activeGroup.escola_id)}) na prova <strong>${esc(prvObj?.titulo || activeGroup.prova_id)}</strong>?
            </p>
            <div class="alert-banner info" style="margin-bottom:10px;">
              <span style="color:var(--accent);margin-top:1px;">${icon('check-circle', { size: 17 })}</span>
              <div style="font-size:12.5px;">
                <div><strong>Resumo da Turma:</strong> ${activeGroup.itens.length} aluno(s) conferido(s) • ${presentes.length} presente(s) • ${activeGroup.ausentes} ausente(s)/transf.${mediaPresentes !== null ? ` • Média: <strong>${formatNumber(mediaPresentes)}</strong>` : ''}</div>
                <div style="margin-top:4px;">Ao confirmar, os resultados desta turma serão publicados oficialmente no <strong>Painel & Relatórios</strong>.</div>
              </div>
            </div>
          `,
          footerHtml: `
            <button type="button" class="btn" id="cancel-ofc-turma">Cancelar</button>
            <button type="button" class="btn btn-success" id="confirm-ofc-turma">${icon('check-circle', { size: 15 })} Sim, Oficializar Turma</button>
          `,
          onMount: (root, close) => {
            const btnCancel = root.querySelector('#cancel-ofc-turma');
            const btnConfirm = root.querySelector('#confirm-ofc-turma');
            btnCancel?.addEventListener('click', close);
            btnConfirm?.addEventListener('click', async () => {
              btnConfirm.disabled = true;
              if (btnCancel) btnCancel.disabled = true;
              btnConfirm.textContent = 'Oficializando turma...';
              try {
                const res = await apiCall('aprovarResultadosLote', {
                  prova_id: activeGroup.prova_id,
                  turma_id: activeGroup.turma_id
                });
                showToast(`Turma oficializada! ${res.aprovados} resultado(s) publicados no Painel & Relatórios Oficiais.`, 'success', 4500);
                close();
                await ctx.refreshBootstrap();
                if (await loadData()) renderUI();
              } catch (err) {
                showToast(err.message, 'danger', 5000);
                btnConfirm.disabled = false;
                if (btnCancel) btnCancel.disabled = false;
                btnConfirm.innerHTML = `${icon('check-circle', { size: 15 })} Sim, Oficializar Turma`;
              }
            });
          }
        });
      });

      container.querySelector('#btn-reopen-turma')?.addEventListener('click', () => {
        openModal({
          title: 'Reabrir Turma Oficializada',
          bodyHtml: `
            <div class="alert-banner warning" style="margin-bottom:12px;">
              <span style="color:var(--warning-text);margin-top:1px;">${icon('alert-triangle', { size: 17 })}</span>
              <div style="font-size:12.5px;">
                <strong style="color:var(--warning-text);">Atenção:</strong> os resultados de <strong>${esc(trmObj?.nome_turma || activeGroup.turma_id)}</strong> serão removidos temporariamente de <strong>Resultados Oficiais</strong> (Painel & Relatórios) até que a turma seja oficializada novamente.
              </div>
            </div>
            <p style="margin:0 0 10px;font-size:13.5px;color:var(--text-secondary);">
              Após reabrir, a turma voltará ao status <strong>Pendente de Oficialização</strong> e os lançamentos poderão ser editados normalmente em <strong>Corrigir Provas</strong>.
            </p>
            <div class="field">
              <label>Motivo da reabertura (opcional)</label>
              <input class="input" id="reopen-motivo-inp" placeholder="Ex.: Ajuste de cartão ou presença de aluno" />
            </div>
          `,
          footerHtml: `
            <button type="button" class="btn" id="cancel-reopen">Cancelar</button>
            <button type="button" class="btn btn-warning" id="confirm-reopen">${icon('refresh', { size: 15 })} Sim, Reabrir Turma</button>
          `,
          onMount: (root, close) => {
            const btnCancel = root.querySelector('#cancel-reopen');
            const btnConfirm = root.querySelector('#confirm-reopen');
            btnCancel?.addEventListener('click', close);
            btnConfirm?.addEventListener('click', async () => {
              const motivo = root.querySelector('#reopen-motivo-inp')?.value.trim() || '';
              btnConfirm.disabled = true;
              if (btnCancel) btnCancel.disabled = true;
              btnConfirm.textContent = 'Reabrindo turma...';
              try {
                await apiCall('reabrirTurma', {
                  prova_id: activeGroup.prova_id,
                  turma_id: activeGroup.turma_id,
                  motivo
                });
                showToast('Turma reaberta! Agora ela está liberada para ajustes e nova oficialização.', 'warning', 4500);
                close();
                await ctx.refreshBootstrap();
                if (await loadData()) renderUI();
              } catch (err) {
                if (err.code === 'INVALID_ACTION') {
                  showToast('Atualize e republique o backend (Code.gs) no Google Apps Script para habilitar a reabertura de turmas.', 'danger', 6500);
                } else {
                  showToast(err.message, 'danger', 5000);
                }
                btnConfirm.disabled = false;
                if (btnCancel) btnCancel.disabled = false;
                btnConfirm.innerHTML = `${icon('refresh', { size: 15 })} Sim, Reabrir Turma`;
              }
            });
          }
        });
      });

      container.querySelectorAll('[data-inspect-res]').forEach((b) => {
        b.addEventListener('click', () => {
          if (!isApprover) return;
          const rec = activeGroup.itens.find((x) => x.registro_id === b.dataset.inspectRes);
          if (!rec) return;
          const aluno = alunosMap.get(String(rec.aluno_id));
          const list = safeJsonParse(rec.respostas_lidas_json, []);
          const areas = prvObj ? getProvaAreas(prvObj) : [];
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
                          <strong class="tabular-nums">${esc(formatQuestionLabel(areas, q.numero))}</strong>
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

function renderGroupDetail(group, { escolasMap, turmasMap, provasMap, alunosMap, isApprover }) {
  const escObj = escolasMap.get(group.escola_id);
  const trmObj = turmasMap.get(group.turma_id);
  const prvObj = provasMap.get(group.prova_id);

  const presentes = group.itens.filter((r) => r.situacao_prova === 'PRESENTE' && r.nota !== '');
  const mediaPresentes = presentes.length > 0
    ? presentes.reduce((s, r) => s + Number(r.nota || 0), 0) / presentes.length
    : null;

  const pctColeta = group.totalAtivos > 0 ? Math.min(100, Math.round((group.totalLancados / group.totalAtivos) * 100)) : 0;

  return `
    <div class="card-header">
      <div>
        <h3 class="card-title">${esc(trmObj?.nome_turma || group.turma_id)} — ${esc(escObj?.nome_escola || group.escola_id)}</h3>
        <p class="card-subtitle">${esc(prvObj?.titulo || group.prova_id)} • ${group.itens.length} envio(s) • ${group.ausentes} ausente(s)/transf.</p>
      </div>
      ${isApprover ? `
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${group.isHomologada ? `
            <button class="btn btn-warning" id="btn-reopen-turma">${icon('refresh', { size: 15 })} Reabrir Turma</button>
          ` : `
            ${group.hasOficiais ? `<button class="btn btn-sm" id="btn-reopen-turma" title="Remove registros parciais dos Oficiais para reiniciar a oficialização">${icon('refresh', { size: 14 })} Reabrir Turma</button>` : ''}
            <button class="btn btn-success" id="btn-approve-turma" ${!group.coletaConcluida ? 'disabled title="Disponível somente quando 100% dos alunos ativos forem lançados"' : ''}>
              ${icon('check-circle', { size: 15 })} Validar e Oficializar Turma
            </button>
          `}
        </div>
      ` : ''}
    </div>

    ${group.isHomologada ? `
      <div class="alert-banner info" style="margin-bottom:14px;">
        <span style="color:var(--success);margin-top:1px;">${icon('check-circle', { size: 17 })}</span>
        <div style="font-size:12.5px;">
          <strong>Turma Oficializada:</strong> os resultados desta turma já estão publicados no <strong>Painel & Relatórios Oficiais</strong>.${isApprover ? ' Caso precise corrigir algum aluno, clique em <strong>Reabrir Turma</strong>.' : ''}
        </div>
      </div>
    ` : !group.coletaConcluida ? `
      <div class="alert-banner warning" style="margin-bottom:14px;">
        <span style="color:var(--warning-text);margin-top:1px;">${icon('alert-triangle', { size: 17 })}</span>
        <div style="font-size:12.5px;">
          <strong>Coleta em andamento (${group.totalLancados} de ${group.totalAtivos} alunos ativos — faltam ${group.faltantes}):</strong>
          a oficialização da turma será liberada somente quando 100% dos alunos ativos estiverem lançados (presentes, ausentes ou transferidos).
        </div>
      </div>
    ` : isApprover ? `
      <div class="alert-banner info" style="margin-bottom:14px;">
        <span style="color:var(--accent);margin-top:1px;">${icon('info', { size: 17 })}</span>
        <div style="font-size:12.5px;">
          <strong>Pronta para Oficialização (100% coletada):</strong> todas as provas individuais abaixo já foram conferidas por quem corrigiu. Inspecione se desejar e clique em <strong>Validar e Oficializar Turma</strong> para enviar ao Painel & Relatórios Oficiais.
        </div>
      </div>
    ` : ''}

    <div class="grid grid-4" style="margin-bottom:14px;">
      <div class="kpi-card">
        <span class="kpi-label">Média (Presentes)</span>
        <span class="kpi-value">${mediaPresentes !== null ? formatNumber(mediaPresentes) : '-'}</span>
        <span class="kpi-foot">${presentes.length} presente(s)</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Coleta da Turma</span>
        <span class="kpi-value tabular-nums" style="color:${group.coletaConcluida ? 'var(--success)' : 'var(--warning)'};">${group.totalLancados}/${group.totalAtivos}</span>
        <span class="kpi-foot">${group.coletaConcluida ? '100% concluída' : `${pctColeta}% • falta(m) ${group.faltantes}`}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Coleta</span>
        <div style="margin-top:4px;">${group.st ? badgeForColeta(group.st.status_coleta) : '-'}</div>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Oficialização</span>
        <div style="margin-top:4px;">${group.st ? badgeForOficial(group.st.status_oficial) : badgeForOficial('PENDENTE')}</div>
      </div>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Aluno</th>
            <th>Situação / Origem</th>
            <th>Nota / %</th>
            <th>Conferência</th>
            <th>Ações</th>
          </tr>
        </thead>
        <tbody>
          ${group.itens.map((r) => {
            const aluno = alunosMap.get(String(r.aluno_id));
            const isMasked = r.situacao_prova === 'PRESENTE' && (r.nota === '' || r.nota === null || r.nota === undefined);
            const sitBadgeCls = r.situacao_prova === 'PRESENTE'
              ? 'badge-accent'
              : (r.situacao_prova === 'AUSENTE' ? 'badge-danger' : 'badge-neutral');
            const confBadge = r.status_validacao === 'REJEITADO'
              ? '<span class="badge badge-danger"><span class="badge-dot"></span>Rejeitado</span>'
              : r.situacao_prova === 'AUSENTE'
                ? '<span class="badge badge-danger"><span class="badge-dot"></span>Ausente</span>'
                : r.situacao_prova === 'TRANSFERIDO'
                  ? '<span class="badge badge-neutral"><span class="badge-dot"></span>Transferido</span>'
                  : '<span class="badge badge-success"><span class="badge-dot"></span>Aprovado</span>';
            return `
              <tr>
                <td>
                  <strong>${esc(aluno?.nome_completo || r.aluno_id)}</strong>
                  ${r.observacao_semed ? `<div style="font-size:11.5px;color:var(--danger);margin-top:3px;">Obs.: ${esc(r.observacao_semed)}</div>` : ''}
                </td>
                <td>
                  <span class="badge ${sitBadgeCls}">${esc(r.situacao_prova)}</span>
                  <span class="badge badge-neutral">${esc(r.origem_correcao)}</span>
                </td>
                <td class="tabular-nums">
                  ${r.situacao_prova !== 'PRESENTE'
                    ? '-'
                    : isMasked
                      ? `<span class="badge badge-warning">${icon('lock', { size: 12 })} Aguardando encerramento</span>`
                      : `<strong>${formatNumber(r.nota)}</strong> (${formatNumber(r.aproveitamento_pct, 1)}%)${r.acertos !== '' && r.acertos !== undefined ? `<div style="font-size:11.5px;color:var(--text-secondary);">Acertos: ${esc(r.acertos)} • Erros: ${esc(r.erros)}</div>` : ''}`}
                </td>
                <td>${confBadge}</td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    ${isApprover ? `<button class="btn btn-sm" data-inspect-res="${esc(r.registro_id)}" title="Ver marcações questão a questão">${icon('eye', { size: 14 })} Respostas</button>` : ''}
                    ${!isApprover && r.status_validacao === 'REJEITADO' ? `<button class="btn btn-sm btn-primary" data-fix-escola="${esc(r.registro_id)}">Re-corrigir</button>` : ''}
                    ${!isApprover && r.status_validacao !== 'REJEITADO' ? `<span style="font-size:12px;color:var(--text-secondary);">-</span>` : ''}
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
