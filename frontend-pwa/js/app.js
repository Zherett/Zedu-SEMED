// ============================================================================
// Orquestrador Principal da Aplicação (SPA + Menu Lateral Retrátil Dinâmico)
// ============================================================================

import {
  apiCall, clearSession, getSavedSession, saveSession, setAuthEventHandler
} from './api.js';
import { PERFIS, PERFIL_LABELS } from './config.js';
import {
  cacheGet, cacheSet, clearOfflineDataForUser,
  countOtherUsersQueue, listSyncQueue
} from './offline-db.js';
import { closeActiveOmrScanner } from './omr/camera-ui.js';
import { icon } from './icons.js';
import { closeActiveModal, esc, openModal, showToast } from './utils.js';
import { renderAlunosView } from './views/alunos.js';
import { renderAuditoriaView } from './views/auditoria.js';
import { renderCadastrosView } from './views/cadastros.js';
import { renderCorrecaoView } from './views/correcao.js';
import { renderDashboardView } from './views/dashboard.js';
import { renderForcedPasswordChange, renderLoginView } from './views/login.js';
import { renderSyncView, runOfflineSyncBatch } from './views/sync.js';
import { renderValidacaoView } from './views/validacao.js';

const appRoot = document.getElementById('app-root');

const appState = {
  user: null,
  catalog: { escolas: [], turmas: [], materias: [], provas: [], status_turmas: [] },
  route: 'dashboard',
  routeParams: {},
  sidebarCollapsed: localStorage.getItem('semed_sidebar_collapsed') === '1',
  mobileDrawerOpen: false,
  pendingSyncCount: 0,
  theme: localStorage.getItem('semed_theme') || 'light'
};

function applyTheme(theme) {
  appState.theme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', appState.theme);
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) metaTheme.setAttribute('content', appState.theme === 'dark' ? '#0B111E' : '#FFFFFF');
  localStorage.setItem('semed_theme', appState.theme);
}

function getRoutesForRole(perfil) {
  const all = [
    { id: 'dashboard', label: 'Painel & Relatórios', short: 'Painel', icon: 'chart-bar', roles: [PERFIS.ADM, PERFIS.TECNICO_SEMED, PERFIS.ESCOLA] },
    { id: 'correcao', label: 'Corrigir Provas', short: 'Corrigir', icon: 'camera', roles: [PERFIS.ADM, PERFIS.TECNICO_SEMED, PERFIS.ESCOLA] },
    { id: 'validacao', label: perfil === PERFIS.ESCOLA ? 'Envios & Rejeições' : 'Validar Envios', short: perfil === PERFIS.ESCOLA ? 'Envios' : 'Aprovar', icon: 'check-circle', roles: [PERFIS.ADM, PERFIS.TECNICO_SEMED, PERFIS.ESCOLA] },
    { id: 'alunos', label: 'Alunos', short: 'Alunos', icon: 'graduation', roles: [PERFIS.ADM, PERFIS.TECNICO_SEMED, PERFIS.ESCOLA] },
    { id: 'cadastros', label: perfil === PERFIS.ADM ? 'Cadastros & Provas' : 'Acessos & Provas', short: 'Gestão', icon: 'folder', roles: [PERFIS.ADM, PERFIS.TECNICO_SEMED] },
    { id: 'sync', label: 'Fila Offline', short: 'Offline', icon: 'cloud-sync', roles: [PERFIS.ADM, PERFIS.TECNICO_SEMED, PERFIS.ESCOLA] },
    // Regra estrita confirmada: Auditoria visível SOMENTE para ADM
    { id: 'auditoria', label: 'Auditoria (Logs)', short: 'Logs', icon: 'shield', roles: [PERFIS.ADM] }
  ];
  return all.filter((r) => r.roles.includes(perfil));
}

function getBottomNavRoutes(perfil) {
  const routes = getRoutesForRole(perfil);
  const pick = (ids) => ids.map((id) => routes.find((r) => r.id === id)).filter(Boolean);
  if (perfil === PERFIS.ESCOLA) return pick(['dashboard', 'correcao', 'alunos', 'sync']);
  if (perfil === PERFIS.TECNICO_SEMED) return pick(['dashboard', 'validacao', 'correcao', 'cadastros']);
  return pick(['dashboard', 'correcao', 'validacao', 'cadastros']);
}

const ctx = {
  get user() { return appState.user; },
  get catalog() { return appState.catalog; },
  refreshBootstrap,
  updateSyncIndicator,
  navigate
};

async function refreshBootstrap() {
  const uid = appState.user?.usuario_id || '';
  const cacheKey = `USR_${uid}_BOOTSTRAP_CATALOG`;

  if (navigator.onLine) {
    try {
      const res = await apiCall('getBootstrap');
      appState.user = res.user;
      saveSession(null, res.user);
      appState.catalog = {
        escolas: res.escolas || [],
        turmas: res.turmas || [],
        materias: res.materias || [],
        provas: res.provas || [],
        status_turmas: res.status_turmas || []
      };
      await cacheSet(cacheKey, appState.catalog);
      return;
    } catch (err) {
      if (err.code === 'UNAUTHORIZED' || err.code === 'PASSWORD_CHANGE_REQUIRED') {
        return; // Já tratado pelo authEventHandler global
      }
    }
  }
  const cached = await cacheGet(cacheKey);
  if (cached) appState.catalog = cached;
}

async function updateSyncIndicator() {
  const uid = appState.user?.usuario_id || '';
  const queue = uid ? await listSyncQueue(uid) : [];
  appState.pendingSyncCount = queue.length;
  const pill = document.getElementById('topbar-sync-pill');
  if (pill) {
    const online = navigator.onLine;
    pill.className = `sync-pill ${!online ? 'offline' : (queue.length > 0 ? 'pending' : '')}`;
    pill.innerHTML = `
      <span class="sync-dot"></span>
      <span>${online ? 'Online' : 'Offline'}${queue.length > 0 ? ` • ${queue.length} pend.` : ''}</span>
    `;
  }
  const badge = document.getElementById('sidebar-sync-badge');
  if (badge) {
    badge.textContent = queue.length > 0 ? String(queue.length) : '';
    badge.style.display = queue.length > 0 ? 'inline-flex' : 'none';
  }
}

function closeActiveOverlays() {
  closeActiveOmrScanner();
  closeActiveModal();
}

function navigate(routeId, params = {}) {
  closeActiveOverlays();
  const allowed = getRoutesForRole(appState.user.perfil);
  if (!allowed.some((r) => r.id === routeId)) {
    routeId = allowed[0].id;
  }
  appState.route = routeId;
  appState.routeParams = params;
  appState.mobileDrawerOpen = false;
  renderShell();
}

function handleForceLogout(reason) {
  closeActiveOverlays();
  clearSession();
  appState.user = null;
  appState.catalog = { escolas: [], turmas: [], materias: [], provas: [], status_turmas: [] };
  if (reason) showToast(reason, 'warning', 5000);
  renderShell();
}

async function requestLogout() {
  const uid = appState.user?.usuario_id || '';
  const othersPending = uid ? await countOtherUsersQueue(uid) : 0;

  openModal({
    title: 'Encerrar Sessão',
    bodyHtml: `
      ${appState.pendingSyncCount > 0 ? `
        <div class="alert-banner warning" style="margin-bottom:12px;">
          <span style="color:var(--warning-text);margin-top:1px;">${icon('alert-triangle', { size: 17 })}</span>
          <div>
            <strong style="color:var(--warning-text);">Existem ${appState.pendingSyncCount} correção(ões) na sua fila offline!</strong>
            <p style="margin:4px 0 0;font-size:12.5px;">Se você limpar seu cache local agora, essas correções não enviadas serão perdidas.</p>
          </div>
        </div>
      ` : ''}
      ${othersPending > 0 ? `
        <div class="alert-banner info" style="margin-bottom:12px;font-size:12.5px;">
          <span style="color:var(--accent);margin-top:1px;">${icon('info', { size: 16 })}</span>
          <span>Há ${othersPending} registro(s) offline de outro usuário neste aparelho (serão preservados isoladamente).</span>
        </div>
      ` : ''}
      <p style="margin-top:0;font-size:13.5px;color:var(--text-secondary);">
        Se este aparelho for compartilhado na escola, recomendamos limpar seu cache local ao sair para proteger os dados dos alunos (LGPD).
      </p>
      <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
        <input type="checkbox" id="logout-wipe-cache" ${appState.pendingSyncCount === 0 ? 'checked' : ''} />
        Limpar meu cache local de alunos e resultados ao sair
      </label>
    `,
    footerHtml: `
      <button class="btn" id="cancel-logout">Cancelar</button>
      <button class="btn btn-danger" id="confirm-logout">Sair</button>
    `,
    onMount: (root, close) => {
      root.querySelector('#cancel-logout').addEventListener('click', close);
      root.querySelector('#confirm-logout').addEventListener('click', async () => {
        const wipe = root.querySelector('#logout-wipe-cache').checked;
        if (wipe && uid) await clearOfflineDataForUser(uid);
        closeActiveOverlays();
        clearSession();
        appState.user = null;
        appState.catalog = { escolas: [], turmas: [], materias: [], provas: [], status_turmas: [] };
        renderShell();
      });
    }
  });
}

async function renderShell() {
  if (!appState.user) {
    renderLoginView(appRoot, {
      onLoginSuccess: async (user) => {
        appState.user = user;
        appState.route = 'dashboard';
        if (!user.forcar_troca_senha) {
          await refreshBootstrap();
          await updateSyncIndicator();
        }
        renderShell();
      }
    });
    return;
  }

  if (appState.user.forcar_troca_senha) {
    renderForcedPasswordChange(appRoot, {
      user: appState.user,
      onPasswordChanged: async (u) => {
        appState.user = u;
        await refreshBootstrap();
        renderShell();
      },
      onLogout: () => handleForceLogout()
    });
    return;
  }

  const routes = getRoutesForRole(appState.user.perfil);
  const bottomRoutes = getBottomNavRoutes(appState.user.perfil);
  const currentRouteObj = routes.find((r) => r.id === appState.route) || routes[0];
  appState.route = currentRouteObj.id;

  const escolaVinculada = appState.user.escola_id
    ? (appState.catalog.escolas || []).find((e) => e.escola_id === appState.user.escola_id)?.nome_escola
    : 'Rede Municipal';

  const initials = String(appState.user.nome || 'U')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  appRoot.innerHTML = `
    <div class="app-shell ${appState.sidebarCollapsed ? 'sidebar-collapsed' : ''} ${appState.mobileDrawerOpen ? 'mobile-drawer-open' : ''}" id="app-shell">
      <div class="sidebar-backdrop" id="sidebar-backdrop"></div>

      <aside class="sidebar" aria-label="Menu principal">
        <div class="sidebar-header">
          <div class="brand">
            <img src="./assets/icon.svg" alt="Zensus" />
            <div class="brand-text">
              <span class="brand-title">Zensus</span>
              <span class="brand-sub">${esc(escolaVinculada || 'Rede Municipal')}</span>
            </div>
          </div>
          <button class="btn btn-ghost btn-icon desktop-collapse-btn" id="btn-toggle-sidebar" title="Recolher/Expandir menu">
            ${icon(appState.sidebarCollapsed ? 'panel-right' : 'panel-left', { size: 17 })}
          </button>
        </div>

        <nav class="sidebar-nav">
          <div class="sidebar-section-label">Navegação</div>
          ${routes.map((r) => `
            <button class="nav-item ${r.id === appState.route ? 'active' : ''}" data-nav="${r.id}" title="${esc(r.label)}">
              <span class="nav-icon">${icon(r.icon, { size: 18 })}</span>
              <span class="nav-label">${esc(r.label)}</span>
              ${r.id === 'sync' ? `<span class="nav-badge" id="sidebar-sync-badge" style="display:${appState.pendingSyncCount > 0 ? 'inline-flex' : 'none'};">${appState.pendingSyncCount}</span>` : ''}
            </button>
          `).join('')}
        </nav>

        <div class="sidebar-footer">
          <div class="sidebar-user">
            <div class="avatar">${esc(initials)}</div>
            <div class="sidebar-user-meta">
              <div class="sidebar-user-name">${esc(appState.user.nome)}</div>
              <div class="sidebar-user-role">${esc(PERFIL_LABELS[appState.user.perfil] || appState.user.perfil)}</div>
            </div>
          </div>
          <button class="btn btn-sm" id="btn-logout-sidebar" style="width:100%;" title="Encerrar sessão">
            ${icon('logout', { size: 15 })}
            <span class="btn-logout-label">Sair</span>
          </button>
        </div>
      </aside>

      <div class="main-wrap">
        <header class="topbar">
          <div class="topbar-left">
            <button class="btn btn-ghost btn-icon mobile-menu-btn" id="btn-mobile-drawer" aria-label="Abrir menu">${icon('menu', { size: 19 })}</button>
            <h1 class="page-title">
              <span class="page-title-icon">${icon(currentRouteObj.icon, { size: 15 })}</span>
              <span>${esc(currentRouteObj.label)}</span>
            </h1>
          </div>
          <div class="topbar-right">
            <button class="sync-pill" id="topbar-sync-pill" title="Abrir fila offline e sincronização"></button>
            <button class="btn btn-ghost btn-icon" id="btn-toggle-theme" title="Alternar Modo Claro / Modo Escuro">
              ${icon(appState.theme === 'dark' ? 'sun' : 'moon', { size: 17 })}
            </button>
          </div>
        </header>

        <main class="main-content" id="view-slot"></main>
      </div>

      <nav class="bottom-nav" aria-label="Atalhos mobile">
        ${bottomRoutes.map((r) => `
          <button class="bottom-nav-btn ${r.id === appState.route ? 'active' : ''}" data-nav="${r.id}">
            <span class="b-icon">${icon(r.icon, { size: 19 })}</span>
            <span>${esc(r.short)}</span>
          </button>
        `).join('')}
      </nav>
    </div>
  `;

  await updateSyncIndicator();

  document.getElementById('btn-toggle-sidebar')?.addEventListener('click', () => {
    appState.sidebarCollapsed = !appState.sidebarCollapsed;
    localStorage.setItem('semed_sidebar_collapsed', appState.sidebarCollapsed ? '1' : '0');
    document.getElementById('app-shell')?.classList.toggle('sidebar-collapsed', appState.sidebarCollapsed);
    document.getElementById('btn-toggle-sidebar').innerHTML = icon(appState.sidebarCollapsed ? 'panel-right' : 'panel-left', { size: 17 });
  });

  document.getElementById('btn-mobile-drawer')?.addEventListener('click', () => {
    appState.mobileDrawerOpen = !appState.mobileDrawerOpen;
    document.getElementById('app-shell')?.classList.toggle('mobile-drawer-open', appState.mobileDrawerOpen);
  });

  document.getElementById('sidebar-backdrop')?.addEventListener('click', () => {
    appState.mobileDrawerOpen = false;
    document.getElementById('app-shell')?.classList.remove('mobile-drawer-open');
  });

  document.querySelectorAll('[data-nav]').forEach((b) => {
    b.addEventListener('click', () => navigate(b.dataset.nav));
  });

  document.getElementById('topbar-sync-pill')?.addEventListener('click', () => navigate('sync'));
  document.getElementById('btn-logout-sidebar')?.addEventListener('click', requestLogout);

  // Alterna tema sem remontar o shell, preservando preenchimentos em andamento
  document.getElementById('btn-toggle-theme')?.addEventListener('click', (ev) => {
    applyTheme(appState.theme === 'dark' ? 'light' : 'dark');
    ev.currentTarget.innerHTML = icon(appState.theme === 'dark' ? 'sun' : 'moon', { size: 17 });
  });

  const viewSlot = document.getElementById('view-slot');
  if (appState.route === 'dashboard') await renderDashboardView(viewSlot, ctx);
  else if (appState.route === 'correcao') await renderCorrecaoView(viewSlot, ctx, appState.routeParams);
  else if (appState.route === 'validacao') await renderValidacaoView(viewSlot, ctx, appState.routeParams);
  else if (appState.route === 'alunos') await renderAlunosView(viewSlot, ctx);
  else if (appState.route === 'cadastros') await renderCadastrosView(viewSlot, ctx);
  else if (appState.route === 'sync') await renderSyncView(viewSlot, ctx);
  else if (appState.route === 'auditoria') await renderAuditoriaView(viewSlot, ctx);
}

// ============================================================================
// Inicialização Global (Tratamento Global de Sessão + SW + Auto-Sync)
// ============================================================================

async function boot() {
  applyTheme(appState.theme);

  // Interceptador global: qualquer view que receba UNAUTHORIZED ou PASSWORD_CHANGE_REQUIRED reage imediatamente
  setAuthEventHandler((code, msg) => {
    if (code === 'UNAUTHORIZED' && appState.user) {
      handleForceLogout(msg || 'Sua sessão expirou. Faça login novamente (sua fila offline continua salva).');
    } else if (code === 'PASSWORD_CHANGE_REQUIRED' && appState.user) {
      closeActiveOverlays();
      appState.user.forcar_troca_senha = true;
      renderShell();
    }
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  window.addEventListener('online', async () => {
    await updateSyncIndicator();
    if (appState.user && !appState.user.forcar_troca_senha) {
      showToast('Conexão restabelecida! Verificando fila offline...', 'info');
      await runOfflineSyncBatch(ctx, { silent: false });
    }
  });

  window.addEventListener('offline', () => {
    updateSyncIndicator();
    showToast('Você está offline. As correções serão salvas na fila local.', 'warning');
  });

  const saved = getSavedSession();
  if (saved.token && saved.user) {
    appState.user = saved.user;
    if (!saved.user.forcar_troca_senha) {
      await refreshBootstrap();
      await updateSyncIndicator();
    }
  }
  await renderShell();
}

boot();
