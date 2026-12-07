// ============================================================================
// Cliente API Google Apps Script (POST text/plain sem preflight CORS)
// Inclui tratamento global de expiração/revogação de sessão (UNAUTHORIZED)
// ============================================================================

import { getApiUrl } from './config.js';

const TOKEN_KEY = 'semed_auth_token';
const USER_KEY = 'semed_auth_user';

let authEventHandler = null;

export function setAuthEventHandler(fn) {
  authEventHandler = typeof fn === 'function' ? fn : null;
}

export function getSavedSession() {
  const token = localStorage.getItem(TOKEN_KEY) || '';
  let user = null;
  try {
    user = JSON.parse(localStorage.getItem(USER_KEY) || 'null');
  } catch {
    user = null;
  }
  return { token, user };
}

export function saveSession(token, user) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

/**
 * Envia requisição POST simples (Content-Type: text/plain;charset=utf-8)
 * para evitar OPTIONS/preflight CORS no Google Apps Script Web App.
 */
export async function apiCall(action, payload = {}, { requireAuth = true } = {}) {
  const apiUrl = getApiUrl();
  if (!apiUrl) {
    const err = new Error('URL da API do Google Apps Script não configurada. Clique na engrenagem para informar a URL /exec.');
    err.code = 'API_URL_MISSING';
    throw err;
  }

  const { token } = getSavedSession();
  if (requireAuth && !token) {
    const err = new Error('Sessão não iniciada.');
    err.code = 'UNAUTHORIZED';
    if (authEventHandler) authEventHandler('UNAUTHORIZED', err.message);
    throw err;
  }

  let response;
  try {
    response = await fetch(apiUrl, {
      method: 'POST',
      mode: 'cors',
      redirect: 'follow',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify({
        action,
        token: requireAuth ? token : '',
        payload
      })
    });
  } catch (networkErr) {
    const err = new Error('Sem conexão com o servidor. Verifique sua internet.');
    err.code = 'NETWORK_ERROR';
    err.cause = networkErr;
    throw err;
  }

  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    const err = new Error('Resposta inválida do servidor Apps Script. Confirme se a implantação está publicada como "Qualquer pessoa".');
    err.code = 'INVALID_RESPONSE';
    throw err;
  }

  if (!data.ok) {
    const err = new Error(data.error || 'Erro ao processar solicitação.');
    err.code = data.code || 'API_ERROR';
    err.data = data;

    if (requireAuth && authEventHandler && (err.code === 'UNAUTHORIZED' || err.code === 'PASSWORD_CHANGE_REQUIRED')) {
      authEventHandler(err.code, err.message);
    }
    throw err;
  }

  return data;
}
