// ============================================================================
// Gráficos SVG Puros sem Dependências Externas (100% Offline & Print-Friendly)
// Inclui Donut Ring SVG segmentado e barras horizontais refinadas.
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
        <div class="tabular-nums" style="text-align:right;font-weight:700;">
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
    { label: 'Avançado (≥ 80%)', color: '#10B981', count: 0 },
    { label: 'Adequado (60% – 79%)', color: '#4F6EF7', count: 0 },
    { label: 'Básico (40% – 59%)', color: '#8B5CF6', count: 0 },
    { label: 'Abaixo do Básico (< 40%)', color: '#F59E0B', count: 0 }
  ];

  for (const r of presentes) {
    const pct = Number(r.aproveitamento_pct || 0);
    if (pct >= 80) bands[0].count++;
    else if (pct >= 60) bands[1].count++;
    else if (pct >= 40) bands[2].count++;
    else bands[3].count++;
  }

  const total = presentes.length;
  const radius = 62;
  const circumference = 2 * Math.PI * radius;
  const nonZero = bands.filter((b) => b.count > 0);
  const gap = nonZero.length > 1 ? 4.5 : 0;

  let offset = 0;
  const arcsSvg = bands.map((b) => {
    if (b.count <= 0) return '';
    const frac = b.count / total;
    const rawLen = frac * circumference;
    const segLen = Math.max(2, rawLen - gap);
    const dashOffset = -offset;
    offset += rawLen;
    return `
      <circle
        cx="84" cy="84" r="${radius}"
        fill="none"
        stroke="${b.color}"
        stroke-width="18"
        stroke-linecap="butt"
        stroke-dasharray="${segLen.toFixed(2)} ${(circumference - segLen).toFixed(2)}"
        stroke-dashoffset="${dashOffset.toFixed(2)}"
        transform="rotate(-90 84 84)"
      >
        <title>${esc(b.label)}: ${b.count} (${(frac * 100).toFixed(1)}%)</title>
      </circle>
    `;
  }).join('');

  return `
    <div class="donut-layout">
      <div class="donut-svg-wrap">
        <svg viewBox="0 0 168 168" width="168" height="168" aria-label="Distribuição por faixas de desempenho">
          <circle cx="84" cy="84" r="${radius}" fill="none" stroke="var(--bg-elevated)" stroke-width="18" />
          ${arcsSvg}
        </svg>
        <div class="donut-center">
          <span class="donut-center-val tabular-nums">${total}</span>
          <span class="donut-center-lbl">Presentes</span>
        </div>
      </div>

      <div class="donut-legend">
        ${bands.map((b) => {
          const pct = (b.count / total) * 100;
          return `
            <div class="donut-legend-row">
              <span style="display:flex;align-items:center;gap:8px;font-weight:600;">
                <span style="width:9px;height:9px;border-radius:50%;background:${b.color};display:inline-block;flex-shrink:0;"></span>
                ${esc(b.label)}
              </span>
              <span class="tabular-nums" style="font-weight:700;white-space:nowrap;">${b.count} <span style="color:var(--text-secondary);font-weight:500;">(${pct.toFixed(1)}%)</span></span>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

export function renderQuestionDiagnostics(questionStats) {
  if (!questionStats || questionStats.length === 0) {
    return `<p style="color:var(--text-secondary);font-size:13px;">Selecione uma prova específica para visualizar o diagnóstico por questão e distratores.</p>`;
  }

  return `
    <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(154px, 1fr));gap:10px;">
      ${questionStats.map((q) => {
        const pct = q.acertoPct;
        const toneColor = pct >= 70 ? 'var(--success)' : (pct >= 45 ? 'var(--warning)' : 'var(--danger)');
        const dist = Object.entries(q.counts)
          .filter(([, v]) => v > 0)
          .map(([k, v]) => `${k}:${v}`)
          .join(' • ');
        return `
          <div style="padding:11px 12px;border-radius:10px;background:var(--bg-surface);border:1px solid var(--border);${q.areaCor ? `border-top:3px solid ${esc(q.areaCor)};` : `border-top:3px solid ${toneColor};`}">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong class="tabular-nums" style="font-size:13px;">Q${String(q.numero).padStart(2, '0')}</strong>
              <span class="badge badge-neutral" style="padding:2px 7px;font-size:10.5px;">Gab: ${esc(q.correta)}</span>
            </div>
            ${q.areaNome ? `
              <div style="font-size:10.5px;color:var(--text-secondary);display:flex;align-items:center;gap:5px;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                <span style="width:6px;height:6px;border-radius:50%;background:${esc(q.areaCor || '#4F6EF7')};flex-shrink:0;"></span>
                ${esc(q.areaNome)}
              </div>
            ` : ''}
            <div class="tabular-nums" style="font-size:20px;font-weight:800;margin:5px 0 4px;color:${toneColor};">
              ${pct.toFixed(1)}%
            </div>
            <div class="progress-track" style="height:5px;margin-bottom:6px;">
              <div class="progress-fill" style="width:${pct.toFixed(1)}%;background:${toneColor};"></div>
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
