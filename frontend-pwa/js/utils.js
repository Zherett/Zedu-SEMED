// ============================================================================
// Utilitários Gerais: XSS-safe escape, normalização, similaridade, CSV, modais
// ============================================================================

import { icon } from './icons.js';

export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function normalizeName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function calculateNameSimilarity(a, b) {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;

  const maxLen = Math.max(na.length, nb.length);
  const levSim = maxLen > 0 ? 1 - (levenshtein(na, nb) / maxLen) : 0;

  const stop = new Set(['DE', 'DA', 'DO', 'DOS', 'DAS', 'E']);
  const tokA = na.split(' ').filter((t) => t && !stop.has(t));
  const tokB = nb.split(' ').filter((t) => t && !stop.has(t));
  const setB = new Set(tokB);
  const inter = tokA.filter((t) => setB.has(t)).length;
  const union = Math.max(tokA.length, tokB.length);
  const tokSim = union > 0 ? inter / union : 0;

  return Math.max(levSim, tokSim);
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i]);
  for (let j = 1; j <= n; j++) dp[0][j] = j;
  for (let r = 1; r <= m; r++) {
    for (let c = 1; c <= n; c++) {
      const cost = a[r - 1] === b[c - 1] ? 0 : 1;
      dp[r][c] = Math.min(dp[r - 1][c] + 1, dp[r][c - 1] + 1, dp[r - 1][c - 1] + cost);
    }
  }
  return dp[m][n];
}

export function formatDateTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export function formatNumber(n, digits = 2) {
  if (n === '' || n === null || n === undefined || Number.isNaN(Number(n))) return '-';
  return Number(n).toLocaleString('pt-BR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
}

export function safeJsonParse(val, fallback) {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val !== 'string') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

export function calcularMetricasLocal(prova, situacaoProva, respostasArray) {
  const totalQuestoes = Number(prova.total_questoes || 20);
  const notaMaxima = Number(prova.nota_maxima || 10);

  if (situacaoProva === 'AUSENTE' || situacaoProva === 'TRANSFERIDO') {
    return {
      acertos: '',
      erros: '',
      em_branco: '',
      anuladas: '',
      nota: '',
      aproveitamento_pct: '',
      detalhes: []
    };
  }

  const gabarito = safeJsonParse(prova.gabarito_json, []);
  const gabaritoDisponivel = Array.isArray(gabarito) && gabarito.length === totalQuestoes && !prova.gabarito_oculto;
  const respMap = new Map();
  (respostasArray || []).forEach((r, idx) => {
    if (r && typeof r === 'object') {
      respMap.set(Number(r.numero || idx + 1), String(r.marcada || 'BRANCO').toUpperCase());
    } else if (typeof r === 'string') {
      respMap.set(idx + 1, r.toUpperCase());
    }
  });

  let acertos = 0;
  let erros = 0;
  let emBranco = 0;
  let anuladas = 0;
  let pesoTotal = 0;
  let pesoObtido = 0;
  const detalhes = [];

  for (let q = 1; q <= totalQuestoes; q++) {
    const marcada = respMap.get(q) || 'BRANCO';
    const gab = gabaritoDisponivel ? (gabarito[q - 1] || {}) : null;
    const peso = gab ? Number(gab.peso || 1) : 1;
    pesoTotal += peso;

    let acertou = null;
    if (gab) {
      if (gab.anulada_banca) {
        acertos++;
        pesoObtido += peso;
        acertou = true;
      } else if (marcada === 'BRANCO') {
        emBranco++;
        acertou = false;
      } else if (marcada === 'ANULADA') {
        anuladas++;
        acertou = false;
      } else if (marcada === String(gab.resposta || '').toUpperCase()) {
        acertos++;
        pesoObtido += peso;
        acertou = true;
      } else {
        erros++;
        acertou = false;
      }
    } else {
      if (marcada === 'BRANCO') emBranco++;
      if (marcada === 'ANULADA') anuladas++;
    }

    detalhes.push({
      numero: q,
      marcada,
      correta: gab ? (gab.anulada_banca ? 'ANULADA_BANCA' : String(gab.resposta || '')) : '?',
      acertou
    });
  }

  const aproveitamento = gabaritoDisponivel && pesoTotal > 0
    ? Math.round((pesoObtido / pesoTotal) * 10000) / 100
    : null;
  const nota = gabaritoDisponivel && pesoTotal > 0
    ? Math.round((pesoObtido / pesoTotal) * notaMaxima * 100) / 100
    : null;

  return {
    gabaritoDisponivel,
    acertos: gabaritoDisponivel ? acertos : null,
    erros: gabaritoDisponivel ? erros : null,
    em_branco: emBranco,
    anuladas,
    nota,
    aproveitamento_pct: aproveitamento,
    detalhes
  };
}

export const MATERIA_CORES_PADRAO = [
  '#3B82F6', '#22C55E', '#A855F7', '#F59E0B', '#EC4899', '#06B6D4', '#EF4444', '#14B8A6'
];

export function getProvaAreas(prova) {
  const totalQ = Math.max(1, Number(prova?.total_questoes || 20));
  const parsed = safeJsonParse(prova?.areas_json, null);
  const isSemedCard = String(prova?.layout_cartao_id || '').trim().toUpperCase() === 'SEMED_2X20_4A';
  if (Array.isArray(parsed) && parsed.length > 0) {
    return parsed
      .map((a, idx) => {
        const bloco = String(a.bloco_cartao || a.sigla || '').trim().toUpperCase();
        const numeracaoLocal = a.numeracao_local === true || a.numeracao_local === 'true' || isSemedCard;
        return {
          materia_id: String(a.materia_id || ''),
          nome: String(a.nome || `Área ${idx + 1}`),
          cor_hex: String(a.cor_hex || MATERIA_CORES_PADRAO[idx % MATERIA_CORES_PADRAO.length]),
          inicio: Number(a.inicio || 1),
          fim: Number(a.fim || totalQ),
          bloco_cartao: bloco,
          sigla: bloco || (numeracaoLocal ? inferAreaSigla(a.nome, idx) : ''),
          numeracao_local: numeracaoLocal
        };
      })
      .sort((x, y) => x.inicio - y.inicio);
  }
  return [{
    materia_id: '',
    nome: String(prova?.disciplina || 'Geral'),
    cor_hex: '#3B82F6',
    inicio: 1,
    fim: totalQ,
    bloco_cartao: '',
    sigla: '',
    numeracao_local: false
  }];
}

function inferAreaSigla(nome, idx = 0) {
  const norm = normalizeName(nome);
  if (norm.includes('MATEM')) return 'MAT';
  if (norm.includes('PORTUG') || norm.includes('LINGUA')) return 'LP';
  return norm.slice(0, 3) || `A${idx + 1}`;
}

export function getAreaForQuestion(areas, numero) {
  const q = Number(numero);
  return (areas || []).find((a) => q >= Number(a.inicio) && q <= Number(a.fim)) || null;
}

export function getQuestionLocalInfo(areas, numero) {
  const q = Number(numero);
  const area = getAreaForQuestion(areas, q);
  if (area && area.numeracao_local) {
    const localNumero = Math.max(1, q - Number(area.inicio) + 1);
    const sigla = area.sigla || area.bloco_cartao || inferAreaSigla(area.nome);
    return {
      numero: q,
      localNumero,
      sigla,
      label: `${sigla} ${String(localNumero).padStart(2, '0')}`,
      shortLabel: String(localNumero).padStart(2, '0'),
      area
    };
  }
  return {
    numero: q,
    localNumero: q,
    sigla: '',
    label: `Q${String(q).padStart(2, '0')}`,
    shortLabel: `Q${String(q).padStart(2, '0')}`,
    area
  };
}

export function formatQuestionLabel(areas, numero) {
  return getQuestionLocalInfo(areas, numero).label;
}

export function formatAreaRangeLabel(area) {
  if (!area) return '';
  const ini = Number(area.inicio || 1);
  const fim = Number(area.fim || ini);
  const qtd = Math.max(0, fim - ini + 1);
  if (area.numeracao_local) {
    const sigla = area.sigla || area.bloco_cartao || inferAreaSigla(area.nome);
    return `${sigla} 1–${qtd}`;
  }
  return `Q${ini}–Q${fim}`;
}

export function autoDistributeAreas(areas, totalQuestoes) {
  const n = (areas || []).length;
  const total = Math.max(1, Math.floor(Number(totalQuestoes || 20)));
  if (n === 0) return [];
  const base = Math.floor(total / n);
  const rem = total % n;
  let cursor = 1;
  return areas.map((a, idx) => {
    const size = Math.max(1, base + (idx < rem ? 1 : 0));
    const inicio = Math.min(cursor, total);
    const fim = idx === n - 1 ? total : Math.min(total, inicio + size - 1);
    cursor = fim + 1;
    return { ...a, inicio, fim };
  });
}

export function validateAreasIntervals(areas, totalQuestoes) {
  const total = Math.floor(Number(totalQuestoes || 0));
  const errors = [];
  const ownerByQ = new Map();
  const conflictQuestions = new Set();
  const missingQuestions = [];

  if (!Array.isArray(areas) || areas.length === 0) {
    return {
      valid: false,
      errors: ['Selecione pelo menos uma matéria para a prova.'],
      ownerByQ,
      conflictQuestions,
      missingQuestions: Array.from({ length: Math.max(0, total) }, (_, i) => i + 1)
    };
  }

  if (areas.length > total) {
    errors.push(`A prova tem ${total} questão(ões), mas foram selecionadas ${areas.length} matérias.`);
  }

  const seenNorm = new Set();
  for (let i = 0; i < areas.length; i++) {
    const a = areas[i];
    const nome = String(a.nome || '').trim();
    const norm = normalizeName(nome);
    if (!nome) {
      errors.push('Existe uma matéria sem nome válido.');
      continue;
    }
    if (seenNorm.has(norm)) {
      errors.push(`A matéria "${nome}" está duplicada na prova.`);
    }
    seenNorm.add(norm);

    const ini = areas.length === 1 ? 1 : Number(a.inicio);
    const fim = areas.length === 1 ? total : Number(a.fim);

    if (!Number.isInteger(ini) || !Number.isInteger(fim)) {
      errors.push(`Informe início e fim inteiros para "${nome}".`);
      continue;
    }
    if (ini < 1 || fim > total || ini > fim) {
      errors.push(`Intervalo inválido em "${nome}" (${ini} a ${fim}). Deve ficar entre 1 e ${total} com início ≤ fim.`);
      continue;
    }
    for (let q = ini; q <= fim; q++) {
      if (!ownerByQ.has(q)) ownerByQ.set(q, []);
      const list = ownerByQ.get(q);
      if (list.length > 0) {
        conflictQuestions.add(q);
      }
      list.push(a);
    }
  }

  if (conflictQuestions.size > 0) {
    const sortedConf = Array.from(conflictQuestions).sort((a, b) => a - b);
    const firstQ = sortedConf[0];
    const names = ownerByQ.get(firstQ).map((x) => x.nome).join(' e ');
    errors.push(
      sortedConf.length === 1
        ? `Sobreposição na questão Q${firstQ} (${names}). Cada questão pode pertencer a apenas uma matéria.`
        : `Sobreposição em ${sortedConf.length} questões (ex.: Q${sortedConf.slice(0, 6).join(', Q')} — ${names}).`
    );
  }

  for (let q = 1; q <= total; q++) {
    if (!ownerByQ.has(q)) missingQuestions.push(q);
  }
  if (missingQuestions.length > 0) {
    errors.push(
      missingQuestions.length === 1
        ? `A questão Q${missingQuestions[0]} não está atribuída a nenhuma matéria.`
        : `Faltam atribuir ${missingQuestions.length} questões: Q${missingQuestions.slice(0, 8).join(', Q')}${missingQuestions.length > 8 ? '...' : ''}.`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    ownerByQ,
    conflictQuestions,
    missingQuestions
  };
}

export function calcularMetricasPorArea(prova, respostasDetalhes) {
  const areas = getProvaAreas(prova);
  const notaMaxima = Number(prova?.nota_maxima || 10);
  const gabarito = safeJsonParse(prova?.gabarito_json, []);
  const list = Array.isArray(respostasDetalhes)
    ? respostasDetalhes
    : safeJsonParse(respostasDetalhes, []);

  const byNum = new Map();
  list.forEach((item, idx) => {
    if (item && typeof item === 'object') {
      byNum.set(Number(item.numero || idx + 1), item);
    }
  });

  const gabaritoOculto = Boolean(prova?.gabarito_oculto) ||
    (list.length > 0 && list.every((x) => x && x.acertou === null));

  return areas.map((area) => {
    let acertos = 0;
    let erros = 0;
    let emBranco = 0;
    let anuladas = 0;
    let pesoTotal = 0;
    let pesoObtido = 0;
    const totalArea = Math.max(0, area.fim - area.inicio + 1);

    for (let q = area.inicio; q <= area.fim; q++) {
      const item = byNum.get(q) || { numero: q, marcada: 'BRANCO', acertou: null };
      const gab = Array.isArray(gabarito) ? (gabarito[q - 1] || null) : null;
      const peso = gab ? Number(gab.peso || 1) : 1;
      pesoTotal += peso;

      const marcada = String(item.marcada || 'BRANCO').toUpperCase();
      if (gabaritoOculto || item.acertou === null || item.acertou === undefined) {
        if (marcada === 'BRANCO') emBranco++;
        if (marcada === 'ANULADA') anuladas++;
      } else if (item.acertou === true) {
        acertos++;
        pesoObtido += peso;
      } else {
        if (marcada === 'BRANCO') emBranco++;
        else if (marcada === 'ANULADA') anuladas++;
        else erros++;
      }
    }

    const aproveitamento = !gabaritoOculto && pesoTotal > 0
      ? Math.round((pesoObtido / pesoTotal) * 10000) / 100
      : null;
    const notaEquivalente = !gabaritoOculto && pesoTotal > 0
      ? Math.round((pesoObtido / pesoTotal) * notaMaxima * 100) / 100
      : null;

    return {
      ...area,
      total_questoes: totalArea,
      gabaritoDisponivel: !gabaritoOculto,
      acertos: gabaritoOculto ? null : acertos,
      erros: gabaritoOculto ? null : erros,
      em_branco: emBranco,
      anuladas,
      aproveitamento_pct: aproveitamento,
      nota_equivalente: notaEquivalente
    };
  });
}

export function sanitizeCsvCell(v) {
  let s = String(v ?? '');
  // Proteção contra CSV/Excel Formula Injection (=, +, -, @, tab, CR)
  if (/^[\s]*[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  s = s.replace(/"/g, '""');
  return /[";,\n\r]/.test(s) ? `"${s}"` : s;
}

export function exportToCsv(filename, headers, rows) {
  const lines = [
    headers.map(sanitizeCsvCell).join(';'),
    ...rows.map((r) => r.map(sanitizeCsvCell).join(';'))
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function showToast(message, type = 'info', durationMs = 3800) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const iconName = type === 'success' ? 'check-circle' : (type === 'warning' || type === 'danger' ? 'alert-triangle' : 'info');
  const iconWrap = document.createElement('span');
  iconWrap.className = 'toast-icon';
  iconWrap.innerHTML = icon(iconName, { size: 17 });
  const textSpan = document.createElement('span');
  textSpan.textContent = message;
  el.appendChild(iconWrap);
  el.appendChild(textSpan);
  root.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, durationMs);
}

export function closeActiveModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
}

export function openModal({ title, bodyHtml, footerHtml = '', onMount = null }) {
  const root = document.getElementById('modal-root');
  if (!root) return () => {};
  root.innerHTML = `
    <div class="modal-overlay" id="active-modal-overlay">
      <div class="modal-box" role="dialog" aria-modal="true">
        <div class="card-header" style="margin-bottom:14px;">
          <h3 class="card-title">${esc(title)}</h3>
          <button class="btn btn-ghost btn-icon" id="modal-close-x" aria-label="Fechar">${icon('close', { size: 17 })}</button>
        </div>
        <div id="modal-body-slot">${bodyHtml}</div>
        ${footerHtml ? `<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;flex-wrap:wrap;">${footerHtml}</div>` : ''}
      </div>
    </div>
  `;
  const close = () => { root.innerHTML = ''; };
  root.querySelector('#modal-close-x')?.addEventListener('click', close);
  root.querySelector('#active-modal-overlay')?.addEventListener('click', (e) => {
    if (e.target.id === 'active-modal-overlay') close();
  });
  if (typeof onMount === 'function') {
    onMount(root, close);
  }
  return close;
}

export function badgeForValidation(status) {
  switch (status) {
    case 'CONFERIDO':
    case 'APROVADO':
    case 'PENDENTE_APROVACAO':
      return '<span class="badge badge-success"><span class="badge-dot"></span>Aprovado</span>';
    case 'REJEITADO': return '<span class="badge badge-danger"><span class="badge-dot"></span>Rejeitado</span>';
    case 'OFFLINE_PENDENTE': return '<span class="badge badge-accent"><span class="badge-dot"></span>Fila Offline</span>';
    default: return '<span class="badge badge-neutral"><span class="badge-dot"></span>Sem envio</span>';
  }
}

export function badgeForColeta(status) {
  switch (status) {
    case 'CONCLUIDA': return '<span class="badge badge-success"><span class="badge-dot"></span>Concluída</span>';
    case 'COM_REJEICOES': return '<span class="badge badge-danger"><span class="badge-dot"></span>Com Rejeições</span>';
    case 'EM_ANDAMENTO': return '<span class="badge badge-warning"><span class="badge-dot"></span>Em Andamento</span>';
    default: return '<span class="badge badge-neutral"><span class="badge-dot"></span>Não Iniciada</span>';
  }
}

export function badgeForOficial(status) {
  switch (status) {
    case 'HOMOLOGADA': return '<span class="badge badge-success"><span class="badge-dot"></span>Oficializada</span>';
    case 'PARCIAL': return '<span class="badge badge-warning"><span class="badge-dot"></span>Parcial</span>';
    default: return '<span class="badge badge-warning"><span class="badge-dot"></span>Pendente</span>';
  }
}
