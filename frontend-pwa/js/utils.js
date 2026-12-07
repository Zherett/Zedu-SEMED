// ============================================================================
// Utilitários Gerais: XSS-safe escape, normalização, similaridade, CSV, modais
// ============================================================================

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
  el.textContent = message;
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
          <button class="btn btn-ghost btn-icon" id="modal-close-x" aria-label="Fechar">✕</button>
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
    case 'APROVADO': return '<span class="badge badge-success">✓ Aprovado</span>';
    case 'REJEITADO': return '<span class="badge badge-danger">✕ Rejeitado</span>';
    case 'PENDENTE_APROVACAO': return '<span class="badge badge-warning">⏳ Pendente</span>';
    case 'OFFLINE_PENDENTE': return '<span class="badge badge-accent">☁ Fila Offline</span>';
    default: return '<span class="badge badge-neutral">Sem envio</span>';
  }
}

export function badgeForColeta(status) {
  switch (status) {
    case 'CONCLUIDA': return '<span class="badge badge-success">✓ Concluída</span>';
    case 'COM_REJEICOES': return '<span class="badge badge-danger">! Com Rejeições</span>';
    case 'EM_ANDAMENTO': return '<span class="badge badge-warning">◔ Em Andamento</span>';
    default: return '<span class="badge badge-neutral">Não Iniciada</span>';
  }
}

export function badgeForOficial(status) {
  switch (status) {
    case 'HOMOLOGADA': return '<span class="badge badge-success">★ Homologada</span>';
    case 'PARCIAL': return '<span class="badge badge-accent">◑ Parcial</span>';
    default: return '<span class="badge badge-neutral">Pendente</span>';
  }
}
