// ============================================================================
// Biblioteca de Ícones SVG Geométricos Puros — Zedu SEMED v2.4.0
// 100% formas geométricas (grade 24x24, traço uniforme, zero emojis).
// ============================================================================

const ICON_SHAPES = {
  // Navegação Principal
  'chart-bar': `
    <rect x="3" y="13" width="4" height="8" rx="1" />
    <rect x="10" y="8" width="4" height="13" rx="1" />
    <rect x="17" y="4" width="4" height="17" rx="1" />
  `,
  'camera': `
    <rect x="3" y="7" width="18" height="13" rx="2.5" />
    <path d="M8 7l1.6-2.5h4.8L16 7" />
    <circle cx="12" cy="13.5" r="3.2" />
  `,
  'check-circle': `
    <circle cx="12" cy="12" r="9" />
    <polyline points="8.5 12.2 10.9 14.6 15.8 9.6" />
  `,
  'graduation': `
    <polygon points="12 4 21 8.5 12 13 3 8.5 12 4" />
    <path d="M6.5 10.5v5.2c0 1.4 2.5 2.8 5.5 2.8s5.5-1.4 5.5-2.8v-5.2" />
    <line x1="21" y1="8.5" x2="21" y2="14.5" />
  `,
  'folder': `
    <path d="M3 7a2 2 0 0 1 2-2h4.2l2 2.2H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
  `,
  'cloud-sync': `
    <path d="M7 18h10a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 7.2 8.7 3.8 3.8 0 0 0 7 18z" />
    <polyline points="10 13.5 12 11.5 14 13.5" />
    <line x1="12" y1="11.5" x2="12" y2="16" />
  `,
  'shield': `
    <path d="M12 3l7.5 3.2v5.4c0 4.6-3.1 8-7.5 9.4-4.4-1.4-7.5-4.8-7.5-9.4V6.2L12 3z" />
    <polyline points="9.2 12.2 11.2 14.2 15 10.2" />
  `,
  'menu': `
    <line x1="4" y1="7" x2="20" y2="7" />
    <line x1="4" y1="12" x2="20" y2="12" />
    <line x1="4" y1="17" x2="20" y2="17" />
  `,
  'panel-left': `
    <rect x="3" y="4" width="18" height="16" rx="2.5" />
    <line x1="9" y1="4" x2="9" y2="20" />
    <polyline points="15 10 13 12 15 14" />
  `,
  'panel-right': `
    <rect x="3" y="4" width="18" height="16" rx="2.5" />
    <line x1="9" y1="4" x2="9" y2="20" />
    <polyline points="13 10 15 12 13 14" />
  `,
  'logout': `
    <path d="M9 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H9" />
    <polyline points="15 8 19 12 15 16" />
    <line x1="19" y1="12" x2="9" y2="12" />
  `,

  // Ações e Ferramentas
  'sun': `
    <circle cx="12" cy="12" r="4" />
    <line x1="12" y1="3" x2="12" y2="5.2" />
    <line x1="12" y1="18.8" x2="12" y2="21" />
    <line x1="3" y1="12" x2="5.2" y2="12" />
    <line x1="18.8" y1="12" x2="21" y2="12" />
    <line x1="5.6" y1="5.6" x2="7.2" y2="7.2" />
    <line x1="16.8" y1="16.8" x2="18.4" y2="18.4" />
    <line x1="18.4" y1="5.6" x2="16.8" y2="7.2" />
    <line x1="7.2" y1="16.8" x2="5.6" y2="18.4" />
  `,
  'moon': `
    <path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z" />
  `,
  'settings': `
    <circle cx="12" cy="12" r="3" />
    <polygon points="12 3 14.2 4.6 17 4.4 18 7 20.5 8.5 20 11.2 21 13.8 19 15.8 18.8 18.5 16 19 14.2 21 12 20 9.8 21 8 19 5.2 18.5 5 15.8 3 13.8 4 11.2 3.5 8.5 6 7 7 4.4 9.8 4.6" />
  `,
  'printer': `
    <rect x="6" y="4" width="12" height="5" rx="1" />
    <rect x="4" y="9" width="16" height="7" rx="2" />
    <rect x="7" y="13.5" width="10" height="6.5" rx="1" />
  `,
  'download': `
    <line x1="12" y1="4" x2="12" y2="15" />
    <polyline points="8 11 12 15 16 11" />
    <path d="M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2" />
  `,
  'refresh': `
    <path d="M20 12a8 8 0 1 1-2.3-5.6" />
    <polyline points="20 4 20 8.5 15.5 8.5" />
  `,
  'inbox-down': `
    <rect x="3" y="4" width="18" height="16" rx="2.5" />
    <path d="M3 14h5l1.5 2.2h5L16 14h5" />
    <line x1="12" y1="7.5" x2="12" y2="12.5" />
    <polyline points="9.8 10.5 12 12.7 14.2 10.5" />
  `,
  'edit': `
    <polygon points="16.5 4.5 19.5 7.5 8.5 18.5 4.5 19.5 5.5 15.5 16.5 4.5" />
    <line x1="14" y1="7" x2="17" y2="10" />
  `,
  'save': `
    <path d="M5 4h11l3 3v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4z" />
    <rect x="8" y="4" width="7" height="5" />
    <rect x="8" y="13" width="8" height="7" />
  `,
  'eye': `
    <path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="2.8" />
  `,
  'key': `
    <circle cx="8" cy="14" r="4" />
    <line x1="11" y1="11" x2="20" y2="4" />
    <line x1="16.5" y1="6.8" x2="18.8" y2="9.1" />
    <line x1="18.8" y1="5" x2="21" y2="7.2" />
  `,
  'clipboard': `
    <rect x="5" y="5" width="14" height="16" rx="2" />
    <rect x="9" y="3" width="6" height="4" rx="1" />
    <line x1="8.5" y1="11.5" x2="15.5" y2="11.5" />
    <line x1="8.5" y1="15.5" x2="13.5" y2="15.5" />
  `,
  'spark': `
    <polygon points="13 3 5.5 13 11.5 13 10.5 21 18.5 11 12.5 11 13 3" />
  `,
  'flashlight': `
    <polygon points="8 4 16 4 14.5 9 9.5 9 8 4" />
    <rect x="9.5" y="9" width="5" height="11" rx="1.5" />
    <line x1="12" y1="12.5" x2="12" y2="14.5" />
  `,
  'image': `
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
    <circle cx="9" cy="9.5" r="1.5" />
    <polyline points="4.5 17 9.5 12.5 13 15.5 16 13 20 17" />
  `,
  'close': `
    <line x1="6" y1="6" x2="18" y2="18" />
    <line x1="18" y1="6" x2="6" y2="18" />
  `,
  'plus': `
    <line x1="12" y1="5" x2="12" y2="19" />
    <line x1="5" y1="12" x2="19" y2="12" />
  `,
  'arrow-left': `
    <line x1="19" y1="12" x2="5" y2="12" />
    <polyline points="11 6 5 12 11 18" />
  `,
  'arrow-right': `
    <line x1="5" y1="12" x2="19" y2="12" />
    <polyline points="13 6 19 12 13 18" />
  `,
  'arrow-down': `
    <line x1="12" y1="5" x2="12" y2="19" />
    <polyline points="6 13 12 19 18 13" />
  `,
  'search': `
    <circle cx="11" cy="11" r="6.5" />
    <line x1="16" y1="16" x2="20.5" y2="20.5" />
  `,

  // Abas de Cadastros
  'file-text': `
    <path d="M6 3.5h8l4.5 4.5v12.5a1 1 0 0 1-1 1h-11.5a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1z" />
    <polyline points="14 3.5 14 8 18.5 8" />
    <line x1="8.5" y1="12.5" x2="15.5" y2="12.5" />
    <line x1="8.5" y1="16" x2="13.5" y2="16" />
  `,
  'book': `
    <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v16H6.5A2.5 2.5 0 0 0 4 21V5.5z" />
    <path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v16h5.5a2.5 2.5 0 0 1 2.5 2V5.5z" />
  `,
  'school': `
    <polygon points="12 4 3.5 9 20.5 9 12 4" />
    <line x1="5.5" y1="9" x2="5.5" y2="19" />
    <line x1="10" y1="9" x2="10" y2="19" />
    <line x1="14" y1="9" x2="14" y2="19" />
    <line x1="18.5" y1="9" x2="18.5" y2="19" />
    <line x1="3" y1="19" x2="21" y2="19" />
  `,
  'layers': `
    <polygon points="12 4 20.5 8.5 12 13 3.5 8.5 12 4" />
    <polyline points="3.5 13 12 17.5 20.5 13" />
    <polyline points="3.5 17 12 21.5 20.5 17" />
  `,
  'users': `
    <circle cx="9.5" cy="8.5" r="3.2" />
    <path d="M3.5 19c0-2.8 2.7-4.8 6-4.8s6 2 6 4.8" />
    <circle cx="16.5" cy="9.5" r="2.4" />
    <path d="M16.5 14.5c2.2 0 4 1.4 4 3.8" />
  `,

  // Status, Alertas e KPIs
  'lock': `
    <rect x="5" y="10.5" width="14" height="10" rx="2" />
    <path d="M8.2 10.5V7.8a3.8 3.8 0 0 1 7.6 0v2.7" />
    <circle cx="12" cy="15.5" r="1.2" />
  `,
  'alert-triangle': `
    <polygon points="12 4 21 19.5 3 19.5 12 4" />
    <line x1="12" y1="10" x2="12" y2="14" />
    <circle cx="12" cy="17" r="0.8" fill="currentColor" stroke="none" />
  `,
  'info': `
    <circle cx="12" cy="12" r="9" />
    <line x1="12" y1="11" x2="12" y2="16" />
    <circle cx="12" cy="8" r="0.9" fill="currentColor" stroke="none" />
  `,
  'ban': `
    <circle cx="12" cy="12" r="9" />
    <line x1="6" y1="6" x2="18" y2="18" />
  `,
  'clock': `
    <circle cx="12" cy="12" r="9" />
    <polyline points="12 7.5 12 12 15.2 14" />
  `,
  'target': `
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="4.5" />
    <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
  `,
  'check': `
    <polyline points="5 12.5 10 17.5 19 7.5" />
  `,
  'x': `
    <line x1="6.5" y1="6.5" x2="17.5" y2="17.5" />
    <line x1="17.5" y1="6.5" x2="6.5" y2="17.5" />
  `,
  'award': `
    <circle cx="12" cy="9" r="5.5" />
    <polyline points="8.5 13.8 7.5 21 12 18.6 16.5 21 15.5 13.8" />
  `,
  'trending-up': `
    <polyline points="3.5 16.5 9.5 10.5 13.5 14.5 20.5 7.5" />
    <polyline points="15 7.5 20.5 7.5 20.5 13" />
  `,
  'activity': `
    <polyline points="3 12 7 12 9.5 6 14.5 18 17 12 21 12" />
  `
};

export function icon(name, { size = 16, className = '', strokeWidth = 1.8 } = {}) {
  const shape = ICON_SHAPES[name] || ICON_SHAPES.info;
  const cls = className ? `svg-icon ${className}` : 'svg-icon';
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shape}</svg>`;
}

/**
 * Gera uma micro-curva SVG suave (sparkline) no estilo dos KPI cards da referência.
 * @param {string} color Cor principal da curva (CSS var ou hex)
 * @param {number} ratio Valor normalizado 0..1 que define a inclinação/altura final
 * @param {string} seed Identificador curto único para o gradiente SVG
 */
export function renderKpiSparkline(color = 'var(--accent)', ratio = 0.72, seed = 'k1') {
  const r = Math.max(0.12, Math.min(1, Number.isFinite(ratio) ? ratio : 0.5));
  const yEnd = Math.round(30 - r * 22);
  const yMid1 = Math.round(28 - r * 10);
  const yMid2 = Math.round(24 - r * 14);
  const yMid3 = Math.round(27 - r * 12);
  const yMid4 = Math.round(22 - r * 18);
  const pathLine = `M2,29 Q22,${yMid1} 40,${yMid2} T78,${yMid3} T116,${yMid4} T158,${yEnd}`;
  const pathArea = `${pathLine} L158,34 L2,34 Z`;
  const gradId = `spk_${seed.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return `
    <svg class="kpi-sparkline" viewBox="0 0 160 34" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${color}" stop-opacity="0.24" />
          <stop offset="100%" stop-color="${color}" stop-opacity="0.0" />
        </linearGradient>
      </defs>
      <path d="${pathArea}" fill="url(#${gradId})" />
      <path d="${pathLine}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  `;
}
