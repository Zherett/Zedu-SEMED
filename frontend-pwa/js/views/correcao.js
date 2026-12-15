// ============================================================================
// Fluxo de Correção Híbrida: OMR por Câmera + Marcação Manual + Conferência
// - ADM / TECNICO_SEMED: Prova -> Escola -> Turma -> Aluno (grava direto em Oficiais)
// - ESCOLA: Prova -> Turma -> Aluno (envia para Resultados_Enviados / Validação)
// - Bloqueio de provas fechadas (ESCOLA só lança em EM_CORRECAO)
// - Suporte a PRESENTE, AUSENTE e TRANSFERIDO + edição 1-toque na conferência
// ============================================================================

import { apiCall } from '../api.js';
import { PERFIS, PROVA_STATUS_LABELS, getAlternativesForCount, getSerieLabel } from '../config.js';
import {
  cacheGet, cacheSet, enqueueOfflineResult,
  listLocalResultsByProvaTurma, removeLocalResult, removeSyncQueueByRegistro, saveLocalResult
} from '../offline-db.js';
import { openOmrScanner } from '../omr/camera-ui.js';
import { isSemedLayout } from '../omr/templates.js';
import { openPrintableAnswerSheet } from '../sheet-generator.js';
import { icon } from '../icons.js';
import {
  badgeForValidation, calcularMetricasLocal, calcularMetricasPorArea, esc, formatAreaRangeLabel,
  formatNumber, formatQuestionLabel, getAreaForQuestion, getProvaAreas, openModal, safeJsonParse,
  showToast
} from '../utils.js';

export async function renderCorrecaoView(container, ctx, preset = {}) {
  const { user, catalog } = ctx;
  const uid = user.usuario_id;
  const isEscola = user.perfil === PERFIS.ESCOLA;
  const isDirectOfficial = user.perfil === PERFIS.ADM || user.perfil === PERFIS.TECNICO_SEMED;

  const isAtiva = (obj) => obj && obj.ativa !== false && obj.ativa !== 'false';
  const escolas = (catalog.escolas || []).filter((e) => isAtiva(e) || String(e.escola_id) === String(preset.escolaId || user.escola_id));
  const provasAtivas = (catalog.provas || []).filter((p) => p.status !== 'RASCUNHO');

  const state = {
    provaId: preset.provaId || provasAtivas.find((p) => p.status === 'EM_CORRECAO')?.prova_id || provasAtivas[0]?.prova_id || '',
    escolaId: isEscola ? user.escola_id : (preset.escolaId || escolas[0]?.escola_id || ''),
    turmaId: preset.turmaId || '',
    loadedKey: '',
    filterStatus: 'TODOS',
    alunos: [],
    resultadosMap: new Map(),
    mode: 'HUB', // 'HUB' | 'MANUAL' | 'REVIEW'
    currentAluno: null,
    currentOrigem: 'MANUAL', // 'OMR' | 'MANUAL'
    currentRespostas: [], // [{ numero, marcada, lowConfidence? }]
    currentPreviewUrl: ''
  };

  function getSelectedProva() {
    return (catalog.provas || []).find((p) => p.prova_id === state.provaId) || null;
  }

  function getFilteredTurmas() {
    const prova = getSelectedProva();
    return (catalog.turmas || []).filter((t) => {
      if (!isAtiva(t) && String(t.turma_id) !== String(preset.turmaId || '')) return false;
      if (String(t.escola_id) !== String(state.escolaId)) return false;
      if (prova && prova.serie && String(t.serie) !== String(prova.serie)) return false;
      return true;
    });
  }

  function isAlunoAusente(aluno) {
    if (!aluno) return false;
    const r = state.resultadosMap.get(String(aluno.aluno_id));
    return Boolean(r && r.situacao_prova === 'AUSENTE');
  }

  async function syncTurmaCacheResult(alunoId, recordOrNull) {
    if (!state.provaId || !state.turmaId) return;
    const cacheKey = `USR_${uid}_TURMA_PKG_${state.provaId}__${state.turmaId}`;
    try {
      const cached = await cacheGet(cacheKey);
      if (!cached || !Array.isArray(cached.resultados_existentes)) return;
      const list = cached.resultados_existentes.filter((r) => String(r.aluno_id) !== String(alunoId));
      if (recordOrNull) list.push(recordOrNull);
      await cacheSet(cacheKey, { ...cached, resultados_existentes: list });
    } catch {
      // Cache secundário opcional; ignora falhas silenciosamente
    }
  }

  async function loadTurmaData() {
    if (!state.provaId || !state.turmaId) {
      state.alunos = [];
      state.resultadosMap = new Map();
      return;
    }

    const cacheKey = `USR_${uid}_TURMA_PKG_${state.provaId}__${state.turmaId}`;
    let alunosList = [];
    const rMap = new Map();
    let fetchedOnline = false;

    if (navigator.onLine) {
      try {
        const res = await apiCall('baixarPacoteOffline', {
          prova_id: state.provaId,
          turma_id: state.turmaId
        });
        alunosList = res.alunos || [];
        (res.resultados_existentes || []).forEach((r) => rMap.set(String(r.aluno_id), r));
        await cacheSet(cacheKey, res);
        fetchedOnline = true;
      } catch {
        const cached = await cacheGet(cacheKey);
        if (cached) {
          alunosList = cached.alunos || [];
          (cached.resultados_existentes || []).forEach((r) => rMap.set(String(r.aluno_id), r));
        }
      }
    } else {
      const cached = await cacheGet(cacheKey);
      if (cached) {
        alunosList = cached.alunos || [];
        (cached.resultados_existentes || []).forEach((r) => rMap.set(String(r.aluno_id), r));
      }
    }

    // Sobrepõe resultados locais pendentes da fila offline DO MESMO USUÁRIO
    const localRes = await listLocalResultsByProvaTurma(state.provaId, state.turmaId, uid);
    localRes.forEach((lr) => {
      if (lr.status_validacao === 'OFFLINE_PENDENTE' || (!fetchedOnline && !rMap.has(String(lr.aluno_id)))) {
        rMap.set(String(lr.aluno_id), lr);
      }
    });

    state.alunos = alunosList.sort((a, b) => String(a.nome_completo).localeCompare(String(b.nome_completo), 'pt-BR'));
    state.resultadosMap = rMap;
    state.loadedKey = `${state.provaId}__${state.turmaId}`;
  }

  async function render(opts = {}) {
    if (state.mode === 'MANUAL') {
      renderManualScreen();
      return;
    }
    if (state.mode === 'REVIEW') {
      renderReviewScreen();
      return;
    }
    await renderHubScreen(opts);
  }

  async function renderHubScreen({ forceReload = false } = {}) {
    const turmas = getFilteredTurmas();
    if (!turmas.some((t) => t.turma_id === state.turmaId)) {
      state.turmaId = turmas[0]?.turma_id || '';
    }
    const desiredKey = `${state.provaId}__${state.turmaId}`;
    if (forceReload || state.loadedKey !== desiredKey) {
      await loadTurmaData();
    }

    const prova = getSelectedProva();
    const escolaAtual = escolas.find((e) => String(e.escola_id) === String(state.escolaId))
      || (catalog.escolas || []).find((e) => String(e.escola_id) === String(state.escolaId));
    const turmaAtual = turmas.find((t) => String(t.turma_id) === String(state.turmaId));
    const unidadeInativa = Boolean((escolaAtual && !isAtiva(escolaAtual)) || (turmaAtual && !isAtiva(turmaAtual)));
    const provaBloqueadaEscola = Boolean(isEscola && prova && prova.status !== 'EM_CORRECAO');
    const turmaStatus = (ctx.catalog.status_turmas || []).find(
      (s) => String(s.prova_id) === String(state.provaId) && String(s.turma_id) === String(state.turmaId)
    );
    const turmaOficializada = Boolean(turmaStatus && turmaStatus.status_oficial === 'HOMOLOGADA');
    const alunosAtivos = state.alunos.filter((a) => a.situacao_matricula === 'ATIVO');
    const totalAtivos = alunosAtivos.length;
    const totalLancados = alunosAtivos.filter((a) => state.resultadosMap.has(String(a.aluno_id))).length;
    const pctColeta = totalAtivos > 0 ? Math.round((totalLancados / totalAtivos) * 100) : 0;

    const filteredAlunos = state.alunos.filter((a) => {
      const r = state.resultadosMap.get(String(a.aluno_id));
      if (state.filterStatus === 'PENDENTES') return a.situacao_matricula === 'ATIVO' && !r;
      if (state.filterStatus === 'CORRIGIDOS') return Boolean(r && r.situacao_prova === 'PRESENTE');
      if (state.filterStatus === 'AUSENTES') return Boolean(r && (r.situacao_prova === 'AUSENTE' || r.situacao_prova === 'TRANSFERIDO'));
      if (state.filterStatus === 'REJEITADOS') return Boolean(r && r.status_validacao === 'REJEITADO');
      return true;
    });

    container.innerHTML = `
      <div class="filter-bar">
        <div class="field">
          <label>Prova</label>
          <select class="select" id="cor-prova-sel">
            ${provasAtivas.length === 0 ? `<option value="">Nenhuma prova disponível</option>` : ''}
            ${provasAtivas.map((p) => `<option value="${esc(p.prova_id)}" ${p.prova_id === state.provaId ? 'selected' : ''}>${esc(p.titulo)} (${esc(getSerieLabel(p.serie))} • ${p.total_questoes}Q • ${esc(PROVA_STATUS_LABELS[p.status] || p.status)})</option>`).join('')}
          </select>
        </div>

        ${!isEscola ? `
          <div class="field">
            <label>Escola (Obrigatório para ADM / SEMED)</label>
            <select class="select" id="cor-escola-sel">
              ${escolas.map((e) => `<option value="${esc(e.escola_id)}" ${e.escola_id === state.escolaId ? 'selected' : ''}>${esc(e.nome_escola)}</option>`).join('')}
            </select>
          </div>
        ` : ''}

        <div class="field">
          <label>Turma (${prova ? esc(getSerieLabel(prova.serie)) : 'Série'})</label>
          <select class="select" id="cor-turma-sel">
            ${turmas.length === 0 ? `<option value="">Nenhuma turma desta série na escola</option>` : ''}
            ${turmas.map((t) => `<option value="${esc(t.turma_id)}" ${t.turma_id === state.turmaId ? 'selected' : ''}>${esc(t.nome_turma)}${t.turno ? ` (${esc(t.turno)})` : ''}</option>`).join('')}
          </select>
        </div>

        ${prova && state.turmaId ? `
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-sm" id="btn-download-offline" title="Baixar alunos e prova para corrigir sem internet">${icon('inbox-down', { size: 15 })} Salvar p/ Offline</button>
            <button class="btn btn-sm" id="btn-print-sheet">${icon(isSemedLayout(prova.layout_cartao_id) ? 'image' : 'printer', { size: 15 })} ${isSemedLayout(prova.layout_cartao_id) ? 'Cartão (PNG)' : 'Cartão A4'}</button>
          </div>
        ` : ''}
      </div>

      ${unidadeInativa ? `
        <div class="alert-banner danger" style="margin-bottom:14px;">
          <span style="color:var(--danger-text);margin-top:1px;">${icon('ban', { size: 17 })}</span>
          <div>
            <strong style="color:var(--danger-text);">Escola ou Turma Inativa</strong>
            <p style="margin:4px 0 0;font-size:13px;">
              Novos lançamentos e alterações de resultados estão bloqueados para unidades/turmas inativas.
            </p>
          </div>
        </div>
      ` : ''}

      ${provaBloqueadaEscola ? `
        <div class="alert-banner warning" style="margin-bottom:14px;">
          <span style="color:var(--warning-text);margin-top:1px;">${icon('lock', { size: 17 })}</span>
          <div>
            <strong style="color:var(--warning-text);">Prova com lançamento bloqueado para escolas (${esc(PROVA_STATUS_LABELS[prova.status] || prova.status)})</strong>
            <p style="margin:4px 0 0;font-size:13px;">
              ${prova.status === 'ENCERRADA'
                ? 'Esta prova já foi encerrada para lançamentos. O desempenho geral está disponível para consulta.'
                : 'O lançamento pelas escolas só é liberado quando o administrador altera o status da prova para <strong>Em Correção</strong>.'}
            </p>
          </div>
        </div>
      ` : ''}

      ${prova && state.turmaId && turmaOficializada ? `
        <div class="alert-banner info" style="margin-bottom:14px;align-items:center;">
          <span style="color:var(--success);margin-top:1px;">${icon('check-circle', { size: 17 })}</span>
          <div style="flex:1;">
            <strong>Turma Oficializada</strong>
            <p style="margin:4px 0 0;font-size:13px;">
              ${isDirectOfficial
                ? 'Os resultados desta turma já foram oficializados no Painel & Relatórios. Para editar algum aluno, clique em <strong>Reabrir Turma</strong> na tela Validar Envios.'
                : 'Os resultados desta turma já foram oficializados pela SEMED e estão bloqueados para alteração.'}
            </p>
          </div>
          ${isDirectOfficial ? `<button class="btn btn-sm btn-primary" id="btn-go-validacao">${icon('check-circle', { size: 14 })} Ir para Validar Envios</button>` : ''}
        </div>
      ` : ''}

      ${!prova || !state.turmaId ? `
        <div class="card">
          <p style="color:var(--text-secondary);margin:0;">Selecione uma prova e uma turma compatível para iniciar a correção.</p>
        </div>
      ` : `
        <div class="card" style="margin-bottom:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
            <div>
              <strong>Progresso da Coleta na Turma:</strong>
              <span class="tabular-nums">${totalLancados} de ${totalAtivos} alunos ativos (${pctColeta}%)</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              ${turmaOficializada ? `
                <span class="badge badge-success">${icon('check-circle', { size: 13 })} Turma Oficializada</span>
              ` : (totalAtivos > 0 && totalLancados >= totalAtivos) ? `
                <span class="badge badge-warning">${icon('clock', { size: 13 })} Coleta 100% — Aguardando Oficialização</span>
                ${isDirectOfficial ? `<button class="btn btn-sm btn-success" id="btn-go-validacao-ready">${icon('check-circle', { size: 14 })} Oficializar Turma</button>` : ''}
              ` : `
                <span class="badge badge-accent">${icon('clock', { size: 13 })} Envio p/ Oficialização da Turma</span>
              `}
            </div>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${pctColeta}%;"></div>
          </div>
          <div class="segmented-group" style="margin-top:12px;">
            ${[
              ['TODOS', `Todos (${state.alunos.length})`],
              ['PENDENTES', `Pendentes (${Math.max(0, totalAtivos - totalLancados)})`],
              ['CORRIGIDOS', 'Presentes'],
              ['AUSENTES', 'Ausentes / Transf.'],
              ['REJEITADOS', 'Rejeitados SEMED']
            ].map(([code, lbl]) => `
              <button class="segmented-btn ${state.filterStatus === code ? 'active' : ''}" data-filter-st="${code}">${lbl}</button>
            `).join('')}
          </div>
        </div>

        <div class="grid" style="gap:10px;">
          ${filteredAlunos.length === 0 ? `<div class="card" style="text-align:center;color:var(--text-secondary);">Nenhum aluno neste filtro.</div>` : ''}
          ${filteredAlunos.map((a) => {
            const r = state.resultadosMap.get(String(a.aluno_id));
            const isAusente = Boolean(r && r.situacao_prova === 'AUSENTE');
            const lockedOficial = Boolean(turmaOficializada || (r && r.oficializado === true));
            const canGrade = !lockedOficial && !provaBloqueadaEscola && !unidadeInativa;
            const isMaskedScore = r && r.situacao_prova === 'PRESENTE' && (r.nota === '' || r.nota === null || r.nota === undefined);
            const statusBadgeHtml = !r
              ? '<span class="badge badge-neutral">Pendente</span>'
              : isAusente
                ? ((r.status_validacao === 'OFFLINE_PENDENTE' || r.status_validacao === 'REJEITADO')
                    ? badgeForValidation(r.status_validacao)
                    : '')
                : badgeForValidation(r.status_validacao);
            return `
              <div class="card ${isAusente ? 'student-card-ausente' : ''}" style="padding:14px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
                <div style="min-width:220px;flex:1;">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <strong style="font-size:15px;">${esc(a.nome_completo)}</strong>
                    ${a.situacao_matricula !== 'ATIVO' ? `<span class="badge badge-neutral">Matr.: ${esc(a.situacao_matricula)}</span>` : ''}
                    ${statusBadgeHtml}
                  </div>
                  ${r ? `
                    <div style="font-size:12.5px;color:var(--text-secondary);margin-top:4px;" class="tabular-nums">
                      ${r.situacao_prova === 'AUSENTE'
                        ? 'Marcado como <strong>AUSENTE</strong> nesta prova (não entra como nota 0 na média).'
                        : r.situacao_prova === 'TRANSFERIDO'
                          ? 'Marcado como <strong>TRANSFERIDO</strong> nesta prova (não bloqueia fechamento nem entra na média).'
                          : isMaskedScore
                            ? `<span class="inline-icon-text">${icon('lock', { size: 13 })} <strong>Desempenho liberado ao encerrar a prova</strong> • ${esc(r.origem_correcao)}</span>`
                            : `Nota: <strong>${formatNumber(r.nota)}</strong> (${formatNumber(r.aproveitamento_pct, 1)}%)${r.acertos !== '' && r.acertos !== undefined ? ` • Acertos: <strong>${esc(r.acertos)}</strong> | Erros: <strong>${esc(r.erros)}</strong>` : ''} • ${esc(r.origem_correcao)}`}
                    </div>
                    ${r.status_validacao === 'REJEITADO' && r.observacao_semed ? `
                      <div style="margin-top:5px;font-size:12px;color:var(--danger-text);font-weight:700;">
                        Motivo SEMED: ${esc(r.observacao_semed)}
                      </div>
                    ` : ''}
                  ` : ''}
                </div>

                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                  ${lockedOficial ? (
                    isAusente
                      ? `<span class="badge badge-danger"><span class="badge-dot"></span>Ausente (Oficializado)</span>`
                      : `<span class="badge badge-success"><span class="badge-dot"></span>Oficializado</span>`
                  ) : canGrade ? `
                    <button class="btn btn-primary btn-sm" data-act="omr" data-alu="${esc(a.aluno_id)}" ${isAusente ? 'disabled aria-disabled="true" title="Indisponível enquanto o aluno estiver marcado como ausente"' : ''}>${icon('camera', { size: 15 })} Câmera (OMR)</button>
                    <button class="btn btn-sm" data-act="manual" data-alu="${esc(a.aluno_id)}" ${isAusente ? 'disabled aria-disabled="true" title="Indisponível enquanto o aluno estiver marcado como ausente"' : ''}>${icon('edit', { size: 14 })} Manual</button>
                    <button class="btn btn-sm ${isAusente ? 'btn-ausente-active' : ''}" data-act="ausente" data-alu="${esc(a.aluno_id)}" aria-pressed="${isAusente ? 'true' : 'false'}" title="${isAusente ? 'Aluno ausente — clique para marcar como presente novamente' : 'Marcar aluno como ausente nesta prova'}">Ausente</button>
                    <button class="btn btn-sm" data-act="transferido" data-alu="${esc(a.aluno_id)}">Transferido</button>
                  ` : `
                    <span class="badge badge-neutral">Somente leitura</span>
                  `}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `}
    `;

    container.querySelector('#cor-prova-sel')?.addEventListener('change', (e) => {
      state.provaId = e.target.value;
      state.turmaId = '';
      render();
    });
    container.querySelector('#cor-escola-sel')?.addEventListener('change', (e) => {
      state.escolaId = e.target.value;
      state.turmaId = '';
      render();
    });
    container.querySelector('#cor-turma-sel')?.addEventListener('change', (e) => {
      state.turmaId = e.target.value;
      render();
    });

    container.querySelectorAll('[data-filter-st]').forEach((b) => {
      b.addEventListener('click', () => {
        state.filterStatus = b.dataset.filterSt;
        render();
      });
    });

    const openValidacaoTurma = () => {
      ctx.navigate('validacao', {
        provaId: state.provaId,
        escolaId: state.escolaId,
        turmaId: state.turmaId
      });
    };
    container.querySelector('#btn-go-validacao')?.addEventListener('click', openValidacaoTurma);
    container.querySelector('#btn-go-validacao-ready')?.addEventListener('click', openValidacaoTurma);

    container.querySelector('#btn-download-offline')?.addEventListener('click', async () => {
      if (!navigator.onLine) {
        return showToast('Você está offline. Conecte-se para atualizar o pacote da turma.', 'warning');
      }
      const btn = container.querySelector('#btn-download-offline');
      btn.disabled = true;
      try {
        const res = await apiCall('baixarPacoteOffline', { prova_id: state.provaId, turma_id: state.turmaId });
        await cacheSet(`USR_${uid}_TURMA_PKG_${state.provaId}__${state.turmaId}`, res);
        const rMap = new Map();
        (res.resultados_existentes || []).forEach((r) => rMap.set(String(r.aluno_id), r));
        const localRes = await listLocalResultsByProvaTurma(state.provaId, state.turmaId, uid);
        localRes.forEach((lr) => {
          if (lr.status_validacao === 'OFFLINE_PENDENTE') {
            rMap.set(String(lr.aluno_id), lr);
          }
        });
        state.alunos = (res.alunos || []).sort((a, b) => String(a.nome_completo).localeCompare(String(b.nome_completo), 'pt-BR'));
        state.resultadosMap = rMap;
        state.loadedKey = `${state.provaId}__${state.turmaId}`;
        await render();
        showToast('Turma e prova atualizadas e salvas para correção offline!', 'success');
      } catch (err) {
        showToast(err.message, 'danger');
        btn.disabled = false;
      }
    });

    container.querySelector('#btn-print-sheet')?.addEventListener('click', () => {
      const escObj = escolas.find((x) => x.escola_id === state.escolaId);
      const trmObj = turmas.find((x) => x.turma_id === state.turmaId);
      openPrintableAnswerSheet(prova, {
        escolaNome: escObj?.nome_escola || '',
        turmaNome: trmObj ? `${trmObj.nome_turma} (${getSerieLabel(trmObj.serie)})` : ''
      });
    });

    container.querySelectorAll('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const aluno = state.alunos.find((x) => x.aluno_id === btn.dataset.alu);
        if (!aluno) return;
        const act = btn.dataset.act;
        if (act === 'omr') startOmrForAluno(aluno);
        else if (act === 'manual') startManualForAluno(aluno);
        else if (act === 'ausente') handleToggleAusente(aluno);
        else if (act === 'transferido') confirmMarkTransferido(aluno);
      });
    });
  }

  function startOmrForAluno(aluno) {
    if (isAlunoAusente(aluno)) {
      showToast(`${aluno.nome_completo} está marcado como ausente. Marque como presente primeiro para ler o cartão.`, 'warning');
      return;
    }
    const prova = getSelectedProva();
    state.currentAluno = aluno;
    openOmrScanner({
      alunoNome: aluno.nome_completo,
      prova,
      onResult: (omrRes) => {
        state.currentOrigem = 'OMR';
        state.currentRespostas = omrRes.respostas.map((r) => ({
          numero: r.numero,
          marcada: r.marcada,
          lowConfidence: Boolean(r.lowConfidence)
        }));
        state.currentPreviewUrl = omrRes.previewDataUrl || '';
        state.mode = 'REVIEW';
        if (omrRes.rotationDeg && omrRes.rotationDeg !== 0) {
          showToast(`Orientação da folha corrigida automaticamente (${omrRes.rotationDeg}°).`, 'info', 4500);
        }
        if (omrRes.uncertainCount > 0) {
          showToast(`${omrRes.uncertainCount} questão(ões) com leitura incerta/rasura destacada(s) em amarelo para revisão.`, 'warning', 5000);
        }
        if (Array.isArray(omrRes.extraMarkedSlots) && omrRes.extraMarkedSlots.length > 0) {
          showToast(`Aviso: marcação fora da faixa da prova ignorada (${omrRes.extraMarkedSlots.slice(0, 4).join(', ')}).`, 'info', 5000);
        }
        render();
      },
      onSwitchManual: () => startManualForAluno(aluno),
      onCancel: () => {}
    });
  }

  function startManualForAluno(aluno) {
    if (isAlunoAusente(aluno)) {
      showToast(`${aluno.nome_completo} está marcado como ausente. Marque como presente primeiro para lançar respostas.`, 'warning');
      return;
    }
    const prova = getSelectedProva();
    const totalQ = Number(prova.total_questoes || 20);
    const existing = state.resultadosMap.get(String(aluno.aluno_id));
    const parsedPrev = existing && existing.situacao_prova === 'PRESENTE'
      ? safeJsonParse(existing.respostas_lidas_json, [])
      : [];
    const prevMap = new Map(parsedPrev.map((r) => [Number(r.numero), String(r.marcada)]));

    state.currentAluno = aluno;
    state.currentOrigem = 'MANUAL';
    state.currentPreviewUrl = '';
    state.currentRespostas = Array.from({ length: totalQ }, (_, i) => ({
      numero: i + 1,
      marcada: prevMap.get(i + 1) || '',
      lowConfidence: false
    }));
    state.mode = 'MANUAL';
    render();
  }

  function renderManualScreen() {
    const prova = getSelectedProva();
    const letters = getAlternativesForCount(prova.alternativas_qtd);
    const areas = getProvaAreas(prova);
    const totalQ = state.currentRespostas.length;
    const filledCount = state.currentRespostas.filter((r) => Boolean(r.marcada)).length;
    const missingCount = totalQ - filledCount;
    const pct = Math.round((filledCount / totalQ) * 100);

    let lastAreaKey = '';
    const questionsHtml = state.currentRespostas.map((r, idx) => {
      const area = areas.length > 1 ? getAreaForQuestion(areas, r.numero) : null;
      const areaKey = area ? `${area.nome}__${area.inicio}` : '';
      const areaBanner = area && areaKey !== lastAreaKey
        ? `<div style="display:flex;align-items:center;gap:8px;padding:7px 12px;margin:10px 0 6px;border-radius:8px;background:var(--bg-elevated);border-left:4px solid ${esc(area.cor_hex)};font-size:12.5px;font-weight:800;">
            <span style="width:9px;height:9px;border-radius:50%;background:${esc(area.cor_hex)};display:inline-block;"></span>
            <span>${esc(area.nome)}</span>
            <span style="margin-left:auto;font-size:11.5px;color:var(--text-secondary);font-weight:600;">${esc(formatAreaRangeLabel(area))}</span>
          </div>`
        : '';
      lastAreaKey = areaKey;
      const qLabel = formatQuestionLabel(areas, r.numero);
      return `
        ${areaBanner}
        <div class="question-row ${r.marcada ? 'answered' : ''}" id="q-row-${r.numero}">
          <div class="q-num">${esc(qLabel)}</div>
          <div class="bubble-group">
            ${letters.map((l) => `
              <button type="button" class="bubble-btn ${r.marcada === l ? 'selected' : ''}"
                data-qidx="${idx}" data-val="${l}" aria-label="Questão ${esc(qLabel)} alternativa ${l}">${l}</button>
            `).join('')}
          </div>
          <div class="special-group">
            <button type="button" class="chip-btn ${r.marcada === 'BRANCO' ? 'selected-branco' : ''}"
              data-qidx="${idx}" data-val="BRANCO" title="Aluno não marcou nenhuma alternativa">Em Branco</button>
            <button type="button" class="chip-btn ${r.marcada === 'ANULADA' ? 'selected-anulada' : ''}"
              data-qidx="${idx}" data-val="ANULADA" title="Aluno marcou 2 ou mais alternativas na mesma questão">Anulada</button>
          </div>
        </div>
      `;
    }).join('');

    container.innerHTML = `
      <div class="manual-sticky-head">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
          <div>
            <button class="btn btn-ghost btn-sm" id="man-back-hub" style="padding:0 6px;min-height:30px;">${icon('arrow-left', { size: 14 })} Voltar à Turma</button>
            <div style="font-weight:800;font-size:16px;">${esc(state.currentAluno.nome_completo)}</div>
            <div style="font-size:12px;color:var(--text-secondary);">${esc(prova.titulo)} • ${totalQ} questões (${letters.join('–')})</div>
          </div>
          <div style="text-align:right;">
            <div class="tabular-nums inline-icon-text" style="font-weight:700;font-size:13.5px;color:${missingCount === 0 ? 'var(--success-text)' : 'var(--warning-text)'};">
              ${filledCount}/${totalQ} preenchidas ${missingCount > 0 ? `(faltam ${missingCount})` : `${icon('check-circle', { size: 15 })} Completo`}
            </div>
            ${missingCount > 0 ? `<div><button class="btn btn-sm" id="btn-jump-pending" style="margin-top:4px;">${icon('arrow-down', { size: 14 })} Próxima pendente</button></div>` : ''}
          </div>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%;"></div></div>
        <div style="font-size:11.5px;color:var(--text-secondary);margin-top:6px;">
          <strong>Regras:</strong> use <strong>Em Branco</strong> quando o aluno não marcou nenhuma opção; use <strong>Anulada</strong> quando o aluno marcou 2 ou mais opções na mesma questão.
        </div>
      </div>

      <div id="manual-questions-list">
        ${questionsHtml}
      </div>

      <div class="manual-sticky-foot">
        <div class="inline-icon-text" style="font-size:13px;font-weight:700;color:${missingCount === 0 ? 'var(--success-text)' : 'var(--warning-text)'};">
          ${missingCount === 0
            ? `${icon('check-circle', { size: 16 })} Todas as questões definidas. Pronto para conferir!`
            : `${icon('alert-triangle', { size: 16 })} Bloqueado: faltam ${missingCount} questão(ões) para preencher.`}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn" id="man-switch-omr">${icon('camera', { size: 15 })} Trocar p/ Câmera</button>
          <button class="btn ${missingCount === 0 ? 'btn-primary' : 'btn-warning'}" id="man-finish-btn">
            ${missingCount === 0 ? `Conferir Resultado ${icon('arrow-right', { size: 15 })}` : `Faltam ${missingCount} questões`}
          </button>
        </div>
      </div>
    `;

    const scrollToFirstPending = () => {
      const first = state.currentRespostas.find((r) => !r.marcada);
      if (!first) return;
      const el = container.querySelector(`#q-row-${first.numero}`);
      if (el) {
        el.classList.add('pending-highlight');
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => el.classList.remove('pending-highlight'), 2200);
      }
    };

    container.querySelector('#man-back-hub').addEventListener('click', () => {
      state.mode = 'HUB';
      render();
    });
    container.querySelector('#btn-jump-pending')?.addEventListener('click', scrollToFirstPending);
    container.querySelector('#man-switch-omr').addEventListener('click', () => startOmrForAluno(state.currentAluno));

    container.querySelectorAll('[data-qidx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.qidx);
        state.currentRespostas[idx].marcada = btn.dataset.val;
        renderManualScreen();
      });
    });

    container.querySelector('#man-finish-btn').addEventListener('click', () => {
      if (missingCount > 0) {
        showToast(`Preencha todas as questões antes de concluir (faltam ${missingCount}).`, 'warning');
        scrollToFirstPending();
        return;
      }
      state.mode = 'REVIEW';
      render();
    });
  }

  function renderReviewScreen() {
    const prova = getSelectedProva();
    const letters = getAlternativesForCount(prova.alternativas_qtd);
    const areas = getProvaAreas(prova);
    const metrics = calcularMetricasLocal(prova, 'PRESENTE', state.currentRespostas);
    const showGabDetails = !isEscola && metrics.gabaritoDisponivel;
    const areaMetrics = showGabDetails && areas.length > 1 ? calcularMetricasPorArea(prova, metrics.detalhes) : [];

    container.innerHTML = `
      <div class="card" style="margin-bottom:14px;">
        <div class="card-header">
          <div>
            <h3 class="card-title">Conferência — ${esc(state.currentAluno.nome_completo)}</h3>
            <p class="card-subtitle">
              ${esc(prova.titulo)} • Origem: <strong>${esc(state.currentOrigem)}</strong> •
              Destino: <strong>Fila de Oficialização da Turma</strong> (ao salvar, você aprova esta prova individual)
            </p>
          </div>
          <span class="badge ${navigator.onLine ? 'badge-success' : 'badge-warning'}">
            <span class="badge-dot"></span>${navigator.onLine ? 'Envio Imediato' : 'Salvará na Fila Offline'}
          </span>
        </div>

        ${showGabDetails ? `
          <div class="grid grid-4" style="margin-bottom:14px;">
            <div class="kpi-card">
              <span class="kpi-label">Nota</span>
              <span class="kpi-value" style="color:var(--accent);">${formatNumber(metrics.nota)}</span>
              <span class="kpi-foot">Máxima: ${esc(prova.nota_maxima)}</span>
            </div>
            <div class="kpi-card">
              <span class="kpi-label">Aproveitamento</span>
              <span class="kpi-value" style="color:var(--success);">${formatNumber(metrics.aproveitamento_pct, 1)}%</span>
              <span class="kpi-foot">Validado e recalculado no servidor</span>
            </div>
            <div class="kpi-card">
              <span class="kpi-label">Acertos / Erros</span>
              <span class="kpi-value">${metrics.acertos} / ${metrics.erros}</span>
              <span class="kpi-foot">Total: ${prova.total_questoes} questões</span>
            </div>
            <div class="kpi-card">
              <span class="kpi-label">Branco / Anuladas</span>
              <span class="kpi-value">${metrics.em_branco} / ${metrics.anuladas}</span>
              <span class="kpi-foot">Anulada = 2+ marcações do aluno</span>
            </div>
          </div>
        ` : `
          <div class="grid grid-2" style="margin-bottom:14px;">
            <div class="kpi-card">
              <span class="kpi-label">Desempenho</span>
              <span class="kpi-value" style="font-size:17px;color:var(--text-secondary);">${icon('lock', { size: 15 })} Disponível ao encerrar</span>
              <span class="kpi-foot">Nota e totais são liberados após o encerramento da prova pela SEMED</span>
            </div>
            <div class="kpi-card">
              <span class="kpi-label">Branco / Anuladas</span>
              <span class="kpi-value">${metrics.em_branco} / ${metrics.anuladas}</span>
              <span class="kpi-foot">Total: ${prova.total_questoes} questões • Anulada = 2+ marcações</span>
            </div>
          </div>
        `}

        ${areaMetrics.length > 1 ? `
          <div style="margin-bottom:14px;">
            <div style="font-size:12.5px;font-weight:700;margin-bottom:6px;color:var(--text-secondary);">Desempenho por Matéria:</div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(180px, 1fr));gap:8px;">
              ${areaMetrics.map((am) => `
                <div style="padding:10px 12px;border-radius:10px;background:var(--bg-elevated);border:1px solid var(--border);border-left:4px solid ${esc(am.cor_hex)};">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                    <strong style="font-size:13px;">${esc(am.nome)}</strong>
                    <span style="font-size:11px;color:var(--text-secondary);">${esc(formatAreaRangeLabel(am))}</span>
                  </div>
                  <div class="tabular-nums" style="font-size:15px;font-weight:800;margin-top:4px;">
                    ${am.gabaritoDisponivel ? `${am.acertos}/${am.total_questoes} (${formatNumber(am.aproveitamento_pct, 1)}%)` : `<span class="inline-icon-text">${icon('lock', { size: 13 })} Sigiloso</span>`}
                  </div>
                  ${am.gabaritoDisponivel ? `<div style="font-size:11px;color:var(--text-secondary);">Nota equiv.: ${formatNumber(am.nota_equivalente)}</div>` : ''}
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${state.currentPreviewUrl ? `
          <details style="margin-bottom:14px;" open>
            <summary style="cursor:pointer;font-weight:700;font-size:13px;margin-bottom:8px;display:inline-flex;align-items:center;gap:6px;">
              ${icon('image', { size: 15 })} Folha Retificada pelo OMR (Verde = lida | Amarelo = dúvida | Vermelho = 2+ marcações)
            </summary>
            <img src="${state.currentPreviewUrl}" alt="Prévia OMR" style="max-width:300px;width:100%;border-radius:10px;border:1px solid var(--border);" />
          </details>
        ` : ''}

        <div style="margin-bottom:8px;font-size:13px;font-weight:700;">
          Grade Revisável por Questão (toque em qualquer questão para escolher a resposta em 1 toque):
        </div>
        <div class="review-grid">
          ${state.currentRespostas.map((r, idx) => {
            const det = showGabDetails ? metrics.detalhes[idx] : null;
            const qArea = areas.length > 1 ? getAreaForQuestion(areas, r.numero) : null;
            const cls = r.lowConfidence
              ? 'warn'
              : (r.marcada === 'BRANCO' ? 'blank' : (r.marcada === 'ANULADA' ? 'err' : (showGabDetails && det?.acertou === true ? 'ok' : (showGabDetails && det?.acertou === false ? 'err' : ''))));
            const qLabel = formatQuestionLabel(areas, r.numero);
            return `
              <button type="button" class="review-chip ${cls}" data-rev-idx="${idx}" ${qArea ? `style="border-top:3px solid ${esc(qArea.cor_hex)};"` : ''}>
                <div style="display:flex;justify-content:space-between;align-items:center;width:100%;">
                  <strong class="tabular-nums">${esc(qLabel)}</strong>
                  <span class="inline-icon-text" style="font-size:11px;">${r.lowConfidence ? `${icon('alert-triangle', { size: 12 })} Revisar` : (showGabDetails && det?.acertou === true ? icon('check', { size: 13 }) : (showGabDetails && det?.acertou === false ? icon('x', { size: 13 }) : ''))}</span>
                </div>
                ${qArea ? `<div style="font-size:10px;color:var(--text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;width:100%;">${esc(qArea.nome)}</div>` : ''}
                <div style="font-size:15px;font-weight:800;">${esc(r.marcada)}</div>
                ${showGabDetails ? `<div style="font-size:11px;color:var(--text-secondary);">Gab: ${esc(det?.correta)}</div>` : ''}
              </button>
            `;
          }).join('')}
        </div>
      </div>

      <div class="manual-sticky-foot">
        <button class="btn" id="rev-redo-btn">${state.currentOrigem === 'OMR' ? `${icon('camera', { size: 15 })} Reescanear` : `${icon('edit', { size: 14 })} Voltar e Refazer`}</button>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-primary" id="rev-save-btn">${icon('save', { size: 15 })} Aprovar e Salvar</button>
          <button class="btn btn-success" id="rev-save-next-btn">${icon('save', { size: 15 })} Aprovar e Próximo Aluno ${icon('arrow-right', { size: 15 })}</button>
        </div>
      </div>
    `;

    // Seletor direto 1-toque para correção rápida na conferência
    container.querySelectorAll('[data-rev-idx]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const idx = Number(chip.dataset.revIdx);
        const cur = state.currentRespostas[idx];
        const qLabel = formatQuestionLabel(areas, cur.numero);
        openModal({
          title: `Ajustar ${qLabel}`,
          bodyHtml: `
            <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin:8px 0 14px;">
              ${letters.map((l) => `
                <button type="button" class="bubble-btn ${cur.marcada === l ? 'selected' : ''}" data-pick-val="${l}">${l}</button>
              `).join('')}
            </div>
            <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
              <button type="button" class="chip-btn ${cur.marcada === 'BRANCO' ? 'selected-branco' : ''}" data-pick-val="BRANCO">Em Branco (0 marcações)</button>
              <button type="button" class="chip-btn ${cur.marcada === 'ANULADA' ? 'selected-anulada' : ''}" data-pick-val="ANULADA">Anulada (2+ marcações)</button>
            </div>
          `,
          onMount: (root, close) => {
            root.querySelectorAll('[data-pick-val]').forEach((b) => {
              b.addEventListener('click', () => {
                cur.marcada = b.dataset.pickVal;
                cur.lowConfidence = false;
                close();
                renderReviewScreen();
              });
            });
          }
        });
      });
    });

    container.querySelector('#rev-redo-btn').addEventListener('click', () => {
      state.currentPreviewUrl = ''; // Descarta imagem temporária da RAM
      if (state.currentOrigem === 'OMR') {
        startOmrForAluno(state.currentAluno);
      } else {
        state.mode = 'MANUAL';
        render();
      }
    });

    const persistAndAdvance = async (goNext) => {
      const btn1 = container.querySelector('#rev-save-btn');
      const btn2 = container.querySelector('#rev-save-next-btn');
      btn1.disabled = true;
      btn2.disabled = true;

      const ok = await saveStudentResult({
        aluno: state.currentAluno,
        situacaoProva: 'PRESENTE',
        origemCorrecao: state.currentOrigem,
        respostas: state.currentRespostas.map((r) => ({ numero: r.numero, marcada: r.marcada })),
        metrics
      });

      if (!ok) {
        btn1.disabled = false;
        btn2.disabled = false;
        return;
      }

      // Descarta imagem temporária imediatamente após aprovação/salvamento
      state.currentPreviewUrl = '';

      if (goNext) {
        const nextPending = state.alunos.find(
          (a) => a.situacao_matricula === 'ATIVO' &&
            a.aluno_id !== state.currentAluno.aluno_id &&
            !state.resultadosMap.has(String(a.aluno_id))
        );
        if (nextPending) {
          if (state.currentOrigem === 'OMR') {
            state.mode = 'HUB';
            await render();
            startOmrForAluno(nextPending);
          } else {
            startManualForAluno(nextPending);
          }
          return;
        }
        showToast('Todos os alunos ativos desta turma já foram lançados!', 'success', 4500);
      }

      state.mode = 'HUB';
      await render();
    };

    container.querySelector('#rev-save-btn').addEventListener('click', () => persistAndAdvance(false));
    container.querySelector('#rev-save-next-btn').addEventListener('click', () => persistAndAdvance(true));
  }

  function handleToggleAusente(aluno) {
    const existing = state.resultadosMap.get(String(aluno.aluno_id));
    const currentlyAusente = Boolean(existing && existing.situacao_prova === 'AUSENTE');

    if (currentlyAusente) {
      openModal({
        title: 'Marcar aluno como presente',
        bodyHtml: `
          <p style="margin:0 0 10px;font-size:14px;">
            Deseja marcar <strong>${esc(aluno.nome_completo)}</strong> como <strong>presente</strong> novamente nesta prova?
          </p>
          <p style="margin:0;font-size:12.5px;color:var(--text-secondary);">
            Ao confirmar, a marcação de ausência será removida e os botões de leitura por câmera (OMR) e marcação manual voltarão a ficar disponíveis para este aluno.
          </p>
        `,
        footerHtml: `
          <button type="button" class="btn" id="modal-pres-cancel">Cancelar</button>
          <button type="button" class="btn btn-success" id="modal-pres-confirm">Sim, marcar como presente</button>
        `,
        onMount: (root, close) => {
          const btnCancel = root.querySelector('#modal-pres-cancel');
          const btnConfirm = root.querySelector('#modal-pres-confirm');
          btnCancel?.addEventListener('click', close);
          btnConfirm?.addEventListener('click', async () => {
            btnConfirm.disabled = true;
            if (btnCancel) btnCancel.disabled = true;
            btnConfirm.textContent = 'Salvando...';
            const ok = await revertAlunoAusente(aluno);
            if (ok) {
              close();
              await render();
            } else {
              btnConfirm.disabled = false;
              if (btnCancel) btnCancel.disabled = false;
              btnConfirm.textContent = 'Sim, marcar como presente';
            }
          });
        }
      });
      return;
    }

    const existingPresente = Boolean(existing && existing.situacao_prova === 'PRESENTE');
    openModal({
      title: 'Marcar aluno como ausente',
      bodyHtml: `
        <p style="margin:0 0 10px;font-size:14px;">
          Deseja realmente marcar <strong>${esc(aluno.nome_completo)}</strong> como <strong>ausente</strong> nesta prova?
        </p>
        <p style="margin:0;font-size:12.5px;color:var(--text-secondary);">
          Enquanto estiver ausente, a leitura por câmera (OMR) e a marcação manual das questões ficarão indisponíveis, e o aluno não entrará como nota 0 na média dos presentes.
        </p>
        ${existingPresente ? `
          <div class="alert-banner warning" style="margin-top:12px;">
            <span style="color:var(--warning-text);margin-top:1px;">${icon('alert-triangle', { size: 17 })}</span>
            <div style="font-size:12.5px;">
              <strong>Atenção:</strong> este aluno já possui respostas lançadas nesta prova. Confirmar a ausência substituirá o lançamento atual.
            </div>
          </div>
        ` : ''}
      `,
      footerHtml: `
        <button type="button" class="btn" id="modal-aus-cancel">Cancelar</button>
        <button type="button" class="btn btn-danger" id="modal-aus-confirm">Sim, marcar como ausente</button>
      `,
      onMount: (root, close) => {
        const btnCancel = root.querySelector('#modal-aus-cancel');
        const btnConfirm = root.querySelector('#modal-aus-confirm');
        btnCancel?.addEventListener('click', close);
        btnConfirm?.addEventListener('click', async () => {
          btnConfirm.disabled = true;
          if (btnCancel) btnCancel.disabled = true;
          btnConfirm.textContent = 'Salvando...';
          const ok = await saveStudentResult({
            aluno,
            situacaoProva: 'AUSENTE',
            origemCorrecao: 'MANUAL',
            respostas: [],
            metrics: { nota: '', aproveitamento_pct: '' }
          });
          if (ok) {
            close();
            await render();
          } else {
            btnConfirm.disabled = false;
            if (btnCancel) btnCancel.disabled = false;
            btnConfirm.textContent = 'Sim, marcar como ausente';
          }
        });
      }
    });
  }

  function confirmMarkTransferido(aluno) {
    openModal({
      title: 'Marcar aluno como transferido',
      bodyHtml: `
        <p style="margin:0 0 10px;font-size:14px;">
          Deseja marcar <strong>${esc(aluno.nome_completo)}</strong> como <strong>transferido</strong> nesta prova?
        </p>
        <p style="margin:0;font-size:12.5px;color:var(--text-secondary);">
          Ele não bloqueará o fechamento da turma nem entrará na média dos presentes.
        </p>
      `,
      footerHtml: `
        <button type="button" class="btn" id="modal-trf-cancel">Cancelar</button>
        <button type="button" class="btn btn-primary" id="modal-trf-confirm">Confirmar transferência</button>
      `,
      onMount: (root, close) => {
        const btnCancel = root.querySelector('#modal-trf-cancel');
        const btnConfirm = root.querySelector('#modal-trf-confirm');
        btnCancel?.addEventListener('click', close);
        btnConfirm?.addEventListener('click', async () => {
          btnConfirm.disabled = true;
          if (btnCancel) btnCancel.disabled = true;
          btnConfirm.textContent = 'Salvando...';
          const ok = await saveStudentResult({
            aluno,
            situacaoProva: 'TRANSFERIDO',
            origemCorrecao: 'MANUAL',
            respostas: [],
            metrics: { nota: '', aproveitamento_pct: '' }
          });
          if (ok) {
            close();
            await render();
          } else {
            btnConfirm.disabled = false;
            if (btnCancel) btnCancel.disabled = false;
            btnConfirm.textContent = 'Confirmar transferência';
          }
        });
      }
    });
  }

  async function revertAlunoAusente(aluno) {
    const existing = state.resultadosMap.get(String(aluno.aluno_id));
    const registroId = `${state.provaId}__${aluno.aluno_id}`;
    const localKey = `${uid}__${registroId}`;

    if (!navigator.onLine) {
      if (existing?.status_validacao === 'OFFLINE_PENDENTE') {
        await removeSyncQueueByRegistro(registroId, uid);
        await removeLocalResult(localKey);
        await removeLocalResult(registroId);
        state.resultadosMap.delete(String(aluno.aluno_id));
        await syncTurmaCacheResult(aluno.aluno_id, null);
        await ctx.updateSyncIndicator();
        showToast(`${aluno.nome_completo} marcado como presente novamente!`, 'success');
        return true;
      }
      showToast('Sem internet: conecte-se para marcar este aluno como presente no servidor.', 'warning', 4500);
      return false;
    }

    try {
      await apiCall('reverterAusencia', {
        prova_id: state.provaId,
        aluno_id: aluno.aluno_id
      });
      const removedPending = await removeSyncQueueByRegistro(registroId, uid);
      if (removedPending > 0) {
        await ctx.updateSyncIndicator();
      }
      await removeLocalResult(localKey);
      await removeLocalResult(registroId);
      state.resultadosMap.delete(String(aluno.aluno_id));
      await syncTurmaCacheResult(aluno.aluno_id, null);
      showToast(`${aluno.nome_completo} marcado como presente novamente!`, 'success');
      ctx.refreshBootstrap().catch(() => {});
      return true;
    } catch (err) {
      if (err.code === 'INVALID_ACTION') {
        showToast('Atualize e republique o backend (Code.gs) no Google Apps Script para habilitar o retorno de aluno ausente para presente.', 'danger', 6500);
      } else {
        showToast(err.message, 'danger', 5000);
      }
      return false;
    }
  }

  async function saveStudentResult({ aluno, situacaoProva, origemCorrecao, respostas, metrics }) {
    const prova = getSelectedProva();
    const turmas = getFilteredTurmas();
    const turma = turmas.find((t) => t.turma_id === state.turmaId);

    const itemPayload = {
      prova_id: state.provaId,
      aluno_id: aluno.aluno_id,
      situacao_prova: situacaoProva,
      origem_correcao: origemCorrecao,
      respostas
    };

    const meta = {
      aluno_nome: aluno.nome_completo,
      prova_titulo: prova?.titulo || '',
      turma_id: state.turmaId,
      turma_nome: turma?.nome_turma || '',
      escola_id: state.escolaId,
      nota: metrics?.nota ?? '',
      aproveitamento_pct: metrics?.aproveitamento_pct ?? ''
    };

    if (navigator.onLine) {
      try {
        const res = await apiCall('enviarResultadosLote', {
          origem: 'ONLINE',
          itens: [itemPayload]
        });
        const first = res.itens?.[0];
        if (first && !first.ok) {
          showToast(first.error || 'Registro rejeitado pelo servidor.', 'danger', 5000);
          return false;
        }
        if (first?.resultado) {
          await saveLocalResult(first.resultado, uid);
          state.resultadosMap.set(String(aluno.aluno_id), first.resultado);
          await syncTurmaCacheResult(aluno.aluno_id, first.resultado);
        }
        // Remove qualquer rascunho offline antigo da fila para este aluno/prova (evita sobrescrita reversa)
        const removedPending = await removeSyncQueueByRegistro(`${state.provaId}__${aluno.aluno_id}`, uid);
        if (removedPending > 0) {
          await ctx.updateSyncIndicator();
        }
        showToast(
          situacaoProva === 'AUSENTE'
            ? `${aluno.nome_completo} marcado como ausente.`
            : situacaoProva === 'TRANSFERIDO'
              ? `${aluno.nome_completo} marcado como transferido.`
              : `Correção aprovada e salva (${aluno.nome_completo})! Aguardando oficialização da turma.`,
          'success'
        );
        ctx.refreshBootstrap().catch(() => {});
        return true;
      } catch (err) {
        if (err.code !== 'NETWORK_ERROR') {
          showToast(err.message, 'danger', 5000);
          return false;
        }
      }
    }

    await enqueueOfflineResult(itemPayload, meta, user);
    await ctx.updateSyncIndicator();
    state.resultadosMap.set(String(aluno.aluno_id), {
      registro_id: `${state.provaId}__${aluno.aluno_id}`,
      aluno_id: aluno.aluno_id,
      situacao_prova: situacaoProva,
      origem_correcao: origemCorrecao,
      respostas_lidas_json: JSON.stringify(respostas || []),
      nota: meta.nota,
      aproveitamento_pct: meta.aproveitamento_pct,
      status_validacao: 'OFFLINE_PENDENTE'
    });
    showToast(`Sem internet: salvo na fila offline local (${aluno.nome_completo}).`, 'warning', 4500);
    return true;
  }

  await render();
}
