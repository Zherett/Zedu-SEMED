// ============================================================================
// Cadastros Estruturantes: Escolas, Turmas, Provas/Gabaritos e Usuários
// - ADM: acesso total a Escolas, Turmas, Provas e todos os Usuários
// - TECNICO_SEMED: gerencia usuários ESCOLA e consulta Escolas/Provas
// - Criação de Provas: padrão 4 alternativas (A-D) + opção 5 (A-E),
//   quantidade de questões digitável (padrão 20, faixa 1..60)
// ============================================================================

import { apiCall } from '../api.js';
import {
  APP_CONFIG, PERFIS, PERFIL_LABELS, PROVA_STATUS_LABELS, SERIES_LIST,
  getAlternativesForCount, getSerieLabel
} from '../config.js';
import { openPrintableAnswerSheet } from '../sheet-generator.js';
import { esc, formatDateTime, openModal, safeJsonParse, showToast } from '../utils.js';

export async function renderCadastrosView(container, ctx, initialTab = 'provas') {
  const { user } = ctx;
  const isAdm = user.perfil === PERFIS.ADM;
  const isSemed = user.perfil === PERFIS.TECNICO_SEMED;

  const availableTabs = isAdm
    ? [
        { id: 'provas', label: '📝 Provas & Gabaritos' },
        { id: 'escolas', label: '🏫 Escolas' },
        { id: 'turmas', label: '📚 Turmas' },
        { id: 'usuarios', label: '👥 Usuários' }
      ]
    : [
        { id: 'usuarios', label: '👥 Acessos Escolares' },
        { id: 'provas', label: '📝 Provas (Consulta / Cartão A4)' },
        { id: 'escolas', label: '🏫 Escolas (Consulta)' }
      ];

  let activeTab = availableTabs.some((t) => t.id === initialTab) ? initialTab : availableTabs[0].id;
  let usuariosCache = [];

  async function render() {
    container.innerHTML = `
      <div class="tabs">
        ${availableTabs.map((t) => `
          <button class="tab-btn ${t.id === activeTab ? 'active' : ''}" data-tab="${t.id}">${t.label}</button>
        `).join('')}
      </div>
      <div id="cadastros-tab-body"></div>
    `;

    container.querySelectorAll('.tab-btn').forEach((b) => {
      b.addEventListener('click', () => {
        activeTab = b.dataset.tab;
        render();
      });
    });

    const body = container.querySelector('#cadastros-tab-body');
    if (activeTab === 'provas') renderProvasTab(body, ctx, isAdm, render);
    else if (activeTab === 'escolas') renderEscolasTab(body, ctx, isAdm, render);
    else if (activeTab === 'turmas') renderTurmasTab(body, ctx, isAdm, render);
    else if (activeTab === 'usuarios') await renderUsuariosTab(body, ctx, isAdm || isSemed, usuariosCache, (u) => { usuariosCache = u; }, render);
  }

  await render();
}

function renderProvasTab(body, ctx, canEdit, rerender) {
  const provas = ctx.catalog.provas || [];

  body.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Provas e Gabaritos</h3>
          <p class="card-subtitle">Padrão configurado: 4 alternativas (A–D) e 20 questões digitáveis (suporta 1 a 60 e opção 5 alternativas A–E).</p>
        </div>
        ${canEdit ? `<button class="btn btn-primary" id="btn-nova-prova">+ Nova Prova</button>` : ''}
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Título / Disciplina</th>
              <th>Série / Ano</th>
              <th>Estrutura</th>
              <th>Nota Máx.</th>
              <th>Status</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            ${provas.length === 0 ? `<tr><td colspan="6" style="text-align:center;color:var(--text-secondary);">Nenhuma prova cadastrada.</td></tr>` : ''}
            ${provas.map((p) => `
              <tr>
                <td>
                  <strong>${esc(p.titulo)}</strong>
                  <div style="font-size:12px;color:var(--text-secondary);">${esc(p.disciplina)} • ${esc(p.etapa || '')}</div>
                </td>
                <td>${esc(getSerieLabel(p.serie))}<div style="font-size:12px;color:var(--text-secondary);">${esc(p.ano_letivo)}</div></td>
                <td class="tabular-nums">
                  <span class="badge badge-accent">${p.total_questoes}Q</span>
                  <span class="badge badge-neutral">${p.alternativas_qtd === 5 ? '5 alt (A–E)' : '4 alt (A–D)'}</span>
                  <div style="font-size:11px;color:var(--text-secondary);margin-top:3px;">Layout ${esc(p.layout_cartao_id)}</div>
                </td>
                <td class="tabular-nums">${esc(p.nota_maxima)}</td>
                <td><span class="badge ${p.status === 'EM_CORRECAO' ? 'badge-success' : (p.status === 'ENCERRADA' ? 'badge-neutral' : 'badge-warning')}">${esc(PROVA_STATUS_LABELS[p.status] || p.status)}</span></td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button class="btn btn-sm" data-print-prova="${esc(p.prova_id)}">🖨️ Cartão A4</button>
                    ${canEdit ? `<button class="btn btn-sm" data-edit-prova="${esc(p.prova_id)}">Editar</button>` : ''}
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  body.querySelector('#btn-nova-prova')?.addEventListener('click', () => openProvaModal(null, ctx, rerender));
  body.querySelectorAll('[data-edit-prova]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = provas.find((x) => x.prova_id === btn.dataset.editProva);
      if (p) openProvaModal(p, ctx, rerender);
    });
  });
  body.querySelectorAll('[data-print-prova]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = provas.find((x) => x.prova_id === btn.dataset.printProva);
      if (p) openPrintableAnswerSheet(p);
    });
  });
}

function openProvaModal(prova, ctx, rerender) {
  const isEdit = Boolean(prova);
  let totalQuestoes = isEdit ? Number(prova.total_questoes) : APP_CONFIG.PROVA_DEFAULTS.TOTAL_QUESTOES; // padrão 20
  let alternativasQtd = isEdit ? Number(prova.alternativas_qtd) : APP_CONFIG.PROVA_DEFAULTS.ALTERNATIVAS_QTD; // padrão 4 (A-D)
  const existingGab = isEdit ? safeJsonParse(prova.gabarito_json, []) : [];

  const gabaritoState = [];
  const syncGabaritoLength = (newLen, newAlt) => {
    const validLetters = getAlternativesForCount(newAlt);
    while (gabaritoState.length < newLen) {
      const qNum = gabaritoState.length + 1;
      const old = existingGab[qNum - 1];
      const resp = old && validLetters.includes(String(old.resposta).toUpperCase()) ? String(old.resposta).toUpperCase() : 'A';
      gabaritoState.push({
        numero: qNum,
        resposta: resp,
        anulada_banca: Boolean(old?.anulada_banca),
        peso: Number(old?.peso || 1)
      });
    }
    gabaritoState.length = newLen;
    // Se reduziu de 5 para 4 alternativas, ajusta qualquer 'E' para 'A'
    gabaritoState.forEach((g) => {
      if (!g.anulada_banca && !validLetters.includes(g.resposta)) g.resposta = 'A';
    });
  };
  syncGabaritoLength(totalQuestoes, alternativasQtd);

  openModal({
    title: isEdit ? `Editar Prova — ${prova.titulo}` : 'Nova Prova e Gabarito',
    bodyHtml: `
      <form id="prova-form" class="grid" style="gap:12px;">
        <div class="form-grid">
          <div class="field">
            <label>Título da Prova *</label>
            <input class="input" name="titulo" value="${esc(prova?.titulo || '')}" placeholder="Ex.: Avaliação Diagnóstica 1º Bim" required />
          </div>
          <div class="field">
            <label>Disciplina *</label>
            <input class="input" name="disciplina" value="${esc(prova?.disciplina || '')}" placeholder="Ex.: Língua Portuguesa" required />
          </div>
          <div class="field">
            <label>Série *</label>
            <select class="select" name="serie" required>
              ${SERIES_LIST.map((s) => `<option value="${s.code}" ${prova?.serie === s.code ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Ano Letivo</label>
            <input class="input" name="ano_letivo" type="number" value="${esc(prova?.ano_letivo || new Date().getFullYear())}" required />
          </div>
          <div class="field">
            <label>Etapa / Bimestre</label>
            <input class="input" name="etapa" value="${esc(prova?.etapa || '1º Bimestre')}" />
          </div>
          <div class="field">
            <label>Nota Máxima *</label>
            <input class="input" name="nota_maxima" type="number" step="any" min="0.1" value="${esc(prova?.nota_maxima || APP_CONFIG.PROVA_DEFAULTS.NOTA_MAXIMA)}" required />
          </div>
          <div class="field">
            <label>Alternativas por Questão (Padrão: 4)</label>
            <select class="select" name="alternativas_qtd" id="prova-alt-select">
              <option value="4" ${alternativasQtd === 4 ? 'selected' : ''}>4 alternativas (A, B, C, D) — Padrão</option>
              <option value="5" ${alternativasQtd === 5 ? 'selected' : ''}>5 alternativas (A, B, C, D, E)</option>
            </select>
          </div>
          <div class="field">
            <label>Quantidade de Questões (Padrão: 20 | 1 a 60)</label>
            <input class="input" name="total_questoes" id="prova-qtd-input" type="number" min="1" max="60" value="${totalQuestoes}" required />
          </div>
          <div class="field">
            <label>Status da Prova</label>
            <select class="select" name="status">
              <option value="EM_CORRECAO" ${(prova?.status || 'EM_CORRECAO') === 'EM_CORRECAO' ? 'selected' : ''}>Em Correção (libera gabarito e lançamento)</option>
              <option value="EM_APLICACAO" ${prova?.status === 'EM_APLICACAO' ? 'selected' : ''}>Em Aplicação (oculta gabarito das escolas)</option>
              <option value="RASCUNHO" ${prova?.status === 'RASCUNHO' ? 'selected' : ''}>Rascunho (visível apenas ADM)</option>
              <option value="ENCERRADA" ${prova?.status === 'ENCERRADA' ? 'selected' : ''}>Encerrada</option>
            </select>
          </div>
        </div>

        <div style="border-top:1px solid var(--border);padding-top:12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong style="font-size:13.5px;">Gabarito Oficial (clique na letra correta ou marque "Anul. Banca")</strong>
            <span class="badge badge-accent" id="prova-gab-count">${totalQuestoes} questões</span>
          </div>
          <div id="prova-gab-editor" style="max-height:280px;overflow-y:auto;display:grid;gap:6px;padding-right:4px;"></div>
        </div>
      </form>
    `,
    footerHtml: `
      <button class="btn" id="btn-cancel-prova">Cancelar</button>
      <button class="btn btn-primary" id="btn-save-prova">Salvar Prova</button>
    `,
    onMount: (root, close) => {
      const editor = root.querySelector('#prova-gab-editor');
      const altSel = root.querySelector('#prova-alt-select');
      const qtdInp = root.querySelector('#prova-qtd-input');
      const countBadge = root.querySelector('#prova-gab-count');

      const renderGabRows = () => {
        const letters = getAlternativesForCount(alternativasQtd);
        countBadge.textContent = `${totalQuestoes} questões • ${letters.join('/')}`;
        editor.innerHTML = gabaritoState.map((g, idx) => `
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 10px;border:1px solid var(--border);border-radius:8px;background:var(--bg-elevated);">
            <strong class="tabular-nums" style="min-width:34px;">Q${String(g.numero).padStart(2, '0')}</strong>
            <div style="display:flex;gap:5px;">
              ${letters.map((l) => `
                <button type="button" class="btn btn-sm ${!g.anulada_banca && g.resposta === l ? 'btn-primary' : ''}"
                  style="min-width:34px;min-height:32px;padding:0;" data-q="${idx}" data-letter="${l}">${l}</button>
              `).join('')}
            </div>
            <label style="margin-left:auto;font-size:12px;display:flex;align-items:center;gap:5px;cursor:pointer;">
              <input type="checkbox" data-anul="${idx}" ${g.anulada_banca ? 'checked' : ''} /> Anul. Banca
            </label>
          </div>
        `).join('');

        editor.querySelectorAll('[data-letter]').forEach((b) => {
          b.addEventListener('click', () => {
            const idx = Number(b.dataset.q);
            gabaritoState[idx].anulada_banca = false;
            gabaritoState[idx].resposta = b.dataset.letter;
            renderGabRows();
          });
        });
        editor.querySelectorAll('[data-anul]').forEach((cb) => {
          cb.addEventListener('change', () => {
            const idx = Number(cb.dataset.anul);
            gabaritoState[idx].anulada_banca = cb.checked;
            renderGabRows();
          });
        });
      };

      altSel.addEventListener('change', () => {
        alternativasQtd = Number(altSel.value);
        syncGabaritoLength(totalQuestoes, alternativasQtd);
        renderGabRows();
      });

      const handleQtdSync = () => {
        const rawNum = Number(qtdInp.value);
        if (!Number.isFinite(rawNum) || rawNum < 1) return;
        const v = Math.min(Math.max(Math.floor(rawNum), 1), 60);
        if (v !== totalQuestoes) {
          totalQuestoes = v;
          syncGabaritoLength(totalQuestoes, alternativasQtd);
          renderGabRows();
        }
      };

      qtdInp.addEventListener('input', handleQtdSync);
      qtdInp.addEventListener('change', () => {
        const v = Math.min(Math.max(Math.floor(Number(qtdInp.value || 20)), 1), 60);
        qtdInp.value = v;
        totalQuestoes = v;
        syncGabaritoLength(totalQuestoes, alternativasQtd);
        renderGabRows();
      });

      renderGabRows();

      root.querySelector('#btn-cancel-prova').addEventListener('click', close);
      root.querySelector('#btn-save-prova').addEventListener('click', async () => {
        const form = root.querySelector('#prova-form');
        handleQtdSync();
        if (!form.reportValidity()) return;
        const saveBtn = root.querySelector('#btn-save-prova');
        saveBtn.disabled = true;
        saveBtn.textContent = 'Salvando...';
        try {
          const res = await apiCall('salvarProva', {
            prova_id: prova?.prova_id || '',
            titulo: form.titulo.value.trim(),
            disciplina: form.disciplina.value.trim(),
            serie: form.serie.value,
            ano_letivo: Number(form.ano_letivo.value),
            etapa: form.etapa.value.trim(),
            nota_maxima: Number(form.nota_maxima.value),
            alternativas_qtd: alternativasQtd,
            total_questoes: totalQuestoes,
            status: form.status.value,
            gabarito: gabaritoState
          });
          await ctx.refreshBootstrap();
          const msg = res.recalculados > 0
            ? `Prova salva e ${res.recalculados} resultado(s) recalculado(s) automaticamente!`
            : 'Prova salva com sucesso!';
          showToast(msg, 'success', 4500);
          close();
          rerender();
        } catch (err) {
          showToast(err.message, 'danger', 5000);
          saveBtn.disabled = false;
          saveBtn.textContent = 'Salvar Prova';
        }
      });
    }
  });
}

function renderEscolasTab(body, ctx, canEdit, rerender) {
  const escolas = ctx.catalog.escolas || [];
  body.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Escolas da Rede Municipal</h3>
          <p class="card-subtitle">${escolas.length} escola(s) cadastrada(s).</p>
        </div>
        ${canEdit ? `<button class="btn btn-primary" id="btn-nova-escola">+ Nova Escola</button>` : ''}
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr><th>Nome da Escola</th><th>INEP</th><th>Zona</th><th>Status</th>${canEdit ? '<th>Ação</th>' : ''}</tr>
          </thead>
          <tbody>
            ${escolas.length === 0 ? `<tr><td colspan="${canEdit ? 5 : 4}" style="text-align:center;color:var(--text-secondary);">Nenhuma escola cadastrada.</td></tr>` : ''}
            ${escolas.map((e) => `
              <tr>
                <td><strong>${esc(e.nome_escola)}</strong></td>
                <td class="tabular-nums">${esc(e.inep || '-')}</td>
                <td><span class="badge ${e.zona === 'RURAL' ? 'badge-warning' : 'badge-accent'}">${esc(e.zona || 'URBANA')}</span></td>
                <td><span class="badge ${e.ativa === false || e.ativa === 'false' ? 'badge-danger' : 'badge-success'}">${e.ativa === false || e.ativa === 'false' ? 'Inativa' : 'Ativa'}</span></td>
                ${canEdit ? `<td><button class="btn btn-sm" data-edit-escola="${esc(e.escola_id)}">Editar</button></td>` : ''}
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  body.querySelector('#btn-nova-escola')?.addEventListener('click', () => openEscolaModal(null, ctx, rerender));
  body.querySelectorAll('[data-edit-escola]').forEach((b) => {
    b.addEventListener('click', () => {
      const e = escolas.find((x) => x.escola_id === b.dataset.editEscola);
      if (e) openEscolaModal(e, ctx, rerender);
    });
  });
}

function openEscolaModal(escola, ctx, rerender) {
  openModal({
    title: escola ? 'Editar Escola' : 'Nova Escola',
    bodyHtml: `
      <form id="escola-form" class="grid" style="gap:12px;">
        <div class="field"><label>Nome da Escola *</label><input class="input" name="nome_escola" value="${esc(escola?.nome_escola || '')}" required /></div>
        <div class="form-grid">
          <div class="field"><label>Código INEP</label><input class="input" name="inep" value="${esc(escola?.inep || '')}" /></div>
          <div class="field">
            <label>Zona</label>
            <select class="select" name="zona">
              <option value="URBANA" ${(escola?.zona || 'URBANA') === 'URBANA' ? 'selected' : ''}>Urbana</option>
              <option value="RURAL" ${escola?.zona === 'RURAL' ? 'selected' : ''}>Rural</option>
            </select>
          </div>
          <div class="field">
            <label>Situação</label>
            <select class="select" name="ativa">
              <option value="true" ${escola?.ativa !== false && escola?.ativa !== 'false' ? 'selected' : ''}>Ativa</option>
              <option value="false" ${escola?.ativa === false || escola?.ativa === 'false' ? 'selected' : ''}>Inativa</option>
            </select>
          </div>
        </div>
      </form>
    `,
    footerHtml: `<button class="btn" id="cancel-esc">Cancelar</button><button class="btn btn-primary" id="save-esc">Salvar</button>`,
    onMount: (root, close) => {
      root.querySelector('#cancel-esc').addEventListener('click', close);
      root.querySelector('#save-esc').addEventListener('click', async () => {
        const f = root.querySelector('#escola-form');
        if (!f.reportValidity()) return;
        const btn = root.querySelector('#save-esc');
        btn.disabled = true;
        btn.textContent = 'Salvando...';
        try {
          await apiCall('salvarEscola', {
            escola_id: escola?.escola_id || '',
            nome_escola: f.nome_escola.value.trim(),
            inep: f.inep.value.trim(),
            zona: f.zona.value,
            ativa: f.ativa.value === 'true'
          });
          await ctx.refreshBootstrap();
          showToast('Escola salva!', 'success');
          close();
          rerender();
        } catch (err) {
          showToast(err.message, 'danger');
          btn.disabled = false;
          btn.textContent = 'Salvar';
        }
      });
    }
  });
}

function renderTurmasTab(body, ctx, canEdit, rerender) {
  const escolas = ctx.catalog.escolas || [];
  const turmas = ctx.catalog.turmas || [];
  const escMap = new Map(escolas.map((e) => [e.escola_id, e.nome_escola]));

  body.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Turmas</h3>
          <p class="card-subtitle">${turmas.length} turma(s) cadastrada(s).</p>
        </div>
        ${canEdit ? `<button class="btn btn-primary" id="btn-nova-turma">+ Nova Turma</button>` : ''}
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Escola</th><th>Série</th><th>Turma</th><th>Turno</th><th>Ano</th><th>Status</th>${canEdit ? '<th>Ação</th>' : ''}</tr></thead>
          <tbody>
            ${turmas.length === 0 ? `<tr><td colspan="${canEdit ? 7 : 6}" style="text-align:center;color:var(--text-secondary);">Nenhuma turma cadastrada.</td></tr>` : ''}
            ${turmas.map((t) => `
              <tr>
                <td>${esc(escMap.get(t.escola_id) || t.escola_id)}</td>
                <td>${esc(getSerieLabel(t.serie))}</td>
                <td><strong>${esc(t.nome_turma)}</strong></td>
                <td>${esc(t.turno)}</td>
                <td class="tabular-nums">${esc(t.ano_letivo)}</td>
                <td><span class="badge ${t.ativa === false || t.ativa === 'false' ? 'badge-danger' : 'badge-success'}">${t.ativa === false || t.ativa === 'false' ? 'Inativa' : 'Ativa'}</span></td>
                ${canEdit ? `<td><button class="btn btn-sm" data-edit-turma="${esc(t.turma_id)}">Editar</button></td>` : ''}
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  body.querySelector('#btn-nova-turma')?.addEventListener('click', () => openTurmaModal(null, ctx, rerender));
  body.querySelectorAll('[data-edit-turma]').forEach((b) => {
    b.addEventListener('click', () => {
      const t = turmas.find((x) => x.turma_id === b.dataset.editTurma);
      if (t) openTurmaModal(t, ctx, rerender);
    });
  });
}

function openTurmaModal(turma, ctx, rerender) {
  const isAtiva = (e) => e && e.ativa !== false && e.ativa !== 'false';
  const escolas = (ctx.catalog.escolas || []).filter((e) => isAtiva(e) || turma?.escola_id === e.escola_id);
  openModal({
    title: turma ? 'Editar Turma' : 'Nova Turma',
    bodyHtml: `
      <form id="turma-form" class="grid" style="gap:12px;">
        <div class="field">
          <label>Escola *</label>
          <select class="select" name="escola_id" required>
            ${escolas.map((e) => `<option value="${esc(e.escola_id)}" ${turma?.escola_id === e.escola_id ? 'selected' : ''}>${esc(e.nome_escola)}${isAtiva(e) ? '' : ' (Inativa)'}</option>`).join('')}
          </select>
        </div>
        <div class="form-grid">
          <div class="field">
            <label>Série *</label>
            <select class="select" name="serie" required>
              ${SERIES_LIST.map((s) => `<option value="${s.code}" ${turma?.serie === s.code ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>Nome da Turma *</label><input class="input" name="nome_turma" value="${esc(turma?.nome_turma || '')}" placeholder="Ex.: 5º Ano A" required /></div>
          <div class="field">
            <label>Turno</label>
            <select class="select" name="turno">
              ${['MATUTINO', 'VESPERTINO', 'NOTURNO', 'INTEGRAL'].map((tr) => `<option value="${tr}" ${(turma?.turno || 'MATUTINO') === tr ? 'selected' : ''}>${tr}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>Ano Letivo</label><input class="input" name="ano_letivo" type="number" value="${esc(turma?.ano_letivo || new Date().getFullYear())}" required /></div>
          <div class="field">
            <label>Situação</label>
            <select class="select" name="ativa">
              <option value="true" ${turma?.ativa !== false && turma?.ativa !== 'false' ? 'selected' : ''}>Ativa</option>
              <option value="false" ${turma?.ativa === false || turma?.ativa === 'false' ? 'selected' : ''}>Inativa</option>
            </select>
          </div>
        </div>
      </form>
    `,
    footerHtml: `<button class="btn" id="cancel-trm">Cancelar</button><button class="btn btn-primary" id="save-trm">Salvar</button>`,
    onMount: (root, close) => {
      root.querySelector('#cancel-trm').addEventListener('click', close);
      root.querySelector('#save-trm').addEventListener('click', async () => {
        const f = root.querySelector('#turma-form');
        if (!f.reportValidity()) return;
        const btn = root.querySelector('#save-trm');
        btn.disabled = true;
        btn.textContent = 'Salvando...';
        try {
          await apiCall('salvarTurma', {
            turma_id: turma?.turma_id || '',
            escola_id: f.escola_id.value,
            serie: f.serie.value,
            nome_turma: f.nome_turma.value.trim(),
            turno: f.turno.value,
            ano_letivo: Number(f.ano_letivo.value),
            ativa: f.ativa.value === 'true'
          });
          await ctx.refreshBootstrap();
          showToast('Turma salva!', 'success');
          close();
          rerender();
        } catch (err) {
          showToast(err.message, 'danger');
          btn.disabled = false;
          btn.textContent = 'Salvar';
        }
      });
    }
  });
}

async function renderUsuariosTab(body, ctx, canManage, cache, setCache, rerender) {
  body.innerHTML = `<div class="card"><p style="color:var(--text-secondary);">Carregando usuários...</p></div>`;
  let usuarios = cache;
  try {
    const res = await apiCall('listarUsuarios');
    usuarios = res.usuarios || [];
    setCache(usuarios);
  } catch (err) {
    body.innerHTML = `<div class="card"><p style="color:var(--danger);">${esc(err.message)}</p></div>`;
    return;
  }

  const escMap = new Map((ctx.catalog.escolas || []).map((e) => [e.escola_id, e.nome_escola]));
  const isAdm = ctx.user.perfil === PERFIS.ADM;

  body.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">${isAdm ? 'Gestão de Usuários (Todos os Perfis)' : 'Gestão de Acessos Escolares (Perfil ESCOLA)'}</h3>
          <p class="card-subtitle">${usuarios.length} usuário(s) encontrado(s).</p>
        </div>
        ${canManage ? `<button class="btn btn-primary" id="btn-novo-usr">+ Novo Usuário</button>` : ''}
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Nome / Login</th><th>Perfil</th><th>Escola Vinculada</th><th>Status</th><th>Último Acesso</th><th>Ações</th></tr></thead>
          <tbody>
            ${usuarios.map((u) => `
              <tr>
                <td><strong>${esc(u.nome)}</strong><div style="font-size:12px;color:var(--text-secondary);">${esc(u.login)}</div></td>
                <td><span class="badge ${u.perfil === 'ADM' ? 'badge-danger' : (u.perfil === 'TECNICO_SEMED' ? 'badge-accent' : 'badge-neutral')}">${esc(PERFIL_LABELS[u.perfil] || u.perfil)}</span></td>
                <td>${esc(u.escola_id ? (escMap.get(u.escola_id) || u.escola_id) : 'Rede Municipal')}</td>
                <td><span class="badge ${u.ativo ? 'badge-success' : 'badge-danger'}">${u.ativo ? 'Ativo' : 'Inativo'}</span></td>
                <td class="tabular-nums" style="font-size:12px;">${esc(formatDateTime(u.ultimo_acesso))}</td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button class="btn btn-sm" data-edit-usr="${esc(u.usuario_id)}">Editar</button>
                    <button class="btn btn-sm" data-reset-usr="${esc(u.usuario_id)}">🔑 Reset Senha</button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  body.querySelector('#btn-novo-usr')?.addEventListener('click', () => openUsuarioModal(null, ctx, rerender));
  body.querySelectorAll('[data-edit-usr]').forEach((b) => {
    b.addEventListener('click', () => {
      const u = usuarios.find((x) => x.usuario_id === b.dataset.editUsr);
      if (u) openUsuarioModal(u, ctx, rerender);
    });
  });
  body.querySelectorAll('[data-reset-usr]').forEach((b) => {
    b.addEventListener('click', () => {
      const u = usuarios.find((x) => x.usuario_id === b.dataset.resetUsr);
      if (!u) return;
      openModal({
        title: `Resetar Senha — ${u.login}`,
        bodyHtml: `
          <div class="field">
            <label>Nova Senha Temporária (mínimo 8 caracteres)</label>
            <input class="input" id="reset-pass-inp" type="password" minlength="8" placeholder="O usuário será obrigado a trocar no login" />
          </div>
        `,
        footerHtml: `<button class="btn" id="cancel-rst">Cancelar</button><button class="btn btn-warning" id="ok-rst">Confirmar Reset</button>`,
        onMount: (root, close) => {
          root.querySelector('#cancel-rst').addEventListener('click', close);
          root.querySelector('#ok-rst').addEventListener('click', async () => {
            const p = root.querySelector('#reset-pass-inp').value;
            if (p.length < 8) return showToast('Mínimo 8 caracteres.', 'warning');
            const btn = root.querySelector('#ok-rst');
            btn.disabled = true;
            btn.textContent = 'Resetando...';
            try {
              await apiCall('resetarSenhaUsuario', { usuario_id: u.usuario_id, nova_senha: p });
              showToast('Senha temporária definida!', 'success');
              close();
            } catch (err) {
              showToast(err.message, 'danger');
              btn.disabled = false;
              btn.textContent = 'Confirmar Reset';
            }
          });
        }
      });
    });
  });
}

function openUsuarioModal(target, ctx, rerender) {
  const isAdm = ctx.user.perfil === PERFIS.ADM;
  const isAtiva = (e) => e && e.ativa !== false && e.ativa !== 'false';
  const escolas = (ctx.catalog.escolas || []).filter((e) => isAtiva(e) || target?.escola_id === e.escola_id);
  const perfilInicial = target?.perfil || PERFIS.ESCOLA;

  openModal({
    title: target ? `Editar Usuário — ${target.login}` : 'Novo Usuário',
    bodyHtml: `
      <form id="usr-form" class="grid" style="gap:12px;">
        <div class="form-grid">
          <div class="field"><label>Nome Completo *</label><input class="input" name="nome" value="${esc(target?.nome || '')}" required /></div>
          <div class="field"><label>Login *</label><input class="input" name="login" value="${esc(target?.login || '')}" required /></div>
          <div class="field">
            <label>Perfil *</label>
            <select class="select" name="perfil" id="usr-perfil-sel">
              ${isAdm ? `<option value="ADM" ${perfilInicial === 'ADM' ? 'selected' : ''}>Administrador (ADM)</option>` : ''}
              ${isAdm ? `<option value="TECNICO_SEMED" ${perfilInicial === 'TECNICO_SEMED' ? 'selected' : ''}>Técnico SEMED</option>` : ''}
              <option value="ESCOLA" ${perfilInicial === 'ESCOLA' ? 'selected' : ''}>Perfil Escolar (ESCOLA)</option>
            </select>
          </div>
          <div class="field" id="usr-escola-wrap">
            <label>Escola Vinculada *</label>
            <select class="select" name="escola_id">
              <option value="">Selecione a escola...</option>
              ${escolas.map((e) => `<option value="${esc(e.escola_id)}" ${target?.escola_id === e.escola_id ? 'selected' : ''}>${esc(e.nome_escola)}${isAtiva(e) ? '' : ' (Inativa)'}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>${target ? 'Nova Senha (deixe em branco para manter)' : 'Senha Inicial (mín. 8 caracteres) *'}</label>
            <input class="input" name="senha" type="password" ${target ? '' : 'required minlength="8"'} />
          </div>
          <div class="field">
            <label>Status</label>
            <select class="select" name="ativo">
              <option value="true" ${target?.ativo !== false ? 'selected' : ''}>Ativo</option>
              <option value="false" ${target?.ativo === false ? 'selected' : ''}>Inativo</option>
            </select>
          </div>
        </div>
      </form>
    `,
    footerHtml: `<button class="btn" id="cancel-usr">Cancelar</button><button class="btn btn-primary" id="save-usr">Salvar</button>`,
    onMount: (root, close) => {
      const pSel = root.querySelector('#usr-perfil-sel');
      const eWrap = root.querySelector('#usr-escola-wrap');
      const eSel = eWrap.querySelector('select');
      const syncEscolaVis = () => {
        const isEsc = pSel.value === 'ESCOLA';
        eWrap.style.display = isEsc ? 'flex' : 'none';
        eSel.required = isEsc;
      };
      pSel.addEventListener('change', syncEscolaVis);
      syncEscolaVis();

      root.querySelector('#cancel-usr').addEventListener('click', close);
      root.querySelector('#save-usr').addEventListener('click', async () => {
        const f = root.querySelector('#usr-form');
        if (!f.reportValidity()) return;
        const btn = root.querySelector('#save-usr');
        btn.disabled = true;
        btn.textContent = 'Salvando...';
        try {
          await apiCall('salvarUsuario', {
            usuario_id: target?.usuario_id || '',
            nome: f.nome.value.trim(),
            login: f.login.value.trim(),
            perfil: f.perfil.value,
            escola_id: f.escola_id.value,
            senha: f.senha.value,
            ativo: f.ativo.value === 'true'
          });
          showToast('Usuário salvo!', 'success');
          close();
          rerender();
        } catch (err) {
          showToast(err.message, 'danger');
          btn.disabled = false;
          btn.textContent = 'Salvar';
        }
      });
    }
  });
}
