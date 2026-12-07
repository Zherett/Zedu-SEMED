// ============================================================================
// Gráficos Leves sem Dependências Externas (100% Offline & Print-Friendly)
// ============================================================================

import { esc, formatNumber } from './utils.js';

export function renderHorizontalBars(items, { valueSuffix = '%', maxVal = 100 } = {}) {
  if (!items || items.length === 0) {
    return `<p style="color:var(--text-secondary);font-size:13px;">Sem dados suficientes para exibir o gráfico.</p>`;
  }
  return items.map((it) => {
    const pct = Math.min(100, Math.max(0, (Number(it.value || 0) / maxVal) * 100));
    const color = it.color || (pct >= 70 ? 'var(--success)' : (pct >= 50 ? 'var(--accent)' : (pct >= 35 ? 'var(--warning)' : 'var(--danger)')));
    return `
      <div class="bar-row">
        <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600;" title="${esc(it.label)}">
          ${esc(it.label)}
          ${it.sub ? `<div style="font-size:11px;color:var(--text-secondary);font-weight:400;">${esc(it.sub)}</div>` : ''}
        </div>
        <div class="bar-track">
          <div class="bar-fill" style="width:${pct.toFixed(1)}%;background:${esc(color)};"></div>
        </div>
        <div class="tabular-nums" style="text-align:right;font-weight:800;">
          ${formatNumber(it.value, 1)}${esc(valueSuffix)}
        </div>
      </div>
    `;
  }).join('');
}

export function renderProficiencyBands(presentes) {
  if (!presentes || presentes.length === 0) {
    return `<p style="color:var(--text-secondary);font-size:13px;">Nenhum aluno presente avaliado neste filtro.</p>`;
  }

  const bands = [
    { label: 'Avançado (≥ 80%)', color: '#22C55E', count: 0 },
    { label: 'Adequado (60% – 79%)', color: '#3B82F6', count: 0 },
    { label: 'Básico (40% – 59%)', color: '#F59E0B', count: 0 },
    { label: 'Abaixo do Básico (< 40%)', color: '#EF4444', count: 0 }
  ];

  for (const r of presentes) {
    const pct = Number(r.aproveitamento_pct || 0);
    if (pct >= 80) bands[0].count++;
    else if (pct >= 60) bands[1].count++;
    else if (pct >= 40) bands[2].count++;
    else bands[3].count++;
  }

  const total = presentes.length;
  const stacked = bands.map((b) => {
    const w = (b.count / total) * 100;
    return w > 0 ? `<div style="width:${w.toFixed(1)}%;background:${b.color};height:22px;" title="${esc(b.label)}: ${b.count} (${w.toFixed(1)}%)"></div>` : '';
  }).join('');

  return `
    <div style="display:flex;border-radius:999px;overflow:hidden;border:1px solid var(--border);margin-bottom:14px;">
      ${stacked}
    </div>
    <div class="grid grid-2" style="gap:8px;">
      ${bands.map((b) => {
        const pct = (b.count / total) * 100;
        return `
          <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border-radius:8px;background:var(--bg-elevated);border:1px solid var(--border);">
            <span style="display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:700;">
              <span style="width:10px;height:10px;border-radius:50%;background:${b.color};display:inline-block;"></span>
              ${esc(b.label)}
            </span>
            <span class="tabular-nums" style="font-size:12.5px;font-weight:800;">${b.count} (${pct.toFixed(1)}%)</span>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export function renderQuestionDiagnostics(questionStats) {
  if (!questionStats || questionStats.length === 0) {
    return `<p style="color:var(--text-secondary);font-size:13px;">Selecione uma prova específica para visualizar o diagnóstico por questão e distratores.</p>`;
  }

  return `
    <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(150px, 1fr));gap:8px;">
      ${questionStats.map((q) => {
        const pct = q.acertoPct;
        const borderColor = pct >= 70 ? 'var(--success)' : (pct >= 45 ? 'var(--warning)' : 'var(--danger)');
        const dist = Object.entries(q.counts)
          .filter(([, v]) => v > 0)
          .map(([k, v]) => `${k}:${v}`)
          .join(' • ');
        return `
          <div style="padding:10px;border-radius:10px;background:var(--bg-elevated);border:1px solid ${borderColor};${q.areaCor ? `border-top:3px solid ${esc(q.areaCor)};` : ''}">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong class="tabular-nums">Q${String(q.numero).padStart(2, '0')}</strong>
              <span class="badge badge-neutral">Gab: ${esc(q.correta)}</span>
            </div>
            ${q.areaNome ? `
              <div style="font-size:10.5px;color:var(--text-secondary);display:flex;align-items:center;gap:4px;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                <span style="width:6px;height:6px;border-radius:50%;background:${esc(q.areaCor || '#3B82F6')};flex-shrink:0;"></span>
                ${esc(q.areaNome)}
              </div>
            ` : ''}
            <div class="tabular-nums" style="font-size:20px;font-weight:800;margin:4px 0;color:${borderColor};">
              ${pct.toFixed(1)}%
            </div>
            <div class="progress-track" style="height:6px;margin-bottom:6px;">
              <div class="progress-fill" style="width:${pct.toFixed(1)}%;background:${borderColor};"></div>
            </div>
            <div style="font-size:11px;color:var(--text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${esc(dist)}">
              ${esc(dist || 'Sem respostas')}
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}
