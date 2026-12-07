// ============================================================================
// Configuração do Frontend PWA — Seguro para repositório público no GitHub Pages
// Nenhum segredo, senha, token ou ID de planilha deve ser colocado aqui.
// ============================================================================

export const APP_CONFIG = {
  APP_NAME: 'Z-read SEMED',
  APP_VERSION: '2.2.0',

  // Cole aqui a URL /exec do seu Google Apps Script publicado como Web App.
  // Também pode ser configurada na tela de Login (ícone de engrenagem) e salva no navegador.
  DEFAULT_API_URL: 'https://script.google.com/macros/s/AKfycbyjTFFIL_E-6FbtZaMwblw1OTSn0SHKTm3VqNsXrut6eWoUynRaJoZ_rfUUTxWKiLPO/exec',

  // Padrões confirmados para criação de provas
  PROVA_DEFAULTS: {
    ALTERNATIVAS_QTD: 4, // Padrão: 4 alternativas (A-D), com opção de 5 (A-E)
    TOTAL_QUESTOES: 20,  // Padrão: 20 questões (digitável de 1 a 60)
    NOTA_MAXIMA: 10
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
  { code: '1_ANO', label: '1º Ano EF' },
  { code: '2_ANO', label: '2º Ano EF' },
  { code: '3_ANO', label: '3º Ano EF' },
  { code: '4_ANO', label: '4º Ano EF' },
  { code: '5_ANO', label: '5º Ano EF' },
  { code: '6_ANO', label: '6º Ano EF' },
  { code: '7_ANO', label: '7º Ano EF' },
  { code: '8_ANO', label: '8º Ano EF' },
  { code: '9_ANO', label: '9º Ano EF' },
  { code: 'EJA_1', label: 'EJA Fase 1' },
  { code: 'EJA_2', label: 'EJA Fase 2' },
  { code: 'EJA_3', label: 'EJA Fase 3' },
  { code: 'EJA_4', label: 'EJA Fase 4' }
];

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
