// ============================================================================
// Cadastros Estruturantes: Escolas, Turmas, Provas/Gabaritos e Usuários
// - ADM: acesso total a Escolas, Turmas, Provas e todos os Usuários
// - TECNICO_SEMED: gerencia usuários ESCOLA e consulta Escolas/Provas
// - Criação de Provas: padrão 4 alternativas (A-D) + opção 5 (A-E),
//   quantidade de questões digitável (padrão 20, faixa 1..60)
// ============================================================================

import { apiCall } from '../api.js';
import {
  ALFABETO_TURMAS, APP_CONFIG, PERFIS, PERFIL_LABELS, PROVA_STATUS_LABELS,
  SERIES_GROUPS, SERIES_LIST, getAlternativesForCount, getSerieLabel,
  getSerieShortLabel
} from '../config.js';
import { openPrintableAnswerSheet } from '../sheet-generator.js';
import { SEMED_LAYOUT_ID, isSemedLayout } from '../omr/templates.js';
import { icon } from '../icons.js';
import {
  MATERIA_CORES_PADRAO, autoDistributeAreas, esc, formatAreaRangeLabel,
  formatDateTime, formatQuestionLabel, getFirstWord, getProvaAreas, normalizeName,
  openConfirmDeleteModal, openModal, safeJsonParse, showToast, validateAreasIntervals
} from '../utils.js';

export async function renderCadastrosView(container, ctx, initialTab = 'provas') {
  const { user } = ctx;
  const isAdm = user.perfil === PERFIS.ADM;
  const isSemed = user.perfil === PERFIS.TECNICO_SEMED;

  const availableTabs = isAdm
    ? [
        { id: 'provas', icon: 'file-text', label: 'Provas & Gabaritos' },
        { id: 'materias', icon: 'book', label: 'Matérias' },
        { id: 'escolas', icon: 'school', label: 'Escolas' },
        { id: 'turmas', icon: 'layers', label: 'Turmas' },
        { id: 'usuarios', icon: 'users', label: 'Usuários' },
        { id: 'lixeira', icon: 'refresh', label: 'Lixeira (7 dias)' }
      ]
    : [
        { id: 'usuarios', icon: 'users', label: 'Acessos Escolares' },
        { id: 'provas', icon: 'file-text', label: 'Provas (Consulta / Cartão A4)' },
        { id: 'escolas', icon: 'school', label: 'Escolas (Consulta)' }
      ];

  let activeTab = availableTabs.some((t) => t.id === initialTab) ? initialTab : availableTabs[0].id;
  let usuariosCache = [];

  async function render() {
    container.innerHTML = `
      <div class="tabs">
        ${availableTabs.map((t) => `
          <button class="tab-btn ${t.id === activeTab ? 'active' : ''}" data-tab="${t.id}">${icon(t.icon, { size: 15 })} ${esc(t.label)}</button>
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
    else if (activeTab === 'materias') renderMateriasTab(body, ctx, isAdm, render);
    else if (activeTab === 'escolas') renderEscolasTab(body, ctx, isAdm, render);
    else if (activeTab === 'turmas') renderTurmasTab(body, ctx, isAdm, render);
    else if (activeTab === 'usuarios') await renderUsuariosTab(body, ctx, isAdm || isSemed, usuariosCache, (u) => { usuariosCache = u; }, render);
    else if (activeTab === 'lixeira' && isAdm) await renderLixeiraTab(body, ctx, render);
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
          <p class="card-subtitle">Suporta provas de matéria única ou multidisciplinares com intervalos por matéria (padrão: 4 alt. A–D e 20 questões).</p>
        </div>
        ${canEdit ? `<button class="btn btn-primary" id="btn-nova-prova">${icon('plus', { size: 15 })} Nova Prova</button>` : ''}
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Título / Matérias</th>
              <th>Série / Ano</th>
              <th>Estrutura</th>
              <th>Nota Máx.</th>
              <th>Status</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            ${provas.length === 0 ? `<tr><td colspan="6" style="text-align:center;color:var(--text-secondary);">Nenhuma prova cadastrada.</td></tr>` : ''}
            ${provas.map((p) => {
              const areas = getProvaAreas(p);
              return `
                <tr>
                  <td>
                    <strong>${esc(p.titulo)}</strong>
                    <div style="font-size:12px;color:var(--text-secondary);margin-top:2px;">${esc(p.etapa || '')}</div>
                    <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:5px;">
                      ${areas.map((a) => `
                        <span class="badge badge-neutral" style="border-color:${esc(a.cor_hex)};color:var(--text-primary);font-size:11px;">
                          <span style="width:7px;height:7px;border-radius:50%;background:${esc(a.cor_hex)};display:inline-block;"></span>
                          ${esc(a.nome)}${areas.length > 1 || a.numeracao_local ? ` (${esc(formatAreaRangeLabel(a))})` : ''}
                        </span>
                      `).join('')}
                    </div>
                  </td>
                  <td>${esc(getSerieLabel(p.serie))}<div style="font-size:12px;color:var(--text-secondary);">${esc(p.ano_letivo)}</div></td>
                  <td class="tabular-nums">
                    <span class="badge badge-accent">${p.total_questoes}Q</span>
                    <span class="badge badge-neutral">${p.alternativas_qtd === 5 ? '5 alt (A–E)' : '4 alt (A–D)'}</span>
                    <div style="font-size:11px;color:var(--text-secondary);margin-top:3px;">Layout ${esc(p.layout_cartao_id)}</div>
                  </td>
                  <td class="tabular-nums">${esc(p.nota_maxima)}</td>
                  <td><span class="badge ${p.status === 'EM_CORRECAO' ? 'badge-success' : (p.status === 'ENCERRADA' ? 'badge-neutral' : 'badge-warning')}"><span class="badge-dot"></span>${esc(PROVA_STATUS_LABELS[p.status] || p.status)}</span></td>
                  <td>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      <button class="btn btn-sm" data-print-prova="${esc(p.prova_id)}">${icon(isSemedLayout(p.layout_cartao_id) ? 'image' : 'printer', { size: 14 })} ${isSemedLayout(p.layout_cartao_id) ? 'Cartão (PNG)' : 'Cartão A4'}</button>
                      ${canEdit ? `<button class="btn btn-sm" data-edit-prova="${esc(p.prova_id)}">Editar</button>` : ''}
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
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

function renderMateriasTab(body, ctx, canEdit, rerender) {
  const materias = ctx.catalog.materias || [];
  body.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Matérias / Áreas de Conhecimento</h3>
          <p class="card-subtitle">Base padrão: Português e Matemática. Cadastre outras matérias (Arte, Educação Física, Ciências, etc.) para usar em provas multidisciplinares.</p>
        </div>
        ${canEdit ? `<button class="btn btn-primary" id="btn-nova-materia">${icon('plus', { size: 15 })} Nova Matéria</button>` : ''}
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr><th>Cor</th><th>Nome da Matéria</th><th>Status</th>${canEdit ? '<th>Ação</th>' : ''}</tr>
          </thead>
          <tbody>
            ${materias.length === 0 ? `<tr><td colspan="${canEdit ? 4 : 3}" style="text-align:center;color:var(--text-secondary);">Nenhuma matéria cadastrada.</td></tr>` : ''}
            ${materias.map((m) => `
              <tr>
                <td style="width:52px;">
                  <span style="display:inline-block;width:22px;height:22px;border-radius:6px;background:${esc(m.cor_hex || '#3B82F6')};border:1px solid var(--border-strong);"></span>
                </td>
                <td><strong>${esc(m.nome)}</strong><div style="font-size:11px;color:var(--text-secondary);">${esc(m.materia_id)}</div></td>
                <td><span class="badge ${m.ativa === false || m.ativa === 'false' ? 'badge-danger' : 'badge-success'}"><span class="badge-dot"></span>${m.ativa === false || m.ativa === 'false' ? 'Inativa' : 'Ativa'}</span></td>
                ${canEdit ? `<td><button class="btn btn-sm" data-edit-mat="${esc(m.materia_id)}">Editar</button></td>` : ''}
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  body.querySelector('#btn-nova-materia')?.addEventListener('click', () => openMateriaModal(null, ctx, rerender));
  body.querySelectorAll('[data-edit-mat]').forEach((b) => {
    b.addEventListener('click', () => {
      const m = materias.find((x) => x.materia_id === b.dataset.editMat);
      if (m) openMateriaModal(m, ctx, rerender);
    });
  });
}

function openMateriaModal(materia, ctx, rerender) {
  let selectedColor = materia?.cor_hex || MATERIA_CORES_PADRAO[(ctx.catalog.materias || []).length % MATERIA_CORES_PADRAO.length];
  openModal({
    title: materia ? `Editar Matéria — ${materia.nome}` : 'Nova Matéria',
    bodyHtml: `
      <form id="materia-form" class="grid" style="gap:12px;">
        <div class="field">
          <label>Nome da Matéria *</label>
          <input class="input" name="nome" value="${esc(materia?.nome || '')}" placeholder="Ex.: Arte, Educação Física, Ciências" minlength="2" maxlength="60" required />
        </div>
        <div class="field">
          <label>Cor de Identificação</label>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;" id="mat-color-picks">
            ${MATERIA_CORES_PADRAO.map((c) => `
              <button type="button" data-cor="${c}" style="width:30px;height:30px;border-radius:8px;background:${c};border:3px solid ${selectedColor.toUpperCase() === c ? '#FFFFFF' : 'transparent'};cursor:pointer;" title="${c}"></button>
            `).join('')}
            <input type="color" id="mat-cor-custom" value="${esc(selectedColor)}" style="width:36px;height:30px;padding:0;border:1px solid var(--border);border-radius:6px;background:transparent;cursor:pointer;" title="Cor personalizada" />
          </div>
        </div>
        <div class="field">
          <label>Situação</label>
          <select class="select" name="ativa">
            <option value="true" ${materia?.ativa !== false && materia?.ativa !== 'false' ? 'selected' : ''}>Ativa</option>
            <option value="false" ${materia?.ativa === false || materia?.ativa === 'false' ? 'selected' : ''}>Inativa</option>
          </select>
        </div>
      </form>
    `,
    footerHtml: `
      ${materia && ctx.user.perfil === PERFIS.ADM ? `<button type="button" class="btn btn-danger" id="del-mat" style="margin-right:auto;">Excluir</button>` : ''}
      <button class="btn" id="cancel-mat">Cancelar</button>
      <button class="btn btn-primary" id="save-mat">Salvar Matéria</button>
    `,
    onMount: (root, close) => {
      root.querySelector('#del-mat')?.addEventListener('click', () => {
        openConfirmDeleteModal({
          entityLabel: 'Matéria',
          itemName: materia.nome,
          itemId: materia.materia_id,
          expectedText: materia.nome,
          expectedPrompt: 'Escreva o nome da matéria',
          onConfirm: async () => {
            await apiCall('excluirMateria', { materia_id: materia.materia_id });
            await ctx.refreshBootstrap();
            showToast(`Matéria "${materia.nome}" excluída (backup salvo por 7 dias na Lixeira).`, 'success', 4500);
            rerender();
          }
        });
      });
      const customInp = root.querySelector('#mat-cor-custom');
      const syncSwatches = () => {
        root.querySelectorAll('[data-cor]').forEach((b) => {
          b.style.borderColor = b.dataset.cor.toUpperCase() === selectedColor.toUpperCase() ? '#FFFFFF' : 'transparent';
        });
        customInp.value = selectedColor;
      };
      root.querySelectorAll('[data-cor]').forEach((b) => {
        b.addEventListener('click', () => {
          selectedColor = b.dataset.cor;
          syncSwatches();
        });
      });
      customInp.addEventListener('input', () => {
        selectedColor = customInp.value.toUpperCase();
        syncSwatches();
      });

      root.querySelector('#cancel-mat').addEventListener('click', close);
      root.querySelector('#save-mat').addEventListener('click', async () => {
        const f = root.querySelector('#materia-form');
        if (!f.reportValidity()) return;
        const btn = root.querySelector('#save-mat');
        btn.disabled = true;
        btn.textContent = 'Salvando...';
        try {
          await apiCall('salvarMateria', {
            materia_id: materia?.materia_id || '',
            nome: f.nome.value.trim(),
            cor_hex: selectedColor,
            ativa: f.ativa.value === 'true'
          });
          await ctx.refreshBootstrap();
          showToast('Matéria salva com sucesso!', 'success');
          close();
          rerender();
        } catch (err) {
          showToast(err.message, 'danger');
          btn.disabled = false;
          btn.textContent = 'Salvar Matéria';
        }
      });
    }
  });
}

function openProvaModal(prova, ctx, rerender) {
  const isEdit = Boolean(prova);
  let layoutMode = isEdit
    ? (isSemedLayout(prova.layout_cartao_id) ? SEMED_LAYOUT_ID : 'MODULAR_CONTINUO')
    : SEMED_LAYOUT_ID; // Novo padrão: Cartão SEMED (LP 1–20 + MAT 1–20)

  const existingGab = isEdit ? safeJsonParse(prova.gabarito_json, []) : [];

  const isAtiva = (m) => m && m.ativa !== false && m.ativa !== 'false';
  const getCatalogMaterias = () => {
    const raw = ctx.catalog.materias || [];
    if (raw.length > 0) return raw;
    return [
      { materia_id: 'MAT_PORTUGUES', nome: 'Língua Portuguesa', cor_hex: '#3B82F6', ativa: true },
      { materia_id: 'MAT_MATEMATICA', nome: 'Matemática', cor_hex: '#22C55E', ativa: true }
    ];
  };

  const findCatalogMateria = (keyword, fallback) => {
    const all = getCatalogMaterias();
    const match = all.find((m) => normalizeName(m.nome).includes(keyword));
    return match || fallback;
  };

  const getSemedBlockAreas = (qtdLp, qtdMat) => {
    const matLp = findCatalogMateria('PORTUG', { materia_id: 'MAT_PORTUGUES', nome: 'Língua Portuguesa', cor_hex: '#3B82F6' });
    const matMat = findCatalogMateria('MATEM', { materia_id: 'MAT_MATEMATICA', nome: 'Matemática', cor_hex: '#22C55E' });
    const out = [];
    let cursor = 1;
    if (qtdLp > 0) {
      out.push({
        materia_id: String(matLp.materia_id || ''),
        nome: String(matLp.nome || 'Língua Portuguesa'),
        cor_hex: String(matLp.cor_hex || '#3B82F6'),
        inicio: cursor,
        fim: cursor + qtdLp - 1,
        bloco_cartao: 'LP',
        sigla: 'LP',
        numeracao_local: true
      });
      cursor += qtdLp;
    }
    if (qtdMat > 0) {
      out.push({
        materia_id: String(matMat.materia_id || ''),
        nome: String(matMat.nome || 'Matemática'),
        cor_hex: String(matMat.cor_hex || '#22C55E'),
        inicio: cursor,
        fim: cursor + qtdMat - 1,
        bloco_cartao: 'MAT',
        sigla: 'MAT',
        numeracao_local: true
      });
    }
    return out;
  };

  // Inicializa quantidades LP/MAT para o modo Cartão Padrão SEMED
  let semedQtdLp = 20;
  let semedQtdMat = 20;
  if (isEdit && layoutMode === SEMED_LAYOUT_ID) {
    const existingAreas = getProvaAreas(prova);
    const lpArea = existingAreas.find((a) => a.bloco_cartao === 'LP' || normalizeName(a.nome).includes('PORTUG'));
    const matArea = existingAreas.find((a) => a.bloco_cartao === 'MAT' || normalizeName(a.nome).includes('MATEM'));
    semedQtdLp = lpArea ? Math.min(20, Math.max(0, Number(lpArea.fim) - Number(lpArea.inicio) + 1)) : 0;
    semedQtdMat = matArea ? Math.min(20, Math.max(0, Number(matArea.fim) - Number(matArea.inicio) + 1)) : 0;
    if (semedQtdLp + semedQtdMat === 0) {
      semedQtdLp = Math.min(20, Number(prova.total_questoes || 20));
    }
  }

  let totalQuestoes = isEdit
    ? Number(prova.total_questoes)
    : (layoutMode === SEMED_LAYOUT_ID ? semedQtdLp + semedQtdMat : APP_CONFIG.PROVA_DEFAULTS.TOTAL_QUESTOES);
  let alternativasQtd = isEdit
    ? Number(prova.alternativas_qtd)
    : (layoutMode === SEMED_LAYOUT_ID ? 4 : APP_CONFIG.PROVA_DEFAULTS.ALTERNATIVAS_QTD);

  // Estado inicial das áreas/matérias selecionadas (usado no modo MODULAR_CONTINUO)
  let selectedAreas = isEdit
    ? getProvaAreas(prova).map((a) => ({ ...a }))
    : (() => {
        const ativos = getCatalogMaterias().filter(isAtiva);
        const first = ativos[0] || { materia_id: 'MAT_PORTUGUES', nome: 'Língua Portuguesa', cor_hex: '#3B82F6' };
        return [{
          materia_id: String(first.materia_id || ''),
          nome: String(first.nome),
          cor_hex: String(first.cor_hex || '#3B82F6'),
          inicio: 1,
          fim: totalQuestoes
        }];
      })();

  let showQuickAddMateria = false;

  const gabaritoState = [];
  const syncGabaritoLength = (newLen, newAlt) => {
    const validLetters = getAlternativesForCount(newAlt);
    while (gabaritoState.length < newLen) {
      const qNum = gabaritoState.length + 1;
      const old = existingGab[qNum - 1];
      const oldAnulada = Boolean(old?.anulada_banca);
      const rawOld = old ? String(old.resposta || '').trim().toUpperCase() : '';
      const resp = !oldAnulada && validLetters.includes(rawOld) ? rawOld : '';
      gabaritoState.push({
        numero: qNum,
        resposta: resp,
        anulada_banca: oldAnulada,
        peso: Number(old?.peso || 1)
      });
    }
    gabaritoState.length = newLen;
    gabaritoState.forEach((g) => {
      if (!g.anulada_banca && g.resposta && !validLetters.includes(g.resposta)) {
        g.resposta = '';
      }
    });
  };
  syncGabaritoLength(totalQuestoes, alternativasQtd);
  const initialStatus = prova?.status || APP_CONFIG.PROVA_DEFAULTS.STATUS || 'RASCUNHO';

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
            <label>Modelo de Cartão-Resposta *</label>
            <select class="select" name="layout_mode" id="prova-layout-select">
              <option value="${SEMED_LAYOUT_ID}" ${layoutMode === SEMED_LAYOUT_ID ? 'selected' : ''}>Cartão Padrão SEMED (LP 1–20 + MAT 1–20 • A–D)</option>
              <option value="MODULAR_CONTINUO" ${layoutMode !== SEMED_LAYOUT_ID ? 'selected' : ''}>Cartão Modular Contínuo (Q01–Q60)</option>
            </select>
          </div>
          <div class="field" id="field-alt-wrap">
            <label>Alternativas por Questão</label>
            <select class="select" name="alternativas_qtd" id="prova-alt-select">
              <option value="4" ${alternativasQtd === 4 ? 'selected' : ''}>4 alternativas (A, B, C, D) — Padrão</option>
              <option value="5" ${alternativasQtd === 5 ? 'selected' : ''}>5 alternativas (A, B, C, D, E)</option>
            </select>
          </div>
          <div class="field" id="field-qtd-wrap">
            <label>Quantidade de Questões (1 a 60)</label>
            <input class="input" name="total_questoes" id="prova-qtd-input" type="number" min="1" max="60" value="${totalQuestoes}" required />
          </div>
          <div class="field">
            <label>Status da Prova</label>
            <select class="select" name="status" id="prova-status-select">
              <option value="RASCUNHO" ${initialStatus === 'RASCUNHO' ? 'selected' : ''}>Rascunho (visível apenas ADM; permite gabarito incompleto)</option>
              <option value="EM_APLICACAO" ${initialStatus === 'EM_APLICACAO' ? 'selected' : ''}>Em Aplicação (escolas sem lançamento e sem desempenho)</option>
              <option value="EM_CORRECAO" ${initialStatus === 'EM_CORRECAO' ? 'selected' : ''}>Em Correção (libera lançamento; desempenho oculto às escolas)</option>
              <option value="ENCERRADA" ${initialStatus === 'ENCERRADA' ? 'selected' : ''}>Encerrada (fecha lançamentos e libera desempenho geral às escolas)</option>
            </select>
          </div>
        </div>

        <div style="border-top:1px solid var(--border);padding-top:12px;" id="prova-areas-section"></div>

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
      ${isEdit && ctx.user.perfil === PERFIS.ADM ? `<button type="button" class="btn btn-danger" id="btn-del-prova" style="margin-right:auto;">Excluir Prova</button>` : ''}
      <button class="btn" id="btn-cancel-prova">Cancelar</button>
      <button class="btn btn-primary" id="btn-save-prova">Salvar Prova</button>
    `,
    onMount: (root, close) => {
      root.querySelector('#btn-del-prova')?.addEventListener('click', () => {
        openConfirmDeleteModal({
          entityLabel: 'Prova',
          itemName: prova.titulo,
          itemId: prova.prova_id,
          expectedText: prova.titulo,
          expectedPrompt: 'Escreva o nome da prova',
          warningNote: 'Somente esta prova aberta (ID acima) será excluída, junto com eventuais resultados vinculados a ela.',
          onConfirm: async () => {
            await apiCall('excluirProva', { prova_id: prova.prova_id });
            await ctx.refreshBootstrap();
            showToast(`Prova "${prova.titulo}" excluída (backup salvo por 7 dias na Lixeira).`, 'success', 4500);
            rerender();
          }
        });
      });
      const areasSlot = root.querySelector('#prova-areas-section');
      const editor = root.querySelector('#prova-gab-editor');
      const layoutSel = root.querySelector('#prova-layout-select');
      const altSel = root.querySelector('#prova-alt-select');
      const qtdInp = root.querySelector('#prova-qtd-input');
      const altWrap = root.querySelector('#field-alt-wrap');
      const qtdWrap = root.querySelector('#field-qtd-wrap');
      const countBadge = root.querySelector('#prova-gab-count');
      const saveBtn = root.querySelector('#btn-save-prova');

      const isSameArea = (a, b) =>
        (a.materia_id && b.materia_id && String(a.materia_id) === String(b.materia_id)) ||
        String(a.nome || '').trim().toLowerCase() === String(b.nome || '').trim().toLowerCase();

      const getNormalizedAreasForValidation = () => {
        if (layoutMode === SEMED_LAYOUT_ID) {
          return getSemedBlockAreas(semedQtdLp, semedQtdMat);
        }
        if (selectedAreas.length === 1) {
          return [{ ...selectedAreas[0], inicio: 1, fim: totalQuestoes }];
        }
        return selectedAreas;
      };

      const syncModeFieldsVisibility = () => {
        const semed = layoutMode === SEMED_LAYOUT_ID;
        if (semed) {
          alternativasQtd = 4;
          altSel.value = '4';
          altSel.disabled = true;
          totalQuestoes = Math.max(0, semedQtdLp + semedQtdMat);
          qtdInp.value = Math.max(1, totalQuestoes);
          qtdInp.readOnly = true;
          if (altWrap) altWrap.style.opacity = '0.72';
          if (qtdWrap) qtdWrap.style.opacity = '0.72';
        } else {
          altSel.disabled = false;
          qtdInp.readOnly = false;
          if (altWrap) altWrap.style.opacity = '1';
          if (qtdWrap) qtdWrap.style.opacity = '1';
        }
      };

      const renderGabRows = () => {
        const letters = getAlternativesForCount(alternativasQtd);
        const normAreas = getNormalizedAreasForValidation();
        const validation = validateAreasIntervals(normAreas, totalQuestoes);
        const filledCount = gabaritoState.filter((g) => g.anulada_banca || letters.includes(g.resposta)).length;
        const allFilled = totalQuestoes > 0 && filledCount === totalQuestoes;
        countBadge.className = `badge ${allFilled ? 'badge-success' : 'badge-warning'}`;
        countBadge.textContent = `${filledCount}/${totalQuestoes} preenchidas • ${letters.join('/')}`;

        if (totalQuestoes <= 0) {
          editor.innerHTML = `<div style="font-size:12.5px;color:var(--warning-text);padding:8px;">Defina pelo menos 1 questão em Língua Portuguesa ou Matemática.</div>`;
          return;
        }

        let lastAreaKey = '';
        editor.innerHTML = gabaritoState.map((g, idx) => {
          const isFilled = g.anulada_banca || letters.includes(g.resposta);
          const owners = validation.ownerByQ.get(g.numero) || [];
          const qLabel = formatQuestionLabel(normAreas, g.numero);
          const areaObj = owners.length === 1 ? owners[0] : null;
          const areaKey = areaObj ? `${areaObj.nome}__${areaObj.inicio}` : '';
          const sectionHeader = layoutMode === SEMED_LAYOUT_ID && areaObj && areaKey !== lastAreaKey
            ? `<div style="display:flex;align-items:center;gap:8px;padding:6px 10px;margin:${idx > 0 ? '8px' : '0'} 0 2px;border-radius:8px;background:var(--bg-surface);border-left:4px solid ${esc(areaObj.cor_hex)};font-size:12.5px;font-weight:800;">
                <span style="width:8px;height:8px;border-radius:50%;background:${esc(areaObj.cor_hex)};display:inline-block;"></span>
                <span>${esc(areaObj.nome)}</span>
                <span style="margin-left:auto;font-size:11px;color:var(--text-secondary);font-weight:700;">${esc(formatAreaRangeLabel(areaObj))}</span>
              </div>`
            : '';
          lastAreaKey = areaKey;

          const areaTag = owners.length === 1
            ? `<span class="badge badge-neutral" style="border-color:${esc(owners[0].cor_hex)};color:var(--text-primary);font-size:10.5px;padding:2px 7px;">
                <span style="width:6px;height:6px;border-radius:50%;background:${esc(owners[0].cor_hex)};display:inline-block;"></span>
                ${esc(owners[0].nome)}
               </span>`
            : owners.length > 1
              ? `<span class="badge badge-danger" style="font-size:10.5px;padding:2px 7px;">Conflito!</span>`
              : `<span class="badge badge-warning" style="font-size:10.5px;padding:2px 7px;">Sem matéria</span>`;

          return `
            ${sectionHeader}
            <div data-gab-row="${idx}" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 10px;border:1px ${isFilled ? 'solid var(--border)' : 'dashed var(--warning)'};border-radius:8px;background:var(--bg-elevated);">
              <strong class="tabular-nums" style="min-width:56px;">${esc(qLabel)}</strong>
              ${layoutMode !== SEMED_LAYOUT_ID && selectedAreas.length > 1 ? areaTag : ''}
              <div style="display:flex;gap:5px;">
                ${letters.map((l) => `
                  <button type="button" class="btn btn-sm ${!g.anulada_banca && g.resposta === l ? 'btn-primary' : ''}"
                    style="min-width:34px;min-height:32px;padding:0;" data-q="${idx}" data-letter="${l}">${l}</button>
                `).join('')}
              </div>
              ${!isFilled ? `<span style="font-size:11px;color:var(--warning-text);font-weight:600;">Pendente</span>` : ''}
              <label style="margin-left:auto;font-size:12px;display:flex;align-items:center;gap:5px;cursor:pointer;">
                <input type="checkbox" data-anul="${idx}" ${g.anulada_banca ? 'checked' : ''} /> Anul. Banca
              </label>
            </div>
          `;
        }).join('');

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
            if (!cb.checked && !letters.includes(gabaritoState[idx].resposta)) {
              gabaritoState[idx].resposta = '';
            }
            renderGabRows();
          });
        });
      };

      const renderSemedAreasSection = () => {
        const total = semedQtdLp + semedQtdMat;
        const valid = total >= 1 && semedQtdLp >= 0 && semedQtdLp <= 20 && semedQtdMat >= 0 && semedQtdMat <= 20;
        saveBtn.disabled = !valid;

        areasSlot.innerHTML = `
          <div style="padding:12px;border-radius:10px;background:var(--bg-elevated);border:1px solid ${valid ? 'var(--border-strong)' : 'var(--danger)'};">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
              <div>
                <strong style="font-size:13.5px;">Cartão Padrão SEMED (20 LP + 20 MAT fixos no papel)</strong>
                <div style="font-size:11.5px;color:var(--text-secondary);margin-top:2px;">
                  Defina quantas questões valem nesta prova. Questões acima do limite (ex.: 16 a 20 no 2º Ano) são ignoradas automaticamente na leitura.
                </div>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn-sm" id="btn-semed-preset-15">15 + 15 (30Q)</button>
                <button type="button" class="btn btn-sm" id="btn-semed-preset-20">20 + 20 (40Q)</button>
              </div>
            </div>

            <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(220px, 1fr));gap:10px;">
              <div style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:8px;background:var(--bg-surface);border:1px solid var(--border);border-left:4px solid #3B82F6;">
                <div style="flex:1;">
                  <strong style="font-size:13px;">Língua Portuguesa</strong>
                  <div style="font-size:11px;color:var(--text-secondary);">${semedQtdLp > 0 ? `LP 01 até LP ${String(semedQtdLp).padStart(2, '0')}` : 'Não aplicada'}</div>
                </div>
                <input type="number" class="input tabular-nums" id="semed-qtd-lp" min="0" max="20" value="${semedQtdLp}" style="width:74px;min-height:36px;text-align:center;font-weight:700;" />
              </div>

              <div style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:8px;background:var(--bg-surface);border:1px solid var(--border);border-left:4px solid #22C55E;">
                <div style="flex:1;">
                  <strong style="font-size:13px;">Matemática</strong>
                  <div style="font-size:11px;color:var(--text-secondary);">${semedQtdMat > 0 ? `MAT 01 até MAT ${String(semedQtdMat).padStart(2, '0')}` : 'Não aplicada'}</div>
                </div>
                <input type="number" class="input tabular-nums" id="semed-qtd-mat" min="0" max="20" value="${semedQtdMat}" style="width:74px;min-height:36px;text-align:center;font-weight:700;" />
              </div>
            </div>

            ${!valid ? `
              <div class="alert-banner danger" style="margin-top:8px;font-size:12.5px;color:var(--danger-text);font-weight:600;">
                Informe entre 0 e 20 questões por matéria (total mínimo: 1 questão).
              </div>
            ` : `
              <div style="margin-top:8px;font-size:12px;color:var(--text-secondary);">
                Total da prova: <strong class="tabular-nums">${total} questões</strong> (${semedQtdLp} LP + ${semedQtdMat} MAT) • Alternativas: <strong>A, B, C, D</strong>.
              </div>
            `}
          </div>
        `;

        const applySemedCounts = (lp, mat) => {
          semedQtdLp = Math.min(20, Math.max(0, Math.floor(Number(lp) || 0)));
          semedQtdMat = Math.min(20, Math.max(0, Math.floor(Number(mat) || 0)));
          totalQuestoes = semedQtdLp + semedQtdMat;
          qtdInp.value = Math.max(1, totalQuestoes);
          syncGabaritoLength(totalQuestoes, 4);
          renderSemedAreasSection();
          renderGabRows();
        };

        areasSlot.querySelector('#btn-semed-preset-15')?.addEventListener('click', () => applySemedCounts(15, 15));
        areasSlot.querySelector('#btn-semed-preset-20')?.addEventListener('click', () => applySemedCounts(20, 20));
        areasSlot.querySelector('#semed-qtd-lp')?.addEventListener('change', (e) => applySemedCounts(e.target.value, semedQtdMat));
        areasSlot.querySelector('#semed-qtd-mat')?.addEventListener('change', (e) => applySemedCounts(semedQtdLp, e.target.value));
      };

      const renderAreasSection = () => {
        if (layoutMode === SEMED_LAYOUT_ID) {
          renderSemedAreasSection();
          return;
        }
        const allMats = getCatalogMaterias();
        const availableMats = allMats.filter((m) => isAtiva(m) || selectedAreas.some((a) => isSameArea(a, m)));
        selectedAreas.forEach((a) => {
          if (!availableMats.some((m) => isSameArea(m, a))) {
            availableMats.push({ materia_id: a.materia_id, nome: a.nome, cor_hex: a.cor_hex, ativa: true });
          }
        });

        const normAreas = getNormalizedAreasForValidation();
        const validation = validateAreasIntervals(normAreas, totalQuestoes);

        const buildStripHtml = (valObj) => (selectedAreas.length >= 2
          ? `
            <div style="margin-top:8px;">
              <div style="font-size:11px;color:var(--text-secondary);margin-bottom:4px;">Mapa visual de cobertura (Q01 a Q${String(totalQuestoes).padStart(2, '0')}):</div>
              <div style="display:flex;flex-wrap:wrap;gap:3px;">
                ${Array.from({ length: totalQuestoes }, (_, i) => {
                  const q = i + 1;
                  const owners = valObj.ownerByQ.get(q) || [];
                  if (owners.length === 1) {
                    return `<span title="Q${q}: ${esc(owners[0].nome)}" class="tabular-nums" style="min-width:24px;text-align:center;font-size:10.5px;font-weight:700;padding:2px 4px;border-radius:5px;background:${esc(owners[0].cor_hex)};color:#fff;">${q}</span>`;
                  }
                  if (owners.length > 1) {
                    return `<span title="CONFLITO em Q${q}: ${esc(owners.map((o) => o.nome).join(' + '))}" class="tabular-nums" style="min-width:24px;text-align:center;font-size:10.5px;font-weight:800;padding:2px 4px;border-radius:5px;background:var(--danger);color:#fff;outline:2px solid #fff;">!${q}</span>`;
                  }
                  return `<span title="Q${q} sem matéria" class="tabular-nums" style="min-width:24px;text-align:center;font-size:10.5px;font-weight:700;padding:2px 4px;border-radius:5px;border:1px dashed var(--warning);color:var(--warning);">${q}</span>`;
                }).join('')}
              </div>
            </div>
          `
          : '');

        const buildErrorHtml = (valObj) => (!valObj.valid
          ? `
            <div class="alert-banner danger" style="margin-top:8px;flex-direction:column;gap:4px;font-size:12.5px;color:var(--danger-text);font-weight:600;">
              ${valObj.errors.map((e) => `<div class="inline-icon-text">${icon('alert-triangle', { size: 14 })} <span>${esc(e)}</span></div>`).join('')}
            </div>
          `
          : '');

        areasSlot.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <strong style="font-size:13.5px;">Matérias / Áreas da Prova *</strong>
            <button type="button" class="btn btn-sm" id="btn-toggle-quick-mat">${showQuickAddMateria ? 'Fechar' : `${icon('plus', { size: 14 })} Nova Matéria`}</button>
          </div>

          ${showQuickAddMateria ? `
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;padding:10px;border-radius:10px;background:var(--bg-elevated);border:1px solid var(--accent);margin-bottom:10px;">
              <div class="field" style="flex:1;min-width:160px;">
                <label>Nome da Nova Matéria</label>
                <input class="input" id="quick-mat-nome" placeholder="Ex.: Arte, Educação Física" style="min-height:36px;" />
              </div>
              <div class="field" style="width:54px;">
                <label>Cor</label>
                <input type="color" id="quick-mat-cor" value="${MATERIA_CORES_PADRAO[allMats.length % MATERIA_CORES_PADRAO.length]}" style="width:100%;height:36px;padding:2px;border:1px solid var(--border);border-radius:6px;background:transparent;" />
              </div>
              <button type="button" class="btn btn-primary btn-sm" id="btn-save-quick-mat">Adicionar</button>
            </div>
          ` : ''}

          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
            ${availableMats.map((m, idx) => {
              const checked = selectedAreas.some((a) => isSameArea(a, m));
              return `
                <button type="button" class="btn btn-sm" data-toggle-mat="${idx}"
                  style="${checked ? `background:${esc(m.cor_hex || '#4F6EF7')};border-color:${esc(m.cor_hex || '#4F6EF7')};color:#fff;` : ''}">
                  <span style="width:8px;height:8px;border-radius:50%;background:${checked ? '#fff' : esc(m.cor_hex || '#4F6EF7')};display:inline-block;"></span>
                  <span>${esc(m.nome)}</span>${checked ? icon('check', { size: 13 }) : ''}
                </button>
              `;
            }).join('')}
          </div>

          ${selectedAreas.length === 1 ? `
            <div style="font-size:12.5px;color:var(--text-secondary);padding:8px 10px;border-radius:8px;background:var(--bg-elevated);border:1px solid var(--border);">
              Prova de matéria única: todas as questões (<strong>Q01 a Q${String(totalQuestoes).padStart(2, '0')}</strong>) pertencem a <strong>${esc(selectedAreas[0].nome)}</strong>. Marque 2 ou mais matérias acima para configurar intervalos.
            </div>
          ` : ''}

          ${selectedAreas.length >= 2 ? `
            <div id="areas-interval-box" style="padding:10px 12px;border-radius:10px;background:var(--bg-elevated);border:1px solid ${validation.valid ? 'var(--border-strong)' : 'var(--danger)'};">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                <span style="font-size:12.5px;font-weight:700;">Intervalos de Questões (${selectedAreas.length} matérias • Total: ${totalQuestoes}Q)</span>
                <button type="button" class="btn btn-sm" id="btn-auto-split-areas">${icon('spark', { size: 14 })} Dividir igualmente</button>
              </div>
              <div style="display:grid;gap:8px;">
                ${selectedAreas.map((a, idx) => {
                  const qtdArea = (Number.isInteger(Number(a.inicio)) && Number.isInteger(Number(a.fim)) && Number(a.fim) >= Number(a.inicio))
                    ? (Number(a.fim) - Number(a.inicio) + 1)
                    : 0;
                  return `
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 8px;border-radius:8px;background:var(--bg-surface);border:1px solid var(--border);">
                      <span style="width:10px;height:10px;border-radius:50%;background:${esc(a.cor_hex)};flex-shrink:0;"></span>
                      <strong style="min-width:130px;flex:1;font-size:13px;">${esc(a.nome)}</strong>
                      <label style="font-size:12px;color:var(--text-secondary);display:flex;align-items:center;gap:5px;">
                        De Q
                        <input type="number" class="input tabular-nums" data-area-ini="${idx}" min="1" max="${totalQuestoes}" value="${esc(a.inicio)}" style="width:74px;min-height:34px;padding:4px 8px;" />
                      </label>
                      <label style="font-size:12px;color:var(--text-secondary);display:flex;align-items:center;gap:5px;">
                        até Q
                        <input type="number" class="input tabular-nums" data-area-fim="${idx}" min="1" max="${totalQuestoes}" value="${esc(a.fim)}" style="width:74px;min-height:34px;padding:4px 8px;" />
                      </label>
                      <span class="badge badge-neutral tabular-nums" data-area-qtd="${idx}" style="min-width:54px;justify-content:center;">${qtdArea}Q</span>
                    </div>
                  `;
                }).join('')}
              </div>
              <div id="areas-strip-slot">${buildStripHtml(validation)}</div>
            </div>
          ` : ''}

          <div id="areas-error-slot">${buildErrorHtml(validation)}</div>
        `;

        const refreshIntervalValidationUI = () => {
          const liveValidation = validateAreasIntervals(getNormalizedAreasForValidation(), totalQuestoes);
          saveBtn.disabled = !liveValidation.valid;
          const box = areasSlot.querySelector('#areas-interval-box');
          if (box) box.style.borderColor = liveValidation.valid ? 'var(--border-strong)' : 'var(--danger)';
          const stripSlot = areasSlot.querySelector('#areas-strip-slot');
          if (stripSlot) stripSlot.innerHTML = buildStripHtml(liveValidation);
          const errSlot = areasSlot.querySelector('#areas-error-slot');
          if (errSlot) errSlot.innerHTML = buildErrorHtml(liveValidation);
          selectedAreas.forEach((a, idx) => {
            const badge = areasSlot.querySelector(`[data-area-qtd="${idx}"]`);
            if (badge) {
              const ini = Number(a.inicio);
              const fim = Number(a.fim);
              const qCount = (Number.isInteger(ini) && Number.isInteger(fim) && fim >= ini) ? (fim - ini + 1) : 0;
              badge.textContent = `${qCount}Q`;
            }
          });
          renderGabRows();
        };

        saveBtn.disabled = !validation.valid;

        areasSlot.querySelector('#btn-toggle-quick-mat')?.addEventListener('click', () => {
          showQuickAddMateria = !showQuickAddMateria;
          renderAreasSection();
        });

        areasSlot.querySelector('#btn-save-quick-mat')?.addEventListener('click', async () => {
          const nomeInp = areasSlot.querySelector('#quick-mat-nome');
          const corInp = areasSlot.querySelector('#quick-mat-cor');
          const nome = (nomeInp?.value || '').trim();
          if (nome.length < 2) return showToast('Informe pelo menos 2 caracteres para a matéria.', 'warning');
          const qBtn = areasSlot.querySelector('#btn-save-quick-mat');
          qBtn.disabled = true;
          qBtn.textContent = 'Salvando...';
          try {
            const res = await apiCall('salvarMateria', {
              nome,
              cor_hex: (corInp?.value || '#A855F7').toUpperCase(),
              ativa: true
            });
            await ctx.refreshBootstrap();
            const nova = res.materia;
            if (nova && !selectedAreas.some((a) => isSameArea(a, nova))) {
              selectedAreas.push({
                materia_id: nova.materia_id,
                nome: nova.nome,
                cor_hex: nova.cor_hex,
                inicio: 1,
                fim: totalQuestoes
              });
              selectedAreas = autoDistributeAreas(selectedAreas, totalQuestoes);
            }
            showQuickAddMateria = false;
            showToast(`Matéria "${nova.nome}" cadastrada e adicionada à prova!`, 'success');
            renderAreasSection();
            renderGabRows();
          } catch (err) {
            showToast(err.message, 'danger');
            qBtn.disabled = false;
            qBtn.textContent = 'Adicionar';
          }
        });

        areasSlot.querySelectorAll('[data-toggle-mat]').forEach((b) => {
          b.addEventListener('click', () => {
            const m = availableMats[Number(b.dataset.toggleMat)];
            if (!m) return;
            const existsIdx = selectedAreas.findIndex((a) => isSameArea(a, m));
            if (existsIdx >= 0) {
              selectedAreas.splice(existsIdx, 1);
            } else {
              selectedAreas.push({
                materia_id: String(m.materia_id || ''),
                nome: String(m.nome),
                cor_hex: String(m.cor_hex || '#3B82F6'),
                inicio: 1,
                fim: totalQuestoes
              });
            }
            if (selectedAreas.length > 0) {
              selectedAreas = autoDistributeAreas(selectedAreas, totalQuestoes);
            }
            renderAreasSection();
            renderGabRows();
          });
        });

        areasSlot.querySelector('#btn-auto-split-areas')?.addEventListener('click', () => {
          selectedAreas = autoDistributeAreas(selectedAreas, totalQuestoes);
          renderAreasSection();
          renderGabRows();
        });

        areasSlot.querySelectorAll('[data-area-ini]').forEach((inp) => {
          const onUpdate = () => {
            const idx = Number(inp.dataset.areaIni);
            selectedAreas[idx].inicio = inp.value === '' ? NaN : Number(inp.value);
            refreshIntervalValidationUI();
          };
          inp.addEventListener('input', onUpdate);
          inp.addEventListener('change', onUpdate);
        });
        areasSlot.querySelectorAll('[data-area-fim]').forEach((inp) => {
          const onUpdate = () => {
            const idx = Number(inp.dataset.areaFim);
            selectedAreas[idx].fim = inp.value === '' ? NaN : Number(inp.value);
            refreshIntervalValidationUI();
          };
          inp.addEventListener('input', onUpdate);
          inp.addEventListener('change', onUpdate);
        });
      };

      layoutSel.addEventListener('change', () => {
        layoutMode = layoutSel.value;
        syncModeFieldsVisibility();
        if (layoutMode === SEMED_LAYOUT_ID) {
          totalQuestoes = semedQtdLp + semedQtdMat;
          syncGabaritoLength(totalQuestoes, 4);
        } else {
          totalQuestoes = Math.min(Math.max(Math.floor(Number(qtdInp.value || 20)), 1), 60);
          selectedAreas = autoDistributeAreas(selectedAreas.length > 0 ? selectedAreas : [{
            materia_id: 'MAT_PORTUGUES',
            nome: 'Língua Portuguesa',
            cor_hex: '#3B82F6',
            inicio: 1,
            fim: totalQuestoes
          }], totalQuestoes).map((a) => ({
            materia_id: a.materia_id,
            nome: a.nome,
            cor_hex: a.cor_hex,
            inicio: a.inicio,
            fim: a.fim
          }));
          syncGabaritoLength(totalQuestoes, alternativasQtd);
        }
        renderAreasSection();
        renderGabRows();
      });

      altSel.addEventListener('change', () => {
        if (layoutMode === SEMED_LAYOUT_ID) return;
        alternativasQtd = Number(altSel.value);
        syncGabaritoLength(totalQuestoes, alternativasQtd);
        renderGabRows();
      });

      const handleQtdSync = () => {
        if (layoutMode === SEMED_LAYOUT_ID) return;
        const rawNum = Number(qtdInp.value);
        if (!Number.isFinite(rawNum) || rawNum < 1) return;
        const v = Math.min(Math.max(Math.floor(rawNum), 1), 60);
        if (v !== totalQuestoes) {
          totalQuestoes = v;
          if (selectedAreas.length === 1) {
            selectedAreas[0].inicio = 1;
            selectedAreas[0].fim = totalQuestoes;
          }
          syncGabaritoLength(totalQuestoes, alternativasQtd);
          renderAreasSection();
          renderGabRows();
        }
      };

      qtdInp.addEventListener('input', handleQtdSync);
      qtdInp.addEventListener('change', () => {
        if (layoutMode === SEMED_LAYOUT_ID) return;
        const v = Math.min(Math.max(Math.floor(Number(qtdInp.value || 20)), 1), 60);
        qtdInp.value = v;
        totalQuestoes = v;
        if (selectedAreas.length === 1) {
          selectedAreas[0].inicio = 1;
          selectedAreas[0].fim = totalQuestoes;
        }
        syncGabaritoLength(totalQuestoes, alternativasQtd);
        renderAreasSection();
        renderGabRows();
      });

      syncModeFieldsVisibility();
      renderAreasSection();
      renderGabRows();

      root.querySelector('#btn-cancel-prova').addEventListener('click', close);
      saveBtn.addEventListener('click', async () => {
        const form = root.querySelector('#prova-form');
        handleQtdSync();
        if (layoutMode === SEMED_LAYOUT_ID) {
          const lpInp = areasSlot.querySelector('#semed-qtd-lp');
          const matInp = areasSlot.querySelector('#semed-qtd-mat');
          if (lpInp) semedQtdLp = Math.min(20, Math.max(0, Math.floor(Number(lpInp.value) || 0)));
          if (matInp) semedQtdMat = Math.min(20, Math.max(0, Math.floor(Number(matInp.value) || 0)));
          totalQuestoes = semedQtdLp + semedQtdMat;
          qtdInp.value = Math.max(1, totalQuestoes);
          syncGabaritoLength(totalQuestoes, 4);
        }
        if (!form.reportValidity()) return;

        if (layoutMode !== SEMED_LAYOUT_ID) {
          areasSlot.querySelectorAll('[data-area-ini]').forEach((inp) => {
            selectedAreas[Number(inp.dataset.areaIni)].inicio = Number(inp.value);
          });
          areasSlot.querySelectorAll('[data-area-fim]').forEach((inp) => {
            selectedAreas[Number(inp.dataset.areaFim)].fim = Number(inp.value);
          });
        }

        const finalAreas = getNormalizedAreasForValidation();
        const check = validateAreasIntervals(finalAreas, totalQuestoes);
        if (!check.valid) {
          renderAreasSection();
          showToast(check.errors[0], 'danger', 5000);
          return;
        }

        const selectedStatus = form.status.value;
        const validLetters = getAlternativesForCount(alternativasQtd);
        const missingQuestions = gabaritoState.filter((g) => !g.anulada_banca && !validLetters.includes(g.resposta));
        if (selectedStatus !== 'RASCUNHO' && missingQuestions.length > 0) {
          const sample = missingQuestions.slice(0, 6).map((g) => formatQuestionLabel(finalAreas, g.numero)).join(', ');
          showToast(
            `Preencha todas as questões do gabarito para salvar como "${PROVA_STATUS_LABELS[selectedStatus] || selectedStatus}" (faltam ${missingQuestions.length}: ${sample}${missingQuestions.length > 6 ? '...' : ''}).`,
            'warning',
            5500
          );
          const firstIdx = missingQuestions[0].numero - 1;
          editor.querySelector(`[data-gab-row="${firstIdx}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }

        saveBtn.disabled = true;
        saveBtn.textContent = 'Salvando...';
        try {
          const res = await apiCall('salvarProva', {
            prova_id: prova?.prova_id || '',
            titulo: form.titulo.value.trim(),
            disciplina: finalAreas.map((a) => a.nome).join(', '),
            areas: finalAreas,
            serie: form.serie.value,
            ano_letivo: Number(form.ano_letivo.value),
            etapa: form.etapa.value.trim(),
            nota_maxima: Number(form.nota_maxima.value),
            alternativas_qtd: alternativasQtd,
            total_questoes: totalQuestoes,
            layout_cartao_id: layoutMode === SEMED_LAYOUT_ID ? SEMED_LAYOUT_ID : '',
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

function toBoolFlag(v) {
  if (typeof v === 'boolean') return v;
  const s = String(v ?? '').trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'sim' || s === 'yes';
}

function renderSerieOptionsHtml(selectedCode = '') {
  return SERIES_GROUPS.map((grp) => {
    const items = SERIES_LIST.filter((s) => s.grupo === grp.id);
    return `
      <optgroup label="${esc(grp.label)}">
        ${items.map((s) => `<option value="${s.code}" ${selectedCode === s.code ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
      </optgroup>
    `;
  }).join('');
}

function renderEscolaEtapasBadges(escola) {
  const badges = [];
  if (toBoolFlag(escola?.fundamental_1)) {
    badges.push('<span class="badge badge-accent">Fundamental 1</span>');
  }
  if (toBoolFlag(escola?.fundamental_2)) {
    badges.push('<span class="badge badge-purple">Fundamental 2</span>');
  }
  if (toBoolFlag(escola?.eja)) {
    badges.push('<span class="badge badge-warning">EJA</span>');
  }
  if (badges.length === 0) {
    return '<span style="color:var(--text-muted);font-size:12px;">Não informado</span>';
  }
  return `<div style="display:flex;gap:5px;flex-wrap:wrap;">${badges.join('')}</div>`;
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
        ${canEdit ? `<button class="btn btn-primary" id="btn-nova-escola">${icon('plus', { size: 15 })} Nova Escola</button>` : ''}
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Nome da Escola</th>
              <th>INEP</th>
              <th>Zona</th>
              <th>Etapas / Modalidades</th>
              <th>Tempo Integral</th>
              <th>Status</th>
              ${canEdit ? '<th>Ação</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${escolas.length === 0 ? `<tr><td colspan="${canEdit ? 7 : 6}" style="text-align:center;color:var(--text-secondary);">Nenhuma escola cadastrada.</td></tr>` : ''}
            ${escolas.map((e) => {
              const isIntegral = toBoolFlag(e.tempo_integral);
              return `
                <tr>
                  <td><strong>${esc(e.nome_escola)}</strong></td>
                  <td class="tabular-nums">${esc(e.inep || '-')}</td>
                  <td><span class="badge ${e.zona === 'RURAL' ? 'badge-warning' : 'badge-accent'}"><span class="badge-dot"></span>${esc(e.zona || 'URBANA')}</span></td>
                  <td>${renderEscolaEtapasBadges(e)}</td>
                  <td>
                    <span class="badge ${isIntegral ? 'badge-cyan' : 'badge-neutral'}">
                      <span class="badge-dot"></span>${isIntegral ? 'Sim' : 'Não'}
                    </span>
                  </td>
                  <td><span class="badge ${e.ativa === false || e.ativa === 'false' ? 'badge-danger' : 'badge-success'}"><span class="badge-dot"></span>${e.ativa === false || e.ativa === 'false' ? 'Inativa' : 'Ativa'}</span></td>
                  ${canEdit ? `<td><button class="btn btn-sm" data-edit-escola="${esc(e.escola_id)}">Editar</button></td>` : ''}
                </tr>
              `;
            }).join('')}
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
  const isIntegral = escola ? toBoolFlag(escola.tempo_integral) : false;
  const hasFund1 = escola ? toBoolFlag(escola.fundamental_1) : false;
  const hasFund2 = escola ? toBoolFlag(escola.fundamental_2) : false;
  const hasEja = escola ? toBoolFlag(escola.eja) : false;

  openModal({
    title: escola ? 'Editar Escola' : 'Nova Escola',
    bodyHtml: `
      <form id="escola-form" class="grid" style="gap:14px;">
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

        <div style="border-top:1px solid var(--border);padding-top:12px;">
          <div style="font-size:12.5px;font-weight:700;color:var(--text-primary);margin-bottom:8px;">Regime de Funcionamento</div>
          <label class="check-tile ${isIntegral ? 'checked' : ''}" data-check-tile>
            <input type="checkbox" name="tempo_integral" ${isIntegral ? 'checked' : ''} />
            <span>
              <span class="check-tile-title">Escola de Tempo Integral</span>
              <span class="check-tile-sub">Desmarcado automaticamente por padrão. Marque se esta escola possui atendimento em tempo integral.</span>
            </span>
          </label>
        </div>

        <div style="border-top:1px solid var(--border);padding-top:12px;">
          <div style="font-size:12.5px;font-weight:700;color:var(--text-primary);margin-bottom:4px;">Etapas / Modalidades Atendidas</div>
          <p style="margin:0 0 8px;font-size:12px;color:var(--text-secondary);">Marque uma ou mais opções conforme o atendimento da escola (ex.: Fundamental 1, Fundamental 2 ou ambos, e EJA).</p>
          <div class="check-tile-grid">
            <label class="check-tile ${hasFund1 ? 'checked' : ''}" data-check-tile>
              <input type="checkbox" name="fundamental_1" ${hasFund1 ? 'checked' : ''} />
              <span>
                <span class="check-tile-title">Fundamental 1</span>
                <span class="check-tile-sub">Regular (1º ao 5º ano)</span>
              </span>
            </label>
            <label class="check-tile ${hasFund2 ? 'checked' : ''}" data-check-tile>
              <input type="checkbox" name="fundamental_2" ${hasFund2 ? 'checked' : ''} />
              <span>
                <span class="check-tile-title">Fundamental 2</span>
                <span class="check-tile-sub">Regular (6º ao 9º ano)</span>
              </span>
            </label>
            <label class="check-tile ${hasEja ? 'checked' : ''}" data-check-tile>
              <input type="checkbox" name="eja" ${hasEja ? 'checked' : ''} />
              <span>
                <span class="check-tile-title">EJA</span>
                <span class="check-tile-sub">Educação de Jovens e Adultos</span>
              </span>
            </label>
          </div>
        </div>
      </form>
    `,
    footerHtml: `
      ${escola && ctx.user.perfil === PERFIS.ADM ? `<button type="button" class="btn btn-danger" id="del-esc" style="margin-right:auto;">Excluir Escola</button>` : ''}
      <button class="btn" id="cancel-esc">Cancelar</button>
      <button class="btn btn-primary" id="save-esc">Salvar</button>
    `,
    onMount: (root, close) => {
      root.querySelector('#del-esc')?.addEventListener('click', () => {
        const firstWord = getFirstWord(escola.nome_escola);
        openConfirmDeleteModal({
          entityLabel: 'Escola',
          itemName: escola.nome_escola,
          itemId: escola.escola_id,
          expectedText: firstWord,
          expectedPrompt: 'Escreva o primeiro nome da escola',
          warningNote: 'Ao excluir esta escola, suas turmas, alunos, usuários escolares e resultados vinculados também serão removidos (com backup completo por 7 dias na Lixeira).',
          onConfirm: async () => {
            await apiCall('excluirEscola', { escola_id: escola.escola_id });
            await ctx.refreshBootstrap();
            showToast(`Escola "${escola.nome_escola}" excluída (backup salvo por 7 dias na Lixeira).`, 'success', 4500);
            rerender();
          }
        });
      });
      root.querySelectorAll('[data-check-tile] input[type="checkbox"]').forEach((cb) => {
        cb.addEventListener('change', () => {
          cb.closest('[data-check-tile]')?.classList.toggle('checked', cb.checked);
        });
      });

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
            ativa: f.ativa.value === 'true',
            tempo_integral: f.tempo_integral.checked,
            fundamental_1: f.fundamental_1.checked,
            fundamental_2: f.fundamental_2.checked,
            eja: f.eja.checked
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
        ${canEdit ? `<button class="btn btn-primary" id="btn-nova-turma">${icon('plus', { size: 15 })} Nova Turma</button>` : ''}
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
                <td>${t.turno ? esc(t.turno) : '<span style="color:var(--text-muted);font-style:italic;">Em branco</span>'}</td>
                <td class="tabular-nums">${esc(t.ano_letivo)}</td>
                <td><span class="badge ${t.ativa === false || t.ativa === 'false' ? 'badge-danger' : 'badge-success'}"><span class="badge-dot"></span>${t.ativa === false || t.ativa === 'false' ? 'Inativa' : 'Ativa'}</span></td>
                ${canEdit ? `<td><button class="btn btn-sm" data-edit-turma="${esc(t.turma_id)}">Editar</button></td>` : ''}
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  body.querySelector('#btn-nova-turma')?.addEventListener('click', () => openNovaTurmaFlowModal(ctx, rerender));
  body.querySelectorAll('[data-edit-turma]').forEach((b) => {
    b.addEventListener('click', () => {
      const t = turmas.find((x) => x.turma_id === b.dataset.editTurma);
      if (t) openTurmaModal(t, ctx, rerender);
    });
  });
}

function openNovaTurmaFlowModal(ctx, rerender) {
  const isAtiva = (e) => e && e.ativa !== false && e.ativa !== 'false';
  const escolas = (ctx.catalog.escolas || []).filter(isAtiva);

  if (escolas.length === 0) {
    showToast('Cadastre e ative pelo menos uma escola antes de criar turmas.', 'warning', 4500);
    return;
  }

  openModal({
    title: 'Adicionar Nova Turma',
    bodyHtml: `
      <div class="grid" style="gap:14px;">
        <p style="margin:0;color:var(--text-secondary);font-size:13.5px;">
          Como você deseja cadastrar as turmas?
        </p>
        <div class="mode-choice-grid">
          <button type="button" class="mode-choice-card" id="choose-turma-single">
            <span class="mode-choice-icon">${icon('plus', { size: 19 })}</span>
            <span class="mode-choice-title">Turma Unitária</span>
            <span class="mode-choice-desc">Cadastrar uma única turma com nome, turno e configurações personalizadas.</span>
          </button>
          <button type="button" class="mode-choice-card" id="choose-turma-batch">
            <span class="mode-choice-icon">${icon('layers', { size: 19 })}</span>
            <span class="mode-choice-title">Turmas por Lote</span>
            <span class="mode-choice-desc">Criar várias turmas de uma vez (ex.: 2º Ano A até E) definindo a quantidade ou intervalo de letras, com turno em branco.</span>
          </button>
        </div>
      </div>
    `,
    footerHtml: `<button class="btn" id="cancel-trm-choice">Cancelar</button>`,
    onMount: (root, close) => {
      root.querySelector('#cancel-trm-choice')?.addEventListener('click', close);
      root.querySelector('#choose-turma-single')?.addEventListener('click', () => {
        openTurmaModal(null, ctx, rerender, true);
      });
      root.querySelector('#choose-turma-batch')?.addEventListener('click', () => {
        openTurmasLoteModal(ctx, rerender);
      });
    }
  });
}

function openTurmasLoteModal(ctx, rerender) {
  const isAtiva = (e) => e && e.ativa !== false && e.ativa !== 'false';
  const escolas = (ctx.catalog.escolas || []).filter(isAtiva);
  const turmasExistentes = ctx.catalog.turmas || [];
  const anoAtual = new Date().getFullYear();

  const state = {
    escola_id: escolas[0]?.escola_id || '',
    serie: '1_ANO',
    ano_letivo: anoAtual,
    letra_inicio: 'A',
    letra_fim: 'D'
  };

  // Ajusta série inicial caso a escola já tenha etapas definidas
  const getDefaultSerieForEscola = (escolaId) => {
    const escObj = escolas.find((e) => String(e.escola_id) === String(escolaId));
    if (!escObj) return '1_ANO';
    if (toBoolFlag(escObj.fundamental_1)) return '1_ANO';
    if (toBoolFlag(escObj.fundamental_2)) return '6_ANO';
    if (toBoolFlag(escObj.eja)) return 'EJA_1';
    return '1_ANO';
  };
  state.serie = getDefaultSerieForEscola(state.escola_id);

  openModal({
    title: 'Criar Turmas por Lote',
    bodyHtml: `
      <form id="turma-lote-form" class="grid" style="gap:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div class="segmented-group">
            <button type="button" class="segmented-btn" id="switch-to-single">Turma Unitária</button>
            <button type="button" class="segmented-btn active" disabled>Turmas por Lote</button>
          </div>
          <span class="badge badge-neutral">Turno deixado em branco</span>
        </div>

        <div class="field">
          <label>Escola *</label>
          <select class="select" name="escola_id" id="lote-escola" required>
            ${escolas.map((e) => `<option value="${esc(e.escola_id)}" ${state.escola_id === e.escola_id ? 'selected' : ''}>${esc(e.nome_escola)}</option>`).join('')}
          </select>
          <div id="lote-escola-info" style="margin-top:4px;"></div>
        </div>

        <div class="form-grid">
          <div class="field">
            <label>Etapa / Série *</label>
            <select class="select" name="serie" id="lote-serie" required>
              ${renderSerieOptionsHtml(state.serie)}
            </select>
          </div>
          <div class="field">
            <label>Ano Letivo *</label>
            <input class="input tabular-nums" name="ano_letivo" id="lote-ano" type="number" min="2000" max="2100" value="${anoAtual}" required />
          </div>
        </div>

        <div style="border-top:1px solid var(--border);padding-top:12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <strong style="font-size:13px;">Quantidade e Intervalo de Letras</strong>
            <div style="display:flex;gap:5px;flex-wrap:wrap;" id="lote-quick-qtds">
              ${[2, 3, 4, 5, 6].map((q) => `<button type="button" class="btn btn-sm" data-quick-qtd="${q}">${q} turmas</button>`).join('')}
            </div>
          </div>

          <div class="form-grid">
            <div class="field">
              <label>Quantidade de Turmas (1 a 26)</label>
              <input class="input tabular-nums" id="lote-qtd" type="number" min="1" max="26" value="4" required />
            </div>
            <div class="field">
              <label>Da Letra</label>
              <select class="select" id="lote-letra-ini">
                ${ALFABETO_TURMAS.map((l) => `<option value="${l}" ${l === state.letra_inicio ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label>Até a Letra</label>
              <select class="select" id="lote-letra-fim">
                ${ALFABETO_TURMAS.map((l) => `<option value="${l}" ${l === state.letra_fim ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>

        <div class="alert-banner info" style="padding:10px 12px;font-size:12.5px;">
          <span style="color:var(--accent);margin-top:1px;">${icon('info', { size: 15 })}</span>
          <span>O <strong>turno</strong> (matutino/vespertino) não é solicitado no lote e ficará <strong>em branco</strong> para preenchimento posterior na edição de cada turma.</span>
        </div>

        <div class="batch-preview-box" id="lote-preview-box"></div>
      </form>
    `,
    footerHtml: `
      <button class="btn" id="cancel-lote">Cancelar</button>
      <button class="btn btn-primary" id="save-lote">Criar Turmas</button>
    `,
    onMount: (root, close) => {
      const escSel = root.querySelector('#lote-escola');
      const escInfo = root.querySelector('#lote-escola-info');
      const serSel = root.querySelector('#lote-serie');
      const anoInp = root.querySelector('#lote-ano');
      const qtdInp = root.querySelector('#lote-qtd');
      const iniSel = root.querySelector('#lote-letra-ini');
      const fimSel = root.querySelector('#lote-letra-fim');
      const previewBox = root.querySelector('#lote-preview-box');
      const saveBtn = root.querySelector('#save-lote');

      const computePreviewItems = () => {
        const startIdx = ALFABETO_TURMAS.indexOf(state.letra_inicio);
        const endIdx = ALFABETO_TURMAS.indexOf(state.letra_fim);
        if (startIdx < 0 || endIdx < startIdx) return [];

        const existingNorm = new Set(
          turmasExistentes
            .filter((t) =>
              String(t.escola_id) === String(state.escola_id) &&
              Number(t.ano_letivo) === Number(state.ano_letivo) &&
              String(t.serie) === String(state.serie)
            )
            .map((t) => normalizeName(t.nome_turma))
        );

        const prefixo = getSerieShortLabel(state.serie);
        const items = [];
        for (let i = startIdx; i <= endIdx; i++) {
          const letra = ALFABETO_TURMAS[i];
          const nome = `${prefixo} ${letra}`;
          items.push({
            letra,
            nome,
            exists: existingNorm.has(normalizeName(nome))
          });
        }
        return items;
      };

      const renderEscolaMeta = () => {
        const escObj = escolas.find((e) => String(e.escola_id) === String(state.escola_id));
        if (!escObj) {
          escInfo.innerHTML = '';
          return;
        }
        const tags = [];
        if (toBoolFlag(escObj.fundamental_1)) tags.push('<span class="badge badge-accent" style="font-size:10.5px;">Fundamental 1</span>');
        if (toBoolFlag(escObj.fundamental_2)) tags.push('<span class="badge badge-purple" style="font-size:10.5px;">Fundamental 2</span>');
        if (toBoolFlag(escObj.eja)) tags.push('<span class="badge badge-warning" style="font-size:10.5px;">EJA</span>');
        if (toBoolFlag(escObj.tempo_integral)) tags.push('<span class="badge badge-cyan" style="font-size:10.5px;">Tempo Integral</span>');
        escInfo.innerHTML = tags.length > 0
          ? `<div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;"><span style="font-size:11px;color:var(--text-secondary);">Perfil da escola:</span>${tags.join('')}</div>`
          : '';
      };

      const syncControlsAndPreview = () => {
        const startIdx = ALFABETO_TURMAS.indexOf(state.letra_inicio);
        const endIdx = ALFABETO_TURMAS.indexOf(state.letra_fim);
        const count = endIdx >= startIdx ? (endIdx - startIdx + 1) : 0;

        iniSel.value = state.letra_inicio;
        fimSel.value = state.letra_fim;
        if (document.activeElement !== qtdInp) {
          qtdInp.value = String(count);
        }

        root.querySelectorAll('[data-quick-qtd]').forEach((b) => {
          const q = Number(b.dataset.quickQtd);
          b.classList.toggle('btn-primary', q === count);
        });

        const items = computePreviewItems();
        const novas = items.filter((it) => !it.exists);
        const existentes = items.filter((it) => it.exists);

        previewBox.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong style="font-size:12.5px;">Pré-visualização do lote (${esc(state.letra_inicio)} até ${esc(state.letra_fim)})</strong>
            <span class="badge ${novas.length > 0 ? 'badge-accent' : 'badge-warning'} tabular-nums">
              ${novas.length} nova(s)${existentes.length > 0 ? ` • ${existentes.length} já existente(s)` : ''}
            </span>
          </div>
          <div class="batch-chip-list">
            ${items.map((it) => it.exists
              ? `<span class="badge badge-neutral" style="text-decoration:line-through;opacity:0.75;" title="Já cadastrada nesta escola/série/ano">${esc(it.nome)} (já existe)</span>`
              : `<span class="badge badge-accent">${esc(it.nome)}</span>`
            ).join('')}
          </div>
        `;

        saveBtn.disabled = novas.length === 0;
        saveBtn.textContent = novas.length === 1
          ? 'Criar 1 Turma'
          : `Criar ${novas.length} Turmas`;
      };

      const applyQuantity = (rawQtd) => {
        const q = Math.min(Math.max(Math.floor(Number(rawQtd) || 1), 1), 26);
        let startIdx = ALFABETO_TURMAS.indexOf(state.letra_inicio);
        if (startIdx < 0) startIdx = 0;
        if (startIdx + q - 1 > 25) {
          startIdx = 26 - q;
          state.letra_inicio = ALFABETO_TURMAS[startIdx];
        }
        state.letra_fim = ALFABETO_TURMAS[startIdx + q - 1];
        qtdInp.value = String(q);
        syncControlsAndPreview();
      };

      root.querySelector('#switch-to-single')?.addEventListener('click', () => {
        openTurmaModal(null, ctx, rerender, true);
      });

      escSel.addEventListener('change', () => {
        state.escola_id = escSel.value;
        renderEscolaMeta();
        syncControlsAndPreview();
      });

      serSel.addEventListener('change', () => {
        state.serie = serSel.value;
        syncControlsAndPreview();
      });

      anoInp.addEventListener('input', () => {
        const v = Number(anoInp.value);
        if (Number.isInteger(v) && v >= 2000 && v <= 2100) {
          state.ano_letivo = v;
          syncControlsAndPreview();
        }
      });

      iniSel.addEventListener('change', () => {
        state.letra_inicio = iniSel.value;
        if (ALFABETO_TURMAS.indexOf(state.letra_fim) < ALFABETO_TURMAS.indexOf(state.letra_inicio)) {
          state.letra_fim = state.letra_inicio;
        }
        syncControlsAndPreview();
      });

      fimSel.addEventListener('change', () => {
        state.letra_fim = fimSel.value;
        if (ALFABETO_TURMAS.indexOf(state.letra_inicio) > ALFABETO_TURMAS.indexOf(state.letra_fim)) {
          state.letra_inicio = state.letra_fim;
        }
        syncControlsAndPreview();
      });

      qtdInp.addEventListener('input', () => {
        const raw = Number(qtdInp.value);
        if (!Number.isFinite(raw) || raw < 1) return;
        applyQuantity(raw);
      });
      qtdInp.addEventListener('change', () => applyQuantity(qtdInp.value));

      root.querySelectorAll('[data-quick-qtd]').forEach((btn) => {
        btn.addEventListener('click', () => applyQuantity(Number(btn.dataset.quickQtd)));
      });

      renderEscolaMeta();
      syncControlsAndPreview();

      root.querySelector('#cancel-lote')?.addEventListener('click', close);
      saveBtn.addEventListener('click', async () => {
        const f = root.querySelector('#turma-lote-form');
        if (!f.reportValidity()) return;
        state.ano_letivo = Number(anoInp.value);

        saveBtn.disabled = true;
        saveBtn.textContent = 'Criando lote...';
        try {
          const res = await apiCall('salvarTurmasLote', {
            escola_id: state.escola_id,
            serie: state.serie,
            letra_inicio: state.letra_inicio,
            letra_fim: state.letra_fim,
            ano_letivo: state.ano_letivo
          });
          await ctx.refreshBootstrap();
          const criadas = (res.criadas || []).length;
          const ignoradas = (res.ignoradas || []).length;
          const msg = ignoradas > 0
            ? `${criadas} turma(s) criada(s) em lote e ${ignoradas} ignorada(s) por já existirem.`
            : `${criadas} turma(s) criada(s) em lote com turno em branco!`;
          showToast(msg, 'success', 4500);
          close();
          rerender();
        } catch (err) {
          showToast(err.message, 'danger', 5000);
          syncControlsAndPreview();
        }
      });
    }
  });
}

function openTurmaModal(turma, ctx, rerender, showModeSwitch = false) {
  const isAtiva = (e) => e && e.ativa !== false && e.ativa !== 'false';
  const escolas = (ctx.catalog.escolas || []).filter((e) => isAtiva(e) || turma?.escola_id === e.escola_id);
  const turnoAtual = turma ? String(turma.turno || '').trim().toUpperCase() : '';
  const isEdit = Boolean(turma);

  openModal({
    title: isEdit ? 'Editar Turma' : 'Nova Turma (Unitária)',
    bodyHtml: `
      <form id="turma-form" class="grid" style="gap:12px;">
        ${!isEdit && showModeSwitch ? `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <div class="segmented-group">
              <button type="button" class="segmented-btn active" disabled>Turma Unitária</button>
              <button type="button" class="segmented-btn" id="switch-to-batch">Turmas por Lote</button>
            </div>
          </div>
        ` : ''}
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
              ${renderSerieOptionsHtml(turma?.serie || '1_ANO')}
            </select>
          </div>
          <div class="field"><label>Nome da Turma *</label><input class="input" name="nome_turma" value="${esc(turma?.nome_turma || '')}" placeholder="Ex.: 5º Ano A" required /></div>
          <div class="field">
            <label>Turno</label>
            <select class="select" name="turno">
              <option value="" ${turnoAtual === '' ? 'selected' : ''}>Em branco (Não definido)</option>
              ${['MATUTINO', 'VESPERTINO', 'NOTURNO', 'INTEGRAL'].map((tr) => `<option value="${tr}" ${turnoAtual === tr ? 'selected' : ''}>${tr}</option>`).join('')}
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
    footerHtml: `
      ${turma && ctx.user.perfil === PERFIS.ADM ? `<button type="button" class="btn btn-danger" id="del-trm" style="margin-right:auto;">Excluir Turma</button>` : ''}
      <button class="btn" id="cancel-trm">Cancelar</button>
      <button class="btn btn-primary" id="save-trm">Salvar</button>
    `,
    onMount: (root, close) => {
      root.querySelector('#del-trm')?.addEventListener('click', () => {
        openConfirmDeleteModal({
          entityLabel: 'Turma',
          itemName: turma.nome_turma,
          itemId: turma.turma_id,
          expectedText: turma.nome_turma,
          expectedPrompt: 'Escreva o nome da turma',
          warningNote: 'Ao excluir esta turma, os alunos e resultados vinculados a ela também serão removidos (com backup completo por 7 dias na Lixeira).',
          onConfirm: async () => {
            await apiCall('excluirTurma', { turma_id: turma.turma_id });
            await ctx.refreshBootstrap();
            showToast(`Turma "${turma.nome_turma}" excluída (backup salvo por 7 dias na Lixeira).`, 'success', 4500);
            rerender();
          }
        });
      });
      root.querySelector('#switch-to-batch')?.addEventListener('click', () => {
        openTurmasLoteModal(ctx, rerender);
      });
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
        ${canManage ? `<button class="btn btn-primary" id="btn-novo-usr">${icon('plus', { size: 15 })} Novo Usuário</button>` : ''}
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
                <td><span class="badge ${u.ativo ? 'badge-success' : 'badge-danger'}"><span class="badge-dot"></span>${u.ativo ? 'Ativo' : 'Inativo'}</span></td>
                <td class="tabular-nums" style="font-size:12px;">${esc(formatDateTime(u.ultimo_acesso))}</td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button class="btn btn-sm" data-edit-usr="${esc(u.usuario_id)}">Editar</button>
                    <button class="btn btn-sm" data-reset-usr="${esc(u.usuario_id)}">${icon('key', { size: 14 })} Reset Senha</button>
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
    footerHtml: `
      ${target && isAdm && String(target.usuario_id) !== String(ctx.user.usuario_id) ? `<button type="button" class="btn btn-danger" id="del-usr" style="margin-right:auto;">Excluir Usuário</button>` : ''}
      <button class="btn" id="cancel-usr">Cancelar</button>
      <button class="btn btn-primary" id="save-usr">Salvar</button>
    `,
    onMount: (root, close) => {
      root.querySelector('#del-usr')?.addEventListener('click', () => {
        const firstWord = getFirstWord(target.nome);
        openConfirmDeleteModal({
          entityLabel: 'Usuário',
          itemName: `${target.nome} (${target.login})`,
          itemId: target.usuario_id,
          expectedText: firstWord,
          expectedPrompt: 'Escreva o primeiro nome do usuário',
          onConfirm: async () => {
            await apiCall('excluirUsuario', { usuario_id: target.usuario_id });
            showToast(`Usuário "${target.nome}" excluído (backup salvo por 7 dias na Lixeira).`, 'success', 4500);
            rerender();
          }
        });
      });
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

async function renderLixeiraTab(body, ctx, rerender) {
  body.innerHTML = `<div class="card"><p style="color:var(--text-secondary);">Carregando backups da Lixeira (7 dias)...</p></div>`;
  let itens = [];
  try {
    const res = await apiCall('listarLixeira');
    itens = res.itens || [];
  } catch (err) {
    body.innerHTML = `<div class="card"><p style="color:var(--danger);">${esc(err.message)}</p></div>`;
    return;
  }

  const ENTIDADE_LABELS = {
    PROVA: 'Prova',
    MATERIA: 'Matéria',
    ESCOLA: 'Escola',
    TURMA: 'Turma',
    ALUNO: 'Aluno',
    USUARIO: 'Usuário'
  };

  const formatDaysLeft = (expIso) => {
    const diffMs = new Date(expIso).getTime() - Date.now();
    if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Expirando';
    const days = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
    return days === 1 ? 'Expira em 1 dia' : `Expira em ${days} dias`;
  };

  body.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Lixeira / Backup de Exclusões (Retenção de 7 dias)</h3>
          <p class="card-subtitle">
            Itens excluídos permanentemente ficam salvos aqui por 7 dias na aba <code>Lixeira_Backup</code> da planilha para restauração de emergência (incluindo alunos e resultados vinculados).
          </p>
        </div>
        <button class="btn btn-sm" id="btn-refresh-lixeira">${icon('refresh', { size: 14 })} Atualizar</button>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Tipo</th>
              <th>Item Excluído</th>
              <th>Dados Vinculados no Backup</th>
              <th>Excluído por / Data</th>
              <th>Validade</th>
              <th>Ação</th>
            </tr>
          </thead>
          <tbody>
            ${itens.length === 0 ? `<tr><td colspan="6" style="text-align:center;color:var(--text-secondary);">Nenhum backup ativo na lixeira dos últimos 7 dias.</td></tr>` : ''}
            ${itens.map((it) => `
              <tr>
                <td><span class="badge badge-neutral">${esc(ENTIDADE_LABELS[it.entidade] || it.entidade)}</span></td>
                <td>
                  <strong>${esc(it.nome_exibicao)}</strong>
                  <div style="font-size:11px;color:var(--text-secondary);">ID: ${esc(it.entidade_id)}</div>
                </td>
                <td style="font-size:12.5px;color:var(--text-secondary);">${esc(it.resumo_vinculos || '-')}</td>
                <td style="font-size:12.5px;">
                  <div>${esc(it.excluido_por)}</div>
                  <div style="font-size:11px;color:var(--text-secondary);">${esc(formatDateTime(it.excluido_em))}</div>
                </td>
                <td><span class="badge badge-warning">${esc(formatDaysLeft(it.expira_em))}</span></td>
                <td>
                  <button class="btn btn-sm btn-success" data-restore-bkp="${esc(it.backup_id)}">${icon('refresh', { size: 14 })} Restaurar</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  body.querySelector('#btn-refresh-lixeira')?.addEventListener('click', () => renderLixeiraTab(body, ctx, rerender));
  body.querySelectorAll('[data-restore-bkp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = itens.find((x) => x.backup_id === btn.dataset.restoreBkp);
      if (!item) return;
      openModal({
        title: `Restaurar ${ENTIDADE_LABELS[item.entidade] || item.entidade}`,
        bodyHtml: `
          <p style="margin:0 0 10px;font-size:14px;">
            Deseja restaurar <strong>${esc(item.nome_exibicao)}</strong> e todos os dados vinculados salvos neste backup?
          </p>
          <p style="margin:0;font-size:12.5px;color:var(--text-secondary);">
            Conteúdo do backup: <strong>${esc(item.resumo_vinculos || 'Registro principal')}</strong>.
          </p>
        `,
        footerHtml: `
          <button class="btn" id="cancel-rest">Cancelar</button>
          <button class="btn btn-success" id="confirm-rest">Sim, restaurar agora</button>
        `,
        onMount: (root, close) => {
          root.querySelector('#cancel-rest').addEventListener('click', close);
          root.querySelector('#confirm-rest').addEventListener('click', async () => {
            const cBtn = root.querySelector('#confirm-rest');
            cBtn.disabled = true;
            cBtn.textContent = 'Restaurando...';
            try {
              await apiCall('restaurarBackup', { backup_id: item.backup_id });
              await ctx.refreshBootstrap();
              showToast(`"${item.nome_exibicao}" restaurado com sucesso!`, 'success', 4500);
              close();
              rerender();
            } catch (err) {
              showToast(err.message, 'danger', 5000);
              cBtn.disabled = false;
              cBtn.textContent = 'Sim, restaurar agora';
            }
          });
        }
      });
    });
  });
}
