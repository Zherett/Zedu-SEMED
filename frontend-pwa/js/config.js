// ============================================================================
// Configuração do Frontend PWA — Seguro para repositório público no GitHub Pages
// Nenhum segredo, senha, token ou ID de planilha deve ser colocado aqui.
// ============================================================================

export const APP_CONFIG = {
  APP_NAME: 'Zensus',
  APP_VERSION: '2.7.0',

  // Cole aqui a URL /exec do seu Google Apps Script publicado como Web App.
  // Também pode ser configurada na tela de Login (ícone de engrenagem) e salva no navegador.
  DEFAULT_API_URL: 'https://script.google.com/macros/s/AKfycbyjTFFIL_E-6FbtZaMwblw1OTSn0SHKTm3VqNsXrut6eWoUynRaJoZ_rfUUTxWKiLPO/exec',

  // Padrões confirmados para criação de provas
  PROVA_DEFAULTS: {
    ALTERNATIVAS_QTD: 4, // Padrão: 4 alternativas (A-D), com opção de 5 (A-E)
    TOTAL_QUESTOES: 20,  // Padrão: 20 questões (digitável de 1 a 60)
    NOTA_MAXIMA: 10,
    STATUS: 'RASCUNHO'   // Padrão: Rascunho
  }
};

export const PERFIS = {
  ADM: 'ADM',
  TECNICO_SEMED: 'TECNICO_SEMED',
  ESCOLA: 'ESCOLA'
};

export const PERFIL_LABELS = {
  ADM: 'Administrador',
  TECNICO_SEMED: 'Técnico SEMED',
  ESCOLA: 'Perfil Escolar'
};

export const SERIES_LIST = [
  { code: '1_ANO', label: '1º Ano EF', shortLabel: '1º Ano', grupo: 'FUNDAMENTAL_1' },
  { code: '2_ANO', label: '2º Ano EF', shortLabel: '2º Ano', grupo: 'FUNDAMENTAL_1' },
  { code: '3_ANO', label: '3º Ano EF', shortLabel: '3º Ano', grupo: 'FUNDAMENTAL_1' },
  { code: '4_ANO', label: '4º Ano EF', shortLabel: '4º Ano', grupo: 'FUNDAMENTAL_1' },
  { code: '5_ANO', label: '5º Ano EF', shortLabel: '5º Ano', grupo: 'FUNDAMENTAL_1' },
  { code: '6_ANO', label: '6º Ano EF', shortLabel: '6º Ano', grupo: 'FUNDAMENTAL_2' },
  { code: '7_ANO', label: '7º Ano EF', shortLabel: '7º Ano', grupo: 'FUNDAMENTAL_2' },
  { code: '8_ANO', label: '8º Ano EF', shortLabel: '8º Ano', grupo: 'FUNDAMENTAL_2' },
  { code: '9_ANO', label: '9º Ano EF', shortLabel: '9º Ano', grupo: 'FUNDAMENTAL_2' },
  { code: 'EJA_1', label: 'EJA Fase 1', shortLabel: 'EJA Fase 1', grupo: 'EJA' },
  { code: 'EJA_2', label: 'EJA Fase 2', shortLabel: 'EJA Fase 2', grupo: 'EJA' },
  { code: 'EJA_3', label: 'EJA Fase 3', shortLabel: 'EJA Fase 3', grupo: 'EJA' },
  { code: 'EJA_4', label: 'EJA Fase 4', shortLabel: 'EJA Fase 4', grupo: 'EJA' }
];

export const SERIES_GROUPS = [
  { id: 'FUNDAMENTAL_1', label: 'Fundamental 1 (1º ao 5º Ano)' },
  { id: 'FUNDAMENTAL_2', label: 'Fundamental 2 (6º ao 9º Ano)' },
  { id: 'EJA', label: 'EJA (Fases 1 a 4)' }
];

export const ALFABETO_TURMAS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));

export const PROVA_STATUS_LABELS = {
  RASCUNHO: 'Rascunho',
  EM_APLICACAO: 'Em Aplicação',
  EM_CORRECAO: 'Em Correção',
  ENCERRADA: 'Encerrada'
};

export function getSerieLabel(code) {
  const item = SERIES_LIST.find((s) => s.code === code);
  return item ? item.label : (code || '-');
}

export function getSerieShortLabel(code) {
  const item = SERIES_LIST.find((s) => s.code === code);
  return item ? (item.shortLabel || item.label) : (code || '');
}

export function getAlternativesForCount(qtd) {
  return Number(qtd) === 5 ? ['A', 'B', 'C', 'D', 'E'] : ['A', 'B', 'C', 'D'];
}

export function getApiUrl() {
  const override = localStorage.getItem('semed_api_url');
  return (override && override.trim()) || APP_CONFIG.DEFAULT_API_URL || '';
}

export function validateApiUrl(url) {
  const clean = String(url || '').trim();
  if (!clean) return { valid: true, clean: '' };
  let parsed;
  try {
    parsed = new URL(clean);
  } catch {
    return { valid: false, error: 'URL inválida. Informe uma URL completa iniciada por https://.' };
  }
  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'Por segurança, a URL da API deve usar HTTPS.' };
  }
  if (parsed.hostname === 'script.google.com' && !parsed.pathname.endsWith('/exec')) {
    return { valid: false, error: 'Use a URL de implantação publicada que termina em /exec (não /dev ou /edit).' };
  }
  return { valid: true, clean };
}

export function setApiUrl(url) {
  const check = validateApiUrl(url);
  if (!check.valid) {
    throw new Error(check.error);
  }
  if (check.clean) {
    localStorage.setItem('semed_api_url', check.clean);
  } else {
    localStorage.removeItem('semed_api_url');
  }
}
