// ============================================================================
// Painel Gerencial e Pedagógico (Desktop & Mobile)
// - Filtros locais instantâneos (zero re-fetch em Escopo/Zona/Ano/Série/Turma/Busca)
// - Ordenação segura para nota 0.00 acima de AUSENTE
// - Exportação CSV protegida contra Formula Injection + Impressão/PDF
// ============================================================================

import { apiCall } from '../api.js';
import {
  renderHorizontalBars, renderProficiencyBands, renderQuestionDiagnostics
} from '../charts.js';
import { PERFIS, SERIES_LIST, getSerieLabel } from '../config.js';
import { icon, renderKpiSparkline } from '../icons.js';
import {
  badgeForColeta, badgeForOficial, calcularMetricasPorArea, esc, exportToCsv,
  formatAreaRangeLabel, formatNumber, getAreaForQuestion, getProvaAreas, normalizeName, safeJsonParse, showToast
} from '../utils.js';

export function compareResultScoreDesc(a, b) {
  const score = (r) => (r.nota === '' || r.nota === null || r.nota === undefined ? -1 : Number(r.nota));
  return score(b) - score(a);
}

export async function renderDashboardView(container, ctx) {
  const { user, catalog } = ctx;
  const isEscola = user.perfil === PERFIS.ESCOLA;

  const escolas = catalog.escolas || [];
  const turmas = catalog.turmas || [];
  const provas = catalog.provas || [];

  const anosDisponiveis = Array.from(new Set(
    [...provas.map((p) => String(p.ano_letivo || '')), ...turmas.map((t) => String(t.ano_letivo || ''))]
      .filter(Boolean)
  )).sort((a, b) => Number(b) - Number(a));

  const filters = {
    escopo: 'OFICIAIS', // 'OFICIAIS' | 'PREVIA'
    ano_letivo: '',
    prova_id: provas[0]?.prova_id || '',
    materia_key: '',
    zona: '',
    escola_id: isEscola ? user.escola_id : '',
    serie: '',
    turma_id: '',
    busca_aluno: ''
  };

  let rawData = { enviados: [], oficiais: [], status_turmas: [], alunos: [] };

  async function loadResults() {
    try {
      rawData = await apiCall('listarResultados', {
        prova_id: filters.prova_id,
        escola_id: filters.escola_id,
        incluir_alunos: true
      });
    } catch (err) {
      showToast(err.message, 'danger');
    }
  }

  function renderDashboardBody() {
    const bodySlot = container.querySelector('#dash-body-slot');
    if (!bodySlot) return;

    const escolasMap = new Map(escolas.map((e) => [String(e.escola_id), e]));
    const turmasMap = new Map(turmas.map((t) => [String(t.turma_id), t]));
    const provasMap = new Map(provas.map((p) => [String(p.prova_id), p]));
    const alunosMap = new Map((rawData.alunos || []).map((a) => [String(a.aluno_id), a]));

    const sourceRows = filters.escopo === 'OFICIAIS'
      ? (rawData.oficiais || [])
      : (rawData.enviados || []).filter((r) => r.status_validacao !== 'REJEITADO');

    const filteredRows = sourceRows.filter((r) => {
      const escObj = escolasMap.get(String(r.escola_id));
      const trmObj = turmasMap.get(String(r.turma_id));
      const prvObj = provasMap.get(String(r.prova_id));
      if (filters.ano_letivo && String(prvObj?.ano_letivo || trmObj?.ano_letivo || '') !== filters.ano_letivo) return false;
      if (filters.prova_id && String(r.prova_id) !== String(filters.prova_id)) return false;
      if (filters.zona && String(escObj?.zona || 'URBANA') !== filters.zona) return false;
      if (filters.escola_id && String(r.escola_id) !== String(filters.escola_id)) return false;
      if (filters.serie && String(trmObj?.serie || '') !== filters.serie) return false;
      if (filters.turma_id && String(r.turma_id) !== String(filters.turma_id)) return false;
      return true;
    });

    const selectedProvaObj = filters.prova_id ? provasMap.get(String(filters.prova_id)) : null;
    const selectedProvaAreas = selectedProvaObj ? getProvaAreas(selectedProvaObj) : [];
    // Para perfil ESCOLA, exibimos apenas o resultado geral da prova (sem recorte por matéria)
    const isMultiArea = !isEscola && selectedProvaAreas.length > 1;
    const activeAreaIdx = isMultiArea && filters.materia_key !== '' ? Number(filters.materia_key) : -1;
    const activeArea = activeAreaIdx >= 0 ? (selectedProvaAreas[activeAreaIdx] || null) : null;

    // Projeta métricas da matéria selecionada (quando o filtro Matéria/Área está ativo)
    const effectiveRows = filteredRows.map((r) => {
      if (!activeArea || r.situacao_prova !== 'PRESENTE' || r.nota === '' || r.nota === null || r.nota === undefined) {
        return r;
      }
      const perArea = calcularMetricasPorArea(selectedProvaObj, r.respostas_lidas_json);
      const am = perArea[activeAreaIdx];
      if (!am || !am.gabaritoDisponivel) return r;
      return {
        ...r,
        acertos: am.acertos,
        erros: am.erros,
        em_branco: am.em_branco,
        anuladas: am.anuladas,
        nota: am.nota_equivalente,
        aproveitamento_pct: am.aproveitamento_pct
      };
    });

    const presentesTodos = effectiveRows.filter((r) => r.situacao_prova === 'PRESENTE');
    const presentes = presentesTodos.filter((r) => r.nota !== '' && r.nota !== null && r.nota !== undefined);
    const ausentes = effectiveRows.filter((r) => r.situacao_prova === 'AUSENTE');
    const totalAvaliados = presentesTodos.length + ausentes.length;

    const taxaParticipacao = totalAvaliados > 0 ? (presentesTodos.length / totalAvaliados) * 100 : 0;
    const mediaPresentes = presentes.length > 0
      ? presentes.reduce((s, r) => s + Number(r.nota || 0), 0) / presentes.length
      : 0;
    const mediaAproveitamento = presentes.length > 0
      ? presentes.reduce((s, r) => s + Number(r.aproveitamento_pct || 0), 0) / presentes.length
      : 0;
    const pctAdequado = presentes.length > 0
      ? (presentes.filter((r) => Number(r.aproveitamento_pct || 0) >= 60).length / presentes.length) * 100
      : 0;

    // Comparativo entre matérias (quando prova multidisciplinar está selecionada)
    let areaComparisonBars = [];
    if (isMultiArea) {
      const basePresentes = filteredRows.filter((r) => r.situacao_prova === 'PRESENTE' && r.nota !== '' && r.nota !== null && r.nota !== undefined);
      if (basePresentes.length > 0) {
        const aggAreas = selectedProvaAreas.map((a) => ({ ...a, sumPct: 0, sumNota: 0, count: 0 }));
        for (const r of basePresentes) {
          const perArea = calcularMetricasPorArea(selectedProvaObj, r.respostas_lidas_json);
          perArea.forEach((am, i) => {
            if (am.gabaritoDisponivel && aggAreas[i]) {
              aggAreas[i].sumPct += Number(am.aproveitamento_pct || 0);
              aggAreas[i].sumNota += Number(am.nota_equivalente || 0);
              aggAreas[i].count++;
            }
          });
        }
        areaComparisonBars = aggAreas
          .filter((a) => a.count > 0)
          .map((a) => ({
            label: a.nome,
            sub: `Q${a.inicio}–Q${a.fim} • Média equiv. ${formatNumber(a.sumNota / a.count)}`,
            value: a.sumPct / a.count,
            color: a.cor_hex
          }))
          .sort((a, b) => b.value - a.value);
      }
    }

    const filteredStatus = (rawData.status_turmas || []).filter((st) => {
      const escObj = escolasMap.get(String(st.escola_id));
      const trmObj = turmasMap.get(String(st.turma_id));
      const prvObj = provasMap.get(String(st.prova_id));
      if (filters.ano_letivo && String(prvObj?.ano_letivo || trmObj?.ano_letivo || '') !== filters.ano_letivo) return false;
      if (filters.prova_id && String(st.prova_id) !== String(filters.prova_id)) return false;
      if (filters.zona && String(escObj?.zona || 'URBANA') !== filters.zona) return false;
      if (filters.escola_id && String(st.escola_id) !== String(filters.escola_id)) return false;
      if (filters.serie && String(trmObj?.serie || '') !== filters.serie) return false;
      if (filters.turma_id && String(st.turma_id) !== String(filters.turma_id)) return false;
      return true;
    });
    const turmasConcluidas = filteredStatus.filter((s) => s.status_coleta === 'CONCLUIDA').length;
    const turmasHomologadas = filteredStatus.filter((s) => s.status_oficial === 'HOMOLOGADA').length;

    const groupByTurma = isEscola || Boolean(filters.escola_id);
    const rankMap = new Map();
    for (const r of presentes) {
      const key = groupByTurma ? String(r.turma_id) : String(r.escola_id);
      if (!rankMap.has(key)) {
        const label = groupByTurma
          ? (turmasMap.get(key)?.nome_turma || key)
          : (escolasMap.get(key)?.nome_escola || key);
        const sub = groupByTurma
          ? getSerieLabel(turmasMap.get(key)?.serie)
          : (escolasMap.get(key)?.zona || '');
        rankMap.set(key, { key, label, sub, sumPct: 0, sumNota: 0, count: 0 });
      }
      const g = rankMap.get(key);
      g.sumPct += Number(r.aproveitamento_pct || 0);
      g.sumNota += Number(r.nota || 0);
      g.count++;
    }
    const rankingBars = Array.from(rankMap.values())
      .map((g) => ({
        label: g.label,
        sub: `${g.sub} • ${g.count} pres. • Média ${formatNumber(g.sumNota / g.count)}`,
        value: g.sumPct / g.count
      }))
      .sort((a, b) => b.value - a.value);

    let questionStats = [];
    if (!isEscola && filters.prova_id && presentes.length > 0) {
      const prv = provasMap.get(String(filters.prova_id));
      const totalQ = Number(prv?.total_questoes || 0);
      const qAgg = Array.from({ length: totalQ }, (_, i) => {
        const qArea = isMultiArea ? getAreaForQuestion(selectedProvaAreas, i + 1) : null;
        return {
          numero: i + 1,
          correta: '?',
          acertos: 0,
          total: 0,
          areaNome: qArea?.nome || '',
          areaCor: qArea?.cor_hex || '',
          counts: { A: 0, B: 0, C: 0, D: 0, E: 0, BRANCO: 0, ANULADA: 0 }
        };
      });
      for (const r of presentes) {
        const list = safeJsonParse(r.respostas_lidas_json, []);
        list.forEach((item, idx) => {
          const slot = qAgg[Number(item.numero || idx + 1) - 1];
          if (!slot) return;
          slot.total++;
          if (item.correta) slot.correta = item.correta;
          if (item.acertou) slot.acertos++;
          const m = String(item.marcada || 'BRANCO').toUpperCase();
          if (slot.counts[m] !== undefined) slot.counts[m]++;
        });
      }
      questionStats = qAgg
        .filter((q) => !activeArea || (q.numero >= activeArea.inicio && q.numero <= activeArea.fim))
        .map((q) => ({
          ...q,
          acertoPct: q.total > 0 ? (q.acertos / q.total) * 100 : 0
        }));
    }

    const sortedStudents = [...effectiveRows]
      .filter((r) => {
        if (!filters.busca_aluno) return true;
        const nome = alunosMap.get(String(r.aluno_id))?.nome_completo || r.aluno_id;
        return normalizeName(nome).includes(normalizeName(filters.busca_aluno));
      })
      .sort(compareResultScoreDesc);

    const displayedStudents = sortedStudents.slice(0, 250);
    const activeAreaBadge = activeArea
      ? `<span class="badge badge-neutral" style="border-color:${esc(activeArea.cor_hex)};color:var(--text-primary);margin-left:6px;"><span style="width:7px;height:7px;border-radius:50%;background:${esc(activeArea.cor_hex)};display:inline-block;"></span> ${esc(activeArea.nome)} (Q${activeArea.inicio}–Q${activeArea.fim})</span>`
      : '';

    const notaMaxRef = Number(selectedProvaObj?.nota_maxima || 10);
    const ratioParticipacao = taxaParticipacao / 100;
    const ratioMedia = notaMaxRef > 0 ? (mediaPresentes / notaMaxRef) : 0;
    const ratioAprov = mediaAproveitamento / 100;
    const ratioProf = pctAdequado / 100;
    const ratioTurmas = filteredStatus.length > 0 ? (turmasHomologadas / filteredStatus.length) : 0;

    const hasMaskedEscolaResults = isEscola && presentesTodos.length > 0 && presentes.length < presentesTodos.length;

    bodySlot.innerHTML = `
      ${hasMaskedEscolaResults ? `
        <div class="alert-banner warning" style="margin-bottom:14px;">
          <span style="color:var(--warning-text);margin-top:1px;">${icon('lock', { size: 16 })}</span>
          <span>As notas e o quantitativo de acertos/erros de provas ainda não encerradas ficam ocultos para a escola até a SEMED alterar o status da prova para <strong>Encerrada</strong>.</span>
        </div>
      ` : ''}

      ${activeArea ? `
        <div class="alert-banner info" style="border-color:${esc(activeArea.cor_hex)};margin-bottom:14px;">
          <span style="color:${esc(activeArea.cor_hex)};margin-top:1px;">${icon('target', { size: 16 })}</span>
          <span>Exibindo indicadores filtrados pela matéria <strong>${esc(activeArea.nome)}</strong> (questões Q${activeArea.inicio} a Q${activeArea.fim}).</span>
        </div>
      ` : ''}

      <div class="grid grid-5" style="margin-bottom:16px;">
        <div class="kpi-card">
          <div class="kpi-head">
            <span class="kpi-icon-box">${icon('users', { size: 15 })}</span>
            <span class="badge badge-accent"><span class="badge-dot"></span>Participação</span>
          </div>
          <span class="kpi-label">Taxa de Participação</span>
          <span class="kpi-value" style="color:var(--accent);">${formatNumber(taxaParticipacao, 1)}%</span>
          <span class="kpi-foot">${presentesTodos.length} pres. / ${ausentes.length} aus.</span>
          ${renderKpiSparkline('#4F6EF7', ratioParticipacao, 'part')}
        </div>
        <div class="kpi-card">
          <div class="kpi-head">
            <span class="kpi-icon-box">${icon('activity', { size: 15 })}</span>
            <span class="badge badge-cyan"><span class="badge-dot"></span>Média</span>
          </div>
          <span class="kpi-label">${activeArea ? `Média Equiv. (${esc(activeArea.nome)})` : 'Média (Presentes)'}</span>
          <span class="kpi-value">${formatNumber(mediaPresentes)}</span>
          <span class="kpi-foot">Ausentes excluídos da média</span>
          ${renderKpiSparkline('#06B6D4', ratioMedia, 'media')}
        </div>
        <div class="kpi-card">
          <div class="kpi-head">
            <span class="kpi-icon-box">${icon('trending-up', { size: 15 })}</span>
            <span class="badge badge-success"><span class="badge-dot"></span>${filters.escopo === 'OFICIAIS' ? 'Oficiais' : 'Prévia'}</span>
          </div>
          <span class="kpi-label">Aproveitamento Médio</span>
          <span class="kpi-value" style="color:var(--success);">${formatNumber(mediaAproveitamento, 1)}%</span>
          <span class="kpi-foot">Base: ${filters.escopo === 'OFICIAIS' ? 'Oficiais' : 'Prévia'}</span>
          ${renderKpiSparkline('#10B981', ratioAprov, 'aprov')}
        </div>
        <div class="kpi-card">
          <div class="kpi-head">
            <span class="kpi-icon-box">${icon('award', { size: 15 })}</span>
            <span class="badge badge-purple"><span class="badge-dot"></span>≥ 60%</span>
          </div>
          <span class="kpi-label">Proficiência ≥ 60%</span>
          <span class="kpi-value" style="color:var(--accent-purple);">${formatNumber(pctAdequado, 1)}%</span>
          <span class="kpi-foot">Adequado + Avançado</span>
          ${renderKpiSparkline('#8B5CF6', ratioProf, 'prof')}
        </div>
        <div class="kpi-card">
          <div class="kpi-head">
            <span class="kpi-icon-box">${icon('layers', { size: 15 })}</span>
            <span class="badge badge-neutral"><span class="badge-dot"></span>Coleta</span>
          </div>
          <span class="kpi-label">Turmas (Coleta / Oficial)</span>
          <span class="kpi-value">${turmasConcluidas} / ${turmasHomologadas}</span>
          <span class="kpi-foot">de ${filteredStatus.length} turma(s)</span>
          ${renderKpiSparkline('#4F6EF7', ratioTurmas, 'turmas')}
        </div>
      </div>

      ${isMultiArea && areaComparisonBars.length > 0 ? `
        <div class="card" style="margin-bottom:16px;">
          <div class="card-header">
            <div>
              <h3 class="card-title">${icon('chart-bar', { size: 16 })} Desempenho Comparativo por Matéria (% Aproveitamento)</h3>
              <p class="card-subtitle">Comparação entre as áreas da prova selecionada (${esc(selectedProvaObj?.titulo || '')}).</p>
            </div>
          </div>
          ${renderHorizontalBars(areaComparisonBars)}
        </div>
      ` : ''}

      <div class="grid grid-2" style="margin-bottom:16px;">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Ranqueamento por ${groupByTurma ? 'Turma' : 'Escola'} (% Aproveitamento) ${activeAreaBadge}</h3>
          </div>
          ${renderHorizontalBars(rankingBars)}
        </div>
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Distribuição por Faixas de Desempenho ${activeAreaBadge}</h3>
          </div>
          ${renderProficiencyBands(presentes)}
        </div>
      </div>

      ${!isEscola ? `
        <div class="card" style="margin-bottom:16px;">
          <div class="card-header">
            <div>
              <h3 class="card-title">Diagnóstico Pedagógico por Questão e Distratores ${activeAreaBadge}</h3>
              <p class="card-subtitle">Percentual de acerto e contagem de marcações por alternativa para orientar intervenções pedagógicas.</p>
            </div>
          </div>
          ${renderQuestionDiagnostics(questionStats)}
        </div>
      ` : ''}

      <div class="card" style="margin-bottom:16px;">
        <div class="card-header">
          <h3 class="card-title">Status de Coleta e Homologação por Turma</h3>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Escola</th><th>Turma</th><th>Ativos</th><th>Enviados</th><th>Presentes / Ausentes</th><th>Coleta</th><th>Oficial</th></tr>
            </thead>
            <tbody>
              ${filteredStatus.length === 0 ? `<tr><td colspan="7" style="text-align:center;color:var(--text-secondary);">Sem registros de turmas para estes filtros.</td></tr>` : ''}
              ${filteredStatus.map((s) => `
                <tr>
                  <td>${esc(escolasMap.get(String(s.escola_id))?.nome_escola || s.escola_id)}</td>
                  <td><strong>${esc(turmasMap.get(String(s.turma_id))?.nome_turma || s.turma_id)}</strong></td>
                  <td class="tabular-nums">${esc(s.total_alunos_ativos)}</td>
                  <td class="tabular-nums">${esc(s.total_enviados)}</td>
                  <td class="tabular-nums">${esc(s.total_presentes)} / ${esc(s.total_ausentes)}</td>
                  <td>${badgeForColeta(s.status_coleta)}</td>
                  <td>${badgeForOficial(s.status_oficial)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Desempenho Individual dos Alunos (${sortedStudents.length})</h3>
            ${sortedStudents.length > 250 ? `<p class="card-subtitle" style="color:var(--warning);">Exibindo os 250 primeiros de ${sortedStudents.length} alunos. Use a busca, filtros ou clique em <strong>Exportar CSV</strong> para a lista completa.</p>` : ''}
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Aluno</th><th>Escola / Turma</th><th>Situação</th><th>Acertos</th><th>Nota</th><th>Aproveit.</th></tr>
            </thead>
            <tbody>
              ${displayedStudents.length === 0 ? `<tr><td colspan="6" style="text-align:center;color:var(--text-secondary);">Nenhum resultado encontrado neste escopo.</td></tr>` : ''}
              ${displayedStudents.map((r) => {
                const isMasked = r.situacao_prova === 'PRESENTE' && (r.nota === '' || r.nota === null || r.nota === undefined);
                return `
                  <tr>
                    <td><strong>${esc(alunosMap.get(String(r.aluno_id))?.nome_completo || r.aluno_id)}</strong></td>
                    <td>
                      ${esc(escolasMap.get(String(r.escola_id))?.nome_escola || r.escola_id)}
                      <div style="font-size:12px;color:var(--text-secondary);">${esc(turmasMap.get(String(r.turma_id))?.nome_turma || r.turma_id)}</div>
                    </td>
                    <td><span class="badge ${r.situacao_prova === 'PRESENTE' ? 'badge-success' : 'badge-neutral'}"><span class="badge-dot"></span>${esc(r.situacao_prova)}</span></td>
                    <td class="tabular-nums">${r.situacao_prova !== 'PRESENTE' ? '-' : (isMasked ? `<span class="badge badge-warning">${icon('lock', { size: 12 })} Aguardando encerramento</span>` : `${r.acertos} (${r.erros}E / ${r.em_branco}B / ${r.anuladas}A)`)}</td>
                    <td class="tabular-nums"><strong>${isMasked ? '-' : formatNumber(r.nota)}</strong></td>
                    <td class="tabular-nums">${r.situacao_prova !== 'PRESENTE' ? '-' : (isMasked ? '-' : `${formatNumber(r.aproveitamento_pct, 1)}%`)}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    // Guarda snapshot filtrado atual (respeitando inclusive busca_aluno e áreas) para exportação CSV
    bodySlot._filteredRows = sortedStudents;
    bodySlot._selectedProvaObj = selectedProvaObj;
    bodySlot._selectedProvaAreas = selectedProvaAreas;
    bodySlot._maps = { escolasMap, turmasMap, provasMap, alunosMap };
  }

  function updateMateriaOptions() {
    const wrap = container.querySelector('#dash-materia-wrap');
    const sel = container.querySelector('#dash-materia');
    if (!wrap || !sel) return;
    if (isEscola) {
      wrap.style.display = 'none';
      filters.materia_key = '';
      sel.innerHTML = `<option value="">Geral</option>`;
      return;
    }
    const prv = filters.prova_id ? provas.find((p) => String(p.prova_id) === String(filters.prova_id)) : null;
    const areas = prv ? getProvaAreas(prv) : [];
    if (areas.length > 1) {
      wrap.style.display = 'flex';
      if (filters.materia_key !== '' && !areas[Number(filters.materia_key)]) {
        filters.materia_key = '';
      }
      sel.innerHTML = `<option value="">Geral (Todas as matérias)</option>` +
        areas.map((a, idx) => `<option value="${idx}" ${String(idx) === String(filters.materia_key) ? 'selected' : ''}>${esc(a.nome)} (${esc(formatAreaRangeLabel(a))})</option>`).join('');
    } else {
      wrap.style.display = 'none';
      filters.materia_key = '';
      sel.innerHTML = `<option value="">Geral</option>`;
    }
  }

  function updateProvaOptions() {
    const sel = container.querySelector('#dash-prova');
    if (!sel) return false;
    const list = provas.filter((p) => !filters.ano_letivo || String(p.ano_letivo || '') === filters.ano_letivo);
    const changed = Boolean(filters.prova_id && !list.some((p) => p.prova_id === filters.prova_id));
    if (changed) filters.prova_id = '';
    sel.innerHTML = `<option value="">Todas as provas</option>` +
      list.map((p) => `<option value="${esc(p.prova_id)}" ${p.prova_id === filters.prova_id ? 'selected' : ''}>${esc(p.titulo)} (${esc(getSerieLabel(p.serie))})</option>`).join('');
    return changed;
  }

  function updateTurmaOptions() {
    const sel = container.querySelector('#dash-turma');
    if (!sel) return;
    const list = turmas.filter((t) => {
      if (filters.escola_id && String(t.escola_id) !== String(filters.escola_id)) return false;
      if (filters.serie && String(t.serie) !== filters.serie) return false;
      if (filters.ano_letivo && String(t.ano_letivo) !== filters.ano_letivo) return false;
      return true;
    });
    if (!list.some((t) => t.turma_id === filters.turma_id)) filters.turma_id = '';
    sel.innerHTML = `<option value="">Todas</option>` +
      list.map((t) => `<option value="${esc(t.turma_id)}" ${t.turma_id === filters.turma_id ? 'selected' : ''}>${esc(t.nome_turma)}</option>`).join('');
  }

  async function mountShellAndLoad() {
    container.innerHTML = `
      <div class="filter-bar no-print">
        <div class="field">
          <label>Escopo dos Dados</label>
          <select class="select" id="dash-escopo">
            <option value="OFICIAIS" ${filters.escopo === 'OFICIAIS' ? 'selected' : ''}>Somente Oficiais (Turmas Oficializadas)</option>
            <option value="PREVIA" ${filters.escopo === 'PREVIA' ? 'selected' : ''}>Prévia Geral (Inclui Não Oficializadas)</option>
          </select>
        </div>
        <div class="field">
          <label>Ano Letivo</label>
          <select class="select" id="dash-ano">
            <option value="">Todos</option>
            ${anosDisponiveis.map((a) => `<option value="${esc(a)}" ${a === filters.ano_letivo ? 'selected' : ''}>${esc(a)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Prova</label>
          <select class="select" id="dash-prova">
            <option value="">Todas as provas</option>
            ${provas.map((p) => `<option value="${esc(p.prova_id)}" ${p.prova_id === filters.prova_id ? 'selected' : ''}>${esc(p.titulo)} (${esc(getSerieLabel(p.serie))})</option>`).join('')}
          </select>
        </div>
        <div class="field" id="dash-materia-wrap" style="display:none;">
          <label>Matéria / Área</label>
          <select class="select" id="dash-materia"></select>
        </div>
        ${!isEscola ? `
          <div class="field">
            <label>Zona</label>
            <select class="select" id="dash-zona">
              <option value="">Todas (Urbana + Rural)</option>
              <option value="URBANA" ${filters.zona === 'URBANA' ? 'selected' : ''}>Urbana</option>
              <option value="RURAL" ${filters.zona === 'RURAL' ? 'selected' : ''}>Rural</option>
            </select>
          </div>
          <div class="field">
            <label>Escola</label>
            <select class="select" id="dash-escola">
              <option value="">Todas as escolas</option>
              ${escolas.map((e) => `<option value="${esc(e.escola_id)}" ${e.escola_id === filters.escola_id ? 'selected' : ''}>${esc(e.nome_escola)}</option>`).join('')}
            </select>
          </div>
        ` : ''}
        <div class="field">
          <label>Série</label>
          <select class="select" id="dash-serie">
            <option value="">Todas</option>
            ${SERIES_LIST.map((s) => `<option value="${s.code}" ${s.code === filters.serie ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Turma</label>
          <select class="select" id="dash-turma"></select>
        </div>
        <div class="field">
          <label>Buscar aluno</label>
          <input class="input" id="dash-busca" value="${esc(filters.busca_aluno)}" placeholder="Nome do aluno..." />
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-sm btn-icon" id="dash-reload" title="Recarregar do servidor">${icon('refresh', { size: 15 })}</button>
          <button class="btn btn-sm" id="dash-csv">${icon('download', { size: 14 })} Exportar CSV</button>
          <button class="btn btn-sm btn-primary" id="dash-print">${icon('printer', { size: 14 })} Imprimir / PDF</button>
        </div>
      </div>

      <div id="dash-body-slot">
        <div class="card"><p style="color:var(--text-secondary);">Calculando indicadores...</p></div>
      </div>
    `;

    updateProvaOptions();
    updateMateriaOptions();
    updateTurmaOptions();

    // Filtros que exigem nova consulta ao servidor
    const bindServerFilter = (id, key) => {
      container.querySelector(id)?.addEventListener('change', async (e) => {
        filters[key] = e.target.value;
        if (key === 'prova_id') {
          filters.materia_key = '';
          updateMateriaOptions();
        }
        if (key === 'escola_id') updateTurmaOptions();
        await loadResults();
        renderDashboardBody();
      });
    };
    bindServerFilter('#dash-prova', 'prova_id');
    bindServerFilter('#dash-escola', 'escola_id');

    // Filtros 100% locais e instantâneos (zero requisições ao Apps Script)
    const bindLocalFilter = (id, key) => {
      container.querySelector(id)?.addEventListener('change', async (e) => {
        filters[key] = e.target.value;
        if (key === 'ano_letivo') {
          const provaReset = updateProvaOptions();
          updateMateriaOptions();
          updateTurmaOptions();
          if (provaReset) await loadResults();
        } else if (key === 'serie') {
          updateTurmaOptions();
        }
        renderDashboardBody();
      });
    };
    bindLocalFilter('#dash-escopo', 'escopo');
    bindLocalFilter('#dash-ano', 'ano_letivo');
    bindLocalFilter('#dash-materia', 'materia_key');
    bindLocalFilter('#dash-zona', 'zona');
    bindLocalFilter('#dash-serie', 'serie');
    bindLocalFilter('#dash-turma', 'turma_id');

    container.querySelector('#dash-busca')?.addEventListener('input', (e) => {
      filters.busca_aluno = e.target.value;
      renderDashboardBody();
    });

    container.querySelector('#dash-reload')?.addEventListener('click', async () => {
      await loadResults();
      renderDashboardBody();
      showToast('Indicadores atualizados!', 'info');
    });

    container.querySelector('#dash-csv')?.addEventListener('click', () => {
      const slot = container.querySelector('#dash-body-slot');
      const rows = slot?._filteredRows || [];
      if (!rows.length) return showToast('Nenhum dado para exportar.', 'warning');
      const { escolasMap, turmasMap, provasMap, alunosMap } = slot._maps;
      const prvObj = slot._selectedProvaObj || null;
      const areas = slot._selectedProvaAreas || [];
      const includeAreaCols = !isEscola && Boolean(prvObj && areas.length > 1);

      const baseHeaders = ['prova', 'escola', 'zona', 'turma', 'aluno', 'situacao_prova', 'origem_correcao', 'acertos', 'erros', 'em_branco', 'anuladas', 'nota', 'aproveitamento_pct'];
      const areaHeaders = includeAreaCols
        ? areas.flatMap((a) => {
            const slug = normalizeName(a.nome).toLowerCase().replace(/\s+/g, '_');
            return [`${slug}_acertos`, `${slug}_pct`];
          })
        : [];

      exportToCsv(
        `resultados_zensus_${filters.escopo.toLowerCase()}_${new Date().toISOString().slice(0, 10)}.csv`,
        [...baseHeaders, ...areaHeaders],
        rows.map((r) => {
          const eObj = escolasMap.get(String(r.escola_id));
          const baseCols = [
            provasMap.get(String(r.prova_id))?.titulo || r.prova_id,
            eObj?.nome_escola || r.escola_id,
            eObj?.zona || '',
            turmasMap.get(String(r.turma_id))?.nome_turma || r.turma_id,
            alunosMap.get(String(r.aluno_id))?.nome_completo || r.aluno_id,
            r.situacao_prova,
            r.origem_correcao,
            r.acertos,
            r.erros,
            r.em_branco,
            r.anuladas,
            r.nota,
            r.aproveitamento_pct
          ];
          if (!includeAreaCols) return baseCols;
          if (r.situacao_prova !== 'PRESENTE' || r.nota === '' || r.nota === null || r.nota === undefined) {
            return [...baseCols, ...areas.flatMap(() => ['', ''])];
          }
          const perArea = calcularMetricasPorArea(prvObj, r.respostas_lidas_json);
          return [...baseCols, ...perArea.flatMap((am) => [am.acertos ?? '', am.aproveitamento_pct ?? ''])];
        })
      );
      apiCall('registrarEventoExportacao', { tipo: 'EXPORTAR_CSV', resumo: `Exportou CSV (${rows.length} registros)`, filtros }).catch(() => {});
      showToast('Planilha CSV exportada!', 'success');
    });

    container.querySelector('#dash-print')?.addEventListener('click', () => {
      apiCall('registrarEventoExportacao', { tipo: 'IMPRIMIR_RELATORIO', resumo: 'Impressão/PDF do Painel Gerencial', filtros }).catch(() => {});
      window.print();
    });

    await loadResults();
    renderDashboardBody();
  }

  await mountShellAndLoad();
}
