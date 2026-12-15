// ============================================================================
// Gestão de Alunos (Normalização, Alerta de Homônimos e Importação em Lote)
// Busca local instantânea sem chamadas de API por tecla e sem perder foco.
// ============================================================================

import { apiCall } from '../api.js';
import { PERFIS, getSerieLabel } from '../config.js';
import { icon } from '../icons.js';
import {
  calculateNameSimilarity, esc, getFirstWord, normalizeName,
  openConfirmDeleteModal, openModal, showToast
} from '../utils.js';

export async function renderAlunosView(container, ctx) {
  const { user, catalog } = ctx;
  const isAdm = user.perfil === PERFIS.ADM;
  const isEscola = user.perfil === PERFIS.ESCOLA;
  const canEdit = isAdm || isEscola;

  const escolas = catalog.escolas || [];
  let selectedEscola = isEscola ? user.escola_id : (escolas[0]?.escola_id || '');
  let selectedTurma = '';
  let alunos = [];
  let searchText = '';

  function getTurmasDaEscola() {
    return (catalog.turmas || []).filter((t) => String(t.escola_id) === String(selectedEscola));
  }

  async function loadAlunos() {
    if (!selectedTurma) {
      alunos = [];
      return;
    }
    try {
      const res = await apiCall('listarAlunos', { escola_id: selectedEscola, turma_id: selectedTurma });
      alunos = (res.alunos || []).sort((a, b) => String(a.nome_completo).localeCompare(String(b.nome_completo), 'pt-BR'));
    } catch (err) {
      showToast(err.message, 'danger');
    }
  }

  function renderTableOnly() {
    const slot = container.querySelector('#alunos-table-card');
    if (!slot) return;

    const filtered = alunos.filter((a) => {
      if (!searchText) return true;
      return normalizeName(a.nome_completo).includes(normalizeName(searchText));
    });

    slot.innerHTML = `
      <div class="card-header">
        <div>
          <h3 class="card-title">Alunos da Turma (${filtered.length}${searchText ? ` de ${alunos.length}` : ''})</h3>
          <p class="card-subtitle">Situação cadastral de matrícula (ATIVO, TRANSFERIDO, EVADIDO). Alterar matrícula recalcula o fechamento da turma automaticamente.</p>
        </div>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Nome Completo</th>
              <th>Nome Normalizado</th>
              <th>Matrícula</th>
              ${canEdit ? '<th>Ações</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${filtered.length === 0 ? `<tr><td colspan="${canEdit ? 4 : 3}" style="text-align:center;color:var(--text-secondary);">Nenhum aluno encontrado nesta turma.</td></tr>` : ''}
            ${filtered.map((a) => `
              <tr>
                <td><strong>${esc(a.nome_completo)}</strong><div style="font-size:11px;color:var(--text-secondary);">${esc(a.aluno_id)}</div></td>
                <td style="font-size:12px;color:var(--text-secondary);">${esc(a.nome_normalizado)}</td>
                <td>
                  <span class="badge ${a.situacao_matricula === 'ATIVO' ? 'badge-success' : (a.situacao_matricula === 'TRANSFERIDO' ? 'badge-warning' : 'badge-neutral')}">
                    <span class="badge-dot"></span>${esc(a.situacao_matricula)}
                  </span>
                </td>
                ${canEdit ? `
                  <td>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      <select class="select" style="min-height:34px;width:auto;font-size:12px;" data-sit-aluno="${esc(a.aluno_id)}">
                        ${['ATIVO', 'TRANSFERIDO', 'EVADIDO'].map((s) => `<option value="${s}" ${a.situacao_matricula === s ? 'selected' : ''}>${s}</option>`).join('')}
                      </select>
                      <button class="btn btn-sm" data-edit-aluno="${esc(a.aluno_id)}">Editar</button>
                    </div>
                  </td>
                ` : ''}
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;

    slot.querySelectorAll('[data-edit-aluno]').forEach((b) => {
      b.addEventListener('click', () => {
        const a = alunos.find((x) => x.aluno_id === b.dataset.editAluno);
        if (a) {
          openAlunoModal(a, selectedTurma, alunos, async () => {
            ctx.refreshBootstrap().catch(() => {});
            await reloadFull();
          }, isAdm);
        }
      });
    });

    slot.querySelectorAll('[data-sit-aluno]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        sel.disabled = true;
        try {
          await apiCall('alterarSituacaoAluno', {
            aluno_id: sel.dataset.sitAluno,
            situacao_matricula: sel.value
          });
          showToast('Situação de matrícula atualizada e status da turma recalculado!', 'success');
          ctx.refreshBootstrap().catch(() => {});
          await reloadFull();
        } catch (err) {
          showToast(err.message, 'danger');
          renderTableOnly();
        }
      });
    });
  }

  async function reloadFull() {
    const isAtiva = (obj) => obj && obj.ativa !== false && obj.ativa !== 'false';
    const turmas = getTurmasDaEscola();
    if (!turmas.some((t) => t.turma_id === selectedTurma)) {
      selectedTurma = (turmas.find(isAtiva) || turmas[0])?.turma_id || '';
    }
    const escolaAtual = escolas.find((e) => String(e.escola_id) === String(selectedEscola));
    const turmaAtual = turmas.find((t) => String(t.turma_id) === String(selectedTurma));
    const canAddToSelection = Boolean(canEdit && selectedTurma && isAtiva(escolaAtual) && isAtiva(turmaAtual));

    container.innerHTML = `
      <div class="filter-bar">
        ${!isEscola ? `
          <div class="field">
            <label>Escola</label>
            <select class="select" id="alu-escola-sel">
              ${escolas.map((e) => `<option value="${esc(e.escola_id)}" ${e.escola_id === selectedEscola ? 'selected' : ''}>${esc(e.nome_escola)}${isAtiva(e) ? '' : ' (Inativa)'}</option>`).join('')}
            </select>
          </div>
        ` : ''}
        <div class="field">
          <label>Turma</label>
          <select class="select" id="alu-turma-sel">
            ${turmas.length === 0 ? `<option value="">Nenhuma turma cadastrada</option>` : ''}
            ${turmas.map((t) => `<option value="${esc(t.turma_id)}" ${t.turma_id === selectedTurma ? 'selected' : ''}>${esc(t.nome_turma)} (${esc(getSerieLabel(t.serie))})${isAtiva(t) ? '' : ' [Inativa]'}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Buscar aluno (instantâneo)</label>
          <input class="input" id="alu-search" value="${esc(searchText)}" placeholder="Filtrar por nome..." />
        </div>
        ${canAddToSelection ? `
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-primary" id="btn-novo-aluno">${icon('plus', { size: 15 })} Novo Aluno</button>
            <button class="btn" id="btn-import-alunos">${icon('clipboard', { size: 15 })} Importar Lista</button>
          </div>
        ` : (canEdit && selectedTurma ? `<span class="badge badge-danger"><span class="badge-dot"></span>Turma/Escola Inativa (novos cadastros bloqueados)</span>` : '')}
      </div>

      <div class="card" id="alunos-table-card">
        <p style="color:var(--text-secondary);">Carregando alunos...</p>
      </div>
    `;

    container.querySelector('#alu-escola-sel')?.addEventListener('change', (e) => {
      selectedEscola = e.target.value;
      selectedTurma = '';
      reloadFull();
    });
    container.querySelector('#alu-turma-sel')?.addEventListener('change', (e) => {
      selectedTurma = e.target.value;
      reloadFull();
    });
    // Filtra localmente sem refazer chamada à API e sem perder foco do input
    container.querySelector('#alu-search')?.addEventListener('input', (e) => {
      searchText = e.target.value;
      renderTableOnly();
    });
    container.querySelector('#btn-novo-aluno')?.addEventListener('click', () => {
      openAlunoModal(null, selectedTurma, alunos, async () => {
        ctx.refreshBootstrap().catch(() => {});
        await reloadFull();
      });
    });
    container.querySelector('#btn-import-alunos')?.addEventListener('click', () => {
      openImportAlunosModal(selectedTurma, async () => {
        ctx.refreshBootstrap().catch(() => {});
        await reloadFull();
      });
    });

    await loadAlunos();
    renderTableOnly();
  }

  await reloadFull();
}

function openAlunoModal(aluno, turmaId, existingAlunos, rerender, canDelete = false) {
  openModal({
    title: aluno ? 'Editar Aluno' : 'Cadastrar Aluno na Turma',
    bodyHtml: `
      <form id="aluno-form" class="grid" style="gap:12px;">
        <div class="field">
          <label>Nome Completo *</label>
          <input class="input" name="nome_completo" id="alu-nome-inp" value="${esc(aluno?.nome_completo || '')}" placeholder="Ex.: Maria Clara Silva Souza" required />
        </div>
        <div style="font-size:12px;color:var(--text-secondary);">
          Normalizado: <strong id="alu-norm-preview">${esc(normalizeName(aluno?.nome_completo || ''))}</strong>
        </div>
        <div id="alu-homonimo-alert"></div>
        <div class="field">
          <label>Situação de Matrícula</label>
          <select class="select" name="situacao_matricula">
            <option value="ATIVO" ${(aluno?.situacao_matricula || 'ATIVO') === 'ATIVO' ? 'selected' : ''}>ATIVO</option>
            <option value="TRANSFERIDO" ${aluno?.situacao_matricula === 'TRANSFERIDO' ? 'selected' : ''}>TRANSFERIDO</option>
            <option value="EVADIDO" ${aluno?.situacao_matricula === 'EVADIDO' ? 'selected' : ''}>EVADIDO</option>
          </select>
        </div>
        <label id="alu-confirm-wrap" style="display:none;gap:8px;align-items:center;font-size:13px;color:var(--warning);font-weight:700;">
          <input type="checkbox" id="alu-confirm-homonimo" /> Confirmar mesmo assim (são alunos diferentes / homônimos reais)
        </label>
      </form>
    `,
    footerHtml: `
      ${aluno && canDelete ? `<button type="button" class="btn btn-danger" id="del-alu" style="margin-right:auto;">Excluir Aluno</button>` : ''}
      <button class="btn" id="cancel-alu">Cancelar</button>
      <button class="btn btn-primary" id="save-alu">Salvar Aluno</button>
    `,
    onMount: (root, close) => {
      root.querySelector('#del-alu')?.addEventListener('click', () => {
        const firstWord = getFirstWord(aluno.nome_completo);
        openConfirmDeleteModal({
          entityLabel: 'Aluno',
          itemName: aluno.nome_completo,
          itemId: aluno.aluno_id,
          expectedText: firstWord,
          expectedPrompt: 'Escreva o primeiro nome do aluno',
          warningNote: 'Eventuais resultados deste aluno também serão removidos e salvos no backup da Lixeira por 7 dias.',
          onConfirm: async () => {
            await apiCall('excluirAluno', { aluno_id: aluno.aluno_id });
            showToast(`Aluno "${aluno.nome_completo}" excluído (backup salvo por 7 dias na Lixeira).`, 'success', 4500);
            await rerender();
          }
        });
      });
      const inp = root.querySelector('#alu-nome-inp');
      const prev = root.querySelector('#alu-norm-preview');
      const alertBox = root.querySelector('#alu-homonimo-alert');
      const confirmWrap = root.querySelector('#alu-confirm-wrap');
      const confirmCb = root.querySelector('#alu-confirm-homonimo');

      const checkSim = () => {
        const val = inp.value;
        prev.textContent = normalizeName(val) || '-';
        if (val.trim().length < 3) {
          alertBox.innerHTML = '';
          confirmWrap.style.display = 'none';
          return;
        }
        const matches = existingAlunos
          .filter((a) => !aluno || a.aluno_id !== aluno.aluno_id)
          .map((a) => ({ a, sim: calculateNameSimilarity(val, a.nome_completo) }))
          .filter((x) => x.sim >= 0.80);

        if (matches.length > 0) {
          alertBox.innerHTML = `
            <div class="alert-banner warning">
              <span style="color:var(--warning-text);margin-top:1px;">${icon('alert-triangle', { size: 17 })}</span>
              <div>
                <strong style="color:var(--warning-text);font-size:12.5px;">Alerta de nome duplicado/parecido na mesma turma:</strong>
                <ul style="margin:6px 0 0 18px;padding:0;font-size:12.5px;">
                  ${matches.map((m) => `<li>${esc(m.a.nome_completo)} (${Math.round(m.sim * 100)}% similar — ${esc(m.a.situacao_matricula)})</li>`).join('')}
                </ul>
              </div>
            </div>
          `;
          confirmWrap.style.display = 'flex';
        } else {
          alertBox.innerHTML = '';
          confirmWrap.style.display = 'none';
          confirmCb.checked = false;
        }
      };

      inp.addEventListener('input', checkSim);
      checkSim();

      root.querySelector('#cancel-alu').addEventListener('click', close);
      root.querySelector('#save-alu').addEventListener('click', async () => {
        const f = root.querySelector('#aluno-form');
        if (!f.reportValidity()) return;
        const btn = root.querySelector('#save-alu');
        btn.disabled = true;
        btn.textContent = 'Salvando...';
        try {
          await apiCall('salvarAluno', {
            aluno_id: aluno?.aluno_id || '',
            turma_id: turmaId,
            nome_completo: inp.value.trim(),
            situacao_matricula: f.situacao_matricula.value,
            confirmar_homonimo: confirmCb.checked
          });
          showToast('Aluno salvo com sucesso!', 'success');
          close();
          rerender();
        } catch (err) {
          btn.disabled = false;
          btn.textContent = 'Salvar Aluno';
          if (err.code === 'HOMONYM_WARNING') {
            confirmWrap.style.display = 'flex';
            showToast(err.message + ' Marque a confirmação se forem alunos distintos.', 'warning', 5000);
          } else {
            showToast(err.message, 'danger');
          }
        }
      });
    }
  });
}

function openImportAlunosModal(turmaId, rerender) {
  openModal({
    title: 'Importar Alunos em Lote (Lista / CSV)',
    bodyHtml: `
      <p style="margin-top:0;font-size:13px;color:var(--text-secondary);">
        Cole um nome completo por linha (máximo 200 por vez). O sistema normaliza automaticamente e ignora duplicados/muito parecidos já cadastrados na turma.
      </p>
      <div class="field">
        <label>Lista de Nomes (1 por linha)</label>
        <textarea class="textarea" id="import-nomes-txt" rows="8" placeholder="Ana Beatriz Oliveira&#10;Carlos Eduardo Lima&#10;João Pedro Santos"></textarea>
      </div>
    `,
    footerHtml: `<button class="btn" id="cancel-imp">Cancelar</button><button class="btn btn-primary" id="ok-imp">Importar Alunos</button>`,
    onMount: (root, close) => {
      root.querySelector('#cancel-imp').addEventListener('click', close);
      root.querySelector('#ok-imp').addEventListener('click', async () => {
        const lines = root.querySelector('#import-nomes-txt').value
          .split(/\r?\n/)
          .map((l) => l.split(/[;,]/)[0].trim())
          .filter((l) => l.length >= 3);
        if (lines.length === 0) return showToast('Cole pelo menos 1 nome válido.', 'warning');
        const btn = root.querySelector('#ok-imp');
        btn.disabled = true;
        btn.textContent = 'Importando...';
        try {
          const res = await apiCall('importarAlunosLote', { turma_id: turmaId, nomes: lines });
          showToast(`${res.inseridos} aluno(s) importado(s)! ${res.ignorados?.length ? `(${res.ignorados.length} duplicado(s) ignorado(s))` : ''}`, 'success', 5000);
          close();
          rerender();
        } catch (err) {
          showToast(err.message, 'danger');
          btn.disabled = false;
          btn.textContent = 'Importar Alunos';
        }
      });
    }
  });
}
