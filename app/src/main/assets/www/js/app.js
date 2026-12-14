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
  lastProcessesFetch: 0
};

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
  loadSavedServers();
  renderColorSwatches();
  renderSavedServersList();
  renderDisconnectedSavedList();

  resetNewServerFormFields();
  switchLoginSegment('saved');
  updateSSHCommandPreview();
  checkPendingExternalBackup();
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
    } else {
      layout.classList.remove('show-form');
    }
  }
}

function openNewConnectionForm() {
  resetNewServerFormFields();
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
  if (passGroup) passGroup.style.display = (type === 'password') ? 'block' : 'none';
  if (keyGroup) keyGroup.style.display = (type === 'key') ? 'block' : 'none';

  updateSSHCommandPreview();
}

function toggleOpsAuthFields() {
  const type = document.getElementById('opsAuthType')?.value || 'password';
  setOpsAuthMethod(type);
}

function toggleSudoPasswordInput() {
  const isSudo = document.getElementById('opsSudoToggle')?.checked;
  const passGroup = document.getElementById('opsSudoPassGroup');
  if (passGroup) passGroup.style.display = isSudo ? 'block' : 'none';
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
  if (fileName) {
    if (nameEl) nameEl.innerText = fileName;
    if (clearBtn) clearBtn.style.display = 'inline-block';
  } else {
    if (nameEl) nameEl.innerText = 'Select or drop a .pem private key file…';
    if (clearBtn) clearBtn.style.display = 'none';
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
  copyTextToClipboard(previewEl.innerText, (ok) => {
    const status = document.getElementById('copyPreviewStatus');
    if (status) {
      status.innerText = ok ? '✓ Copied' : 'Failed';
      setTimeout(() => { status.innerText = ''; }, 2000);
    }
  });
}

// Saved Servers Rendering & Management
function filterSavedServers(query) {
  renderSavedServersList(query);
}

function renderSavedServersList(filter = '') {
  const container = document.getElementById('savedServersContainer');
  const countEl = document.getElementById('savedServersCount');
  const searchBox = document.getElementById('savedSearchBox');
  const allServers = appState.savedServers || [];
  if (countEl) countEl.innerText = allServers.length;
  if (searchBox) searchBox.style.display = allServers.length > 0 ? 'flex' : 'none';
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
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="2" y="2" width="20" height="8" rx="2" ry="2"></rect>
            <rect x="2" y="14" width="20" height="8" rx="2" ry="2"></rect>
            <line x1="6" y1="6" x2="6.01" y2="6"></line>
            <line x1="6" y1="18" x2="6.01" y2="18"></line>
          </svg>
        </div>
        <div class="saved-empty-title">${filter ? 'No matching servers' : 'No saved servers yet'}</div>
        <div class="saved-empty-desc">${filter ? 'Try a different filter keyword.' : 'Tap + New Connection or import a Mac ServerCTL .vault backup.'}</div>
        ${filter ? '' : `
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
  list.forEach(s => {
    const isActive = appState.isConnected && appState.activeServer && appState.activeServer.id === s.id;
    const isConnecting = window._connecting && window._connectingServerId === s.id;
    const sc = getColorObj(s.color);
    const accentColor = sc.id !== 'slate' ? sc.hex : 'var(--accent-cyan)';

    // Auth icon
    let iconSvg = '';
    if (s.useSudo) {
      iconSvg = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm-1 6h2v2h-2V7zm0 4h2v6h-2v-6z"/></svg>`;
    } else if (s.authType === 'key') {
      iconSvg = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 14c-2.76 0-5-2.24-5-5s2.24-5 5-5c2.42 0 4.44 1.72 4.9 4h6.1v2h2v2h2v2h-2.1v2h-2v-2h-3v-2H11.9c-.46 2.28-2.48 4-4.9 4zm0-8C5.34 6 4 7.34 4 9s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/></svg>`;
    } else {
      iconSvg = `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="2" y="3" width="20" height="7" rx="1.5"/><rect x="2" y="14" width="20" height="7" rx="1.5"/><circle cx="6" cy="6.5" r="1.5" fill="#090d16"/><circle cx="6" cy="17.5" r="1.5" fill="#090d16"/></svg>`;
    }

    const envBadgeHtml = sc.tag ? `
      <span class="server-badge-env" style="background: ${sc.hex}25; color: ${sc.hex}; border: 1px solid ${sc.hex}44;">
        ${sc.tag}
      </span>
    ` : '';

    const statusHtml = isConnecting
      ? `<span class="saved-connecting-pill"><span class="spinner" style="width:12px;height:12px;"></span>Connecting...</span>`
      : (isActive ? `<span class="saved-active-pill">Connected</span>` : '');

    html += `
      <div class="saved-server-item ${isActive ? 'active' : ''} ${isConnecting ? 'connecting' : ''}" style="border-left: 3px solid ${sc.hex};" onclick="connectSavedServer('${s.id}')">
        <div class="saved-server-main">
          <div class="saved-server-icon-badge" style="color: ${accentColor};">
            ${iconSvg}
          </div>
          <div class="saved-server-details">
            <div class="saved-server-title-row">
              <span class="item-server-name">${escapeHtml(s.name || s.host)}</span>
              ${envBadgeHtml}
            </div>
          </div>
        </div>
        <div class="saved-server-actions" onclick="event.stopPropagation()">
          ${statusHtml}
          <button type="button" class="btn-delete-server" onclick="deleteSavedServer('${s.id}')" title="Remove server">&times;</button>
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
      return await callNativeSSHAsync('execCommand', [finalCmd]);
    } catch (e) {
      return { success: false, stdout: '', stderr: e.message || String(e), exitCode: 1 };
    }
  }
  return { success: false, stdout: '', stderr: 'AndroidSSH bridge not available', exitCode: 1 };
}

async function runPM2Command(subCmd) {
  const fullCmd = `${buildRemotePathSetup('pm2')}if ! command -v pm2 >/dev/null 2>&1; then echo "__PM2_NOT_FOUND__"; exit 127; fi; ${subCmd}`;
  const sudoEnabled = !!(appState.activeServer && appState.activeServer.useSudo && appState.activeServer.user !== 'root');

  if (!sudoEnabled) {
    return await runSSHCommand(fullCmd);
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

  if (!userNotFound && !userEmptyJlist) {
    appState.pm2UseSudo = false;
    return userRes;
  }

  const sudoRes = await runSSHCommand(fullCmd, { skipSudo: false });
  const sudoOut = (sudoRes.stdout || '') + '\n' + (sudoRes.stderr || '');
  const sudoNotFound = sudoOut.includes('__PM2_NOT_FOUND__') || sudoRes.exitCode === 127;
  const sudoArr = extractJsonArray(sudoRes.stdout || '');

  if (!sudoNotFound && ((sudoArr && sudoArr.length > 0) || userNotFound)) {
    appState.pm2UseSudo = true;
    return sudoRes;
  }

  appState.pm2UseSudo = false;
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
    let existing = appState.savedServers.find(s => s.host === host && s.user === user && (s.port || 22) === port);
    if (!existing) {
      appState.savedServers.unshift(profile);
    } else {
      existing.name = profile.name;
      existing.port = port;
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

  updateConnectedUIState(serverProfile);
  closeLoginScreen();
  showToast(`Connected to ${serverProfile.name || serverProfile.host}`);

  await loadRealServerData();
  startPolling();
}

function updateConnectedUIState(serverProfile) {
  const connected = !!serverProfile;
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
}

function disconnectCurrentServer() {
  stopPolling();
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
    const lines = (sections.SYS || []).map(l => l.trim()).filter(Boolean);

    const osType = lines[0] || 'Linux';
    const hostname = lines[1] || (appState.activeServer ? appState.activeServer.host : 'Server');
    let osName = lines[2] || osType;
    const prettyOsLine = lines.find(l => l.startsWith('PRETTY_NAME='));
    if (prettyOsLine) {
      osName = prettyOsLine.split('=')[1].replace(/"/g, '');
    } else if (osType === 'Darwin' && lines[3] && !lines[3].includes('load average')) {
      osName = `${lines[3]} (${lines[2] || 'Darwin'})`;
    }

    let uptimeStr = 'Up';
    let loadAvgStr = '0.00';
    const uptimeLine = lines.find(l => l.includes('load average') || l.includes('load averages') || l.includes(' up '));
    if (uptimeLine) {
      const loadMatch = uptimeLine.match(/load averages?:\s*(.+)$/i);
      if (loadMatch) {
        loadAvgStr = loadMatch[1].trim().split(/[\s,]+/)[0] || '0.00';
        uptimeStr = uptimeLine.slice(0, loadMatch.index).replace(/,\s*$/, '').trim();
      } else {
        uptimeStr = uptimeLine;
      }
      uptimeStr = uptimeStr.replace(/^\d{1,2}:\d{2}(?::\d{2})?\s+/, '').replace(/,\s*\d+\s+users?$/i, '').trim() || 'Up';
    }

    const lastLine = lines[lines.length - 1] || '';
    const cpuCores = /^\d+$/.test(lastLine) ? Math.max(1, parseInt(lastLine, 10)) : 1;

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
    let ramUsedVal = 0, ramTotalVal = 0, ramAvailVal = 0, ramPct = 0, cpuPct = 0;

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

    appState.serverMetrics = {
      hostname,
      os: osName,
      ip: appState.activeServer ? appState.activeServer.host : '127.0.0.1',
      uptime: uptimeStr,
      cpu: cpuPct,
      cpuCores,
      ram: ramPct,
      ramUsed: formatCompactBytes(ramUsedVal),
      ramTotal: formatCompactBytes(ramTotalVal),
      disk: diskPct,
      diskUsed: formatCompactBytes(diskUsedVal),
      diskTotal: formatCompactBytes(diskTotalVal),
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

  setText('cpuVal', `${m.cpu.toFixed(1)}%`);
  setWidth('cpuBar', m.cpu);
  setLevelClass('cpuVal', m.cpu);
  setText('cpuCores', `${m.cpuCores || 1}c · ${m.loadAvg || '0.00'}`);

  setText('ramVal', `${m.ram.toFixed(1)}%`);
  setWidth('ramBar', m.ram);
  setLevelClass('ramVal', m.ram);
  setText('ramSub', `${m.ramUsed} / ${m.ramTotal}`);

  setText('diskVal', `${m.disk.toFixed(1)}%`);
  setWidth('diskBar', m.disk);
  setLevelClass('diskVal', m.disk);
  setText('diskSub', `${m.diskUsed} / ${m.diskTotal}`);
}

async function quickActionReloadWeb() {
  showToast('Reloading web server...');
  const res = await runSSHCommand(`systemctl reload nginx 2>/dev/null || nginx -s reload 2>/dev/null || systemctl reload apache2 2>/dev/null`);
  showToast(res.exitCode === 0 ? 'Web server reloaded' : (res.stderr || 'Failed to reload web server'), res.exitCode !== 0);
}

async function quickActionRestartPM2() {
  showToast('Restarting PM2 processes...');
  const res = await runPM2Command(`pm2 restart all 2>&1`);
  await fetchLivePM2();
  renderPM2();
  const ok = res.exitCode === 0 && !(res.stdout || '').includes('__PM2_NOT_FOUND__');
  showToast(ok ? 'PM2 processes restarted' : ((res.stdout || res.stderr || 'PM2 restart failed').replace('__PM2_NOT_FOUND__', 'PM2 binary not found on server')), !ok);
}

async function quickActionFlushCache() {
  showToast('Flushing OS page cache...');
  const res = await runSSHCommand(`sync && echo 3 > /proc/sys/vm/drop_caches 2>/dev/null || sync`);
  await loadRealServerData();
  showToast(res.exitCode === 0 ? 'Filesystem buffers synced' : 'Cache flush requires root privileges', res.exitCode !== 0);
}

function quickActionRebootServer() {
  showConfirmModal({
    title: 'Reboot Remote Server',
    message: 'Reboot this server now? All running services will restart and your active SSH session will disconnect.',
    confirmText: 'Reboot Host',
    danger: true,
    onConfirm: async () => {
      showToast('Sending reboot command...', 'warning');
      await runSSHCommand(`reboot || shutdown -r now`);
      disconnectCurrentServer();
    }
  });
}

async function refreshDashboard(silent = false) {
  if (!appState.isConnected) return;
  const spinIcon = document.getElementById('iconRefreshSpin');
  if (spinIcon) spinIcon.classList.add('is-spinning');
  try {
    await loadRealServerData();
    if (!silent) {
      showToast('Telemetry updated', 'success');
    }
  } finally {
    if (spinIcon) spinIcon.classList.remove('is-spinning');
  }
}

// 2. Files
async function fetchLiveFiles() {
  if (!appState.currentPath) {
    const pwdRes = await runSSHCommand(`pwd`);
    const homeDir = (pwdRes.stdout || '').trim();
    appState.currentPath = homeDir && homeDir.startsWith('/') ? homeDir : '/';
  }

  const quotedPath = shellSingleQuote(appState.currentPath);
  const res = await runSSHCommand(`ls -la --time-style=long-iso ${quotedPath} 2>/dev/null || ls -la ${quotedPath}`);
  const stdout = res.stdout || '';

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
}

const UI_ICONS = {
  folder: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
  file: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
  restart: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>',
  stop: '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
  logs: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>',
  box: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>',
  git: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><line x1="6" y1="9" x2="6" y2="21"/></svg>',
  empty: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><line x1="6" y1="6" x2="6.01" y2="6"/><line x1="6" y1="18" x2="6.01" y2="18"/></svg>'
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

function renderFiles() {
  const container = document.getElementById('fileListContainer');
  const breadcrumbs = document.getElementById('fileBreadcrumbs');

  const currentPath = appState.currentPath || '/';
  const parts = currentPath.split('/').filter(Boolean);
  let crumbHtml = `<span onclick="navigateToPath('/')">/</span> `;
  let accumulated = '';
  parts.forEach((p, idx) => {
    accumulated += '/' + p;
    const isLast = idx === parts.length - 1;
    crumbHtml += `/ <span class="${isLast ? 'current' : ''}" onclick="navigateToPath('${accumulated}')">${escapeHtml(p)}</span> `;
  });
  breadcrumbs.innerHTML = crumbHtml;

  let html = '';
  if (appState.files.length === 0) {
    html = renderEmptyState('Directory is empty', 'Create a new file or folder using the actions above.');
  } else {
    appState.files.forEach(f => {
      html += `
        <div class="file-row" onclick="handleFileClick('${escapeHtml(f.name)}', ${f.isDir})">
          <div class="file-info">
            <div class="file-icon ${f.isDir ? 'icon-dir' : 'icon-file'}">${f.isDir ? UI_ICONS.folder : UI_ICONS.file}</div>
            <div class="file-details">
              <span class="file-name">${escapeHtml(f.name)}</span>
              <span class="file-meta">${f.perm} • ${f.size} • ${f.mod}</span>
            </div>
          </div>
          <div class="file-actions">
            <button class="icon-btn-sm btn-delete-file" onclick="event.stopPropagation(); deleteFileItem('${escapeHtml(f.name)}')" title="Delete">${UI_ICONS.trash}</button>
          </div>
        </div>
      `;
    });
  }
  container.innerHTML = html;
}

async function handleFileClick(name, isDir) {
  if (isDir) {
    appState.currentPath = (appState.currentPath.endsWith('/') ? appState.currentPath : appState.currentPath + '/') + name;
    await fetchLiveFiles();
    renderFiles();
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
  const query = document.getElementById('fileSearchInput').value.toLowerCase();
  document.querySelectorAll('#fileListContainer .file-row').forEach(r => {
    r.style.display = r.textContent.toLowerCase().includes(query) ? 'flex' : 'none';
  });
}

async function openFileEditor(fileName) {
  const filePath = (appState.currentPath.endsWith('/') ? appState.currentPath : appState.currentPath + '/') + fileName;
  showToast(`Fetching ${fileName}...`);
  const res = await runSSHCommand(`cat "${filePath}"`);
  const content = res.stdout || '';

  openModal(`Edit ${fileName}`, `
    <div class="form-group">
      <label>Remote File Path: ${escapeHtml(filePath)}</label>
      <textarea id="modalFileContent" class="form-input font-mono" rows="12">${escapeHtml(content)}</textarea>
    </div>
    <button class="btn btn-primary btn-block" onclick="saveFileContent('${escapeHtml(fileName)}')">Save Remote File</button>
  `);
}

async function saveFileContent(fileName) {
  const filePath = (appState.currentPath.endsWith('/') ? appState.currentPath : appState.currentPath + '/') + fileName;
  const content = document.getElementById('modalFileContent').value;

  showToast(`Saving ${fileName}...`);
  const eofMarker = `__OPSDECK_EOF_${Date.now()}__`;
  const res = await runSSHCommand(`cat << '${eofMarker}' > ${shellSingleQuote(filePath)}\n${content}\n${eofMarker}`);

  closeModal();
  if (res.exitCode === 0) {
    showToast(`Saved ${fileName}`, 'success');
    await fetchLiveFiles();
    renderFiles();
  } else {
    showToast(`Failed to save ${fileName}: ${res.stderr || 'Permission denied'}`, 'error');
  }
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
async function fetchLiveProjects() {
  const cmd = `${buildRemotePathSetup('git')}find /var/www /home "$HOME" -maxdepth 3 \\( -name Library -o -name node_modules -o -name .Trash -o -name .cache \\) -prune -o -name ".git" -print 2>/dev/null | head -n 20 | while IFS= read -r g; do d=$(dirname "$g"); b=$(git -C "$d" branch --show-current 2>/dev/null || echo "main"); printf "%s|%s\\n" "$d" "$b"; done`;
  const gitRes = await runSSHCommand(cmd);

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
      id: 'proj-' + Math.random().toString(36).substr(2, 6),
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
}

function renderProjects() {
  const container = document.getElementById('projectsContainer');
  let html = '';
  if (appState.projects.length === 0) {
    container.innerHTML = renderEmptyState('No projects registered', 'Add a project directory to pull updates and inspect logs.');
    return;
  }

  appState.projects.forEach(p => {
    const isOnline = p.status === 'online';
    html += `
      <div class="project-card">
        <div class="item-header">
          <div>
            <div class="item-title">${escapeHtml(p.name)}</div>
            <div class="item-sub">${escapeHtml(p.path)} • Branch: <span style="color:var(--accent-cyan)">${escapeHtml(p.branch)}</span></div>
          </div>
          <span class="badge ${isOnline ? 'badge-online' : 'badge-stopped'}">${p.status}</span>
        </div>
        <div class="item-sub" style="margin-top: 4px;">Repo/Path: ${escapeHtml(p.repo)}</div>
        <div class="item-controls">
          <button class="btn btn-sm btn-secondary" onclick="pullProjectGit('${p.id}')">${UI_ICONS.git} Git Pull</button>
          <button class="btn btn-sm btn-secondary" onclick="viewProjectLogs('${escapeHtml(p.name)}', '${escapeHtml(p.path)}')">${UI_ICONS.logs} Logs</button>
        </div>
      </div>
    `;
  });
  container.innerHTML = html;
}

async function pullProjectGit(id) {
  const p = appState.projects.find(x => x.id === id);
  if (p) {
    showToast(`Pulling git updates for ${p.name}...`, 'info');
    const res = await runSSHCommand(`cd ${shellSingleQuote(p.path)} && git pull origin ${shellSingleQuote(p.branch)} 2>&1`);
    const output = (res.stdout || res.stderr || 'Complete').trim();
    openModal(`Git Pull (${p.name})`, `<pre class="form-input font-mono" style="height: 220px; overflow-y: auto; font-size:11.5px;">${escapeHtml(output)}</pre>`);
    showToast(res.exitCode === 0 ? `Updated ${p.name}` : `Git pull finished with warnings`, res.exitCode === 0 ? 'success' : 'warning');
  }
}

async function viewProjectLogs(name, path) {
  showToast(`Fetching logs for ${name}...`);
  const res = await runSSHCommand(`cd "${path}" && (tail -n 50 app.log 2>/dev/null || tail -n 50 logs.log 2>/dev/null || git log -n 10 --oneline 2>&1)`);
  openModal(`${name} Logs / Recent Commits`, `
    <pre class="form-input font-mono" style="height: 250px; overflow-y: auto; font-size:11px;">${escapeHtml(res.stdout || res.stderr || 'No logs available in directory')}</pre>
  `);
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
    return {
      id: p.pm_id,
      name: p.name || 'app',
      status: env.status || 'unknown',
      cpu: typeof monit.cpu === 'number' ? monit.cpu : (parseFloat(monit.cpu) || 0),
      memory: monit.memory ? Math.round(monit.memory / 1024 / 1024) : 0,
      uptime: env.pm_uptime && env.status === 'online' ? formatUptime(Date.now() - env.pm_uptime) : '0s',
      restarts: env.restart_time || 0,
      pid: p.pid || 0,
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

function renderPM2() {
  const container = document.getElementById('pm2Container');
  const junkEl = document.getElementById('pm2JunkSize');
  if (junkEl && appState.pm2JunkSize) junkEl.textContent = appState.pm2JunkSize;
  if (!container) return;

  if (!appState.isConnected) {
    container.innerHTML = `<div style="text-align:center; padding:30px; color:var(--text-muted); font-size:12px;">Connect to a server to inspect PM2 processes.</div>`;
    return;
  }

  if (appState.pm2Status === 'not_found') {
    container.innerHTML = `
      <div class="pm2-card" style="text-align:center; padding:22px 16px;">
        <div class="item-title" style="margin-bottom:6px;">PM2 Not Found on Server</div>
        <div class="item-sub" style="margin-bottom:12px;">${escapeHtml(appState.pm2Error || 'Install PM2 globally or ensure it is available in PATH / NVM / Homebrew.')}</div>
        <button class="btn btn-sm btn-primary" onclick="refreshPM2()">Retry Detection</button>
      </div>
    `;
    return;
  }

  if (appState.pm2Status === 'error') {
    container.innerHTML = `
      <div class="pm2-card" style="text-align:center; padding:22px 16px;">
        <div class="item-title" style="margin-bottom:6px; color:#fca5a5;">PM2 Error</div>
        <div class="item-sub" style="margin-bottom:12px; word-break:break-word;">${escapeHtml(appState.pm2Error)}</div>
        <button class="btn btn-sm btn-primary" onclick="refreshPM2()">Retry</button>
      </div>
    `;
    return;
  }

  if (appState.pm2.length === 0) {
    container.innerHTML = renderEmptyState(
      appState.processesLoaded ? 'No active PM2 processes' : 'Loading PM2 processes...',
      appState.processesLoaded ? 'Run <code>pm2 start app.js</code> on your server to manage Node.js apps here.' : ''
    );
    return;
  }

  let html = '';
  appState.pm2.forEach(p => {
    const isOnline = p.status === 'online';
    html += `
      <div class="pm2-card">
        <div class="item-header">
          <div>
            <div class="item-title">${escapeHtml(String(p.id))}. ${escapeHtml(p.name)}</div>
            <div class="item-sub">PID: ${escapeHtml(String(p.pid))} • Uptime: ${escapeHtml(p.uptime)} • Restarts: ${escapeHtml(String(p.restarts))}</div>
          </div>
          <span class="badge ${isOnline ? 'badge-online' : 'badge-errored'}">${escapeHtml(p.status)}</span>
        </div>
        <div class="item-stats-row">
          <div class="stat-box"><span class="stat-lbl">CPU</span><span class="stat-val" style="color:var(--accent-cyan);">${p.cpu}%</span></div>
          <div class="stat-box"><span class="stat-lbl">Memory</span><span class="stat-val" style="color:#06b6d4;">${p.memory} MB</span></div>
          <div class="stat-box"><span class="stat-lbl">Restarts</span><span class="stat-val" style="color:var(--accent-warning);">${p.restarts}</span></div>
        </div>
        <div class="item-controls">
          ${isOnline ? 
            `<button class="btn btn-sm btn-secondary" onclick="controlPM2(${Number(p.id)}, 'restart')">${UI_ICONS.restart} Restart</button>
             <button class="btn btn-sm btn-danger-outline" onclick="controlPM2(${Number(p.id)}, 'stop')">${UI_ICONS.stop} Stop</button>` :
            `<button class="btn btn-sm btn-primary" onclick="controlPM2(${Number(p.id)}, 'start')">${UI_ICONS.play} Start</button>`
          }
          <button class="btn btn-sm btn-secondary" onclick="viewPM2Logs(${Number(p.id)})">${UI_ICONS.logs} Logs</button>
        </div>
      </div>
    `;
  });
  container.innerHTML = html;
}

async function controlPM2(id, action) {
  showToast(`Executing pm2 ${action} ${id}...`);
  const res = await runPM2Command(`pm2 ${action} ${shellSingleQuote(String(id))} 2>&1`);
  await fetchLivePM2();
  renderPM2();
  const ok = res.exitCode === 0 && !(res.stdout || '').includes('__PM2_NOT_FOUND__');
  showToast(ok ? `PM2 process ${id} ${action}ed` : (res.stdout || res.stderr || `PM2 ${action} failed`).trim(), !ok);
}

async function refreshPM2() {
  appState.processesLoaded = true;
  await fetchLivePM2();
  renderPM2();
  showToast(appState.pm2Status === 'ok' ? 'Refreshed live PM2 processes' : 'PM2 refresh finished', appState.pm2Status === 'error');
}

async function flushPM2Logs() {
  const res = await runPM2Command(`pm2 flush 2>&1`);
  const ok = res.exitCode === 0;
  if (ok) {
    appState.pm2JunkSize = '0 B';
    const junkEl = document.getElementById('pm2JunkSize');
    if (junkEl) junkEl.textContent = '0 B';
  }
  showToast(ok ? 'Flushed PM2 log files' : (res.stdout || res.stderr || 'PM2 flush failed').trim(), !ok);
}

async function cleanPM2Disk() {
  const res = await runPM2Command(`pm2 cleardump 2>&1`);
  const ok = res.exitCode === 0;
  if (ok) {
    await fetchLivePM2();
    renderPM2();
  }
  showToast(ok ? 'PM2 disk space reclaimed' : (res.stdout || res.stderr || 'PM2 clean failed').trim(), !ok);
}

async function viewPM2Logs(procId) {
  const proc = appState.pm2.find(x => Number(x.id) === Number(procId));
  const titleName = proc ? proc.name : String(procId);
  showToast(`Fetching PM2 logs for ${titleName}...`);

  let logText = '';
  if (proc && (proc.outLog || proc.errLog)) {
    const parts = [];
    if (proc.outLog) parts.push(`[ -s ${shellSingleQuote(proc.outLog)} ] && echo "--- STDOUT ---" && tail -n 35 ${shellSingleQuote(proc.outLog)}`);
    if (proc.errLog) parts.push(`[ -s ${shellSingleQuote(proc.errLog)} ] && echo "--- STDERR ---" && tail -n 25 ${shellSingleQuote(proc.errLog)}`);
    const fastRes = await runSSHCommand(parts.join('; '), { skipSudo: appState.pm2UseSudo === false });
    logText = (fastRes.stdout || '').trim();
  }

  if (!logText) {
    const res = await runPM2Command(`pm2 logs ${shellSingleQuote(String(procId))} --lines 40 --raw --nostream 2>&1`);
    logText = (res.stdout || res.stderr || '').trim();
  }

  openModal(`PM2 Logs (${titleName})`, `<pre class="form-input font-mono" style="height:220px; overflow-y:auto;">${escapeHtml(logText || 'No logs found')}</pre>`);
}

// 5. Docker
async function fetchLiveDocker() {
  const dockerCmd = `${buildRemotePathSetup('docker')}` +
    `echo "===DOCKER_PS==="; ` +
    `docker ps -a --format '{"id":"{{.ID}}","name":"{{.Names}}","image":"{{.Image}}","status":"{{.Status}}","ports":"{{.Ports}}","state":"{{.State}}"}' 2>/dev/null; ` +
    `echo "===DOCKER_IMG==="; ` +
    `docker images --format '{"id":"{{.ID}}","repo":"{{.Repository}}","tag":"{{.Tag}}","size":"{{.Size}}","created":"{{.CreatedAt}}"}' 2>/dev/null`;
  const res = await runSSHCommand(dockerCmd);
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
    if (el) el.style.display = visible ? 'block' : 'none';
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

  const spinIcon = document.getElementById('iconProcRefreshSpin');
  if (spinIcon && !options.silent) spinIcon.classList.add('is-spinning');

  _processesFetchPromise = (async () => {
    await Promise.all([fetchLivePM2(), fetchLiveDocker()]);
    appState.processesLoaded = true;
    appState.lastProcessesFetch = Date.now();
    renderPM2();
    renderDocker();
    if (!options.silent) {
      showToast('Processes & containers updated', 'success');
    }
  })();

  try {
    await _processesFetchPromise;
  } finally {
    if (spinIcon) spinIcon.classList.remove('is-spinning');
    _processesFetchPromise = null;
  }
}

function renderDocker() {
  const cContainer = document.getElementById('dockerContainersContainer');
  let cHtml = '';

  if (appState.dockerContainers.length === 0) {
    cHtml = renderEmptyState('No Docker containers', 'No containers found on this remote host.');
  } else {
    appState.dockerContainers.forEach(c => {
      const isRunning = c.state === 'running';
      cHtml += `
        <div class="docker-card">
          <div class="item-header">
            <div>
              <div class="item-title"><span class="item-title-icon">${UI_ICONS.box}</span>${escapeHtml(c.name)}</div>
              <div class="item-sub">${escapeHtml(c.image)} • ${escapeHtml(c.ports.join(', '))}</div>
            </div>
            <span class="badge ${isRunning ? 'badge-running' : 'badge-stopped'}">${escapeHtml(c.status)}</span>
          </div>
          <div class="item-controls" style="margin-top: 10px;">
            ${isRunning ? 
              `<button class="btn btn-sm btn-secondary" onclick="controlDocker('${c.id}', 'restart')">${UI_ICONS.restart} Restart</button>
               <button class="btn btn-sm btn-danger-outline" onclick="controlDocker('${c.id}', 'stop')">${UI_ICONS.stop} Stop</button>` :
              `<button class="btn btn-sm btn-primary" onclick="controlDocker('${c.id}', 'start')">${UI_ICONS.play} Start</button>`
            }
            <button class="btn btn-sm btn-secondary" onclick="viewDockerLogs('${c.id}', '${escapeHtml(c.name)}')">${UI_ICONS.logs} Logs</button>
          </div>
        </div>
      `;
    });
  }
  cContainer.innerHTML = cHtml;

  const iContainer = document.getElementById('dockerImagesContainer');
  let iHtml = '';
  if (appState.dockerImages.length === 0) {
    iHtml = renderEmptyState('No Docker images', 'Pull an image on the server to see it listed here.');
  } else {
    appState.dockerImages.forEach(img => {
      iHtml += `
        <div class="docker-card">
          <div class="item-header">
            <div>
              <div class="item-title">${escapeHtml(img.repo)}:${escapeHtml(img.tag)}</div>
              <div class="item-sub">ID: ${img.id} • Size: ${img.size} • Created: ${img.created}</div>
            </div>
          </div>
        </div>
      `;
    });
  }
  iContainer.innerHTML = iHtml;
}

async function controlDocker(id, action) {
  showToast(`Executing docker ${action} ${id}...`, 'info');
  const res = await runSSHCommand(`${buildRemotePathSetup('docker')}docker ${action} ${shellSingleQuote(id)} 2>&1`);
  await fetchLiveDocker();
  renderDocker();
  const ok = res.exitCode === 0;
  showToast(ok ? `Container ${action}ed` : (res.stdout || res.stderr || `Docker ${action} failed`).trim(), ok ? 'success' : 'error');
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
  showToast(`Fetching container logs...`);
  const res = await runSSHCommand(`${buildRemotePathSetup('docker')}docker logs --tail 80 ${shellSingleQuote(id)} 2>&1`);
  openModal(`Docker Logs (${name})`, `<pre class="form-input font-mono" style="height:220px; overflow-y:auto;">${escapeHtml(res.stdout || res.stderr || 'No logs found')}</pre>`);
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

async function sendTermCmd(cmd) {
  const output = document.getElementById('terminalOutput');
  const user = appState.activeServer ? appState.activeServer.user : 'root';
  const host = appState.activeServer ? appState.activeServer.host : 'server';
  
  const prompt = `<div class="term-line"><span class="term-green">${user}@${host}:~#</span> <span class="term-cmd">${escapeHtml(cmd)}</span></div>`;
  output.insertAdjacentHTML('beforeend', prompt);

  if (cmd.toLowerCase() === 'clear') {
    clearTerminal();
    return;
  }

  const res = await runSSHCommand(`${buildRemotePathSetup('pm2')}${cmd}`);
  const outText = res.stdout || res.stderr || (res.exitCode === 0 ? 'Command completed (exit code 0)' : `Command failed (exit code ${res.exitCode})`);

  output.insertAdjacentHTML('beforeend', `<div class="term-line">${escapeHtml(outText)}</div>`);
  output.scrollTop = output.scrollHeight;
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
  appState.currentTab = tabId;
  document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
  const activeNav = document.getElementById(`nav-${tabId}`);
  if (activeNav) activeNav.classList.add('active');

  document.querySelectorAll('.tab-page').forEach(el => el.classList.remove('active'));
  const activePage = document.getElementById(`tab-${tabId}`);
  if (activePage) activePage.classList.add('active');

  if (!appState.isConnected) return;
  const now = Date.now();
  if (tabId === 'dashboard' && now - appState.lastDashboardFetch > 3000) {
    loadRealServerData();
  } else if (tabId === 'processes') {
    renderPM2();
    renderDocker();
    if (!appState.processesLoaded || now - appState.lastProcessesFetch > 10000) {
      refreshProcessesTab({ silent: true });
    }
  } else if (tabId === 'files' && !appState.filesLoaded) {
    fetchLiveFiles().then(renderFiles);
  } else if (tabId === 'more' && !appState.projectsLoaded) {
    fetchLiveProjects().then(renderProjects);
  }
}

// Auto Polling (non-overlapping)
function updatePollingInterval() {
  const el = document.getElementById('cfgInterval');
  if (el) appState.pollingInterval = parseInt(el.value, 10);
  if (isNaN(appState.pollingInterval)) appState.pollingInterval = 5;
  startPolling();
  showToast(appState.pollingInterval > 0 ? `Polling set to ${appState.pollingInterval}s` : 'Auto-polling disabled');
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
      if (appState.isConnected) {
        if (appState.currentTab === 'dashboard') {
          await loadRealServerData();
        } else if (appState.currentTab === 'processes') {
          await refreshProcessesTab({ silent: true });
        }
      }
      scheduleNext();
    }, appState.pollingInterval * 1000);
  };

  scheduleNext();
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
  overlay.classList.remove('closing');
  document.getElementById('modalTitle').innerText = title;
  document.getElementById('modalBody').innerHTML = contentHtml;
  overlay.classList.add('active');
}

function closeModal() {
  const overlay = document.getElementById('modalOverlay');
  if (!overlay || !overlay.classList.contains('active')) return;
  overlay.classList.add('closing');
  if (_modalCloseTimer) clearTimeout(_modalCloseTimer);
  _modalCloseTimer = setTimeout(() => {
    overlay.classList.remove('active', 'closing');
    _modalCloseTimer = null;
  }, 190);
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

function escapeHtml(str) {
  if (typeof str !== 'string') return String(str || '');
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
