/**
 * OpsDeck Mobile - Real SSH Server Management & Live Telemetry Engine
 */

// Application State
let appState = {
  currentTab: 'dashboard',
  isConnected: false,
  activeServer: null,
  savedServers: [],
  pollingInterval: 5,
  pollingTimer: null,
  procSegment: 'pm2',
  currentPath: null,
  serverMetrics: {
    hostname: '—',
    os: '—',
    ip: '—',
    uptime: '—',
    cpu: 0,
    cpuCores: 1,
    ram: 0,
    ramUsed: '0 M',
    ramTotal: '0 M',
    disk: 0,
    diskUsed: '0 G',
    diskTotal: '0 G',
    loadAvg: '0.00'
  },
  files: [],
  projects: [],
  pm2: [],
  pm2Status: 'idle',
  pm2Error: '',
  pm2JunkSize: 'Ready',
  pm2UseSudo: null,
  dockerContainers: [],
  dockerImages: [],
  filesLoaded: false,
  projectsLoaded: false,
  processesLoaded: false,
  lastDashboardFetch: 0,
  lastProcessesFetch: 0,
  recentActionsByServer: {},
  pinnedActionsByServer: {},
  moreFeature: null,
  tunnelSegment: 'saved',
  nginx: { installed: true, active: false, version: '', sites: [], layout: 'debian', sitesDir: '/etc/nginx/sites-available', enabledDir: '/etc/nginx/sites-enabled', loaded: false, error: '' },
  tunnelsSaved: [],
  tunnelsServer: [],
  tunnelPorts: [],
  tunnelsLoaded: false,
  users: [],
  usersActiveSessions: '',
  usersOsType: 'Linux',
  usersLoaded: false,
  gitTokens: [],
  gitServerInfo: '',
  aiKeys: [],
  theme: 'dark'
};

const THEME_STORAGE_KEY = 'ops_theme_v1';
const APP_THEMES = {
  dark:    { id: 'dark',    label: 'Full Dark', subtitle: 'Pitch Black' },
  default: { id: 'default', label: 'Midnight',  subtitle: 'Deep Slate' },
  light:   { id: 'light',   label: 'White',     subtitle: 'Clean Light' }
};
const RECENT_ACTIONS_STORAGE_KEY = 'ops_recent_actions_v1';
const POLLING_INTERVAL_STORAGE_KEY = 'ops_polling_interval_v1';
const GIT_TOKENS_STORAGE_KEY = 'ops_git_tokens_v1';
const AI_KEYS_STORAGE_KEY = 'ops_ai_keys_v1';
const TUNNELS_STORAGE_KEY = 'ops_tunnels_v1';
const CUSTOM_PROJECTS_STORAGE_KEY = 'ops_custom_projects_v1';
const MAX_RECENT_SHORTCUTS = 5;
const PINNED_ACTIONS_STORAGE_KEY = 'ops_pinned_shortcuts_v1';
const _runningShortcuts = new Set();
const _deployingPM2 = new Set();
const _revealedSecretIds = new Set();

// Default Preset Servers (Empty - no dummy credentials)
const defaultSavedServers = [];

// Environment / Tab Colors (Matching macOS ServerColor.swift)
const SERVER_COLORS = {
  slate:   { id: 'slate',   label: 'Slate (Default)',  short: 'Default',  tag: '',     hex: '#64748b' },
  red:     { id: 'red',     label: 'Red (Prod)',       short: 'Prod',     tag: 'PROD', hex: '#ef4444' },
  orange:  { id: 'orange',  label: 'Orange (Staging)', short: 'Staging',  tag: 'STAGE',hex: '#f97316' },
  amber:   { id: 'amber',   label: 'Amber (QA / UAT)', short: 'QA',       tag: 'QA',   hex: '#f59e0b' },
  emerald: { id: 'emerald', label: 'Emerald (Dev)',    short: 'Dev',      tag: 'DEV',  hex: '#10b981' },
  cyan:    { id: 'cyan',    label: 'Cyan (RnD)',       short: 'RnD',      tag: 'RND',  hex: '#06b6d4' },
  blue:    { id: 'blue',    label: 'Blue (Internal)',  short: 'Internal', tag: 'INT',  hex: '#3b82f6' },
  indigo:  { id: 'indigo',  label: 'Indigo (Database)',short: 'Database', tag: 'DB',   hex: '#6366f1' },
  purple:  { id: 'purple',  label: 'Purple (Compute)', short: 'Compute',  tag: 'AI',   hex: '#8b5cf6' },
  rose:    { id: 'rose',    label: 'Rose (Ops)',       short: 'Ops',      tag: 'OPS',  hex: '#f43f5e' }
};

function getColorObj(key) {
  return SERVER_COLORS[key] || SERVER_COLORS.slate;
}

// Initialize App
document.addEventListener('DOMContentLoaded', () => {
  loadThemePref();
  loadSavedServers();
  loadRecentActions();
  loadPinnedActions();
  loadPollingIntervalPref();
  loadMoreVaultsFromStorage();
  renderColorSwatches();
  renderSavedServersList();
  renderDisconnectedSavedList();
  updateMoreHubBadges();

  resetNewServerFormFields();
  switchLoginSegment('saved');
  updateSSHCommandPreview();
  const closeBtn = document.getElementById('btnCloseLogin');
  if (closeBtn) closeBtn.style.display = appState.isConnected ? 'flex' : 'none';
  checkPendingExternalBackup();
  initPullToRefresh();
  initModalSheetDrag();
  renderAppLockSettings();
  loadAiChatConfig();
});

window.__onExternalBackupReady = function() {
  checkPendingExternalBackup();
};

// Load / Save Persistent Storage
function loadSavedServers() {
  try {
    const raw = localStorage.getItem('ops_saved_servers');
    if (raw) {
      const parsed = JSON.parse(raw);
      // Filter out legacy dummy servers if any exist
      appState.savedServers = parsed.filter(s => s.id !== 'srv-1' && s.id !== 'srv-2' && s.id !== 'srv-3');
    } else {
      appState.savedServers = [];
    }
  } catch (e) {
    appState.savedServers = [];
  }
}

function saveServersToStorage() {
  try {
    localStorage.setItem('ops_saved_servers', JSON.stringify(appState.savedServers));
  } catch (e) {}
  renderDisconnectedSavedList();
}

function renderDisconnectedSavedList() {
  const section = document.getElementById('discoSavedSection');
  const container = document.getElementById('discoSavedList');
  if (!section || !container) return;

  const list = appState.savedServers || [];
  if (list.length === 0) {
    section.style.display = 'none';
    container.innerHTML = '';
    return;
  }

  section.style.display = 'block';
  container.innerHTML = list.slice(0, 6).map(s => {
    const sc = getColorObj(s.color);
    return `
      <button type="button" class="disco-saved-chip" onclick="connectSavedServer('${s.id}')" style="border-color: ${sc.hex}55;">
        <span class="color-dot" style="background:${sc.hex};"></span>
        <span>${escapeHtml(s.name || s.host)}</span>
      </button>
    `;
  }).join('');
}

// Login Screen UI Controllers
let _loginCloseTimer = null;

function openLoginScreen() {
  const modal = document.getElementById('loginScreen');
  if (modal) {
    if (_loginCloseTimer) {
      clearTimeout(_loginCloseTimer);
      _loginCloseTimer = null;
    }
    modal.classList.remove('closing');
    modal.style.display = 'flex';
  }
  switchLoginSegment('saved');
  renderColorSwatches();
  renderSavedServersList();
  updateSSHCommandPreview();
  hideLoginError();

  // Only show close button if there is an active connection
  const closeBtn = document.getElementById('btnCloseLogin');
  if (closeBtn) {
    closeBtn.style.display = appState.isConnected ? 'flex' : 'none';
  }
}

function closeLoginScreen() {
  const modal = document.getElementById('loginScreen');
  if (!modal || modal.style.display === 'none') return;
  modal.classList.add('closing');
  if (_loginCloseTimer) clearTimeout(_loginCloseTimer);
  _loginCloseTimer = setTimeout(() => {
    modal.style.display = 'none';
    modal.classList.remove('closing');
    _loginCloseTimer = null;
  }, 190);
}

function switchLoginSegment(seg) {
  const layout = document.querySelector('.login-body-layout');
  const btnSaved = document.getElementById('segSavedLogins');
  const btnForm = document.getElementById('segNewConnect');
  if (btnSaved) btnSaved.classList.toggle('active', seg === 'saved');
  if (btnForm) btnForm.classList.toggle('active', seg === 'form');
  
  if (layout) {
    if (seg === 'form') {
      layout.classList.add('show-form');
      animatePanelEnter(document.getElementById('colSSHForm'));
    } else {
      layout.classList.remove('show-form');
      animatePanelEnter(document.getElementById('colSavedLogins'));
      window._editingServerId = null;
      const editBanner = document.getElementById('formEditBanner');
      if (editBanner) editBanner.style.display = 'none';
      const segLabel = document.getElementById('segNewConnectLabel');
      if (segLabel) segLabel.innerText = 'New Connection';
    }
  }
}

function openNewConnectionForm() {
  window._editingServerId = null;
  const editBanner = document.getElementById('formEditBanner');
  if (editBanner) editBanner.style.display = 'none';
  const segLabel = document.getElementById('segNewConnectLabel');
  if (segLabel) segLabel.innerText = 'New Connection';
  resetNewServerFormFields();
  switchLoginSegment('form');
}

function applyServerToForm(server) {
  if (!server) return;
  const nameEl = document.getElementById('opsName');
  const hostEl = document.getElementById('opsHost');
  const portEl = document.getElementById('opsPort');
  const userEl = document.getElementById('opsUser');
  const passEl = document.getElementById('opsPassword');
  const keyTextEl = document.getElementById('opsKeyText');
  const keyPassEl = document.getElementById('opsKeyPassphrase');
  const sudoToggle = document.getElementById('opsSudoToggle');
  const sudoPassEl = document.getElementById('opsSudoPassword');
  const rememberEl = document.getElementById('opsRememberServer');

  if (nameEl) nameEl.value = server.name || '';
  if (hostEl) hostEl.value = server.host || '';
  if (portEl) portEl.value = server.port || 22;
  if (userEl) userEl.value = server.user || server.username || '';

  selectServerColor(server.color || 'slate');

  const authType = server.authType === 'key' ? 'key' : 'password';
  setOpsAuthMethod(authType);

  if (passEl) passEl.value = server.password || '';
  if (keyTextEl) keyTextEl.value = server.keyText || '';
  if (keyPassEl) keyPassEl.value = server.keyPassphrase || '';

  window._selectedPemFileName = server.keyFileName || (server.keyText ? 'key.pem' : null);
  updatePemFileStatus(window._selectedPemFileName || '');

  if (sudoToggle) sudoToggle.checked = !!server.useSudo;
  if (sudoPassEl) sudoPassEl.value = server.sudoPassword || '';
  toggleSudoPasswordInput();

  if (rememberEl) rememberEl.checked = true;
  updateSSHCommandPreview();
  hideLoginError();
}

function editSavedServer(id) {
  const target = (appState.savedServers || []).find(s => s.id === id);
  if (!target) return;
  applyServerToForm(target);
  window._editingServerId = target.id;
  const editBanner = document.getElementById('formEditBanner');
  const editNameEl = document.getElementById('formEditTargetName');
  if (editNameEl) editNameEl.innerText = target.name || target.host;
  if (editBanner) editBanner.style.display = 'flex';
  const segLabel = document.getElementById('segNewConnectLabel');
  if (segLabel) segLabel.innerText = 'Edit Connection';
  switchLoginSegment('form');
}

// Color Swatch Selection
function renderColorSwatches() {
  const container = document.getElementById('colorSwatchesContainer');
  if (!container) return;
  const current = (document.getElementById('opsServerColor')?.value || 'slate').toLowerCase();
  let html = '';
  Object.keys(SERVER_COLORS).forEach(k => {
    const sc = SERVER_COLORS[k];
    const isAct = (k === current);
    html += `
      <button type="button" class="swatch-btn ${isAct ? 'active' : ''}" data-color="${k}" onclick="selectServerColor('${k}')" title="${sc.label}">
        <span class="swatch-inner-circle" style="background: ${sc.hex};"></span>
      </button>
    `;
  });
  container.innerHTML = html;
}

function selectServerColor(colorKey) {
  const sc = getColorObj(colorKey);
  const input = document.getElementById('opsServerColor');
  if (input) input.value = sc.id;
  
  const dot = document.getElementById('activeColorDot');
  if (dot) dot.style.background = sc.hex;
  const nameEl = document.getElementById('activeColorName');
  if (nameEl) nameEl.innerText = sc.label;

  const buttons = document.querySelectorAll('.server-color-swatches .swatch-btn');
  buttons.forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-color') === sc.id);
  });
}

// Authentication Method Toggle
function setOpsAuthMethod(type) {
  const input = document.getElementById('opsAuthType');
  if (input) input.value = type;
  
  const btnPass = document.getElementById('authBtnPassword');
  const btnKey = document.getElementById('authBtnKey');
  if (btnPass) btnPass.classList.toggle('active', type === 'password');
  if (btnKey) btnKey.classList.toggle('active', type === 'key');

  const passGroup = document.getElementById('opsPasswordGroup');
  const keyGroup = document.getElementById('opsKeyGroup');
  if (passGroup) {
    const showPass = (type === 'password');
    const wasHidden = passGroup.style.display === 'none';
    passGroup.style.display = showPass ? 'block' : 'none';
    if (showPass && wasHidden) animatePanelEnter(passGroup);
  }
  if (keyGroup) {
    const showKey = (type === 'key');
    const wasHidden = keyGroup.style.display === 'none';
    keyGroup.style.display = showKey ? 'block' : 'none';
    if (showKey && wasHidden) animatePanelEnter(keyGroup);
  }

  updateSSHCommandPreview();
}

function toggleOpsAuthFields() {
  const type = document.getElementById('opsAuthType')?.value || 'password';
  setOpsAuthMethod(type);
}

function toggleSudoPasswordInput() {
  const isSudo = document.getElementById('opsSudoToggle')?.checked;
  const passGroup = document.getElementById('opsSudoPassGroup');
  if (passGroup) {
    const wasHidden = passGroup.style.display === 'none';
    passGroup.style.display = isSudo ? 'block' : 'none';
    if (isSudo && wasHidden) animatePanelEnter(passGroup);
  }
}

function togglePasswordVisibility(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  if (input.type === 'password') {
    input.type = 'text';
    btn.innerHTML = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>`;
  } else {
    input.type = 'password';
    btn.innerHTML = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
  }
}

// PEM Key File Handlers
function handlePemFileSelect(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  window._selectedPemFileName = file.name;
  updatePemFileStatus(file.name);

  const reader = new FileReader();
  reader.onload = function(e) {
    const content = e.target.result;
    const keyTextEl = document.getElementById('opsKeyText');
    if (keyTextEl) keyTextEl.value = content;
    updateSSHCommandPreview();
    showToast(`Loaded key: ${file.name}`);
  };
  reader.onerror = function() {
    showLoginError(`Failed to read key file: ${file.name}`);
  };
  reader.readAsText(file);
}

function handlePemTextInput(val) {
  if (val.trim()) {
    if (!window._selectedPemFileName) {
      updatePemFileStatus('Custom PEM Key');
    }
  } else {
    clearPemKey();
  }
  updateSSHCommandPreview();
}

function clearPemKey() {
  window._selectedPemFileName = null;
  const fileInput = document.getElementById('pemFileInput');
  if (fileInput) fileInput.value = '';
  const keyTextEl = document.getElementById('opsKeyText');
  if (keyTextEl) keyTextEl.value = '';
  updatePemFileStatus('');
  updateSSHCommandPreview();
}

function updatePemFileStatus(fileName) {
  const nameEl = document.getElementById('pemKeyFileName');
  const clearBtn = document.getElementById('btnClearKey');
  const dropzone = document.getElementById('pemKeyDropzone');
  if (fileName) {
    if (nameEl) nameEl.innerText = fileName;
    if (clearBtn) clearBtn.style.display = 'inline-flex';
    if (dropzone) dropzone.classList.add('has-key');
  } else {
    if (nameEl) nameEl.innerText = 'Select or paste a .pem key…';
    if (clearBtn) clearBtn.style.display = 'none';
    if (dropzone) dropzone.classList.remove('has-key');
  }
}

// Live SSH Command Preview
function updateSSHCommandPreview() {
  const host = (document.getElementById('opsHost')?.value || '').trim() || 'host';
  const port = (document.getElementById('opsPort')?.value || '').trim() || '22';
  const user = (document.getElementById('opsUser')?.value || '').trim() || 'user';
  const auth = document.getElementById('opsAuthType')?.value || 'password';
  const previewEl = document.getElementById('sshCmdPreview');
  if (!previewEl) return;

  if (auth === 'key') {
    const keyFileName = window._selectedPemFileName || 'key.pem';
    previewEl.innerText = `ssh -i ${keyFileName} -p ${port} ${user}@${host}`;
  } else {
    previewEl.innerText = `ssh -p ${port} ${user}@${host}`;
  }
}

function copySSHCommandPreview() {
  const previewEl = document.getElementById('sshCmdPreview');
  if (!previewEl) return;
  const btn = previewEl.closest('.ssh-command-preview-card')?.querySelector('.btn-copy-preview');
  copyTextToClipboard(previewEl.innerText, (ok) => {
    const status = document.getElementById('copyPreviewStatus');
    if (status) {
      status.innerText = ok ? '✓ Copied' : 'Failed';
      setTimeout(() => { status.innerText = ''; }, 2000);
    }
    if (ok && btn) pulseCopiedEl(btn);
  });
}

// Saved Servers Rendering & Management
function filterSavedServers(query) {
  const clearBtn = document.getElementById('btnClearSavedSearch');
  if (clearBtn) clearBtn.style.display = query && query.trim() ? 'inline-flex' : 'none';
  renderSavedServersList(query);
}

function clearSavedServerFilter() {
  const input = document.getElementById('savedServerFilter');
  if (input) {
    input.value = '';
    input.focus();
  }
  filterSavedServers('');
}

function renderSavedServersList(filter = '') {
  const container = document.getElementById('savedServersContainer');
  const countEl = document.getElementById('savedServersCount');
  const searchBox = document.getElementById('savedSearchBox');
  const clearBtn = document.getElementById('btnClearSavedSearch');
  const allServers = appState.savedServers || [];
  if (countEl) countEl.innerText = allServers.length;
  if (searchBox) searchBox.style.display = allServers.length > 0 ? 'block' : 'none';
  if (clearBtn) clearBtn.style.display = filter && filter.trim() ? 'inline-flex' : 'none';
  if (!container) return;

  let list = allServers;
  if (filter && filter.trim()) {
    const q = filter.trim().toLowerCase();
    list = list.filter(s =>
      (s.name && s.name.toLowerCase().includes(q)) ||
      (s.host && s.host.toLowerCase().includes(q)) ||
      (s.user && s.user.toLowerCase().includes(q))
    );
  }

  if (list.length === 0) {
    container.innerHTML = `
      <div class="saved-empty-state">
        <div class="saved-empty-icon">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9">
            <rect x="2" y="2" width="20" height="8" rx="2" ry="2"></rect>
            <rect x="2" y="14" width="20" height="8" rx="2" ry="2"></rect>
            <line x1="6" y1="6" x2="6.01" y2="6"></line>
            <line x1="6" y1="18" x2="6.01" y2="18"></line>
          </svg>
        </div>
        <div class="saved-empty-title">${filter ? 'No matching servers' : 'No Saved Servers Yet'}</div>
        <div class="saved-empty-desc">${filter ? 'No profiles match your search query.' : 'Create a new SSH connection or import a ServerCTL .vault / JSON backup.'}</div>
        ${filter ? `
          <div class="saved-empty-actions">
            <button type="button" class="btn btn-secondary btn-sm" onclick="clearSavedServerFilter()">Clear Search</button>
          </div>
        ` : `
          <div class="saved-empty-actions" style="gap: 8px; flex-wrap: wrap;">
            <button type="button" class="btn btn-primary btn-sm" onclick="openNewConnectionForm()">+ New Connection</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="triggerImportServers()">Import .vault / .json</button>
          </div>
        `}
      </div>
    `;
    return;
  }

  let html = '';
  list.forEach((s, idx) => {
    const isActive = appState.isConnected && appState.activeServer && appState.activeServer.id === s.id;
    const isConnecting = window._connecting && window._connectingServerId === s.id;
    const sc = getColorObj(s.color);
    const accentColor = sc.id !== 'slate' ? sc.hex : 'var(--accent-cyan)';
    const delayMs = Math.min(idx * 28, 220);

    // Auth icon
    let iconSvg = '';
    if (s.useSudo) {
      iconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`;
    } else if (s.authType === 'key') {
      iconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2l-2 2m-2-2l2 2m-8 6a6 6 0 1 0 8.49 8.49L21.49 14l-2.83-2.83-2.83 2.83-1.41-1.41 1.41-1.42-2.12-2.12z"/></svg>`;
    } else {
      iconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="7" rx="1.5"/><rect x="2" y="14" width="20" height="7" rx="1.5"/><line x1="6" y1="6.5" x2="6.01" y2="6.5"/><line x1="6" y1="17.5" x2="6.01" y2="17.5"/></svg>`;
    }

    const envBadgeHtml = sc.tag ? `
      <span class="server-badge-env" style="background: ${sc.hex}22; color: ${sc.hex}; border: 1px solid ${sc.hex}44;">
        ${sc.tag}
      </span>
    ` : '';

    const sudoBadgeHtml = s.useSudo ? `<span class="server-badge-sudo">SUDO</span>` : '';

    const portSuffix = (s.port && Number(s.port) !== 22) ? `:${s.port}` : '';
    const endpointLabel = `${escapeHtml(s.user || 'root')}@${escapeHtml(s.host || '')}${portSuffix}`;
    const authLabel = s.authType === 'key' ? 'PEM Key' : 'Password';

    const statusHtml = isConnecting
      ? `<span class="saved-connecting-pill"><span class="spinner" style="width:11px;height:11px;"></span>Connecting</span>`
      : (isActive ? `<span class="saved-active-pill"><span class="saved-active-dot"></span>Connected</span>` : '');

    html += `
      <div class="saved-server-item ${isActive ? 'active' : ''} ${isConnecting ? 'connecting' : ''}" style="--server-accent: ${sc.hex}; animation-delay: ${delayMs}ms;" onclick="connectSavedServer('${s.id}')">
        <div class="saved-server-main">
          <div class="saved-server-icon-badge" style="color: ${accentColor}; border-color: ${accentColor}33; background: ${accentColor}14;">
            ${iconSvg}
          </div>
          <div class="saved-server-details">
            <div class="saved-server-title-row">
              <span class="item-server-name">${escapeHtml(s.name || s.host)}</span>
              ${envBadgeHtml}
              ${sudoBadgeHtml}
            </div>
            <div class="saved-server-meta-row">
              <span class="item-server-host">${endpointLabel}</span>
              <span class="item-auth-chip">&middot; ${authLabel}</span>
            </div>
          </div>
        </div>
        <div class="saved-server-actions" onclick="event.stopPropagation()">
          ${statusHtml}
          <button type="button" class="btn-server-action" onclick="editSavedServer('${s.id}')" title="Edit server">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
            </svg>
          </button>
          <button type="button" class="btn-delete-server" onclick="deleteSavedServer('${s.id}')" title="Remove server">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="3 6 5 6 21 6"></polyline>
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
            </svg>
          </button>
          ${!isActive && !isConnecting ? `
            <span class="server-connect-chevron" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
            </span>
          ` : ''}
        </div>
      </div>
    `;
  });
  container.innerHTML = html;
}

function resetNewServerFormFields() {
  const form = document.getElementById('opsConnectForm');
  if (form) form.reset();
  const portEl = document.getElementById('opsPort');
  if (portEl) portEl.value = 22;
  const nameEl = document.getElementById('opsName');
  if (nameEl) nameEl.value = '';
  const hostEl = document.getElementById('opsHost');
  if (hostEl) hostEl.value = '';
  const userEl = document.getElementById('opsUser');
  if (userEl) userEl.value = '';
  const passEl = document.getElementById('opsPassword');
  if (passEl) passEl.value = '';
  if (document.getElementById('opsKeyText')) document.getElementById('opsKeyText').value = '';
  if (document.getElementById('opsKeyPassphrase')) document.getElementById('opsKeyPassphrase').value = '';
  if (document.getElementById('opsSudoPassword')) document.getElementById('opsSudoPassword').value = '';
  const sudoToggle = document.getElementById('opsSudoToggle');
  if (sudoToggle) sudoToggle.checked = false;

  selectServerColor('slate');
  setOpsAuthMethod('password');
  clearPemKey();
  toggleSudoPasswordInput();
  updateSSHCommandPreview();
  hideLoginError();
}

function prepareNewServerForm() {
  openNewConnectionForm();
}

function deleteSavedServer(id) {
  const target = appState.savedServers.find(s => s.id === id);
  const label = target ? (target.name || target.host) : 'this server';
  showConfirmModal({
    title: 'Remove Saved Server',
    message: `Remove "${label}" from your saved server list?`,
    confirmText: 'Remove',
    danger: true,
    onConfirm: () => {
      appState.savedServers = appState.savedServers.filter(s => s.id !== id);
      saveServersToStorage();
      renderSavedServersList();
      showToast('Server removed', 'info');
    }
  });
}

// Export & Import Servers JSON
function exportServersToJson() {
  if (!appState.savedServers || appState.savedServers.length === 0) {
    showToast('No saved servers to export');
    return;
  }
  const clean = appState.savedServers.map(s => ({
    name: s.name,
    host: s.host,
    port: s.port,
    username: s.user,
    authMethod: s.authType === 'key' ? 'pemKey' : 'password',
    color: s.color || 'slate',
    useSudo: !!s.useSudo,
    keyText: s.keyText || '',
    keyFileName: s.keyFileName || ''
  }));
  const jsonStr = JSON.stringify(clean, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `opsdeck-servers-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`Exported ${clean.length} servers`);
}

let _pendingVaultContext = null;
let _pendingBackupImport = null;

function triggerImportServers() {
  const input = document.getElementById('importServersJsonInput');
  if (input) {
    input.value = '';
    input.click();
  }
}

function handleImportServersJson(event) {
  handleImportBackupFile(event);
}

function handleImportBackupFile(event) {
  const input = event.target;
  const file = input && input.files && input.files[0];
  if (!file) return;

  const fileName = file.name || 'ServerCTL_Backup.vault';
  const reader = new FileReader();
  reader.onload = function(e) {
    if (input) input.value = '';
    try {
      const base64 = arrayBufferToBase64(e.target.result);
      processBackupBase64(base64, fileName, '');
    } catch (err) {
      reportBackupImportError('Failed to read backup file: ' + (err.message || err));
    }
  };
  reader.onerror = function() {
    if (input) input.value = '';
    reportBackupImportError('Unable to read the selected file.');
  };
  reader.readAsArrayBuffer(file);
}

function checkPendingExternalBackup() {
  if (!window.AndroidBackup || typeof window.AndroidBackup.consumePendingExternalBackup !== 'function') {
    return;
  }
  try {
    const raw = window.AndroidBackup.consumePendingExternalBackup();
    const res = JSON.parse(raw || '{}');
    if (res && res.hasPending && res.base64) {
      processBackupBase64(res.base64, res.fileName || 'ServerCTL_Backup.vault', '');
    }
  } catch (e) {
    reportBackupImportError('Failed to open backup file: ' + (e.message || e));
  }
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function processBackupBase64(base64, fileName, password) {
  let parsed = null;
  if (window.AndroidBackup && typeof window.AndroidBackup.parseBackupBase64 === 'function') {
    try {
      const raw = window.AndroidBackup.parseBackupBase64(base64, password || '');
      parsed = JSON.parse(raw);
    } catch (e) {
      reportBackupImportError('Failed to parse backup response: ' + (e.message || e));
      return;
    }
  } else {
    parsed = await parseBackupInBrowserFallback(base64, password || '');
  }

  if (!parsed) {
    reportBackupImportError('Unable to inspect backup file.');
    return;
  }

  if (!parsed.success) {
    if (parsed.errorCode === 'PASSWORD_REQUIRED' || parsed.errorCode === 'WRONG_PASSWORD') {
      openVaultPasswordModal(base64, fileName, parsed.errorCode === 'WRONG_PASSWORD' ? parsed.error : '');
      return;
    }
    reportBackupImportError(parsed.error || 'Unsupported backup file.');
    return;
  }

  const servers = Array.isArray(parsed.servers) ? parsed.servers : [];
  if (servers.length === 0) {
    reportBackupImportError('This backup contains no saved servers to import.');
    return;
  }

  openBackupImportPreviewModal(parsed, fileName);
}

async function parseBackupInBrowserFallback(base64, password) {
  try {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);

    const header = String.fromCharCode.apply(null, bytes.subarray(0, 9));
    if (header === 'STTVAULT2') {
      if (!window.crypto || !window.crypto.subtle) {
        return { success: false, errorCode: 'UNSUPPORTED_FORMAT', error: 'Vault decryption requires the Android app or a secure browser context.' };
      }
      if (bytes.length < 54) {
        return { success: false, errorCode: 'PAYLOAD_TOO_SHORT', error: 'Backup file is incomplete or truncated.' };
      }
      const salt = bytes.subarray(9, 25);
      const nonce = bytes.subarray(25, 37);
      const cipher = bytes.subarray(37);
      const secretStr = (password && password.trim()) ? password.trim() : 'serverctl_opsdeck_secure_vault_v2_bundle';
      const ikm = await window.crypto.subtle.importKey('raw', new TextEncoder().encode(secretStr), 'HKDF', false, ['deriveKey']);
      const aesKey = await window.crypto.subtle.deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt, info: new Uint8Array(0) },
        ikm,
        { name: 'AES-GCM', length: 256 },
        false,
        ['decrypt']
      );
      try {
        const plainBuf = await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aesKey, cipher);
        const payload = JSON.parse(new TextDecoder().decode(plainBuf));
        return normalizeBrowserPayload(payload);
      } catch (_) {
        return (password && password.trim())
          ? { success: false, errorCode: 'WRONG_PASSWORD', error: 'Incorrect vault password or corrupted backup file.' }
          : { success: false, errorCode: 'PASSWORD_REQUIRED', error: 'This backup vault is password-protected.' };
      }
    }

    const text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '').trim();
    const json = JSON.parse(text);
    if (Array.isArray(json)) {
      return {
        success: true,
        format: 'json_array',
        summary: { deviceName: 'JSON Export', serverCount: json.length, pemKeyCount: 0 },
        servers: json.map(normalizeBrowserFlatServer).filter(Boolean)
      };
    }
    if (json && Array.isArray(json.servers)) {
      return normalizeBrowserPayload(json);
    }
    return { success: false, errorCode: 'UNSUPPORTED_FORMAT', error: 'Unsupported JSON format.' };
  } catch (e) {
    return { success: false, errorCode: 'PARSE_ERROR', error: e.message || 'Failed to parse backup file.' };
  }
}

function normalizeBrowserFlatServer(item) {
  if (!item || !item.host || !(item.username || item.user)) return null;
  const authType = (item.authMethod === 'pemKey' || item.authType === 'key') ? 'key' : 'password';
  return {
    name: (item.name || item.host).trim(),
    host: item.host.trim(),
    port: parseInt(item.port, 10) || 22,
    user: (item.username || item.user).trim(),
    color: (item.color || 'slate').toLowerCase(),
    authType,
    password: item.password || '',
    keyPassphrase: item.keyPassphrase || '',
    keyText: item.keyText || '',
    keyFileName: item.keyFileName || '',
    useSudo: !!item.useSudo,
    sudoPassword: item.sudoPassword || ''
  };
}

function normalizeBrowserPayload(payload) {
  const pemByName = {};
  const pemByPath = {};
  (payload.pemFiles || []).forEach(p => {
    if (p && p.content) {
      if (p.filename) pemByName[p.filename] = p.content;
      if (p.originalPath) pemByPath[p.originalPath] = p.content;
    }
  });
  const keychain = payload.keychainItems || {};
  const servers = (payload.servers || []).map(entry => {
    const srv = entry.server || entry;
    if (!srv.host || !(srv.username || srv.user)) return null;
    const user = (srv.username || srv.user).trim();
    const host = srv.host.trim();
    const portStr = String(srv.port || '22').trim() || '22';
    const isKey = srv.authMethod === 'pemKey' || srv.authType === 'key';
    const acc = `${user}@${host}:${portStr}`;
    const sshPass = entry.sshPassword || keychain[acc] || '';
    const sudoPass = entry.sudoPassword || keychain[`sudo:${acc}`] || '';
    const keyPath = srv.keyPath || '';
    const fname = entry.pemKeyFilename || (keyPath ? keyPath.split(/[/\\]/).pop() : '');
    const pemContent = entry.pemKeyContent || pemByPath[keyPath] || pemByName[fname] || '';
    return {
      name: (srv.name || host).trim(),
      host,
      port: parseInt(portStr, 10) || 22,
      user,
      color: (srv.color || 'slate').toLowerCase(),
      authType: isKey ? 'key' : 'password',
      password: isKey ? '' : sshPass,
      keyPassphrase: isKey ? sshPass : '',
      keyText: isKey ? pemContent : '',
      keyFileName: isKey ? fname : '',
      useSudo: !!srv.useSudo,
      sudoPassword: sudoPass
    };
  }).filter(Boolean);
  return {
    success: true,
    format: 'vault',
    summary: {
      deviceName: payload.deviceName || 'Mac',
      createdAt: payload.createdAt || '',
      serverCount: servers.length,
      pemKeyCount: (payload.pemFiles || []).length
    },
    servers
  };
}

function reportBackupImportError(message) {
  const loginModal = document.getElementById('loginScreen');
  if (loginModal && loginModal.style.display === 'flex') {
    showLoginError(message);
  }
  showToast(message, 'error');
}

function openVaultPasswordModal(base64, fileName, errorMsg) {
  _pendingVaultContext = { base64, fileName };
  const errHtml = errorMsg
    ? `<div class="vault-error-box">${escapeHtml(errorMsg)}</div>`
    : '';
  openModal('Unlock Encrypted Vault', `
    <form onsubmit="submitVaultPasswordUnlock(event)">
      <div class="vault-summary-banner">
        <div class="vault-summary-title">
          <span>${escapeHtml(fileName || 'ServerCTL Backup')}</span>
          <span class="vault-badge vault-badge-key">Encrypted</span>
        </div>
        <div class="vault-summary-meta">This backup is protected with a password from your Mac app.</div>
      </div>
      ${errHtml}
      <div class="form-group">
        <label>Vault Password</label>
        <div class="input-with-action">
          <input type="password" class="form-input" id="vaultPasswordInput" placeholder="Enter backup password" autofocus required>
          <button type="button" class="btn-toggle-eye" onclick="togglePasswordVisibility('vaultPasswordInput', this)" title="Show / Hide Password">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
              <circle cx="12" cy="12" r="3"></circle>
            </svg>
          </button>
        </div>
      </div>
      <div class="confirm-dialog-actions">
        <button type="button" class="btn btn-secondary" onclick="cancelVaultImport()">Cancel</button>
        <button type="submit" class="btn btn-primary">Unlock &amp; Preview</button>
      </div>
    </form>
  `);
  setTimeout(() => {
    const el = document.getElementById('vaultPasswordInput');
    if (el) el.focus();
  }, 80);
}

function submitVaultPasswordUnlock(e) {
  e.preventDefault();
  if (!_pendingVaultContext) return;
  const pwd = document.getElementById('vaultPasswordInput')?.value || '';
  if (!pwd.trim()) return;
  const { base64, fileName } = _pendingVaultContext;
  processBackupBase64(base64, fileName, pwd);
}

function cancelVaultImport() {
  _pendingVaultContext = null;
  _pendingBackupImport = null;
  closeModal();
}

function formatBackupDateLabel(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function openBackupImportPreviewModal(parsed, fileName) {
  _pendingVaultContext = null;
  _pendingBackupImport = parsed;
  const servers = parsed.servers || [];
  const summary = parsed.summary || {};
  const deviceLabel = summary.deviceName || 'Mac Backup';
  const dateLabel = formatBackupDateLabel(summary.createdAt);
  const pemCount = summary.pemKeyCount || servers.filter(s => s.authType === 'key' && s.keyText).length;

  const metaParts = [deviceLabel];
  if (dateLabel) metaParts.push(dateLabel);
  metaParts.push(`${servers.length} server${servers.length === 1 ? '' : 's'}`);
  if (pemCount > 0) metaParts.push(`${pemCount} PEM key${pemCount === 1 ? '' : 's'}`);

  const listHtml = servers.map(s => {
    const sc = getColorObj(s.color);
    const authBadge = s.authType === 'key'
      ? `<span class="vault-badge vault-badge-key">${s.keyText ? 'PEM Key' : 'Key'}</span>`
      : `<span class="vault-badge">${s.password ? 'Password' : 'SSH'}</span>`;
    const sudoBadge = s.useSudo ? `<span class="vault-badge vault-badge-sudo">Sudo</span>` : '';
    return `
      <div class="vault-preview-row">
        <div class="vault-preview-main">
          <span class="color-dot" style="background:${sc.hex};"></span>
          <div class="vault-preview-text">
            <div class="vault-preview-name">${escapeHtml(s.name || s.host)}</div>
            <div class="vault-preview-host">${escapeHtml(s.user)}@${escapeHtml(s.host)}:${Number(s.port) || 22}</div>
          </div>
        </div>
        <div class="vault-preview-badges">
          ${authBadge}
          ${sudoBadge}
        </div>
      </div>
    `;
  }).join('');

  const hasExisting = (appState.savedServers || []).length > 0;
  const modeHtml = hasExisting ? `
    <div class="vault-mode-row">
      <label class="vault-mode-option">
        <input type="radio" name="vaultImportMode" value="merge" checked>
        <span>Merge &amp; update (${appState.savedServers.length} existing)</span>
      </label>
      <label class="vault-mode-option">
        <input type="radio" name="vaultImportMode" value="replace">
        <span>Replace existing list</span>
      </label>
    </div>
  ` : '';

  openModal('Import ServerCTL Backup', `
    <div class="vault-summary-banner">
      <div class="vault-summary-title">
        <span>${escapeHtml(fileName || 'Backup Ready')}</span>
        <span class="vault-badge vault-badge-key">${servers.length} Server${servers.length === 1 ? '' : 's'}</span>
      </div>
      <div class="vault-summary-meta">${escapeHtml(metaParts.join(' · '))}</div>
    </div>
    <div class="vault-preview-list">${listHtml}</div>
    ${modeHtml}
    <div class="confirm-dialog-actions">
      <button type="button" class="btn btn-secondary" onclick="cancelVaultImport()">Cancel</button>
      <button type="button" class="btn btn-primary" onclick="confirmBackupImport()">Import ${servers.length} Server${servers.length === 1 ? '' : 's'}</button>
    </div>
  `);
}

function confirmBackupImport() {
  if (!_pendingBackupImport || !Array.isArray(_pendingBackupImport.servers)) {
    closeModal();
    return;
  }

  const modeEl = document.querySelector('input[name="vaultImportMode"]:checked');
  const replaceAll = modeEl && modeEl.value === 'replace';
  const incoming = _pendingBackupImport.servers;
  _pendingBackupImport = null;

  if (replaceAll) {
    appState.savedServers = [];
  }

  let importedCount = 0;
  incoming.forEach(item => {
    const host = (item.host || '').trim();
    const user = (item.user || item.username || '').trim();
    if (!host || !user) return;
    const port = parseInt(item.port, 10) || 22;
    const authType = (item.authType === 'key' || item.authMethod === 'pemKey') ? 'key' : 'password';

    const existingIdx = appState.savedServers.findIndex(
      s => s.host === host && s.user === user && (parseInt(s.port, 10) || 22) === port
    );
    const existing = existingIdx >= 0 ? appState.savedServers[existingIdx] : null;

    const serverObj = {
      id: existing ? existing.id : ('srv-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4)),
      name: item.name || host,
      host,
      port,
      user,
      color: item.color || 'slate',
      authType,
      password: item.password || (existing ? existing.password : ''),
      keyPassphrase: item.keyPassphrase || (existing ? existing.keyPassphrase : ''),
      keyText: item.keyText || (existing ? existing.keyText : ''),
      keyFileName: item.keyFileName || (existing ? existing.keyFileName : ''),
      useSudo: !!item.useSudo,
      sudoPassword: item.sudoPassword || (existing ? existing.sudoPassword : '')
    };

    if (existingIdx >= 0) {
      appState.savedServers[existingIdx] = serverObj;
    } else {
      appState.savedServers.push(serverObj);
    }
    importedCount++;
  });

  saveServersToStorage();
  renderSavedServersList();
  hideLoginError();

  if (appState.savedServers.length > 0 && !(document.getElementById('opsHost')?.value || '').trim()) {
    applyServerToForm(appState.savedServers[0]);
  }

  closeModal();
  if (!appState.isConnected) {
    openLoginScreen();
    switchLoginSegment('saved');
  } else {
    const loginModal = document.getElementById('loginScreen');
    if (loginModal && loginModal.style.display === 'flex') {
      switchLoginSegment('saved');
    }
  }
  showToast(`Imported ${importedCount} server${importedCount === 1 ? '' : 's'} from backup`, 'success');
}

// Error Banner UI & Copy Error Action
function showLoginError(msg) {
  const banner = document.getElementById('loginErrorBanner');
  const textEl = document.getElementById('loginErrorText');
  if (!banner || !textEl) return;
  textEl.innerText = msg;
  banner.style.display = 'none';
  void banner.offsetWidth;
  banner.style.display = 'flex';
  banner.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function hideLoginError() {
  const banner = document.getElementById('loginErrorBanner');
  if (banner) banner.style.display = 'none';
}

function copyLoginError() {
  const textEl = document.getElementById('loginErrorText');
  const btnText = document.getElementById('btnCopyLoginErrorText');
  if (!textEl) return;
  const err = textEl.innerText;
  copyTextToClipboard(err, (ok) => {
    if (btnText) {
      const orig = btnText.innerText;
      btnText.innerText = ok ? '✓ Copied!' : 'Failed';
      setTimeout(() => { btnText.innerText = orig; }, 2000);
    }
  });
}

function copyTextToClipboard(text, cb) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => cb && cb(true)).catch(() => fallbackCopy(text, cb));
  } else {
    fallbackCopy(text, cb);
  }
}

function fallbackCopy(text, cb) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if (cb) cb(ok);
  } catch (e) {
    if (cb) cb(false);
  }
}

// Native Async SSH Bridge
window.__nativeSSHCallbacks = {};
window.__onNativeSSHResult = function(reqId, jsonPayload) {
  const cb = window.__nativeSSHCallbacks[reqId];
  if (cb) {
    delete window.__nativeSSHCallbacks[reqId];
    cb(jsonPayload);
  }
};

function callNativeSSHAsync(method, args) {
  return new Promise((resolve, reject) => {
    if (!window.AndroidSSH) {
      reject(new Error('Native Android SSH Bridge is only available inside the Android APK.'));
      return;
    }
    const asyncMethod = method + 'Async';
    if (typeof window.AndroidSSH[asyncMethod] === 'function') {
      const reqId = 'ssh_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
      window.__nativeSSHCallbacks[reqId] = (raw) => {
        try {
          resolve(JSON.parse(raw));
        } catch (e) {
          reject(e);
        }
      };
      try {
        window.AndroidSSH[asyncMethod](reqId, ...args);
      } catch (e) {
        delete window.__nativeSSHCallbacks[reqId];
        reject(e);
      }
    } else {
      try {
        const raw = window.AndroidSSH[method](...args);
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(e);
      }
    }
  });
}

function shellSingleQuote(str) {
  return "'" + String(str).replace(/'/g, "'\\''") + "'";
}

function buildRemotePathSetup(targetBin = 'pm2') {
  return `[ -n "\${ZSH_VERSION:-}" ] && setopt NULL_GLOB 2>/dev/null; ` +
    `export PATH="$HOME/.volta/bin:$HOME/.local/share/pnpm:$HOME/.yarn/bin:$HOME/.npm-global/bin:$HOME/.local/bin:/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/local/sbin:/Applications/Docker.app/Contents/Resources/bin:$PATH"; ` +
    `if ! command -v ${targetBin} >/dev/null 2>&1; then ` +
    `for d in "$HOME/.nvm/versions/node"/*/bin "$HOME/.fnm/node-versions"/*/installation/bin "$HOME/.local/share/fnm/node-versions"/*/installation/bin "$HOME/.asdf/shims" "$HOME/.nodenv/shims" /usr/local/n/versions/node/*/bin; do ` +
    `[ -x "$d/${targetBin}" ] && PATH="$d:$PATH"; ` +
    `done; export PATH; fi; ` +
    `if ! command -v ${targetBin} >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1; fi; ` +
    (targetBin === 'pm2'
      ? `if ! command -v pm2 >/dev/null 2>&1 && command -v npm >/dev/null 2>&1; then NPM_BIN="$(npm prefix -g 2>/dev/null)/bin"; [ -x "$NPM_BIN/pm2" ] && PATH="$NPM_BIN:$PATH"; export PATH; fi; `
      : '');
}

function extractJsonArray(text) {
  if (!text) return null;
  const cleaned = text.replace(/\x1b\[[0-9;]*m/g, '').trim();
  if (!cleaned) return null;
  try {
    const direct = JSON.parse(cleaned);
    if (Array.isArray(direct)) return direct;
  } catch (_) {}
  const lines = cleaned.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if ((line.startsWith('[{') || line === '[]') && line.endsWith(']')) {
      try {
        const parsed = JSON.parse(line);
        if (Array.isArray(parsed)) return parsed;
      } catch (_) {}
    }
  }
  const match = cleaned.match(/\[\s*(?:\{[\s\S]*\})?\s*\]/);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]);
      if (Array.isArray(parsed)) return parsed;
    } catch (_) {}
  }
  return null;
}

// SSH Execution Helper
async function runSSHCommand(cmd, options = {}) {
  if (!appState.isConnected && !window._connecting) {
    return { success: false, stdout: '', stderr: 'Not connected', exitCode: 1 };
  }

  let finalCmd = cmd;
  const useSudo = !options.skipSudo && appState.activeServer && appState.activeServer.useSudo && appState.activeServer.user !== 'root';
  if (useSudo) {
    const sudoPass = appState.activeServer.sudoPassword ||
      (appState.activeServer.authType !== 'key' ? appState.activeServer.password : '');
    if (sudoPass) {
      finalCmd = `printf '%s\\n' ${shellSingleQuote(sudoPass)} | sudo -S -p '' sh -c ${shellSingleQuote(cmd)}`;
    } else {
      finalCmd = `sudo -n sh -c ${shellSingleQuote(cmd)}`;
    }
  }

  if (window.AndroidSSH) {
    try {
      const timeoutMs = Number(options.timeoutMs);
      if (Number.isFinite(timeoutMs) && timeoutMs > 0 && typeof window.AndroidSSH.execCommandWithTimeoutAsync === 'function') {
        return await callNativeSSHAsync('execCommandWithTimeout', [finalCmd, Math.round(timeoutMs)]);
      }
      return await callNativeSSHAsync('execCommand', [finalCmd]);
    } catch (e) {
      return { success: false, stdout: '', stderr: e.message || String(e), exitCode: 1 };
    }
  }
  return { success: false, stdout: '', stderr: 'AndroidSSH bridge not available', exitCode: 1 };
}

function stripAnsiCodes(str) {
  return String(str || '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
}

async function runPM2Command(subCmd, options = {}) {
  const fullCmd = `${buildRemotePathSetup('pm2')}if ! command -v pm2 >/dev/null 2>&1; then echo "__PM2_NOT_FOUND__"; exit 127; fi; ${subCmd}`;
  const sudoEnabled = !!(appState.activeServer && appState.activeServer.useSudo && appState.activeServer.user !== 'root');

  if (!sudoEnabled) {
    return await runSSHCommand(fullCmd);
  }
  if (typeof options.forceSudo === 'boolean') {
    return await runSSHCommand(fullCmd, { skipSudo: !options.forceSudo });
  }
  if (appState.pm2UseSudo === true) {
    return await runSSHCommand(fullCmd, { skipSudo: false });
  }
  if (appState.pm2UseSudo === false) {
    return await runSSHCommand(fullCmd, { skipSudo: true });
  }

  // Auto-detect whether PM2 runs under the SSH login user or root when sudo mode is active
  const userRes = await runSSHCommand(fullCmd, { skipSudo: true });
  const userOut = (userRes.stdout || '') + '\n' + (userRes.stderr || '');
  const userNotFound = userOut.includes('__PM2_NOT_FOUND__') || userRes.exitCode === 127;
  const userArr = extractJsonArray(userRes.stdout || '');
  const userEmptyJlist = userArr !== null && userArr.length === 0;

  if (!userNotFound && !userEmptyJlist && userRes.exitCode === 0) {
    appState.pm2UseSudo = false;
    return userRes;
  }

  const sudoRes = await runSSHCommand(fullCmd, { skipSudo: false });
  const sudoOut = (sudoRes.stdout || '') + '\n' + (sudoRes.stderr || '');
  const sudoNotFound = sudoOut.includes('__PM2_NOT_FOUND__') || sudoRes.exitCode === 127;
  const sudoArr = extractJsonArray(sudoRes.stdout || '');
  const sudoHasList = sudoArr !== null && sudoArr.length > 0;

  if (!sudoNotFound && sudoRes.exitCode === 0 && (sudoArr === null || sudoHasList || userNotFound)) {
    appState.pm2UseSudo = true;
    return sudoRes;
  }

  if (!userNotFound && !userEmptyJlist) {
    appState.pm2UseSudo = false;
  }
  return userRes;
}

// Connect Action (direct connect for saved servers without opening form)
function connectSavedServer(id) {
  const s = appState.savedServers.find(x => x.id === id);
  if (s) {
    executeConnection(s);
  }
}

function handleOpsConnectSubmit(e) {
  e.preventDefault();
  hideLoginError();

  const name = document.getElementById('opsName').value.trim();
  const host = document.getElementById('opsHost').value.trim();
  const port = parseInt(document.getElementById('opsPort').value, 10) || 22;
  const user = document.getElementById('opsUser').value.trim();
  const color = document.getElementById('opsServerColor')?.value || 'slate';
  const authType = document.getElementById('opsAuthType')?.value || 'password';
  const password = document.getElementById('opsPassword').value;
  const keyEl = document.getElementById('opsKeyText');
  const keyText = keyEl ? keyEl.value : '';
  const keyPassphrase = document.getElementById('opsKeyPassphrase')?.value || '';
  const keyFileName = window._selectedPemFileName || (keyText ? 'key.pem' : '');
  const useSudo = document.getElementById('opsSudoToggle').checked;
  const sudoPassword = document.getElementById('opsSudoPassword').value;
  const remember = document.getElementById('opsRememberServer')?.checked ?? true;

  if (!host || !user) {
    showLoginError('Host and Username are required');
    return;
  }

  if (authType === 'key' && !keyText.trim()) {
    showLoginError('Please select a .pem/.key file or paste your private key');
    return;
  }

  let profile = {
    id: 'srv-' + Date.now(),
    name: name || host,
    host,
    port,
    user,
    color,
    authType,
    password,
    keyText,
    keyPassphrase,
    keyFileName,
    useSudo,
    sudoPassword
  };

  if (remember) {
    let existing = window._editingServerId
      ? appState.savedServers.find(s => s.id === window._editingServerId)
      : null;
    if (!existing) {
      existing = appState.savedServers.find(s => s.host === host && s.user === user && (s.port || 22) === port);
    }
    if (!existing) {
      appState.savedServers.unshift(profile);
    } else {
      existing.name = profile.name;
      existing.host = host;
      existing.port = port;
      existing.user = user;
      existing.color = color;
      existing.authType = authType;
      existing.password = password;
      existing.keyText = keyText;
      existing.keyPassphrase = keyPassphrase;
      existing.keyFileName = keyFileName;
      existing.useSudo = useSudo;
      existing.sudoPassword = sudoPassword;
      profile = existing;
    }
    window._editingServerId = null;
    saveServersToStorage();
    renderSavedServersList();
  }

  executeConnection(profile);
}

async function executeConnection(serverProfile) {
  if (window._connecting) return;

  if (serverProfile.authType === 'key' && !(serverProfile.keyText || '').trim()) {
    showLoginError('Private key (.pem / OpenSSH key) is required for key authentication');
    return;
  }

  const spinner = document.getElementById('btnConnectSpinner');
  const btnText = document.getElementById('btnConnectText');
  const lockIcon = document.getElementById('btnConnectLockIcon');
  const submitBtn = document.getElementById('btnConnectSubmit');

  if (spinner) spinner.style.display = 'inline-block';
  if (lockIcon) lockIcon.style.display = 'none';
  if (btnText) btnText.innerText = 'Connecting SSH...';
  if (submitBtn) submitBtn.disabled = true;
  window._connecting = true;
  window._connectingServerId = serverProfile.id || null;
  hideLoginError();
  renderSavedServersList(document.getElementById('savedServerFilter')?.value || '');

  let connectOk = false;
  let errorMsg = '';

  const effectivePass = (serverProfile.authType === 'key')
    ? (serverProfile.keyPassphrase || '')
    : (serverProfile.password || '');

  try {
    const res = await callNativeSSHAsync('connect', [
      serverProfile.host,
      serverProfile.port || 22,
      serverProfile.user,
      serverProfile.authType || 'password',
      effectivePass,
      serverProfile.keyText || ''
    ]);
    if (res && res.success) {
      connectOk = true;
    } else {
      errorMsg = (res && res.error) ? res.error : 'SSH Connection Failed';
    }
  } catch (e) {
    errorMsg = e.message || String(e);
  }

  if (spinner) spinner.style.display = 'none';
  if (lockIcon) lockIcon.style.display = 'inline-block';
  if (btnText) btnText.innerText = 'Connect to Server';
  if (submitBtn) submitBtn.disabled = false;
  window._connecting = false;
  window._connectingServerId = null;
  renderSavedServersList(document.getElementById('savedServerFilter')?.value || '');

  if (!connectOk) {
    const modal = document.getElementById('loginScreen');
    if (modal && modal.style.display === 'none') {
      openLoginScreen();
    }
    showLoginError(`SSH Connection Failed:\n${errorMsg}`);
    return;
  }

  appState.isConnected = true;
  appState.activeServer = serverProfile;
  appState.currentPath = null;
  appState.pm2 = [];
  appState.pm2Status = 'idle';
  appState.pm2Error = '';
  appState.pm2JunkSize = 'Ready';
  appState.pm2UseSudo = null;
  appState.dockerContainers = [];
  appState.dockerImages = [];
  appState.files = [];
  appState.projects = [];
  appState.filesLoaded = false;
  appState.projectsLoaded = false;
  appState.processesLoaded = false;
  appState.lastDashboardFetch = 0;
  appState.lastProcessesFetch = 0;
  resetMoreRemoteState();
  _runningShortcuts.clear();

  updateConnectedUIState(serverProfile);
  closeLoginScreen();
  showToast(`Connected to ${serverProfile.name || serverProfile.host}`);

  await loadRealServerData();
  startPolling();
  loadAiChatHistoryFromServer();
}

function updateConnectedUIState(serverProfile) {
  const connected = !!serverProfile;
  const closeBtn = document.getElementById('btnCloseLogin');
  if (closeBtn) closeBtn.style.display = connected ? 'flex' : 'none';
  const discoView = document.getElementById('dashDisconnectedView');
  const connView = document.getElementById('dashConnectedView');
  const discoCard = document.getElementById('cardDisconnectOption');
  if (discoView) discoView.style.display = connected ? 'none' : 'block';
  if (connView) {
    connView.style.display = connected ? 'block' : 'none';
    if (connected) {
      connView.classList.remove('animate-enter');
      void connView.offsetWidth;
      connView.classList.add('animate-enter');
      setTimeout(() => {
        if (connView) connView.classList.remove('animate-enter');
      }, 650);
    } else {
      connView.classList.remove('animate-enter');
    }
  }
  if (discoCard) discoCard.style.display = connected ? 'block' : 'none';

  const hostEl = document.getElementById('headerServerName');
  const termEl = document.getElementById('termConnectedServer');
  const dashTitleEl = document.getElementById('dashServerDisplayTitle');
  const statusEl = document.getElementById('connStatus');
  const pill = document.getElementById('activeServerPill');
  const dot = document.getElementById('headerPulseDot');

  if (connected) {
    const sc = getColorObj(serverProfile.color);
    const label = serverProfile.name || serverProfile.host;
    if (hostEl) hostEl.innerText = label;
    if (dashTitleEl) dashTitleEl.innerText = label;
    if (termEl) termEl.innerText = `${label} (${serverProfile.host})`;
    if (statusEl) {
      statusEl.innerText = 'CONNECTED';
      statusEl.style.color = 'var(--accent-success)';
    }
    if (pill) {
      pill.style.borderColor = sc.id !== 'slate' ? `${sc.hex}77` : 'var(--border-color)';
    }
    if (dot) {
      const dotColor = sc.id !== 'slate' ? sc.hex : 'var(--accent-success)';
      dot.style.backgroundColor = dotColor;
      dot.style.boxShadow = `0 0 8px ${dotColor}`;
      dot.classList.add('is-live');
    }
    renderRecentShortcuts();
  } else {
    if (hostEl) hostEl.innerText = 'Select Server';
    if (dashTitleEl) dashTitleEl.innerText = 'Dashboard';
    if (termEl) termEl.innerText = 'Remote Server';
    if (statusEl) {
      statusEl.innerText = 'DISCONNECTED';
      statusEl.style.color = 'var(--text-muted)';
    }
    if (pill) pill.style.borderColor = 'var(--border-color)';
    if (dot) {
      dot.style.backgroundColor = 'var(--text-muted)';
      dot.style.boxShadow = 'none';
      dot.classList.remove('is-live');
    }
    renderDisconnectedSavedList();
  }
  if (typeof updateAiChatHeaderInfo === 'function') {
    updateAiChatHeaderInfo();
  }
}

function disconnectCurrentServer() {
  stopPolling();
  closeLogViewer();
  if (window.AndroidSSH) {
    try {
      window.AndroidSSH.disconnect();
    } catch (e) {}
  }
  appState.isConnected = false;
  appState.activeServer = null;
  appState.currentPath = null;
  appState.pm2 = [];
  appState.pm2Status = 'idle';
  appState.pm2Error = '';
  appState.pm2JunkSize = 'Ready';
  appState.pm2UseSudo = null;
  appState.dockerContainers = [];
  appState.dockerImages = [];
  appState.files = [];
  appState.projects = [];
  appState.filesLoaded = false;
  appState.projectsLoaded = false;
  appState.processesLoaded = false;
  appState.lastDashboardFetch = 0;
  appState.lastProcessesFetch = 0;
  resetMoreRemoteState();
  _runningShortcuts.clear();
  updateConnectedUIState(null);
  renderSavedServersList();
  showToast('Disconnected from server');
  openLoginScreen();
}

// Live SSH Server Data Loader & Parser (Linux + macOS compatible, single-roundtrip)
let _dashboardFetchPromise = null;

function splitTelemetrySections(stdout) {
  const sections = {};
  let current = null;
  for (const line of (stdout || '').split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith('===') && trimmed.endsWith('===') && trimmed.length > 6) {
      current = trimmed.slice(3, -3);
      sections[current] = [];
    } else if (current) {
      sections[current].push(line);
    }
  }
  return sections;
}

async function loadRealServerData() {
  if (!appState.isConnected) return;
  if (_dashboardFetchPromise) return _dashboardFetchPromise;

  _dashboardFetchPromise = (async () => {
    const pathSetup = buildRemotePathSetup('pm2');
    const telemetryCmd = [
      `${pathSetup}echo "===SYS==="`,
      `uname -s`,
      `hostname`,
      `uname -sr`,
      `grep "^PRETTY_NAME=" /etc/os-release 2>/dev/null || sw_vers -productName 2>/dev/null`,
      `uptime`,
      `df -Pk / | tail -n 1`,
      `nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 1`,
      `echo "===MEMCPU==="`,
      `if [ "$(uname -s)" = "Darwin" ]; then sysctl -n hw.memsize; vm_stat; ps -A -o %cpu | awk 'NR>1{s+=$1} END{printf "MAC_CPU:%.2f\\n", s}'; else free -b 2>/dev/null | grep '^Mem:'; awk '/^cpu /{u=$2+$4; t=$2+$4+$5; if(t>0) printf "CPU_PCT:%.1f\\n", (u*100)/t}' /proc/stat 2>/dev/null || top -bn1 2>/dev/null | grep -i 'Cpu(s)'; fi`
    ].join('; ');

    const res = await runSSHCommand(telemetryCmd);
    if (!res.success && !res.stdout) return;

    const sections = splitTelemetrySections(res.stdout || '');
    if (!sections.SYS || sections.SYS.length === 0) return;
    const lines = sections.SYS.map(l => l.trim()).filter(Boolean);
    const prev = appState.serverMetrics;
    const hasPrev = appState.lastDashboardFetch > 0;

    const osType = lines[0] || 'Linux';
    const hostname = lines[1] || (appState.activeServer ? appState.activeServer.host : 'Server');
    let osName = lines[2] || osType;
    const prettyOsLine = lines.find(l => l.startsWith('PRETTY_NAME='));
    if (prettyOsLine) {
      osName = prettyOsLine.split('=')[1].replace(/"/g, '');
    } else if (osType === 'Darwin' && lines[3] && !lines[3].includes('load average')) {
      osName = `${lines[3]} (${lines[2] || 'Darwin'})`;
    }

    let uptimeStr = hasPrev ? prev.uptime : 'Up';
    let loadAvgStr = hasPrev ? prev.loadAvg : '0.00';
    const uptimeLine = lines.find(l => l.includes('load average') || l.includes('load averages') || l.includes(' up '));
    if (uptimeLine) {
      const loadMatch = uptimeLine.match(/load averages?:\s*(.+)$/i);
      if (loadMatch) {
        loadAvgStr = loadMatch[1].trim().split(/[\s,]+/)[0] || '0.00';
        uptimeStr = uptimeLine.slice(0, loadMatch.index).replace(/,\s*$/, '').trim();
      } else {
        uptimeStr = uptimeLine;
      }
      uptimeStr = uptimeStr.replace(/^\d{1,2}:\d{2}(?::\d{2})?\s+/, '').replace(/,\s*\d+\s+users?$/i, '').trim() || (hasPrev ? prev.uptime : 'Up');
    }

    const lastLine = lines[lines.length - 1] || '';
    const cpuCores = /^\d+$/.test(lastLine) ? Math.max(1, parseInt(lastLine, 10)) : (hasPrev ? prev.cpuCores : 1);

    // Parse Disk from df -Pk / (1K-blocks)
    let diskUsedVal = 0, diskTotalVal = 0, diskFreeVal = 0, diskPct = 0;
    const diskLine = lines.find(l => l.startsWith('/') && /\s\d+%\s+\/$/.test(l)) || lines.find(l => l.endsWith(' /'));
    if (diskLine) {
      const dp = diskLine.split(/\s+/);
      if (dp.length >= 5) {
        diskTotalVal = (parseFloat(dp[1]) || 0) * 1024;
        diskUsedVal = (parseFloat(dp[2]) || 0) * 1024;
        diskFreeVal = (parseFloat(dp[3]) || 0) * 1024;
        diskPct = parseFloat(dp[4]) || (diskTotalVal > 0 ? (diskUsedVal / diskTotalVal) * 100 : 0);
      }
    }

    // Parse Memory & CPU (OS-aware)
    const memCpuOut = (sections.MEMCPU || []).join('\n');
    const memCpuLines = (sections.MEMCPU || []).map(l => l.trim()).filter(Boolean);
    let ramUsedVal = 0, ramTotalVal = 0, ramAvailVal = 0, ramPct = 0, cpuPct = hasPrev ? prev.cpu : 0;

    if (osType === 'Darwin') {
      if (memCpuLines[0] && /^\d+$/.test(memCpuLines[0])) {
        ramTotalVal = parseFloat(memCpuLines[0]) || 0;
      }
      const pageSizeMatch = memCpuOut.match(/page size of (\d+) bytes/i);
      const pageSize = pageSizeMatch ? parseInt(pageSizeMatch[1], 10) : 4096;
      const getPages = (label) => {
        const m = memCpuOut.match(new RegExp(`${label}:\\s*(\\d+)`, 'i'));
        return m ? parseInt(m[1], 10) : 0;
      };
      const active = getPages('Pages active');
      const wired = getPages('Pages wired down');
      const compressed = getPages('Pages occupied by compressor');
      const free = getPages('Pages free');
      const inactive = getPages('Pages inactive');
      if (ramTotalVal > 0) {
        ramUsedVal = (active + wired + compressed) * pageSize;
        ramAvailVal = Math.max(0, ramTotalVal - ramUsedVal);
        if (ramUsedVal === 0 && (free + inactive) > 0) {
          ramAvailVal = (free + inactive) * pageSize;
          ramUsedVal = Math.max(0, ramTotalVal - ramAvailVal);
        }
        ramPct = Math.min(100, (ramUsedVal / ramTotalVal) * 100);
      }
      const macCpuMatch = memCpuOut.match(/MAC_CPU:([0-9.]+)/);
      if (macCpuMatch) {
        cpuPct = Math.max(0, Math.min(100, parseFloat(macCpuMatch[1]) / cpuCores));
      }
    } else {
      const memLine = memCpuLines.find(l => l.startsWith('Mem:'));
      if (memLine) {
        const p = memLine.split(/\s+/);
        if (p.length >= 3) {
          ramTotalVal = parseFloat(p[1]) || 0;
          ramUsedVal = parseFloat(p[2]) || 0;
          ramAvailVal = p.length >= 7 ? (parseFloat(p[6]) || 0) : Math.max(0, ramTotalVal - ramUsedVal);
          if (ramTotalVal > 0) ramPct = (ramUsedVal / ramTotalVal) * 100;
        }
      }
      const procMatch = memCpuOut.match(/CPU_PCT:([0-9.]+)/);
      const topMatch = memCpuOut.match(/([0-9.]+)\s*%?\s*id/i);
      if (procMatch) {
        cpuPct = Math.max(0, Math.min(100, parseFloat(procMatch[1])));
      } else if (topMatch) {
        cpuPct = Math.max(0, Math.min(100, 100 - parseFloat(topMatch[1])));
      }
    }

    const keepDisk = hasPrev && (!diskLine || diskTotalVal <= 0);
    const keepRam = hasPrev && (memCpuLines.length === 0 || ramTotalVal <= 0);

    appState.serverMetrics = {
      hostname,
      os: osName,
      ip: appState.activeServer ? appState.activeServer.host : '127.0.0.1',
      uptime: uptimeStr,
      cpu: cpuPct,
      cpuCores,
      ram: keepRam ? prev.ram : ramPct,
      ramUsed: keepRam ? prev.ramUsed : formatCompactBytes(ramUsedVal),
      ramTotal: keepRam ? prev.ramTotal : formatCompactBytes(ramTotalVal),
      disk: keepDisk ? prev.disk : diskPct,
      diskUsed: keepDisk ? prev.diskUsed : formatCompactBytes(diskUsedVal),
      diskTotal: keepDisk ? prev.diskTotal : formatCompactBytes(diskTotalVal),
      loadAvg: loadAvgStr
    };

    appState.lastDashboardFetch = Date.now();
    renderDashboard();
  })();

  try {
    await _dashboardFetchPromise;
  } finally {
    _dashboardFetchPromise = null;
  }
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function formatCompactBytes(bytes) {
  if (!bytes || bytes <= 0) return '0B';
  const k = 1024;
  const sizes = ['B', 'K', 'M', 'G', 'T'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const val = bytes / Math.pow(k, i);
  return (val >= 10 ? Math.round(val) : parseFloat(val.toFixed(1))) + sizes[i];
}

// Smooth UI Animation Helpers
function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function animatePanelEnter(el, cls = 'panel-animate-in') {
  if (!el || prefersReducedMotion()) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  const cleanup = () => el.classList.remove(cls);
  el.addEventListener('animationend', cleanup, { once: true });
}

function pulseCopiedEl(el) {
  if (!el || prefersReducedMotion()) return;
  el.classList.remove('is-copied-pop');
  void el.offsetWidth;
  el.classList.add('is-copied-pop');
  el.addEventListener('animationend', () => el.classList.remove('is-copied-pop'), { once: true });
}

function animateMetricValue(el, targetVal, suffix = '%', decimals = 1) {
  if (!el) return;
  const target = Number(targetVal) || 0;
  const formattedTarget = `${target.toFixed(decimals)}${suffix}`;

  if (prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
    el.dataset.numVal = String(target);
    if (el.textContent !== formattedTarget) el.textContent = formattedTarget;
    return;
  }

  const prev = el.dataset.numVal !== undefined ? parseFloat(el.dataset.numVal) : NaN;
  if (Number.isNaN(prev)) {
    el.dataset.numVal = String(target);
    if (el.textContent !== formattedTarget) el.textContent = formattedTarget;
    return;
  }
  if (Math.abs(prev - target) < 0.05) {
    el.dataset.numVal = String(target);
    if (el.textContent !== formattedTarget) el.textContent = formattedTarget;
    return;
  }

  if (el._metricRafId) {
    cancelAnimationFrame(el._metricRafId);
    el._metricRafId = null;
  }

  const startTime = performance.now();
  const duration = 420;
  const tick = (now) => {
    const p = Math.min(1, (now - startTime) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    const cur = prev + (target - prev) * eased;
    el.dataset.numVal = String(cur);
    el.textContent = `${cur.toFixed(decimals)}${suffix}`;
    if (p < 1) {
      el._metricRafId = requestAnimationFrame(tick);
    } else {
      el._metricRafId = null;
      el.dataset.numVal = String(target);
      el.textContent = formattedTarget;
    }
  };
  el._metricRafId = requestAnimationFrame(tick);
}

// 1. Dashboard
function renderDashboard() {
  const m = appState.serverMetrics;
  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el && el.textContent !== text) el.textContent = text;
  };
  const setWidth = (id, pct) => {
    const el = document.getElementById(id);
    const clamped = Math.max(0, Math.min(100, pct));
    const val = `${clamped}%`;
    if (el && el.style.width !== val) el.style.width = val;
    if (el) {
      el.classList.toggle('level-warn', clamped >= 75 && clamped < 90);
      el.classList.toggle('level-danger', clamped >= 90);
    }
  };
  const setLevelClass = (id, pct) => {
    const el = document.getElementById(id);
    if (el) {
      el.classList.toggle('level-warn', pct >= 75 && pct < 90);
      el.classList.toggle('level-danger', pct >= 90);
    }
  };

  setText('dashHostname', m.hostname);
  setText('dashOS', m.os);
  setText('dashIP', m.ip);
  setText('dashUptime', m.uptime);
  setText('dashLastUpdatedText', `Updated ${new Date().toLocaleTimeString()}`);

  animateMetricValue(document.getElementById('cpuVal'), m.cpu, '%', 1);
  setWidth('cpuBar', m.cpu);
  setLevelClass('cpuVal', m.cpu);
  setText('cpuCores', `${m.cpuCores || 1}c · ${m.loadAvg || '0.00'}`);

  animateMetricValue(document.getElementById('ramVal'), m.ram, '%', 1);
  setWidth('ramBar', m.ram);
  setLevelClass('ramVal', m.ram);
  setText('ramSub', `${m.ramUsed} / ${m.ramTotal}`);

  animateMetricValue(document.getElementById('diskVal'), m.disk, '%', 1);
  setWidth('diskBar', m.disk);
  setLevelClass('diskVal', m.disk);
  setText('diskSub', `${m.diskUsed} / ${m.diskTotal}`);
  renderRecentShortcuts();
}

function getServerActionKey(serverProfile) {
  if (!serverProfile) return '';
  const user = (serverProfile.user || '').trim();
  const host = (serverProfile.host || '').trim();
  const port = Number(serverProfile.port) || 22;
  if (!host) return serverProfile.id || '';
  return `${user}@${host}:${port}`;
}

function loadRecentActions() {
  try {
    const raw = localStorage.getItem(RECENT_ACTIONS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    appState.recentActionsByServer = (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (e) {
    appState.recentActionsByServer = {};
  }
}

function saveRecentActions() {
  try {
    localStorage.setItem(RECENT_ACTIONS_STORAGE_KEY, JSON.stringify(appState.recentActionsByServer || {}));
  } catch (e) {}
}

function loadPinnedActions() {
  try {
    const raw = localStorage.getItem(PINNED_ACTIONS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    appState.pinnedActionsByServer = (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (e) {
    appState.pinnedActionsByServer = {};
  }
}

function savePinnedActions() {
  try {
    localStorage.setItem(PINNED_ACTIONS_STORAGE_KEY, JSON.stringify(appState.pinnedActionsByServer || {}));
  } catch (e) {}
}

function getActivePinnedActions() {
  const key = getServerActionKey(appState.activeServer);
  if (!key) return [];
  const list = appState.pinnedActionsByServer[key];
  return Array.isArray(list) ? list : [];
}

function getActiveRecentActions() {
  const key = getServerActionKey(appState.activeServer);
  if (!key) return [];
  const pinnedIds = new Set(getActivePinnedActions().map(item => item && item.id).filter(Boolean));
  const list = appState.recentActionsByServer[key];
  if (!Array.isArray(list)) return [];
  return list.filter(item => item && !pinnedIds.has(item.id)).slice(0, MAX_RECENT_SHORTCUTS);
}

function getActiveDashboardShortcuts() {
  const pinned = getActivePinnedActions().map(item => ({ ...item, isPinned: true }));
  const recent = getActiveRecentActions().map(item => ({ ...item, isPinned: false }));
  return [...pinned, ...recent];
}

function capitalizeWord(str) {
  const s = String(str || '').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

function formatRelativeTime(ts) {
  const diffSec = Math.max(0, Math.floor((Date.now() - Number(ts || 0)) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function recordRecentAction(entry) {
  const key = getServerActionKey(appState.activeServer);
  if (!key || !entry || !entry.id || !entry.type) return;
  const nextEntry = {
    id: String(entry.id),
    type: String(entry.type),
    title: String(entry.title || 'Action'),
    subtitle: String(entry.subtitle || ''),
    category: String(entry.category || 'system'),
    params: entry.params && typeof entry.params === 'object' ? entry.params : {},
    timestamp: Date.now()
  };

  const pinnedList = Array.isArray(appState.pinnedActionsByServer[key]) ? appState.pinnedActionsByServer[key] : [];
  const pinnedIdx = pinnedList.findIndex(item => item && item.id === nextEntry.id);
  if (pinnedIdx >= 0) {
    pinnedList[pinnedIdx] = {
      ...nextEntry,
      pinnedAt: pinnedList[pinnedIdx].pinnedAt || nextEntry.timestamp
    };
    appState.pinnedActionsByServer[key] = pinnedList;
    savePinnedActions();
    if (Array.isArray(appState.recentActionsByServer[key])) {
      appState.recentActionsByServer[key] = appState.recentActionsByServer[key].filter(item => item && item.id !== nextEntry.id);
      saveRecentActions();
    }
    renderRecentShortcuts();
    return;
  }

  const current = Array.isArray(appState.recentActionsByServer[key]) ? appState.recentActionsByServer[key] : [];
  const filtered = current.filter(item => item && item.id !== nextEntry.id);
  filtered.unshift(nextEntry);
  appState.recentActionsByServer[key] = filtered.slice(0, MAX_RECENT_SHORTCUTS);
  saveRecentActions();
  renderRecentShortcuts();
}

function togglePinShortcut(shortcutId) {
  const key = getServerActionKey(appState.activeServer);
  if (!key || !shortcutId) return;
  const pinnedList = Array.isArray(appState.pinnedActionsByServer[key]) ? [...appState.pinnedActionsByServer[key]] : [];
  const recentList = Array.isArray(appState.recentActionsByServer[key]) ? [...appState.recentActionsByServer[key]] : [];

  const pinnedIdx = pinnedList.findIndex(item => item && item.id === shortcutId);
  if (pinnedIdx >= 0) {
    const [removed] = pinnedList.splice(pinnedIdx, 1);
    appState.pinnedActionsByServer[key] = pinnedList;
    savePinnedActions();
    if (removed) {
      const clean = { ...removed };
      delete clean.pinnedAt;
      const nextRecent = [clean, ...recentList.filter(item => item && item.id !== shortcutId)].slice(0, MAX_RECENT_SHORTCUTS);
      appState.recentActionsByServer[key] = nextRecent;
      saveRecentActions();
    }
    renderRecentShortcuts();
    showToast('Shortcut unpinned');
    return;
  }

  const recentIdx = recentList.findIndex(item => item && item.id === shortcutId);
  if (recentIdx >= 0) {
    const [picked] = recentList.splice(recentIdx, 1);
    appState.recentActionsByServer[key] = recentList;
    saveRecentActions();
    pinnedList.push({ ...picked, pinnedAt: Date.now() });
    appState.pinnedActionsByServer[key] = pinnedList;
    savePinnedActions();
    renderRecentShortcuts();
    showToast('Pinned shortcut to Dashboard', 'success');
  }
}

function openCreateShortcutModal() {
  if (!appState.isConnected) {
    showToast('Connect to a server first', 'warning');
    return;
  }
  openModal('Create Dashboard Shortcut', `
    <form onsubmit="saveCustomDashboardShortcut(event)">
      <div class="form-group">
        <label>Shortcut Title</label>
        <input type="text" id="customShortcutTitle" class="form-input" placeholder="e.g. Restart Nginx &amp; Check" required>
      </div>
      <div class="form-group">
        <label>Shell Command</label>
        <input type="text" id="customShortcutCmd" class="form-input font-mono" placeholder="e.g. pm2 status || ./deploy.sh" required>
      </div>
      <div class="pref-row" style="margin-bottom:14px;">
        <span>Pin to Dashboard (always stay)</span>
        <label class="toggle-switch">
          <input type="checkbox" id="customShortcutPin" checked>
          <span class="slider"></span>
        </label>
      </div>
      <button type="submit" class="btn btn-primary btn-block">Save Shortcut</button>
    </form>
  `);
}

function saveCustomDashboardShortcut(e) {
  e.preventDefault();
  const key = getServerActionKey(appState.activeServer);
  const title = (document.getElementById('customShortcutTitle')?.value || '').trim();
  const cmd = (document.getElementById('customShortcutCmd')?.value || '').trim();
  const pin = !!document.getElementById('customShortcutPin')?.checked;
  if (!key || !title || !cmd) return;

  const entry = {
    id: `custom:${hashStableKey(cmd)}:${Date.now().toString(36)}`,
    type: 'terminal_cmd',
    title,
    subtitle: cmd,
    category: 'terminal',
    params: { cmd },
    timestamp: Date.now()
  };

  if (pin) {
    const pinnedList = Array.isArray(appState.pinnedActionsByServer[key]) ? [...appState.pinnedActionsByServer[key]] : [];
    pinnedList.push({ ...entry, pinnedAt: Date.now() });
    appState.pinnedActionsByServer[key] = pinnedList;
    savePinnedActions();
  } else {
    recordRecentAction(entry);
  }
  closeModal();
  renderRecentShortcuts();
  showToast(pin ? `Created & pinned "${title}"` : `Added shortcut "${title}"`, 'success');
}

function clearRecentShortcuts() {
  const key = getServerActionKey(appState.activeServer);
  if (!key) return;
  const pinnedCount = getActivePinnedActions().length;
  delete appState.recentActionsByServer[key];
  saveRecentActions();
  renderRecentShortcuts();
  showToast(pinnedCount > 0 ? 'Cleared recent shortcuts (pinned kept)' : 'Recent shortcuts cleared');
}

function getShortcutVisual(item) {
  const cat = item && item.category;
  if (item && item.type === 'pm2_deploy') {
    return { cls: 'act-emerald', icon: UI_ICONS.zap };
  }
  if (cat === 'pm2') {
    const act = item.params && item.params.action;
    const icon = act === 'start' ? UI_ICONS.play : (act === 'stop' ? UI_ICONS.stop : UI_ICONS.restart);
    return { cls: 'act-indigo', icon };
  }
  if (cat === 'deploy') {
    return { cls: 'act-emerald', icon: UI_ICONS.git };
  }
  if (cat === 'docker') {
    return { cls: 'act-cyan', icon: UI_ICONS.box };
  }
  if (cat === 'terminal') {
    return { cls: 'act-purple', icon: UI_ICONS.terminal };
  }
  if (cat === 'web') {
    return { cls: 'act-cyan', icon: UI_ICONS.globe };
  }
  return { cls: 'act-amber', icon: UI_ICONS.zap };
}

function createShortcutCardEl() {
  const card = document.createElement('div');
  card.className = 'shortcut-card';
  card.setAttribute('role', 'button');
  card.tabIndex = 0;
  card.innerHTML = `
    <span class="act-icon-wrap"></span>
    <div class="shortcut-meta">
      <div class="shortcut-title-row">
        <div class="shortcut-title"></div>
        <span class="shortcut-pin-tag" style="display:none;">Pinned</span>
      </div>
      <div class="shortcut-sub"></div>
    </div>
    <div class="shortcut-actions">
      <button type="button" class="shortcut-pin-btn" title="Pin shortcut" aria-label="Pin shortcut">${UI_ICONS.pin}</button>
      <span class="shortcut-run-badge"></span>
    </div>
  `;
  return card;
}

function updateShortcutCardEl(card, item) {
  const vis = getShortcutVisual(item);
  const iconWrap = card.querySelector('.act-icon-wrap');
  const nextIconCls = `act-icon-wrap ${vis.cls}`;
  const nextIconKey = `${vis.cls}:${item.type}:${item.params?.action || ''}`;
  if (iconWrap) {
    if (iconWrap.className !== nextIconCls) iconWrap.className = nextIconCls;
    if (iconWrap.dataset.iconKey !== nextIconKey) {
      iconWrap.dataset.iconKey = nextIconKey;
      iconWrap.innerHTML = vis.icon;
    }
  }

  const isPinned = !!item.isPinned;
  card.classList.toggle('is-pinned', isPinned);
  setElTextIfChanged(card.querySelector('.shortcut-title'), item.title);
  const pinTag = card.querySelector('.shortcut-pin-tag');
  if (pinTag) {
    pinTag.style.display = isPinned ? 'inline-flex' : 'none';
  }
  const rel = formatRelativeTime(item.timestamp);
  setElTextIfChanged(card.querySelector('.shortcut-sub'), item.subtitle ? `${item.subtitle} • ${rel}` : rel);

  const pinBtn = card.querySelector('.shortcut-pin-btn');
  if (pinBtn) {
    pinBtn.classList.toggle('is-pinned', isPinned);
    pinBtn.title = isPinned ? 'Unpin shortcut' : 'Pin shortcut so it always stays';
    pinBtn.setAttribute('aria-label', isPinned ? 'Unpin shortcut' : 'Pin shortcut');
    pinBtn.setAttribute('aria-pressed', isPinned ? 'true' : 'false');
    pinBtn.onclick = (e) => {
      e.stopPropagation();
      togglePinShortcut(item.id);
    };
  }

  const isRunning = _runningShortcuts.has(item.id);
  card.classList.toggle('is-running', isRunning);
  const badgeEl = card.querySelector('.shortcut-run-badge');
  const badgeSig = isRunning ? 'running' : 'idle';
  if (badgeEl && badgeEl.dataset.state !== badgeSig) {
    badgeEl.dataset.state = badgeSig;
    badgeEl.innerHTML = isRunning ? `${UI_ICONS.restart} Running` : `${UI_ICONS.play} Run`;
  }
  card.onclick = () => runRecentShortcut(item);
  card.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      runRecentShortcut(item);
    }
  };
}

function renderRecentShortcuts() {
  const container = document.getElementById('recentShortcutsContainer');
  const countPill = document.getElementById('recentShortcutsCount');
  const clearBtn = document.getElementById('btnClearShortcuts');
  const addBtn = document.getElementById('btnAddShortcut');
  if (!container) return;

  const pinnedItems = appState.isConnected ? getActivePinnedActions() : [];
  const recentItems = appState.isConnected ? getActiveRecentActions() : [];
  const items = appState.isConnected ? getActiveDashboardShortcuts() : [];
  if (countPill) {
    countPill.style.display = items.length > 0 ? 'inline-flex' : 'none';
    const label = pinnedItems.length > 0
      ? (recentItems.length > 0 ? `${pinnedItems.length} pinned • ${recentItems.length}/5` : `${pinnedItems.length} pinned`)
      : `${recentItems.length}/5`;
    setElTextIfChanged(countPill, label);
  }
  if (clearBtn) {
    clearBtn.style.display = recentItems.length > 0 ? 'inline-block' : 'none';
  }
  if (addBtn) {
    addBtn.style.display = appState.isConnected ? 'inline-block' : 'none';
  }

  const emptyHtml = `
    <div class="shortcuts-empty-card">
      <div class="shortcuts-empty-title">No shortcuts yet</div>
      <div class="shortcuts-empty-sub">Your last 5 actions — like restarting or deploying a PM2 app, running a .sh script, or terminal commands — appear here. Tap the pin icon on any shortcut to keep it permanently.</div>
      <div class="shortcut-jump-pills">
        <button type="button" class="shortcut-jump-pill" onclick="switchTab('processes')">PM2 &amp; Docker</button>
        <button type="button" class="shortcut-jump-pill" onclick="switchTab('files')">Files</button>
        <button type="button" class="shortcut-jump-pill" onclick="switchTab('terminal')">Terminal</button>
      </div>
    </div>
  `;

  reconcileKeyedList(
    container,
    items,
    (item) => item.id,
    createShortcutCardEl,
    updateShortcutCardEl,
    emptyHtml
  );
}

async function runRecentShortcut(item) {
  if (!appState.isConnected || !item || _runningShortcuts.has(item.id)) return;
  _runningShortcuts.add(item.id);
  renderRecentShortcuts();
  try {
    const p = item.params || {};
    if (item.type === 'pm2_control') {
      const match = appState.pm2.find(x => p.procName && x.name === p.procName)
        || appState.pm2.find(x => p.procId !== undefined && Number(x.id) === Number(p.procId));
      const target = match ? match.id : (p.procName || p.procId);
      const displayName = (match && match.name) || p.procName || String(target);
      await executePM2Control(target, p.action, displayName);
    } else if (item.type === 'pm2_deploy') {
      const match = appState.pm2.find(x => p.procName && x.name === p.procName)
        || appState.pm2.find(x => p.procId !== undefined && Number(x.id) === Number(p.procId));
      const target = match ? match.id : (p.procName || p.procId);
      await deployPM2Process(target, { procName: p.procName, cwd: p.cwd });
    } else if (item.type === 'pm2_flush') {
      await flushPM2Logs();
    } else if (item.type === 'pm2_clean') {
      await cleanPM2Disk();
    } else if (item.type === 'project_git_pull') {
      await runProjectGitPull(p.projectName || 'Project', p.path, p.branch || 'main');
    } else if (item.type === 'sh_exec') {
      await executeShellFile(p.filePath, p.fileName, p.args || '');
    } else if (item.type === 'docker_control') {
      const match = appState.dockerContainers.find(x => p.containerName && x.name === p.containerName)
        || appState.dockerContainers.find(x => p.containerId && x.id === p.containerId);
      const target = (match && match.id) || p.containerName || p.containerId;
      const displayName = (match && match.name) || p.containerName || String(target);
      await executeDockerControl(target, p.action, displayName);
    } else if (item.type === 'terminal_cmd') {
      if (p.cmd) {
        await sendTermCmd(p.cmd, { showOutputModal: true });
      }
    } else if (item.type === 'web_reload') {
      await quickActionReloadWeb();
    } else if (item.type === 'flush_cache') {
      await quickActionFlushCache();
    }
  } finally {
    _runningShortcuts.delete(item.id);
    renderRecentShortcuts();
  }
}

async function quickActionReloadWeb() {
  recordRecentAction({
    id: 'sys:reload_web',
    type: 'web_reload',
    title: 'Reload Web Server',
    subtitle: 'Nginx / Apache',
    category: 'web',
    params: {}
  });
  showToast('Reloading web server...');
  const res = await runSSHCommand(`systemctl reload nginx 2>/dev/null || nginx -s reload 2>/dev/null || systemctl reload apache2 2>/dev/null`);
  showToast(res.exitCode === 0 ? 'Web server reloaded' : (res.stderr || 'Failed to reload web server'), res.exitCode !== 0);
}

async function quickActionFlushCache() {
  recordRecentAction({
    id: 'sys:flush_cache',
    type: 'flush_cache',
    title: 'Drop OS Cache',
    subtitle: 'Filesystem Sync',
    category: 'system',
    params: {}
  });
  showToast('Flushing OS page cache...');
  const res = await runSSHCommand(`sync && echo 3 > /proc/sys/vm/drop_caches 2>/dev/null || sync`);
  await loadRealServerData();
  showToast(res.exitCode === 0 ? 'Filesystem buffers synced' : 'Cache flush requires root privileges', res.exitCode !== 0);
}

async function refreshDashboard(silent = true) {
  if (!appState.isConnected) return;
  await loadRealServerData();
  if (!silent) {
    showToast('Telemetry updated', 'success');
  }
}

// Keyed DOM Reconciliation Helper (updates in-place without destroying nodes or blinking)
function setElTextIfChanged(el, text) {
  const val = String(text ?? '');
  if (el && el.textContent !== val) el.textContent = val;
}

function hashStableKey(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function reconcileKeyedList(container, items, getKey, createEl, updateEl, emptyHtml = '') {
  if (!container) return;
  if (!items || items.length === 0) {
    if (container.dataset.emptyState !== '1' || container.innerHTML !== emptyHtml) {
      container.innerHTML = emptyHtml;
      container.dataset.emptyState = '1';
    }
    return;
  }

  if (container.dataset.emptyState === '1') {
    container.innerHTML = '';
    delete container.dataset.emptyState;
  }

  const existingMap = new Map();
  Array.from(container.children).forEach(child => {
    const key = child.dataset && child.dataset.itemKey;
    if (key !== undefined) {
      existingMap.set(key, child);
    } else {
      child.remove();
    }
  });

  const desiredNodes = [];
  const seenKeys = new Set();
  const animateNew = !prefersReducedMotion();
  let newItemCount = 0;
  items.forEach(item => {
    const key = String(getKey(item));
    seenKeys.add(key);
    let el = existingMap.get(key);
    if (!el) {
      el = createEl(item);
      el.dataset.itemKey = key;
      if (animateNew) {
        el.style.setProperty('--stagger-idx', String(Math.min(newItemCount, 10)));
        el.classList.add('item-enter');
        const clearAnim = () => {
          el.classList.remove('item-enter');
          el.style.removeProperty('--stagger-idx');
        };
        el.addEventListener('animationend', clearAnim, { once: true });
        setTimeout(clearAnim, 650);
        newItemCount++;
      }
    }
    updateEl(el, item);
    desiredNodes.push(el);
  });

  existingMap.forEach((el, key) => {
    if (!seenKeys.has(key)) el.remove();
  });

  desiredNodes.forEach((node, idx) => {
    const currentAtIdx = container.children[idx];
    if (currentAtIdx !== node) {
      container.insertBefore(node, currentAtIdx || null);
    }
  });
}

// 2. Files
let _filesFetchPromise = null;

async function fetchLiveFiles() {
  if (!appState.isConnected) return;
  if (_filesFetchPromise) return _filesFetchPromise;

  _filesFetchPromise = (async () => {
    if (!appState.currentPath) {
      const pwdRes = await runSSHCommand(`pwd`);
      const homeDir = (pwdRes.stdout || '').trim();
      appState.currentPath = homeDir && homeDir.startsWith('/') ? homeDir : '/';
    }

    const quotedPath = shellSingleQuote(appState.currentPath);
    const res = await runSSHCommand(`ls -la --time-style=long-iso ${quotedPath} 2>/dev/null || ls -la ${quotedPath}`);
    const stdout = res.stdout || '';
    if (!res.success && !stdout && appState.filesLoaded) return;

    const fileList = [];
    const lines = stdout.split('\n');

    for (let l of lines) {
      l = l.trim();
      if (!l || l.startsWith('total')) continue;
      const parts = l.split(/\s+/);
      if (parts.length >= 8) {
        const perm = parts[0];
        const isDir = perm.startsWith('d');
        const sizeBytes = parseInt(parts[4], 10) || 0;
        const isLongIso = /^\d{4}-\d{2}-\d{2}$/.test(parts[5]);
        const mod = isLongIso ? `${parts[5]} ${parts[6]}` : `${parts[5]} ${parts[6]} ${parts[7]}`;
        const name = isLongIso ? parts.slice(7).join(' ') : parts.slice(8).join(' ');

        if (!name || name === '.' || name === '..') continue;

        fileList.push({
          name,
          isDir,
          size: isDir ? 'Folder' : formatBytes(sizeBytes),
          mod,
          perm
        });
      }
    }

    appState.files = fileList;
    appState.filesLoaded = true;
  })();

  try {
    await _filesFetchPromise;
  } finally {
    _filesFetchPromise = null;
  }
}

const UI_ICONS = {
  folder: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
  file: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
  codeFile: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M10 13l-2 2 2 2"/><path d="M14 13l2 2-2 2"/></svg>',
  env: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>',
  more: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
  info: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
  save: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
  restart: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>',
  stop: '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
  logs: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>',
  box: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>',
  git: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><line x1="6" y1="9" x2="6" y2="21"/></svg>',
  terminal: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>',
  globe: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
  zap: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
  empty: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><line x1="6" y1="6" x2="6.01" y2="6"/><line x1="6" y1="18" x2="6.01" y2="18"/></svg>',
  edit: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  eye: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
  key: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2l-2 2m-2-2l2 2m-8 6a6 6 0 1 0 8.49 8.49L21.49 14l-2.83-2.83-2.83 2.83-1.41-1.41 1.41-1.42-2.12-2.12z"/></svg>',
  shield: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  pin: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>'
};

function renderEmptyState(title, subtitle = '') {
  return `
    <div class="empty-state-box">
      <div class="empty-state-icon">${UI_ICONS.empty}</div>
      <div style="font-weight:700; color:var(--text-primary); font-size:13px;">${title}</div>
      ${subtitle ? `<div style="max-width:280px; line-height:1.45;">${subtitle}</div>` : ''}
    </div>
  `;
}

function isShellScriptFile(fileName) {
  return /\.sh$/i.test(String(fileName || '').trim());
}

function getFullFilePath(fileName) {
  const base = appState.currentPath || '/';
  return (base.endsWith('/') ? base : base + '/') + fileName;
}

function createFileRowEl() {
  const row = document.createElement('div');
  row.className = 'file-row';
  row.innerHTML = `
    <div class="file-info">
      <div class="file-icon"></div>
      <div class="file-details">
        <span class="file-name"></span>
        <span class="file-meta"></span>
      </div>
    </div>
    <div class="file-actions">
      <button type="button" class="btn-run-sh" title="Execute script" style="display:none;">${UI_ICONS.play}<span>Run</span></button>
      <button type="button" class="icon-btn-sm btn-delete-file" title="Delete">${UI_ICONS.trash}</button>
    </div>
  `;
  return row;
}

function updateFileRowEl(row, f) {
  const isSh = !f.isDir && isShellScriptFile(f.name);
  row.onclick = () => handleFileClick(f.name, f.isDir);
  const iconEl = row.querySelector('.file-icon');
  const nextIconClass = `file-icon ${f.isDir ? 'icon-dir' : (isSh ? 'icon-sh' : 'icon-file')}`;
  if (iconEl && iconEl.className !== nextIconClass) {
    iconEl.className = nextIconClass;
    iconEl.innerHTML = f.isDir ? UI_ICONS.folder : (isSh ? UI_ICONS.terminal : UI_ICONS.file);
  }
  setElTextIfChanged(row.querySelector('.file-name'), f.name);
  setElTextIfChanged(row.querySelector('.file-meta'), `${f.perm} • ${f.size} • ${f.mod}`);

  const runBtn = row.querySelector('.btn-run-sh');
  if (runBtn) {
    runBtn.style.display = isSh ? 'inline-flex' : 'none';
    runBtn.onclick = isSh
      ? (e) => {
          e.stopPropagation();
          confirmExecuteShellFile(getFullFilePath(f.name), f.name);
        }
      : null;
  }

  const delBtn = row.querySelector('.btn-delete-file');
  if (delBtn) {
    delBtn.onclick = (e) => {
      e.stopPropagation();
      deleteFileItem(f.name);
    };
  }
}

function renderFiles() {
  const container = document.getElementById('fileListContainer');
  const breadcrumbs = document.getElementById('fileBreadcrumbs');

  const currentPath = appState.currentPath || '/';
  if (breadcrumbs && breadcrumbs.dataset.path !== currentPath) {
    breadcrumbs.dataset.path = currentPath;
    const parts = currentPath.split('/').filter(Boolean);
    let crumbHtml = `<span onclick="navigateToPath('/')">/</span> `;
    let accumulated = '';
    parts.forEach((p, idx) => {
      accumulated += '/' + p;
      const isLast = idx === parts.length - 1;
      crumbHtml += `/ <span class="${isLast ? 'current' : ''}" onclick="navigateToPath('${accumulated}')">${escapeHtml(p)}</span> `;
    });
    breadcrumbs.innerHTML = crumbHtml;
  }

  reconcileKeyedList(
    container,
    appState.files,
    (f) => `${f.isDir ? 'd' : 'f'}:${f.name}`,
    createFileRowEl,
    updateFileRowEl,
    renderEmptyState('Directory is empty', 'Create a new file or folder using the actions above.')
  );
  filterFileList();
}

function isLikelyLogFile(fileName) {
  const name = String(fileName || '').trim().toLowerCase();
  if (!name) return false;
  if (/\.(log|out|err)(\.\d+)?$/.test(name)) return true;
  return /^(syslog|messages|dmesg|kern\.log|auth\.log|daemon\.log|debug\.log)$/.test(name);
}

async function handleFileClick(name, isDir) {
  if (isDir) {
    appState.currentPath = (appState.currentPath.endsWith('/') ? appState.currentPath : appState.currentPath + '/') + name;
    await fetchLiveFiles();
    renderFiles();
  } else if (isLikelyLogFile(name)) {
    const base = appState.currentPath || '/';
    const filePath = (base.endsWith('/') ? base : base + '/') + name;
    await viewFileAsLogs(filePath, name);
  } else {
    await openFileEditor(name);
  }
}

async function navigateToPath(path) {
  appState.currentPath = path;
  await fetchLiveFiles();
  renderFiles();
}

async function navigateUpDirectory() {
  const currentPath = appState.currentPath || '/';
  const parts = currentPath.split('/').filter(Boolean);
  if (parts.length > 0) {
    parts.pop();
    appState.currentPath = '/' + parts.join('/');
    await fetchLiveFiles();
    renderFiles();
  }
}

function filterFileList() {
  const input = document.getElementById('fileSearchInput');
  const query = input ? input.value.toLowerCase() : '';
  document.querySelectorAll('#fileListContainer .file-row').forEach(r => {
    r.style.display = (!query || r.textContent.toLowerCase().includes(query)) ? 'flex' : 'none';
  });
}

let _activeFileEditorCtx = null;

const FILE_EDITOR_PREFS_KEY = 'ops_file_editor_prefs_v1';
const FILE_EDITOR_FONT_SIZES = [11, 12, 13, 14.5, 16];
const _fileEditorState = {
  isOpen: false,
  requestSeq: 0,
  wrapLines: true,
  fontSizeIdx: 2,
  originalContent: '',
  isDirty: false,
  isEditable: false,
  isSaving: false,
  _closeTimer: null
};

function loadFileEditorPrefs() {
  try {
    const raw = localStorage.getItem(FILE_EDITOR_PREFS_KEY);
    if (!raw) return;
    const p = JSON.parse(raw);
    if (typeof p.wrapLines === 'boolean') _fileEditorState.wrapLines = p.wrapLines;
    if (typeof p.fontSizeIdx === 'number' && p.fontSizeIdx >= 0 && p.fontSizeIdx < FILE_EDITOR_FONT_SIZES.length) {
      _fileEditorState.fontSizeIdx = p.fontSizeIdx;
    }
  } catch (_) {}
}

function saveFileEditorPrefs() {
  try {
    localStorage.setItem(FILE_EDITOR_PREFS_KEY, JSON.stringify({
      wrapLines: _fileEditorState.wrapLines,
      fontSizeIdx: _fileEditorState.fontSizeIdx
    }));
  } catch (_) {}
}

function applyFileEditorDisplayPrefs() {
  const textarea = document.getElementById('fileEditorContent');
  const wrapBtn = document.getElementById('btnFileWrap');
  if (textarea) {
    textarea.classList.toggle('is-wrapped', _fileEditorState.wrapLines);
    textarea.style.setProperty('--file-font-size', `${FILE_EDITOR_FONT_SIZES[_fileEditorState.fontSizeIdx]}px`);
  }
  if (wrapBtn) wrapBtn.classList.toggle('active', _fileEditorState.wrapLines);
}

function toggleFileEditorWrap() {
  _fileEditorState.wrapLines = !_fileEditorState.wrapLines;
  saveFileEditorPrefs();
  applyFileEditorDisplayPrefs();
}

function stepFileEditorFontSize(delta) {
  const next = Math.max(0, Math.min(FILE_EDITOR_FONT_SIZES.length - 1, _fileEditorState.fontSizeIdx + delta));
  if (next === _fileEditorState.fontSizeIdx) return;
  _fileEditorState.fontSizeIdx = next;
  saveFileEditorPrefs();
  applyFileEditorDisplayPrefs();
}

function updateFileEditorDirtyUI(savedLabel = '') {
  const textarea = document.getElementById('fileEditorContent');
  const dirtyBadge = document.getElementById('fileEditorDirtyBadge');
  const statusEl = document.getElementById('fileEditorStatusText');

  if (_fileEditorState.isEditable && textarea) {
    _fileEditorState.isDirty = textarea.value !== _fileEditorState.originalContent;
  } else {
    _fileEditorState.isDirty = false;
  }

  if (dirtyBadge) {
    dirtyBadge.style.display = _fileEditorState.isDirty ? 'inline-block' : 'none';
  }

  if (statusEl && _fileEditorState.isEditable) {
    const val = textarea ? textarea.value : '';
    const lines = val ? val.split('\n').length : 0;
    const bytes = new Blob([val]).size;
    const parts = [`${lines} line${lines === 1 ? '' : 's'}`, formatBytes(bytes)];
    if (_fileEditorState.isSaving) {
      parts.push('Saving...');
    } else if (_fileEditorState.isDirty) {
      parts.push('Unsaved changes');
    } else if (savedLabel) {
      parts.push(savedLabel);
    }
    statusEl.textContent = parts.join(' • ');
  }
}

function handleFileEditorInput() {
  updateFileEditorDirtyUI();
}

function renderFileEditorFooterActions() {
  const footerActions = document.getElementById('fileEditorFooterActions');
  if (!footerActions) return;
  const ctx = _activeFileEditorCtx;
  if (!_fileEditorState.isEditable || !ctx) {
    footerActions.innerHTML = `<button type="button" class="btn btn-secondary" onclick="closeFileEditor(true)">Close</button>`;
    return;
  }
  const hasPM2 = ctx.pm2Id !== undefined && ctx.pm2Id !== null;
  const isSh = isShellScriptFile(ctx.fileName);
  const disabledAttr = _fileEditorState.isSaving ? 'disabled' : '';
  const runBtnHtml = isSh
    ? `<button type="button" class="btn btn-secondary btn-run-sh-inline" onclick="runActiveShellFileFromEditor()" ${disabledAttr}>${UI_ICONS.play} ${_fileEditorState.isDirty ? 'Save &amp; Run' : 'Execute'}</button>`
    : '';
  if (hasPM2) {
    footerActions.innerHTML = `
      ${runBtnHtml}
      <button type="button" class="btn btn-secondary" onclick="saveRemoteFileContent(false)" ${disabledAttr}>${_fileEditorState.isSaving ? 'Saving...' : 'Save'}</button>
      <button type="button" class="btn btn-primary" onclick="saveRemoteFileContent(true)" ${disabledAttr}>Save &amp; Restart</button>
    `;
  } else {
    footerActions.innerHTML = `
      ${runBtnHtml}
      <button type="button" class="btn btn-primary" onclick="saveRemoteFileContent(false)" ${disabledAttr}>${_fileEditorState.isSaving ? 'Saving...' : 'Save File'}</button>
    `;
  }
}

async function runActiveShellFileFromEditor() {
  const ctx = _activeFileEditorCtx;
  if (!ctx || !ctx.filePath) return;
  if (_fileEditorState.isDirty && _fileEditorState.isEditable) {
    const saved = await saveRemoteFileContent(false);
    if (!saved) return;
  }
  confirmExecuteShellFile(ctx.filePath, ctx.fileName);
}

function getParentDirPath(filePath) {
  if (!filePath) return '/';
  if (!filePath.includes('/')) return '.';
  const idx = filePath.lastIndexOf('/');
  return idx <= 0 ? '/' : filePath.slice(0, idx);
}

async function openFolderInFiles(dirPath) {
  const target = (dirPath || '').trim() || '/';
  closeModal();
  closeFileEditor(true);
  appState.currentPath = target;
  appState.filesLoaded = false;
  switchTab('files');
  await fetchLiveFiles();
  renderFiles();
}

function closeFileEditor(force = false) {
  if (!force && _fileEditorState.isDirty && _fileEditorState.isEditable) {
    const fileName = _activeFileEditorCtx ? _activeFileEditorCtx.fileName : 'this file';
    showConfirmModal({
      title: 'Discard Unsaved Changes?',
      message: `You have unsaved edits in "${fileName}". Discard them and close the editor?`,
      confirmText: 'Discard',
      cancelText: 'Keep Editing',
      danger: true,
      onConfirm: () => closeFileEditor(true)
    });
    return;
  }

  _fileEditorState.isOpen = false;
  _fileEditorState.isDirty = false;
  _fileEditorState.isEditable = false;
  _fileEditorState.isSaving = false;
  _fileEditorState.requestSeq++;

  const screen = document.getElementById('fileEditorScreen');
  if (!screen || screen.style.display === 'none') return;

  if (_fileEditorState._closeTimer) {
    clearTimeout(_fileEditorState._closeTimer);
    _fileEditorState._closeTimer = null;
  }

  if (force) {
    screen.style.display = 'none';
    screen.classList.remove('closing');
    return;
  }

  screen.classList.add('closing');
  _fileEditorState._closeTimer = setTimeout(() => {
    screen.style.display = 'none';
    screen.classList.remove('closing');
    _fileEditorState._closeTimer = null;
  }, 180);
}

function reloadActiveFileEditor() {
  const ctx = _activeFileEditorCtx;
  if (!ctx || !ctx.filePath) return;
  const runReload = () => openRemoteFileEditor(ctx.filePath, ctx.options || {});
  if (_fileEditorState.isDirty && _fileEditorState.isEditable) {
    showConfirmModal({
      title: 'Reload File?',
      message: `Reload "${ctx.fileName}" from the server? Unsaved changes will be lost.`,
      confirmText: 'Reload',
      cancelText: 'Cancel',
      danger: true,
      onConfirm: runReload
    });
    return;
  }
  runReload();
}

function switchFileEditorToLogs() {
  const ctx = _activeFileEditorCtx;
  if (!ctx || !ctx.filePath) return;
  const go = () => {
    closeFileEditor(true);
    viewFileAsLogs(ctx.filePath, ctx.fileName);
  };
  if (_fileEditorState.isDirty && _fileEditorState.isEditable) {
    showConfirmModal({
      title: 'Switch to Log Viewer?',
      message: `You have unsaved changes in "${ctx.fileName}". Discard them and open in Log Viewer?`,
      confirmText: 'Discard & View Logs',
      cancelText: 'Cancel',
      danger: true,
      onConfirm: go
    });
    return;
  }
  go();
}

function openFolderFromFileEditor() {
  const ctx = _activeFileEditorCtx;
  if (!ctx || !ctx.parentDir) return;
  const go = () => openFolderInFiles(ctx.parentDir);
  if (_fileEditorState.isDirty && _fileEditorState.isEditable) {
    showConfirmModal({
      title: 'Leave Editor?',
      message: `You have unsaved changes in "${ctx.fileName}". Discard them and browse folder?`,
      confirmText: 'Discard & Browse',
      cancelText: 'Cancel',
      danger: true,
      onConfirm: go
    });
    return;
  }
  go();
}

function copyActiveFileContent() {
  if (!_fileEditorState.isEditable) {
    const path = _activeFileEditorCtx ? _activeFileEditorCtx.filePath : '';
    if (!path) return;
    copyTextToClipboard(path, (ok) => {
      showToast(ok ? 'Copied file path' : 'Failed to copy path', ok ? 'success' : 'error');
    });
    return;
  }
  const textarea = document.getElementById('fileEditorContent');
  if (!textarea) return;
  copyTextToClipboard(textarea.value, (ok) => {
    showToast(ok ? 'Copied file contents' : 'Failed to copy contents', ok ? 'success' : 'error');
  });
}

async function openFileEditor(fileName) {
  const base = appState.currentPath || '/';
  const filePath = (base.endsWith('/') ? base : base + '/') + fileName;
  await openRemoteFileEditor(filePath, { fromFilesTab: true });
}

async function openRemoteFileEditor(filePath, options = {}) {
  if (!filePath) {
    showToast('No file path specified', 'warning');
    return;
  }
  const container = document.getElementById('toastContainer');
  if (container) {
    container.querySelectorAll('.toast-item[data-toast-type="info"]:not(.toast-exit)').forEach(t => dismissToast(t));
  }
  closeModal();
  loadFileEditorPrefs();

  if (_fileEditorState._closeTimer) {
    clearTimeout(_fileEditorState._closeTimer);
    _fileEditorState._closeTimer = null;
  }

  const reqId = ++_fileEditorState.requestSeq;
  const fileName = filePath.split('/').pop() || filePath;
  const parentDir = options.fallbackDir || getParentDirPath(filePath);

  _activeFileEditorCtx = {
    filePath,
    fileName,
    parentDir,
    pm2Id: options.pm2Id,
    pm2Name: options.pm2Name || '',
    fromFilesTab: Boolean(options.fromFilesTab),
    options: { ...options }
  };

  _fileEditorState.isOpen = true;
  _fileEditorState.isDirty = false;
  _fileEditorState.isEditable = false;
  _fileEditorState.isSaving = false;
  _fileEditorState.originalContent = '';

  const screen = document.getElementById('fileEditorScreen');
  const titleEl = document.getElementById('fileEditorTitle');
  const subtitleEl = document.getElementById('fileEditorSubtitle');
  const pathBarEl = document.getElementById('fileEditorPathBar');
  const loadingView = document.getElementById('fileEditorLoadingView');
  const loadingPath = document.getElementById('fileEditorLoadingPath');
  const textarea = document.getElementById('fileEditorContent');
  const errorView = document.getElementById('fileEditorErrorView');
  const statusEl = document.getElementById('fileEditorStatusText');
  const dirtyBadge = document.getElementById('fileEditorDirtyBadge');
  const reloadBtn = document.getElementById('btnFileReload');
  const folderBtn = document.getElementById('btnFileOpenFolder');

  if (titleEl) titleEl.textContent = fileName;
  if (subtitleEl) subtitleEl.textContent = options.pm2Name ? `${options.pm2Name} • ${filePath}` : `Remote File • ${filePath}`;
  if (pathBarEl) {
    pathBarEl.textContent = filePath;
    pathBarEl.title = filePath;
  }
  if (loadingPath) loadingPath.textContent = filePath;
  if (dirtyBadge) dirtyBadge.style.display = 'none';
  if (folderBtn) folderBtn.style.display = parentDir ? 'inline-flex' : 'none';
  if (reloadBtn) reloadBtn.classList.add('is-spinning');

  if (textarea) {
    textarea.value = '';
    textarea.style.display = 'none';
  }
  if (errorView) {
    errorView.style.display = 'none';
    errorView.innerHTML = '';
  }
  if (loadingView) loadingView.style.display = 'flex';
  if (statusEl) statusEl.textContent = 'Loading file...';
  applyFileEditorDisplayPrefs();
  renderFileEditorFooterActions();

  if (screen) {
    screen.classList.remove('closing');
    screen.style.display = 'flex';
  }

  const qPath = shellSingleQuote(filePath);
  const cmd = `F=${qPath}; ` +
    `if [ ! -e "$F" ]; then echo "__OPS_FILE_ERR__:NOT_FOUND"; exit 0; fi; ` +
    `if [ -d "$F" ]; then echo "__OPS_FILE_ERR__:IS_DIR"; exit 0; fi; ` +
    `SZ=$(wc -c < "$F" 2>/dev/null | tr -d ' '); ` +
    `if [ "\${SZ:-0}" -gt 524288 ]; then echo "__OPS_FILE_ERR__:TOO_LARGE:$SZ"; exit 0; fi; ` +
    `NUL=$(head -c 8192 "$F" 2>/dev/null | LC_ALL=C tr -dc '\\000' | wc -c | tr -d ' '); ` +
    `if [ "\${NUL:-0}" -gt 0 ]; then echo "__OPS_FILE_ERR__:BINARY"; exit 0; fi; ` +
    `cat "$F"`;

  const res = await runSSHCommand(cmd);
  if (reloadBtn) reloadBtn.classList.remove('is-spinning');
  if (!_fileEditorState.isOpen || _fileEditorState.requestSeq !== reqId) return;

  const out = res.stdout || '';

  if (out.startsWith('__OPS_FILE_ERR__:')) {
    const errParts = out.trim().split(':');
    const errCode = errParts[1];
    if (errCode === 'IS_DIR') {
      closeFileEditor(true);
      await openFolderInFiles(filePath);
      return;
    }
    if (errCode === 'BINARY' || errCode === 'NOT_FOUND' || errCode === 'TOO_LARGE') {
      const sizeBytes = parseInt(errParts[2] || '0', 10);
      const reason = errCode === 'BINARY'
        ? 'This file is a compiled binary or non-text file and cannot be edited as plain text.'
        : (errCode === 'TOO_LARGE'
          ? `This file (${sizeBytes > 0 ? formatBytes(sizeBytes) : '> 512 KB'}) exceeds the 512 KB inline editor limit.`
          : 'This file was not found on the remote server.');
      if (loadingView) loadingView.style.display = 'none';
      if (errorView) {
        errorView.innerHTML = `
          <div class="file-editor-error-card">
            <div class="file-editor-error-title">Cannot Edit ${escapeHtml(fileName)}</div>
            <div class="editor-path-bar" style="margin-bottom:0;">
              <span class="editor-path-text">${escapeHtml(filePath)}</span>
            </div>
            <p class="file-editor-error-msg">${escapeHtml(reason)}</p>
            <div class="pm2-sheet-grid">
              ${errCode === 'TOO_LARGE' ? `<button type="button" class="pm2-sheet-btn full-span" onclick="switchFileEditorToLogs()">${UI_ICONS.logs} View Tail in Log Viewer</button>` : ''}
              ${parentDir ? `<button type="button" class="pm2-sheet-btn full-span" onclick="openFolderInFiles(${escapeHtml(JSON.stringify(parentDir))})">${UI_ICONS.folder} Browse Folder (${escapeHtml(parentDir)})</button>` : ''}
              ${options.pm2Id !== undefined && parentDir ? `
                <button type="button" class="pm2-sheet-btn" onclick="openRemoteFileEditor(${escapeHtml(JSON.stringify(parentDir + '/package.json'))}, { pm2Id: ${Number(options.pm2Id)}, pm2Name: ${escapeHtml(JSON.stringify(options.pm2Name || ''))} })">${UI_ICONS.codeFile} package.json</button>
                <button type="button" class="pm2-sheet-btn" onclick="openRemoteFileEditor(${escapeHtml(JSON.stringify(parentDir + '/ecosystem.config.js'))}, { pm2Id: ${Number(options.pm2Id)}, pm2Name: ${escapeHtml(JSON.stringify(options.pm2Name || ''))} })">${UI_ICONS.codeFile} ecosystem.config.js</button>
              ` : ''}
            </div>
          </div>
        `;
        errorView.style.display = 'flex';
      }
      if (statusEl) {
        statusEl.textContent = errCode === 'TOO_LARGE' && sizeBytes > 0 ? `Too large (${formatBytes(sizeBytes)})` : errCode.replace('_', ' ');
      }
      renderFileEditorFooterActions();
      return;
    }
  }

  if (!res.success && res.exitCode !== 0 && !out) {
    if (loadingView) loadingView.style.display = 'none';
    if (errorView) {
      errorView.innerHTML = `
        <div class="file-editor-error-card">
          <div class="file-editor-error-title">Failed to Open ${escapeHtml(fileName)}</div>
          <div class="editor-path-bar" style="margin-bottom:0;">
            <span class="editor-path-text">${escapeHtml(filePath)}</span>
          </div>
          <p class="file-editor-error-msg">${escapeHtml(res.stderr || 'Permission denied or SSH command failed.')}</p>
          <div class="pm2-sheet-grid">
            <button type="button" class="pm2-sheet-btn full-span" onclick="reloadActiveFileEditor()">${UI_ICONS.restart} Retry</button>
            ${parentDir ? `<button type="button" class="pm2-sheet-btn full-span" onclick="openFolderInFiles(${escapeHtml(JSON.stringify(parentDir))})">${UI_ICONS.folder} Browse Folder (${escapeHtml(parentDir)})</button>` : ''}
          </div>
        </div>
      `;
      errorView.style.display = 'flex';
    }
    if (statusEl) statusEl.textContent = 'Read failed';
    renderFileEditorFooterActions();
    return;
  }

  _fileEditorState.originalContent = out;
  _fileEditorState.isDirty = false;
  _fileEditorState.isEditable = true;

  if (loadingView) loadingView.style.display = 'none';
  if (errorView) errorView.style.display = 'none';
  if (textarea) {
    textarea.value = out;
    textarea.style.display = 'block';
    textarea.scrollTop = 0;
  }
  applyFileEditorDisplayPrefs();
  updateFileEditorDirtyUI('Loaded');
  renderFileEditorFooterActions();
}

async function saveRemoteFileContent(restartPM2 = false) {
  const ctx = _activeFileEditorCtx;
  if (!ctx || !ctx.filePath || !_fileEditorState.isEditable || _fileEditorState.isSaving) return;
  const contentEl = document.getElementById('fileEditorContent');
  if (!contentEl) return;
  const content = contentEl.value;
  const reqId = _fileEditorState.requestSeq;

  _fileEditorState.isSaving = true;
  renderFileEditorFooterActions();
  updateFileEditorDirtyUI();
  showToast(`Saving ${ctx.fileName}...`);

  const eofMarker = `__OPSDECK_EOF_${Date.now()}__`;
  const res = await runSSHCommand(`cat << '${eofMarker}' > ${shellSingleQuote(ctx.filePath)}\n${content}\n${eofMarker}`);

  if (_fileEditorState.requestSeq === reqId) {
    _fileEditorState.isSaving = false;
  }

  if (res.exitCode !== 0) {
    if (_fileEditorState.isOpen && _fileEditorState.requestSeq === reqId) {
      renderFileEditorFooterActions();
      updateFileEditorDirtyUI();
    }
    showToast(`Failed to save ${ctx.fileName}: ${res.stderr || 'Permission denied'}`, 'error');
    return false;
  }

  if (_fileEditorState.isOpen && _fileEditorState.requestSeq === reqId) {
    _fileEditorState.originalContent = content;
    _fileEditorState.isDirty = false;
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    updateFileEditorDirtyUI(`Saved ${timeStr}`);
    renderFileEditorFooterActions();
  }

  if (restartPM2 && ctx.pm2Id !== undefined && ctx.pm2Id !== null) {
    showToast(`Saved ${ctx.fileName}, restarting ${ctx.pm2Name || ctx.pm2Id}...`);
    await executePM2Control(ctx.pm2Id, 'restart', ctx.pm2Name || String(ctx.pm2Id));
  } else {
    showToast(`Saved ${ctx.fileName}`, 'success');
  }

  if (ctx.fromFilesTab || appState.currentTab === 'files') {
    await fetchLiveFiles();
    renderFiles();
  }
  return true;
}

function confirmExecuteShellFile(filePath, fileName, defaultArgs = '') {
  if (!appState.isConnected) {
    showToast('Connect to a server first', 'warning');
    return;
  }
  if (!filePath) return;
  const displayName = fileName || filePath.split('/').pop() || 'script.sh';
  const parentDir = getParentDirPath(filePath);
  openModal(`Execute ${displayName}`, `
    <form onsubmit="submitExecuteShellFile(event, ${escapeHtml(JSON.stringify(filePath))}, ${escapeHtml(JSON.stringify(displayName))})">
      <div class="exec-modal-meta">
        <div class="exec-modal-path font-mono">${escapeHtml(filePath)}</div>
        <span class="badge badge-online">.sh</span>
      </div>
      <div class="mono-sub" style="margin-bottom:10px;">Working directory: <span class="font-mono">${escapeHtml(parentDir)}</span></div>
      <div class="form-group">
        <label>Arguments <span class="text-muted font-normal">(optional)</span></label>
        <input type="text" id="shExecArgsInput" class="form-input font-mono" value="${escapeHtml(defaultArgs)}" placeholder="e.g. --env production">
      </div>
      <div class="confirm-dialog-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">${UI_ICONS.play} Execute Script</button>
      </div>
    </form>
  `);
}

function submitExecuteShellFile(e, filePath, fileName) {
  e.preventDefault();
  const args = (document.getElementById('shExecArgsInput')?.value || '').trim();
  executeShellFile(filePath, fileName, args);
}

async function executeShellFile(filePath, fileName, argsStr = '') {
  if (!appState.isConnected || !filePath) {
    showToast('Connect to a server first', 'warning');
    return;
  }
  const displayName = fileName || filePath.split('/').pop() || 'script.sh';
  const parentDir = getParentDirPath(filePath);
  const cleanArgs = String(argsStr || '').trim();

  recordRecentAction({
    id: `sh:${filePath}${cleanArgs ? `:${cleanArgs}` : ''}`,
    type: 'sh_exec',
    title: `Run ${displayName}`,
    subtitle: cleanArgs ? `${parentDir} • ${cleanArgs}` : parentDir,
    category: 'terminal',
    params: { filePath, fileName: displayName, dirPath: parentDir, args: cleanArgs }
  });

  const qDir = shellSingleQuote(parentDir);
  const qPath = shellSingleQuote(filePath);
  const argSuffix = cleanArgs ? ` ${cleanArgs}` : '';
  const cmd = [
    `set +e`,
    `cd ${qDir} || { echo "Cannot cd to ${parentDir}"; exit 1; }`,
    buildRemotePathSetup('pm2'),
    `F=${qPath}`,
    `if [ ! -f "$F" ]; then echo "Script not found: $F"; exit 127; fi`,
    `if [ -x "$F" ]; then`,
    `  "$F"${argSuffix} 2>&1`,
    `elif command -v bash >/dev/null 2>&1; then`,
    `  bash "$F"${argSuffix} 2>&1`,
    `else`,
    `  sh "$F"${argSuffix} 2>&1`,
    `fi`
  ].join('\n');

  const sessionId = ++_deployModalSessionId;
  const startedAt = Date.now();
  const rerunExpr = `executeShellFile(${escapeHtml(JSON.stringify(filePath))}, ${escapeHtml(JSON.stringify(displayName))}, ${escapeHtml(JSON.stringify(cleanArgs))})`;

  renderDeployResultModal({
    sessionId,
    title: `Run • ${displayName}`,
    pathLabel: cleanArgs ? `${filePath} ${cleanArgs}` : filePath,
    subtitle: `Working dir: ${parentDir}`,
    running: true,
    success: true,
    output: `Executing ${displayName}...`,
    onRerunExpr: rerunExpr
  });

  const res = await runSSHCommand(cmd, { timeoutMs: 240000 });
  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  const ok = !!res && res.exitCode === 0;
  const out = stripAnsiCodes([res.stdout, res.stderr, res.error].filter(Boolean).join('\n')).trim()
    || (ok ? `Completed with exit code 0 (${elapsedSec}s)` : `Exited with code ${res.exitCode ?? 1}`);

  renderDeployResultModal({
    sessionId,
    title: `Run • ${displayName}`,
    pathLabel: cleanArgs ? `${filePath} ${cleanArgs}` : filePath,
    subtitle: ok ? `Completed (exit 0) in ${elapsedSec}s` : `Failed (exit ${res.exitCode ?? 1}) in ${elapsedSec}s`,
    running: false,
    success: ok,
    output: out,
    onRerunExpr: rerunExpr
  });
  showToast(ok ? `${displayName} finished (${elapsedSec}s)` : `${displayName} exited with code ${res.exitCode ?? 1}`, ok ? 'success' : 'error');
}

function createFileModal() {
  openModal('Create New File', `
    <div class="form-group">
      <label>File Name</label>
      <input type="text" id="newFileName" class="form-input" placeholder="e.g. config.json">
    </div>
    <button class="btn btn-primary btn-block" onclick="createNewFile()">Create File</button>
  `);
}

async function createNewFile() {
  const name = document.getElementById('newFileName').value.trim();
  if (name) {
    const filePath = (appState.currentPath.endsWith('/') ? appState.currentPath : appState.currentPath + '/') + name;
    await runSSHCommand(`touch "${filePath}"`);
    closeModal();
    await fetchLiveFiles();
    renderFiles();
    showToast(`Created ${name}`);
  }
}

function createDirectoryModal() {
  openModal('Create Folder', `
    <div class="form-group">
      <label>Folder Name</label>
      <input type="text" id="newFolderName" class="form-input" placeholder="e.g. assets">
    </div>
    <button class="btn btn-primary btn-block" onclick="createNewFolder()">Create Folder</button>
  `);
}

async function createNewFolder() {
  const name = document.getElementById('newFolderName').value.trim();
  if (name) {
    const dirPath = (appState.currentPath.endsWith('/') ? appState.currentPath : appState.currentPath + '/') + name;
    await runSSHCommand(`mkdir -p "${dirPath}"`);
    closeModal();
    await fetchLiveFiles();
    renderFiles();
    showToast(`Created folder ${name}`);
  }
}

function deleteFileItem(name) {
  showConfirmModal({
    title: 'Delete Item',
    message: `Permanently delete "${name}" from the remote server?`,
    confirmText: 'Delete',
    danger: true,
    onConfirm: async () => {
      const itemPath = (appState.currentPath.endsWith('/') ? appState.currentPath : appState.currentPath + '/') + name;
      const res = await runSSHCommand(`rm -rf ${shellSingleQuote(itemPath)}`);
      await fetchLiveFiles();
      renderFiles();
      showToast(res.exitCode === 0 ? `Deleted ${name}` : `Failed to delete ${name}`, res.exitCode !== 0 ? 'error' : 'success');
    }
  });
}

// 3. Projects
let _projectsFetchPromise = null;

async function fetchLiveProjects() {
  if (!appState.isConnected) return;
  if (_projectsFetchPromise) return _projectsFetchPromise;

  _projectsFetchPromise = (async () => {
    const cmd = `${buildRemotePathSetup('git')}find /var/www /home "$HOME" -maxdepth 3 \\( -name Library -o -name node_modules -o -name .Trash -o -name .cache \\) -prune -o -name ".git" -print 2>/dev/null | head -n 20 | while IFS= read -r g; do d=$(dirname "$g"); b=$(git -C "$d" branch --show-current 2>/dev/null || echo "main"); printf "%s|%s\\n" "$d" "$b"; done`;
    const gitRes = await runSSHCommand(cmd);
    if (!gitRes.success && !gitRes.stdout && appState.projectsLoaded) return;

    const projList = [];
    const seenDirs = new Set();
    (gitRes.stdout || '').split('\n').map(l => l.trim()).filter(Boolean).forEach(line => {
      const sep = line.lastIndexOf('|');
      const projDir = sep >= 0 ? line.slice(0, sep) : line;
      const branch = sep >= 0 ? (line.slice(sep + 1).trim() || 'main') : 'main';
      if (!projDir || seenDirs.has(projDir)) return;
      seenDirs.add(projDir);
      const name = projDir.split('/').pop() || 'Project';
      projList.push({
        id: 'proj-' + hashStableKey(projDir),
        name,
        path: projDir,
        status: 'online',
        branch,
        repo: projDir,
        lastDeploy: 'Active'
      });
    });

    if (projList.length === 0) {
      projList.push({
        id: 'p-varwww',
        name: 'Web Server Directory',
        path: '/var/www/html',
        status: 'online',
        branch: 'main',
        repo: 'System Web Root',
        lastDeploy: 'Live'
      });
    }

    appState.projects = projList;
    appState.projectsLoaded = true;
  })();

  try {
    await _projectsFetchPromise;
  } finally {
    _projectsFetchPromise = null;
  }
}

function createProjectCardEl() {
  const card = document.createElement('div');
  card.className = 'project-card';
  card.innerHTML = `
    <div class="item-header">
      <div>
        <div class="item-title"></div>
        <div class="item-sub proj-path-sub"></div>
      </div>
      <span class="badge"></span>
    </div>
    <div class="item-sub proj-repo-sub" style="margin-top: 4px;"></div>
    <div class="item-controls">
      <button type="button" class="btn btn-sm btn-secondary proj-btn-pull">${UI_ICONS.git} Git Pull</button>
      <button type="button" class="btn btn-sm btn-secondary proj-btn-logs">${UI_ICONS.logs} Logs</button>
    </div>
  `;
  return card;
}

function updateProjectCardEl(card, p) {
  const isOnline = p.status === 'online';
  setElTextIfChanged(card.querySelector('.item-title'), p.name);
  const subEl = card.querySelector('.proj-path-sub');
  const nextSubSig = `${p.path}|${p.branch}`;
  if (subEl && subEl.dataset.sig !== nextSubSig) {
    subEl.dataset.sig = nextSubSig;
    subEl.innerHTML = `${escapeHtml(p.path)} • Branch: <span style="color:var(--accent-cyan)">${escapeHtml(p.branch)}</span>`;
  }
  const badgeEl = card.querySelector('.badge');
  const nextBadgeClass = `badge ${isOnline ? 'badge-online' : 'badge-stopped'}`;
  if (badgeEl) {
    if (badgeEl.className !== nextBadgeClass) badgeEl.className = nextBadgeClass;
    setElTextIfChanged(badgeEl, p.status);
  }
  setElTextIfChanged(card.querySelector('.proj-repo-sub'), `Repo/Path: ${p.repo}`);
  const pullBtn = card.querySelector('.proj-btn-pull');
  if (pullBtn) pullBtn.onclick = () => pullProjectGit(p.id);
  const logsBtn = card.querySelector('.proj-btn-logs');
  if (logsBtn) logsBtn.onclick = () => viewProjectLogs(p.name, p.path);
}

function renderProjects() {
  const container = document.getElementById('projectsContainer');
  reconcileKeyedList(
    container,
    appState.projects,
    (p) => p.path,
    createProjectCardEl,
    updateProjectCardEl,
    renderEmptyState('No projects registered', 'Add a project directory to pull updates and inspect logs.')
  );
}

async function runProjectGitPull(name, path, branch = 'main') {
  if (!path) return;
  recordRecentAction({
    id: `git_pull:${path}`,
    type: 'project_git_pull',
    title: `Git Pull ${name}`,
    subtitle: `Deploy • ${branch}`,
    category: 'deploy',
    params: { projectName: name, path, branch }
  });
  showToast(`Pulling git updates for ${name}...`, 'info');
  const res = await runSSHCommand(`cd ${shellSingleQuote(path)} && git pull origin ${shellSingleQuote(branch)} 2>&1`);
  const output = (res.stdout || res.stderr || 'Complete').trim();
  openModal(`Git Pull (${name})`, `<pre class="form-input font-mono" style="height: 220px; overflow-y: auto; font-size:11.5px;">${escapeHtml(output)}</pre>`);
  showToast(res.exitCode === 0 ? `Updated ${name}` : `Git pull finished with warnings`, res.exitCode === 0 ? 'success' : 'warning');
}

async function pullProjectGit(id) {
  const p = appState.projects.find(x => x.id === id);
  if (p) {
    await runProjectGitPull(p.name, p.path, p.branch || 'main');
  }
}

async function viewProjectLogs(name, path) {
  if (!path) {
    showToast('Project path is unavailable', 'warning');
    return;
  }
  await openLogViewer({
    mode: 'project',
    title: name || 'Project Logs',
    subtitle: `Project • ${path}`,
    badge: 'PROJECT',
    badgeClass: 'is-project',
    projectName: name || 'Project',
    projectPath: path
  });
}

function openAddProjectModal() {
  openModal('Add Project', `
    <div class="form-group">
      <label>Project Name</label>
      <input type="text" id="projName" class="form-input" placeholder="My Web App">
    </div>
    <div class="form-group">
      <label>Server Directory Path</label>
      <input type="text" id="projPath" class="form-input" value="/var/www/my-app">
    </div>
    <button class="btn btn-primary btn-block" onclick="saveNewProject()">Register Project</button>
  `);
}

function saveNewProject() {
  const name = document.getElementById('projName').value.trim();
  const path = document.getElementById('projPath').value.trim();
  if (name && path) {
    appState.projects.unshift({ id: 'p-' + Date.now(), name, path, repo: path, status: 'online', branch: 'main', lastDeploy: 'Just now' });
    renderProjects();
    closeModal();
    showToast(`Added project ${name}`);
  }
}

// 4. PM2
const PM2_SYSTEM_ENV_PREFIXES = [
  'PM2_', 'npm_', 'NVM_', 'VOLTA_', 'FNM_', 'HOMEBREW_', 'XDG_', 'SSH_', 'LC_', 'LS_COLORS'
];
const PM2_SYSTEM_ENV_KEYS = new Set([
  'PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TERM', 'SHLVL', 'PWD', 'OLDPWD', 'LANG', 'TMPDIR', '_',
  'axm_actions', 'axm_options', 'axm_monitor', 'vizion', 'automation', 'autorestart', 'treekill',
  'pmx', 'km_link', 'unique_id', 'namespace', 'versioning', 'exec_mode', 'exec_interpreter',
  'pm_exec_path', 'pm_cwd', 'pm_out_log_path', 'pm_err_log_path', 'pm_pid_path', 'pm_id',
  'pm_uptime', 'status', 'restart_time', 'unstable_restarts', 'created_at', 'watch', 'merge_logs',
  'instances', 'node_args', 'args', 'name', 'env', 'username', 'windowsHide', 'kill_retry_time',
  'node_version', 'version', 'exit_code', 'filter_env', 'env_production', 'vizion_running'
]);

function isSystemPM2EnvKey(key) {
  if (!key) return true;
  if (PM2_SYSTEM_ENV_KEYS.has(key)) return true;
  return PM2_SYSTEM_ENV_PREFIXES.some(prefix => key.startsWith(prefix));
}

function getPM2Proc(procId) {
  return appState.pm2.find(x => Number(x.id) === Number(procId)) || null;
}

async function fetchLivePM2() {
  const res = await runPM2Command(
    `PM2_DIR="\${PM2_HOME:-$HOME/.pm2}"; ` +
    `echo "===PM2_JUNK==="; ` +
    `du -sh "$PM2_DIR/logs" 2>/dev/null | awk '{print $1}' || echo "0 B"; ` +
    `echo "===PM2_JSON==="; ` +
    `pm2 jlist 2>&1`
  );
  const stdout = res.stdout || '';
  const stderr = res.stderr || '';

  if (!res.success && !stdout && !stderr && appState.processesLoaded && appState.pm2.length > 0) {
    return;
  }

  if (stdout.includes('__PM2_NOT_FOUND__') || res.exitCode === 127) {
    appState.pm2 = [];
    appState.pm2Status = 'not_found';
    appState.pm2Error = 'PM2 binary not found in PATH, Homebrew, NVM, Volta, fnm, or global npm bins.';
    appState.pm2JunkSize = 'N/A';
    return;
  }

  const sections = splitTelemetrySections(stdout);
  const junkSizeLine = (sections.PM2_JUNK || []).map(l => l.trim()).filter(Boolean)[0];
  if (junkSizeLine) {
    appState.pm2JunkSize = junkSizeLine;
  }

  const jsonPayload = sections.PM2_JSON ? sections.PM2_JSON.join('\n') : stdout;
  const rawArr = extractJsonArray(jsonPayload);

  if (!rawArr) {
    appState.pm2 = [];
    appState.pm2Status = 'error';
    appState.pm2Error = (jsonPayload || stderr || 'Unable to parse PM2 process list').trim().slice(0, 300);
    return;
  }

  const pm2List = rawArr.map(p => {
    const env = p.pm2_env || {};
    const monit = p.monit || {};
    const execPath = env.pm_exec_path || '';
    const cwd = env.pm_cwd || (execPath && execPath.includes('/') ? getParentDirPath(execPath) : '');
    const execMode = String(env.exec_mode || 'fork_mode').replace(/_mode$/, '');
    const rawEnvObj = (env.env && typeof env.env === 'object') ? env.env : {};
    const envVars = {};
    Object.keys(rawEnvObj).forEach(k => {
      const v = rawEnvObj[k];
      if (v === null || v === undefined || typeof v === 'object') return;
      envVars[k] = String(v);
    });

    const rawId = (p.pm_id !== undefined && p.pm_id !== null) ? p.pm_id : env.pm_id;
    return {
      id: rawId,
      name: p.name || 'app',
      status: env.status || 'unknown',
      cpu: typeof monit.cpu === 'number' ? monit.cpu : (parseFloat(monit.cpu) || 0),
      memory: monit.memory ? Math.round(monit.memory / 1024 / 1024) : 0,
      uptime: env.pm_uptime && env.status === 'online' ? formatUptime(Date.now() - env.pm_uptime) : '—',
      restarts: env.restart_time || 0,
      pid: p.pid || 0,
      execPath,
      cwd,
      execMode,
      instances: env.instances || 1,
      interpreter: env.exec_interpreter || '',
      nodeVersion: env.node_version || '',
      args: Array.isArray(env.args) ? env.args.join(' ') : (env.args || ''),
      watch: Boolean(env.watch),
      envVars,
      outLog: env.pm_out_log_path || '',
      errLog: env.pm_err_log_path || ''
    };
  });

  appState.pm2 = pm2List;
  appState.pm2Status = 'ok';
  appState.pm2Error = '';
}

function formatUptime(ms) {
  if (!ms || ms <= 0) return '0s';
  const sec = Math.floor(ms / 1000);
  const min = Math.floor(sec / 60);
  const hr = Math.floor(min / 60);
  const day = Math.floor(hr / 24);
  if (day > 0) return `${day}d ${hr % 24}h`;
  if (hr > 0) return `${hr}h ${min % 60}m`;
  if (min > 0) return `${min}m ${sec % 60}s`;
  return `${sec}s`;
}

function createPM2CardEl() {
  const card = document.createElement('div');
  card.className = 'pm2-card';
  card.innerHTML = `
    <div class="pm2-card-header">
      <div class="pm2-header-left">
        <div class="pm2-title-row">
          <span class="pm2-status-slot"></span>
          <span class="pm2-id-pill"></span>
          <span class="pm2-app-name"></span>
        </div>
        <div class="pm2-offline-sub" style="display:none;"></div>
      </div>
      <div class="pm2-top-actions"></div>
    </div>
    <div class="pm2-stats-grid">
      <div class="stat-box"><span class="stat-lbl">CPU</span><span class="stat-val pm2-cpu" style="color:var(--accent-cyan);"></span></div>
      <div class="stat-box"><span class="stat-lbl">RAM</span><span class="stat-val pm2-mem" style="color:var(--text-info-accent);"></span></div>
      <div class="stat-box"><span class="stat-lbl">Uptime</span><span class="stat-val pm2-uptime" style="color:var(--text-success-accent);"></span></div>
      <div class="stat-box"><span class="stat-lbl">Restarts</span><span class="stat-val pm2-restarts" style="color:var(--accent-warning);"></span></div>
    </div>
  `;
  return card;
}

function updatePM2CardEl(card, p) {
  const isOnline = p.status === 'online';
  const pid = Number(p.id);
  const targetArg = Number.isFinite(pid) ? String(pid) : escapeHtml(JSON.stringify(String(p.name || '')));

  card.classList.toggle('is-online', isOnline);
  card.classList.toggle('is-offline', !isOnline);

  setElTextIfChanged(card.querySelector('.pm2-id-pill'), `#${p.id}`);
  setElTextIfChanged(card.querySelector('.pm2-app-name'), p.name);

  // Compact status dot next to title; show status label subtext only when not online
  const statusSlot = card.querySelector('.pm2-status-slot');
  const offlineSub = card.querySelector('.pm2-offline-sub');
  const statusSig = `${isOnline ? 'online' : p.status}`;
  if (statusSlot && statusSlot.dataset.statusSig !== statusSig) {
    statusSlot.dataset.statusSig = statusSig;
    if (isOnline) {
      statusSlot.innerHTML = `<span class="pm2-dot pm2-dot-online is-live" title="Online" aria-label="Online"></span>`;
    } else {
      const isWarn = /launching|stopping|waiting/i.test(p.status);
      const dotCls = isWarn ? 'pm2-dot-warn' : 'pm2-dot-offline';
      statusSlot.innerHTML = `<span class="pm2-dot ${dotCls}" title="${escapeHtml(p.status)}" aria-label="${escapeHtml(p.status)}"></span>`;
    }
  }
  if (offlineSub) {
    if (isOnline) {
      offlineSub.style.display = 'none';
      offlineSub.textContent = '';
    } else {
      const isWarn = /launching|stopping|waiting/i.test(p.status);
      offlineSub.style.display = 'inline-block';
      offlineSub.className = `pm2-offline-sub ${isWarn ? 'is-warn' : 'is-err'}`;
      setElTextIfChanged(offlineSub, p.status || 'stopped');
    }
  }

  setElTextIfChanged(card.querySelector('.pm2-cpu'), `${p.cpu}%`);
  setElTextIfChanged(card.querySelector('.pm2-mem'), `${p.memory} MB`);
  setElTextIfChanged(card.querySelector('.pm2-uptime'), p.uptime || '—');
  setElTextIfChanged(card.querySelector('.pm2-restarts'), `${p.restarts}`);

  const topActionsEl = card.querySelector('.pm2-top-actions');
  const deployKey = String(p.id ?? p.name ?? '');
  const isDeploying = _deployingPM2.has(deployKey) || _deployingPM2.has(String(p.name || ''));
  const ctrlSig = `${targetArg}:${isOnline ? '1' : '0'}:${isDeploying ? '1' : '0'}`;
  if (topActionsEl && topActionsEl.dataset.ctrlSig !== ctrlSig) {
    topActionsEl.dataset.ctrlSig = ctrlSig;
    const deployBtn = `<button type="button" class="pm2-icon-btn is-deploy${isDeploying ? ' is-spinning' : ''}" onclick="deployPM2Process(${targetArg})" title="${isDeploying ? `Deploying ${escapeHtml(p.name)}...` : `Deploy ${escapeHtml(p.name)}`}" aria-label="Deploy ${escapeHtml(p.name)}" ${isDeploying ? 'disabled' : ''}>${UI_ICONS.zap}</button>`;
    const primaryIcons = isOnline
      ? `<button type="button" class="pm2-icon-btn" onclick="controlPM2(${targetArg}, 'restart')" title="Restart ${escapeHtml(p.name)}" aria-label="Restart">${UI_ICONS.restart}</button>
         <button type="button" class="pm2-icon-btn is-danger" onclick="controlPM2(${targetArg}, 'stop')" title="Stop ${escapeHtml(p.name)}" aria-label="Stop">${UI_ICONS.stop}</button>`
      : `<button type="button" class="pm2-icon-btn is-primary" onclick="controlPM2(${targetArg}, 'start')" title="Start ${escapeHtml(p.name)}" aria-label="Start">${UI_ICONS.play}</button>`;
    topActionsEl.innerHTML = deployBtn + primaryIcons +
      `<button type="button" class="pm2-icon-btn" onclick="viewPM2Logs(${targetArg})" title="Logs ${escapeHtml(p.name)}" aria-label="Logs">${UI_ICONS.logs}</button>
       <button type="button" class="pm2-icon-btn pm2-icon-more" onclick="openPM2MoreModal(${targetArg})" title="More options" aria-label="More options">${UI_ICONS.more}</button>`;
  }
}

function updatePM2OverviewBar() {
  const countsEl = document.getElementById('pm2OverviewCounts');
  const junkEl = document.getElementById('pm2JunkSize');
  const searchRow = document.getElementById('pm2SearchRow');

  if (junkEl && appState.pm2JunkSize && junkEl.textContent !== appState.pm2JunkSize) {
    junkEl.textContent = appState.pm2JunkSize;
  }

  if (searchRow) {
    searchRow.style.display = (appState.isConnected && appState.pm2.length > 0) ? 'block' : 'none';
  }

  if (!countsEl) return;
  if (!appState.isConnected) {
    countsEl.innerHTML = 'PM2 Process Manager';
    return;
  }
  const total = appState.pm2.length;
  if (total === 0) {
    countsEl.innerHTML = appState.processesLoaded ? '0 PM2 processes' : 'Loading PM2...';
    return;
  }
  const onlineCount = appState.pm2.filter(p => p.status === 'online').length;
  const offlineCount = total - onlineCount;
  countsEl.innerHTML =
    `<span class="pm2-dot pm2-dot-online pm2-dot-sm"></span> <span>${onlineCount} online</span>` +
    (offlineCount > 0 ? `<span style="color:var(--text-muted)">•</span> <span class="pm2-dot pm2-dot-offline pm2-dot-sm"></span> <span>${offlineCount} offline</span>` : '');
}

function filterPM2List() {
  renderPM2();
}

function renderPM2() {
  const container = document.getElementById('pm2Container');
  updatePM2OverviewBar();
  if (!container) return;

  const setStaticState = (html) => {
    if (container.dataset.emptyState !== '1' || container.innerHTML !== html) {
      container.innerHTML = html;
      container.dataset.emptyState = '1';
    }
  };

  if (!appState.isConnected) {
    setStaticState(`<div style="text-align:center; padding:30px; color:var(--text-muted); font-size:12px;">Connect to a server to inspect PM2 processes.</div>`);
    return;
  }

  if (appState.pm2Status === 'not_found') {
    setStaticState(`
      <div class="pm2-card" style="text-align:center; padding:22px 16px;">
        <div class="item-title" style="margin-bottom:6px; justify-content:center;">PM2 Not Found on Server</div>
        <div class="item-sub" style="margin-bottom:12px;">${escapeHtml(appState.pm2Error || 'Install PM2 globally or ensure it is available in PATH / NVM / Homebrew.')}</div>
        <button class="btn btn-sm btn-primary" onclick="refreshPM2()">Retry Detection</button>
      </div>
    `);
    return;
  }

  if (appState.pm2Status === 'error') {
    setStaticState(`
      <div class="pm2-card" style="text-align:center; padding:22px 16px;">
        <div class="item-title" style="margin-bottom:6px; color:var(--text-danger-accent); justify-content:center;">PM2 Error</div>
        <div class="item-sub" style="margin-bottom:12px; word-break:break-word;">${escapeHtml(appState.pm2Error)}</div>
        <button class="btn btn-sm btn-primary" onclick="refreshPM2()">Retry</button>
      </div>
    `);
    return;
  }

  const searchEl = document.getElementById('pm2SearchInput');
  const query = searchEl ? searchEl.value.trim().toLowerCase() : '';
  const visibleItems = query
    ? appState.pm2.filter(p =>
        String(p.name || '').toLowerCase().includes(query) ||
        String(p.id).includes(query) ||
        String(p.execPath || '').toLowerCase().includes(query) ||
        String(p.cwd || '').toLowerCase().includes(query) ||
        String(p.status || '').toLowerCase().includes(query)
      )
    : appState.pm2;

  const emptyHtml = query && appState.pm2.length > 0
    ? renderEmptyState('No matching PM2 apps', 'Try clearing the filter or searching by process name, ID, or file path.')
    : renderEmptyState(
        appState.processesLoaded ? 'No active PM2 processes' : 'Loading PM2 processes...',
        appState.processesLoaded ? 'Run <code>pm2 start app.js</code> on your server to manage Node.js apps here.' : ''
      );

  reconcileKeyedList(
    container,
    visibleItems,
    (p) => String(p.id),
    createPM2CardEl,
    updatePM2CardEl,
    emptyHtml
  );
}

async function executePM2Control(target, action, displayName) {
  const allowed = ['start', 'stop', 'restart', 'reload', 'restart_env', 'delete', 'flush'];
  if (!allowed.includes(action)) return;
  const resolvedTarget = (target !== undefined && target !== null && String(target) !== '' && String(target) !== 'NaN')
    ? target
    : displayName;
  if (resolvedTarget === undefined || resolvedTarget === null || String(resolvedTarget) === '') {
    showToast(`Invalid PM2 target for ${action}`, 'error');
    return;
  }

  const label = displayName || String(resolvedTarget);
  const trackAction = action === 'restart_env' ? 'restart' : action;
  recordRecentAction({
    id: `pm2:${trackAction}:${label}`,
    type: 'pm2_control',
    title: `${capitalizeWord(trackAction)} ${label}`,
    subtitle: 'PM2 Process',
    category: 'pm2',
    params: { action: trackAction, procId: resolvedTarget, procName: label }
  });

  const buildCmd = (tgt) => {
    const qTarget = shellSingleQuote(String(tgt));
    return action === 'restart_env'
      ? `pm2 restart ${qTarget} --update-env </dev/null 2>&1`
      : `pm2 ${action} ${qTarget} </dev/null 2>&1`;
  };
  const isResOk = (r) => {
    const out = stripAnsiCodes((r && r.stdout) || '');
    return !!r && r.exitCode === 0 && !out.includes('__PM2_NOT_FOUND__') && !/\[PM2\]\[ERROR\]/i.test(out);
  };

  const verbLabel = action === 'restart_env' ? 'restart --update-env' : action;
  showToast(`Executing pm2 ${verbLabel} ${label}...`);

  let res = await runPM2Command(buildCmd(resolvedTarget));
  const sudoEnabled = !!(appState.activeServer && appState.activeServer.useSudo && appState.activeServer.user !== 'root');

  if (!isResOk(res) && sudoEnabled) {
    const altSudo = !(appState.pm2UseSudo === true);
    const altRes = await runPM2Command(buildCmd(resolvedTarget), { forceSudo: altSudo });
    if (isResOk(altRes)) {
      appState.pm2UseSudo = altSudo;
      res = altRes;
    }
  }

  if (!isResOk(res) && displayName && String(displayName) !== String(resolvedTarget)) {
    const cleanAttempt = stripAnsiCodes((res && (res.stdout || res.stderr)) || '');
    if (/not found|doesn'?t exist|unknown/i.test(cleanAttempt)) {
      const nameRes = await runPM2Command(buildCmd(displayName));
      if (isResOk(nameRes)) {
        res = nameRes;
      }
    }
  }

  await fetchLivePM2();
  renderPM2();
  const ok = isResOk(res);
  const errText = stripAnsiCodes((res && (res.stdout || res.stderr || res.error)) || '').trim();
  showToast(ok ? `PM2 ${label} ${verbLabel} completed` : (errText || `PM2 ${verbLabel} failed`), ok ? 'success' : 'error');
}

async function controlPM2(id, action) {
  const proc = getPM2Proc(id);
  const displayName = proc && proc.name ? proc.name : String(id);
  await executePM2Control(id, action, displayName);
}

function findMatchingGitTokenForDeploy(preferredHost = '') {
  const tokens = Array.isArray(appState.gitTokens) ? appState.gitTokens : [];
  if (tokens.length === 0) return null;
  const host = String(preferredHost || '').trim().toLowerCase();
  if (host) {
    const exact = tokens.find(t => String(t.host || '').trim().toLowerCase() === host);
    if (exact) return exact;
  }
  return tokens.find(t => t.provider === 'github' && t.token) || tokens.find(t => !!t.token) || null;
}

function redactSecretsFromText(text, secrets = []) {
  let out = String(text || '');
  secrets.forEach(s => {
    const tok = String(s || '').trim();
    if (tok && tok.length >= 4) {
      out = out.split(tok).join('***');
    }
  });
  return out.replace(/https:\/\/[^/@:\s]+:[^/@\s]+@/g, 'https://***@');
}

let _deployModalSessionId = 0;

function renderDeployResultModal({ sessionId, title, pathLabel, subtitle, running, success, output, onRerunExpr, onLogsExpr }) {
  const modalOverlay = document.getElementById('modalOverlay');
  if (sessionId && sessionId !== _deployModalSessionId) return;
  if (!running && modalOverlay && !modalOverlay.classList.contains('active')) {
    // Still surface finished result modal cleanly so user sees completion
  }
  const statusPill = running
    ? `<span class="badge badge-warning">Running</span>`
    : `<span class="badge ${success ? 'badge-online' : 'badge-stopped'}">${success ? 'Succeeded' : 'Failed'}</span>`;
  const cleanOut = String(output || '').trim() || (running ? 'Running steps on server...' : 'No output');
  const escapedOutJson = escapeHtml(JSON.stringify(cleanOut));
  openModal(title, `
    <div class="exec-modal-meta">
      <div class="exec-modal-path font-mono">${escapeHtml(pathLabel)}</div>
      ${statusPill}
    </div>
    ${subtitle ? `<div class="mono-sub" style="margin-bottom:8px;">${escapeHtml(subtitle)}</div>` : ''}
    ${running ? `
      <div class="exec-running-banner">
        <span class="spinner"></span>
        <span>Executing on server — please wait...</span>
      </div>
    ` : ''}
    <pre class="form-input font-mono exec-output-pre">${escapeHtml(cleanOut)}</pre>
    <div class="pm2-sheet-grid" style="margin-top:10px;">
      <button type="button" class="pm2-sheet-btn" onclick="copyTextToClipboard(${escapedOutJson}, ok => showToast(ok ? 'Copied output' : 'Copy failed', ok ? 'success' : 'error'))">${UI_ICONS.copy} Copy Output</button>
      ${onLogsExpr ? `<button type="button" class="pm2-sheet-btn" onclick="closeModal(); ${onLogsExpr}">${UI_ICONS.logs} View Logs</button>` : (onRerunExpr ? `<button type="button" class="pm2-sheet-btn" onclick="${onRerunExpr}" ${running ? 'disabled' : ''}>${UI_ICONS.restart} Re-run</button>` : '')}
      ${onLogsExpr && onRerunExpr ? `<button type="button" class="pm2-sheet-btn" onclick="${onRerunExpr}" ${running ? 'disabled' : ''}>${UI_ICONS.restart} Deploy Again</button>` : ''}
      <button type="button" class="pm2-sheet-btn ${(!onLogsExpr && !onRerunExpr) || (onLogsExpr && onRerunExpr) ? '' : 'full-span'}" onclick="closeModal()">Close</button>
    </div>
  `);
}

async function deployPM2Process(procId, options = {}) {
  if (!appState.isConnected) {
    showToast('Connect to a server first', 'warning');
    return;
  }
  const proc = getPM2Proc(procId) || (options.procName ? appState.pm2.find(x => x.name === options.procName) : null);
  const procName = (proc && proc.name) || options.procName || String(procId);
  const resolvedTarget = proc ? String(proc.id) : (options.procName || String(procId));
  const deployKey = String(proc ? proc.id : procId);
  const projDir = (proc && (proc.cwd || (proc.execPath ? getParentDirPath(proc.execPath) : ''))) || options.cwd || '';

  if (!projDir) {
    showToast(`No project directory reported for ${procName}`, 'warning');
    return;
  }
  if (_deployingPM2.has(deployKey) || _deployingPM2.has(procName)) {
    showToast(`Deployment for ${procName} is already running`, 'info');
    return;
  }

  recordRecentAction({
    id: `pm2:deploy:${procName}`,
    type: 'pm2_deploy',
    title: `Deploy ${procName}`,
    subtitle: `PM2 • ${projDir}`,
    category: 'deploy',
    params: { procId: proc ? proc.id : procId, procName, cwd: projDir }
  });

  const tokenObj = findMatchingGitTokenForDeploy();
  const gitToken = tokenObj ? String(tokenObj.token || '').trim() : '';
  const gitUser = tokenObj ? String(tokenObj.username || 'x-access-token').trim() : 'x-access-token';
  const gitHost = tokenObj ? String(tokenObj.host || '').trim().toLowerCase() : '';

  const qDir = shellSingleQuote(projDir);
  const qTok = shellSingleQuote(gitToken);
  const qGitUser = shellSingleQuote(gitUser || 'x-access-token');
  const qGitHost = shellSingleQuote(gitHost);

  const buildCmd = [
    `set +e`,
    `cd ${qDir} || { echo "ERROR: Cannot cd to ${projDir}"; exit 1; }`,
    buildRemotePathSetup('pm2'),
    `export GIT_TERMINAL_PROMPT=0 GIT_ASKPASS=echo npm_config_progress=false`,
    `GH_TOK=${qTok}`,
    `GIT_USR=${qGitUser}`,
    `GIT_HST=${qGitHost}`,
    `pkg_fp() { cksum package.json package-lock.json yarn.lock pnpm-lock.yaml 2>/dev/null || true; }`,
    `echo "== Deploy ${procName} =="`,
    `echo "path: $(pwd)"`,
    `PKG_BEFORE=$(pkg_fp)`,
    `if git -c safe.directory='*' rev-parse --is-inside-work-tree >/dev/null 2>&1; then`,
    `  echo "== git pull =="`,
    `  BRANCH=$(git -c safe.directory='*' rev-parse --abbrev-ref HEAD 2>/dev/null || echo "main")`,
    `  ORIGIN=$(git -c safe.directory='*' remote get-url origin 2>/dev/null || true)`,
    `  echo "branch: $BRANCH"`,
    `  PULL_ST=0`,
    `  if [ -n "$GH_TOK" ] && case "$ORIGIN" in https://*|HTTPS://*) true;; *) false;; esac; then`,
    `    NO_SCHEME=\${ORIGIN#https://}`,
    `    NO_SCHEME=\${NO_SCHEME#HTTPS://}`,
    `    case "$NO_SCHEME" in *@*) NO_SCHEME=\${NO_SCHEME#*@};; esac`,
    `    AUTH_URL="https://$GIT_USR:$GH_TOK@$NO_SCHEME"`,
    `    PULL_OUT=$(git -c safe.directory='*' pull --ff-only "$AUTH_URL" "$BRANCH" 2>&1)`,
    `    PULL_ST=$?`,
    `  elif [ -z "$ORIGIN" ]; then`,
    `    PULL_OUT=$(git -c safe.directory='*' pull --ff-only 2>&1)`,
    `    PULL_ST=$?`,
    `  else`,
    `    PULL_OUT=$(git -c safe.directory='*' pull --ff-only origin "$BRANCH" 2>&1 || git -c safe.directory='*' pull --ff-only 2>&1)`,
    `    PULL_ST=$?`,
    `    if [ $PULL_ST -ne 0 ] && [ -n "$GH_TOK" ] && [ -n "$GIT_HST" ] && echo "$ORIGIN" | grep -qi "$GIT_HST"; then`,
    `      case "$ORIGIN" in`,
    `        git@*:*)`,
    `          NO_AT=\${ORIGIN#git@}`,
    `          HOST_PART=\${NO_AT%%:*}`,
    `          PATH_PART=\${NO_AT#*:}`,
    `          AUTH_URL="https://$GIT_USR:$GH_TOK@$HOST_PART/$PATH_PART"`,
    `          PULL_OUT=$(git -c safe.directory='*' pull --ff-only "$AUTH_URL" "$BRANCH" 2>&1)`,
    `          PULL_ST=$?`,
    `          ;;`,
    `      esac`,
    `    fi`,
    `  fi`,
    `  printf '%s\\n' "$PULL_OUT"`,
    `  if [ $PULL_ST -ne 0 ]; then`,
    `    echo "git pull failed (exit $PULL_ST)"`,
    `    exit $PULL_ST`,
    `  fi`,
    `else`,
    `  echo "== git pull == skipped (not a git repository)"`,
    `fi`,
    `PKG_AFTER=$(pkg_fp)`,
    `if [ -f package.json ]; then`,
    `  if [ "$PKG_BEFORE" != "$PKG_AFTER" ] || [ ! -d node_modules ]; then`,
    `    if [ -f pnpm-lock.yaml ] && command -v pnpm >/dev/null 2>&1; then`,
    `      echo "== pnpm install =="; pnpm install --frozen-lockfile 2>&1 || pnpm install 2>&1; ST=$?; [ $ST -eq 0 ] || exit $ST`,
    `    elif [ -f yarn.lock ] && command -v yarn >/dev/null 2>&1; then`,
    `      echo "== yarn install =="; yarn install 2>&1; ST=$?; [ $ST -eq 0 ] || exit $ST`,
    `    else`,
    `      echo "== npm install =="; npm install --no-audit --no-fund 2>&1; ST=$?; [ $ST -eq 0 ] || exit $ST`,
    `    fi`,
    `  else`,
    `    echo "== dependencies == skipped (lockfile unchanged)"`,
    `  fi`,
    `  if grep -q '"build"' package.json 2>/dev/null; then`,
    `    echo "== npm run build =="`,
    `    if [ -f pnpm-lock.yaml ] && command -v pnpm >/dev/null 2>&1; then pnpm run build 2>&1; elif [ -f yarn.lock ] && command -v yarn >/dev/null 2>&1; then yarn build 2>&1; else npm run build 2>&1; fi`,
    `    ST=$?; [ $ST -eq 0 ] || exit $ST`,
    `  else`,
    `    echo "== build == skipped (no build script)"`,
    `  fi`,
    `fi`
  ].join('\n');

  _deployingPM2.add(deployKey);
  _deployingPM2.add(procName);
  renderPM2();

  const sessionId = ++_deployModalSessionId;
  const startedAt = Date.now();
  const rerunExpr = `deployPM2Process(${escapeHtml(JSON.stringify(proc ? Number(proc.id) : procId))}, ${escapeHtml(JSON.stringify({ procName, cwd: projDir }))})`;
  const logsExpr = proc ? `viewPM2Logs(${Number(proc.id)})` : '';

  renderDeployResultModal({
    sessionId,
    title: `Deploy • ${procName}`,
    pathLabel: projDir,
    subtitle: 'Git pull → install deps → build → pm2 restart',
    running: true,
    success: true,
    output: 'Connecting and pulling latest changes...',
    onRerunExpr: rerunExpr,
    onLogsExpr: logsExpr
  });

  try {
    const buildRes = await runSSHCommand(buildCmd, { timeoutMs: 240000 });
    let combinedOut = stripAnsiCodes([buildRes.stdout, buildRes.stderr, buildRes.error].filter(Boolean).join('\n'));
    combinedOut = redactSecretsFromText(combinedOut, [gitToken]);

    if (buildRes.exitCode !== 0) {
      const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
      renderDeployResultModal({
        sessionId,
        title: `Deploy • ${procName}`,
        pathLabel: projDir,
        subtitle: `Failed at build/pull step (${elapsedSec}s)`,
        running: false,
        success: false,
        output: combinedOut || `Deploy failed with exit code ${buildRes.exitCode}`,
        onRerunExpr: rerunExpr,
        onLogsExpr: logsExpr
      });
      showToast(`Deploy failed for ${procName}`, 'error');
      return;
    }

    const restartCmd = `pm2 restart ${shellSingleQuote(resolvedTarget)} --update-env </dev/null 2>&1`;
    let pm2Res = await runPM2Command(restartCmd);
    const isPm2Ok = (r) => {
      const out = stripAnsiCodes((r && r.stdout) || '');
      return !!r && r.exitCode === 0 && !out.includes('__PM2_NOT_FOUND__') && !/\[PM2\]\[ERROR\]/i.test(out);
    };
    if (!isPm2Ok(pm2Res) && procName && procName !== resolvedTarget) {
      const alt = await runPM2Command(`pm2 restart ${shellSingleQuote(procName)} --update-env </dev/null 2>&1`);
      if (isPm2Ok(alt)) pm2Res = alt;
    }

    const pm2Out = stripAnsiCodes((pm2Res && (pm2Res.stdout || pm2Res.stderr || pm2Res.error)) || '').trim();
    const ok = isPm2Ok(pm2Res);
    const fullLog = `${combinedOut}\n\n== pm2 restart ${procName} --update-env ==\n${pm2Out || (ok ? 'Restarted' : 'PM2 restart failed')}`.trim();

    await fetchLivePM2();
    renderPM2();

    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
    renderDeployResultModal({
      sessionId,
      title: `Deploy • ${procName}`,
      pathLabel: projDir,
      subtitle: ok ? `Deployed in ${elapsedSec}s` : `PM2 restart failed (${elapsedSec}s)`,
      running: false,
      success: ok,
      output: fullLog,
      onRerunExpr: rerunExpr,
      onLogsExpr: logsExpr
    });
    showToast(ok ? `Deployed ${procName} (${elapsedSec}s)` : `Deploy failed restarting ${procName}`, ok ? 'success' : 'error');
  } finally {
    _deployingPM2.delete(deployKey);
    _deployingPM2.delete(procName);
    renderPM2();
  }
}

async function savePM2ProcessList() {
  showToast('Saving PM2 process list...');
  const res = await runPM2Command(`pm2 save </dev/null 2>&1`);
  const cleanOut = stripAnsiCodes((res && (res.stdout || res.stderr || res.error)) || '').trim();
  const ok = !!res && res.exitCode === 0 && !cleanOut.includes('__PM2_NOT_FOUND__');
  showToast(ok ? 'Saved PM2 process list' : (cleanOut || 'pm2 save failed'), !ok);
}

async function openPM2File(procId) {
  const proc = getPM2Proc(procId);
  if (!proc) return;
  if (proc.execPath) {
    await openRemoteFileEditor(proc.execPath, {
      pm2Id: Number(proc.id),
      pm2Name: proc.name,
      fallbackDir: proc.cwd || getParentDirPath(proc.execPath)
    });
    return;
  }
  if (proc.cwd) {
    await openFolderInFiles(proc.cwd);
    return;
  }
  showToast(`No entry file path reported for ${proc.name}`, 'warning');
}

async function openPM2Folder(procId) {
  const proc = getPM2Proc(procId);
  if (!proc) return;
  const dir = proc.cwd || (proc.execPath ? getParentDirPath(proc.execPath) : '');
  if (!dir) {
    showToast(`No working directory reported for ${proc.name}`, 'warning');
    return;
  }
  await openFolderInFiles(dir);
}

let _pm2EnvModalState = null;

async function openPM2EnvModal(procId) {
  const proc = getPM2Proc(procId);
  if (!proc) return;
  const cwd = proc.cwd || (proc.execPath ? getParentDirPath(proc.execPath) : '');
  const defaultEnvPath = cwd ? `${cwd === '/' ? '' : cwd}/.env` : '.env';

  showToast(`Loading environment for ${proc.name}...`);
  let discoveredFiles = [];
  let initialContent = '';
  let fileExists = false;

  if (cwd) {
    const qCwd = shellSingleQuote(cwd);
    const qDefault = shellSingleQuote(defaultEnvPath);
    const res = await runSSHCommand(
      `echo "===ENV_FILES==="; ` +
      `for f in ${qCwd}/.env*; do [ -f "$f" ] && printf '%s\\n' "$f"; done 2>/dev/null | head -n 12; ` +
      `echo "===ENV_CONTENT==="; ` +
      `if [ -f ${qDefault} ]; then echo "__ENV_EXISTS__"; cat ${qDefault}; else echo "__ENV_MISSING__"; fi`
    );
    const sections = splitTelemetrySections(res.stdout || '');
    discoveredFiles = (sections.ENV_FILES || []).map(l => l.trim()).filter(Boolean);
    const contentLines = sections.ENV_CONTENT || [];
    const firstMarker = (contentLines[0] || '').trim();
    if (firstMarker === '__ENV_EXISTS__') {
      fileExists = true;
      initialContent = contentLines.slice(1).join('\n');
    } else if (firstMarker === '__ENV_MISSING__') {
      fileExists = false;
      initialContent = '';
    } else {
      initialContent = contentLines.join('\n');
    }
  }

  if (defaultEnvPath && !discoveredFiles.includes(defaultEnvPath)) {
    discoveredFiles.unshift(defaultEnvPath);
  }

  _pm2EnvModalState = {
    procId: Number(proc.id),
    procName: proc.name,
    cwd,
    activeTab: 'file',
    activeEnvFilePath: defaultEnvPath,
    discoveredFiles,
    envContent: initialContent,
    fileExists,
    showSystemVars: false,
    stagedRuntimeVars: {}
  };

  renderPM2EnvModal();
}

function renderPM2EnvModal() {
  const st = _pm2EnvModalState;
  if (!st) return;
  const proc = getPM2Proc(st.procId);
  const envVars = (proc && proc.envVars) ? proc.envVars : {};

  const chipsHtml = st.discoveredFiles.map(fp => {
    const name = fp.split('/').pop() || fp;
    const isActive = fp === st.activeEnvFilePath;
    return `<button type="button" class="env-file-chip ${isActive ? 'active' : ''}" onclick="switchPM2EnvFile(${escapeHtml(JSON.stringify(fp))})">${escapeHtml(name)}</button>`;
  }).join('');

  const allKeys = Object.keys(envVars).sort();
  const visibleKeys = st.showSystemVars ? allKeys : allKeys.filter(k => !isSystemPM2EnvKey(k));
  const mergedKeys = Array.from(new Set([...visibleKeys, ...Object.keys(st.stagedRuntimeVars)])).sort();

  const runtimeRowsHtml = mergedKeys.length > 0
    ? mergedKeys.map(k => {
        const hasStaged = Object.prototype.hasOwnProperty.call(st.stagedRuntimeVars, k);
        const val = hasStaged ? st.stagedRuntimeVars[k] : (envVars[k] ?? '');
        return `
          <div class="pm2-env-row">
            <span class="pm2-env-key" title="${escapeHtml(k)}">${escapeHtml(k)}</span>
            <input type="text" class="pm2-env-val-input ${hasStaged ? 'is-dirty' : ''}" value="${escapeHtml(val)}" oninput="stagePM2RuntimeVar(${escapeHtml(JSON.stringify(k))}, this.value)">
          </div>
        `;
      }).join('')
    : `<div class="mono-sub" style="padding:10px; text-align:center;">No custom runtime env variables found. Add one above or edit the <code>.env</code> file.</div>`;

  const fileTabStyle = st.activeTab === 'file' ? 'block' : 'none';
  const runtimeTabStyle = st.activeTab === 'runtime' ? 'block' : 'none';

  openModal(`Env • ${st.procName}`, `
    <div class="segment-control" style="margin-bottom:10px;">
      <button type="button" class="segment-btn ${st.activeTab === 'file' ? 'active' : ''}" onclick="switchPM2EnvModalTab('file')">.env File</button>
      <button type="button" class="segment-btn ${st.activeTab === 'runtime' ? 'active' : ''}" onclick="switchPM2EnvModalTab('runtime')">PM2 Env (--update-env)</button>
    </div>

    <div style="display:${fileTabStyle};">
      ${chipsHtml ? `<div class="env-file-chips">${chipsHtml}</div>` : ''}
      <div class="form-group" style="margin-bottom:8px;">
        <label>Env File Path ${st.fileExists ? '' : '(will be created on save)'}</label>
        <div class="env-quick-add">
          <input type="text" id="pm2EnvFilePath" class="form-input font-mono" value="${escapeHtml(st.activeEnvFilePath)}" oninput="if(_pm2EnvModalState){_pm2EnvModalState.activeEnvFilePath=this.value;}">
          <button type="button" class="btn btn-sm btn-secondary" onclick="switchPM2EnvFile(document.getElementById('pm2EnvFilePath').value)">Load</button>
        </div>
      </div>
      <div class="env-quick-add">
        <input type="text" id="pm2DotEnvQuickKey" class="form-input font-mono" placeholder="KEY" style="flex:0.8;">
        <input type="text" id="pm2DotEnvQuickVal" class="form-input font-mono" placeholder="VALUE" style="flex:1.2;">
        <button type="button" class="btn btn-sm btn-secondary" onclick="upsertDotEnvQuickVar()">+ Set</button>
      </div>
      <div class="form-group" style="margin-bottom:4px;">
        <textarea id="pm2EnvFileContent" class="form-input font-mono" rows="8" placeholder="# Environment variables&#10;NODE_ENV=production&#10;PORT=3000" oninput="if(_pm2EnvModalState){_pm2EnvModalState.envContent=this.value;}">${escapeHtml(st.envContent)}</textarea>
      </div>
      <div class="modal-btn-row">
        <button type="button" class="btn btn-secondary" onclick="savePM2EnvFile(false)">Save .env</button>
        <button type="button" class="btn btn-primary" onclick="savePM2EnvFile(true)">Save & Restart</button>
      </div>
    </div>

    <div style="display:${runtimeTabStyle};">
      <div class="env-quick-add">
        <input type="text" id="pm2RuntimeNewKey" class="form-input font-mono" placeholder="NEW_KEY" style="flex:0.85;">
        <input type="text" id="pm2RuntimeNewVal" class="form-input font-mono" placeholder="VALUE" style="flex:1.15;">
        <button type="button" class="btn btn-sm btn-secondary" onclick="addPM2RuntimeVar()">+ Add</button>
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
        <span class="mono-sub">Updates PM2 process env & restarts with <code>--update-env</code></span>
        <button type="button" class="btn btn-sm btn-secondary" style="padding:3px 8px; font-size:10.5px;" onclick="togglePM2SystemEnvVars()">${st.showSystemVars ? 'Hide System' : 'Show System'}</button>
      </div>
      <div class="pm2-env-list">${runtimeRowsHtml}</div>
      <button type="button" class="btn btn-primary btn-block" onclick="applyPM2RuntimeEnv()">Apply & Restart (--update-env)</button>
    </div>
  `);
}

function switchPM2EnvModalTab(tab) {
  if (!_pm2EnvModalState) return;
  const contentEl = document.getElementById('pm2EnvFileContent');
  if (contentEl) _pm2EnvModalState.envContent = contentEl.value;
  _pm2EnvModalState.activeTab = tab;
  renderPM2EnvModal();
}

async function switchPM2EnvFile(filePath) {
  if (!_pm2EnvModalState) return;
  const target = (filePath || '').trim();
  if (!target) return;
  const res = await runSSHCommand(`F=${shellSingleQuote(target)}; if [ -f "$F" ]; then echo "__ENV_EXISTS__"; cat "$F"; else echo "__ENV_MISSING__"; fi`);
  const lines = (res.stdout || '').split('\n');
  _pm2EnvModalState.activeEnvFilePath = target;
  if (!_pm2EnvModalState.discoveredFiles.includes(target)) {
    _pm2EnvModalState.discoveredFiles.push(target);
  }
  if ((lines[0] || '').trim() === '__ENV_EXISTS__') {
    _pm2EnvModalState.fileExists = true;
    _pm2EnvModalState.envContent = lines.slice(1).join('\n');
  } else {
    _pm2EnvModalState.fileExists = false;
    _pm2EnvModalState.envContent = '';
  }
  renderPM2EnvModal();
}

function upsertDotEnvQuickVar() {
  const keyEl = document.getElementById('pm2DotEnvQuickKey');
  const valEl = document.getElementById('pm2DotEnvQuickVal');
  const area = document.getElementById('pm2EnvFileContent');
  if (!keyEl || !valEl || !area) return;
  const key = keyEl.value.trim();
  const val = valEl.value;
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
    showToast('Invalid env key name (use letters, numbers, underscores)', 'warning');
    return;
  }
  const formattedVal = /[\s#'"`]/.test(val) ? `"${val.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` : val;
  const lineText = `${key}=${formattedVal}`;
  const lines = area.value ? area.value.split(/\r?\n/) : [];
  const keyRe = new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=`);
  const idx = lines.findIndex(l => keyRe.test(l));
  if (idx >= 0) {
    lines[idx] = lineText;
  } else {
    lines.push(lineText);
  }
  area.value = lines.filter((l, i, arr) => !(i === arr.length - 1 && l === '')).join('\n') + '\n';
  if (_pm2EnvModalState) _pm2EnvModalState.envContent = area.value;
  keyEl.value = '';
  valEl.value = '';
  showToast(`Set ${key} in editor`);
}

async function savePM2EnvFile(andRestart = false) {
  if (!_pm2EnvModalState) return;
  const pathEl = document.getElementById('pm2EnvFilePath');
  const contentEl = document.getElementById('pm2EnvFileContent');
  const targetPath = (pathEl ? pathEl.value : _pm2EnvModalState.activeEnvFilePath).trim();
  const content = contentEl ? contentEl.value : _pm2EnvModalState.envContent;
  if (!targetPath) {
    showToast('Please specify a .env file path', 'warning');
    return;
  }

  const { procId, procName } = _pm2EnvModalState;
  showToast(`Saving ${targetPath}...`);
  const eofMarker = `__OPSDECK_ENV_EOF_${Date.now()}__`;
  const parentDir = getParentDirPath(targetPath);
  const cmd = `mkdir -p ${shellSingleQuote(parentDir)} && cat << '${eofMarker}' > ${shellSingleQuote(targetPath)}\n${content}\n${eofMarker}`;
  const res = await runSSHCommand(cmd);
  if (res.exitCode !== 0) {
    showToast(`Failed to save ${targetPath}: ${res.stderr || 'Permission denied'}`, 'error');
    return;
  }

  closeModal();
  if (andRestart) {
    await executePM2Control(procId, 'restart_env', procName);
  } else {
    showToast(`Saved ${targetPath.split('/').pop()}`, 'success');
  }
}

function stagePM2RuntimeVar(key, val) {
  if (!_pm2EnvModalState) return;
  const proc = getPM2Proc(_pm2EnvModalState.procId);
  const orig = proc && proc.envVars ? proc.envVars[key] : undefined;
  if (orig !== undefined && orig === val) {
    delete _pm2EnvModalState.stagedRuntimeVars[key];
  } else {
    _pm2EnvModalState.stagedRuntimeVars[key] = val;
  }
}

function addPM2RuntimeVar() {
  if (!_pm2EnvModalState) return;
  const kEl = document.getElementById('pm2RuntimeNewKey');
  const vEl = document.getElementById('pm2RuntimeNewVal');
  if (!kEl || !vEl) return;
  const key = kEl.value.trim();
  const val = vEl.value;
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
    showToast('Invalid env key name (use letters, numbers, underscores)', 'warning');
    return;
  }
  _pm2EnvModalState.stagedRuntimeVars[key] = val;
  renderPM2EnvModal();
}

function togglePM2SystemEnvVars() {
  if (!_pm2EnvModalState) return;
  _pm2EnvModalState.showSystemVars = !_pm2EnvModalState.showSystemVars;
  renderPM2EnvModal();
}

async function applyPM2RuntimeEnv() {
  if (!_pm2EnvModalState) return;
  const { procId, procName, stagedRuntimeVars } = _pm2EnvModalState;
  const entries = Object.entries(stagedRuntimeVars || {});
  if (entries.length === 0) {
    closeModal();
    await executePM2Control(procId, 'restart_env', procName);
    return;
  }
  for (const [k] of entries) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) {
      showToast(`Invalid environment variable key: ${k}`, 'error');
      return;
    }
  }
  const assignments = entries.map(([k, v]) => `${k}=${shellSingleQuote(String(v))}`).join(' ');
  closeModal();
  showToast(`Updating ${entries.length} env var(s) for ${procName}...`);
  const res = await runPM2Command(`${assignments} pm2 restart ${shellSingleQuote(String(procId))} --update-env </dev/null 2>&1`);
  await fetchLivePM2();
  renderPM2();
  const cleanOut = stripAnsiCodes((res && (res.stdout || res.stderr || res.error)) || '').trim();
  const ok = !!res && res.exitCode === 0 && !cleanOut.includes('__PM2_NOT_FOUND__');
  showToast(ok ? `Updated env & restarted ${procName}` : (cleanOut || 'Failed to update PM2 env'), ok ? 'success' : 'error');
}

function openPM2MoreModal(procId) {
  const proc = getPM2Proc(procId);
  if (!proc) return;
  const pid = Number(proc.id);
  const modeLabel = proc.execMode === 'cluster' ? `cluster ×${proc.instances || 1}` : (proc.execMode || 'fork');
  const runtimeParts = [proc.interpreter ? proc.interpreter.split('/').pop() : '', proc.nodeVersion ? `v${proc.nodeVersion}` : ''];
  if (proc.watch) runtimeParts.push('watch');
  const runtimeLabel = runtimeParts.filter(Boolean).join(' • ') || '—';
  const isOnline = proc.status === 'online';

  openModal(`${proc.name} (#${pid})`, `
    <div class="pm2-more-meta">
      <div class="pm2-more-meta-item">
        <span class="pm2-more-meta-lbl">Status</span>
        <span class="pm2-more-meta-val ${isOnline ? 'is-online' : 'is-offline'}">${escapeHtml(proc.status || 'unknown')}</span>
      </div>
      <div class="pm2-more-meta-item">
        <span class="pm2-more-meta-lbl">PID</span>
        <span class="pm2-more-meta-val">${escapeHtml(String(proc.pid || '—'))}</span>
      </div>
      <div class="pm2-more-meta-item">
        <span class="pm2-more-meta-lbl">Mode</span>
        <span class="pm2-more-meta-val">${escapeHtml(modeLabel)}</span>
      </div>
      <div class="pm2-more-meta-item">
        <span class="pm2-more-meta-lbl">Runtime</span>
        <span class="pm2-more-meta-val">${escapeHtml(runtimeLabel)}</span>
      </div>
      ${proc.cwd ? `
        <div class="pm2-more-meta-item full-span">
          <span class="pm2-more-meta-lbl">Directory</span>
          <span class="pm2-more-meta-val is-path">${escapeHtml(proc.cwd)}</span>
        </div>` : ''}
      ${proc.execPath ? `
        <div class="pm2-more-meta-item full-span">
          <span class="pm2-more-meta-lbl">Script</span>
          <span class="pm2-more-meta-val is-path">${escapeHtml(proc.execPath)}</span>
        </div>` : ''}
    </div>
    <div class="pm2-sheet-grid">
      <button type="button" class="pm2-sheet-btn full-span" onclick="closeModal(); deployPM2Process(${pid})">${UI_ICONS.zap} Deploy (Pull, Build &amp; Restart)</button>
      <button type="button" class="pm2-sheet-btn" onclick="closeModal(); openPM2EnvModal(${pid})">${UI_ICONS.env} Update Env</button>
      <button type="button" class="pm2-sheet-btn" onclick="closeModal(); openPM2Folder(${pid})">${UI_ICONS.folder} Browse Folder</button>
      <button type="button" class="pm2-sheet-btn" onclick="closeModal(); controlPM2(${pid}, 'reload')">${UI_ICONS.restart} Reload (0-downtime)</button>
      <button type="button" class="pm2-sheet-btn" onclick="closeModal(); controlPM2(${pid}, 'restart_env')">${UI_ICONS.restart} Restart (--update-env)</button>
      <button type="button" class="pm2-sheet-btn" onclick="closeModal(); controlPM2(${pid}, 'flush')">${UI_ICONS.trash} Flush App Logs</button>
      <button type="button" class="pm2-sheet-btn" onclick="openPM2InfoModal(${pid})">${UI_ICONS.info} Full Details</button>
      <button type="button" class="pm2-sheet-btn danger full-span" onclick="confirmDeletePM2(${pid})">${UI_ICONS.trash} Delete from PM2</button>
    </div>
  `);
}

function openPM2InfoModal(procId) {
  const proc = getPM2Proc(procId);
  if (!proc) return;
  const rows = [
    ['Process', `${proc.name} (#${proc.id})`],
    ['Status', proc.status],
    ['PID', String(proc.pid || '—')],
    ['Mode / Instances', `${proc.execMode} (${proc.instances})`],
    ['Entry Script', proc.execPath || '—'],
    ['Working Directory', proc.cwd || '—'],
    ['Interpreter / Node', [proc.interpreter, proc.nodeVersion].filter(Boolean).join(' • ') || '—'],
    ['Args', proc.args || '—'],
    ['Stdout Log', proc.outLog || '—'],
    ['Stderr Log', proc.errLog || '—']
  ];
  openModal(`Details • ${proc.name}`, `
    <div class="pm2-detail-list">
      ${rows.map(([lbl, val]) => {
        const isOut = lbl === 'Stdout Log' && val && val !== '—';
        const isErr = lbl === 'Stderr Log' && val && val !== '—';
        if (isOut || isErr) {
          const stream = isOut ? 'out' : 'err';
          return `
            <div class="pm2-detail-item">
              <div class="pm2-detail-label">${escapeHtml(lbl)}</div>
              <button type="button" class="pm2-detail-value pm2-detail-link" onclick="closeModal(); viewPM2Logs(${Number(proc.id)}, '${stream}')">
                <span>${escapeHtml(val)}</span>
                <span class="pm2-detail-link-cta">Open Logs</span>
              </button>
            </div>
          `;
        }
        return `
          <div class="pm2-detail-item">
            <div class="pm2-detail-label">${escapeHtml(lbl)}</div>
            <div class="pm2-detail-value">${escapeHtml(val)}</div>
          </div>
        `;
      }).join('')}
    </div>
  `);
}

function confirmDeletePM2(procId) {
  const proc = getPM2Proc(procId);
  const name = proc ? proc.name : String(procId);
  showConfirmModal({
    title: 'Delete PM2 Process',
    message: `Remove "${name}" (#${procId}) from PM2? Your files on disk will not be deleted.`,
    confirmText: 'Delete Process',
    danger: true,
    onConfirm: async () => {
      await executePM2Control(procId, 'delete', name);
    }
  });
}

async function refreshPM2() {
  appState.processesLoaded = true;
  await fetchLivePM2();
  renderPM2();
  showToast(appState.pm2Status === 'ok' ? 'Refreshed live PM2 processes' : 'PM2 refresh finished', appState.pm2Status === 'error');
}

async function flushPM2Logs() {
  recordRecentAction({
    id: 'pm2:flush',
    type: 'pm2_flush',
    title: 'Flush PM2 Logs',
    subtitle: 'PM2 Maintenance',
    category: 'pm2',
    params: {}
  });
  const res = await runPM2Command(`pm2 flush </dev/null 2>&1`);
  const cleanOut = stripAnsiCodes((res && (res.stdout || res.stderr || res.error)) || '').trim();
  const ok = !!res && res.exitCode === 0;
  if (ok) {
    appState.pm2JunkSize = '0 B';
    const junkEl = document.getElementById('pm2JunkSize');
    if (junkEl) junkEl.textContent = '0 B';
  }
  showToast(ok ? 'Flushed PM2 log files' : (cleanOut || 'PM2 flush failed'), !ok);
}

async function cleanPM2Disk() {
  recordRecentAction({
    id: 'pm2:clean',
    type: 'pm2_clean',
    title: 'Clean PM2 Junk',
    subtitle: 'PM2 Maintenance',
    category: 'pm2',
    params: {}
  });
  const res = await runPM2Command(`pm2 cleardump </dev/null 2>&1`);
  const cleanOut = stripAnsiCodes((res && (res.stdout || res.stderr || res.error)) || '').trim();
  const ok = !!res && res.exitCode === 0;
  if (ok) {
    await fetchLivePM2();
    renderPM2();
  }
  showToast(ok ? 'PM2 disk space reclaimed' : (cleanOut || 'PM2 clean failed'), !ok);
}

async function viewPM2Logs(procId, initialStream = 'all') {
  const proc = getPM2Proc(procId);
  const titleName = proc ? proc.name : String(procId);
  const subtitleParts = ['PM2', `#${procId}`];
  if (proc) {
    if (proc.status) subtitleParts.push(proc.status);
    if (proc.pid) subtitleParts.push(`PID ${proc.pid}`);
  }
  await openLogViewer({
    mode: 'pm2',
    title: titleName,
    subtitle: subtitleParts.join(' • '),
    badge: 'PM2',
    badgeClass: '',
    procId: Number(procId),
    procName: titleName,
    streamFilter: initialStream === 'out' || initialStream === 'err' ? initialStream : 'all'
  });
}

// 5. Docker
async function fetchLiveDocker() {
  const dockerCmd = `${buildRemotePathSetup('docker')}` +
    `echo "===DOCKER_PS==="; ` +
    `docker ps -a --format '{"id":"{{.ID}}","name":"{{.Names}}","image":"{{.Image}}","status":"{{.Status}}","ports":"{{.Ports}}","state":"{{.State}}"}' 2>/dev/null; ` +
    `echo "===DOCKER_IMG==="; ` +
    `docker images --format '{"id":"{{.ID}}","repo":"{{.Repository}}","tag":"{{.Tag}}","size":"{{.Size}}","created":"{{.CreatedAt}}"}' 2>/dev/null`;
  const res = await runSSHCommand(dockerCmd);
  if (!res.success && !res.stdout && appState.processesLoaded) return;
  const sections = splitTelemetrySections(res.stdout || '');

  const containerList = [];
  (sections.DOCKER_PS || []).filter(Boolean).forEach(line => {
    try {
      const parsed = JSON.parse(line);
      containerList.push({
        id: parsed.id,
        name: parsed.name,
        image: parsed.image,
        status: parsed.status,
        ports: parsed.ports ? parsed.ports.split(', ') : [],
        cpu: 0,
        memory: 0,
        state: parsed.state
      });
    } catch (e) {}
  });

  const imageList = [];
  (sections.DOCKER_IMG || []).filter(Boolean).forEach(line => {
    try {
      const parsed = JSON.parse(line);
      imageList.push({
        id: parsed.id,
        repo: parsed.repo,
        tag: parsed.tag,
        size: parsed.size,
        created: parsed.created
      });
    } catch (e) {}
  });

  appState.dockerContainers = containerList;
  appState.dockerImages = imageList;
}

function switchProcSegment(seg) {
  appState.procSegment = seg;
  const setActive = (id, active) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('active', active);
  };
  const setVis = (id, visible) => {
    const el = document.getElementById(id);
    if (!el) return;
    const wasHidden = el.style.display === 'none';
    el.style.display = visible ? 'block' : 'none';
    if (visible && wasHidden) animatePanelEnter(el);
  };
  setActive('segProcPM2', seg === 'pm2');
  setActive('segProcContainers', seg === 'containers');
  setActive('segProcImages', seg === 'images');
  setVis('procPM2View', seg === 'pm2');
  setVis('procContainersView', seg === 'containers');
  setVis('procImagesView', seg === 'images');
}

let _processesFetchPromise = null;

async function refreshProcessesTab(options = {}) {
  if (!appState.isConnected) return;
  if (_processesFetchPromise) return _processesFetchPromise;

  _processesFetchPromise = (async () => {
    await Promise.all([fetchLivePM2(), fetchLiveDocker()]);
    appState.processesLoaded = true;
    appState.lastProcessesFetch = Date.now();
    renderPM2();
    renderDocker();
    if (options.silent === false) {
      showToast('Processes & containers updated', 'success');
    }
  })();

  try {
    await _processesFetchPromise;
  } finally {
    _processesFetchPromise = null;
  }
}

function createDockerContainerCardEl() {
  const card = document.createElement('div');
  card.className = 'docker-card';
  card.innerHTML = `
    <div class="item-header">
      <div>
        <div class="item-title"><span class="item-title-icon">${UI_ICONS.box}</span><span class="docker-name"></span></div>
        <div class="item-sub"></div>
      </div>
      <span class="badge"></span>
    </div>
    <div class="item-controls" style="margin-top: 10px;"></div>
  `;
  return card;
}

function updateDockerContainerCardEl(card, c) {
  const isRunning = c.state === 'running';
  setElTextIfChanged(card.querySelector('.docker-name'), c.name);
  setElTextIfChanged(card.querySelector('.item-sub'), `${c.image} • ${c.ports.join(', ')}`);

  const badge = card.querySelector('.badge');
  const nextBadgeClass = `badge ${isRunning ? 'badge-running' : 'badge-stopped'}`;
  if (badge) {
    if (badge.className !== nextBadgeClass) badge.className = nextBadgeClass;
    setElTextIfChanged(badge, c.status);
  }

  const controlsEl = card.querySelector('.item-controls');
  const ctrlSig = `${c.id}:${c.name}:${isRunning ? '1' : '0'}`;
  if (controlsEl && controlsEl.dataset.ctrlSig !== ctrlSig) {
    controlsEl.dataset.ctrlSig = ctrlSig;
    controlsEl.innerHTML = '';

    const makeBtn = (cls, html, handler) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = cls;
      btn.innerHTML = html;
      btn.onclick = handler;
      return btn;
    };

    if (isRunning) {
      controlsEl.appendChild(makeBtn('btn btn-sm btn-secondary', `${UI_ICONS.restart} Restart`, () => controlDocker(c.id, 'restart')));
      controlsEl.appendChild(makeBtn('btn btn-sm btn-danger-outline', `${UI_ICONS.stop} Stop`, () => controlDocker(c.id, 'stop')));
    } else {
      controlsEl.appendChild(makeBtn('btn btn-sm btn-primary', `${UI_ICONS.play} Start`, () => controlDocker(c.id, 'start')));
    }
    controlsEl.appendChild(makeBtn('btn btn-sm btn-secondary', `${UI_ICONS.logs} Logs`, () => viewDockerLogs(c.id, c.name)));
  }
}

function createDockerImageCardEl() {
  const card = document.createElement('div');
  card.className = 'docker-card';
  card.innerHTML = `
    <div class="item-header">
      <div>
        <div class="item-title"></div>
        <div class="item-sub"></div>
      </div>
    </div>
  `;
  return card;
}

function updateDockerImageCardEl(card, img) {
  setElTextIfChanged(card.querySelector('.item-title'), `${img.repo}:${img.tag}`);
  setElTextIfChanged(card.querySelector('.item-sub'), `ID: ${img.id} • Size: ${img.size} • Created: ${img.created}`);
}

function renderDocker() {
  const cContainer = document.getElementById('dockerContainersContainer');
  reconcileKeyedList(
    cContainer,
    appState.dockerContainers,
    (c) => c.id,
    createDockerContainerCardEl,
    updateDockerContainerCardEl,
    renderEmptyState('No Docker containers', 'No containers found on this remote host.')
  );

  const iContainer = document.getElementById('dockerImagesContainer');
  reconcileKeyedList(
    iContainer,
    appState.dockerImages,
    (img) => `${img.id}:${img.repo}:${img.tag}`,
    createDockerImageCardEl,
    updateDockerImageCardEl,
    renderEmptyState('No Docker images', 'Pull an image on the server to see it listed here.')
  );
}

async function executeDockerControl(target, action, displayName) {
  if (!['start', 'stop', 'restart'].includes(action)) return;
  const label = displayName || String(target);
  recordRecentAction({
    id: `docker:${action}:${label}`,
    type: 'docker_control',
    title: `${capitalizeWord(action)} ${label}`,
    subtitle: 'Docker Container',
    category: 'docker',
    params: { action, containerId: target, containerName: label }
  });
  showToast(`Executing docker ${action} ${label}...`, 'info');
  const res = await runSSHCommand(`${buildRemotePathSetup('docker')}docker ${action} ${shellSingleQuote(String(target))} 2>&1`);
  await fetchLiveDocker();
  renderDocker();
  const ok = res.exitCode === 0;
  showToast(ok ? `Container ${label} ${action}ed` : (res.stdout || res.stderr || `Docker ${action} failed`).trim(), ok ? 'success' : 'error');
}

async function controlDocker(id, action) {
  const c = appState.dockerContainers.find(x => x.id === id);
  const displayName = (c && c.name) ? c.name : String(id);
  await executeDockerControl(id, action, displayName);
}

function pruneDockerSystem() {
  showConfirmModal({
    title: 'Prune Docker System',
    message: 'Remove all stopped containers, unused networks, and dangling images?',
    confirmText: 'Prune Unused',
    danger: true,
    onConfirm: async () => {
      showToast('Pruning Docker resources...', 'info');
      const res = await runSSHCommand(`${buildRemotePathSetup('docker')}docker system prune -f 2>&1`);
      await fetchLiveDocker();
      renderDocker();
      showToast(res.exitCode === 0 ? 'Docker system pruned' : (res.stdout || res.stderr || 'Prune failed').trim(), res.exitCode === 0 ? 'success' : 'error');
    }
  });
}

async function viewDockerLogs(id, name) {
  const container = appState.dockerContainers.find(x => x.id === id);
  const subtitleParts = ['Docker', String(id).slice(0, 12)];
  if (container && container.status) subtitleParts.push(container.status);
  await openLogViewer({
    mode: 'docker',
    title: name || String(id),
    subtitle: subtitleParts.join(' • '),
    badge: 'DOCKER',
    badgeClass: 'is-docker',
    containerId: String(id),
    containerName: name || String(id)
  });
}

async function viewFileAsLogs(filePath, fileName) {
  const name = fileName || (filePath ? filePath.split('/').pop() : 'File');
  await openLogViewer({
    mode: 'file',
    title: name,
    subtitle: `Remote File • ${filePath}`,
    badge: 'FILE',
    badgeClass: 'is-file',
    filePath,
    fileName: name
  });
}

// 6. Terminal
async function handleTerminalSubmit(e) {
  e.preventDefault();
  const input = document.getElementById('termInput');
  const cmd = input.value.trim();
  if (cmd) {
    input.value = '';
    await sendTermCmd(cmd);
  }
}

async function sendTermCmd(cmd, options = {}) {
  const output = document.getElementById('terminalOutput');
  const user = appState.activeServer ? appState.activeServer.user : 'root';
  const host = appState.activeServer ? appState.activeServer.host : 'server';
  const cleanCmd = String(cmd || '').trim();
  if (!cleanCmd) return;

  const prompt = `<div class="term-line"><span class="term-green">${user}@${host}:~#</span> <span class="term-cmd">${escapeHtml(cleanCmd)}</span></div>`;
  if (output) output.insertAdjacentHTML('beforeend', prompt);

  if (cleanCmd.toLowerCase() === 'clear') {
    clearTerminal();
    return;
  }

  if (cleanCmd !== '^C') {
    recordRecentAction({
      id: `term:${cleanCmd}`,
      type: 'terminal_cmd',
      title: cleanCmd,
      subtitle: 'Terminal Command',
      category: 'terminal',
      params: { cmd: cleanCmd }
    });
  }

  if (options.showOutputModal) {
    showToast(`Running: ${cleanCmd}`, 'info');
  }

  const res = await runSSHCommand(`${buildRemotePathSetup('pm2')}${cleanCmd}`);
  const outText = res.stdout || res.stderr || (res.exitCode === 0 ? 'Command completed (exit code 0)' : `Command failed (exit code ${res.exitCode})`);

  if (output) {
    output.insertAdjacentHTML('beforeend', `<div class="term-line">${escapeHtml(outText)}</div>`);
    output.scrollTop = output.scrollHeight;
  }

  if (options.showOutputModal) {
    openModal(
      `Command Output`,
      `<div class="form-group"><label>$ ${escapeHtml(cleanCmd)}</label><pre class="form-input font-mono" style="height: 220px; overflow-y: auto; font-size: 11.5px;">${escapeHtml(outText)}</pre></div>`
    );
    showToast(res.exitCode === 0 ? 'Command completed' : `Command exited with code ${res.exitCode}`, res.exitCode === 0 ? 'success' : 'error');
  }
}

function sendTermCtrlC() { sendTermCmd('^C'); }

function clearTerminal() {
  document.getElementById('terminalOutput').innerHTML = `
    <div class="term-line info">Connected to <span class="term-green">${appState.activeServer ? appState.activeServer.host : "Server"}</span> via SSH</div>
  `;
}

// Render All Views
function renderAllViews() {
  renderDashboard();
  renderFiles();
  renderProjects();
  renderPM2();
  renderDocker();
}

function switchTab(tabId) {
  const activePage = document.getElementById(`tab-${tabId}`);
  if (appState.currentTab === tabId && activePage && activePage.classList.contains('active')) {
    if (tabId === 'more' && appState.moreFeature) {
      closeMoreFeature();
    }
    return;
  }

  appState.currentTab = tabId;
  document.querySelectorAll('.nav-item').forEach(el => {
    el.classList.toggle('active', el.id === `nav-${tabId}`);
  });

  document.querySelectorAll('.tab-page').forEach(el => {
    el.classList.toggle('active', el.id === `tab-${tabId}`);
  });

  if (tabId === 'more') {
    updateMoreHubBadges();
    if (appState.moreFeature && appState.isConnected) {
      refreshActiveMoreFeature({ silent: true });
    }
    return;
  }

  if (!appState.isConnected) return;
  const now = Date.now();
  if (tabId === 'dashboard' && now - appState.lastDashboardFetch > 3000) {
    loadRealServerData();
  } else if (tabId === 'processes') {
    renderPM2();
    renderDocker();
    if (!appState.processesLoaded) {
      refreshProcessesTab({ silent: true });
    }
  } else if (tabId === 'files' && !appState.filesLoaded) {
    fetchLiveFiles().then(renderFiles);
  }
}

// Auto Polling (non-overlapping, Dashboard only)
function loadPollingIntervalPref() {
  try {
    const raw = localStorage.getItem(POLLING_INTERVAL_STORAGE_KEY);
    if (raw !== null) {
      const val = parseInt(raw, 10);
      if ([0, 3, 5, 10, 30].includes(val)) {
        appState.pollingInterval = val;
        const el = document.getElementById('cfgInterval');
        if (el) el.value = String(val);
      }
    }
  } catch (_) {}
}

function updatePollingInterval() {
  const el = document.getElementById('cfgInterval');
  if (el) appState.pollingInterval = parseInt(el.value, 10);
  if (isNaN(appState.pollingInterval)) appState.pollingInterval = 5;
  try {
    localStorage.setItem(POLLING_INTERVAL_STORAGE_KEY, String(appState.pollingInterval));
  } catch (_) {}
  startPolling();
  showToast(appState.pollingInterval > 0 ? `Dashboard polling set to ${appState.pollingInterval}s` : 'Auto-polling disabled');
}

function stopPolling() {
  if (appState.pollingTimer) {
    clearTimeout(appState.pollingTimer);
    appState.pollingTimer = null;
  }
}

function startPolling() {
  stopPolling();
  if (appState.pollingInterval <= 0 || !appState.isConnected) return;

  const scheduleNext = () => {
    stopPolling();
    if (appState.pollingInterval <= 0 || !appState.isConnected) return;
    appState.pollingTimer = setTimeout(async () => {
      if (appState.isConnected && appState.currentTab === 'dashboard') {
        await loadRealServerData();
      }
      scheduleNext();
    }, appState.pollingInterval * 1000);
  };

  scheduleNext();
}

// Pull-to-Refresh across all tabs
async function refreshCurrentTabFromPTR() {
  const tab = appState.currentTab;
  if (tab === 'dashboard') {
    if (appState.isConnected) {
      await loadRealServerData();
    } else {
      loadSavedServers();
      renderDisconnectedSavedList();
      renderSavedServersList();
    }
    return;
  }

  if (tab === 'processes') {
    if (!appState.isConnected) {
      showToast('Connect to a server to refresh processes', 'warning');
      return;
    }
    await refreshProcessesTab({ silent: true });
    return;
  }

  if (tab === 'files') {
    if (!appState.isConnected) {
      showToast('Connect to a server to refresh files', 'warning');
      return;
    }
    await fetchLiveFiles();
    renderFiles();
    return;
  }

  if (tab === 'terminal') {
    if (!appState.isConnected) {
      showToast('Connect to a server to refresh terminal', 'warning');
      return;
    }
    const res = await runSSHCommand('pwd && hostname');
    if (res && res.success) {
      const lines = (res.stdout || '').trim().split('\n').map(l => l.trim()).filter(Boolean);
      const cwd = lines[0] || '';
      const host = lines[1] || (appState.activeServer ? appState.activeServer.host : 'Remote Server');
      const termEl = document.getElementById('termConnectedServer');
      if (termEl && appState.activeServer) {
        const label = appState.activeServer.name || appState.activeServer.host;
        const nextText = cwd ? `${label} (${appState.activeServer.host}) • ${cwd}` : `${label} (${host})`;
        if (termEl.textContent !== nextText) termEl.textContent = nextText;
      }
    }
    return;
  }

  if (tab === 'more') {
    loadSavedServers();
    renderSavedServersList();
    if (appState.moreFeature) {
      await refreshActiveMoreFeature({ silent: true, force: true });
    } else {
      updateMoreHubBadges();
    }
  }
}

function initPullToRefresh() {
  const mainContent = document.getElementById('mainContent');
  const indicator = document.getElementById('ptrIndicator');
  const iconEl = document.getElementById('ptrIcon');
  const labelEl = document.getElementById('ptrLabel');
  if (!mainContent || !indicator) return;

  const PTR_THRESHOLD = 56;
  const MAX_PULL = 110;
  let startX = 0;
  let startY = 0;
  let canPull = false;
  let isPulling = false;
  let isRefreshing = false;
  let pullDist = 0;

  const isOverlayOpen = () => {
    const fileScreen = document.getElementById('fileEditorScreen');
    if (fileScreen && fileScreen.style.display === 'flex') return true;
    const logScreen = document.getElementById('logViewerScreen');
    if (logScreen && logScreen.style.display === 'flex') return true;
    const login = document.getElementById('loginScreen');
    if (login && login.style.display === 'flex') return true;
    const modal = document.getElementById('modalOverlay');
    return !!(modal && modal.classList.contains('active'));
  };

  const isFormControl = (target) => {
    if (!target || !target.tagName) return false;
    const tag = target.tagName.toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION' || target.isContentEditable;
  };

  const isAtScrollTop = (target) => {
    if (mainContent.scrollTop > 2) return false;
    let node = target;
    while (node && node !== mainContent) {
      if (node.nodeType === 1) {
        const style = window.getComputedStyle(node);
        const overflowY = style.overflowY;
        if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 1) {
          if (node.scrollTop > 2) return false;
        }
      }
      node = node.parentElement;
    }
    return true;
  };

  const renderPullState = (dist) => {
    const y = dist <= PTR_THRESHOLD
      ? -56 + (dist / PTR_THRESHOLD) * 64
      : 8 + Math.min(20, (dist - PTR_THRESHOLD) * 0.35);
    const opacity = Math.min(1, dist / 24);
    const ready = dist >= PTR_THRESHOLD;

    indicator.style.transform = `translate3d(-50%, ${y.toFixed(1)}px, 0)`;
    indicator.style.opacity = opacity.toFixed(2);
    indicator.classList.toggle('is-ready', ready);
    if (iconEl) iconEl.style.transform = `rotate(${Math.round(dist * 3.8)}deg)`;
    if (labelEl) labelEl.textContent = ready ? 'Release to refresh' : 'Pull to refresh';
  };

  const hideIndicator = () => {
    indicator.classList.remove('is-dragging', 'is-ready', 'is-refreshing');
    indicator.classList.add('is-settling');
    indicator.style.transform = 'translate3d(-50%, -56px, 0)';
    indicator.style.opacity = '0';
    if (iconEl) iconEl.style.transform = '';
    if (labelEl) labelEl.textContent = 'Pull to refresh';
  };

  mainContent.addEventListener('touchstart', (e) => {
    if (isRefreshing || !e.touches || e.touches.length !== 1) {
      canPull = false;
      return;
    }
    if (isOverlayOpen() || isFormControl(e.target) || !isAtScrollTop(e.target)) {
      canPull = false;
      return;
    }
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    canPull = true;
    isPulling = false;
    pullDist = 0;
  }, { passive: true });

  mainContent.addEventListener('touchmove', (e) => {
    if (!canPull || isRefreshing || !e.touches || e.touches.length !== 1) return;

    const dx = e.touches[0].clientX - startX;
    const dy = e.touches[0].clientY - startY;

    if (!isPulling) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy) * 0.85 || !isAtScrollTop(e.target)) {
        canPull = false;
        return;
      }
      isPulling = true;
      indicator.classList.remove('is-settling');
      indicator.classList.add('is-dragging');
    }

    if (e.cancelable) e.preventDefault();
    pullDist = Math.min(MAX_PULL, Math.max(0, dy * 0.48));
    renderPullState(pullDist);
  }, { passive: false });

  const finishTouch = async (cancelled) => {
    if (!canPull && !isPulling) return;
    const wasPulling = isPulling;
    const finalDist = pullDist;
    canPull = false;
    isPulling = false;
    pullDist = 0;

    if (!wasPulling) return;

    indicator.classList.remove('is-dragging');
    indicator.classList.add('is-settling');

    if (!cancelled && finalDist >= PTR_THRESHOLD && !isRefreshing) {
      isRefreshing = true;
      indicator.classList.remove('is-ready');
      indicator.classList.add('is-refreshing');
      indicator.style.transform = 'translate3d(-50%, 8px, 0)';
      indicator.style.opacity = '1';
      if (iconEl) iconEl.style.transform = '';
      if (labelEl) labelEl.textContent = 'Refreshing...';

      const startedAt = Date.now();
      try {
        await refreshCurrentTabFromPTR();
      } catch (_) {}

      const elapsed = Date.now() - startedAt;
      if (elapsed < 320) {
        await new Promise(r => setTimeout(r, 320 - elapsed));
      }
      hideIndicator();
      isRefreshing = false;
    } else {
      hideIndicator();
    }
  };

  mainContent.addEventListener('touchend', () => finishTouch(false), { passive: true });
  mainContent.addEventListener('touchcancel', () => finishTouch(true), { passive: true });
}

// Helpers & Modals
let _modalCloseTimer = null;

function openModal(title, contentHtml) {
  const container = document.getElementById('toastContainer');
  if (container) {
    container.querySelectorAll('.toast-item[data-toast-type="info"]:not(.toast-exit)').forEach(t => dismissToast(t));
  }
  const overlay = document.getElementById('modalOverlay');
  if (!overlay) return;
  if (_modalCloseTimer) {
    clearTimeout(_modalCloseTimer);
    _modalCloseTimer = null;
  }
  const sheet = overlay.querySelector('.modal-sheet');
  if (sheet) {
    sheet.classList.remove('is-dragging', 'is-settling');
    sheet.style.transform = '';
    sheet.style.opacity = '';
  }
  overlay.classList.remove('closing');
  document.getElementById('modalTitle').innerText = title;
  document.getElementById('modalBody').innerHTML = contentHtml;
  overlay.classList.add('active');
}

function closeModal() {
  if (typeof _pendingPinVerifyResolver === 'function') {
    const resolver = _pendingPinVerifyResolver;
    _pendingPinVerifyResolver = null;
    resolver(false);
  }
  const overlay = document.getElementById('modalOverlay');
  if (!overlay || !overlay.classList.contains('active')) return;
  const sheet = overlay.querySelector('.modal-sheet');
  if (sheet) {
    sheet.classList.remove('is-dragging', 'is-settling');
    sheet.style.transform = '';
    sheet.style.opacity = '';
  }
  overlay.classList.add('closing');
  if (_modalCloseTimer) clearTimeout(_modalCloseTimer);
  _modalCloseTimer = setTimeout(() => {
    overlay.classList.remove('active', 'closing');
    _modalCloseTimer = null;
  }, 190);
}

function initModalSheetDrag() {
  const overlay = document.getElementById('modalOverlay');
  if (!overlay || overlay.dataset.dragWired) return;
  const sheet = overlay.querySelector('.modal-sheet');
  const header = overlay.querySelector('.modal-header');
  const handle = overlay.querySelector('.modal-drag-handle');
  if (!sheet || !header) return;
  overlay.dataset.dragWired = '1';

  let startY = 0;
  let dragging = false;
  let deltaY = 0;

  const onStart = (e) => {
    if (!overlay.classList.contains('active') || overlay.classList.contains('closing')) return;
    if (!e.touches || e.touches.length !== 1) return;
    if (e.target && e.target.closest && e.target.closest('.close-btn')) return;
    startY = e.touches[0].clientY;
    deltaY = 0;
    dragging = true;
    sheet.classList.remove('is-settling');
    sheet.classList.add('is-dragging');
  };

  const onMove = (e) => {
    if (!dragging || !e.touches || e.touches.length !== 1) return;
    const rawDy = e.touches[0].clientY - startY;
    deltaY = rawDy > 0 ? rawDy : rawDy * 0.18;
    if (rawDy > 4 && e.cancelable) e.preventDefault();
    const clampedDy = Math.max(-14, deltaY);
    const opacity = Math.max(0.45, 1 - Math.max(0, clampedDy) / 420);
    sheet.style.transform = `translate3d(0, ${clampedDy.toFixed(1)}px, 0)`;
    sheet.style.opacity = opacity.toFixed(2);
  };

  const onEnd = () => {
    if (!dragging) return;
    dragging = false;
    sheet.classList.remove('is-dragging');
    if (deltaY > 95) {
      closeModal();
    } else {
      sheet.classList.add('is-settling');
      sheet.style.transform = 'translate3d(0, 0, 0)';
      sheet.style.opacity = '1';
      setTimeout(() => {
        sheet.classList.remove('is-settling');
        sheet.style.transform = '';
        sheet.style.opacity = '';
      }, 280);
    }
    deltaY = 0;
  };

  [header, handle].filter(Boolean).forEach(target => {
    target.addEventListener('touchstart', onStart, { passive: true });
    target.addEventListener('touchmove', onMove, { passive: false });
    target.addEventListener('touchend', onEnd, { passive: true });
    target.addEventListener('touchcancel', onEnd, { passive: true });
  });
}

let _pendingConfirmCallback = null;

function showConfirmModal({ title = 'Confirm Action', message = '', confirmText = 'Confirm', cancelText = 'Cancel', danger = false, onConfirm }) {
  _pendingConfirmCallback = typeof onConfirm === 'function' ? onConfirm : null;
  const html = `
    <div class="confirm-dialog-body">
      <p class="confirm-dialog-msg">${escapeHtml(message)}</p>
      <div class="confirm-dialog-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">${escapeHtml(cancelText)}</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" onclick="executePendingConfirm()">${escapeHtml(confirmText)}</button>
      </div>
    </div>
  `;
  openModal(title, html);
}

function executePendingConfirm() {
  const cb = _pendingConfirmCallback;
  _pendingConfirmCallback = null;
  closeModal();
  if (cb) cb();
}

const TOAST_ICONS = {
  success: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
  error: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
  warning: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
  info: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>'
};

const TOAST_LABELS = {
  success: 'Success',
  error: 'Error',
  warning: 'Notice',
  info: 'Status'
};

function resolveToastType(msg, typeOrIsError) {
  if (typeof typeOrIsError === 'string' && TOAST_ICONS[typeOrIsError]) {
    return typeOrIsError;
  }
  if (typeOrIsError === true) return 'error';
  const text = String(msg || '');
  if (/error|fail|failed|failure|fatal|denied|invalid|refused|timed out/i.test(text)) return 'error';
  if (/warning|caution|requires root|no saved/i.test(text)) return 'warning';
  if (/\.\.\.$|…$/.test(text.trim())) return 'info';
  if (/connected|saved|created|deleted|removed|exported|imported|copied|reloaded|restarted|flushed|reclaimed|pruned|refreshed|updated|synced|started|stopped|added|loaded key|polling set/i.test(text)) {
    return 'success';
  }
  return 'info';
}

function dismissToast(toast) {
  if (!toast || toast.dataset.dismissing === '1') return;
  toast.dataset.dismissing = '1';
  if (toast._dismissTimer) {
    clearTimeout(toast._dismissTimer);
    toast._dismissTimer = null;
  }
  toast.classList.add('toast-exit');
  const removeNode = () => {
    if (toast.parentNode) toast.parentNode.removeChild(toast);
  };
  toast.addEventListener('animationend', removeNode, { once: true });
  setTimeout(removeNode, 280);
}

function showToast(msg, typeOrIsError = false, options = {}) {
  const container = document.getElementById('toastContainer') || document.body;
  const type = resolveToastType(msg, typeOrIsError);
  const defaultDuration = type === 'error' ? 5200 : (type === 'warning' ? 3800 : 2800);
  const duration = typeof options.duration === 'number' ? options.duration : defaultDuration;

  // Dismiss transient progress toasts and cap stack at 3 items so notifications never pile up
  const activeToasts = Array.from(container.querySelectorAll('.toast-item:not(.toast-exit)'));
  activeToasts.forEach(t => {
    if (t.dataset.toastType === 'info' && type !== 'info') {
      dismissToast(t);
    }
  });
  const remaining = Array.from(container.querySelectorAll('.toast-item:not(.toast-exit)'));
  while (remaining.length >= 3) {
    dismissToast(remaining.shift());
  }

  const toast = document.createElement('div');
  toast.className = `toast-item toast-${type}`;
  toast.dataset.toastType = type;
  toast.style.setProperty('--toast-duration', `${duration}ms`);

  const iconEl = document.createElement('div');
  iconEl.className = 'toast-icon';
  iconEl.innerHTML = TOAST_ICONS[type];

  const bodyEl = document.createElement('div');
  bodyEl.className = 'toast-body';

  const labelEl = document.createElement('div');
  labelEl.className = 'toast-label';
  labelEl.textContent = options.title || TOAST_LABELS[type];

  const msgEl = document.createElement('div');
  msgEl.className = 'toast-msg';
  msgEl.textContent = String(msg || '');

  bodyEl.appendChild(labelEl);
  bodyEl.appendChild(msgEl);

  const actionsEl = document.createElement('div');
  actionsEl.className = 'toast-actions';

  if (type === 'error') {
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'toast-copy-btn';
    copyBtn.textContent = 'Copy';
    copyBtn.onclick = (e) => {
      e.stopPropagation();
      copyTextToClipboard(String(msg || ''), (ok) => {
        copyBtn.textContent = ok ? 'Copied' : 'Failed';
        setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1800);
      });
    };
    actionsEl.appendChild(copyBtn);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'toast-close-btn';
  closeBtn.setAttribute('aria-label', 'Dismiss notification');
  closeBtn.innerHTML = '&times;';
  closeBtn.onclick = (e) => {
    e.stopPropagation();
    dismissToast(toast);
  };
  actionsEl.appendChild(closeBtn);

  const progressEl = document.createElement('div');
  progressEl.className = 'toast-progress';

  toast.appendChild(iconEl);
  toast.appendChild(bodyEl);
  toast.appendChild(actionsEl);
  toast.appendChild(progressEl);

  let remainingMs = duration;
  let startedAt = Date.now();

  const scheduleDismiss = (ms) => {
    if (toast._dismissTimer) clearTimeout(toast._dismissTimer);
    startedAt = Date.now();
    toast._dismissTimer = setTimeout(() => dismissToast(toast), Math.max(250, ms));
  };

  toast.addEventListener('pointerenter', () => {
    if (toast.dataset.dismissing === '1') return;
    toast.classList.add('is-paused');
    if (toast._dismissTimer) {
      clearTimeout(toast._dismissTimer);
      toast._dismissTimer = null;
    }
    remainingMs = Math.max(400, remainingMs - (Date.now() - startedAt));
  });

  toast.addEventListener('pointerleave', () => {
    if (toast.dataset.dismissing === '1') return;
    toast.classList.remove('is-paused');
    scheduleDismiss(remainingMs);
  });

  // Swipe up to dismiss on mobile touch
  let touchStartY = null;
  toast.addEventListener('touchstart', (e) => {
    if (e.touches && e.touches[0]) touchStartY = e.touches[0].clientY;
  }, { passive: true });
  toast.addEventListener('touchmove', (e) => {
    if (touchStartY !== null && e.touches && e.touches[0]) {
      const dy = e.touches[0].clientY - touchStartY;
      if (dy < -24) {
        touchStartY = null;
        dismissToast(toast);
      }
    }
  }, { passive: true });

  container.appendChild(toast);
  scheduleDismiss(duration);
}

// ==========================================================================
// FULL-SCREEN LOG VIEWER ENGINE
// ==========================================================================
const LOG_PREFS_STORAGE_KEY = 'ops_log_viewer_prefs_v1';
const LOG_FONT_SIZES = [10, 11.5, 13, 14.5];

const logViewerState = {
  isOpen: false,
  mode: 'pm2', // 'pm2' | 'docker' | 'project' | 'file'
  title: '',
  subtitle: '',
  badge: 'LOG',
  badgeClass: '',
  procId: null,
  procName: '',
  containerId: '',
  containerName: '',
  projectName: '',
  projectPath: '',
  projectSources: [], // [{ id, label, path, kind: 'file' | 'git' }]
  activeProjectSource: null,
  filePath: '',
  fileName: '',
  lineCount: 250,
  streamFilter: 'all', // 'all' | 'out' | 'err'
  severityFilter: 'all', // 'all' | 'error' | 'warn'
  searchQuery: '',
  liveTail: false,
  liveTimer: null,
  isFetching: false,
  requestSeq: 0,
  stickToBottom: true,
  lastUpdatedAt: null,
  sourcePathText: '',
  entries: [], // [{ text, stream: 'out'|'err'|'log', level: 'info'|'warn'|'error'|'success', ts, body }]
  wrapLines: true,
  showLineNumbers: true,
  fontSizeIdx: 1,
  _closeTimer: null,
  _searchTimer: null
};

function loadLogViewerPrefs() {
  try {
    const raw = localStorage.getItem(LOG_PREFS_STORAGE_KEY);
    if (!raw) return;
    const p = JSON.parse(raw);
    if (typeof p.wrapLines === 'boolean') logViewerState.wrapLines = p.wrapLines;
    if (typeof p.showLineNumbers === 'boolean') logViewerState.showLineNumbers = p.showLineNumbers;
    if (typeof p.fontSizeIdx === 'number' && p.fontSizeIdx >= 0 && p.fontSizeIdx < LOG_FONT_SIZES.length) {
      logViewerState.fontSizeIdx = p.fontSizeIdx;
    }
    if ([100, 250, 500, 1000].includes(Number(p.lineCount))) {
      logViewerState.lineCount = Number(p.lineCount);
    }
  } catch (_) {}
}

function saveLogViewerPrefs() {
  try {
    localStorage.setItem(LOG_PREFS_STORAGE_KEY, JSON.stringify({
      wrapLines: logViewerState.wrapLines,
      showLineNumbers: logViewerState.showLineNumbers,
      fontSizeIdx: logViewerState.fontSizeIdx,
      lineCount: logViewerState.lineCount
    }));
  } catch (_) {}
}

function stripAnsiCodes(str) {
  return String(str || '')
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, '')
    .replace(/\r/g, '');
}

function splitLogTimestamp(lineText) {
  const s = String(lineText || '');
  // ISO-8601 / Docker / RFC3339 timestamps
  let m = s.match(/^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s+(.*)$/);
  if (m) return { ts: m[1], body: m[2] };
  // PM2 timestamp format: 2026-12-15 01:20 +05:30:
  m = s.match(/^(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?::\d{2})?(?:\s+[+-]\d{2}:?\d{2})?:)\s*(.*)$/);
  if (m) return { ts: m[1], body: m[2] };
  // Bracketed timestamp: [2026-12-15 01:20:00] or [01:20:00]
  m = s.match(/^(\[(?:\d{4}-\d{2}-\d{2}[T ])?\d{2}:\d{2}:\d{2}(?:[.,]\d+)?\])\s*(.*)$/);
  if (m) return { ts: m[1], body: m[2] };
  // Syslog timestamp: Dec 15 01:20:00
  m = s.match(/^([A-Z][a-z]{2}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})\s+(.*)$/);
  if (m) return { ts: m[1], body: m[2] };
  return { ts: '', body: s };
}

function classifyLogLevel(lineText, stream) {
  const text = String(lineText || '');
  if (/\b(fatal|panic|uncaught|unhandled|segfault|traceback|exception|enoent|econnrefused|eaddrinuse|etimedout|oom|killed)\b/i.test(text) ||
      /(?:^|[\s\[:|])(error|err|crit|critical|alert|emerg)(?:[\s\]:|,]|$)/i.test(text) ||
      /\s(5\d\d)\s/.test(text)) {
    return 'error';
  }
  if (/\b(warn|warning|deprecated|deprecation|retry|retrying|timeout|slow|fallback)\b/i.test(text) ||
      /DeprecationWarning/i.test(text) ||
      /\s(4\d\d)\s/.test(text)) {
    return 'warn';
  }
  if (/\b(listening on|server started|ready in|connected to|successfully|compiled successfully)\b/i.test(text)) {
    return 'success';
  }
  if (stream === 'err') {
    return 'error';
  }
  return 'info';
}

function parseRawLogLines(rawText, stream = 'log') {
  const cleaned = stripAnsiCodes(rawText);
  if (!cleaned) return [];
  const rawLines = cleaned.split('\n');
  if (rawLines.length > 0 && rawLines[rawLines.length - 1] === '') {
    rawLines.pop();
  }
  return rawLines.map(line => {
    const { ts, body } = splitLogTimestamp(line);
    return {
      text: line,
      stream,
      level: classifyLogLevel(line, stream),
      ts,
      body
    };
  });
}

function buildLogSearchMatcher(query) {
  const q = String(query || '').trim();
  if (!q) return null;
  const regexMatch = q.match(/^\/(.+)\/([gimsuy]*)$/);
  if (regexMatch) {
    try {
      const flags = (regexMatch[2] || '').replace(/g/g, '') + (regexMatch[2] && regexMatch[2].includes('i') ? '' : 'i');
      const testRe = new RegExp(regexMatch[1], flags);
      const hlRe = new RegExp(regexMatch[1], flags + 'g');
      return {
        matches: (txt) => testRe.test(txt),
        highlightRe: hlRe
      };
    } catch (_) {
      // Fallback to literal substring if regex syntax is incomplete while typing
    }
  }
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const testRe = new RegExp(escaped, 'i');
  const hlRe = new RegExp(escaped, 'gi');
  return {
    matches: (txt) => testRe.test(txt),
    highlightRe: hlRe
  };
}

function highlightEscapedText(text, highlightRe) {
  const str = String(text || '');
  if (!highlightRe) return escapeHtml(str);
  highlightRe.lastIndex = 0;
  let out = '';
  let lastIdx = 0;
  let match;
  let guard = 0;
  while ((match = highlightRe.exec(str)) !== null && guard < 100) {
    guard++;
    const idx = match.index;
    const matched = match[0];
    if (matched.length === 0) {
      highlightRe.lastIndex++;
      continue;
    }
    if (idx > lastIdx) {
      out += escapeHtml(str.slice(lastIdx, idx));
    }
    out += `<mark class="log-hl">${escapeHtml(matched)}</mark>`;
    lastIdx = idx + matched.length;
  }
  if (lastIdx < str.length) {
    out += escapeHtml(str.slice(lastIdx));
  }
  return out;
}

async function openLogViewer(config) {
  loadLogViewerPrefs();
  stopLogLiveTail();

  if (logViewerState._closeTimer) {
    clearTimeout(logViewerState._closeTimer);
    logViewerState._closeTimer = null;
  }

  logViewerState.isOpen = true;
  logViewerState.mode = config.mode || 'pm2';
  logViewerState.title = config.title || 'Logs';
  logViewerState.subtitle = config.subtitle || '';
  logViewerState.badge = config.badge || 'LOG';
  logViewerState.badgeClass = config.badgeClass || '';
  logViewerState.procId = config.procId !== undefined ? config.procId : null;
  logViewerState.procName = config.procName || '';
  logViewerState.containerId = config.containerId || '';
  logViewerState.containerName = config.containerName || '';
  logViewerState.projectName = config.projectName || '';
  logViewerState.projectPath = config.projectPath || '';
  logViewerState.projectSources = [];
  logViewerState.activeProjectSource = null;
  logViewerState.filePath = config.filePath || '';
  logViewerState.fileName = config.fileName || '';
  logViewerState.streamFilter = config.streamFilter || 'all';
  logViewerState.severityFilter = 'all';
  logViewerState.searchQuery = '';
  logViewerState.stickToBottom = true;
  logViewerState.entries = [];
  logViewerState.sourcePathText = '';
  logViewerState.lastUpdatedAt = null;

  const screen = document.getElementById('logViewerScreen');
  if (!screen) return;

  const searchInput = document.getElementById('logSearchInput');
  if (searchInput) searchInput.value = '';
  const clearBtn = document.getElementById('btnLogSearchClear');
  if (clearBtn) clearBtn.style.display = 'none';

  const linesSelect = document.getElementById('logLinesSelect');
  if (linesSelect) linesSelect.value = String(logViewerState.lineCount);

  setElTextIfChanged(document.getElementById('logViewerTitle'), logViewerState.title);
  setElTextIfChanged(document.getElementById('logViewerSubtitle'), logViewerState.subtitle);
  const badgeEl = document.getElementById('logTypeBadge');
  if (badgeEl) {
    badgeEl.textContent = logViewerState.badge;
    badgeEl.className = `log-type-badge ${logViewerState.badgeClass}`.trim();
  }

  applyLogViewportDisplayPrefs();
  renderLogStreamTabs();
  renderLogSeverityTabs();
  renderLogContextActions();
  updateLogLiveButtonUI();

  screen.classList.remove('closing');
  screen.style.display = 'flex';

  const viewport = document.getElementById('logViewport');
  if (viewport && !viewport.dataset.scrollWired) {
    viewport.dataset.scrollWired = '1';
    viewport.addEventListener('scroll', handleLogViewportScroll, { passive: true });
  }

  renderLogLoadingState();
  await refreshLogViewer({ silentToast: true });
}

function closeLogViewer() {
  stopLogLiveTail();
  logViewerState.isOpen = false;
  logViewerState.requestSeq++;
  const screen = document.getElementById('logViewerScreen');
  if (!screen || screen.style.display === 'none') return;
  screen.classList.add('closing');
  if (logViewerState._closeTimer) clearTimeout(logViewerState._closeTimer);
  logViewerState._closeTimer = setTimeout(() => {
    screen.style.display = 'none';
    screen.classList.remove('closing');
    logViewerState._closeTimer = null;
  }, 180);
}

function handleLogViewportScroll() {
  const viewport = document.getElementById('logViewport');
  const jumpBtn = document.getElementById('btnLogJumpBottom');
  if (!viewport) return;
  const nearBottom = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 40;
  logViewerState.stickToBottom = nearBottom;
  if (jumpBtn) {
    jumpBtn.style.display = (!nearBottom && logViewerState.entries.length > 0) ? 'inline-flex' : 'none';
  }
}

function scrollLogToTop() {
  const viewport = document.getElementById('logViewport');
  if (!viewport) return;
  logViewerState.stickToBottom = false;
  viewport.scrollTop = 0;
  handleLogViewportScroll();
}

function scrollLogToBottom(force = false) {
  const viewport = document.getElementById('logViewport');
  if (!viewport) return;
  if (force) logViewerState.stickToBottom = true;
  viewport.scrollTop = viewport.scrollHeight;
  const jumpBtn = document.getElementById('btnLogJumpBottom');
  if (jumpBtn) jumpBtn.style.display = 'none';
}

function applyLogViewportDisplayPrefs() {
  const viewport = document.getElementById('logViewport');
  const wrapBtn = document.getElementById('btnLogWrap');
  const numBtn = document.getElementById('btnLogLineNums');
  if (viewport) {
    viewport.classList.toggle('is-wrapped', logViewerState.wrapLines);
    viewport.classList.toggle('hide-line-nums', !logViewerState.showLineNumbers);
    viewport.style.setProperty('--log-font-size', `${LOG_FONT_SIZES[logViewerState.fontSizeIdx]}px`);
  }
  if (wrapBtn) wrapBtn.classList.toggle('active', logViewerState.wrapLines);
  if (numBtn) numBtn.classList.toggle('active', logViewerState.showLineNumbers);
}

function toggleLogWrap() {
  logViewerState.wrapLines = !logViewerState.wrapLines;
  saveLogViewerPrefs();
  applyLogViewportDisplayPrefs();
}

function toggleLogLineNumbers() {
  logViewerState.showLineNumbers = !logViewerState.showLineNumbers;
  saveLogViewerPrefs();
  applyLogViewportDisplayPrefs();
}

function stepLogFontSize(delta) {
  const next = Math.max(0, Math.min(LOG_FONT_SIZES.length - 1, logViewerState.fontSizeIdx + delta));
  if (next === logViewerState.fontSizeIdx) return;
  logViewerState.fontSizeIdx = next;
  saveLogViewerPrefs();
  applyLogViewportDisplayPrefs();
}

function handleLogLinesChange() {
  const sel = document.getElementById('logLinesSelect');
  if (!sel) return;
  const val = parseInt(sel.value, 10);
  if ([100, 250, 500, 1000].includes(val)) {
    logViewerState.lineCount = val;
    saveLogViewerPrefs();
    refreshLogViewer({ silentToast: true });
  }
}

function handleLogSearchInput() {
  const input = document.getElementById('logSearchInput');
  const clearBtn = document.getElementById('btnLogSearchClear');
  logViewerState.searchQuery = input ? input.value : '';
  if (clearBtn) clearBtn.style.display = logViewerState.searchQuery ? 'inline-flex' : 'none';
  if (logViewerState._searchTimer) clearTimeout(logViewerState._searchTimer);
  logViewerState._searchTimer = setTimeout(() => {
    renderLogViewport();
  }, 75);
}

function clearLogSearch() {
  const input = document.getElementById('logSearchInput');
  const clearBtn = document.getElementById('btnLogSearchClear');
  if (input) input.value = '';
  if (clearBtn) clearBtn.style.display = 'none';
  logViewerState.searchQuery = '';
  renderLogViewport();
}

function setLogSeverityFilter(level) {
  logViewerState.severityFilter = level || 'all';
  renderLogSeverityTabs();
  renderLogViewport();
}

function setLogStreamFilter(stream) {
  logViewerState.streamFilter = stream || 'all';
  renderLogStreamTabs();
  renderLogViewport();
}

function selectProjectLogSource(sourceId) {
  const match = logViewerState.projectSources.find(s => s.id === sourceId);
  if (!match) return;
  logViewerState.activeProjectSource = match;
  renderLogStreamTabs();
  refreshLogViewer({ silentToast: true });
}

function renderLogStreamTabs() {
  const el = document.getElementById('logStreamTabs');
  const divider = document.getElementById('logStreamDivider');
  if (!el) return;

  if (logViewerState.mode === 'pm2') {
    const outCount = logViewerState.entries.filter(e => e.stream === 'out').length;
    const errCount = logViewerState.entries.filter(e => e.stream === 'err').length;
    el.style.display = 'flex';
    if (divider) divider.style.display = 'block';
    el.innerHTML = `
      <button type="button" class="log-pill ${logViewerState.streamFilter === 'all' ? 'active' : ''}" onclick="setLogStreamFilter('all')">All <span class="log-pill-count">${logViewerState.entries.length}</span></button>
      <button type="button" class="log-pill ${logViewerState.streamFilter === 'out' ? 'active' : ''}" onclick="setLogStreamFilter('out')">Stdout <span class="log-pill-count">${outCount}</span></button>
      <button type="button" class="log-pill log-pill-err ${logViewerState.streamFilter === 'err' ? 'active' : ''}" onclick="setLogStreamFilter('err')">Stderr <span class="log-pill-count">${errCount}</span></button>
    `;
    return;
  }

  if (logViewerState.mode === 'project' && logViewerState.projectSources.length > 0) {
    el.style.display = 'flex';
    if (divider) divider.style.display = 'block';
    const activeId = logViewerState.activeProjectSource ? logViewerState.activeProjectSource.id : '';
    el.innerHTML = logViewerState.projectSources.map(src => `
      <button type="button" class="log-pill ${src.id === activeId ? 'active' : ''}" onclick="selectProjectLogSource(${escapeHtml(JSON.stringify(src.id))})">${escapeHtml(src.label)}</button>
    `).join('');
    return;
  }

  el.innerHTML = '';
  el.style.display = 'none';
  if (divider) divider.style.display = 'none';
}

function renderLogSeverityTabs() {
  const container = document.getElementById('logSeverityTabs');
  if (!container) return;
  const scoped = getStreamScopedLogEntries();
  const errCount = scoped.filter(e => e.level === 'error').length;
  const warnCount = scoped.filter(e => e.level === 'warn').length;

  container.querySelectorAll('.log-pill').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.level === logViewerState.severityFilter);
  });

  const errBadge = document.getElementById('logErrCount');
  const warnBadge = document.getElementById('logWarnCount');
  if (errBadge) {
    errBadge.style.display = errCount > 0 ? 'inline-block' : 'none';
    errBadge.textContent = String(errCount);
  }
  if (warnBadge) {
    warnBadge.style.display = warnCount > 0 ? 'inline-block' : 'none';
    warnBadge.textContent = String(warnCount);
  }
}

function renderLogContextActions() {
  const el = document.getElementById('logContextActions');
  if (!el) return;
  if (logViewerState.mode === 'pm2' && logViewerState.procId !== null) {
    el.innerHTML = `
      <button type="button" class="log-footer-btn is-primary" onclick="restartPM2FromLogViewer()">Restart</button>
      <button type="button" class="log-footer-btn is-danger" onclick="flushPM2FromLogViewer()">Flush</button>
    `;
  } else if (logViewerState.mode === 'docker' && logViewerState.containerId) {
    el.innerHTML = `
      <button type="button" class="log-footer-btn is-primary" onclick="restartDockerFromLogViewer()">Restart</button>
    `;
  } else if (logViewerState.mode === 'file' && logViewerState.filePath) {
    el.innerHTML = `
      <button type="button" class="log-footer-btn is-primary" onclick="editFileFromLogViewer()">Edit Raw</button>
    `;
  } else {
    el.innerHTML = '';
  }
}

function updateLogLiveButtonUI() {
  const btn = document.getElementById('btnLogLiveToggle');
  const lbl = document.getElementById('logLiveLabel');
  if (btn) btn.classList.toggle('is-active', logViewerState.liveTail);
  if (lbl) lbl.textContent = logViewerState.liveTail ? 'Live' : 'Paused';
}

function stopLogLiveTail() {
  logViewerState.liveTail = false;
  if (logViewerState.liveTimer) {
    clearTimeout(logViewerState.liveTimer);
    logViewerState.liveTimer = null;
  }
  updateLogLiveButtonUI();
}

function toggleLogLiveTail() {
  if (logViewerState.liveTail) {
    stopLogLiveTail();
    return;
  }
  logViewerState.liveTail = true;
  logViewerState.stickToBottom = true;
  updateLogLiveButtonUI();
  scheduleNextLogTail();
}

function scheduleNextLogTail() {
  if (logViewerState.liveTimer) {
    clearTimeout(logViewerState.liveTimer);
    logViewerState.liveTimer = null;
  }
  if (!logViewerState.isOpen || !logViewerState.liveTail || !appState.isConnected) return;
  logViewerState.liveTimer = setTimeout(async () => {
    if (!logViewerState.isOpen || !logViewerState.liveTail || !appState.isConnected) return;
    if (!logViewerState.isFetching) {
      await refreshLogViewer({ silentToast: true, fromTail: true });
    }
    scheduleNextLogTail();
  }, 3000);
}

function renderLogLoadingState() {
  const viewport = document.getElementById('logViewport');
  const statusEl = document.getElementById('logStatusText');
  if (viewport) {
    viewport.innerHTML = `
      <div class="log-empty-state">
        <div class="spinner" style="width:22px;height:22px;"></div>
        <div class="log-empty-title">Fetching logs...</div>
        <div class="log-empty-sub">Reading latest ${logViewerState.lineCount} lines from remote server</div>
      </div>
    `;
  }
  if (statusEl) statusEl.textContent = 'Fetching...';
}

async function fetchPM2LogsForViewer(procId, lineCount) {
  const proc = getPM2Proc(procId);
  const paths = [];
  if (proc && proc.outLog) paths.push(`STDOUT: ${proc.outLog}`);
  if (proc && proc.errLog) paths.push(`STDERR: ${proc.errLog}`);

  if (proc && (proc.outLog || proc.errLog)) {
    const parts = [];
    if (proc.outLog) {
      parts.push(`echo "===PM2_OUT==="; [ -s ${shellSingleQuote(proc.outLog)} ] && tail -n ${lineCount} ${shellSingleQuote(proc.outLog)}`);
    }
    if (proc.errLog) {
      parts.push(`echo "===PM2_ERR==="; [ -s ${shellSingleQuote(proc.errLog)} ] && tail -n ${lineCount} ${shellSingleQuote(proc.errLog)}`);
    }
    const fastRes = await runSSHCommand(parts.join('; '), { skipSudo: appState.pm2UseSudo === false });
    const sections = splitTelemetrySections(fastRes.stdout || '');
    const outText = (sections.PM2_OUT || []).join('\n');
    const errText = (sections.PM2_ERR || []).join('\n');
    const outEntries = parseRawLogLines(outText, 'out');
    const errEntries = parseRawLogLines(errText, 'err');
    const combined = [...outEntries, ...errEntries];

    if (combined.length > 0) {
      return {
        entries: combined,
        sourcePath: paths.join(' • ')
      };
    }
  }

  const res = await runPM2Command(`pm2 logs ${shellSingleQuote(String(procId))} --lines ${lineCount} --raw --nostream 2>&1`);
  const raw = (res.stdout || res.stderr || '').trim();
  return {
    entries: parseRawLogLines(raw, 'log'),
    sourcePath: paths.join(' • ') || `pm2 logs #${procId}`
  };
}

async function fetchDockerLogsForViewer(containerId, lineCount) {
  const res = await runSSHCommand(`${buildRemotePathSetup('docker')}docker logs --tail ${lineCount} --timestamps ${shellSingleQuote(containerId)} 2>&1`);
  const raw = (res.stdout || res.stderr || '').trim();
  return {
    entries: parseRawLogLines(raw, 'log'),
    sourcePath: `docker logs --tail ${lineCount} ${String(containerId).slice(0, 12)}`
  };
}

async function fetchProjectLogsForViewer(projectPath, lineCount) {
  const qPath = shellSingleQuote(projectPath);
  if (logViewerState.projectSources.length === 0) {
    const findCmd = `cd ${qPath} 2>/dev/null && find . -maxdepth 3 \\( -name node_modules -o -name .git -o -name dist -o -name build -o -name .next \\) -prune -o -type f \\( -name "*.log" -o -name "*.out" -o -name "*.err" \\) -print 2>/dev/null | head -n 12`;
    const findRes = await runSSHCommand(findCmd);
    const files = (findRes.stdout || '')
      .split('\n')
      .map(l => l.trim().replace(/^\.\//, ''))
      .filter(Boolean)
      .sort((a, b) => {
        const score = (n) => {
          const low = n.toLowerCase();
          if (low === 'app.log') return 0;
          if (low === 'logs.log' || low === 'server.log') return 1;
          if (low.includes('error')) return 2;
          return 3;
        };
        return score(a) - score(b) || a.localeCompare(b);
      });

    const sources = files.map(rel => ({
      id: `file:${rel}`,
      label: rel.split('/').pop() || rel,
      path: `${projectPath.replace(/\/+$/, '')}/${rel}`,
      relPath: rel,
      kind: 'file'
    }));
    sources.push({
      id: 'git:log',
      label: 'Git Commits',
      path: projectPath,
      relPath: 'git log',
      kind: 'git'
    });

    logViewerState.projectSources = sources;
    logViewerState.activeProjectSource = sources[0];
    renderLogStreamTabs();
  }

  const active = logViewerState.activeProjectSource || { id: 'git:log', label: 'Git Commits', path: projectPath, kind: 'git' };
  if (active.kind === 'git') {
    const gitRes = await runSSHCommand(`${buildRemotePathSetup('git')}git -C ${qPath} log -n ${Math.min(100, lineCount)} --date=short --pretty=format:"%ad %h %an | %s" 2>&1`);
    const raw = (gitRes.stdout || gitRes.stderr || '').trim();
    return {
      entries: parseRawLogLines(raw, 'log'),
      sourcePath: `${projectPath} (git log)`
    };
  }

  const res = await runSSHCommand(`tail -n ${lineCount} ${shellSingleQuote(active.path)} 2>&1`);
  const raw = (res.stdout || res.stderr || '').trim();
  return {
    entries: parseRawLogLines(raw, 'log'),
    sourcePath: active.path
  };
}

async function fetchFileLogsForViewer(filePath, lineCount) {
  const res = await runSSHCommand(`tail -n ${lineCount} ${shellSingleQuote(filePath)} 2>&1`);
  const raw = (res.stdout || res.stderr || '').trim();
  return {
    entries: parseRawLogLines(raw, 'log'),
    sourcePath: filePath
  };
}

async function refreshLogViewer(options = {}) {
  if (!logViewerState.isOpen) return;
  const seq = ++logViewerState.requestSeq;
  logViewerState.isFetching = true;

  const refreshBtn = document.getElementById('btnLogRefresh');
  if (refreshBtn) refreshBtn.classList.add('is-spinning');

  try {
    let result = { entries: [], sourcePath: '' };
    const lineCount = logViewerState.lineCount;

    if (logViewerState.mode === 'pm2') {
      result = await fetchPM2LogsForViewer(logViewerState.procId, lineCount);
    } else if (logViewerState.mode === 'docker') {
      result = await fetchDockerLogsForViewer(logViewerState.containerId, lineCount);
    } else if (logViewerState.mode === 'project') {
      result = await fetchProjectLogsForViewer(logViewerState.projectPath, lineCount);
    } else if (logViewerState.mode === 'file') {
      result = await fetchFileLogsForViewer(logViewerState.filePath, lineCount);
    }

    if (!logViewerState.isOpen || seq !== logViewerState.requestSeq) return;

    logViewerState.entries = result.entries || [];
    logViewerState.sourcePathText = result.sourcePath || '';
    logViewerState.lastUpdatedAt = new Date();

    const pathEl = document.getElementById('logSourcePath');
    if (pathEl) {
      pathEl.textContent = logViewerState.sourcePathText;
      pathEl.title = logViewerState.sourcePathText;
    }

    renderLogStreamTabs();
    renderLogSeverityTabs();
    renderLogViewport();

    if (!options.silentToast && !options.fromTail) {
      showToast(`Loaded ${logViewerState.entries.length} log line(s)`, 'success');
    }
  } catch (e) {
    if (logViewerState.isOpen && seq === logViewerState.requestSeq) {
      showToast(`Failed to fetch logs: ${e.message || e}`, 'error');
    }
  } finally {
    if (seq === logViewerState.requestSeq) {
      logViewerState.isFetching = false;
      if (refreshBtn) refreshBtn.classList.remove('is-spinning');
    }
  }
}

function getStreamScopedLogEntries() {
  if (logViewerState.mode !== 'pm2' || logViewerState.streamFilter === 'all') {
    return logViewerState.entries;
  }
  return logViewerState.entries.filter(e => e.stream === logViewerState.streamFilter);
}

function getFilteredLogEntries() {
  let list = getStreamScopedLogEntries();
  if (logViewerState.severityFilter !== 'all') {
    list = list.filter(e => e.level === logViewerState.severityFilter);
  }
  const matcher = buildLogSearchMatcher(logViewerState.searchQuery);
  if (matcher) {
    list = list.filter(e => matcher.matches(e.text));
  }
  return { list, matcher };
}

function renderLogViewport() {
  const viewport = document.getElementById('logViewport');
  const statusEl = document.getElementById('logStatusText');
  const matchBadge = document.getElementById('logMatchBadge');
  if (!viewport) return;

  const prevScrollTop = viewport.scrollTop;
  const totalScoped = getStreamScopedLogEntries().length;
  const { list, matcher } = getFilteredLogEntries();

  if (matchBadge) {
    const hasFilter = Boolean(logViewerState.searchQuery.trim() || logViewerState.severityFilter !== 'all');
    matchBadge.style.display = (hasFilter && totalScoped > 0) ? 'inline-block' : 'none';
    matchBadge.textContent = `${list.length}/${totalScoped}`;
  }

  if (list.length === 0) {
    const isFiltered = logViewerState.entries.length > 0;
    viewport.innerHTML = `
      <div class="log-empty-state">
        <div class="log-empty-title">${isFiltered ? 'No matching log lines' : 'No log output found'}</div>
        <div class="log-empty-sub">${isFiltered
          ? 'Try clearing the search query or switching severity / stream filters.'
          : 'This log source is currently empty. Enable Live tail or tap Refresh to check again.'}</div>
        ${isFiltered ? `<button type="button" class="btn btn-sm btn-secondary" onclick="resetLogViewerFilters()">Clear Filters</button>` : ''}
      </div>
    `;
  } else {
    const showStreamTag = logViewerState.mode === 'pm2' && logViewerState.streamFilter === 'all';
    const hlRe = matcher ? matcher.highlightRe : null;
    const htmlChunks = list.map((entry, idx) => {
      const levelCls = entry.level === 'error'
        ? 'log-line-error'
        : (entry.level === 'warn'
          ? 'log-line-warn'
          : (entry.level === 'success' ? 'log-line-success' : ''));
      const streamTag = showStreamTag && (entry.stream === 'out' || entry.stream === 'err')
        ? `<span class="log-stream-tag ${entry.stream === 'err' ? 'log-stream-err' : 'log-stream-out'}">${entry.stream === 'err' ? 'ERR' : 'OUT'}</span>`
        : '';
      const tsHtml = entry.ts ? `<span class="log-ts">${highlightEscapedText(entry.ts, hlRe)}</span>` : '';
      const bodyHtml = highlightEscapedText(entry.ts ? entry.body : entry.text, hlRe);
      return `<div class="log-line ${levelCls}"><span class="log-ln">${idx + 1}</span>${streamTag}<span class="log-msg">${tsHtml}${bodyHtml}</span></div>`;
    });
    viewport.innerHTML = htmlChunks.join('');
  }

  if (logViewerState.stickToBottom) {
    scrollLogToBottom(false);
  } else {
    viewport.scrollTop = prevScrollTop;
    handleLogViewportScroll();
  }

  if (statusEl) {
    const timeStr = logViewerState.lastUpdatedAt
      ? logViewerState.lastUpdatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      : '—';
    const errCount = list.filter(e => e.level === 'error').length;
    const parts = [`${list.length} line${list.length === 1 ? '' : 's'}`];
    if (errCount > 0) parts.push(`${errCount} err`);
    parts.push(`Updated ${timeStr}`);
    statusEl.textContent = parts.join(' • ');
  }
}

function resetLogViewerFilters() {
  logViewerState.severityFilter = 'all';
  logViewerState.streamFilter = 'all';
  clearLogSearch();
  renderLogStreamTabs();
  renderLogSeverityTabs();
  renderLogViewport();
}

function copyVisibleLogs() {
  const { list } = getFilteredLogEntries();
  if (!list.length) {
    showToast('No log lines to copy', 'warning');
    return;
  }
  const text = list.map(e => e.text).join('\n');
  copyTextToClipboard(text, (ok) => {
    showToast(ok ? `Copied ${list.length} log line(s)` : 'Failed to copy logs', ok ? 'success' : 'error');
  });
}

async function restartPM2FromLogViewer() {
  if (logViewerState.procId === null) return;
  await executePM2Control(logViewerState.procId, 'restart', logViewerState.procName || String(logViewerState.procId));
  setTimeout(() => {
    if (logViewerState.isOpen && logViewerState.mode === 'pm2') {
      refreshLogViewer({ silentToast: true });
    }
  }, 900);
}

function flushPM2FromLogViewer() {
  if (logViewerState.procId === null) return;
  const target = logViewerState.procId;
  const name = logViewerState.procName || String(target);
  showConfirmModal({
    title: 'Flush PM2 Logs',
    message: `Clear saved stdout and stderr log files for "${name}" (#${target})?`,
    confirmText: 'Flush Logs',
    danger: true,
    onConfirm: async () => {
      await executePM2Control(target, 'flush', name);
      if (logViewerState.isOpen && logViewerState.mode === 'pm2') {
        await refreshLogViewer({ silentToast: true });
      }
    }
  });
}

async function restartDockerFromLogViewer() {
  if (!logViewerState.containerId) return;
  await executeDockerControl(logViewerState.containerId, 'restart', logViewerState.containerName || logViewerState.containerId);
  setTimeout(() => {
    if (logViewerState.isOpen && logViewerState.mode === 'docker') {
      refreshLogViewer({ silentToast: true });
    }
  }, 900);
}

async function editFileFromLogViewer() {
  const fp = logViewerState.filePath;
  if (!fp) return;
  closeLogViewer();
  await openRemoteFileEditor(fp, { fromFilesTab: true });
}

window.__handleAndroidBack = function() {
  const modalOverlay = document.getElementById('modalOverlay');
  if (modalOverlay && modalOverlay.classList.contains('active')) {
    closeModal();
    return true;
  }
  const aiChatScreen = document.getElementById('aiChatScreen');
  if (aiChatScreen && aiChatScreen.style.display === 'flex') {
    closeAiChatScreen();
    return true;
  }
  const fileScreen = document.getElementById('fileEditorScreen');
  if (fileScreen && fileScreen.style.display === 'flex') {
    closeFileEditor();
    return true;
  }
  const logScreen = document.getElementById('logViewerScreen');
  if (logScreen && logScreen.style.display === 'flex') {
    closeLogViewer();
    return true;
  }
  const loginScreen = document.getElementById('loginScreen');
  if (loginScreen && loginScreen.style.display === 'flex' && appState.isConnected) {
    closeLoginScreen();
    return true;
  }
  if (appState.currentTab === 'more' && appState.moreFeature) {
    closeMoreFeature();
    return true;
  }
  return false;
};

// ============================================================================
// MORE HUB & FEATURE MODULES (Nginx, Tunnels, Users, Git Tokens, AI Keys, Settings)
// ============================================================================

const MORE_FEATURE_META = {
  nginx: {
    title: 'Nginx Manager',
    subtitle: 'Virtual hosts, reverse proxies & reload',
    actionsHtml: () => `
      <button type="button" class="icon-btn-sm" onclick="refreshActiveMoreFeature({ force: true })" title="Refresh Nginx">${UI_ICONS.restart}</button>
      <button type="button" class="btn btn-sm btn-primary" onclick="openAddNginxSiteModal()">+ Site</button>
    `
  },
  tunnels: {
    title: 'Tunnels & Ports',
    subtitle: 'SSH port forwards, Cloudflared & listeners',
    actionsHtml: () => `
      <button type="button" class="icon-btn-sm" onclick="refreshActiveMoreFeature({ force: true })" title="Refresh Tunnels">${UI_ICONS.restart}</button>
      <button type="button" class="btn btn-sm btn-primary" onclick="openTunnelModal()">+ Tunnel</button>
    `
  },
  users: {
    title: 'User Management',
    subtitle: 'OS users, sudo access & SSH authorized keys',
    actionsHtml: () => `
      <button type="button" class="icon-btn-sm" onclick="refreshActiveMoreFeature({ force: true })" title="Refresh Users">${UI_ICONS.restart}</button>
      <button type="button" class="btn btn-sm btn-primary" onclick="openCreateUserModal()">+ User</button>
    `
  },
  projects: {
    title: 'Projects & Deploy',
    subtitle: 'Git repositories, pull & logs',
    actionsHtml: () => `
      <button type="button" class="icon-btn-sm" onclick="refreshActiveMoreFeature({ force: true })" title="Refresh Projects">${UI_ICONS.restart}</button>
      <button type="button" class="btn btn-sm btn-primary" onclick="openAddProjectModal()">+ Project</button>
    `
  },
  git_tokens: {
    title: 'Git Tokens',
    subtitle: 'Personal access tokens & server git credentials',
    actionsHtml: () => `
      <button type="button" class="btn btn-sm btn-primary" onclick="openGitTokenModal()">+ Token</button>
    `
  },
  ai_keys: {
    title: 'AI Keys',
    subtitle: 'LLM provider API keys & .env sync',
    actionsHtml: () => `
      <button type="button" class="btn btn-sm btn-primary" onclick="openAiKeyModal()">+ Key</button>
    `
  },
  settings: {
    title: 'Settings',
    subtitle: 'Theme, App Lock, telemetry, servers & session',
    actionsHtml: () => ''
  }
};

function loadJsonArrayStorage(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function saveJsonArrayStorage(key, arr) {
  try {
    localStorage.setItem(key, JSON.stringify(Array.isArray(arr) ? arr : []));
  } catch (_) {}
}

function loadMoreVaultsFromStorage() {
  appState.gitTokens = loadJsonArrayStorage(GIT_TOKENS_STORAGE_KEY);
  appState.aiKeys = loadJsonArrayStorage(AI_KEYS_STORAGE_KEY);
  appState.tunnelsSaved = loadJsonArrayStorage(TUNNELS_STORAGE_KEY);
}

function resetMoreRemoteState() {
  appState.nginx = {
    installed: true,
    active: false,
    version: '',
    sites: [],
    layout: 'debian',
    sitesDir: '/etc/nginx/sites-available',
    enabledDir: '/etc/nginx/sites-enabled',
    loaded: false,
    error: ''
  };
  appState.tunnelsServer = [];
  appState.tunnelPorts = [];
  appState.tunnelsLoaded = false;
  appState.users = [];
  appState.usersActiveSessions = '';
  appState.usersOsType = 'Linux';
  appState.usersLoaded = false;
  appState.gitServerInfo = '';
  updateMoreHubBadges();
  if (appState.currentTab === 'more' && appState.moreFeature) {
    renderActiveMoreFeature();
  }
}

function updateMoreHubBadges() {
  setElTextIfChanged(document.getElementById('moreBadgeGitTokens'), String((appState.gitTokens || []).length));
  setElTextIfChanged(document.getElementById('moreBadgeAiKeys'), String((appState.aiKeys || []).length));
  setElTextIfChanged(document.getElementById('moreBadgeTunnels'), String((appState.tunnelsSaved || []).length));
  const nginxBadge = appState.nginx && appState.nginx.loaded
    ? `${(appState.nginx.sites || []).length} sites`
    : 'Sites';
  setElTextIfChanged(document.getElementById('moreBadgeNginx'), nginxBadge);
  const usersBadge = appState.usersLoaded ? `${(appState.users || []).length}` : 'OS';
  setElTextIfChanged(document.getElementById('moreBadgeUsers'), usersBadge);
  const projBadge = appState.projectsLoaded ? `${(appState.projects || []).length}` : 'Git';
  setElTextIfChanged(document.getElementById('moreBadgeProjects'), projBadge);
  if (typeof updateAiChatHubBadge === 'function') {
    updateAiChatHubBadge();
  }
}

function openMoreFeature(featureId) {
  if (!MORE_FEATURE_META[featureId]) return;
  appState.moreFeature = featureId;

  const hub = document.getElementById('moreHubView');
  const detail = document.getElementById('moreFeatureView');
  if (hub) {
    hub.classList.remove('is-returning');
    hub.style.display = 'none';
  }
  if (detail) {
    detail.style.display = 'block';
    animatePanelEnter(detail, 'is-entering');
  }

  const meta = MORE_FEATURE_META[featureId];
  setElTextIfChanged(document.getElementById('moreFeatureTitle'), meta.title);
  setElTextIfChanged(document.getElementById('moreFeatureSubtitle'), meta.subtitle);
  const actionsEl = document.getElementById('moreFeatureActions');
  if (actionsEl) {
    actionsEl.innerHTML = meta.actionsHtml();
  }

  document.querySelectorAll('.more-feature-panel').forEach(panel => {
    panel.style.display = panel.id === `morePanel-${featureId}` ? 'block' : 'none';
  });

  const mainContent = document.getElementById('mainContent');
  if (mainContent) mainContent.scrollTop = 0;

  renderActiveMoreFeature();
  refreshActiveMoreFeature({ silent: true });
}

function closeMoreFeature() {
  appState.moreFeature = null;
  const hub = document.getElementById('moreHubView');
  const detail = document.getElementById('moreFeatureView');
  if (detail) {
    detail.classList.remove('is-entering');
    detail.style.display = 'none';
  }
  if (hub) {
    hub.style.display = 'block';
    animatePanelEnter(hub, 'is-returning');
  }
  updateMoreHubBadges();
}

function renderActiveMoreFeature() {
  const f = appState.moreFeature;
  if (f === 'nginx') renderNginxView();
  else if (f === 'tunnels') {
    renderTunnelsSaved();
    renderTunnelsServer();
    renderTunnelPorts();
  } else if (f === 'users') renderUsersList();
  else if (f === 'projects') renderProjects();
  else if (f === 'git_tokens') renderGitTokens();
  else if (f === 'ai_keys') renderAiKeys();
  else if (f === 'settings') {
    renderAppLockSettings();
    renderAiChatSettings();
  }
}

async function refreshActiveMoreFeature(options = {}) {
  const f = appState.moreFeature;
  if (!f) {
    updateMoreHubBadges();
    return;
  }

  if (f === 'git_tokens') {
    renderGitTokens();
    if (appState.isConnected && (options.force || !appState.gitServerInfo)) {
      await refreshGitServerInfo({ silent: options.silent });
    }
    return;
  }
  if (f === 'ai_keys') {
    renderAiKeys();
    return;
  }
  if (f === 'settings') {
    updateConnectedUIState(appState.activeServer);
    renderSettingsThemeUI();
    renderAppLockSettings();
    loadAiChatConfig();
    return;
  }

  if (!appState.isConnected) {
    renderActiveMoreFeature();
    if (options.force) showToast('Connect to a server first', 'warning');
    return;
  }

  if (f === 'nginx' && (options.force || !appState.nginx.loaded)) {
    await fetchLiveNginx();
    renderNginxView();
    updateMoreHubBadges();
    if (!options.silent) showToast('Nginx configs refreshed', 'success');
  } else if (f === 'tunnels' && (options.force || !appState.tunnelsLoaded)) {
    await fetchLiveTunnelsAndPorts();
    renderTunnelsSaved();
    renderTunnelsServer();
    renderTunnelPorts();
    updateMoreHubBadges();
    if (!options.silent) showToast('Tunnels & ports refreshed', 'success');
  } else if (f === 'users' && (options.force || !appState.usersLoaded)) {
    await fetchLiveUsers();
    renderUsersList();
    updateMoreHubBadges();
    if (!options.silent) showToast('System users refreshed', 'success');
  } else if (f === 'projects' && (options.force || !appState.projectsLoaded)) {
    await fetchLiveProjects();
    renderProjects();
    updateMoreHubBadges();
    if (!options.silent) showToast('Projects refreshed', 'success');
  }
}

function maskSecretValue(secret) {
  const s = String(secret || '');
  if (!s) return '••••••••';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••••${s.slice(-4)}`;
}

function toggleSecretReveal(revealKey, renderFn) {
  if (_revealedSecretIds.has(revealKey)) {
    _revealedSecretIds.delete(revealKey);
  } else {
    _revealedSecretIds.add(revealKey);
  }
  if (typeof renderFn === 'function') renderFn();
}

function buildAdminPathSetup(bin = 'nginx') {
  return `export PATH="/usr/sbin:/sbin:/usr/local/sbin:/opt/homebrew/sbin:/opt/homebrew/bin:/usr/local/bin:$PATH"; ${buildRemotePathSetup(bin)}`;
}

// ----------------------------------------------------------------------------
// 1. NGINX MANAGER
// ----------------------------------------------------------------------------
let _nginxFetchPromise = null;

async function fetchLiveNginx() {
  if (!appState.isConnected) return;
  if (_nginxFetchPromise) return _nginxFetchPromise;

  _nginxFetchPromise = (async () => {
    const script = [
      buildAdminPathSetup('nginx'),
      `if ! command -v nginx >/dev/null 2>&1; then echo "__NGINX_NOT_FOUND__"; exit 0; fi`,
      `echo "===NGINX_VER==="`,
      `nginx -v 2>&1`,
      `echo "===NGINX_STATE==="`,
      `if command -v systemctl >/dev/null 2>&1; then systemctl is-active nginx 2>/dev/null || true; fi`,
      `pgrep -x nginx >/dev/null 2>&1 && echo "PID_UP" || echo "PID_DOWN"`,
      `echo "===NGINX_DIRS==="`,
      `for d in /etc/nginx/sites-available /etc/nginx/sites-enabled /etc/nginx/conf.d /opt/homebrew/etc/nginx/servers /usr/local/etc/nginx/servers; do [ -d "$d" ] && echo "$d"; done`,
      `echo "===NGINX_ENABLED_TARGETS==="`,
      `if [ -d /etc/nginx/sites-enabled ]; then for f in /etc/nginx/sites-enabled/*; do [ -e "$f" ] || [ -L "$f" ] || continue; tgt=$(readlink -f "$f" 2>/dev/null || readlink "$f" 2>/dev/null || echo "$f"); printf "%s|%s\\n" "$f" "$tgt"; done; fi`,
      `echo "===NGINX_FILES==="`,
      `scan_dir() { dir="$1"; kind="$2"; [ -d "$dir" ] || return 0; for f in "$dir"/*; do [ -f "$f" ] || continue; sn=$(grep -E '^\\s*server_name\\s+' "$f" 2>/dev/null | head -n 3 | sed -E 's/^\\s*server_name\\s+//; s/;.*$//' | tr '\\n' ' ' | xargs); ls_p=$(grep -E '^\\s*listen\\s+' "$f" 2>/dev/null | head -n 2 | sed -E 's/^\\s*listen\\s+//; s/;.*$//' | tr '\\n' ' ' | xargs); px=$(grep -E '^\\s*proxy_pass\\s+' "$f" 2>/dev/null | head -n 1 | sed -E 's/^\\s*proxy_pass\\s+//; s/;.*$//' | xargs); rt=$(grep -E '^\\s*root\\s+' "$f" 2>/dev/null | head -n 1 | sed -E 's/^\\s*root\\s+//; s/;.*$//' | xargs); printf "%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n" "$kind" "$f" "$sn" "$ls_p" "$px" "$rt"; done; }`,
      `scan_dir /etc/nginx/sites-available sites-available`,
      `scan_dir /etc/nginx/conf.d conf.d`,
      `scan_dir /opt/homebrew/etc/nginx/servers brew`,
      `scan_dir /usr/local/etc/nginx/servers brew`
    ].join('; ');

    const res = await runSSHCommand(script);
    const stdout = res.stdout || '';

    if (stdout.includes('__NGINX_NOT_FOUND__')) {
      appState.nginx.installed = false;
      appState.nginx.active = false;
      appState.nginx.version = 'Not installed';
      appState.nginx.sites = [];
      appState.nginx.loaded = true;
      appState.nginx.error = '';
      return;
    }

    const sections = splitTelemetrySections(stdout);
    const verLine = (sections.NGINX_VER || []).join(' ').trim();
    const stateLines = (sections.NGINX_STATE || []).map(l => l.trim()).filter(Boolean);
    const dirs = (sections.NGINX_DIRS || []).map(l => l.trim()).filter(Boolean);

    const enabledSet = new Set();
    const enabledLinkMap = new Map();
    (sections.NGINX_ENABLED_TARGETS || []).forEach(line => {
      const idx = line.indexOf('|');
      if (idx < 0) return;
      const linkPath = line.slice(0, idx).trim();
      const targetPath = line.slice(idx + 1).trim();
      if (targetPath) {
        enabledSet.add(targetPath);
        enabledLinkMap.set(targetPath, linkPath);
      }
      if (linkPath) {
        enabledSet.add(linkPath);
      }
    });

    const sites = [];
    const seenPaths = new Set();
    (sections.NGINX_FILES || []).forEach(line => {
      if (!line.trim()) return;
      const parts = line.split('\t');
      const kind = (parts[0] || '').trim();
      const filePath = (parts[1] || '').trim();
      if (!filePath || seenPaths.has(filePath)) return;
      seenPaths.add(filePath);
      const fileName = filePath.split('/').pop() || filePath;
      const serverName = (parts[2] || '').trim() || '—';
      const listen = (parts[3] || '').trim() || '80';
      const proxyPass = (parts[4] || '').trim();
      const rootDir = (parts[5] || '').trim();

      let enabled = true;
      let canToggle = false;
      let enabledPath = '';
      if (kind === 'sites-available') {
        canToggle = true;
        enabled = enabledSet.has(filePath);
        enabledPath = enabledLinkMap.get(filePath) || `/etc/nginx/sites-enabled/${fileName}`;
      } else if (kind === 'conf.d' && !fileName.endsWith('.conf')) {
        enabled = false;
      }

      sites.push({
        id: hashStableKey(filePath),
        name: fileName,
        kind,
        path: filePath,
        enabledPath,
        canToggle,
        enabled,
        serverName,
        listen,
        proxyPass,
        rootDir
      });
    });

    const hasSitesLayout = dirs.includes('/etc/nginx/sites-available');
    const brewDir = dirs.find(d => d.includes('nginx/servers'));

    appState.nginx = {
      installed: true,
      active: stateLines.includes('active') || stateLines.includes('PID_UP'),
      version: verLine.replace(/^nginx version:\s*/i, '') || 'nginx',
      sites,
      layout: hasSitesLayout ? 'debian' : (brewDir ? 'brew' : 'confd'),
      sitesDir: hasSitesLayout ? '/etc/nginx/sites-available' : (brewDir || '/etc/nginx/conf.d'),
      enabledDir: '/etc/nginx/sites-enabled',
      loaded: true,
      error: res.exitCode !== 0 && !stdout ? (res.stderr || 'Failed to inspect Nginx') : ''
    };
  })();

  try {
    await _nginxFetchPromise;
  } finally {
    _nginxFetchPromise = null;
  }
}

function renderNginxView() {
  const badge = document.getElementById('nginxServiceBadge');
  const verEl = document.getElementById('nginxVersionText');
  const sumEl = document.getElementById('nginxConfigSummary');
  const nx = appState.nginx;

  if (!appState.isConnected) {
    if (badge) { badge.className = 'badge badge-muted'; setElTextIfChanged(badge, 'Disconnected'); }
    setElTextIfChanged(verEl, 'Connect to a server');
    setElTextIfChanged(sumEl, 'SSH connection required to inspect Nginx virtual hosts.');
    const container = document.getElementById('nginxSitesContainer');
    if (container) container.innerHTML = renderEmptyState('Not connected', 'Connect to a remote server to view and edit Nginx sites.');
    return;
  }

  if (!nx.installed) {
    if (badge) { badge.className = 'badge badge-errored'; setElTextIfChanged(badge, 'Not Installed'); }
    setElTextIfChanged(verEl, 'nginx binary not found');
    setElTextIfChanged(sumEl, 'Install nginx on this server to manage virtual hosts and reverse proxies.');
    const container = document.getElementById('nginxSitesContainer');
    if (container) container.innerHTML = renderEmptyState('Nginx not installed', 'No nginx binary was found in PATH or /usr/sbin.');
    return;
  }

  if (badge) {
    badge.className = `badge ${nx.active ? 'badge-online' : 'badge-stopped'}`;
    setElTextIfChanged(badge, nx.active ? 'Running' : 'Stopped');
  }
  setElTextIfChanged(verEl, nx.version || 'nginx');
  const enabledCount = (nx.sites || []).filter(s => s.enabled).length;
  setElTextIfChanged(sumEl, `${(nx.sites || []).length} config(s) · ${enabledCount} enabled · ${nx.sitesDir}`);
  renderNginxSites();
}

function createNginxSiteCardEl() {
  const card = document.createElement('div');
  card.className = 'more-item-card';
  card.innerHTML = `
    <div class="item-header">
      <div>
        <div class="item-title nx-title"></div>
        <div class="item-sub nx-path font-mono"></div>
      </div>
      <span class="badge nx-badge"></span>
    </div>
    <div class="more-meta-chips nx-chips"></div>
    <div class="item-controls nx-controls"></div>
  `;
  return card;
}

function updateNginxSiteCardEl(card, s) {
  setElTextIfChanged(card.querySelector('.nx-title'), s.name);
  setElTextIfChanged(card.querySelector('.nx-path'), s.path);
  const badge = card.querySelector('.nx-badge');
  if (badge) {
    const cls = `badge ${s.enabled ? 'badge-online' : 'badge-muted'}`;
    if (badge.className !== cls) badge.className = cls;
    setElTextIfChanged(badge, s.enabled ? 'Enabled' : 'Disabled');
  }
  const chipsEl = card.querySelector('.nx-chips');
  const chipSig = `${s.serverName}|${s.listen}|${s.proxyPass}|${s.rootDir}`;
  if (chipsEl && chipsEl.dataset.sig !== chipSig) {
    chipsEl.dataset.sig = chipSig;
    const chips = [];
    if (s.serverName && s.serverName !== '—') chips.push(`<span class="more-meta-chip is-cyan">${escapeHtml(s.serverName)}</span>`);
    if (s.listen) chips.push(`<span class="more-meta-chip">listen ${escapeHtml(s.listen)}</span>`);
    if (s.proxyPass) chips.push(`<span class="more-meta-chip is-indigo">→ ${escapeHtml(s.proxyPass)}</span>`);
    else if (s.rootDir) chips.push(`<span class="more-meta-chip">root ${escapeHtml(s.rootDir)}</span>`);
    chipsEl.innerHTML = chips.join('');
  }
  const ctrlEl = card.querySelector('.nx-controls');
  const ctrlSig = `${s.path}|${s.enabled}|${s.canToggle}`;
  if (ctrlEl && ctrlEl.dataset.sig !== ctrlSig) {
    ctrlEl.dataset.sig = ctrlSig;
    ctrlEl.innerHTML = `
      <button type="button" class="btn btn-sm btn-secondary nx-edit">${UI_ICONS.edit} Edit</button>
      ${s.canToggle ? `<button type="button" class="btn btn-sm ${s.enabled ? 'btn-secondary' : 'btn-primary'} nx-toggle">${s.enabled ? 'Disable' : 'Enable'}</button>` : ''}
      <button type="button" class="btn btn-sm btn-danger-outline nx-del">${UI_ICONS.trash} Remove</button>
    `;
  }
  const editBtn = card.querySelector('.nx-edit');
  if (editBtn) editBtn.onclick = () => openRemoteFileEditor(s.path, { fallbackDir: appState.nginx.sitesDir });
  const toggleBtn = card.querySelector('.nx-toggle');
  if (toggleBtn) toggleBtn.onclick = () => toggleNginxSite(s.path);
  const delBtn = card.querySelector('.nx-del');
  if (delBtn) delBtn.onclick = () => deleteNginxSite(s.path);
}

function renderNginxSites() {
  const container = document.getElementById('nginxSitesContainer');
  if (!container || !appState.isConnected || !appState.nginx.installed) return;
  const q = (document.getElementById('nginxSearchInput')?.value || '').trim().toLowerCase();
  const list = (appState.nginx.sites || []).filter(s =>
    !q ||
    s.name.toLowerCase().includes(q) ||
    s.serverName.toLowerCase().includes(q) ||
    (s.proxyPass || '').toLowerCase().includes(q) ||
    s.path.toLowerCase().includes(q)
  );
  reconcileKeyedList(
    container,
    list,
    s => s.path,
    createNginxSiteCardEl,
    updateNginxSiteCardEl,
    renderEmptyState('No Nginx configs found', q ? 'Try clearing your search filter.' : 'Tap + Site above to create a new virtual host or reverse proxy.')
  );
}

async function testNginxConfig() {
  if (!appState.isConnected) { showToast('Connect to a server first', 'warning'); return; }
  showToast('Running nginx -t...');
  const res = await runSSHCommand(`${buildAdminPathSetup('nginx')}nginx -t 2>&1`);
  const out = (res.stdout || res.stderr || '').trim();
  if (res.exitCode === 0) {
    showToast('Nginx configuration syntax is valid', 'success');
  } else {
    openModal('Nginx Config Test Failed', `<pre class="form-input font-mono" style="height:220px; overflow-y:auto;">${escapeHtml(out || 'nginx -t failed')}</pre>`);
    showToast('Nginx syntax check failed', 'error');
  }
}

async function reloadNginxService() {
  if (!appState.isConnected) { showToast('Connect to a server first', 'warning'); return; }
  recordRecentAction({
    id: 'sys:reload_web',
    type: 'web_reload',
    title: 'Reload Web Server',
    subtitle: 'Nginx',
    category: 'web',
    params: {}
  });
  showToast('Testing & reloading Nginx...');
  const cmd = `${buildAdminPathSetup('nginx')}nginx -t 2>&1 && (systemctl reload nginx 2>&1 || nginx -s reload 2>&1 || brew services reload nginx 2>&1)`;
  const res = await runSSHCommand(cmd);
  const out = (res.stdout || res.stderr || '').trim();
  await fetchLiveNginx();
  renderNginxView();
  if (res.exitCode === 0) {
    showToast('Nginx reloaded successfully', 'success');
  } else {
    openModal('Nginx Reload Output', `<pre class="form-input font-mono" style="height:200px; overflow-y:auto;">${escapeHtml(out || 'Reload failed')}</pre>`);
    showToast('Nginx reload failed', 'error');
  }
}

async function toggleNginxSite(sitePath) {
  const site = (appState.nginx.sites || []).find(s => s.path === sitePath);
  if (!site || !site.canToggle) return;
  const linkPath = site.enabledPath || `/etc/nginx/sites-enabled/${site.name}`;
  const actionLabel = site.enabled ? 'Disable' : 'Enable';
  showToast(`${actionLabel === 'Enable' ? 'Enabling' : 'Disabling'} ${site.name}...`);
  const cmd = site.enabled
    ? `${buildAdminPathSetup('nginx')}rm -f ${shellSingleQuote(linkPath)} && nginx -t 2>&1 && (systemctl reload nginx 2>&1 || nginx -s reload 2>&1)`
    : `${buildAdminPathSetup('nginx')}ln -sf ${shellSingleQuote(site.path)} ${shellSingleQuote(linkPath)} && nginx -t 2>&1 && (systemctl reload nginx 2>&1 || nginx -s reload 2>&1)`;
  const res = await runSSHCommand(cmd);
  await fetchLiveNginx();
  renderNginxView();
  if (res.exitCode === 0) {
    showToast(`${site.name} ${site.enabled ? 'disabled' : 'enabled'} & reloaded`, 'success');
  } else {
    openModal(`Nginx ${actionLabel} Output`, `<pre class="form-input font-mono" style="height:200px; overflow-y:auto;">${escapeHtml((res.stdout || res.stderr || '').trim())}</pre>`);
    showToast(`Failed to ${actionLabel.toLowerCase()} ${site.name}`, 'error');
  }
}

function deleteNginxSite(sitePath) {
  const site = (appState.nginx.sites || []).find(s => s.path === sitePath);
  if (!site) return;
  showConfirmModal({
    title: 'Remove Nginx Site Config',
    message: `Delete "${site.name}" (${site.path}) and reload Nginx?`,
    confirmText: 'Remove Config',
    danger: true,
    onConfirm: async () => {
      showToast(`Removing ${site.name}...`);
      const parts = [`rm -f ${shellSingleQuote(site.path)}`];
      if (site.enabledPath) parts.push(`rm -f ${shellSingleQuote(site.enabledPath)}`);
      parts.push(`(nginx -t >/dev/null 2>&1 && (systemctl reload nginx 2>/dev/null || nginx -s reload 2>/dev/null || true))`);
      const res = await runSSHCommand(`${buildAdminPathSetup('nginx')}${parts.join(' && ')}`);
      await fetchLiveNginx();
      renderNginxView();
      updateMoreHubBadges();
      showToast(res.exitCode === 0 ? `Removed ${site.name}` : (res.stderr || 'Failed to remove site'), res.exitCode === 0 ? 'success' : 'error');
    }
  });
}

function openAddNginxSiteModal() {
  if (!appState.isConnected) { showToast('Connect to a server first', 'warning'); return; }
  openModal('New Nginx Site', `
    <form onsubmit="saveNewNginxSite(event)">
      <div class="form-group">
        <label>Domain / Server Name</label>
        <input type="text" id="nxDomain" class="form-input" placeholder="api.example.com" required>
      </div>
      <div class="form-row">
        <div class="form-group flex-1">
          <label>Listen Port</label>
          <input type="number" id="nxListenPort" class="form-input" value="80" min="1" max="65535" required>
        </div>
        <div class="form-group flex-2">
          <label>Config Mode</label>
          <select id="nxMode" class="form-input" onchange="toggleNginxModalMode()">
            <option value="proxy">Reverse Proxy (proxy_pass)</option>
            <option value="static">Static Root Directory</option>
          </select>
        </div>
      </div>
      <div class="form-group" id="nxUpstreamGroup">
        <label>Upstream URL or Port</label>
        <input type="text" id="nxUpstream" class="form-input font-mono" value="http://127.0.0.1:3000" placeholder="http://127.0.0.1:3000 or 3000">
      </div>
      <div class="form-group" id="nxRootGroup" style="display:none;">
        <label>Document Root Path</label>
        <input type="text" id="nxRootPath" class="form-input font-mono" value="/var/www/html" placeholder="/var/www/site">
      </div>
      <div class="form-check-row">
        <label class="custom-checkbox-label">
          <input type="checkbox" id="nxEnableNow" checked>
          <span class="checkbox-custom"></span>
          <span>Enable site &amp; reload Nginx automatically</span>
        </label>
      </div>
      <button type="submit" class="btn btn-primary btn-block">Create Nginx Config</button>
    </form>
  `);
}

function toggleNginxModalMode() {
  const mode = document.getElementById('nxMode')?.value || 'proxy';
  const up = document.getElementById('nxUpstreamGroup');
  const rt = document.getElementById('nxRootGroup');
  if (up) up.style.display = mode === 'proxy' ? 'block' : 'none';
  if (rt) rt.style.display = mode === 'static' ? 'block' : 'none';
}

async function saveNewNginxSite(e) {
  e.preventDefault();
  const rawDomain = (document.getElementById('nxDomain')?.value || '').trim();
  const listenPort = parseInt(document.getElementById('nxListenPort')?.value || '80', 10) || 80;
  const mode = document.getElementById('nxMode')?.value || 'proxy';
  let upstream = (document.getElementById('nxUpstream')?.value || '').trim();
  const rootPath = (document.getElementById('nxRootPath')?.value || '/var/www/html').trim();
  const enableNow = document.getElementById('nxEnableNow')?.checked ?? true;

  const safeFile = rawDomain.replace(/[^a-zA-Z0-9._-]/g, '');
  if (!rawDomain || !safeFile) {
    showToast('Enter a valid domain or site name', 'error');
    return;
  }

  let locationBlock = '';
  if (mode === 'proxy') {
    if (/^\d{1,5}$/.test(upstream)) upstream = `http://127.0.0.1:${upstream}`;
    if (!/^https?:\/\//i.test(upstream)) upstream = `http://${upstream}`;
    locationBlock = [
      `    location / {`,
      `        proxy_pass ${upstream};`,
      `        proxy_http_version 1.1;`,
      `        proxy_set_header Upgrade $http_upgrade;`,
      `        proxy_set_header Connection "upgrade";`,
      `        proxy_set_header Host $host;`,
      `        proxy_set_header X-Real-IP $remote_addr;`,
      `        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`,
      `        proxy_set_header X-Forwarded-Proto $scheme;`,
      `    }`
    ].join('\n');
  } else {
    locationBlock = [
      `    root ${rootPath};`,
      `    index index.html index.htm;`,
      `    location / {`,
      `        try_files $uri $uri/ =404;`,
      `    }`
    ].join('\n');
  }

  const confText = [
    `server {`,
    `    listen ${listenPort};`,
    `    server_name ${rawDomain};`,
    ``,
    locationBlock,
    `}`,
    ``
  ].join('\n');

  const isDebian = appState.nginx.layout === 'debian';
  const fileName = isDebian ? safeFile : (safeFile.endsWith('.conf') ? safeFile : `${safeFile}.conf`);
  const targetDir = appState.nginx.sitesDir || '/etc/nginx/sites-available';
  const targetPath = `${targetDir}/${fileName}`;
  const enabledPath = `/etc/nginx/sites-enabled/${fileName}`;
  const marker = `__OPS_NGINX_${Date.now()}__`;

  let cmd = `${buildAdminPathSetup('nginx')}mkdir -p ${shellSingleQuote(targetDir)} && cat << '${marker}' > ${shellSingleQuote(targetPath)}\n${confText}\n${marker}`;
  if (enableNow) {
    if (isDebian) {
      cmd += ` && ln -sf ${shellSingleQuote(targetPath)} ${shellSingleQuote(enabledPath)}`;
    }
    cmd += ` && nginx -t 2>&1 && (systemctl reload nginx 2>&1 || nginx -s reload 2>&1 || true)`;
  }

  showToast(`Creating ${fileName}...`);
  const res = await runSSHCommand(cmd);
  if (res.exitCode !== 0) {
    openModal('Nginx Create Output', `<pre class="form-input font-mono" style="height:220px; overflow-y:auto;">${escapeHtml((res.stdout || res.stderr || 'Failed to create site').trim())}</pre>`);
    showToast('Failed to apply Nginx site', 'error');
    return;
  }

  closeModal();
  await fetchLiveNginx();
  renderNginxView();
  updateMoreHubBadges();
  showToast(`Created Nginx site ${fileName}`, 'success');
}

function viewNginxLogs() {
  if (!appState.isConnected) { showToast('Connect to a server first', 'warning'); return; }
  openModal('Nginx Log Files', `
    <p class="confirm-dialog-msg" style="margin-bottom:12px;">Choose which Nginx log stream to inspect in the full-screen log viewer:</p>
    <div class="pm2-sheet-grid">
      <button type="button" class="pm2-sheet-btn" onclick="openNginxLogFile('/var/log/nginx/error.log', 'Nginx Error Log')">Error Log</button>
      <button type="button" class="pm2-sheet-btn" onclick="openNginxLogFile('/var/log/nginx/access.log', 'Nginx Access Log')">Access Log</button>
    </div>
  `);
}

async function openNginxLogFile(logPath, title) {
  closeModal();
  await openLogViewer({
    mode: 'file',
    title,
    subtitle: logPath,
    badge: 'NGINX',
    filePath: logPath,
    fileName: logPath.split('/').pop() || 'nginx.log'
  });
}

// ----------------------------------------------------------------------------
// 2. TUNNELS & PORTS MANAGER
// ----------------------------------------------------------------------------
function saveTunnelsToStorage() {
  saveJsonArrayStorage(TUNNELS_STORAGE_KEY, appState.tunnelsSaved);
  updateMoreHubBadges();
}

function switchTunnelSegment(seg) {
  appState.tunnelSegment = seg;
  const map = {
    saved: ['segTunSaved', 'tunnelSavedView'],
    server: ['segTunServer', 'tunnelServerView'],
    ports: ['segTunPorts', 'tunnelPortsView']
  };
  Object.entries(map).forEach(([k, [btnId, viewId]]) => {
    const btn = document.getElementById(btnId);
    const view = document.getElementById(viewId);
    if (btn) btn.classList.toggle('active', k === seg);
    if (view) {
      const show = (k === seg);
      const wasHidden = view.style.display === 'none';
      view.style.display = show ? 'block' : 'none';
      if (show && wasHidden) animatePanelEnter(view);
    }
  });
  if (seg !== 'saved' && appState.isConnected && !appState.tunnelsLoaded) {
    fetchLiveTunnelsAndPorts().then(() => {
      renderTunnelsServer();
      renderTunnelPorts();
    });
  }
}

function buildTunnelCommand(t) {
  const srv = appState.activeServer;
  const user = (t.sshUser || (srv && srv.user) || 'user').trim();
  const host = (t.sshHost || (srv && srv.host) || 'server.example.com').trim();
  const port = parseInt(t.sshPort || (srv && srv.port) || 22, 10) || 22;
  const portFlag = port !== 22 ? ` -p ${port}` : '';

  if (t.mode === 'cloudflared') {
    return `cloudflared tunnel run ${t.tunnelName || t.name || 'my-tunnel'}`;
  }
  if (t.mode === 'socks') {
    return `ssh -N -D ${t.localPort || 1080}${portFlag} ${user}@${host}`;
  }
  if (t.mode === 'remote') {
    return `ssh -N -R ${t.remotePort || 8080}:${t.remoteHost || '127.0.0.1'}:${t.localPort || 3000}${portFlag} ${user}@${host}`;
  }
  return `ssh -N -L ${t.localPort || 5432}:${t.remoteHost || '127.0.0.1'}:${t.remotePort || 5432}${portFlag} ${user}@${host}`;
}

function renderTunnelsSaved() {
  const container = document.getElementById('tunnelsSavedContainer');
  if (!container) return;
  const list = appState.tunnelsSaved || [];
  if (list.length === 0) {
    container.innerHTML = renderEmptyState('No saved tunnel rules', 'Tap + Tunnel above to configure SSH -L/-R/-D port forwards or Cloudflared tunnels.');
    return;
  }
  container.innerHTML = list.map(t => {
    const cmd = buildTunnelCommand(t);
    const modeLabel = t.mode === 'cloudflared' ? 'Cloudflared' : (t.mode === 'remote' ? 'Remote -R' : (t.mode === 'socks' ? 'SOCKS -D' : 'Local -L'));
    const routeText = t.mode === 'cloudflared'
      ? `Tunnel: ${t.tunnelName || t.name}`
      : (t.mode === 'socks'
        ? `127.0.0.1:${t.localPort} (SOCKS5)`
        : `${t.localPort} ↔ ${t.remoteHost || '127.0.0.1'}:${t.remotePort}`);
    return `
      <div class="more-item-card">
        <div class="item-header">
          <div>
            <div class="item-title">${escapeHtml(t.name)}</div>
            <div class="item-sub font-mono">${escapeHtml(routeText)}</div>
          </div>
          <span class="badge badge-online">${escapeHtml(modeLabel)}</span>
        </div>
        <div class="secret-value-bar">
          <span class="secret-value-text">${escapeHtml(cmd)}</span>
        </div>
        <div class="item-controls" style="margin-top:10px;">
          <button type="button" class="btn btn-sm btn-secondary" onclick="copyTunnelCommand('${escapeHtml(t.id)}')">${UI_ICONS.copy} Copy Cmd</button>
          <button type="button" class="btn btn-sm btn-secondary" onclick="openTunnelModal('${escapeHtml(t.id)}')">${UI_ICONS.edit} Edit</button>
          <button type="button" class="btn btn-sm btn-danger-outline" onclick="deleteSavedTunnel('${escapeHtml(t.id)}')">${UI_ICONS.trash} Remove</button>
        </div>
      </div>
    `;
  }).join('');
}

function openTunnelModal(editId = '') {
  const existing = editId ? (appState.tunnelsSaved || []).find(x => x.id === editId) : null;
  const t = existing || {
    name: '',
    mode: 'local',
    localPort: 5432,
    remoteHost: '127.0.0.1',
    remotePort: 5432,
    tunnelName: ''
  };
  openModal(existing ? 'Edit Tunnel Rule' : 'New Tunnel Rule', `
    <form onsubmit="saveTunnelForm(event, ${escapeHtml(JSON.stringify(editId || ''))})">
      <div class="form-group">
        <label>Tunnel Name</label>
        <input type="text" id="tunName" class="form-input" value="${escapeHtml(t.name)}" placeholder="Prod Postgres / Web Tunnel" required>
      </div>
      <div class="form-group">
        <label>Tunnel Type</label>
        <select id="tunMode" class="form-input" onchange="toggleTunnelFormFields()">
          <option value="local" ${t.mode === 'local' ? 'selected' : ''}>Local Port Forward (ssh -L)</option>
          <option value="remote" ${t.mode === 'remote' ? 'selected' : ''}>Remote Port Forward (ssh -R)</option>
          <option value="socks" ${t.mode === 'socks' ? 'selected' : ''}>SOCKS5 Proxy (ssh -D)</option>
          <option value="cloudflared" ${t.mode === 'cloudflared' ? 'selected' : ''}>Cloudflare Tunnel (cloudflared)</option>
        </select>
      </div>
      <div id="tunPortFields">
        <div class="form-row">
          <div class="form-group flex-1">
            <label>Local Port</label>
            <input type="number" id="tunLocalPort" class="form-input" value="${Number(t.localPort) || 5432}" min="1" max="65535">
          </div>
          <div class="form-group flex-1" id="tunRemotePortGroup">
            <label>Remote Port</label>
            <input type="number" id="tunRemotePort" class="form-input" value="${Number(t.remotePort) || 5432}" min="1" max="65535">
          </div>
        </div>
        <div class="form-group" id="tunRemoteHostGroup">
          <label>Remote Target Host</label>
          <input type="text" id="tunRemoteHost" class="form-input font-mono" value="${escapeHtml(t.remoteHost || '127.0.0.1')}" placeholder="127.0.0.1">
        </div>
      </div>
      <div class="form-group" id="tunCloudflaredGroup" style="display:none;">
        <label>Cloudflared Tunnel Name / ID</label>
        <input type="text" id="tunCloudflaredName" class="form-input font-mono" value="${escapeHtml(t.tunnelName || '')}" placeholder="prod-tunnel">
      </div>
      <button type="submit" class="btn btn-primary btn-block">${existing ? 'Save Changes' : 'Save Tunnel Rule'}</button>
    </form>
  `);
  toggleTunnelFormFields();
}

function toggleTunnelFormFields() {
  const mode = document.getElementById('tunMode')?.value || 'local';
  const pf = document.getElementById('tunPortFields');
  const rPort = document.getElementById('tunRemotePortGroup');
  const rHost = document.getElementById('tunRemoteHostGroup');
  const cf = document.getElementById('tunCloudflaredGroup');
  if (pf) pf.style.display = mode === 'cloudflared' ? 'none' : 'block';
  if (cf) cf.style.display = mode === 'cloudflared' ? 'block' : 'none';
  if (rPort) rPort.style.display = mode === 'socks' ? 'none' : 'block';
  if (rHost) rHost.style.display = mode === 'socks' ? 'none' : 'block';
}

function saveTunnelForm(e, editId) {
  e.preventDefault();
  const name = (document.getElementById('tunName')?.value || '').trim();
  const mode = document.getElementById('tunMode')?.value || 'local';
  const localPort = parseInt(document.getElementById('tunLocalPort')?.value || '5432', 10) || 5432;
  const remotePort = parseInt(document.getElementById('tunRemotePort')?.value || '5432', 10) || 5432;
  const remoteHost = (document.getElementById('tunRemoteHost')?.value || '127.0.0.1').trim() || '127.0.0.1';
  const tunnelName = (document.getElementById('tunCloudflaredName')?.value || '').trim();
  if (!name) return;

  const srv = appState.activeServer;
  const item = {
    id: editId || ('tun-' + Date.now()),
    name,
    mode,
    localPort,
    remoteHost,
    remotePort,
    tunnelName,
    sshUser: srv ? srv.user : '',
    sshHost: srv ? srv.host : '',
    sshPort: srv ? srv.port : 22,
    updatedAt: Date.now()
  };

  if (editId) {
    const idx = appState.tunnelsSaved.findIndex(x => x.id === editId);
    if (idx >= 0) appState.tunnelsSaved[idx] = item;
    else appState.tunnelsSaved.unshift(item);
  } else {
    appState.tunnelsSaved.unshift(item);
  }
  saveTunnelsToStorage();
  renderTunnelsSaved();
  closeModal();
  showToast(`Saved tunnel "${name}"`, 'success');
}

function copyTunnelCommand(id) {
  const t = (appState.tunnelsSaved || []).find(x => x.id === id);
  if (!t) return;
  copyTextToClipboard(buildTunnelCommand(t), ok => {
    showToast(ok ? 'Tunnel command copied' : 'Failed to copy command', ok ? 'success' : 'error');
  });
}

function deleteSavedTunnel(id) {
  const t = (appState.tunnelsSaved || []).find(x => x.id === id);
  if (!t) return;
  showConfirmModal({
    title: 'Remove Tunnel Rule',
    message: `Delete saved tunnel "${t.name}"?`,
    confirmText: 'Remove',
    danger: true,
    onConfirm: () => {
      appState.tunnelsSaved = (appState.tunnelsSaved || []).filter(x => x.id !== id);
      saveTunnelsToStorage();
      renderTunnelsSaved();
      showToast(`Removed tunnel "${t.name}"`, 'success');
    }
  });
}

async function fetchLiveTunnelsAndPorts() {
  if (!appState.isConnected) return;
  const cmd = [
    buildAdminPathSetup('cloudflared'),
    `echo "===TUN_PROCS==="`,
    `ps -eo pid,comm,args 2>/dev/null | grep -E 'cloudflared|ngrok|frpc|bore|autossh|ssh .*-[LRD]' | grep -v grep || true`,
    `echo "===TUN_CF==="`,
    `if command -v systemctl >/dev/null 2>&1; then systemctl list-units --type=service --all 2>/dev/null | grep -iE 'cloudflared|ngrok|frpc' || true; fi`,
    `echo "===TUN_PORTS==="`,
    `if command -v ss >/dev/null 2>&1; then ss -tlnp 2>/dev/null | tail -n +2 | head -n 60; elif command -v lsof >/dev/null 2>&1; then lsof -nP -iTCP -sTCP:LISTEN 2>/dev/null | tail -n +2 | head -n 60; else netstat -tln 2>/dev/null | tail -n +3 | head -n 60; fi`
  ].join('; ');

  const res = await runSSHCommand(cmd);
  const sections = splitTelemetrySections(res.stdout || '');

  const serverTunnels = [];
  (sections.TUN_PROCS || []).map(l => l.trim()).filter(Boolean).forEach(line => {
    const m = line.match(/^(\d+)\s+(\S+)\s+(.*)$/);
    if (m) {
      serverTunnels.push({
        id: `pid-${m[1]}`,
        pid: m[1],
        name: m[2],
        detail: m[3],
        kind: 'process',
        status: 'running'
      });
    }
  });
  (sections.TUN_CF || []).map(l => l.trim()).filter(Boolean).forEach(line => {
    const parts = line.split(/\s+/);
    const unit = parts[0] || '';
    if (unit && !serverTunnels.some(x => x.unit === unit)) {
      serverTunnels.push({
        id: `svc-${unit}`,
        unit,
        name: unit.replace('.service', ''),
        detail: line,
        kind: 'systemd',
        status: line.includes('running') || line.includes('active') ? 'running' : 'stopped'
      });
    }
  });

  const ports = [];
  (sections.TUN_PORTS || []).map(l => l.trim()).filter(Boolean).forEach(line => {
    const parts = line.split(/\s+/);
    if (line.startsWith('LISTEN')) {
      const localAddr = parts[3] || '';
      const proc = parts.slice(5).join(' ') || 'process';
      const portMatch = localAddr.match(/:(\d+)$/);
      ports.push({
        id: `${localAddr}-${proc}`,
        proto: 'TCP',
        addr: localAddr,
        port: portMatch ? portMatch[1] : localAddr,
        proc: proc.replace(/users:\(\("([^"]+)",.*\)\)/, '$1')
      });
    } else if (parts.length >= 9 && line.includes('LISTEN')) {
      const proc = parts[0];
      const addr = parts[8] || '';
      const portMatch = addr.match(/:(\d+)$/);
      ports.push({
        id: `${proc}-${addr}`,
        proto: 'TCP',
        addr,
        port: portMatch ? portMatch[1] : addr,
        proc
      });
    }
  });

  appState.tunnelsServer = serverTunnels;
  appState.tunnelPorts = ports;
  appState.tunnelsLoaded = true;
}

function renderTunnelsServer() {
  const container = document.getElementById('tunnelsServerContainer');
  if (!container) return;
  if (!appState.isConnected) {
    container.innerHTML = renderEmptyState('Not connected', 'Connect to a server to inspect running Cloudflared, Ngrok, and SSH tunnels.');
    return;
  }
  const list = appState.tunnelsServer || [];
  if (list.length === 0) {
    container.innerHTML = renderEmptyState('No active server tunnels', 'No cloudflared, ngrok, frpc, or SSH tunnel processes detected.');
    return;
  }
  container.innerHTML = list.map(t => `
    <div class="more-item-card">
      <div class="item-header">
        <div>
          <div class="item-title">${escapeHtml(t.name)}</div>
          <div class="item-sub font-mono">${escapeHtml(t.kind === 'systemd' ? 'Systemd Unit' : `PID ${t.pid}`)}</div>
        </div>
        <span class="badge ${t.status === 'running' ? 'badge-running' : 'badge-stopped'}">${escapeHtml(t.status)}</span>
      </div>
      <div class="secret-value-bar">
        <span class="secret-value-text">${escapeHtml(t.detail)}</span>
      </div>
      ${t.kind === 'systemd' ? `
        <div class="item-controls" style="margin-top:10px;">
          <button type="button" class="btn btn-sm btn-secondary" onclick="controlServerTunnel(${escapeHtml(JSON.stringify(t.unit))}, 'restart')">${UI_ICONS.restart} Restart</button>
          <button type="button" class="btn btn-sm btn-danger-outline" onclick="controlServerTunnel(${escapeHtml(JSON.stringify(t.unit))}, 'stop')">${UI_ICONS.stop} Stop</button>
        </div>
      ` : ''}
    </div>
  `).join('');
}

async function controlServerTunnel(unit, action) {
  if (!unit || !['restart', 'stop', 'start'].includes(action)) return;
  showToast(`Running systemctl ${action} ${unit}...`);
  const res = await runSSHCommand(`systemctl ${action} ${shellSingleQuote(unit)} 2>&1`);
  await fetchLiveTunnelsAndPorts();
  renderTunnelsServer();
  showToast(res.exitCode === 0 ? `${unit} ${action}ed` : (res.stdout || res.stderr || 'Action failed'), res.exitCode === 0 ? 'success' : 'error');
}

function renderTunnelPorts() {
  const container = document.getElementById('tunnelsPortsContainer');
  if (!container) return;
  if (!appState.isConnected) {
    container.innerHTML = renderEmptyState('Not connected', 'Connect to a server to inspect open listening TCP ports.');
    return;
  }
  const q = (document.getElementById('tunnelPortsSearchInput')?.value || '').trim().toLowerCase();
  const list = (appState.tunnelPorts || []).filter(p =>
    !q || p.port.toLowerCase().includes(q) || p.addr.toLowerCase().includes(q) || p.proc.toLowerCase().includes(q)
  );
  if (list.length === 0) {
    container.innerHTML = renderEmptyState('No listening ports matched', q ? 'Try a different port or process filter.' : 'No TCP listeners returned by ss/lsof.');
    return;
  }
  container.innerHTML = list.map(p => `
    <div class="more-item-card">
      <div class="item-header">
        <div>
          <div class="item-title">Port ${escapeHtml(p.port)}</div>
          <div class="item-sub font-mono">${escapeHtml(p.addr)} • ${escapeHtml(p.proc)}</div>
        </div>
        <span class="badge badge-online">${escapeHtml(p.proto)}</span>
      </div>
    </div>
  `).join('');
}

// ----------------------------------------------------------------------------
// 3. USER MANAGEMENT
// ----------------------------------------------------------------------------
let _usersFetchPromise = null;

async function fetchLiveUsers() {
  if (!appState.isConnected) return;
  if (_usersFetchPromise) return _usersFetchPromise;

  _usersFetchPromise = (async () => {
    const cmd = [
      buildAdminPathSetup('useradd'),
      `OS=$(uname -s); echo "===USR_OS==="; echo "$OS"`,
      `echo "===USR_WHO==="; who 2>/dev/null || true`,
      `echo "===USR_SUDO==="`,
      `if [ "$OS" = "Darwin" ]; then dscl . -read /Groups/admin GroupMembership 2>/dev/null || true; else getent group sudo wheel admin 2>/dev/null || grep -E '^(sudo|wheel|admin):' /etc/group 2>/dev/null || true; fi`,
      `echo "===USR_LIST==="`,
      `if [ "$OS" = "Darwin" ]; then dscl . -list /Users UniqueID 2>/dev/null | while read -r u uid; do [ "$uid" -ge 500 ] || [ "$u" = "root" ] || continue; hd=$(dscl . -read "/Users/$u" NFSHomeDirectory 2>/dev/null | awk '{print $2}'); shl=$(dscl . -read "/Users/$u" UserShell 2>/dev/null | awk '{print $2}'); kc=0; [ -f "$hd/.ssh/authorized_keys" ] && kc=$(grep -cve '^\\s*$' -e '^\\s*#' "$hd/.ssh/authorized_keys" 2>/dev/null || echo 0); printf "%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n" "$u" "$uid" "$hd" "$shl" "active" "$kc"; done; else awk -F: '{print $1"\\t"$3"\\t"$6"\\t"$7}' /etc/passwd 2>/dev/null | while IFS="$(printf '\\t')" read -r u uid hd shl; do st="active"; if command -v passwd >/dev/null 2>&1; then ps_out=$(passwd -S "$u" 2>/dev/null | awk '{print $2}'); [ "$ps_out" = "L" ] || [ "$ps_out" = "LK" ] && st="locked"; fi; kc=0; [ -f "$hd/.ssh/authorized_keys" ] && kc=$(grep -cve '^\\s*$' -e '^\\s*#' "$hd/.ssh/authorized_keys" 2>/dev/null || echo 0); printf "%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n" "$u" "$uid" "$hd" "$shl" "$st" "$kc"; done; fi`
    ].join('; ');

    const res = await runSSHCommand(cmd);
    const sections = splitTelemetrySections(res.stdout || '');
    const osType = ((sections.USR_OS || [])[0] || 'Linux').trim();
    const activeWho = (sections.USR_WHO || []).map(l => l.trim()).filter(Boolean);

    const sudoUsers = new Set(['root']);
    (sections.USR_SUDO || []).forEach(line => {
      if (line.startsWith('GroupMembership:')) {
        line.replace('GroupMembership:', '').trim().split(/\s+/).forEach(u => u && sudoUsers.add(u));
      } else if (line.includes(':')) {
        const members = line.split(':').pop() || '';
        members.split(',').map(u => u.trim()).filter(Boolean).forEach(u => sudoUsers.add(u));
      }
    });

    const users = [];
    (sections.USR_LIST || []).forEach(line => {
      if (!line.trim()) return;
      const parts = line.split('\t');
      const username = (parts[0] || '').trim();
      const uid = parseInt(parts[1] || '0', 10);
      const home = (parts[2] || '').trim() || `/home/${username}`;
      const shell = (parts[3] || '').trim() || '/bin/sh';
      const status = (parts[4] || 'active').trim();
      const sshKeysCount = parseInt(parts[5] || '0', 10) || 0;
      if (!username) return;
      const isSystem = osType === 'Darwin'
        ? (uid !== 0 && uid < 500) || username.startsWith('_')
        : (uid !== 0 && (uid < 1000 || uid === 65534));
      users.push({
        username,
        uid,
        home,
        shell,
        status,
        sshKeysCount,
        isSudo: sudoUsers.has(username),
        isSystem
      });
    });

    users.sort((a, b) => {
      if (a.username === 'root') return -1;
      if (b.username === 'root') return 1;
      if (a.isSystem !== b.isSystem) return a.isSystem ? 1 : -1;
      return a.uid - b.uid;
    });

    appState.usersOsType = osType;
    appState.usersActiveSessions = activeWho.length > 0 ? activeWho.join('\n') : 'No active interactive TTY sessions reported.';
    appState.users = users;
    appState.usersLoaded = true;
  })();

  try {
    await _usersFetchPromise;
  } finally {
    _usersFetchPromise = null;
  }
}

function renderUsersList() {
  const sessEl = document.getElementById('usersActiveSessionsText');
  const container = document.getElementById('usersContainer');
  if (!container) return;

  if (!appState.isConnected) {
    setElTextIfChanged(sessEl, 'Connect to a server to inspect system users & SSH keys.');
    container.innerHTML = renderEmptyState('Not connected', 'Connect to a server to manage OS users, sudo roles, and authorized_keys.');
    return;
  }

  setElTextIfChanged(sessEl, appState.usersActiveSessions || 'Ready');
  const showSys = !!document.getElementById('usersShowSystemToggle')?.checked;
  const q = (document.getElementById('usersSearchInput')?.value || '').trim().toLowerCase();
  const currentSshUser = appState.activeServer ? appState.activeServer.user : '';

  const filtered = (appState.users || []).filter(u => {
    if (!showSys && u.isSystem) return false;
    if (q && !u.username.toLowerCase().includes(q) && !String(u.uid).includes(q) && !u.shell.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = renderEmptyState('No matching users', 'Toggle "System users" or clear your search query.');
    return;
  }

  container.innerHTML = filtered.map(u => {
    const isProtected = u.username === 'root' || u.username === currentSshUser;
    const statusBadge = u.status === 'locked'
      ? '<span class="badge badge-errored">Locked</span>'
      : (u.isSudo ? '<span class="badge badge-online">Sudo</span>' : '<span class="badge badge-muted">Standard</span>');
    return `
      <div class="more-item-card">
        <div class="item-header">
          <div>
            <div class="item-title">${escapeHtml(u.username)} ${u.username === currentSshUser ? '<span class="more-meta-chip is-cyan">current</span>' : ''}</div>
            <div class="item-sub font-mono">UID ${u.uid} • ${escapeHtml(u.home)}</div>
          </div>
          ${statusBadge}
        </div>
        <div class="more-meta-chips">
          <span class="more-meta-chip">${escapeHtml(u.shell)}</span>
          <span class="more-meta-chip is-indigo">${u.sshKeysCount} SSH key${u.sshKeysCount === 1 ? '' : 's'}</span>
        </div>
        <div class="item-controls" style="margin-top:10px;">
          <button type="button" class="btn btn-sm btn-secondary" onclick="openUserSshKeysModal(${escapeHtml(JSON.stringify(u.username))})">${UI_ICONS.key} SSH Keys</button>
          ${u.username !== 'root' && appState.usersOsType !== 'Darwin' ? `
            <button type="button" class="btn btn-sm btn-secondary" onclick="toggleUserSudo(${escapeHtml(JSON.stringify(u.username))})">${UI_ICONS.shield} ${u.isSudo ? 'Revoke Sudo' : 'Make Sudo'}</button>
            <button type="button" class="btn btn-sm btn-secondary" onclick="toggleUserLock(${escapeHtml(JSON.stringify(u.username))})">${u.status === 'locked' ? 'Unlock' : 'Lock'}</button>
            <button type="button" class="btn btn-sm btn-secondary" onclick="openChangeUserPasswordModal(${escapeHtml(JSON.stringify(u.username))})">Password</button>
          ` : ''}
          ${!isProtected && appState.usersOsType !== 'Darwin' ? `
            <button type="button" class="btn btn-sm btn-danger-outline" onclick="deleteRemoteUser(${escapeHtml(JSON.stringify(u.username))})">${UI_ICONS.trash} Delete</button>
          ` : ''}
        </div>
      </div>
    `;
  }).join('');
}

function openCreateUserModal() {
  if (!appState.isConnected) { showToast('Connect to a server first', 'warning'); return; }
  openModal('Create System User', `
    <form onsubmit="createRemoteUser(event)">
      <div class="form-group">
        <label>Username</label>
        <input type="text" id="newOsUsername" class="form-input font-mono" placeholder="deploy" required>
      </div>
      <div class="form-row">
        <div class="form-group flex-1">
          <label>Login Shell</label>
          <select id="newOsShell" class="form-input">
            <option value="/bin/bash">/bin/bash</option>
            <option value="/bin/sh">/bin/sh</option>
            <option value="/usr/sbin/nologin">/usr/sbin/nologin</option>
          </select>
        </div>
        <div class="form-group flex-1">
          <label>Password (optional)</label>
          <input type="password" id="newOsPassword" class="form-input" placeholder="optional">
        </div>
      </div>
      <div class="form-group">
        <label>SSH Public Key <span class="text-muted font-normal">(optional)</span></label>
        <textarea id="newOsSshKey" class="form-input font-mono" rows="2" placeholder="ssh-ed25519 AAAA..."></textarea>
      </div>
      <div class="form-check-row">
        <label class="custom-checkbox-label">
          <input type="checkbox" id="newOsSudo">
          <span class="checkbox-custom"></span>
          <span>Grant sudo privileges</span>
        </label>
      </div>
      <button type="submit" class="btn btn-primary btn-block">Create User</button>
    </form>
  `);
}

async function createRemoteUser(e) {
  e.preventDefault();
  const username = (document.getElementById('newOsUsername')?.value || '').trim();
  const shell = document.getElementById('newOsShell')?.value || '/bin/bash';
  const password = document.getElementById('newOsPassword')?.value || '';
  const sshKey = (document.getElementById('newOsSshKey')?.value || '').trim();
  const makeSudo = !!document.getElementById('newOsSudo')?.checked;

  if (!/^[a-z_][a-z0-9_-]{0,31}$/.test(username)) {
    showToast('Invalid Linux username (use lowercase letters, digits, _ or -)', 'error');
    return;
  }

  const qUser = shellSingleQuote(username);
  const qShell = shellSingleQuote(shell);
  const parts = [
    buildAdminPathSetup('useradd'),
    `(useradd -m -s ${qShell} ${qUser} 2>&1 || adduser -D -s ${qShell} ${qUser} 2>&1)`
  ];
  if (password) {
    parts.push(`printf '%s:%s\\n' ${qUser} ${shellSingleQuote(password)} | chpasswd 2>&1`);
  }
  if (makeSudo) {
    parts.push(`(usermod -aG sudo ${qUser} 2>/dev/null || usermod -aG wheel ${qUser} 2>/dev/null || true)`);
  }
  if (sshKey) {
    parts.push(`H=$(eval echo ~${username}); mkdir -p "$H/.ssh" && printf '%s\\n' ${shellSingleQuote(sshKey)} >> "$H/.ssh/authorized_keys" && chmod 700 "$H/.ssh" && chmod 600 "$H/.ssh/authorized_keys" && chown -R ${qUser}:${qUser} "$H/.ssh"`);
  }

  showToast(`Creating user ${username}...`);
  const res = await runSSHCommand(parts.join(' && '));
  if (res.exitCode !== 0) {
    showToast((res.stdout || res.stderr || 'Failed to create user (requires root/sudo)').trim(), 'error');
    return;
  }
  closeModal();
  await fetchLiveUsers();
  renderUsersList();
  updateMoreHubBadges();
  showToast(`Created user ${username}`, 'success');
}

async function toggleUserSudo(username) {
  const user = (appState.users || []).find(u => u.username === username);
  if (!user) return;
  const grant = !user.isSudo;
  showConfirmModal({
    title: grant ? 'Grant Sudo Access' : 'Revoke Sudo Access',
    message: `${grant ? 'Add' : 'Remove'} "${username}" ${grant ? 'to' : 'from'} the sudo / wheel group?`,
    confirmText: grant ? 'Grant Sudo' : 'Revoke Sudo',
    danger: !grant,
    onConfirm: async () => {
      const qUser = shellSingleQuote(username);
      const cmd = grant
        ? `${buildAdminPathSetup('usermod')}(usermod -aG sudo ${qUser} 2>/dev/null || usermod -aG wheel ${qUser} 2>&1)`
        : `${buildAdminPathSetup('gpasswd')}(gpasswd -d ${qUser} sudo 2>/dev/null || true); (gpasswd -d ${qUser} wheel 2>/dev/null || true); (gpasswd -d ${qUser} admin 2>/dev/null || true)`;
      const res = await runSSHCommand(cmd);
      await fetchLiveUsers();
      renderUsersList();
      showToast(res.exitCode === 0 ? `Updated sudo for ${username}` : 'Sudo update failed', res.exitCode === 0 ? 'success' : 'error');
    }
  });
}

async function toggleUserLock(username) {
  const user = (appState.users || []).find(u => u.username === username);
  if (!user) return;
  const isLocked = user.status === 'locked';
  const cmd = `${buildAdminPathSetup('usermod')}usermod ${isLocked ? '-U' : '-L'} ${shellSingleQuote(username)} 2>&1`;
  const res = await runSSHCommand(cmd);
  await fetchLiveUsers();
  renderUsersList();
  showToast(res.exitCode === 0 ? `${isLocked ? 'Unlocked' : 'Locked'} ${username}` : (res.stdout || res.stderr || 'Failed to update lock status'), res.exitCode === 0 ? 'success' : 'error');
}

function openChangeUserPasswordModal(username) {
  openModal(`Change Password (${username})`, `
    <form onsubmit="submitChangeUserPassword(event, ${escapeHtml(JSON.stringify(username))})">
      <div class="form-group">
        <label>New Password</label>
        <input type="password" id="chgUserPwdInput" class="form-input" required autofocus>
      </div>
      <button type="submit" class="btn btn-primary btn-block">Update Password</button>
    </form>
  `);
}

async function submitChangeUserPassword(e, username) {
  e.preventDefault();
  const pwd = document.getElementById('chgUserPwdInput')?.value || '';
  if (!pwd) return;
  const res = await runSSHCommand(`printf '%s:%s\\n' ${shellSingleQuote(username)} ${shellSingleQuote(pwd)} | chpasswd 2>&1`);
  closeModal();
  showToast(res.exitCode === 0 ? `Password updated for ${username}` : (res.stdout || res.stderr || 'Failed to update password'), res.exitCode === 0 ? 'success' : 'error');
}

async function openUserSshKeysModal(username) {
  const user = (appState.users || []).find(u => u.username === username);
  const homeDir = (user && user.home) ? user.home : `/home/${username}`;
  const authPath = `${homeDir}/.ssh/authorized_keys`;
  showToast(`Loading SSH keys for ${username}...`);
  const res = await runSSHCommand(`cat ${shellSingleQuote(authPath)} 2>/dev/null || true`);
  const keys = (res.stdout || '').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'));

  const listHtml = keys.length === 0
    ? '<p class="mono-sub" style="margin-bottom:12px;">No SSH public keys found in authorized_keys.</p>'
    : keys.map((k, idx) => {
      const parts = k.split(/\s+/);
      const keyType = parts[0] || 'ssh';
      const label = parts[2] || `Key #${idx + 1}`;
      return `
        <div class="vault-preview-row" style="margin-bottom:6px;">
          <div class="vault-preview-main">
            <div class="vault-preview-text">
              <div class="vault-preview-name">${escapeHtml(label)}</div>
              <div class="vault-preview-host font-mono">${escapeHtml(keyType)} • ${escapeHtml((parts[1] || '').slice(0, 24))}…</div>
            </div>
          </div>
          <button type="button" class="btn btn-sm btn-danger-outline" onclick="removeUserSshKey(${escapeHtml(JSON.stringify(username))}, ${escapeHtml(JSON.stringify(authPath))}, ${idx})">Remove</button>
        </div>
      `;
    }).join('');

  openModal(`SSH Keys (${username})`, `
    <div class="mono-sub font-mono" style="margin-bottom:10px;">${escapeHtml(authPath)}</div>
    <div style="max-height:200px; overflow-y:auto; margin-bottom:12px;">${listHtml}</div>
    <form onsubmit="addUserSshKey(event, ${escapeHtml(JSON.stringify(username))}, ${escapeHtml(JSON.stringify(authPath))})">
      <div class="form-group">
        <label>Add Public Key</label>
        <textarea id="addUserPubKeyInput" class="form-input font-mono" rows="2" placeholder="ssh-ed25519 AAAA... user@device" required></textarea>
      </div>
      <button type="submit" class="btn btn-primary btn-block">Add Key</button>
    </form>
  `);
}

async function addUserSshKey(e, username, authPath) {
  e.preventDefault();
  const pubKey = (document.getElementById('addUserPubKeyInput')?.value || '').trim();
  if (!pubKey) return;
  const sshDir = getParentDirPath(authPath);
  const cmd = `mkdir -p ${shellSingleQuote(sshDir)} && printf '%s\\n' ${shellSingleQuote(pubKey)} >> ${shellSingleQuote(authPath)} && chmod 700 ${shellSingleQuote(sshDir)} && chmod 600 ${shellSingleQuote(authPath)} && chown -R ${shellSingleQuote(username)}:${shellSingleQuote(username)} ${shellSingleQuote(sshDir)} 2>/dev/null || true`;
  const res = await runSSHCommand(cmd);
  await fetchLiveUsers();
  renderUsersList();
  if (res.exitCode === 0) {
    showToast(`Added SSH key for ${username}`, 'success');
    await openUserSshKeysModal(username);
  } else {
    showToast('Failed to add SSH key', 'error');
  }
}

async function removeUserSshKey(username, authPath, lineIndex) {
  const res = await runSSHCommand(`cat ${shellSingleQuote(authPath)} 2>/dev/null || true`);
  const keys = (res.stdout || '').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'));
  if (lineIndex < 0 || lineIndex >= keys.length) return;
  keys.splice(lineIndex, 1);
  const marker = `__OPS_KEYS_${Date.now()}__`;
  const content = keys.join('\n') + (keys.length ? '\n' : '');
  const writeCmd = `cat << '${marker}' > ${shellSingleQuote(authPath)}\n${content}${marker}\nchmod 600 ${shellSingleQuote(authPath)}`;
  await runSSHCommand(writeCmd);
  await fetchLiveUsers();
  renderUsersList();
  showToast(`Removed SSH key from ${username}`, 'success');
  await openUserSshKeysModal(username);
}

function deleteRemoteUser(username) {
  showConfirmModal({
    title: 'Delete System User',
    message: `Delete user "${username}" and its home directory from the server?`,
    confirmText: 'Delete User',
    danger: true,
    onConfirm: async () => {
      showToast(`Deleting ${username}...`);
      const res = await runSSHCommand(`${buildAdminPathSetup('userdel')}(userdel -r ${shellSingleQuote(username)} 2>&1 || deluser --remove-home ${shellSingleQuote(username)} 2>&1)`);
      await fetchLiveUsers();
      renderUsersList();
      updateMoreHubBadges();
      showToast(res.exitCode === 0 ? `Deleted user ${username}` : (res.stdout || res.stderr || 'Failed to delete user'), res.exitCode === 0 ? 'success' : 'error');
    }
  });
}

// ----------------------------------------------------------------------------
// 4. GIT TOKENS VAULT
// ----------------------------------------------------------------------------
const GIT_PROVIDER_HOSTS = {
  github: { label: 'GitHub', host: 'github.com' },
  gitlab: { label: 'GitLab', host: 'gitlab.com' },
  bitbucket: { label: 'Bitbucket', host: 'bitbucket.org' },
  gitea: { label: 'Gitea', host: 'gitea.com' },
  custom: { label: 'Custom Git', host: '' }
};

function saveGitTokensToStorage() {
  saveJsonArrayStorage(GIT_TOKENS_STORAGE_KEY, appState.gitTokens);
  updateMoreHubBadges();
}

function renderGitTokens() {
  const statusEl = document.getElementById('gitServerStatusText');
  if (statusEl) {
    if (!appState.isConnected) {
      setElTextIfChanged(statusEl, 'Save GitHub, GitLab, Bitbucket or custom PATs locally. Connect via SSH to apply credentials to a server.');
    } else if (appState.gitServerInfo) {
      setElTextIfChanged(statusEl, appState.gitServerInfo);
    }
  }

  const container = document.getElementById('gitTokensContainer');
  if (!container) return;
  const list = appState.gitTokens || [];
  if (list.length === 0) {
    container.innerHTML = renderEmptyState('No Git tokens saved', 'Tap + Token above to save a GitHub, GitLab, Bitbucket, or custom Personal Access Token.');
    return;
  }

  container.innerHTML = list.map(gt => {
    const prov = GIT_PROVIDER_HOSTS[gt.provider] || GIT_PROVIDER_HOSTS.custom;
    const host = gt.host || prov.host || 'custom';
    const revealKey = `gt:${gt.id}`;
    const isRevealed = _revealedSecretIds.has(revealKey);
    const displayVal = isRevealed ? gt.token : maskSecretValue(gt.token);
    return `
      <div class="more-item-card">
        <div class="item-header">
          <div>
            <div class="item-title">${escapeHtml(gt.label || prov.label)}</div>
            <div class="item-sub font-mono">${escapeHtml(gt.username || 'git')}@${escapeHtml(host)}</div>
          </div>
          <span class="badge badge-online">${escapeHtml(prov.label)}</span>
        </div>
        ${gt.notes ? `<div class="mono-sub" style="margin-top:4px;">${escapeHtml(gt.notes)}</div>` : ''}
        <div class="secret-value-bar">
          <span class="secret-value-text">${escapeHtml(displayVal)}</span>
          <button type="button" class="icon-btn-sm" onclick="toggleSecretReveal(${escapeHtml(JSON.stringify(revealKey))}, renderGitTokens)" title="Show / Hide">${UI_ICONS.eye}</button>
          <button type="button" class="icon-btn-sm" onclick="copyGitToken(${escapeHtml(JSON.stringify(gt.id))})" title="Copy Token">${UI_ICONS.copy}</button>
        </div>
        <div class="item-controls" style="margin-top:10px;">
          <button type="button" class="btn btn-sm btn-primary" onclick="applyGitTokenToServer(${escapeHtml(JSON.stringify(gt.id))})">Apply to Server</button>
          <button type="button" class="btn btn-sm btn-secondary" onclick="openCloneWithTokenModal(${escapeHtml(JSON.stringify(gt.id))})">${UI_ICONS.git} Clone</button>
          ${(gt.provider === 'github' || gt.provider === 'gitlab') ? `<button type="button" class="btn btn-sm btn-secondary" onclick="verifyGitTokenOnServer(${escapeHtml(JSON.stringify(gt.id))})">Verify</button>` : ''}
          <button type="button" class="btn btn-sm btn-secondary" onclick="openGitTokenModal(${escapeHtml(JSON.stringify(gt.id))})">${UI_ICONS.edit}</button>
          <button type="button" class="btn btn-sm btn-danger-outline" onclick="deleteGitToken(${escapeHtml(JSON.stringify(gt.id))})">${UI_ICONS.trash}</button>
        </div>
      </div>
    `;
  }).join('');
}

function openGitTokenModal(editId = '') {
  const existing = editId ? (appState.gitTokens || []).find(x => x.id === editId) : null;
  const gt = existing || { label: '', provider: 'github', host: 'github.com', username: '', token: '', notes: '' };
  openModal(existing ? 'Edit Git Token' : 'Add Git Token', `
    <form onsubmit="saveGitTokenForm(event, ${escapeHtml(JSON.stringify(editId || ''))})">
      <div class="form-group">
        <label>Label</label>
        <input type="text" id="gtLabel" class="form-input" value="${escapeHtml(gt.label)}" placeholder="Work GitHub" required>
      </div>
      <div class="form-row">
        <div class="form-group flex-1">
          <label>Provider</label>
          <select id="gtProvider" class="form-input" onchange="syncGitProviderHost()">
            <option value="github" ${gt.provider === 'github' ? 'selected' : ''}>GitHub</option>
            <option value="gitlab" ${gt.provider === 'gitlab' ? 'selected' : ''}>GitLab</option>
            <option value="bitbucket" ${gt.provider === 'bitbucket' ? 'selected' : ''}>Bitbucket</option>
            <option value="gitea" ${gt.provider === 'gitea' ? 'selected' : ''}>Gitea</option>
            <option value="custom" ${gt.provider === 'custom' ? 'selected' : ''}>Custom</option>
          </select>
        </div>
        <div class="form-group flex-1">
          <label>Host</label>
          <input type="text" id="gtHost" class="form-input font-mono" value="${escapeHtml(gt.host || 'github.com')}" placeholder="github.com" required>
        </div>
      </div>
      <div class="form-group">
        <label>Git Username</label>
        <input type="text" id="gtUser" class="form-input font-mono" value="${escapeHtml(gt.username)}" placeholder="your-username" required>
      </div>
      <div class="form-group">
        <label>Personal Access Token</label>
        <div class="input-with-action">
          <input type="password" id="gtToken" class="form-input font-mono" value="${escapeHtml(gt.token)}" placeholder="ghp_..." required>
          <button type="button" class="btn-toggle-eye" onclick="togglePasswordVisibility('gtToken', this)" title="Show / Hide">${UI_ICONS.eye}</button>
        </div>
      </div>
      <div class="form-group">
        <label>Scope / Notes <span class="text-muted font-normal">(optional)</span></label>
        <input type="text" id="gtNotes" class="form-input" value="${escapeHtml(gt.notes || '')}" placeholder="repo, read:packages">
      </div>
      <button type="submit" class="btn btn-primary btn-block">${existing ? 'Save Token' : 'Add Git Token'}</button>
    </form>
  `);
}

function syncGitProviderHost() {
  const prov = document.getElementById('gtProvider')?.value || 'github';
  const hostEl = document.getElementById('gtHost');
  if (hostEl && GIT_PROVIDER_HOSTS[prov] && GIT_PROVIDER_HOSTS[prov].host) {
    hostEl.value = GIT_PROVIDER_HOSTS[prov].host;
  }
}

function saveGitTokenForm(e, editId) {
  e.preventDefault();
  const label = (document.getElementById('gtLabel')?.value || '').trim();
  const provider = document.getElementById('gtProvider')?.value || 'github';
  const host = (document.getElementById('gtHost')?.value || '').trim();
  const username = (document.getElementById('gtUser')?.value || '').trim();
  const token = (document.getElementById('gtToken')?.value || '').trim();
  const notes = (document.getElementById('gtNotes')?.value || '').trim();
  if (!label || !host || !username || !token) return;

  const entry = {
    id: editId || ('gt-' + Date.now()),
    label,
    provider,
    host,
    username,
    token,
    notes,
    updatedAt: Date.now()
  };

  if (editId) {
    const idx = appState.gitTokens.findIndex(x => x.id === editId);
    if (idx >= 0) appState.gitTokens[idx] = entry;
    else appState.gitTokens.unshift(entry);
  } else {
    appState.gitTokens.unshift(entry);
  }
  saveGitTokensToStorage();
  renderGitTokens();
  closeModal();
  showToast(`Saved Git token "${label}"`, 'success');
}

function copyGitToken(id) {
  const gt = (appState.gitTokens || []).find(x => x.id === id);
  if (!gt) return;
  copyTextToClipboard(gt.token, ok => {
    showToast(ok ? 'Git token copied' : 'Failed to copy token', ok ? 'success' : 'error');
  });
}

function deleteGitToken(id) {
  const gt = (appState.gitTokens || []).find(x => x.id === id);
  if (!gt) return;
  showConfirmModal({
    title: 'Remove Git Token',
    message: `Remove "${gt.label}" from your local Git Tokens vault?`,
    confirmText: 'Remove',
    danger: true,
    onConfirm: () => {
      appState.gitTokens = (appState.gitTokens || []).filter(x => x.id !== id);
      saveGitTokensToStorage();
      renderGitTokens();
      showToast(`Removed token "${gt.label}"`, 'success');
    }
  });
}

async function refreshGitServerInfo(options = {}) {
  if (!appState.isConnected) {
    if (!options.silent) showToast('Connect to a server first', 'warning');
    return;
  }
  const cmd = `${buildRemotePathSetup('git')}printf "git user: %s <%s>\\ncredential.helper: %s\\ncredentials file: %s" "$(git config --global user.name 2>/dev/null || echo 'unset')" "$(git config --global user.email 2>/dev/null || echo 'unset')" "$(git config --global credential.helper 2>/dev/null || echo 'unset')" "$([ -f ~/.git-credentials ] && echo \"present ($(wc -l < ~/.git-credentials | tr -d ' ') entries)\" || echo 'none')"`;
  const res = await runSSHCommand(cmd);
  appState.gitServerInfo = (res.stdout || res.stderr || 'Unable to inspect git config').trim();
  renderGitTokens();
  if (!options.silent) showToast('Checked remote git config', 'success');
}

async function applyGitTokenToServer(id) {
  if (!appState.isConnected) { showToast('Connect to a server first', 'warning'); return; }
  const gt = (appState.gitTokens || []).find(x => x.id === id);
  if (!gt) return;
  const prov = GIT_PROVIDER_HOSTS[gt.provider] || GIT_PROVIDER_HOSTS.custom;
  const host = gt.host || prov.host;
  const credLine = `https://${encodeURIComponent(gt.username)}:${encodeURIComponent(gt.token)}@${host}`;
  const hostSuffix = `@${host}`;

  showToast(`Applying ${gt.label} to ~/.git-credentials...`);
  const cmd = [
    buildRemotePathSetup('git'),
    `git config --global credential.helper store`,
    `touch ~/.git-credentials && chmod 600 ~/.git-credentials`,
    `grep -v -F ${shellSingleQuote(hostSuffix)} ~/.git-credentials > ~/.git-credentials.tmp 2>/dev/null || true`,
    `printf '%s\\n' ${shellSingleQuote(credLine)} >> ~/.git-credentials.tmp`,
    `mv ~/.git-credentials.tmp ~/.git-credentials && chmod 600 ~/.git-credentials`
  ].join(' && ');
  const res = await runSSHCommand(cmd);
  await refreshGitServerInfo({ silent: true });
  showToast(res.exitCode === 0 ? `Configured git credentials for ${host}` : (res.stderr || 'Failed to configure git credentials'), res.exitCode === 0 ? 'success' : 'error');
}

async function verifyGitTokenOnServer(id) {
  if (!appState.isConnected) { showToast('Connect to a server first to test via curl', 'warning'); return; }
  const gt = (appState.gitTokens || []).find(x => x.id === id);
  if (!gt) return;
  const endpoint = gt.provider === 'gitlab'
    ? `https://${gt.host || 'gitlab.com'}/api/v4/user`
    : `https://api.github.com/user`;
  const header = gt.provider === 'gitlab'
    ? `PRIVATE-TOKEN: ${gt.token}`
    : `Authorization: Bearer ${gt.token}`;
  showToast(`Verifying ${gt.label}...`);
  const cmd = `curl -sS -o /tmp/.ops_gt_chk -w "%{http_code}" -H ${shellSingleQuote(header)} -H "User-Agent: OpsDeck" ${shellSingleQuote(endpoint)}; echo ""; head -c 300 /tmp/.ops_gt_chk 2>/dev/null; rm -f /tmp/.ops_gt_chk`;
  const res = await runSSHCommand(cmd);
  const lines = (res.stdout || '').trim().split('\n');
  const code = (lines[0] || '').trim();
  const body = lines.slice(1).join('\n');
  let login = '';
  try {
    const parsed = JSON.parse(body);
    login = parsed.login || parsed.username || '';
  } catch (_) {}
  if (code === '200') {
    showToast(`Valid token${login ? ` (${login})` : ''}`, 'success');
  } else {
    showToast(`Verification returned HTTP ${code || 'error'}`, 'error');
  }
}

function openCloneWithTokenModal(id) {
  if (!appState.isConnected) { showToast('Connect to a server first', 'warning'); return; }
  const gt = (appState.gitTokens || []).find(x => x.id === id);
  if (!gt) return;
  openModal(`Clone Repo (${gt.label})`, `
    <form onsubmit="runCloneWithToken(event, ${escapeHtml(JSON.stringify(id))})">
      <div class="form-group">
        <label>Repository URL (HTTPS)</label>
        <input type="text" id="cloneRepoUrl" class="form-input font-mono" placeholder="https://${escapeHtml(gt.host || 'github.com')}/owner/repo.git" required>
      </div>
      <div class="form-group">
        <label>Target Server Directory</label>
        <input type="text" id="cloneTargetDir" class="form-input font-mono" value="/var/www/" placeholder="/var/www/my-app" required>
      </div>
      <button type="submit" class="btn btn-primary btn-block">Clone Repository</button>
    </form>
  `);
}

async function runCloneWithToken(e, id) {
  e.preventDefault();
  const gt = (appState.gitTokens || []).find(x => x.id === id);
  const rawUrl = (document.getElementById('cloneRepoUrl')?.value || '').trim();
  const targetDir = (document.getElementById('cloneTargetDir')?.value || '').trim();
  if (!gt || !rawUrl || !targetDir) return;

  let authedUrl = rawUrl;
  try {
    const u = new URL(rawUrl);
    u.username = gt.username;
    u.password = gt.token;
    authedUrl = u.toString();
  } catch (_) {
    showToast('Enter a valid https:// repository URL', 'error');
    return;
  }

  closeModal();
  showToast('Cloning repository on server...');
  const res = await runSSHCommand(`${buildRemotePathSetup('git')}git clone ${shellSingleQuote(authedUrl)} ${shellSingleQuote(targetDir)} 2>&1`);
  const safeOut = (res.stdout || res.stderr || 'Done').replace(gt.token, '****');
  openModal('Git Clone Output', `<pre class="form-input font-mono" style="height:200px; overflow-y:auto;">${escapeHtml(safeOut)}</pre>`);
  if (res.exitCode === 0) {
    appState.projectsLoaded = false;
    showToast('Repository cloned successfully', 'success');
  } else {
    showToast('Git clone failed', 'error');
  }
}

// ----------------------------------------------------------------------------
// 5. AI KEYS VAULT
// ----------------------------------------------------------------------------
const AI_PROVIDERS = {
  openai: { label: 'OpenAI', envVar: 'OPENAI_API_KEY' },
  anthropic: { label: 'Anthropic', envVar: 'ANTHROPIC_API_KEY' },
  gemini: { label: 'Google Gemini', envVar: 'GEMINI_API_KEY' },
  groq: { label: 'Groq', envVar: 'GROQ_API_KEY' },
  openrouter: { label: 'OpenRouter', envVar: 'OPENROUTER_API_KEY' },
  mistral: { label: 'Mistral', envVar: 'MISTRAL_API_KEY' },
  xai: { label: 'xAI / Grok', envVar: 'XAI_API_KEY' },
  custom: { label: 'Custom', envVar: 'AI_API_KEY' }
};

function saveAiKeysToStorage() {
  saveJsonArrayStorage(AI_KEYS_STORAGE_KEY, appState.aiKeys);
  updateMoreHubBadges();
}

function renderAiKeys() {
  const container = document.getElementById('aiKeysContainer');
  if (!container) return;
  const list = appState.aiKeys || [];
  if (list.length === 0) {
    container.innerHTML = renderEmptyState('No AI keys saved', 'Tap + Key above to store OpenAI, Anthropic, Gemini, Groq, or custom API keys.');
    return;
  }

  container.innerHTML = list.map(k => {
    const prov = AI_PROVIDERS[k.provider] || AI_PROVIDERS.custom;
    const revealKey = `ai:${k.id}`;
    const isRevealed = _revealedSecretIds.has(revealKey);
    const displayVal = isRevealed ? k.apiKey : maskSecretValue(k.apiKey);
    return `
      <div class="more-item-card">
        <div class="item-header">
          <div>
            <div class="item-title">${escapeHtml(k.label || prov.label)}</div>
            <div class="item-sub font-mono">${escapeHtml(k.envVar || prov.envVar)}</div>
          </div>
          <span class="badge badge-online">${escapeHtml(prov.label)}</span>
        </div>
        ${k.notes ? `<div class="mono-sub" style="margin-top:4px;">${escapeHtml(k.notes)}</div>` : ''}
        <div class="secret-value-bar">
          <span class="secret-value-text">${escapeHtml(displayVal)}</span>
          <button type="button" class="icon-btn-sm" onclick="toggleSecretReveal(${escapeHtml(JSON.stringify(revealKey))}, renderAiKeys)" title="Show / Hide">${UI_ICONS.eye}</button>
          <button type="button" class="icon-btn-sm" onclick="copyAiKey(${escapeHtml(JSON.stringify(k.id))}, false)" title="Copy Key">${UI_ICONS.copy}</button>
        </div>
        <div class="item-controls" style="margin-top:10px;">
          <button type="button" class="btn btn-sm btn-primary" onclick="openSyncAiKeyEnvModal(${escapeHtml(JSON.stringify(k.id))})">Sync to .env</button>
          <button type="button" class="btn btn-sm btn-secondary" onclick="copyAiKey(${escapeHtml(JSON.stringify(k.id))}, true)">Copy Export</button>
          ${['openai', 'anthropic', 'gemini', 'groq', 'openrouter'].includes(k.provider) ? `<button type="button" class="btn btn-sm btn-secondary" onclick="testAiKeyOnServer(${escapeHtml(JSON.stringify(k.id))})">Test</button>` : ''}
          <button type="button" class="btn btn-sm btn-secondary" onclick="openAiKeyModal(${escapeHtml(JSON.stringify(k.id))})">${UI_ICONS.edit}</button>
          <button type="button" class="btn btn-sm btn-danger-outline" onclick="deleteAiKey(${escapeHtml(JSON.stringify(k.id))})">${UI_ICONS.trash}</button>
        </div>
      </div>
    `;
  }).join('');
}

function openAiKeyModal(editId = '') {
  const existing = editId ? (appState.aiKeys || []).find(x => x.id === editId) : null;
  const k = existing || { label: '', provider: 'openai', envVar: 'OPENAI_API_KEY', apiKey: '', notes: '' };
  openModal(existing ? 'Edit AI Key' : 'Add AI Key', `
    <form onsubmit="saveAiKeyForm(event, ${escapeHtml(JSON.stringify(editId || ''))})">
      <div class="form-group">
        <label>Label</label>
        <input type="text" id="aiKeyLabel" class="form-input" value="${escapeHtml(k.label)}" placeholder="Production OpenAI" required>
      </div>
      <div class="form-row">
        <div class="form-group flex-1">
          <label>Provider</label>
          <select id="aiKeyProvider" class="form-input" onchange="syncAiProviderEnv()">
            ${Object.entries(AI_PROVIDERS).map(([id, p]) => `<option value="${id}" ${k.provider === id ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group flex-1">
          <label>Env Variable</label>
          <input type="text" id="aiKeyEnvVar" class="form-input font-mono" value="${escapeHtml(k.envVar || 'OPENAI_API_KEY')}" required>
        </div>
      </div>
      <div class="form-group">
        <label>API Key</label>
        <div class="input-with-action">
          <input type="password" id="aiKeySecret" class="form-input font-mono" value="${escapeHtml(k.apiKey)}" placeholder="sk-..." required>
          <button type="button" class="btn-toggle-eye" onclick="togglePasswordVisibility('aiKeySecret', this)" title="Show / Hide">${UI_ICONS.eye}</button>
        </div>
      </div>
      <div class="form-group">
        <label>Notes <span class="text-muted font-normal">(optional)</span></label>
        <input type="text" id="aiKeyNotes" class="form-input" value="${escapeHtml(k.notes || '')}" placeholder="Project / tier info">
      </div>
      <button type="submit" class="btn btn-primary btn-block">${existing ? 'Save Key' : 'Add AI Key'}</button>
    </form>
  `);
}

function syncAiProviderEnv() {
  const prov = document.getElementById('aiKeyProvider')?.value || 'openai';
  const envEl = document.getElementById('aiKeyEnvVar');
  if (envEl && AI_PROVIDERS[prov]) {
    envEl.value = AI_PROVIDERS[prov].envVar;
  }
}

function saveAiKeyForm(e, editId) {
  e.preventDefault();
  const label = (document.getElementById('aiKeyLabel')?.value || '').trim();
  const provider = document.getElementById('aiKeyProvider')?.value || 'openai';
  const envVar = (document.getElementById('aiKeyEnvVar')?.value || '').trim();
  const apiKey = (document.getElementById('aiKeySecret')?.value || '').trim();
  const notes = (document.getElementById('aiKeyNotes')?.value || '').trim();

  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(envVar)) {
    showToast('Invalid env variable name (use letters, digits, underscores)', 'error');
    return;
  }
  if (!label || !apiKey) return;

  const entry = {
    id: editId || ('ai-' + Date.now()),
    label,
    provider,
    envVar,
    apiKey,
    notes,
    updatedAt: Date.now()
  };

  if (editId) {
    const idx = appState.aiKeys.findIndex(x => x.id === editId);
    if (idx >= 0) appState.aiKeys[idx] = entry;
    else appState.aiKeys.unshift(entry);
  } else {
    appState.aiKeys.unshift(entry);
  }
  saveAiKeysToStorage();
  renderAiKeys();
  closeModal();
  showToast(`Saved AI key "${label}"`, 'success');
}

function copyAiKey(id, asExport) {
  const k = (appState.aiKeys || []).find(x => x.id === id);
  if (!k) return;
  const text = asExport ? `export ${k.envVar}=${shellSingleQuote(k.apiKey)}` : k.apiKey;
  copyTextToClipboard(text, ok => {
    showToast(ok ? (asExport ? 'Export snippet copied' : 'API key copied') : 'Copy failed', ok ? 'success' : 'error');
  });
}

function copyAllAiKeysAsEnv() {
  const list = appState.aiKeys || [];
  if (list.length === 0) {
    showToast('No AI keys saved yet', 'warning');
    return;
  }
  const block = list.map(k => `${k.envVar}=${k.apiKey}`).join('\n');
  copyTextToClipboard(block, ok => {
    showToast(ok ? `Copied ${list.length} env line(s)` : 'Copy failed', ok ? 'success' : 'error');
  });
}

function deleteAiKey(id) {
  const k = (appState.aiKeys || []).find(x => x.id === id);
  if (!k) return;
  showConfirmModal({
    title: 'Remove AI Key',
    message: `Remove "${k.label}" (${k.envVar}) from your local AI Keys vault?`,
    confirmText: 'Remove',
    danger: true,
    onConfirm: () => {
      appState.aiKeys = (appState.aiKeys || []).filter(x => x.id !== id);
      saveAiKeysToStorage();
      renderAiKeys();
      showToast(`Removed AI key "${k.label}"`, 'success');
    }
  });
}

function openSyncAiKeyEnvModal(id) {
  if (!appState.isConnected) { showToast('Connect to a server first', 'warning'); return; }
  const k = (appState.aiKeys || []).find(x => x.id === id);
  if (!k) return;
  const firstProj = (appState.projects && appState.projects[0]) ? `${appState.projects[0].path}/.env` : '/var/www/app/.env';
  openModal(`Sync ${k.envVar} to Server`, `
    <form onsubmit="syncAiKeyToRemoteEnv(event, ${escapeHtml(JSON.stringify(id))})">
      <div class="form-group">
        <label>Remote .env File Path</label>
        <input type="text" id="aiSyncEnvPath" class="form-input font-mono" value="${escapeHtml(firstProj)}" required>
      </div>
      <p class="mono-sub" style="margin-bottom:12px;">Upserts <code>${escapeHtml(k.envVar)}</code> in the target file and enforces <code>chmod 600</code>.</p>
      <button type="submit" class="btn btn-primary btn-block">Write to Remote .env</button>
    </form>
  `);
}

async function syncAiKeyToRemoteEnv(e, id) {
  e.preventDefault();
  const k = (appState.aiKeys || []).find(x => x.id === id);
  const envPath = (document.getElementById('aiSyncEnvPath')?.value || '').trim();
  if (!k || !envPath) return;

  const qPath = shellSingleQuote(envPath);
  const qPrefix = shellSingleQuote(`${k.envVar}=`);
  const qLine = shellSingleQuote(`${k.envVar}=${k.apiKey}`);
  const dir = getParentDirPath(envPath);
  const cmd = [
    `mkdir -p ${shellSingleQuote(dir)}`,
    `touch ${qPath} && chmod 600 ${qPath}`,
    `grep -v -F ${qPrefix} ${qPath} > ${qPath}.tmp 2>/dev/null || true`,
    `printf '%s\\n' ${qLine} >> ${qPath}.tmp`,
    `mv ${qPath}.tmp ${qPath} && chmod 600 ${qPath}`
  ].join(' && ');

  showToast(`Syncing ${k.envVar}...`);
  const res = await runSSHCommand(cmd);
  closeModal();
  showToast(res.exitCode === 0 ? `Synced ${k.envVar} to ${envPath}` : (res.stderr || 'Failed to sync .env'), res.exitCode === 0 ? 'success' : 'error');
}

async function testAiKeyOnServer(id) {
  if (!appState.isConnected) { showToast('Connect to a server first', 'warning'); return; }
  const k = (appState.aiKeys || []).find(x => x.id === id);
  if (!k) return;
  let url = '';
  let headers = '';
  if (k.provider === 'openai') {
    url = 'https://api.openai.com/v1/models';
    headers = `-H ${shellSingleQuote(`Authorization: Bearer ${k.apiKey}`)}`;
  } else if (k.provider === 'anthropic') {
    url = 'https://api.anthropic.com/v1/models';
    headers = `-H ${shellSingleQuote(`x-api-key: ${k.apiKey}`)} -H "anthropic-version: 2023-06-01"`;
  } else if (k.provider === 'gemini') {
    url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(k.apiKey)}`;
  } else if (k.provider === 'groq') {
    url = 'https://api.groq.com/openai/v1/models';
    headers = `-H ${shellSingleQuote(`Authorization: Bearer ${k.apiKey}`)}`;
  } else if (k.provider === 'openrouter') {
    url = 'https://openrouter.ai/api/v1/models';
    headers = `-H ${shellSingleQuote(`Authorization: Bearer ${k.apiKey}`)}`;
  }
  if (!url) return;
  showToast(`Testing ${k.label}...`);
  const res = await runSSHCommand(`curl -sS -o /dev/null -w "%{http_code}" ${headers} ${shellSingleQuote(url)}`);
  const code = (res.stdout || '').trim();
  showToast(code === '200' ? `${k.label} is valid (HTTP 200)` : `${k.label} returned HTTP ${code || 'error'}`, code === '200' ? 'success' : 'error');
}

async function scanServerAiEnvKeys() {
  if (!appState.isConnected) { showToast('Connect to a server first', 'warning'); return; }
  showToast('Scanning server .env files for AI keys...');
  const cmd = `find /var/www /home "$HOME" -maxdepth 4 -name ".env*" 2>/dev/null | head -n 25 | while IFS= read -r f; do grep -nE '^[A-Z0-9_]*(OPENAI|ANTHROPIC|GEMINI|GOOGLE_AI|GROQ|OPENROUTER|MISTRAL|XAI|AI_API)[A-Z0-9_]*=' "$f" 2>/dev/null | while IFS=: read -r ln kv; do var="\${kv%%=*}"; val="\${kv#*=}"; len=\${#val}; [ "$len" -gt 8 ] && masked="$(printf '%s' "$val" | head -c 4)••••" || masked="••••"; printf "%s:%s -> %s=%s\\n" "$f" "$ln" "$var" "$masked"; done; done`;
  const res = await runSSHCommand(cmd);
  const out = (res.stdout || '').trim();
  openModal('Server AI Env Keys (Masked)', `<pre class="form-input font-mono" style="height:220px; overflow-y:auto; font-size:11.5px;">${escapeHtml(out || 'No AI API key variables found in .env files.')}</pre>`);
}

// ----------------------------------------------------------------------------
// 6. SETTINGS & APP LOCK HELPERS
// ----------------------------------------------------------------------------
const _pendingAppLockRequests = new Map();
let _appLockReqSeq = 0;
let _pendingPinVerifyResolver = null;
let _pendingSetPinOpts = null;

window.__onAppLockResult = function(requestId, jsonPayload) {
  const entry = _pendingAppLockRequests.get(requestId);
  if (!entry) return;
  _pendingAppLockRequests.delete(requestId);
  clearTimeout(entry.timer);
  try {
    entry.resolve(JSON.parse(jsonPayload || '{}'));
  } catch (_) {
    entry.resolve({ success: false, error: 'Invalid response from lock service' });
  }
};

function callAppLockAsync(methodName, ...args) {
  return new Promise(resolve => {
    if (!window.AndroidAppLock || typeof window.AndroidAppLock[methodName] !== 'function') {
      resolve({ success: false, error: 'App Lock is only available in the Android app.' });
      return;
    }
    const reqId = `lock_${Date.now()}_${++_appLockReqSeq}`;
    const timer = setTimeout(() => {
      if (_pendingAppLockRequests.has(reqId)) {
        _pendingAppLockRequests.delete(reqId);
        resolve({ success: false, error: 'Authentication timed out' });
      }
    }, 120000);
    _pendingAppLockRequests.set(reqId, { resolve, timer });
    try {
      window.AndroidAppLock[methodName](reqId, ...args);
    } catch (e) {
      _pendingAppLockRequests.delete(reqId);
      clearTimeout(timer);
      resolve({ success: false, error: e.message || 'Unable to invoke App Lock' });
    }
  });
}

function getAppLockStatus() {
  if (!window.AndroidAppLock || typeof window.AndroidAppLock.getStatusJson !== 'function') {
    return {
      available: false,
      enabled: false,
      mode: 'pin',
      hasPin: false,
      pinLength: 4,
      allowBiometricWithPin: false,
      timeoutSeconds: 0,
      biometricAvailable: false,
      biometricStatusText: 'Android native bridge unavailable',
      deviceSecure: false,
      deviceSecureStatusText: 'Android native bridge unavailable'
    };
  }
  try {
    const parsed = JSON.parse(window.AndroidAppLock.getStatusJson() || '{}');
    return { available: true, ...parsed };
  } catch (_) {
    return { available: false, enabled: false, mode: 'pin' };
  }
}

function formatAppLockModeLabel(mode) {
  if (mode === 'fingerprint') return 'Fingerprint';
  if (mode === 'screen_lock') return 'Screen Lock';
  return 'PIN';
}

function renderAppLockSettings() {
  const status = getAppLockStatus();
  const badge = document.getElementById('appLockStatusBadge');
  const toggle = document.getElementById('cfgAppLockToggle');
  const btnPin = document.getElementById('appLockMethodPin');
  const btnFp = document.getElementById('appLockMethodFingerprint');
  const btnScreen = document.getElementById('appLockMethodScreenLock');
  const fpSub = document.getElementById('appLockFingerprintSub');
  const screenSub = document.getElementById('appLockScreenLockSub');
  const activeControls = document.getElementById('appLockActiveControls');
  const pinBioRow = document.getElementById('appLockPinBiometricRow');
  const pinBioToggle = document.getElementById('cfgPinBiometricToggle');
  const btnChangePin = document.getElementById('btnChangeAppPin');
  const timeoutSel = document.getElementById('cfgAppLockTimeout');

  if (badge) {
    badge.className = `badge ${status.enabled ? 'badge-online' : 'badge-muted'}`;
    badge.textContent = status.enabled ? formatAppLockModeLabel(status.mode) : 'Off';
  }
  if (toggle) {
    toggle.checked = !!status.enabled;
  }

  if (btnPin) btnPin.classList.toggle('active', !!(status.enabled && status.mode === 'pin'));
  if (btnFp) {
    btnFp.classList.toggle('active', !!(status.enabled && status.mode === 'fingerprint'));
    btnFp.classList.toggle('unavailable', !status.biometricAvailable);
  }
  if (btnScreen) {
    btnScreen.classList.toggle('active', !!(status.enabled && status.mode === 'screen_lock'));
    btnScreen.classList.toggle('unavailable', !status.deviceSecure);
  }

  if (fpSub) {
    fpSub.textContent = status.biometricAvailable ? 'Device sensor' : 'Not enrolled';
  }
  if (screenSub) {
    screenSub.textContent = status.deviceSecure ? 'Phone PIN / pattern' : 'Not configured';
  }
  if (activeControls) {
    activeControls.style.display = status.enabled ? 'block' : 'none';
  }
  if (pinBioRow) {
    pinBioRow.style.display = (status.enabled && status.mode === 'pin' && status.biometricAvailable) ? 'flex' : 'none';
  }
  if (pinBioToggle) {
    pinBioToggle.checked = !!status.allowBiometricWithPin;
  }
  if (btnChangePin) {
    btnChangePin.style.display = (status.enabled && status.mode === 'pin') ? 'inline-flex' : 'none';
  }
  if (timeoutSel) {
    timeoutSel.value = String(status.timeoutSeconds || 0);
  }
}

function verifyCurrentAppLockIfEnabled() {
  const status = getAppLockStatus();
  if (!status.enabled) return Promise.resolve(true);

  if (status.mode === 'pin') {
    return openVerifyPinModal();
  }

  return callAppLockAsync('verifyCurrentLockAsync').then(res => {
    if (res && res.success) return true;
    if (res && !res.cancelled && res.error) {
      showToast(res.error, 'error');
    }
    return false;
  });
}

function openVerifyPinModal() {
  return new Promise(resolve => {
    _pendingPinVerifyResolver = resolve;
    const html = `
      <form onsubmit="submitVerifyPinForm(event)">
        <p class="mono-sub" style="margin-bottom:12px;">Enter your current PIN to confirm this change.</p>
        <div class="form-group">
          <label for="verifyCurrentPinInput">Current PIN</label>
          <div class="input-with-action">
            <input type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off" class="form-input font-mono" id="verifyCurrentPinInput" placeholder="Enter PIN" required>
            <button type="button" class="btn-toggle-eye" onclick="togglePasswordVisibility('verifyCurrentPinInput', this)" title="Show / Hide PIN">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            </button>
          </div>
        </div>
        <div id="verifyPinErrorMsg" class="mono-sub" style="color:#f87171; min-height:18px; margin-bottom:10px;"></div>
        <div class="modal-btn-row">
          <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
          <button type="submit" class="btn btn-primary">Verify</button>
        </div>
      </form>
    `;
    openModal('Verify Current PIN', html);
    setTimeout(() => {
      const input = document.getElementById('verifyCurrentPinInput');
      if (input) input.focus();
    }, 120);
  });
}

function submitVerifyPinForm(event) {
  event.preventDefault();
  const input = document.getElementById('verifyCurrentPinInput');
  const errEl = document.getElementById('verifyPinErrorMsg');
  const pin = (input ? input.value : '').trim();
  if (!window.AndroidAppLock || typeof window.AndroidAppLock.verifyPin !== 'function') {
    if (errEl) errEl.textContent = 'App Lock bridge unavailable';
    return;
  }
  let res = {};
  try {
    res = JSON.parse(window.AndroidAppLock.verifyPin(pin) || '{}');
  } catch (_) {
    res = { success: false, error: 'Verification failed' };
  }
  if (res.success) {
    const resolver = _pendingPinVerifyResolver;
    _pendingPinVerifyResolver = null;
    closeModal();
    if (resolver) resolver(true);
  } else {
    if (errEl) errEl.textContent = res.error || 'Incorrect PIN';
    if (input) {
      input.value = '';
      input.focus();
    }
  }
}

async function handleAppLockToggle(checkboxEl) {
  const wantEnable = !!(checkboxEl && checkboxEl.checked);
  if (checkboxEl) checkboxEl.checked = !wantEnable;

  const status = getAppLockStatus();
  if (!status.available) {
    showToast('App Lock requires the Android app', 'warning');
    return;
  }

  if (wantEnable) {
    openChooseLockMethodModal();
    return;
  }

  const verified = await verifyCurrentAppLockIfEnabled();
  if (!verified) {
    renderAppLockSettings();
    return;
  }

  try {
    const res = JSON.parse(window.AndroidAppLock.disableLock() || '{}');
    if (res.success) {
      showToast('App Lock disabled', 'info');
    } else {
      showToast(res.error || 'Unable to disable App Lock', 'error');
    }
  } catch (_) {
    showToast('Unable to disable App Lock', 'error');
  }
  renderAppLockSettings();
}

function openChooseLockMethodModal() {
  const status = getAppLockStatus();
  const html = `
    <p class="mono-sub" style="margin-bottom:12px;">Choose how you want to unlock OpsDeck:</p>
    <div class="more-list">
      <button type="button" class="more-feature-row-card" onclick="closeModal(); selectAppLockMethod('pin');">
        <div class="more-row-meta">
          <div class="more-tile-title">PIN Code</div>
          <div class="more-tile-sub">Create a 4 to 6 digit custom passcode</div>
        </div>
        <svg class="more-row-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6"/></svg>
      </button>
      <button type="button" class="more-feature-row-card" onclick="closeModal(); selectAppLockMethod('fingerprint');">
        <div class="more-row-meta">
          <div class="more-tile-title">Fingerprint</div>
          <div class="more-tile-sub">${escapeHtml(status.biometricAvailable ? 'Use your enrolled fingerprint / biometric sensor' : (status.biometricStatusText || 'Not enrolled on device'))}</div>
        </div>
        <svg class="more-row-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6"/></svg>
      </button>
      <button type="button" class="more-feature-row-card" onclick="closeModal(); selectAppLockMethod('screen_lock');">
        <div class="more-row-meta">
          <div class="more-tile-title">Screen Lock</div>
          <div class="more-tile-sub">${escapeHtml(status.deviceSecure ? 'Use your phone\'s existing PIN, pattern, or password' : (status.deviceSecureStatusText || 'No screen lock set on device'))}</div>
        </div>
        <svg class="more-row-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6"/></svg>
      </button>
    </div>
  `;
  openModal('Enable App Lock', html);
}

async function selectAppLockMethod(targetMode) {
  const status = getAppLockStatus();
  if (!status.available) {
    showToast('App Lock requires the Android app', 'warning');
    return;
  }

  if (status.enabled && status.mode === targetMode) {
    if (targetMode === 'pin') {
      await openChangePinModal();
    } else {
      showToast(`Already protected with ${formatAppLockModeLabel(targetMode)}`, 'info');
    }
    return;
  }

  if (targetMode === 'fingerprint' && !status.biometricAvailable) {
    showToast(status.biometricStatusText || 'Enroll a fingerprint in Android Settings first', 'warning');
    return;
  }
  if (targetMode === 'screen_lock' && !status.deviceSecure) {
    showToast(status.deviceSecureStatusText || 'Set a screen lock in Android Settings first', 'warning');
    return;
  }

  if (status.enabled) {
    const verified = await verifyCurrentAppLockIfEnabled();
    if (!verified) {
      renderAppLockSettings();
      return;
    }
  }

  if (targetMode === 'pin') {
    openSetPinModal({
      isChange: false,
      timeoutSeconds: status.timeoutSeconds || 0,
      allowBiometricWithPin: !!status.allowBiometricWithPin,
      biometricAvailable: !!status.biometricAvailable
    });
    return;
  }

  if (targetMode === 'fingerprint') {
    const res = await callAppLockAsync('enableBiometricLockAsync', status.timeoutSeconds || 0);
    if (res && res.success) {
      showToast('Fingerprint lock enabled', 'success');
    } else if (res && !res.cancelled) {
      showToast(res.error || 'Could not enable fingerprint lock', 'error');
    }
    renderAppLockSettings();
    return;
  }

  if (targetMode === 'screen_lock') {
    const res = await callAppLockAsync('enableScreenLockAsync', status.timeoutSeconds || 0);
    if (res && res.success) {
      showToast('Screen lock protection enabled', 'success');
    } else if (res && !res.cancelled) {
      showToast(res.error || 'Could not enable screen lock protection', 'error');
    }
    renderAppLockSettings();
  }
}

async function openChangePinModal() {
  const status = getAppLockStatus();
  if (!status.available) return;
  if (status.enabled) {
    const verified = await verifyCurrentAppLockIfEnabled();
    if (!verified) return;
  }
  openSetPinModal({
    isChange: true,
    timeoutSeconds: status.timeoutSeconds || 0,
    allowBiometricWithPin: !!status.allowBiometricWithPin,
    biometricAvailable: !!status.biometricAvailable
  });
}

function openSetPinModal(opts = {}) {
  _pendingSetPinOpts = opts;
  const bioRow = opts.biometricAvailable
    ? `
      <div class="form-check-row" style="margin-top:8px;">
        <label class="custom-checkbox-label">
          <input type="checkbox" id="setupPinAllowBio" ${opts.allowBiometricWithPin ? 'checked' : ''}>
          <span class="checkbox-custom">
            <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
          </span>
          <span>Also allow Fingerprint unlock</span>
        </label>
      </div>
    `
    : '';

  const html = `
    <form onsubmit="submitSetPinForm(event)">
      <p class="mono-sub" style="margin-bottom:12px;">Enter a 4 to 6 digit numeric PIN to protect OpsDeck.</p>
      <div class="form-group">
        <label for="setupPinInput">New PIN (4–6 digits)</label>
        <div class="input-with-action">
          <input type="password" inputmode="numeric" pattern="[0-9]{4,6}" minlength="4" maxlength="6" autocomplete="off" class="form-input font-mono" id="setupPinInput" placeholder="e.g. 4829" required>
          <button type="button" class="btn-toggle-eye" onclick="togglePasswordVisibility('setupPinInput', this)" title="Show / Hide PIN">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
          </button>
        </div>
      </div>
      <div class="form-group">
        <label for="setupPinConfirmInput">Confirm PIN</label>
        <div class="input-with-action">
          <input type="password" inputmode="numeric" pattern="[0-9]{4,6}" minlength="4" maxlength="6" autocomplete="off" class="form-input font-mono" id="setupPinConfirmInput" placeholder="Re-enter PIN" required>
          <button type="button" class="btn-toggle-eye" onclick="togglePasswordVisibility('setupPinConfirmInput', this)" title="Show / Hide PIN">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
          </button>
        </div>
      </div>
      ${bioRow}
      <div id="setupPinErrorMsg" class="mono-sub" style="color:#f87171; min-height:18px; margin-bottom:10px;"></div>
      <div class="modal-btn-row">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">${opts.isChange ? 'Update PIN' : 'Enable PIN Lock'}</button>
      </div>
    </form>
  `;
  openModal(opts.isChange ? 'Change App PIN' : 'Set App PIN', html);
  setTimeout(() => {
    const input = document.getElementById('setupPinInput');
    if (input) input.focus();
  }, 120);
}

function submitSetPinForm(event) {
  event.preventDefault();
  const pinInput = document.getElementById('setupPinInput');
  const confirmInput = document.getElementById('setupPinConfirmInput');
  const bioCheckbox = document.getElementById('setupPinAllowBio');
  const errEl = document.getElementById('setupPinErrorMsg');

  const pin = (pinInput ? pinInput.value : '').trim();
  const confirmPin = (confirmInput ? confirmInput.value : '').trim();

  if (!/^[0-9]{4,6}$/.test(pin)) {
    if (errEl) errEl.textContent = 'PIN must be 4 to 6 numeric digits.';
    return;
  }
  if (pin !== confirmPin) {
    if (errEl) errEl.textContent = 'PINs do not match.';
    return;
  }
  if (!window.AndroidAppLock || typeof window.AndroidAppLock.setPinAndEnable !== 'function') {
    if (errEl) errEl.textContent = 'App Lock bridge unavailable.';
    return;
  }

  const opts = _pendingSetPinOpts || {};
  const allowBio = bioCheckbox ? !!bioCheckbox.checked : !!opts.allowBiometricWithPin;
  const timeoutSec = Number.isFinite(Number(opts.timeoutSeconds)) ? Number(opts.timeoutSeconds) : 0;

  let res = {};
  try {
    res = JSON.parse(window.AndroidAppLock.setPinAndEnable(pin, allowBio, timeoutSec) || '{}');
  } catch (_) {
    res = { success: false, error: 'Failed to save PIN' };
  }
  if (!res.success) {
    if (errEl) errEl.textContent = res.error || 'Failed to save PIN';
    return;
  }

  closeModal();
  renderAppLockSettings();
  showToast(opts.isChange ? 'App PIN updated' : 'PIN lock enabled', 'success');
}

function updateAppLockTimeout() {
  const sel = document.getElementById('cfgAppLockTimeout');
  if (!sel || !window.AndroidAppLock || typeof window.AndroidAppLock.setTimeoutSeconds !== 'function') return;
  const seconds = parseInt(sel.value, 10) || 0;
  try {
    window.AndroidAppLock.setTimeoutSeconds(seconds);
    showToast(seconds === 0 ? 'App will lock immediately on exit' : `Auto-lock set to ${sel.options[sel.selectedIndex].text}`, 'info');
  } catch (_) {}
  renderAppLockSettings();
}

function togglePinBiometricOption(checkboxEl) {
  if (!window.AndroidAppLock || typeof window.AndroidAppLock.setAllowBiometricWithPin !== 'function') return;
  const allow = !!(checkboxEl && checkboxEl.checked);
  try {
    const res = JSON.parse(window.AndroidAppLock.setAllowBiometricWithPin(allow) || '{}');
    showToast(res.allowBiometricWithPin ? 'Fingerprint unlock enabled with PIN' : 'Fingerprint unlock with PIN disabled', 'info');
  } catch (_) {}
  renderAppLockSettings();
}

function lockAppNowFromSettings() {
  if (!window.AndroidAppLock || typeof window.AndroidAppLock.lockNow !== 'function') {
    showToast('App Lock requires the Android app', 'warning');
    return;
  }
  window.AndroidAppLock.lockNow();
}

function loadThemePref() {
  let saved = 'dark';
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw && APP_THEMES[raw]) {
      saved = raw;
    } else if (window.AndroidTheme && typeof window.AndroidTheme.getTheme === 'function') {
      const nativeTheme = window.AndroidTheme.getTheme();
      if (nativeTheme && APP_THEMES[nativeTheme]) saved = nativeTheme;
    }
  } catch (_) {}
  applyTheme(saved, { persist: false, notify: false });
}

function applyTheme(themeId, options = {}) {
  const validId = APP_THEMES[themeId] ? themeId : 'dark';
  appState.theme = validId;
  document.documentElement.setAttribute('data-theme', validId);

  if (options.persist !== false) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, validId);
    } catch (_) {}
  }

  if (window.AndroidTheme && typeof window.AndroidTheme.setTheme === 'function') {
    try {
      window.AndroidTheme.setTheme(validId);
    } catch (_) {}
  }

  renderSettingsThemeUI();

  if (options.notify) {
    const meta = APP_THEMES[validId];
    showToast(`Theme switched to ${meta.label}`, 'success');
  }
}

function selectAppTheme(themeId) {
  if (!APP_THEMES[themeId]) return;
  if (appState.theme === themeId) {
    renderSettingsThemeUI();
    return;
  }
  applyTheme(themeId, { persist: true, notify: true });
}

function renderSettingsThemeUI() {
  const activeId = APP_THEMES[appState.theme] ? appState.theme : 'dark';
  const badge = document.getElementById('activeThemeBadge');
  if (badge) {
    badge.textContent = APP_THEMES[activeId].label;
  }
  Object.keys(APP_THEMES).forEach(id => {
    const btn = document.getElementById(`themeOpt-${id}`);
    if (!btn) return;
    const isActive = id === activeId;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
  });
}

function confirmClearLocalVaults() {
  showConfirmModal({
    title: 'Reset Local Vaults',
    message: 'Clear all locally stored Git Tokens, AI Keys, and Saved Tunnel rules on this device? Saved SSH servers are kept.',
    confirmText: 'Reset Vaults',
    danger: true,
    onConfirm: () => {
      appState.gitTokens = [];
      appState.aiKeys = [];
      appState.tunnelsSaved = [];
      saveGitTokensToStorage();
      saveAiKeysToStorage();
      saveTunnelsToStorage();
      _revealedSecretIds.clear();
      updateMoreHubBadges();
      showToast('Cleared local Git tokens, AI keys & tunnels', 'success');
    }
  });
}

function escapeHtml(str) {
  if (typeof str !== 'string') return String(str || '');
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ----------------------------------------------------------------------------
// 7. READ-ONLY AI SERVER CHATBOT (Gemini / ChatGPT / Claude)
// ----------------------------------------------------------------------------
const AI_CHAT_PROVIDERS = {
  gemini: {
    id: 'gemini',
    label: 'Gemini',
    fullLabel: 'Gemini (Google)',
    vaultProvider: 'gemini',
    keyLabel: 'Gemini API Key',
    keyPlaceholder: 'AIza...',
    models: [
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Recommended)' },
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
      { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' }
    ]
  },
  openai: {
    id: 'openai',
    label: 'ChatGPT',
    fullLabel: 'ChatGPT (OpenAI)',
    vaultProvider: 'openai',
    keyLabel: 'ChatGPT (OpenAI) API Key',
    keyPlaceholder: 'sk-...',
    models: [
      { id: 'gpt-4o-mini', label: 'GPT-4o mini (Recommended)' },
      { id: 'gpt-4o', label: 'GPT-4o' },
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 mini' },
      { id: 'gpt-4.1', label: 'GPT-4.1' },
      { id: 'o4-mini', label: 'o4-mini' }
    ]
  },
  claude: {
    id: 'claude',
    label: 'Claude',
    fullLabel: 'Claude (Anthropic)',
    vaultProvider: 'anthropic',
    keyLabel: 'Claude (Anthropic) API Key',
    keyPlaceholder: 'sk-ant-...',
    models: [
      { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4 (Recommended)' },
      { id: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet' },
      { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku' },
      { id: 'claude-opus-4-20250514', label: 'Claude Opus 4' }
    ]
  }
};

const AI_CHAT_LOCAL_STORAGE_KEY = 'ops_ai_chat_local_history_v1';
const AI_CHAT_MAX_STORED_CONVS = 20;
const AI_CHAT_MAX_STORED_MSGS = 60;

const aiChatState = {
  config: {
    activeProvider: 'gemini',
    activeModel: 'gemini-2.5-flash',
    executionMode: 'read_only',
    hasActiveKey: false,
    activePricing: { inputPer1M: 0.30, outputPer1M: 2.50 },
    providers: {
      gemini: { id: 'gemini', label: 'Gemini (Google)', model: 'gemini-2.5-flash', defaultModel: 'gemini-2.5-flash', hasKey: false, maskedKey: '', inputPer1M: 0.30, outputPer1M: 2.50 },
      openai: { id: 'openai', label: 'ChatGPT (OpenAI)', model: 'gpt-4o-mini', defaultModel: 'gpt-4o-mini', hasKey: false, maskedKey: '', inputPer1M: 0.15, outputPer1M: 0.60 },
      claude: { id: 'claude', label: 'Claude (Anthropic)', model: 'claude-sonnet-4-20250514', defaultModel: 'claude-sonnet-4-20250514', hasKey: false, maskedKey: '', inputPer1M: 3.00, outputPer1M: 15.00 }
    }
  },
  userStores: {},
  isSending: false,
  isRefreshingContext: false,
  isLoadingHistory: false,
  isSyncingLogs: false
};

const _pendingAiChatRequests = new Map();
let _aiChatReqSeq = 0;

window.__onAiChatResult = function(requestId, jsonPayload) {
  const entry = _pendingAiChatRequests.get(requestId);
  if (!entry) return;
  _pendingAiChatRequests.delete(requestId);
  clearTimeout(entry.timer);
  try {
    entry.resolve(JSON.parse(jsonPayload || '{}'));
  } catch (_) {
    entry.resolve({ success: false, error: 'Invalid response from AI service.' });
  }
};

function callAiChatAsync(methodName, ...args) {
  return new Promise(resolve => {
    if (!window.AndroidAiChat || typeof window.AndroidAiChat[methodName] !== 'function') {
      resolve({ success: false, error: 'AI Chatbot requires the Android app.' });
      return;
    }
    const reqId = `aichat_${Date.now()}_${++_aiChatReqSeq}`;
    const timeoutMs = (methodName === 'askAsync' || methodName === 'askWithModeAsync') ? 180000 : 60000;
    const timer = setTimeout(() => {
      if (_pendingAiChatRequests.has(reqId)) {
        _pendingAiChatRequests.delete(reqId);
        resolve({ success: false, error: 'AI request timed out. Please try again.' });
      }
    }, timeoutMs);
    _pendingAiChatRequests.set(reqId, { resolve, timer });
    try {
      window.AndroidAiChat[methodName](reqId, ...args);
    } catch (e) {
      _pendingAiChatRequests.delete(reqId);
      clearTimeout(timer);
      resolve({ success: false, error: e.message || 'Unable to reach AI bridge.' });
    }
  });
}

function getAiProviderMeta(providerId) {
  return AI_CHAT_PROVIDERS[providerId] || AI_CHAT_PROVIDERS.gemini;
}

function getActiveAiMode() {
  const raw = aiChatState.config && aiChatState.config.executionMode;
  return raw === 'executable' ? 'executable' : 'read_only';
}

function sanitizeAiLogUsername(rawUser) {
  const cleaned = String(rawUser || '').trim().replace(/[^a-zA-Z0-9._-]/g, '_');
  return cleaned || 'user';
}

function getActiveAiChatUsername() {
  if (appState.isConnected && appState.activeServer && appState.activeServer.user) {
    return sanitizeAiLogUsername(appState.activeServer.user);
  }
  return 'local';
}

function getActiveAiUserLogPaths(username = getActiveAiChatUsername()) {
  const safeUser = sanitizeAiLogUsername(username);
  const dir = `$HOME/.serverctl/ai-chat-logs/${safeUser}`;
  const displayDir = `~/.serverctl/ai-chat-logs/${safeUser}`;
  return {
    safeUser,
    dir,
    displayDir,
    historyPath: `${dir}/history.json`,
    displayHistoryPath: `${displayDir}/history.json`,
    logPath: `${dir}/chat.log`,
    displayLogPath: `${displayDir}/chat.log`
  };
}

function formatAiTokenCount(n) {
  const val = Math.max(0, Math.round(Number(n) || 0));
  return val.toLocaleString('en-US');
}

function formatAiCompactTokens(n) {
  const val = Math.max(0, Math.round(Number(n) || 0));
  if (val >= 1000000) return `${(val / 1000000).toFixed(2)}M`;
  if (val >= 1000) return `${(val / 1000).toFixed(1)}k`;
  return String(val);
}

function formatAiCostUsd(usd) {
  const val = Number(usd);
  if (!Number.isFinite(val) || val <= 0) return '$0.0000';
  if (val >= 1) return `$${val.toFixed(2)}`;
  if (val >= 0.01) return `$${val.toFixed(3)}`;
  if (val >= 0.0001) return `$${val.toFixed(4)}`;
  return `$${val.toFixed(5)}`;
}

function estimateAiTokensLocal(text) {
  const s = String(text || '');
  if (!s) return 0;
  return Math.ceil(s.length / 4);
}

function createEmptyAiConversation(title = 'New Chat') {
  const now = Date.now();
  return {
    id: `conv_${now}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    createdAt: now,
    updatedAt: now,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalTokens: 0,
    totalCostUsd: 0,
    messages: []
  };
}

function getActiveAiChatServerKey() {
  if (!appState.isConnected || !appState.activeServer) return '__disconnected__';
  const s = appState.activeServer;
  return s.id || `${s.user || 'user'}@${s.host || 'host'}:${s.port || 22}`;
}

function getActiveAiUserStore() {
  const serverKey = getActiveAiChatServerKey();
  const username = getActiveAiChatUsername();
  const storeKey = `${serverKey}::${username}`;
  if (!aiChatState.userStores[storeKey]) {
    const firstConv = createEmptyAiConversation();
    aiChatState.userStores[storeKey] = {
      storeKey,
      serverKey,
      username,
      loadedFromServer: false,
      syncStatus: appState.isConnected ? 'pending' : 'local',
      syncError: '',
      conversations: [firstConv],
      activeConversationId: firstConv.id,
      archivedTotals: {
        totalChats: 0,
        totalInputTokens: 0,
        totalOutputTokens: 0,
        totalTokens: 0,
        totalCostUsd: 0
      },
      totals: {
        totalChats: 0,
        totalInputTokens: 0,
        totalOutputTokens: 0,
        totalTokens: 0,
        totalCostUsd: 0
      }
    };
    if (serverKey === '__disconnected__') {
      hydrateLocalAiStore(aiChatState.userStores[storeKey]);
    }
  }
  return aiChatState.userStores[storeKey];
}

function getActiveAiConversationObj() {
  const store = getActiveAiUserStore();
  let conv = store.conversations.find(c => c.id === store.activeConversationId);
  if (!conv) {
    if (store.conversations.length > 0) {
      conv = store.conversations[0];
    } else {
      conv = createEmptyAiConversation();
      store.conversations.push(conv);
    }
    store.activeConversationId = conv.id;
  }
  return conv;
}

function getActiveAiConversation() {
  return getActiveAiConversationObj().messages;
}

function recalculateAiConversationTotals(conv) {
  let inTok = 0;
  let outTok = 0;
  let totalTok = 0;
  let cost = 0;
  let turns = 0;
  (conv.messages || []).forEach(m => {
    if (m && m.role === 'assistant' && !m.isError && m.usage) {
      turns++;
      inTok += Number(m.usage.inputTokens || 0);
      outTok += Number(m.usage.outputTokens || 0);
      totalTok += Number(m.usage.totalTokens || ((m.usage.inputTokens || 0) + (m.usage.outputTokens || 0)));
      cost += Number(m.usage.approxCostUsd || 0);
    }
  });
  conv.totalInputTokens = inTok;
  conv.totalOutputTokens = outTok;
  conv.totalTokens = totalTok;
  conv.totalCostUsd = cost;
  conv.turnCount = turns;
  return conv;
}

function recalculateAiUserStoreTotals(store) {
  const arch = store.archivedTotals || { totalChats: 0, totalInputTokens: 0, totalOutputTokens: 0, totalTokens: 0, totalCostUsd: 0 };
  let chats = Number(arch.totalChats || 0);
  let inTok = Number(arch.totalInputTokens || 0);
  let outTok = Number(arch.totalOutputTokens || 0);
  let totalTok = Number(arch.totalTokens || 0);
  let cost = Number(arch.totalCostUsd || 0);
  (store.conversations || []).forEach(c => {
    recalculateAiConversationTotals(c);
    chats += Number(c.turnCount || 0);
    inTok += Number(c.totalInputTokens || 0);
    outTok += Number(c.totalOutputTokens || 0);
    totalTok += Number(c.totalTokens || 0);
    cost += Number(c.totalCostUsd || 0);
  });
  store.totals = {
    totalChats: chats,
    totalInputTokens: inTok,
    totalOutputTokens: outTok,
    totalTokens: totalTok,
    totalCostUsd: cost
  };
  return store.totals;
}

function loadAiChatConfig() {
  if (window.AndroidAiChat && typeof window.AndroidAiChat.getConfigJson === 'function') {
    try {
      const parsed = JSON.parse(window.AndroidAiChat.getConfigJson() || '{}');
      if (parsed && parsed.success && parsed.providers) {
        aiChatState.config = parsed;
      }
    } catch (_) {}
  }
  renderAiChatSettings();
  updateAiChatHubBadge();
  updateAiChatHeaderInfo();
  updateAiChatModeUI();
  updateAiChatStatsBar();
}

function updateAiChatHubBadge() {
  const cfg = aiChatState.config || {};
  const meta = getAiProviderMeta(cfg.activeProvider);
  const modeLabel = getActiveAiMode() === 'executable' ? 'Executable' : 'Read-only Q&A';
  const badgeEl = document.getElementById('moreBadgeAiChat');
  const subEl = document.getElementById('moreAiChatSubtitle');
  if (badgeEl) {
    setElTextIfChanged(badgeEl, meta.label);
  }
  if (subEl) {
    const subText = cfg.hasActiveKey
      ? `${meta.label} · ${cfg.activeModel} · ${modeLabel}`
      : 'Configure your Gemini, ChatGPT, or Claude key in Settings';
    setElTextIfChanged(subEl, subText);
  }
}

function renderAiChatSettings() {
  const cfg = aiChatState.config || {};
  const activeId = AI_CHAT_PROVIDERS[cfg.activeProvider] ? cfg.activeProvider : 'gemini';
  const meta = getAiProviderMeta(activeId);
  const provCfg = (cfg.providers && cfg.providers[activeId]) || { model: meta.models[0].id, hasKey: false, maskedKey: '' };
  const activeMode = getActiveAiMode();

  const badge = document.getElementById('aiChatConfigBadge');
  if (badge) {
    badge.className = `badge ${provCfg.hasKey ? 'badge-online' : 'badge-muted'}`;
    badge.textContent = provCfg.hasKey ? `${meta.label} Ready` : 'Key Required';
  }

  ['read_only', 'executable'].forEach(modeId => {
    const mBtn = document.getElementById(`aiModeBtn-${modeId}`);
    if (mBtn) {
      const isActive = modeId === activeMode;
      mBtn.classList.toggle('active', isActive);
      mBtn.setAttribute('aria-checked', isActive ? 'true' : 'false');
    }
  });

  Object.keys(AI_CHAT_PROVIDERS).forEach(pid => {
    const btn = document.getElementById(`aiProviderBtn-${pid}`);
    const tag = document.getElementById(`aiProviderTag-${pid}`);
    const pData = (cfg.providers && cfg.providers[pid]) || {};
    const isActive = pid === activeId;
    if (btn) {
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
    }
    if (tag) {
      tag.textContent = pData.hasKey ? 'Key Saved' : 'No Key';
    }
  });

  const modelSel = document.getElementById('cfgAiModelSelect');
  const customWrap = document.getElementById('cfgAiCustomModelWrap');
  const customInput = document.getElementById('cfgAiCustomModelInput');
  if (modelSel) {
    const savedModel = (provCfg.model || meta.models[0].id).trim();
    const isPreset = meta.models.some(m => m.id === savedModel);
    modelSel.innerHTML = meta.models.map(m => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.label)}</option>`).join('')
      + `<option value="__custom__">Custom model ID...</option>`;
    if (isPreset) {
      modelSel.value = savedModel;
      if (customWrap) customWrap.style.display = 'none';
      if (customInput) customInput.value = '';
    } else {
      modelSel.value = '__custom__';
      if (customWrap) customWrap.style.display = 'block';
      if (customInput) customInput.value = savedModel;
    }
  }

  const keyLabel = document.getElementById('cfgAiApiKeyLabel');
  const keyInput = document.getElementById('cfgAiApiKeyInput');
  const keyStatus = document.getElementById('cfgAiKeySavedStatus');
  const clearBtn = document.getElementById('btnClearAiChatKey');
  const vaultHintRow = document.getElementById('cfgAiVaultHintRow');

  if (keyLabel) keyLabel.textContent = meta.keyLabel;
  if (keyInput) {
    keyInput.placeholder = provCfg.hasKey
      ? `Saved (${provCfg.maskedKey || '••••'}) — enter new key to replace`
      : meta.keyPlaceholder;
  }
  if (keyStatus) {
    keyStatus.textContent = provCfg.hasKey ? `Saved: ${provCfg.maskedKey}` : 'Not saved';
  }
  if (clearBtn) {
    clearBtn.style.display = provCfg.hasKey ? 'inline-flex' : 'none';
  }
  if (vaultHintRow) {
    const hasVaultMatch = !provCfg.hasKey && (appState.aiKeys || []).some(k => k.provider === meta.vaultProvider && k.apiKey);
    vaultHintRow.style.display = hasVaultMatch ? 'block' : 'none';
  }
}

function selectAiChatMode(mode) {
  const norm = mode === 'executable' ? 'executable' : 'read_only';
  if (window.AndroidAiChat && typeof window.AndroidAiChat.saveConfigJson === 'function') {
    try {
      const parsed = JSON.parse(window.AndroidAiChat.saveConfigJson(JSON.stringify({ executionMode: norm })) || '{}');
      if (parsed && parsed.success && parsed.providers) {
        aiChatState.config = parsed;
      } else {
        aiChatState.config.executionMode = norm;
      }
    } catch (_) {
      aiChatState.config.executionMode = norm;
    }
  } else {
    aiChatState.config.executionMode = norm;
  }
  renderAiChatSettings();
  updateAiChatHubBadge();
  updateAiChatModeUI();
  updateAiChatStatsBar();
}

function toggleAiChatMode() {
  const current = getActiveAiMode();
  if (current === 'executable') {
    selectAiChatMode('read_only');
    if (document.getElementById('aiChatScreen')?.style.display === 'flex') {
      renderAiChatMessages();
    }
    showToast('Switched to Read-Only mode (no commands)', 'info');
    return;
  }

  const user = getActiveAiChatUsername();
  const host = (appState.isConnected && appState.activeServer)
    ? (appState.activeServer.name || appState.activeServer.host)
    : 'the connected server';

  showConfirmModal({
    title: 'Enable Executable Mode?',
    message: `In Executable mode, the AI can execute ANY shell commands on ${host} as user "${user}" via SSH. Switch to Executable mode?`,
    confirmText: 'Enable Executable',
    onConfirm: () => {
      selectAiChatMode('executable');
      if (document.getElementById('aiChatScreen')?.style.display === 'flex') {
        renderAiChatMessages();
      }
      showToast('Executable mode enabled — AI can run server commands', 'warning');
    }
  });
}

function updateAiChatModeUI() {
  const isExec = getActiveAiMode() === 'executable';
  const badgeEl = document.getElementById('aiChatModeBadge');
  const toggleBtn = document.getElementById('aiChatModeToggleBtn');
  const toggleIcon = document.getElementById('aiChatModeToggleIcon');
  const toggleText = document.getElementById('aiChatModeToggleText');
  const input = document.getElementById('aiChatInput');

  if (badgeEl) {
    badgeEl.textContent = isExec ? 'EXECUTABLE' : 'READ-ONLY';
    badgeEl.className = `log-type-badge ai-mode-badge-btn ${isExec ? 'ai-executable-badge' : 'ai-readonly-badge'}`;
  }
  if (toggleBtn) {
    toggleBtn.classList.toggle('is-executable', isExec);
  }
  if (toggleIcon) {
    toggleIcon.innerHTML = isExec
      ? '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>'
      : '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
  }
  if (toggleText) {
    toggleText.textContent = isExec ? 'Executable (Run Cmds)' : 'Read-Only';
  }
  if (input) {
    input.placeholder = isExec
      ? 'Ask AI or tell it what command/task to execute on this server...'
      : 'Ask a read-only question about this server...';
  }
}

function selectAiChatProvider(providerId) {
  if (!AI_CHAT_PROVIDERS[providerId]) return;
  const keyInput = document.getElementById('cfgAiApiKeyInput');
  if (keyInput) keyInput.value = '';

  if (window.AndroidAiChat && typeof window.AndroidAiChat.saveConfigJson === 'function') {
    try {
      const parsed = JSON.parse(window.AndroidAiChat.saveConfigJson(JSON.stringify({ provider: providerId })) || '{}');
      if (parsed && parsed.success && parsed.providers) {
        aiChatState.config = parsed;
      }
    } catch (_) {}
  } else {
    aiChatState.config.activeProvider = providerId;
    const p = aiChatState.config.providers[providerId];
    aiChatState.config.activeModel = p ? p.model : AI_CHAT_PROVIDERS[providerId].models[0].id;
    aiChatState.config.hasActiveKey = !!(p && p.hasKey);
  }

  renderAiChatSettings();
  updateAiChatHubBadge();
  updateAiChatHeaderInfo();
  updateAiChatModeUI();
  updateAiChatStatsBar();
}

function handleAiModelSelectChange() {
  const modelSel = document.getElementById('cfgAiModelSelect');
  const customWrap = document.getElementById('cfgAiCustomModelWrap');
  const customInput = document.getElementById('cfgAiCustomModelInput');
  if (!modelSel || !customWrap) return;
  const isCustom = modelSel.value === '__custom__';
  customWrap.style.display = isCustom ? 'block' : 'none';
  if (isCustom && customInput && !customInput.value.trim()) {
    const meta = getAiProviderMeta(aiChatState.config.activeProvider);
    customInput.placeholder = `e.g. ${meta.models[0].id}`;
    customInput.focus();
  }
}

function getSelectedSettingsAiModel(providerId) {
  const meta = getAiProviderMeta(providerId);
  const modelSel = document.getElementById('cfgAiModelSelect');
  const customInput = document.getElementById('cfgAiCustomModelInput');
  if (!modelSel) return meta.models[0].id;
  if (modelSel.value === '__custom__') {
    return (customInput ? customInput.value : '').trim() || meta.models[0].id;
  }
  return modelSel.value || meta.models[0].id;
}

function fillAiKeyFromVault() {
  const activeId = aiChatState.config.activeProvider || 'gemini';
  const meta = getAiProviderMeta(activeId);
  const match = (appState.aiKeys || []).find(k => k.provider === meta.vaultProvider && k.apiKey);
  if (!match) {
    showToast(`No ${meta.label} key found in AI Keys Vault`, 'warning');
    return;
  }
  const keyInput = document.getElementById('cfgAiApiKeyInput');
  if (keyInput) {
    keyInput.value = match.apiKey;
    showToast(`Loaded "${match.label}" — tap Save AI Settings to apply`, 'info');
  }
}

function saveAiChatSettings() {
  if (!window.AndroidAiChat || typeof window.AndroidAiChat.saveConfigJson !== 'function') {
    showToast('AI Chatbot requires the Android app', 'warning');
    return;
  }
  const provider = aiChatState.config.activeProvider || 'gemini';
  const meta = getAiProviderMeta(provider);
  const modelSel = document.getElementById('cfgAiModelSelect');
  const customInput = document.getElementById('cfgAiCustomModelInput');
  if (modelSel && modelSel.value === '__custom__' && !(customInput && customInput.value.trim())) {
    showToast('Enter a custom model ID or select a preset model', 'warning');
    return;
  }

  const model = getSelectedSettingsAiModel(provider);
  const keyInput = document.getElementById('cfgAiApiKeyInput');
  const apiKey = (keyInput ? keyInput.value : '').trim();
  const provCfg = (aiChatState.config.providers && aiChatState.config.providers[provider]) || {};

  if (!apiKey && !provCfg.hasKey) {
    showToast(`Enter your ${meta.keyLabel} first`, 'warning');
    if (keyInput) keyInput.focus();
    return;
  }

  const payload = { provider, model };
  if (apiKey) {
    payload.apiKey = apiKey;
  }

  try {
    const res = JSON.parse(window.AndroidAiChat.saveConfigJson(JSON.stringify(payload)) || '{}');
    if (!res.success) {
      showToast(res.error || 'Failed to save AI settings', 'error');
      return;
    }
    aiChatState.config = res;
    if (keyInput) keyInput.value = '';
    renderAiChatSettings();
    updateAiChatHubBadge();
    updateAiChatHeaderInfo();
    if (document.getElementById('aiChatScreen')?.style.display === 'flex') {
      renderAiChatMessages();
    }
    showToast(`${meta.label} (${model}) settings saved`, 'success');
  } catch (_) {
    showToast('Failed to save AI settings', 'error');
  }
}

async function testAiChatSettingsKey() {
  const provider = aiChatState.config.activeProvider || 'gemini';
  const meta = getAiProviderMeta(provider);
  const keyInput = document.getElementById('cfgAiApiKeyInput');
  const candidateKey = (keyInput ? keyInput.value : '').trim();
  const btn = document.getElementById('btnTestAiChatKey');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Testing...';
  }
  const res = await callAiChatAsync('testKeyAsync', provider, candidateKey);
  if (btn) {
    btn.disabled = false;
    btn.textContent = 'Test Key';
  }
  if (res && res.success) {
    showToast(res.message || `${meta.label} API key is valid`, 'success');
  } else {
    showToast((res && res.error) || `${meta.label} key check failed`, 'error');
  }
}

function clearAiChatSettingsKey() {
  const provider = aiChatState.config.activeProvider || 'gemini';
  const meta = getAiProviderMeta(provider);
  showConfirmModal({
    title: 'Remove AI API Key',
    message: `Remove your saved ${meta.keyLabel} from this device?`,
    confirmText: 'Remove Key',
    danger: true,
    onConfirm: () => {
      if (!window.AndroidAiChat || typeof window.AndroidAiChat.clearApiKey !== 'function') return;
      try {
        const res = JSON.parse(window.AndroidAiChat.clearApiKey(provider) || '{}');
        if (res && res.success) {
          aiChatState.config = res;
        }
      } catch (_) {}
      const keyInput = document.getElementById('cfgAiApiKeyInput');
      if (keyInput) keyInput.value = '';
      renderAiChatSettings();
      updateAiChatHubBadge();
      updateAiChatHeaderInfo();
      showToast(`Removed ${meta.label} API key`, 'info');
    }
  });
}

function saveLocalAiStore(store) {
  try {
    const payload = serializeAiStoreForStorage(store);
    localStorage.setItem(AI_CHAT_LOCAL_STORAGE_KEY, JSON.stringify(payload));
  } catch (_) {}
}

function hydrateLocalAiStore(store) {
  try {
    const raw = localStorage.getItem(AI_CHAT_LOCAL_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    applyParsedAiHistoryToStore(store, parsed);
  } catch (_) {}
}

function serializeAiStoreForStorage(store) {
  recalculateAiUserStoreTotals(store);
  const convs = (store.conversations || []).slice(-AI_CHAT_MAX_STORED_CONVS).map(c => {
    const trimmedMsgs = (c.messages || []).slice(-AI_CHAT_MAX_STORED_MSGS).map(m => {
      const copy = {
        role: m.role,
        content: String(m.content || ''),
        ts: m.ts || Date.now()
      };
      if (m.isError) copy.isError = true;
      if (m.mode) copy.mode = m.mode;
      if (m.providerLabel) copy.providerLabel = m.providerLabel;
      if (m.model) copy.model = m.model;
      if (Array.isArray(m.followUps) && m.followUps.length) copy.followUps = m.followUps.slice(0, 3);
      if (m.usage) copy.usage = m.usage;
      if (Array.isArray(m.executedCommands) && m.executedCommands.length) {
        copy.executedCommands = m.executedCommands.slice(0, 10).map(ec => ({
          command: ec.command || '',
          exitCode: Number.isFinite(Number(ec.exitCode)) ? Number(ec.exitCode) : 0,
          success: !!ec.success,
          durationMs: Number(ec.durationMs || 0),
          stdout: String(ec.stdout || '').slice(0, 1500),
          stderr: String(ec.stderr || '').slice(0, 1500),
          error: ec.error ? String(ec.error).slice(0, 500) : ''
        }));
      }
      return copy;
    });
    return {
      id: c.id,
      title: c.title || 'New Chat',
      createdAt: c.createdAt || Date.now(),
      updatedAt: c.updatedAt || Date.now(),
      totalInputTokens: Number(c.totalInputTokens || 0),
      totalOutputTokens: Number(c.totalOutputTokens || 0),
      totalTokens: Number(c.totalTokens || 0),
      totalCostUsd: Number(c.totalCostUsd || 0),
      messages: trimmedMsgs
    };
  });

  return {
    version: 1,
    username: store.username,
    serverHost: (appState.isConnected && appState.activeServer) ? (appState.activeServer.host || '') : 'local',
    serverName: (appState.isConnected && appState.activeServer) ? (appState.activeServer.name || appState.activeServer.host || '') : 'Local',
    updatedAt: Date.now(),
    activeConversationId: store.activeConversationId,
    archivedTotals: store.archivedTotals || { totalChats: 0, totalInputTokens: 0, totalOutputTokens: 0, totalTokens: 0, totalCostUsd: 0 },
    totals: store.totals,
    conversations: convs
  };
}

function applyParsedAiHistoryToStore(store, parsed) {
  if (!parsed || typeof parsed !== 'object') return false;
  if (parsed.archivedTotals && typeof parsed.archivedTotals === 'object') {
    store.archivedTotals = {
      totalChats: Number(parsed.archivedTotals.totalChats || 0),
      totalInputTokens: Number(parsed.archivedTotals.totalInputTokens || 0),
      totalOutputTokens: Number(parsed.archivedTotals.totalOutputTokens || 0),
      totalTokens: Number(parsed.archivedTotals.totalTokens || 0),
      totalCostUsd: Number(parsed.archivedTotals.totalCostUsd || 0)
    };
  }
  if (Array.isArray(parsed.conversations) && parsed.conversations.length > 0) {
    store.conversations = parsed.conversations.map(c => {
      const conv = {
        id: c.id || `conv_${Date.now()}`,
        title: c.title || 'Saved Chat',
        createdAt: Number(c.createdAt || Date.now()),
        updatedAt: Number(c.updatedAt || Date.now()),
        totalInputTokens: Number(c.totalInputTokens || 0),
        totalOutputTokens: Number(c.totalOutputTokens || 0),
        totalTokens: Number(c.totalTokens || 0),
        totalCostUsd: Number(c.totalCostUsd || 0),
        messages: Array.isArray(c.messages) ? c.messages : []
      };
      return recalculateAiConversationTotals(conv);
    });
    if (parsed.activeConversationId && store.conversations.some(c => c.id === parsed.activeConversationId)) {
      store.activeConversationId = parsed.activeConversationId;
    } else {
      store.activeConversationId = store.conversations[store.conversations.length - 1].id;
    }
  }
  recalculateAiUserStoreTotals(store);
  return true;
}

function makeSafeAiHeredocMarker(content, prefix = '__SRVCTL_AI_EOF_') {
  let marker = `${prefix}${Date.now()}_${Math.random().toString(36).slice(2, 8)}__`;
  const text = String(content || '');
  while (text.includes(marker)) {
    marker += '_X';
  }
  return marker;
}

function buildAiTurnLogBlock(store, conv, userText, assistantMsg) {
  const tsIso = new Date(assistantMsg.ts || Date.now()).toISOString();
  const srvHost = (appState.isConnected && appState.activeServer) ? (appState.activeServer.host || 'unknown') : 'local';
  const u = assistantMsg.usage || {};
  const modeStr = assistantMsg.mode === 'executable' ? 'executable' : 'read_only';
  const exactTag = u.estimated ? 'estimated' : 'exact';
  const lines = [
    '========================================================================',
    `[${tsIso}] USER=${store.username} HOST=${srvHost} CONV=${conv.id}`,
    `PROVIDER=${assistantMsg.providerLabel || ''} MODEL=${assistantMsg.model || ''} MODE=${modeStr}`,
    `TOKENS: input=${Number(u.inputTokens || 0)} output=${Number(u.outputTokens || 0)} total=${Number(u.totalTokens || 0)} (${exactTag})`,
    `COST: chat=${formatAiCostUsd(u.approxCostUsd || 0)} | conv_total=${formatAiCostUsd(conv.totalCostUsd || 0)} | user_total=${formatAiCostUsd(store.totals.totalCostUsd || 0)}`,
    'PROMPT:',
    String(userText || '').trim()
  ];
  const cmds = Array.isArray(assistantMsg.executedCommands) ? assistantMsg.executedCommands : [];
  if (cmds.length > 0) {
    lines.push(`COMMANDS_EXECUTED (${cmds.length}):`);
    cmds.forEach(c => {
      lines.push(`$ ${c.command || ''}  [exit=${c.exitCode}, ${c.durationMs || 0}ms]`);
      const out = [c.stdout, c.stderr, c.error].filter(Boolean).join('\n').trim();
      if (out) {
        lines.push(out.slice(0, 1200));
      }
    });
  }
  lines.push('REPLY:');
  lines.push(String(assistantMsg.content || '').trim());
  lines.push('========================================================================');
  return lines.join('\n');
}

async function loadAiChatHistoryFromServer(options = {}) {
  if (!appState.isConnected || !appState.activeServer) return false;
  const store = getActiveAiUserStore();
  if (store.loadedFromServer && !options.force) return true;

  const paths = getActiveAiUserLogPaths(store.username);
  store.syncStatus = 'syncing';
  updateAiChatStatsBar();

  try {
    const cmd = `if [ -f ${paths.historyPath} ]; then cat ${paths.historyPath}; fi`;
    const res = await runSSHCommand(cmd, { skipSudo: true });
    if (res && res.exitCode === 0) {
      const raw = String(res.stdout || '').trim();
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          // Preserve any messages typed before history finished loading if store was empty
          const currentConv = getActiveAiConversationObj();
          const hadLocalMsgs = store.conversations.length === 1 && currentConv.messages.length === 0;
          if (hadLocalMsgs || options.force) {
            applyParsedAiHistoryToStore(store, parsed);
          }
        } catch (_) {}
      }
      store.loadedFromServer = true;
      store.syncStatus = 'synced';
      store.syncError = '';
      if (document.getElementById('aiChatScreen')?.style.display === 'flex') {
        renderAiChatMessages();
      }
      updateAiChatStatsBar();
      return true;
    }
    store.syncStatus = 'error';
    store.syncError = (res && (res.stderr || res.error)) || 'Unable to read server chat log';
  } catch (e) {
    store.syncStatus = 'error';
    store.syncError = e.message || String(e);
  }
  updateAiChatStatsBar();
  return false;
}

async function saveAiChatToServer(store, turnLogBlock = null) {
  if (!store) return;
  recalculateAiUserStoreTotals(store);

  if (!appState.isConnected || !appState.activeServer) {
    store.syncStatus = 'local';
    saveLocalAiStore(store);
    updateAiChatStatsBar();
    return;
  }

  const paths = getActiveAiUserLogPaths(store.username);
  const payloadJson = JSON.stringify(serializeAiStoreForStorage(store), null, 2);
  const histMarker = makeSafeAiHeredocMarker(payloadJson, '__SRVCTL_HIST_EOF_');

  let cmd = `mkdir -p ${paths.dir} && cat << '${histMarker}' > ${paths.historyPath}.tmp\n${payloadJson}\n${histMarker}\nmv ${paths.historyPath}.tmp ${paths.historyPath}`;
  if (turnLogBlock) {
    const logMarker = makeSafeAiHeredocMarker(turnLogBlock, '__SRVCTL_LOG_EOF_');
    cmd += ` && cat << '${logMarker}' >> ${paths.logPath}\n${turnLogBlock}\n${logMarker}`;
  }

  aiChatState.isSyncingLogs = true;
  store.syncStatus = 'syncing';
  updateAiChatStatsBar();

  try {
    const res = await runSSHCommand(cmd, { skipSudo: true });
    if (res && res.exitCode === 0) {
      store.loadedFromServer = true;
      store.syncStatus = 'synced';
      store.syncError = '';
    } else {
      store.syncStatus = 'error';
      store.syncError = (res && (res.stderr || res.error)) || `SSH exit ${res ? res.exitCode : 1}`;
    }
  } catch (e) {
    store.syncStatus = 'error';
    store.syncError = e.message || String(e);
  } finally {
    aiChatState.isSyncingLogs = false;
    updateAiChatStatsBar();
  }
}

function estimateCurrentAiContextTokens() {
  const conv = getActiveAiConversation();
  const draft = (document.getElementById('aiChatInput')?.value || '').trim();
  const isExec = getActiveAiMode() === 'executable';
  let tokens = 480; // base system prompt instructions
  if (appState.isConnected && appState.activeServer) {
    tokens += estimateAiTokensLocal(buildAiServerContext());
  } else {
    tokens += 40;
  }
  if (isExec) {
    tokens += 120; // tool schema overhead
  }
  conv.filter(m => !m.isError).slice(-20).forEach(m => {
    tokens += estimateAiTokensLocal(m.content) + 4;
  });
  if (draft) {
    tokens += estimateAiTokensLocal(draft) + 4;
  }
  return tokens;
}

function updateAiChatStatsBar() {
  const store = getActiveAiUserStore();
  const conv = getActiveAiConversationObj();
  recalculateAiUserStoreTotals(store);

  const ctxTokens = estimateCurrentAiContextTokens();
  const ctxEl = document.getElementById('aiChatCtxTokensPill');
  const convEl = document.getElementById('aiChatConvCostPill');
  const totalEl = document.getElementById('aiChatUserTotalCostPill');
  const logEl = document.getElementById('aiChatLogSyncPill');

  if (ctxEl) {
    ctxEl.textContent = `Ctx: ~${formatAiCompactTokens(ctxTokens)} tok`;
  }
  if (convEl) {
    const cTok = formatAiCompactTokens(conv.totalTokens || 0);
    convEl.textContent = `Conv: ${formatAiCostUsd(conv.totalCostUsd || 0)} (${cTok})`;
  }
  if (totalEl) {
    totalEl.textContent = `User Total: ${formatAiCostUsd(store.totals.totalCostUsd || 0)}`;
  }
  if (logEl) {
    logEl.classList.remove('is-synced', 'is-error');
    if (!appState.isConnected) {
      logEl.textContent = 'Log: local';
    } else if (store.syncStatus === 'syncing') {
      logEl.textContent = `Log: syncing (${store.username})...`;
    } else if (store.syncStatus === 'error') {
      logEl.textContent = `Log: error`;
      logEl.classList.add('is-error');
    } else if (store.syncStatus === 'synced') {
      logEl.textContent = `Log: ${store.username}`;
      logEl.classList.add('is-synced');
    } else {
      logEl.textContent = `Log: ${store.username}`;
    }
  }
}

function updateAiChatHeaderInfo() {
  const cfg = aiChatState.config || {};
  const meta = getAiProviderMeta(cfg.activeProvider);
  const subEl = document.getElementById('aiChatSubtitle');
  const ctxEl = document.getElementById('aiChatContextChip');

  const srvName = (appState.isConnected && appState.activeServer)
    ? (appState.activeServer.name || appState.activeServer.host)
    : 'No server connected';
  const userStr = appState.isConnected ? ` · ${getActiveAiChatUsername()}` : '';
  if (subEl) {
    subEl.textContent = `${meta.label} · ${cfg.activeModel || meta.models[0].id}${userStr}`;
  }
  if (ctxEl) {
    if (appState.isConnected && appState.activeServer) {
      const m = appState.serverMetrics || {};
      const cpuStr = Number.isFinite(Number(m.cpu)) ? `${Number(m.cpu).toFixed(0)}% CPU` : '';
      const ramStr = Number.isFinite(Number(m.ram)) ? `${Number(m.ram).toFixed(0)}% RAM` : '';
      const parts = [srvName, cpuStr, ramStr].filter(Boolean);
      ctxEl.textContent = `Context: ${parts.join(' · ')}`;
    } else {
      ctxEl.textContent = 'No server connected · Local Q&A';
    }
  }
  updateAiChatModeUI();
  updateAiChatStatsBar();
}

function openAiChatScreen() {
  const screen = document.getElementById('aiChatScreen');
  if (!screen) return;
  loadAiChatConfig();
  updateAiChatHeaderInfo();
  screen.classList.remove('closing');
  screen.style.display = 'flex';
  const msgContainer = document.getElementById('aiChatMessages');
  if (msgContainer) {
    delete msgContainer.dataset.convId;
    delete msgContainer.dataset.msgCount;
  }
  renderAiChatQuickChips();
  renderAiChatMessages();

  if (appState.isConnected) {
    loadAiChatHistoryFromServer();
    const isDashStale = !appState.lastDashboardFetch || (Date.now() - appState.lastDashboardFetch > 10000);
    if (isDashStale || !appState.processesLoaded || !appState.tunnelsLoaded || (appState.nginx && !appState.nginx.loaded)) {
      refreshAiServerSnapshot({ silent: true });
    }
  }

  setTimeout(() => {
    const input = document.getElementById('aiChatInput');
    if (input && aiChatState.config.hasActiveKey) {
      input.focus();
    }
  }, 160);
}

function closeAiChatScreen() {
  const screen = document.getElementById('aiChatScreen');
  if (!screen || screen.style.display === 'none') return;
  screen.classList.add('closing');
  setTimeout(() => {
    screen.style.display = 'none';
    screen.classList.remove('closing');
  }, 180);
}

function openAiSettingsFromChat() {
  closeAiChatScreen();
  switchTab('more');
  openMoreFeature('settings');
  setTimeout(() => {
    const card = document.getElementById('aiChatbotSettingsCard');
    if (card && typeof card.scrollIntoView === 'function') {
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, 120);
}

async function refreshAiServerSnapshot(options = {}) {
  if (!appState.isConnected) {
    if (!options.silent) showToast('Connect to a server first to refresh live context', 'warning');
    return;
  }
  if (aiChatState.isRefreshingContext) return;
  aiChatState.isRefreshingContext = true;
  const btn = document.getElementById('btnAiRefreshContext');
  if (btn) btn.classList.add('is-spinning');
  try {
    const tasks = [loadRealServerData()];
    if (!appState.processesLoaded || !options.silent) {
      tasks.push(refreshProcessesTab({ silent: true }));
    }
    if (appState.nginx && (!appState.nginx.loaded || !options.silent)) {
      tasks.push(fetchLiveNginx());
    }
    if (!appState.tunnelsLoaded || !options.silent) {
      tasks.push(fetchLiveTunnelsAndPorts());
    }
    await Promise.allSettled(tasks);
    updateAiChatHeaderInfo();
    renderAiChatQuickChips();
    if (!options.silent) {
      showToast('Server snapshot refreshed', 'success');
    }
  } finally {
    aiChatState.isRefreshingContext = false;
    if (btn) btn.classList.remove('is-spinning');
  }
}

function scrubAiLogLine(line) {
  return String(line || '')
    .replace(/\b([A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASS|AUTH|CREDENTIAL)[A-Z0-9_]*)\s*[:=]\s*\S+/gi, '$1=***')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1***')
    .slice(0, 180);
}

function collectAiProblemSignals() {
  const signals = [];
  if (!appState.isConnected || !appState.activeServer) return signals;
  const m = appState.serverMetrics || {};
  const cpu = Number(m.cpu || 0);
  const ram = Number(m.ram || 0);
  const disk = Number(m.disk || 0);
  if (cpu >= 80) signals.push(`High CPU usage (${cpu.toFixed(1)}%, load ${m.loadAvg || '—'})`);
  if (ram >= 80) signals.push(`High RAM usage (${ram.toFixed(1)}%, ${m.ramUsed || '0'}/${m.ramTotal || '0'})`);
  if (disk >= 85) signals.push(`High Disk usage (${disk.toFixed(1)}%, ${m.diskUsed || '0'}/${m.diskTotal || '0'})`);

  if (appState.pm2Status === 'error' && appState.pm2Error) {
    signals.push(`PM2 error: ${appState.pm2Error}`);
  }
  if (Array.isArray(appState.pm2)) {
    appState.pm2.forEach(p => {
      if (p.status && p.status !== 'online') {
        signals.push(`PM2 app "${p.name}" is ${p.status} (${p.restarts || 0} restarts)`);
      } else if ((p.restarts || 0) >= 3) {
        signals.push(`PM2 app "${p.name}" has ${p.restarts} restarts`);
      }
    });
  }
  if (Array.isArray(appState.dockerContainers)) {
    appState.dockerContainers.forEach(c => {
      if (c.state && c.state !== 'running') {
        signals.push(`Docker container "${c.name}" is ${c.state} (${c.status || '—'})`);
      }
    });
  }
  if (appState.nginx && appState.nginx.loaded && appState.nginx.installed) {
    if (!appState.nginx.active) {
      signals.push('Nginx service is installed but NOT active');
    }
    if (appState.nginx.error) {
      signals.push(`Nginx error: ${appState.nginx.error}`);
    }
  }
  if (typeof logViewerState !== 'undefined' && Array.isArray(logViewerState.entries) && logViewerState.entries.length > 0) {
    const errCount = logViewerState.entries.filter(e => e.level === 'error').length;
    if (errCount > 0) {
      signals.push(`Recently viewed log (${logViewerState.title || logViewerState.mode}) has ${errCount} error line(s)`);
    }
  }
  return signals;
}

/**
 * Builds a strictly read-only, secret-free server telemetry summary for AI Q&A.
 * Never includes SSH passwords, private keys, tokens, AI keys, or PM2 envVars.
 */
function buildAiServerContext() {
  if (!appState.isConnected || !appState.activeServer) {
    return 'Connection Status: Disconnected (no active SSH server connected).';
  }
  const srv = appState.activeServer;
  const m = appState.serverMetrics || {};
  const lines = [];

  const screenFocus = appState.currentTab === 'more' && appState.moreFeature
    ? `more -> ${appState.moreFeature}`
    : (appState.currentTab || 'dashboard');
  lines.push(`Current App Focus: ${screenFocus}`);
  if (typeof _fileEditorState !== 'undefined' && _fileEditorState.isOpen && _fileEditorState.filePath) {
    lines.push(`Open File Path (content hidden): ${_fileEditorState.filePath}`);
  }

  const signals = collectAiProblemSignals();
  if (signals.length > 0) {
    lines.push('Detected Current Problem Signals / Warnings:');
    signals.slice(0, 12).forEach(s => lines.push(`- ${s}`));
  } else {
    lines.push('Detected Current Problem Signals / Warnings: None detected in current metrics/process state.');
  }

  lines.push(`Server Label: ${srv.name || srv.host || 'Server'}`);
  lines.push(`Host / Port / User: ${srv.host || 'unknown'}:${srv.port || 22} (user: ${srv.user || 'unknown'})`);
  lines.push(`Hostname: ${m.hostname || '—'}`);
  lines.push(`Operating System: ${m.os || '—'}`);
  lines.push(`Uptime: ${m.uptime || '—'}`);
  lines.push(`Load Average: ${m.loadAvg || '—'}`);
  lines.push(`CPU: ${Number(m.cpu || 0).toFixed(1)}% across ${m.cpuCores || 1} core(s)`);
  lines.push(`RAM: ${Number(m.ram || 0).toFixed(1)}% (${m.ramUsed || '0'} / ${m.ramTotal || '0'})`);
  lines.push(`Disk (/): ${Number(m.disk || 0).toFixed(1)}% (${m.diskUsed || '0'} / ${m.diskTotal || '0'})`);

  if (appState.processesLoaded) {
    if (appState.pm2Status === 'not_found') {
      lines.push('PM2: Not installed on this server.');
    } else if (appState.pm2Status === 'error') {
      lines.push(`PM2: Error loading processes (${appState.pm2Error || 'unknown error'}).`);
    } else if (Array.isArray(appState.pm2) && appState.pm2.length > 0) {
      lines.push(`PM2 Processes (${appState.pm2.length} total, log cache ${appState.pm2JunkSize || 'N/A'}):`);
      appState.pm2.slice(0, 25).forEach(p => {
        lines.push(`- [${p.id}] ${p.name}: status=${p.status}, cpu=${p.cpu}%, mem=${p.memory}MB, restarts=${p.restarts}, uptime=${p.uptime}, mode=${p.execMode}x${p.instances}, cwd=${p.cwd || '—'}`);
      });
    } else {
      lines.push('PM2: No PM2 processes reported.');
    }

    if (Array.isArray(appState.dockerContainers) && appState.dockerContainers.length > 0) {
      lines.push(`Docker Containers (${appState.dockerContainers.length}):`);
      appState.dockerContainers.slice(0, 25).forEach(c => {
        const ports = Array.isArray(c.ports) && c.ports.length ? c.ports.join(', ') : 'none';
        lines.push(`- ${c.name} (${c.image}): state=${c.state}, status=${c.status}, ports=${ports}`);
      });
    }
    if (Array.isArray(appState.dockerImages) && appState.dockerImages.length > 0) {
      lines.push(`Docker Images (${appState.dockerImages.length}): ${appState.dockerImages.slice(0, 15).map(i => `${i.repo}:${i.tag} (${i.size})`).join(', ')}`);
    }
  } else {
    lines.push('Processes & Docker: Not loaded yet in current session.');
  }

  if (appState.nginx && appState.nginx.loaded) {
    if (!appState.nginx.installed) {
      lines.push('Nginx: Not installed.');
    } else {
      const siteCount = (appState.nginx.sites || []).length;
      lines.push(`Nginx: active=${appState.nginx.active}, version=${appState.nginx.version || 'unknown'}, sites=${siteCount}`);
      (appState.nginx.sites || []).slice(0, 20).forEach(s => {
        lines.push(`- ${s.name} (${s.enabled ? 'enabled' : 'disabled'}): domain=${s.serverName}, listen=${s.listen}, proxy=${s.proxyPass || '—'}, root=${s.rootDir || '—'}`);
      });
    }
  }

  if (appState.tunnelsLoaded && Array.isArray(appState.tunnelPorts) && appState.tunnelPorts.length > 0) {
    lines.push(`Listening Ports (${appState.tunnelPorts.length}):`);
    appState.tunnelPorts.slice(0, 30).forEach(p => {
      lines.push(`- ${p.proto || 'tcp'} ${p.local || ''} (${p.process || 'unknown'})`);
    });
  }

  if (appState.projectsLoaded && Array.isArray(appState.projects) && appState.projects.length > 0) {
    lines.push(`Git Projects (${appState.projects.length}):`);
    appState.projects.slice(0, 20).forEach(pr => {
      lines.push(`- ${pr.name} at ${pr.path} (branch: ${pr.branch || '—'}${pr.dirty ? ', uncommitted changes' : ''})`);
    });
  }

  if (appState.usersLoaded) {
    if (appState.usersActiveSessions) {
      lines.push(`Active SSH/Login Sessions: ${appState.usersActiveSessions}`);
    }
    if (Array.isArray(appState.users) && appState.users.length > 0) {
      const regularUsers = appState.users.filter(u => !u.isSystem).map(u => `${u.name}${u.isSudo ? '(sudo)' : ''}`);
      lines.push(`OS Users (${appState.users.length} total; interactive: ${regularUsers.slice(0, 15).join(', ') || 'none'})`);
    }
  }

  if (typeof logViewerState !== 'undefined' && Array.isArray(logViewerState.entries) && logViewerState.entries.length > 0) {
    const errWarn = logViewerState.entries.filter(e => e.level === 'error' || e.level === 'warn');
    const sample = (errWarn.length > 0 ? errWarn.slice(-12) : logViewerState.entries.slice(-10))
      .map(e => scrubAiLogLine(e.text || e.body || ''))
      .filter(Boolean);
    if (sample.length > 0) {
      lines.push(`Recent Inspected Log (${logViewerState.title || logViewerState.mode}${logViewerState.sourcePathText ? ` · ${logViewerState.sourcePathText}` : ''}):`);
      sample.forEach(l => lines.push(`  ${l}`));
    }
  }

  return lines.join('\n');
}

function startNewAiChatConversation() {
  const store = getActiveAiUserStore();
  const currentConv = getActiveAiConversationObj();
  if ((currentConv.messages || []).length === 0) {
    showToast('Already in a fresh conversation', 'info');
    return;
  }
  const nextConv = createEmptyAiConversation();
  store.conversations.push(nextConv);
  if (store.conversations.length > AI_CHAT_MAX_STORED_CONVS) {
    const removed = store.conversations.shift();
    if (removed) {
      recalculateAiConversationTotals(removed);
      store.archivedTotals = store.archivedTotals || { totalChats: 0, totalInputTokens: 0, totalOutputTokens: 0, totalTokens: 0, totalCostUsd: 0 };
      store.archivedTotals.totalChats += Number(removed.turnCount || 0);
      store.archivedTotals.totalInputTokens += Number(removed.totalInputTokens || 0);
      store.archivedTotals.totalOutputTokens += Number(removed.totalOutputTokens || 0);
      store.archivedTotals.totalTokens += Number(removed.totalTokens || 0);
      store.archivedTotals.totalCostUsd += Number(removed.totalCostUsd || 0);
    }
  }
  store.activeConversationId = nextConv.id;
  recalculateAiUserStoreTotals(store);
  renderAiChatMessages();
  updateAiChatStatsBar();
  saveAiChatToServer(store);
  showToast('Started new conversation (previous chat kept in server logs)', 'success');
}

function clearAiChatMessages() {
  startNewAiChatConversation();
}

function switchAiConversation(convId) {
  const store = getActiveAiUserStore();
  const target = store.conversations.find(c => c.id === convId);
  if (!target) return;
  store.activeConversationId = target.id;
  closeModal();
  renderAiChatMessages();
  updateAiChatStatsBar();
  if (appState.isConnected) {
    saveAiChatToServer(store);
  } else {
    saveLocalAiStore(store);
  }
}

async function openAiUserServerLogFile(logFilePath, username) {
  if (!appState.isConnected) {
    showToast('Connect to a server first', 'warning');
    return;
  }
  closeModal();
  await openLogViewer({
    mode: 'file',
    title: `AI Chat Log (${username})`,
    subtitle: logFilePath,
    badge: 'AI LOG',
    filePath: logFilePath,
    fileName: 'chat.log'
  });
}

async function discoverServerUserAiLogs() {
  const listEl = document.getElementById('aiServerUserLogsList');
  if (!listEl) return;
  if (!appState.isConnected) {
    listEl.innerHTML = '<div class="mono-sub">Connect to a server to inspect user-wise chat logs stored on the server.</div>';
    return;
  }

  const script = `
    seen=""
    for base in "$HOME/.serverctl/ai-chat-logs" /root/.serverctl/ai-chat-logs /home/*/.serverctl/ai-chat-logs /Users/*/.serverctl/ai-chat-logs; do
      [ -d "$base" ] || continue
      for udir in "$base"/*; do
        [ -d "$udir" ] || continue
        rdir=$(cd "$udir" 2>/dev/null && pwd -P || echo "$udir")
        case "$seen" in *"|$rdir|"*) continue;; esac
        seen="$seen|$rdir|"
        uname=$(basename "$udir")
        lfile="$rdir/chat.log"
        hfile="$rdir/history.json"
        lbytes=0; llines=0
        if [ -f "$lfile" ]; then
          lbytes=$(wc -c < "$lfile" 2>/dev/null | tr -d ' ')
          llines=$(wc -l < "$lfile" 2>/dev/null | tr -d ' ')
        fi
        hmeta=""
        if [ -f "$hfile" ]; then
          hmeta=$(tr -d '\\n\\r' < "$hfile" 2>/dev/null | sed -n 's/.*"totals"[[:space:]]*:[[:space:]]*{\\([^}]*\\)}.*/\\1/p')
        fi
        printf '%s\\t%s\\t%s\\t%s\\t%s\\n' "$uname" "$rdir" "$lbytes" "$llines" "$hmeta"
      done
    done
  `;
  const res = await runSSHCommand(script, { skipSudo: true });
  const target = document.getElementById('aiServerUserLogsList');
  if (!target) return;

  const lines = String((res && res.stdout) || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length === 0) {
    target.innerHTML = '<div class="mono-sub">No saved chat logs found on this server yet. Send a message to create your user log.</div>';
    return;
  }

  target.innerHTML = lines.map(line => {
    const parts = line.split('\t');
    const uname = parts[0] || 'user';
    const rdir = parts[1] || '';
    const lbytes = Number(parts[2] || 0);
    const llines = Number(parts[3] || 0);
    const hmeta = parts[4] || '';
    const chatsM = hmeta.match(/"totalChats"\s*:\s*(\d+)/);
    const tokM = hmeta.match(/"totalTokens"\s*:\s*(\d+)/);
    const costM = hmeta.match(/"totalCostUsd"\s*:\s*([0-9.eE+-]+)/);
    const chatsCount = chatsM ? Number(chatsM[1]) : 0;
    const tokCount = tokM ? Number(tokM[1]) : 0;
    const costVal = costM ? Number(costM[1]) : 0;
    const logFilePath = `${rdir}/chat.log`;
    const sizeText = lbytes >= 1024 ? `${(lbytes / 1024).toFixed(1)} KB` : `${lbytes} B`;

    return `
      <div class="ai-conv-row" style="cursor: default;">
        <div style="min-width: 0; flex: 1;">
          <div class="ai-conv-title">User: ${escapeHtml(uname)} <span class="badge badge-online" style="font-size:9px; padding:1px 6px; margin-left:4px;">${formatAiCostUsd(costVal)}</span></div>
          <div class="ai-conv-meta">${chatsCount} chats · ${formatAiTokenCount(tokCount)} tok · ${llines} log lines (${sizeText})</div>
          <div class="ai-conv-meta" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(logFilePath)}</div>
        </div>
        <button type="button" class="btn btn-sm btn-secondary" onclick="openAiUserServerLogFile(${escapeHtml(JSON.stringify(logFilePath))}, ${escapeHtml(JSON.stringify(uname))})">View Log</button>
      </div>
    `;
  }).join('');
}

function openAiUsageAndLogsModal() {
  const store = getActiveAiUserStore();
  const conv = getActiveAiConversationObj();
  const cfg = aiChatState.config || {};
  const pricing = cfg.activePricing || { inputPer1M: 0.30, outputPer1M: 2.50 };
  recalculateAiUserStoreTotals(store);

  const ctxTok = estimateCurrentAiContextTokens();
  const paths = getActiveAiUserLogPaths(store.username);
  const convsSorted = [...(store.conversations || [])].reverse();

  const convListHtml = convsSorted.map(c => {
    const isActive = c.id === store.activeConversationId;
    const dt = new Date(c.updatedAt || c.createdAt || Date.now()).toLocaleString();
    return `
      <button type="button" class="ai-conv-row ${isActive ? 'is-active' : ''}" onclick="switchAiConversation(${escapeHtml(JSON.stringify(c.id))})">
        <div style="min-width:0; flex:1;">
          <div class="ai-conv-title">${escapeHtml(c.title || 'New Chat')} ${isActive ? '· Active' : ''}</div>
          <div class="ai-conv-meta">${c.turnCount || 0} replies · ${formatAiTokenCount(c.totalTokens || 0)} tok · ${formatAiCostUsd(c.totalCostUsd || 0)} · ${escapeHtml(dt)}</div>
        </div>
      </button>
    `;
  }).join('');

  const syncInfo = appState.isConnected
    ? (store.syncStatus === 'error'
        ? `<span style="color:#fca5a5;">Sync error: ${escapeHtml(store.syncError || 'failed')}</span>`
        : `<span style="color:#34d399;">Saved on server (${escapeHtml(paths.displayLogPath)})</span>`)
    : 'Not connected to a server (stored locally)';

  openModal('AI Tokens, Cost & User Logs', `
    <div class="ai-usage-grid">
      <div class="ai-usage-card">
        <div class="ai-usage-label">Next Turn Context</div>
        <div class="ai-usage-val">~${formatAiTokenCount(ctxTok)} tok</div>
        <div class="ai-usage-sub">In $${Number(pricing.inputPer1M || 0).toFixed(2)} / Out $${Number(pricing.outputPer1M || 0).toFixed(2)} per 1M</div>
      </div>
      <div class="ai-usage-card">
        <div class="ai-usage-label">Current Conv Cost</div>
        <div class="ai-usage-val" style="color:var(--accent-cyan);">${formatAiCostUsd(conv.totalCostUsd || 0)}</div>
        <div class="ai-usage-sub">${formatAiTokenCount(conv.totalInputTokens)} in · ${formatAiTokenCount(conv.totalOutputTokens)} out</div>
      </div>
      <div class="ai-usage-card">
        <div class="ai-usage-label">User Total (${escapeHtml(store.username)})</div>
        <div class="ai-usage-val" style="color:#a78bfa;">${formatAiCostUsd(store.totals.totalCostUsd || 0)}</div>
        <div class="ai-usage-sub">${store.totals.totalChats} chats · ${formatAiTokenCount(store.totals.totalTokens)} tok</div>
      </div>
      <div class="ai-usage-card">
        <div class="ai-usage-label">Active Mode</div>
        <div class="ai-usage-val">${getActiveAiMode() === 'executable' ? 'Executable' : 'Read-Only'}</div>
        <div class="ai-usage-sub">${escapeHtml(cfg.activeModel || '')}</div>
      </div>
    </div>

    <div class="form-group" style="margin-bottom:12px;">
      <label>Server Log Storage</label>
      <div class="mono-sub" style="margin-bottom:8px;">${syncInfo}</div>
      ${appState.isConnected ? `
        <div class="btn-group" style="flex-wrap:wrap;">
          <button type="button" class="btn btn-sm btn-secondary" onclick="openAiUserServerLogFile(${escapeHtml(JSON.stringify(paths.logPath))}, ${escapeHtml(JSON.stringify(store.username))})">View chat.log</button>
          <button type="button" class="btn btn-sm btn-secondary" onclick="loadAiChatHistoryFromServer({ force: true }).then(() => openAiUsageAndLogsModal())">Reload Server History</button>
          <button type="button" class="btn btn-sm btn-primary" onclick="closeModal(); startNewAiChatConversation();">+ New Chat</button>
        </div>
      ` : ''}
    </div>

    <div class="form-group" style="margin-bottom:12px;">
      <label>Conversations (${escapeHtml(store.username)})</label>
      <div class="ai-conv-list">${convListHtml || '<div class="mono-sub">No conversations yet.</div>'}</div>
    </div>

    <div class="form-group" style="margin-bottom:4px;">
      <label>User-Wise Logs Found on Server</label>
      <div id="aiServerUserLogsList" class="ai-conv-list">
        <div class="mono-sub">${appState.isConnected ? 'Scanning server logs...' : 'Connect to a server to scan user-wise logs.'}</div>
      </div>
    </div>
  `);

  if (appState.isConnected) {
    discoverServerUserAiLogs();
  }
}

function autoResizeAiInput(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = Math.min(110, Math.max(40, el.scrollHeight)) + 'px';
}

function handleAiChatKeydown(event) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    handleAiChatSubmit(event);
  }
}

function askAiQuickPrompt(promptText) {
  const input = document.getElementById('aiChatInput');
  if (input) {
    input.value = promptText;
    autoResizeAiInput(input);
  }
  handleAiChatSubmit(new Event('submit'));
}

function copyAiCodeBlock(btnEl) {
  const pre = btnEl?.closest('.ai-code-block')?.querySelector('pre');
  if (!pre) return;
  copyTextToClipboard(pre.textContent || '', ok => {
    showToast(ok ? 'Copied snippet' : 'Copy failed', ok ? 'success' : 'error');
  });
}

function formatAiInlineMarkdown(escapedText) {
  return escapedText
    .replace(/`([^`\n]+)`/g, '<code class="ai-inline-code">$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
}

function formatAiTextSegment(rawSegment) {
  const lines = String(rawSegment || '').split('\n');
  const htmlParts = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      htmlParts.push('</ul>');
      inList = false;
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      continue;
    }
    const bulletMatch = trimmed.match(/^[-*]\s+(.+)$/);
    if (bulletMatch) {
      if (!inList) {
        htmlParts.push('<ul>');
        inList = true;
      }
      htmlParts.push(`<li>${formatAiInlineMarkdown(escapeHtml(bulletMatch[1]))}</li>`);
    } else {
      closeList();
      htmlParts.push(`<p>${formatAiInlineMarkdown(escapeHtml(trimmed))}</p>`);
    }
  }
  closeList();
  return htmlParts.join('');
}

function formatAiMarkdownSafe(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n');
  const fenceRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let html = '';
  let match;

  while ((match = fenceRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      html += formatAiTextSegment(text.slice(lastIndex, match.index));
    }
    const lang = escapeHtml(match[1] || 'text');
    const code = escapeHtml((match[2] || '').replace(/\n$/, ''));
    html += `
      <div class="ai-code-block">
        <div class="ai-code-block-header">
          <span>${lang}</span>
          <button type="button" class="ai-code-copy-btn" onclick="copyAiCodeBlock(this)">Copy</button>
        </div>
        <pre>${code}</pre>
      </div>
    `;
    lastIndex = fenceRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    html += formatAiTextSegment(text.slice(lastIndex));
  }
  return html || `<p>${escapeHtml(text)}</p>`;
}

function renderAiChatQuickChips() {
  const wrap = document.getElementById('aiChatQuickChips');
  if (!wrap) return;

  const chips = [];
  if (appState.isConnected) {
    const m = appState.serverMetrics || {};
    const badPm2 = (appState.pm2 || []).find(p => p.status !== 'online' || (p.restarts || 0) >= 3);
    const badDocker = (appState.dockerContainers || []).find(c => c.state !== 'running');
    const hasLogErrors = typeof logViewerState !== 'undefined' && (logViewerState.entries || []).some(e => e.level === 'error');

    if (badPm2) {
      chips.push({
        label: `Why is ${badPm2.name} ${badPm2.status !== 'online' ? badPm2.status : 'restarting'}?`,
        prompt: `Understand why PM2 app "${badPm2.name}" currently has status=${badPm2.status} and ${badPm2.restarts || 0} restarts. Ask clarifying questions if needed.`
      });
    }
    if (badDocker) {
      chips.push({
        label: `Check container ${badDocker.name}`,
        prompt: `What could explain Docker container "${badDocker.name}" being in state "${badDocker.state}"?`
      });
    }
    if (hasLogErrors) {
      chips.push({
        label: 'Explain recent log errors',
        prompt: 'Analyze the errors in my recently inspected server log and ask any clarifying questions needed.'
      });
    }
    if (Number(m.ram || 0) >= 75) {
      chips.push({
        label: `Why is RAM at ${Number(m.ram).toFixed(0)}%?`,
        prompt: `RAM is currently at ${Number(m.ram).toFixed(1)}% (${m.ramUsed}/${m.ramTotal}). Based on running processes, what is using memory?`
      });
    }
    chips.push({ label: 'Server health', prompt: 'Summarize this server health, CPU, RAM, disk, and any current warnings.' });
    chips.push({ label: 'Running apps', prompt: 'Which processes or containers are running and using resources right now?' });
    chips.push({ label: 'Ports & Nginx', prompt: 'What Nginx sites and listening ports are configured on this server?' });
  } else {
    chips.push({ label: 'How can you help?', prompt: 'What server questions can you answer once I connect to a server?' });
    chips.push({ label: 'Diagnose 502 error', prompt: 'How do I diagnose a 502 Bad Gateway between Nginx and a Node.js PM2 app?' });
  }

  wrap.innerHTML = chips.slice(0, 5).map((c, idx) =>
    `<button type="button" class="term-chip" data-chip-idx="${idx}">${escapeHtml(c.label)}</button>`
  ).join('');
  wrap._chipPrompts = chips.slice(0, 5).map(c => c.prompt);
  wrap.querySelectorAll('button[data-chip-idx]').forEach(btn => {
    btn.addEventListener('click', () => {
      const i = Number(btn.getAttribute('data-chip-idx'));
      const prompt = wrap._chipPrompts && wrap._chipPrompts[i];
      if (prompt) askAiQuickPrompt(prompt);
    });
  });
}

function askAiFollowUpByIndex(msgIdx, qIdx) {
  const conv = getActiveAiConversation();
  const msg = conv[msgIdx];
  if (!msg || !Array.isArray(msg.followUps) || !msg.followUps[qIdx]) return;
  askAiQuickPrompt(msg.followUps[qIdx]);
}

function renderAiChatMessages() {
  const container = document.getElementById('aiChatMessages');
  if (!container) return;

  const cfg = aiChatState.config || {};
  const meta = getAiProviderMeta(cfg.activeProvider);
  const messages = getActiveAiConversation();
  const isExec = getActiveAiMode() === 'executable';
  const username = getActiveAiChatUsername();
  const sendBtn = document.getElementById('btnSendAiChat');
  if (sendBtn) sendBtn.disabled = !!aiChatState.isSending;

  const prevConvId = container.dataset.convId || '';
  const prevMsgCount = parseInt(container.dataset.msgCount || '0', 10) || 0;
  const activeConvObj = typeof getActiveAiConversationObj === 'function' ? getActiveAiConversationObj() : null;
  const curConvId = activeConvObj ? String(activeConvObj.id || '') : '';
  const isSameConv = prevConvId === curConvId && prevConvId !== '';
  const shouldAnimateFrom = isSameConv ? prevMsgCount : Math.max(0, messages.length - 4);

  if (messages.length === 0 && !aiChatState.isSending) {
    container.dataset.convId = curConvId;
    container.dataset.msgCount = '0';
    const setupBanner = !cfg.hasActiveKey
      ? `
        <div class="ai-setup-callout">
          <div class="ai-setup-callout-text">No API key configured for <strong>${escapeHtml(meta.fullLabel)}</strong>. Add your own Gemini, ChatGPT, or Claude API key in Settings to start chatting.</div>
          <button type="button" class="btn btn-sm btn-primary" onclick="openAiSettingsFromChat()">Configure API Key in Settings</button>
        </div>
      `
      : '';

    const modeDesc = isExec
      ? 'Currently in <strong>Executable</strong> mode — AI can run commands directly on this server via SSH. Chat history &amp; cost logs are saved per user on the server.'
      : 'Currently in <strong>Read-Only</strong> mode — zero server command execution. Switch to Executable mode anytime from the top badge to let AI run commands.';

    container.innerHTML = `
      <div class="ai-chat-welcome">
        <div class="ai-welcome-icon">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 2L14.5 9.5L22 12L14.5 14.5L12 22L9.5 14.5L2 12L9.5 9.5L12 2Z"/>
          </svg>
        </div>
        <div class="ai-welcome-title">Ask or Manage Your Server</div>
        <div class="ai-welcome-sub">${modeDesc}</div>
        ${setupBanner}
      </div>
    `;
    updateAiChatStatsBar();
    return;
  }

  let html = messages.map((msg, msgIdx) => {
    const enterCls = (!prefersReducedMotion() && msgIdx >= shouldAnimateFrom) ? ' is-msg-enter' : '';
    if (msg.role === 'user') {
      return `
        <div class="ai-msg-row is-user${enterCls}">
          <div class="ai-msg-meta">You (${escapeHtml(username)})</div>
          <div class="ai-msg-bubble">${escapeHtml(msg.content).replace(/\n/g, '<br>')}</div>
        </div>
      `;
    }
    if (msg.isError) {
      return `
        <div class="ai-msg-row is-assistant is-error${enterCls}">
          <div class="ai-msg-meta">${escapeHtml(msg.providerLabel || meta.label)}</div>
          <div class="ai-msg-bubble">${escapeHtml(msg.content)}</div>
        </div>
      `;
    }
    const modelInfo = msg.model ? ` · ${msg.model}` : '';
    const modeTag = msg.mode === 'executable' ? ' · Executable' : ' · Read-Only';

    const execHtml = (Array.isArray(msg.executedCommands) && msg.executedCommands.length > 0)
      ? `<div class="ai-exec-list">${msg.executedCommands.map(ec => {
          const ok = Number(ec.exitCode) === 0 && ec.success !== false;
          const combinedOut = [ec.stdout, ec.stderr, ec.error].filter(Boolean).join('\n').trim();
          const durText = ec.durationMs ? ` · ${ec.durationMs}ms` : '';
          return `
            <div class="ai-exec-item">
              <div class="ai-exec-head">
                <span class="ai-exec-cmd">$ ${escapeHtml(ec.command || '')}</span>
                <span class="ai-exec-exit ${ok ? 'is-ok' : 'is-fail'}">exit ${Number(ec.exitCode || 0)}${durText}</span>
              </div>
              ${combinedOut ? `<pre class="ai-exec-out">${escapeHtml(combinedOut)}</pre>` : ''}
            </div>
          `;
        }).join('')}</div>`
      : '';

    const u = msg.usage;
    const usageHtml = u
      ? `<div class="ai-msg-usage-bar">
          <span>${formatAiTokenCount(u.inputTokens)} in · ${formatAiTokenCount(u.outputTokens)} out (${formatAiTokenCount(u.totalTokens)} tok${u.estimated ? ' est.' : ''})</span>
          <span class="ai-msg-usage-cost">~${formatAiCostUsd(u.approxCostUsd)}</span>
        </div>`
      : '';

    const isLast = msgIdx === messages.length - 1 && !aiChatState.isSending;
    const followUpsHtml = (isLast && Array.isArray(msg.followUps) && msg.followUps.length > 0)
      ? `<div class="ai-followup-chips">${msg.followUps.map((fq, qIdx) =>
          `<button type="button" class="ai-followup-btn" onclick="askAiFollowUpByIndex(${msgIdx}, ${qIdx})">${escapeHtml(fq)}</button>`
        ).join('')}</div>`
      : '';
    return `
      <div class="ai-msg-row is-assistant${enterCls}">
        <div class="ai-msg-meta">${escapeHtml((msg.providerLabel || meta.label) + modelInfo + modeTag)}</div>
        <div class="ai-msg-bubble">${execHtml}${formatAiMarkdownSafe(msg.content)}</div>
        ${usageHtml}
        ${followUpsHtml}
      </div>
    `;
  }).join('');

  if (aiChatState.isSending) {
    html += `
      <div class="ai-msg-row is-assistant is-msg-enter">
        <div class="ai-msg-meta">${escapeHtml(meta.label)}${isExec ? ' · Running...' : ''}</div>
        <div class="ai-msg-bubble">
          <div class="ai-typing-dots" aria-label="Thinking"><span></span><span></span><span></span></div>
        </div>
      </div>
    `;
  }

  container.innerHTML = html;
  container.dataset.convId = curConvId;
  container.dataset.msgCount = String(messages.length);
  if (isSameConv && !prefersReducedMotion() && typeof container.scrollTo === 'function') {
    container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
  } else {
    container.scrollTop = container.scrollHeight;
  }
  updateAiChatStatsBar();
}

async function handleAiChatSubmit(event) {
  if (event && typeof event.preventDefault === 'function') {
    event.preventDefault();
  }
  if (aiChatState.isSending) return;

  const input = document.getElementById('aiChatInput');
  const question = (input ? input.value : '').trim();
  if (!question) return;

  loadAiChatConfig();
  const cfg = aiChatState.config || {};
  const meta = getAiProviderMeta(cfg.activeProvider);
  if (!cfg.hasActiveKey) {
    showToast(`Add your ${meta.keyLabel} in Settings first`, 'warning');
    renderAiChatMessages();
    return;
  }

  const store = getActiveAiUserStore();
  const convObj = getActiveAiConversationObj();
  const conv = convObj.messages;
  const activeMode = getActiveAiMode();
  const priorHistory = conv
    .filter(m => !m.isError && (m.role === 'user' || m.role === 'assistant'))
    .slice(-20)
    .map(m => ({ role: m.role, content: m.content }));

  if (!convObj.title || convObj.title === 'New Chat') {
    convObj.title = question.length > 44 ? question.slice(0, 44) + '...' : question;
  }
  convObj.updatedAt = Date.now();
  conv.push({ role: 'user', content: question, ts: Date.now() });
  if (conv.length > AI_CHAT_MAX_STORED_MSGS) {
    conv.splice(0, conv.length - AI_CHAT_MAX_STORED_MSGS);
  }

  if (input) {
    input.value = '';
    autoResizeAiInput(input);
  }

  aiChatState.isSending = true;
  renderAiChatMessages();

  if (appState.isConnected && (!appState.lastDashboardFetch || Date.now() - appState.lastDashboardFetch > 8000)) {
    try {
      await loadRealServerData();
      updateAiChatHeaderInfo();
    } catch (_) {}
  }

  const serverContext = buildAiServerContext();
  const bridgeMethod = (window.AndroidAiChat && typeof window.AndroidAiChat.askWithModeAsync === 'function')
    ? 'askWithModeAsync'
    : 'askAsync';
  const res = bridgeMethod === 'askWithModeAsync'
    ? await callAiChatAsync('askWithModeAsync', question, JSON.stringify(priorHistory), serverContext, activeMode)
    : await callAiChatAsync('askAsync', question, JSON.stringify(priorHistory), serverContext);

  aiChatState.isSending = false;

  let turnLogBlock = null;
  if (res && res.success && res.reply) {
    const assistantMsg = {
      role: 'assistant',
      content: res.reply,
      mode: res.mode || activeMode,
      followUps: Array.isArray(res.followUps) ? res.followUps : [],
      executedCommands: Array.isArray(res.executedCommands) ? res.executedCommands : [],
      usage: res.usage || null,
      providerLabel: res.providerLabel || meta.label,
      model: res.model || cfg.activeModel,
      ts: Date.now()
    };
    conv.push(assistantMsg);
    convObj.updatedAt = assistantMsg.ts;
    recalculateAiUserStoreTotals(store);
    turnLogBlock = buildAiTurnLogBlock(store, convObj, question, assistantMsg);

    if (assistantMsg.executedCommands.length > 0 && appState.isConnected) {
      loadRealServerData().then(() => updateAiChatHeaderInfo()).catch(() => {});
    }
  } else {
    conv.push({
      role: 'assistant',
      isError: true,
      content: (res && res.error) || 'Failed to get a response from the AI provider.',
      providerLabel: meta.label,
      ts: Date.now()
    });
  }

  if (conv.length > AI_CHAT_MAX_STORED_MSGS) {
    conv.splice(0, conv.length - AI_CHAT_MAX_STORED_MSGS);
  }
  renderAiChatQuickChips();
  renderAiChatMessages();
  saveAiChatToServer(store, turnLogBlock);
}
