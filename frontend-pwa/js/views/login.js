// ============================================================================
// Tela de Login + Configuração da URL da API + Troca Obrigatória de Senha
// ============================================================================

import { apiCall, saveSession } from '../api.js';
import { getApiUrl, setApiUrl } from '../config.js';
import { icon } from '../icons.js';
import { esc, openModal, showToast } from '../utils.js';

export function renderLoginView(container, { onLoginSuccess }) {
  const apiUrl = getApiUrl();

  container.innerHTML = `
    <div class="login-page">
      <div class="login-card">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px;">
          <div class="brand">
            <img src="./assets/icon.svg" alt="Zedu SEMED" />
            <div class="brand-text">
              <span class="brand-title" style="font-size:18px;">Zedu SEMED</span>
              <span class="brand-sub">Monitoramento de Provas Municipais</span>
            </div>
          </div>
          <button class="btn btn-ghost btn-icon" id="btn-config-api" title="Configurar URL da API Apps Script">${icon('settings', { size: 18 })}</button>
        </div>

        ${!apiUrl ? `
          <div class="alert-banner warning" style="margin-bottom:16px;">
            <span style="color:var(--warning-text);margin-top:1px;">${icon('alert-triangle', { size: 17 })}</span>
            <div>
              <strong style="color:var(--warning-text);font-size:13px;">Configuração inicial necessária</strong>
              <p style="margin:4px 0 0;font-size:12.5px;">
                Clique no ícone de <strong>Configurações</strong> acima (ou edite <code>js/config.js</code>) para informar a URL <code>/exec</code> do Google Apps Script.
              </p>
            </div>
          </div>
        ` : ''}

        <form id="login-form" class="grid" style="gap:14px;">
          <div class="field">
            <label for="login-user">Login</label>
            <input class="input" id="login-user" name="login" autocomplete="username" placeholder="ex.: escola.centro ou admin.semed" required />
          </div>
          <div class="field">
            <label for="login-pass">Senha</label>
            <input class="input" id="login-pass" name="senha" type="password" autocomplete="current-password" placeholder="••••••••" required />
          </div>
          <button class="btn btn-primary" type="submit" id="btn-login-submit" style="width:100%;margin-top:4px;">
            Entrar no Sistema
          </button>
        </form>

        <div style="margin-top:18px;padding-top:14px;border-top:1px solid var(--border);font-size:12px;color:var(--text-secondary);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="inline-icon-text">${icon('lock', { size: 13 })} Sessão assinada HMAC-SHA256</span>
          <span class="inline-icon-text"><span class="status-dot ${navigator.onLine ? '' : 'offline'}"></span> ${navigator.onLine ? 'Online' : 'Offline'}</span>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#btn-config-api').addEventListener('click', () => {
    openModal({
      title: 'Configurar URL da API (Google Apps Script)',
      bodyHtml: `
        <p style="margin-top:0;font-size:13px;color:var(--text-secondary);">
          Cole a URL da implantação do Web App do Google Apps Script (termina em <code>/exec</code>).
          Esta configuração fica salva apenas neste navegador.
        </p>
        <div class="field">
          <label for="api-url-input">URL do Web App (/exec)</label>
          <input class="input" id="api-url-input" value="${esc(getApiUrl())}" placeholder="https://script.google.com/macros/s/.../exec" />
        </div>
      `,
      footerHtml: `
        <button class="btn" id="cancel-api-btn">Cancelar</button>
        <button class="btn btn-primary" id="save-api-btn">Salvar URL</button>
      `,
      onMount: (root, close) => {
        root.querySelector('#cancel-api-btn').addEventListener('click', close);
        root.querySelector('#save-api-btn').addEventListener('click', () => {
          const val = root.querySelector('#api-url-input').value.trim();
          try {
            setApiUrl(val);
            showToast('URL da API atualizada!', 'success');
            close();
            renderLoginView(container, { onLoginSuccess });
          } catch (err) {
            showToast(err.message, 'danger', 5000);
          }
        });
      }
    });
  });

  const form = container.querySelector('#login-form');
  const btn = container.querySelector('#btn-login-submit');

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const login = form.login.value.trim();
    const senha = form.senha.value;

    btn.disabled = true;
    btn.textContent = 'Autenticando...';
    try {
      const res = await apiCall('login', { login, senha }, { requireAuth: false });
      saveSession(res.token, res.user);
      showToast(`Bem-vindo(a), ${res.user.nome}!`, 'success');
      onLoginSuccess(res.user);
    } catch (err) {
      showToast(err.message || 'Falha ao entrar.', 'danger', 5000);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Entrar no Sistema';
    }
  });
}

export function renderForcedPasswordChange(container, { user, onPasswordChanged, onLogout }) {
  container.innerHTML = `
    <div class="login-page">
      <div class="login-card">
        <h2 class="card-title" style="font-size:19px;">Troca Obrigatória de Senha</h2>
        <p class="card-subtitle" style="margin-bottom:18px;">
          Olá <strong>${esc(user.nome)}</strong>. Por segurança, defina uma nova senha pessoal (mínimo 8 caracteres) antes de acessar o sistema.
        </p>
        <form id="change-pass-form" class="grid" style="gap:14px;">
          <div class="field">
            <label>Senha Atual (Temporária)</label>
            <input class="input" name="senha_atual" type="password" required />
          </div>
          <div class="field">
            <label>Nova Senha (mínimo 8 caracteres)</label>
            <input class="input" name="nova_senha" type="password" minlength="8" required />
          </div>
          <div class="field">
            <label>Confirmar Nova Senha</label>
            <input class="input" name="confirma_senha" type="password" minlength="8" required />
          </div>
          <div style="display:flex;gap:8px;justify-content:flex-end;">
            <button type="button" class="btn" id="btn-logout-force">Sair</button>
            <button type="submit" class="btn btn-primary" id="btn-save-pass">Salvar Nova Senha</button>
          </div>
        </form>
      </div>
    </div>
  `;

  container.querySelector('#btn-logout-force').addEventListener('click', onLogout);

  const form = container.querySelector('#change-pass-form');
  const btn = container.querySelector('#btn-save-pass');
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const atual = form.senha_atual.value;
    const nova = form.nova_senha.value;
    const conf = form.confirma_senha.value;
    if (nova !== conf) {
      showToast('A confirmação de senha não confere.', 'warning');
      return;
    }
    btn.disabled = true;
    try {
      const res = await apiCall('trocarSenha', { senha_atual: atual, nova_senha: nova });
      saveSession(res.token || null, res.user);
      showToast('Senha alterada com sucesso!', 'success');
      onPasswordChanged(res.user);
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      btn.disabled = false;
    }
  });
}
