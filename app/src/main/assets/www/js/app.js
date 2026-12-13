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
  servicesFilterRunningOnly: true,
  hiddenSections: {},
  currentPath: null,
  serverMetrics: {
    hostname: '—',
    os: '—',
    ip: '—',
    uptime: '—',
    cpu: 0,
    cpuCores: 1,
    ram: 0,
    ramUsed: '0 MB',
    ramTotal: '0 MB',
    ramAvail: '0 MB',
    disk: 0,
    diskUsed: '0 GB',
    diskTotal: '0 GB',
    diskFree: '0 GB',
    loadAvg: '0.00, 0.00, 0.00'
  },
  services: {},
  topProcesses: [],
  listeningPorts: [],
  files: [],
  projects: [],
  pm2: [],
  dockerContainers: [],
  dockerImages: []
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

  if (appState.savedServers.length > 0) {
    applyServerToForm(appState.savedServers[0]);
  } else {
    prepareNewServerForm();
  }
  updateSSHCommandPreview();
});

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
function openLoginScreen() {
  const modal = document.getElementById('loginScreen');
  if (modal) modal.style.display = 'flex';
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
  if (modal) modal.style.display = 'none';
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
  if (countEl) countEl.innerText = (appState.savedServers || []).length;
  if (!container) return;
  
  let list = appState.savedServers || [];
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
        <div class="saved-empty-title">${filter ? 'No matching servers' : 'No saved logins yet'}</div>
        <div class="saved-empty-desc">${filter ? 'Try a different filter keyword.' : 'Connect once and your server will appear here.'}</div>
      </div>
    `;
    return;
  }

  let html = '';
  list.forEach(s => {
    const isActive = appState.activeServer && appState.activeServer.id === s.id;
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

    html += `
      <div class="saved-server-item ${isActive ? 'active' : ''}" style="border-left: 3px solid ${sc.hex};" onclick="selectSavedServer('${s.id}')">
        <div class="saved-server-main">
          <div class="saved-server-icon-badge" style="color: ${accentColor};">
            ${iconSvg}
          </div>
          <div class="saved-server-details">
            <div class="saved-server-title-row">
              <span class="item-server-name">${escapeHtml(s.name || s.host)}</span>
              ${envBadgeHtml}
            </div>
            <div class="item-server-host">${escapeHtml(s.user)}@${escapeHtml(s.host)}:${s.port || 22}</div>
          </div>
        </div>
        <div class="saved-server-actions" onclick="event.stopPropagation()">
          <button type="button" class="btn-quick-connect" style="color: ${accentColor};" onclick="connectSavedServer('${s.id}')" title="Connect to server">
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 14.5v-9l6 4.5-6 4.5z"/>
            </svg>
          </button>
          <button type="button" class="btn-delete-server" onclick="deleteSavedServer('${s.id}')" title="Remove server">&times;</button>
        </div>
      </div>
    `;
  });
  container.innerHTML = html;
}

function selectSavedServer(id) {
  const s = appState.savedServers.find(x => x.id === id);
  if (s) {
    applyServerToForm(s);
    if (window.innerWidth < 680) switchLoginSegment('form');
  }
}

function applyServerToForm(s) {
  document.getElementById('opsName').value = s.name || '';
  document.getElementById('opsHost').value = s.host || '';
  document.getElementById('opsPort').value = s.port || 22;
  document.getElementById('opsUser').value = s.user || '';
  selectServerColor(s.color || 'slate');
  setOpsAuthMethod(s.authType || 'password');
  document.getElementById('opsPassword').value = s.password || '';
  
  const keyEl = document.getElementById('opsKeyText');
  if (keyEl) keyEl.value = s.keyText || '';
  const passEl = document.getElementById('opsKeyPassphrase');
  if (passEl) passEl.value = s.keyPassphrase || '';
  updatePemFileStatus(s.keyFileName || (s.keyText ? 'Custom PEM Key' : ''));
  window._selectedPemFileName = s.keyFileName || null;

  document.getElementById('opsSudoToggle').checked = !!s.useSudo;
  const sudoPassEl = document.getElementById('opsSudoPassword');
  if (sudoPassEl) sudoPassEl.value = s.sudoPassword || '';
  toggleSudoPasswordInput();

  updateSSHCommandPreview();
  hideLoginError();
}

function prepareNewServerForm() {
  document.getElementById('opsConnectForm').reset();
  document.getElementById('opsPort').value = 22;
  document.getElementById('opsName').value = '';
  document.getElementById('opsHost').value = '';
  document.getElementById('opsUser').value = '';
  document.getElementById('opsPassword').value = '';
  if (document.getElementById('opsKeyText')) document.getElementById('opsKeyText').value = '';
  if (document.getElementById('opsKeyPassphrase')) document.getElementById('opsKeyPassphrase').value = '';
  if (document.getElementById('opsSudoPassword')) document.getElementById('opsSudoPassword').value = '';
  document.getElementById('opsSudoToggle').checked = false;
  
  selectServerColor('slate');
  setOpsAuthMethod('password');
  clearPemKey();
  toggleSudoPasswordInput();
  updateSSHCommandPreview();
  hideLoginError();
  if (window.innerWidth < 680) switchLoginSegment('form');
}

function deleteSavedServer(id) {
  if (confirm('Remove this saved server?')) {
    appState.savedServers = appState.savedServers.filter(s => s.id !== id);
    saveServersToStorage();
    renderSavedServersList();
    showToast('Server removed');
  }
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

function triggerImportServers() {
  const input = document.getElementById('importServersJsonInput');
  if (input) input.click();
}

function handleImportServersJson(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const data = JSON.parse(e.target.result);
      if (Array.isArray(data)) {
        let importedCount = 0;
        data.forEach(item => {
          const host = item.host;
          const user = item.username || item.user;
          if (!host || !user) return;
          const authType = (item.authMethod === 'pemKey' || item.authType === 'key') ? 'key' : 'password';
          const existingIdx = appState.savedServers.findIndex(s => s.host === host && s.user === user);
          const serverObj = {
            id: 'srv-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
            name: item.name || host,
            host: host,
            port: item.port || 22,
            user: user,
            color: item.color || 'slate',
            authType: authType,
            password: item.password || '',
            keyText: item.keyText || '',
            keyFileName: item.keyFileName || '',
            useSudo: !!item.useSudo,
            sudoPassword: item.sudoPassword || ''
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
        showToast(`Imported ${importedCount} servers`);
      } else {
        showLoginError('Invalid JSON format: expected array of servers');
      }
    } catch (err) {
      showLoginError('Failed to parse JSON file: ' + err.message);
    }
  };
  reader.readAsText(file);
}

// Error Banner UI & Copy Error Action
function showLoginError(msg) {
  const banner = document.getElementById('loginErrorBanner');
  const textEl = document.getElementById('loginErrorText');
  if (!banner || !textEl) return;
  textEl.innerText = msg;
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

// SSH Execution Helper
async function runSSHCommand(cmd) {
  if (!appState.isConnected && !window._connecting) {
    return { success: false, stdout: '', stderr: 'Not connected', exitCode: 1 };
  }

  let finalCmd = cmd;
  if (appState.activeServer && appState.activeServer.useSudo && appState.activeServer.user !== 'root') {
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

// Connect Action
function connectSavedServer(id) {
  const s = appState.savedServers.find(x => x.id === id);
  if (s) {
    applyServerToForm(s);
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
  hideLoginError();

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

  if (!connectOk) {
    showLoginError(`SSH Connection Failed:\n${errorMsg}`);
    return;
  }

  appState.isConnected = true;
  appState.activeServer = serverProfile;
  appState.currentPath = null;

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
  if (connView) connView.style.display = connected ? 'block' : 'none';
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
    }
    renderDisconnectedSavedList();
  }
}

function disconnectCurrentServer() {
  if (appState.pollingTimer) {
    clearInterval(appState.pollingTimer);
    appState.pollingTimer = null;
  }
  if (window.AndroidSSH) {
    try {
      window.AndroidSSH.disconnect();
    } catch (e) {}
  }
  appState.isConnected = false;
  appState.activeServer = null;
  appState.currentPath = null;
  updateConnectedUIState(null);
  renderSavedServersList();
  showToast('Disconnected from server');
  openLoginScreen();
}

// Live SSH Server Data Loader & Parser (Linux + macOS compatible)
async function loadRealServerData() {
  if (!appState.isConnected) return;

  const baseCmd = [
    'uname -s',
    'hostname',
    'uname -sr',
    'grep "^PRETTY_NAME=" /etc/os-release 2>/dev/null || sw_vers -productName 2>/dev/null',
    'uptime',
    'df -Pk / | tail -n 1',
    'nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 1'
  ].join('; ');

  const sysInfoRes = await runSSHCommand(baseCmd);
  const sysOut = sysInfoRes.stdout || '';
  const lines = sysOut.split('\n').map(l => l.trim()).filter(Boolean);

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
  let loadAvgStr = '0.00, 0.00, 0.00';
  const uptimeLine = lines.find(l => l.includes('load average') || l.includes('load averages') || l.includes(' up '));
  if (uptimeLine) {
    const loadMatch = uptimeLine.match(/load averages?:\s*(.+)$/i);
    if (loadMatch) {
      loadAvgStr = loadMatch[1].trim();
      uptimeStr = uptimeLine.slice(0, loadMatch.index).replace(/,\s*$/, '').trim();
    } else {
      uptimeStr = uptimeLine;
    }
  }

  const lastLine = lines[lines.length - 1] || '';
  const cpuCores = /^\d+$/.test(lastLine) ? parseInt(lastLine, 10) : 1;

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
  let ramUsedVal = 0, ramTotalVal = 0, ramAvailVal = 0, ramPct = 0, cpuPct = 0;
  if (osType === 'Darwin') {
    const macRes = await runSSHCommand(`sysctl -n hw.memsize; vm_stat; top -l 1 -n 0 2>/dev/null | grep -i 'CPU usage'`);
    const macOut = macRes.stdout || '';
    const macLines = macOut.split('\n').map(l => l.trim()).filter(Boolean);
    if (macLines[0] && /^\d+$/.test(macLines[0])) {
      ramTotalVal = parseFloat(macLines[0]) || 0;
    }
    const pageSizeMatch = macOut.match(/page size of (\d+) bytes/i);
    const pageSize = pageSizeMatch ? parseInt(pageSizeMatch[1], 10) : 4096;
    const getPages = (label) => {
      const m = macOut.match(new RegExp(`${label}:\\s*(\\d+)`, 'i'));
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
    const cpuMatch = macOut.match(/([0-9.]+)%\s*idle/i);
    if (cpuMatch) {
      cpuPct = Math.max(0, Math.min(100, 100 - parseFloat(cpuMatch[1])));
    }
  } else {
    const linuxRes = await runSSHCommand(`free -b 2>/dev/null | grep '^Mem:'; top -bn1 2>/dev/null | grep -i 'Cpu(s)' || awk '/^cpu /{u=$2+$4; t=$2+$4+$5; if(t>0) printf "CPU_PCT:%.1f\\n", (u*100)/t}' /proc/stat 2>/dev/null`);
    const linuxOut = linuxRes.stdout || '';
    const memLine = linuxOut.split('\n').find(l => l.trim().startsWith('Mem:'));
    if (memLine) {
      const p = memLine.trim().split(/\s+/);
      if (p.length >= 3) {
        ramTotalVal = parseFloat(p[1]) || 0;
        ramUsedVal = parseFloat(p[2]) || 0;
        ramAvailVal = p.length >= 7 ? (parseFloat(p[6]) || 0) : Math.max(0, ramTotalVal - ramUsedVal);
        if (ramTotalVal > 0) ramPct = (ramUsedVal / ramTotalVal) * 100;
      }
    }
    const topMatch = linuxOut.match(/([0-9.]+)\s*%?\s*id/i);
    const procMatch = linuxOut.match(/CPU_PCT:([0-9.]+)/);
    if (topMatch) {
      cpuPct = Math.max(0, Math.min(100, 100 - parseFloat(topMatch[1])));
    } else if (procMatch) {
      cpuPct = Math.max(0, Math.min(100, parseFloat(procMatch[1])));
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
    ramUsed: formatBytes(ramUsedVal),
    ramTotal: formatBytes(ramTotalVal),
    ramAvail: formatBytes(ramAvailVal),
    disk: diskPct,
    diskUsed: formatBytes(diskUsedVal),
    diskTotal: formatBytes(diskTotalVal),
    diskFree: formatBytes(diskFreeVal),
    loadAvg: loadAvgStr
  };

  // Top processes, services, and listening ports
  const [procRes, srvRes, portRes] = await Promise.all([
    runSSHCommand(`(ps -eo pid,pcpu,pmem,comm --sort=-pcpu 2>/dev/null || ps -eo pid,pcpu,pmem,comm -r 2>/dev/null) | head -n 6`),
    runSSHCommand(`for s in docker nginx mongod redis postgres mysql sshd; do (systemctl is-active "$s" 2>/dev/null | grep -qx active || pgrep -x "$s" >/dev/null 2>&1) && echo "$s:active" || echo "$s:inactive"; done; command -v pm2 >/dev/null 2>&1 && echo "pm2:active" || echo "pm2:inactive"`),
    runSSHCommand(`(ss -tuln 2>/dev/null || netstat -tuln 2>/dev/null || lsof -iTCP -sTCP:LISTEN -n -P 2>/dev/null) | head -n 25`)
  ]);

  const procLines = (procRes.stdout || '').split('\n').map(l => l.trim()).filter(Boolean);
  appState.topProcesses = procLines.slice(1, 6).map(l => {
    const parts = l.split(/\s+/);
    return {
      pid: parts[0] || '',
      cpu: parts[1] || '0.0',
      mem: parts[2] || '0.0',
      name: parts.slice(3).join(' ') || 'proc'
    };
  });

  const servicesMap = {};
  (srvRes.stdout || '').split('\n').map(l => l.trim()).filter(Boolean).forEach(line => {
    const [k, v] = line.split(':');
    if (k) servicesMap[k] = v === 'active';
  });
  appState.services = servicesMap;

  const portSet = new Set();
  (portRes.stdout || '').split('\n').forEach(line => {
    if (!/LISTEN|tcp|udp/i.test(line)) return;
    const matches = line.match(/:(\d{2,5})\b/g);
    if (matches) {
      matches.forEach(m => {
        const p = m.slice(1);
        if (parseInt(p, 10) > 0 && parseInt(p, 10) <= 65535) portSet.add(p);
      });
    }
  });
  appState.listeningPorts = Array.from(portSet).sort((a, b) => Number(a) - Number(b)).slice(0, 16);

  await Promise.all([
    fetchLiveFiles(),
    fetchLivePM2(),
    fetchLiveDocker(),
    fetchLiveProjects()
  ]);

  renderAllViews();
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

// 1. Dashboard
function renderDashboard() {
  const m = appState.serverMetrics;
  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.innerText = text;
  };
  const setWidth = (id, pct) => {
    const el = document.getElementById(id);
    if (el) el.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  };

  setText('dashHostname', m.hostname);
  setText('dashOS', m.os);
  setText('dashIP', m.ip);
  setText('dashUptime', m.uptime);
  setText('dashLastUpdatedText', `Updated ${new Date().toLocaleTimeString()}`);

  setText('cpuVal', `${m.cpu.toFixed(1)}%`);
  setWidth('cpuBar', m.cpu);
  setText('loadAvg', `Load: ${m.loadAvg}`);
  setText('cpuCores', `${m.cpuCores || 1} Core${(m.cpuCores || 1) > 1 ? 's' : ''}`);

  setText('ramVal', `${m.ram.toFixed(1)}%`);
  setWidth('ramBar', m.ram);
  setText('ramSub', `${m.ramUsed} / ${m.ramTotal}`);
  setText('ramAvailSub', `Avail: ${m.ramAvail || '0 B'}`);

  setText('diskVal', `${m.disk.toFixed(1)}%`);
  setWidth('diskBar', m.disk);
  setText('diskSub', `${m.diskUsed} / ${m.diskTotal}`);
  setText('diskFreeSub', `Free: ${m.diskFree || '0 B'}`);

  // Top Processes
  const topContainer = document.getElementById('topProcContainer');
  const topCountEl = document.getElementById('topProcCount');
  if (topCountEl) topCountEl.innerText = appState.topProcesses.length;
  if (topContainer) {
    if (appState.topProcesses.length === 0) {
      topContainer.innerHTML = `<div class="table-loading-text">No process telemetry available</div>`;
    } else {
      topContainer.innerHTML = appState.topProcesses.map(p => `
        <div class="top-proc-row">
          <span class="top-proc-name">${escapeHtml(p.name)}</span>
          <span class="top-proc-stats">PID ${escapeHtml(p.pid)} • CPU ${escapeHtml(p.cpu)}% • MEM ${escapeHtml(p.mem)}%</span>
        </div>
      `).join('');
    }
  }

  // Services Grid
  renderServicesGrid();

  // Listening Ports
  const portsContainer = document.getElementById('portsContainer');
  const portsCount = document.getElementById('activePortsCount');
  if (portsCount) portsCount.innerText = appState.listeningPorts.length;
  if (portsContainer) {
    if (appState.listeningPorts.length === 0) {
      portsContainer.innerHTML = `<div class="table-loading-text">No open listening ports detected</div>`;
    } else {
      portsContainer.innerHTML = appState.listeningPorts.map(p => `<span class="port-tag">:${escapeHtml(p)}</span>`).join('');
    }
  }
}

function renderServicesGrid() {
  const container = document.getElementById('servicesGridContainer');
  if (!container) return;
  const entries = Object.entries(appState.services || {});
  const visible = appState.servicesFilterRunningOnly ? entries.filter(([, active]) => active) : entries;
  if (visible.length === 0) {
    container.innerHTML = `<div class="table-loading-text">${appState.servicesFilterRunningOnly ? 'No tracked daemons active' : 'No services detected'}</div>`;
    return;
  }
  container.innerHTML = visible.map(([name, active]) => `
    <div class="service-chip ${active ? 'active' : 'inactive'}">
      <span class="status-dot"></span>
      <span class="srv-name">${escapeHtml(name.toUpperCase())}</span>
      <span class="srv-state">${active ? 'RUNNING' : 'STOPPED'}</span>
    </div>
  `).join('');
}

function toggleServicesFilter() {
  appState.servicesFilterRunningOnly = !appState.servicesFilterRunningOnly;
  const btn = document.getElementById('btnToggleServiceFilter');
  if (btn) {
    btn.innerText = appState.servicesFilterRunningOnly ? 'Running Only' : 'Show All';
    btn.classList.toggle('active', appState.servicesFilterRunningOnly);
  }
  renderServicesGrid();
}

function toggleSectionCollapse(secId) {
  const sec = document.getElementById(secId);
  if (!sec) return;
  sec.classList.toggle('collapsed');
  const btn = sec.querySelector('.card-collapse-btn');
  if (btn) btn.innerHTML = sec.classList.contains('collapsed') ? '+' : '&minus;';
}

function openDashboardCustomizerModal() {
  const sections = [
    { id: 'dashSecBanner', label: 'System Overview' },
    { id: 'dashSecGauges', label: 'CPU / RAM / Disk Gauges' },
    { id: 'dashSecActions', label: 'Quick Actions' },
    { id: 'dashSecTopProc', label: 'Top Active Processes' },
    { id: 'dashSecServices', label: 'Services & Daemons' },
    { id: 'dashSecPorts', label: 'Listening Ports' }
  ];
  const rows = sections.map(s => {
    const hidden = !!appState.hiddenSections[s.id];
    return `
      <div class="pref-row">
        <span>${s.label}</span>
        <label class="toggle-switch">
          <input type="checkbox" ${!hidden ? 'checked' : ''} onchange="toggleDashboardSection('${s.id}', this.checked)">
          <span class="slider"></span>
        </label>
      </div>
    `;
  }).join('');
  openModal('Customize Dashboard', rows);
}

function toggleDashboardSection(secId, visible) {
  appState.hiddenSections[secId] = !visible;
  const el = document.getElementById(secId);
  if (el) el.style.display = visible ? '' : 'none';
}

async function quickActionReloadWeb() {
  showToast('Reloading web server...');
  const res = await runSSHCommand(`systemctl reload nginx 2>/dev/null || nginx -s reload 2>/dev/null || systemctl reload apache2 2>/dev/null`);
  showToast(res.exitCode === 0 ? 'Web server reloaded' : (res.stderr || 'Failed to reload web server'), res.exitCode !== 0);
}

async function quickActionRestartPM2() {
  showToast('Restarting PM2 processes...');
  const res = await runSSHCommand(`pm2 restart all 2>&1`);
  await fetchLivePM2();
  renderPM2();
  showToast(res.exitCode === 0 ? 'PM2 processes restarted' : (res.stdout || res.stderr || 'PM2 restart failed'), res.exitCode !== 0);
}

async function quickActionFlushCache() {
  showToast('Flushing OS page cache...');
  const res = await runSSHCommand(`sync && echo 3 > /proc/sys/vm/drop_caches 2>/dev/null || sync`);
  await loadRealServerData();
  showToast(res.exitCode === 0 ? 'Filesystem buffers synced' : 'Cache flush requires root privileges', res.exitCode !== 0);
}

async function quickActionRebootServer() {
  if (!confirm('Reboot remote server now? Your SSH session will disconnect.')) return;
  showToast('Sending reboot command...');
  await runSSHCommand(`reboot || shutdown -r now`);
  disconnectCurrentServer();
}

async function refreshDashboard() {
  if (!appState.isConnected) return;
  await loadRealServerData();
  showToast('Refreshed live server telemetry');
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
    html = `<div style="text-align:center; padding:30px; color:var(--text-muted); font-size:12px;">Directory is empty</div>`;
  } else {
    appState.files.forEach(f => {
      html += `
        <div class="file-row" onclick="handleFileClick('${escapeHtml(f.name)}', ${f.isDir})">
          <div class="file-info">
            <div class="file-icon ${f.isDir ? 'icon-dir' : 'icon-file'}">${f.isDir ? '📁' : '📄'}</div>
            <div class="file-details">
              <span class="file-name">${escapeHtml(f.name)}</span>
              <span class="file-meta">${f.perm} • ${f.size} • ${f.mod}</span>
            </div>
          </div>
          <div class="file-actions">
            <button class="icon-btn-sm" onclick="event.stopPropagation(); deleteFileItem('${escapeHtml(f.name)}')">🗑️</button>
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
    r.style.display = r.innerText.toLowerCase().includes(query) ? 'flex' : 'none';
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
    showToast(`Saved remote file ${fileName}`);
    await fetchLiveFiles();
    renderFiles();
  } else {
    alert(`Failed to save file: ${res.stderr || 'Permission denied'}`);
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

async function deleteFileItem(name) {
  if (confirm(`Delete ${name}?`)) {
    const itemPath = (appState.currentPath.endsWith('/') ? appState.currentPath : appState.currentPath + '/') + name;
    await runSSHCommand(`rm -rf "${itemPath}"`);
    await fetchLiveFiles();
    renderFiles();
    showToast(`Deleted ${name}`);
  }
}

// 3. Projects
async function fetchLiveProjects() {
  const res = await runSSHCommand(`ls -la /var/www /home /opt 2>/dev/null`);
  const gitRes = await runSSHCommand(`find /var/www /home -maxdepth 3 -name ".git" 2>/dev/null`);

  const projList = [];
  const gitPaths = (gitRes.stdout || '').split('\n').filter(Boolean);

  for (let g of gitPaths) {
    const projDir = g.replace(/\/\.git$/, '');
    const name = projDir.split('/').pop() || 'Project';
    
    // Check branch
    const branchRes = await runSSHCommand(`cd "${projDir}" && git branch --show-current 2>/dev/null || echo "main"`);
    const branch = (branchRes.stdout || 'main').trim();

    projList.push({
      id: 'proj-' + Math.random().toString(36).substr(2, 6),
      name,
      path: projDir,
      status: 'online',
      branch,
      repo: `${projDir}`,
      lastDeploy: 'Active'
    });
  }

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
}

function renderProjects() {
  const container = document.getElementById('projectsContainer');
  let html = '';
  if (appState.projects.length === 0) {
    container.innerHTML = `<div style="text-align:center; padding:30px; color:var(--text-muted); font-size:12px;">No registered projects found on server.</div>`;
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
          <button class="btn btn-sm btn-secondary" onclick="pullProjectGit('${p.id}')">🔄 Git Pull</button>
          <button class="btn btn-sm btn-secondary" onclick="viewProjectLogs('${escapeHtml(p.name)}', '${escapeHtml(p.path)}')">📋 Logs</button>
        </div>
      </div>
    `;
  });
  container.innerHTML = html;
}

async function pullProjectGit(id) {
  const p = appState.projects.find(x => x.id === id);
  if (p) {
    showToast(`Pulling git updates for ${p.name}...`);
    const res = await runSSHCommand(`cd "${p.path}" && git pull origin ${p.branch} 2>&1`);
    alert(`Git Pull Result:\n${res.stdout || res.stderr || 'Complete'}`);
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
  const res = await runSSHCommand(`pm2 jlist 2>/dev/null`);
  const stdout = res.stdout || '';

  const pm2List = [];
  try {
    const rawArr = JSON.parse(stdout);
    if (Array.isArray(rawArr)) {
      rawArr.forEach(p => {
        pm2List.push({
          id: p.pm_id,
          name: p.name || 'app',
          status: p.pm2_env ? p.pm2_env.status : 'unknown',
          cpu: (p.monit && p.monit.cpu) ? p.monit.cpu : 0,
          memory: (p.monit && p.monit.memory) ? Math.round(p.monit.memory / 1024 / 1024) : 0,
          uptime: p.pm2_env && p.pm2_env.pm_uptime ? formatUptime(Date.now() - p.pm2_env.pm_uptime) : '0s',
          restarts: p.pm2_env ? (p.pm2_env.restart_time || 0) : 0,
          pid: p.pid || 0
        });
      });
    }
  } catch (e) {}

  appState.pm2 = pm2List;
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
  let html = '';

  if (appState.pm2.length === 0) {
    container.innerHTML = `
      <div style="text-align:center; padding:30px; color:var(--text-muted); font-size:12px;">
        No active PM2 processes found.<br>Run <code>pm2 start app.js</code> on your server to manage Node.js processes here.
      </div>
    `;
    return;
  }

  appState.pm2.forEach(p => {
    const isOnline = p.status === 'online';
    html += `
      <div class="pm2-card">
        <div class="item-header">
          <div>
            <div class="item-title">${p.id}. ${escapeHtml(p.name)}</div>
            <div class="item-sub">PID: ${p.pid} • Uptime: ${p.uptime} • Restarts: ${p.restarts}</div>
          </div>
          <span class="badge ${isOnline ? 'badge-online' : 'badge-errored'}">${p.status}</span>
        </div>
        <div class="item-stats-row">
          <div class="stat-box"><span class="stat-lbl">CPU</span><span class="stat-val" style="color:var(--accent-cyan);">${p.cpu}%</span></div>
          <div class="stat-box"><span class="stat-lbl">Memory</span><span class="stat-val" style="color:#06b6d4;">${p.memory} MB</span></div>
          <div class="stat-box"><span class="stat-lbl">Restarts</span><span class="stat-val" style="color:var(--accent-warning);">${p.restarts}</span></div>
        </div>
        <div class="item-controls">
          ${isOnline ? 
            `<button class="btn btn-sm btn-secondary" onclick="controlPM2(${p.id}, 'restart')">🔄 Restart</button>
             <button class="btn btn-sm btn-danger-outline" onclick="controlPM2(${p.id}, 'stop')">⏹ Stop</button>` :
            `<button class="btn btn-sm btn-primary" onclick="controlPM2(${p.id}, 'start')">▶ Start</button>`
          }
          <button class="btn btn-sm btn-secondary" onclick="viewPM2Logs('${escapeHtml(p.name)}')">📋 Logs</button>
        </div>
      </div>
    `;
  });
  container.innerHTML = html;
}

async function controlPM2(id, action) {
  showToast(`Executing pm2 ${action} ${id}...`);
  await runSSHCommand(`pm2 ${action} ${id}`);
  await fetchLivePM2();
  renderPM2();
  showToast(`PM2 process ${id} ${action}ed`);
}

async function refreshPM2() {
  await fetchLivePM2();
  renderPM2();
  showToast('Refreshed live PM2 processes');
}

async function flushPM2Logs() {
  await runSSHCommand(`pm2 flush`);
  showToast('Flushed PM2 log files');
}

async function cleanPM2Disk() {
  await runSSHCommand(`pm2 cleardump`);
  const junkEl = document.getElementById('pm2JunkSize');
  if (junkEl) junkEl.innerText = '0 B';
  showToast('PM2 disk space reclaimed');
}

async function viewPM2Logs(name) {
  showToast(`Fetching PM2 logs for ${name}...`);
  const res = await runSSHCommand(`pm2 logs "${name}" --lines 40 --raw --nostream 2>&1`);
  openModal(`PM2 Logs (${name})`, `<pre class="form-input font-mono" style="height:220px; overflow-y:auto;">${escapeHtml(res.stdout || res.stderr || 'No logs found')}</pre>`);
}

// 5. Docker
async function fetchLiveDocker() {
  const psRes = await runSSHCommand(`docker ps -a --format '{"id":"{{.ID}}","name":"{{.Names}}","image":"{{.Image}}","status":"{{.Status}}","ports":"{{.Ports}}","state":"{{.State}}"}' 2>/dev/null`);
  const imgRes = await runSSHCommand(`docker images --format '{"id":"{{.ID}}","repo":"{{.Repository}}","tag":"{{.Tag}}","size":"{{.Size}}","created":"{{.CreatedAt}}"}' 2>/dev/null`);

  const containerList = [];
  (psRes.stdout || '').split('\n').filter(Boolean).forEach(line => {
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
  (imgRes.stdout || '').split('\n').filter(Boolean).forEach(line => {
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

async function refreshProcessesTab() {
  if (!appState.isConnected) return;
  await Promise.all([fetchLivePM2(), fetchLiveDocker()]);
  renderPM2();
  renderDocker();
  showToast('Refreshed processes & containers');
}

function renderDocker() {
  const cContainer = document.getElementById('dockerContainersContainer');
  let cHtml = '';

  if (appState.dockerContainers.length === 0) {
    cHtml = `<div style="text-align:center; padding:30px; color:var(--text-muted); font-size:12px;">No Docker containers found on server.</div>`;
  } else {
    appState.dockerContainers.forEach(c => {
      const isRunning = c.state === 'running';
      cHtml += `
        <div class="docker-card">
          <div class="item-header">
            <div>
              <div class="item-title">📦 ${escapeHtml(c.name)}</div>
              <div class="item-sub">${escapeHtml(c.image)} • ${escapeHtml(c.ports.join(', '))}</div>
            </div>
            <span class="badge ${isRunning ? 'badge-running' : 'badge-stopped'}">${escapeHtml(c.status)}</span>
          </div>
          <div class="item-controls" style="margin-top: 10px;">
            ${isRunning ? 
              `<button class="btn btn-sm btn-secondary" onclick="controlDocker('${c.id}', 'restart')">🔄 Restart</button>
               <button class="btn btn-sm btn-danger-outline" onclick="controlDocker('${c.id}', 'stop')">⏹ Stop</button>` :
              `<button class="btn btn-sm btn-primary" onclick="controlDocker('${c.id}', 'start')">▶ Start</button>`
            }
            <button class="btn btn-sm btn-secondary" onclick="viewDockerLogs('${c.id}', '${escapeHtml(c.name)}')">📋 Logs</button>
          </div>
        </div>
      `;
    });
  }
  cContainer.innerHTML = cHtml;

  const iContainer = document.getElementById('dockerImagesContainer');
  let iHtml = '';
  if (appState.dockerImages.length === 0) {
    iHtml = `<div style="text-align:center; padding:30px; color:var(--text-muted); font-size:12px;">No Docker images found on server.</div>`;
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
  showToast(`Executing docker ${action} ${id}...`);
  await runSSHCommand(`docker ${action} ${id}`);
  await fetchLiveDocker();
  renderDocker();
  showToast(`Container ${action}ed`);
}

async function pruneDockerSystem() {
  if (confirm('Prune unused Docker resources?')) {
    showToast('Pruning Docker resources...');
    await runSSHCommand(`docker system prune -f`);
    await fetchLiveDocker();
    renderDocker();
    showToast('Docker system pruned');
  }
}

async function viewDockerLogs(id, name) {
  showToast(`Fetching container logs...`);
  const res = await runSSHCommand(`docker logs --tail 80 "${id}" 2>&1`);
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

  const res = await runSSHCommand(cmd);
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
}

// Auto Polling
function updatePollingInterval() {
  const el = document.getElementById('cfgInterval');
  if (el) appState.pollingInterval = parseInt(el.value) || 5;
  startPolling();
  showToast(`Polling set to ${appState.pollingInterval}s`);
}

function startPolling() {
  if (appState.pollingTimer) clearInterval(appState.pollingTimer);
  if (appState.pollingInterval > 0) {
    appState.pollingTimer = setInterval(async () => {
      if (appState.isConnected && appState.currentTab === 'dashboard') {
        await refreshDashboard();
      }
    }, appState.pollingInterval * 1000);
  }
}

// Helpers & Modals
function openModal(title, contentHtml) {
  document.getElementById('modalTitle').innerText = title;
  document.getElementById('modalBody').innerHTML = contentHtml;
  document.getElementById('modalOverlay').classList.add('active');
}

function closeModal() {
  document.getElementById('modalOverlay').classList.remove('active');
}

function showToast(msg, isError = false) {
  const existing = document.querySelector('.toast-banner');
  if (existing) existing.remove();

  const isErr = isError || /error|fail|failed|failure|fatal|denied/i.test(msg);

  const toast = document.createElement('div');
  toast.className = 'toast-banner';
  toast.style.cssText = `
    position: fixed; top: 70px; left: 50%; transform: translateX(-50%);
    background: ${isErr ? 'rgba(220, 38, 38, 0.95)' : 'rgba(6, 182, 212, 0.95)'};
    color: #ffffff;
    padding: 8px 14px; border-radius: 20px; font-size: 12px; font-weight: 700;
    z-index: 2000; box-shadow: 0 4px 14px rgba(0,0,0,0.5);
    display: inline-flex; align-items: center; gap: 8px;
    animation: fadeInOut ${isErr ? '6s' : '2.5s'} forwards;
  `;

  const textSpan = document.createElement('span');
  textSpan.innerText = msg;
  toast.appendChild(textSpan);

  if (isErr) {
    const copyBtn = document.createElement('button');
    copyBtn.innerText = 'Copy';
    copyBtn.style.cssText = `
      background: rgba(255, 255, 255, 0.25); border: none; color: #ffffff;
      padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700;
      cursor: pointer; flex-shrink: 0;
    `;
    copyBtn.onclick = (e) => {
      e.stopPropagation();
      copyTextToClipboard(msg, (ok) => {
        copyBtn.innerText = ok ? '✓ Copied' : 'Failed';
        setTimeout(() => { copyBtn.innerText = 'Copy'; }, 2000);
      });
    };
    toast.appendChild(copyBtn);
  }

  document.body.appendChild(toast);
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
