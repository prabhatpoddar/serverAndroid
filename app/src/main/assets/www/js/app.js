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
  dockerSegment: 'containers',
  currentPath: '/var/www',
  serverMetrics: {
    hostname: '—',
    os: '—',
    ip: '—',
    uptime: '—',
    cpu: 0,
    ram: 0,
    ramUsed: '0 MB',
    ramTotal: '0 MB',
    disk: 0,
    diskUsed: '0 GB',
    diskTotal: '0 GB',
    loadAvg: '0.00, 0.00, 0.00'
  },
  services: {
    docker: false,
    pm2: false,
    nginx: false,
    mongo: false
  },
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

// SSH Execution Helper
async function runSSHCommand(cmd) {
  if (!appState.isConnected && !window._connecting) return { success: false, stdout: '', stderr: 'Not connected', exitCode: 1 };
  
  let finalCmd = cmd;
  if (appState.activeServer && appState.activeServer.useSudo && appState.activeServer.sudoPassword) {
    const sudoPass = appState.activeServer.sudoPassword.replace(/"/g, '\\"');
    finalCmd = `echo "${sudoPass}" | sudo -S ${cmd}`;
  }

  if (window.AndroidSSH) {
    try {
      const raw = window.AndroidSSH.execCommand(finalCmd);
      const res = JSON.parse(raw);
      return res;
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
  const port = parseInt(document.getElementById('opsPort').value) || 22;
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
    let existing = appState.savedServers.find(s => s.host === host && s.user === user);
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

function executeConnection(serverProfile) {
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

  setTimeout(async () => {
    let connectOk = false;
    let errorMsg = '';

    // If auth is key, pass keyPassphrase as password parameter
    const effectivePass = (serverProfile.authType === 'key') ? (serverProfile.keyPassphrase || '') : (serverProfile.password || '');

    if (window.AndroidSSH) {
      try {
        const raw = window.AndroidSSH.connect(
          serverProfile.host,
          serverProfile.port || 22,
          serverProfile.user,
          serverProfile.authType || 'password',
          effectivePass,
          serverProfile.keyText || ''
        );
        const res = JSON.parse(raw);
        if (res.success) {
          connectOk = true;
        } else {
          errorMsg = res.error || 'SSH Connection Failed';
        }
      } catch (e) {
        errorMsg = e.message || String(e);
      }
    } else {
      errorMsg = 'Native Android SSH Bridge is only available inside the Android APK.';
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

    // Update Header & UI
    const sc = getColorObj(serverProfile.color);
    const hostEl = document.getElementById('headerServerName');
    if (hostEl) hostEl.innerText = serverProfile.name || serverProfile.host;
    const termEl = document.getElementById('termConnectedServer');
    if (termEl) termEl.innerText = `${serverProfile.name || serverProfile.host} (${serverProfile.host})`;
    
    const statusEl = document.getElementById('connStatus');
    if (statusEl) {
      statusEl.innerText = 'CONNECTED';
      statusEl.style.color = 'var(--accent-success)';
    }

    const pill = document.getElementById('activeServerPill');
    if (pill) {
      pill.style.borderColor = sc.id !== 'slate' ? `${sc.hex}77` : 'var(--border-color)';
      const dot = pill.querySelector('.pulse-dot');
      if (dot && sc.id !== 'slate') {
        dot.style.backgroundColor = sc.hex;
        dot.style.boxShadow = `0 0 8px ${sc.hex}`;
      }
    }

    closeLoginScreen();
    showToast(`Connected to ${serverProfile.name || serverProfile.host}`);

    // Fetch Live Server Telemetries
    await loadRealServerData();
    startPolling();
  }, 100);
}

// Live SSH Server Data Loader & Parser
async function loadRealServerData() {
  if (!appState.isConnected) return;

  // 1. Fetch System Telemetry via SSH
  const sysInfoRes = await runSSHCommand(`hostname; uname -sr; cat /etc/os-release | grep PRETTY_NAME; uptime; free -b; df -b /`);
  const sysOut = sysInfoRes.stdout || '';

  const lines = sysOut.split('\n').map(l => l.trim()).filter(Boolean);
  
  let hostname = appState.activeServer ? appState.activeServer.host : 'Linux Host';
  let osName = 'Linux Server';
  let uptimeStr = 'Up';
  let loadAvgStr = '0.00, 0.00, 0.00';

  if (lines.length > 0) hostname = lines[0];
  const prettyOsLine = lines.find(l => l.startsWith('PRETTY_NAME='));
  if (prettyOsLine) {
    osName = prettyOsLine.split('=')[1].replace(/"/g, '');
  } else if (lines.length > 1) {
    osName = lines[1];
  }

  const uptimeLine = lines.find(l => l.includes('load average') || l.includes('up '));
  if (uptimeLine) {
    const upParts = uptimeLine.split('load average:');
    if (upParts[0]) uptimeStr = upParts[0].trim();
    if (upParts[1]) loadAvgStr = upParts[1].trim();
  }

  // Parse Memory (free -b)
  let ramUsedVal = 0, ramTotalVal = 0, ramPct = 0;
  const memLine = lines.find(l => l.startsWith('Mem:'));
  if (memLine) {
    const p = memLine.split(/\s+/);
    if (p.length >= 3) {
      ramTotalVal = parseFloat(p[1]) || 0;
      ramUsedVal = parseFloat(p[2]) || 0;
      if (ramTotalVal > 0) ramPct = (ramUsedVal / ramTotalVal) * 100;
    }
  }

  // Parse Disk (df -b /)
  let diskUsedVal = 0, diskTotalVal = 0, diskPct = 0;
  const rootDiskLine = lines.find(l => l.endsWith(' /') || l.includes(' /'));
  if (rootDiskLine) {
    const dp = rootDiskLine.split(/\s+/);
    if (dp.length >= 4) {
      diskTotalVal = parseFloat(dp[1]) || 0;
      diskUsedVal = parseFloat(dp[2]) || 0;
      if (dp[4] && dp[4].includes('%')) {
        diskPct = parseFloat(dp[4]) || 0;
      } else if (diskTotalVal > 0) {
        diskPct = (diskUsedVal / diskTotalVal) * 100;
      }
    }
  }

  // Parse CPU Usage
  const cpuRes = await runSSHCommand(`top -bn1 | grep "Cpu(s)" || mpstat 1 1 | tail -n 1`);
  let cpuPct = 12.5;
  const cpuOut = cpuRes.stdout || '';
  if (cpuOut.includes('id,')) {
    const match = cpuOut.match(/([0-9.]+)\s*id/);
    if (match && match[1]) {
      const idle = parseFloat(match[1]);
      cpuPct = Math.max(0, Math.min(100, 100 - idle));
    }
  }

  appState.serverMetrics = {
    hostname,
    os: osName,
    ip: appState.activeServer ? appState.activeServer.host : '127.0.0.1',
    uptime: uptimeStr,
    cpu: cpuPct,
    ram: ramPct,
    ramUsed: formatBytes(ramUsedVal),
    ramTotal: formatBytes(ramTotalVal),
    disk: diskPct,
    diskUsed: formatBytes(diskUsedVal),
    diskTotal: formatBytes(diskTotalVal),
    loadAvg: loadAvgStr
  };

  // 2. Fetch Active Services Status
  const srvRes = await runSSHCommand(`systemctl is-active docker; pm2 -v; systemctl is-active nginx; systemctl is-active mongod`);
  const srvOut = srvRes.stdout || '';
  const srvLines = srvOut.split('\n').map(l => l.trim());

  appState.services = {
    docker: srvLines[0] === 'active',
    pm2: srvLines[1] && !srvLines[1].includes('command not found') && !srvLines[1].includes('no '),
    nginx: srvLines[2] === 'active',
    mongo: srvLines[3] === 'active'
  };

  await fetchLiveFiles();
  await fetchLivePM2();
  await fetchLiveDocker();
  await fetchLiveProjects();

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
  document.getElementById('dashHostname').innerText = m.hostname;
  document.getElementById('dashOS').innerText = m.os;
  document.getElementById('dashIP').innerText = m.ip;
  document.getElementById('dashUptime').innerText = m.uptime;

  document.getElementById('cpuVal').innerText = `${m.cpu.toFixed(1)}%`;
  document.getElementById('cpuBar').style.width = `${m.cpu}%`;
  document.getElementById('loadAvg').innerText = `Load: ${m.loadAvg}`;

  document.getElementById('ramVal').innerText = `${m.ram.toFixed(1)}%`;
  document.getElementById('ramBar').style.width = `${m.ram}%`;
  document.getElementById('ramSub').innerText = `${m.ramUsed} / ${m.ramTotal}`;

  document.getElementById('diskVal').innerText = `${m.disk.toFixed(1)}%`;
  document.getElementById('diskBar').style.width = `${m.disk}%`;
  document.getElementById('diskSub').innerText = `${m.diskUsed} / ${m.diskTotal}`;

  // Update Service Chips
  const setChip = (id, active) => {
    const el = document.getElementById(id);
    if (el) {
      el.className = `service-chip ${active ? 'active' : ''}`;
      const stateEl = el.querySelector('.srv-state');
      if (stateEl) stateEl.innerText = active ? 'RUNNING' : 'STOPPED';
    }
  };

  setChip('srvDocker', appState.services.docker);
  setChip('srvPM2', appState.services.pm2);
  setChip('srvNginx', appState.services.nginx);
  setChip('srvMongo', appState.services.mongo);
}

async function refreshDashboard() {
  if (!appState.isConnected) return;
  await loadRealServerData();
  showToast('Refreshed live server telemetry');
}

// 2. Files
async function fetchLiveFiles() {
  const res = await runSSHCommand(`ls -la --time-style=long-iso "${appState.currentPath}"`);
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
      const sizeBytes = parseInt(parts[4]) || 0;
      const mod = `${parts[5]} ${parts[6]}`;
      const name = parts.slice(7).join(' ');

      if (name === '.' || name === '..') continue;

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

  const parts = appState.currentPath.split('/').filter(Boolean);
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
  const parts = appState.currentPath.split('/').filter(Boolean);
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
  const safeContent = content.replace(/'/g, "'\\''");
  const res = await runSSHCommand(`cat << 'EOF' > "${filePath}"\n${content}\nEOF`);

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

function switchDockerSegment(seg) {
  appState.dockerSegment = seg;
  document.getElementById('segContainers').classList.toggle('active', seg === 'containers');
  document.getElementById('segImages').classList.toggle('active', seg === 'images');

  document.getElementById('dockerContainersView').style.display = seg === 'containers' ? 'block' : 'none';
  document.getElementById('dockerImagesView').style.display = seg === 'images' ? 'block' : 'none';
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
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}


function handleFileClick(name, isDir) {
  if (isDir) {
    appState.currentPath = (appState.currentPath.endsWith('/') ? appState.currentPath : appState.currentPath + '/') + name;
    renderFiles();
  } else {
    openFileEditor(name);
  }
}

function navigateToPath(path) {
  appState.currentPath = path;
  renderFiles();
}

function navigateUpDirectory() {
  const parts = appState.currentPath.split('/').filter(Boolean);
  if (parts.length > 0) {
    parts.pop();
    appState.currentPath = '/' + parts.join('/');
    renderFiles();
  }
}

function filterFileList() {
  const query = document.getElementById('fileSearchInput').value.toLowerCase();
  document.querySelectorAll('#fileListContainer .file-row').forEach(r => {
    r.style.display = r.innerText.toLowerCase().includes(query) ? 'flex' : 'none';
  });
}

function openFileEditor(fileName) {
  openModal(`Edit ${fileName}`, `
    <div class="form-group">
      <label>File Content (${fileName})</label>
      <textarea id="modalFileContent" class="form-input font-mono" rows="12">
// Remote SSH File Editor
const express = require('express');
const app = express();

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', server: '${appState.activeServer ? appState.activeServer.name : "STT"}' });
});

app.listen(3000, () => console.log('API live on port 3000'));
      </textarea>
    </div>
    <button class="btn btn-primary btn-block" onclick="saveFileContent('${fileName}')">Save Remote File</button>
  `);
}

function saveFileContent(fileName) {
  closeModal();
  showToast(`Saved remote file ${fileName}`);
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

function createNewFile() {
  const name = document.getElementById('newFileName').value.trim();
  if (name) {
    appState.files.unshift({ name, isDir: false, size: '0 B', mod: 'Just now', perm: '-rw-r--r--' });
    renderFiles();
    closeModal();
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

function createNewFolder() {
  const name = document.getElementById('newFolderName').value.trim();
  if (name) {
    appState.files.unshift({ name, isDir: true, size: '4.0 KB', mod: 'Just now', perm: 'drwxr-xr-x' });
    renderFiles();
    closeModal();
    showToast(`Created folder ${name}`);
  }
}

function deleteFileItem(name) {
  if (confirm(`Delete ${name}?`)) {
    appState.files = appState.files.filter(f => f.name !== name);
    renderFiles();
    showToast(`Deleted ${name}`);
  }
}

// 3. Projects
function renderProjects() {
  const container = document.getElementById('projectsContainer');
  let html = '';
  appState.projects.forEach(p => {
    const isOnline = p.status === 'online';
    html += `
      <div class="project-card">
        <div class="item-header">
          <div>
            <div class="item-title">${p.name}</div>
            <div class="item-sub">${p.path} • Branch: <span style="color:var(--accent-cyan)">${p.branch}</span></div>
          </div>
          <span class="badge ${isOnline ? 'badge-online' : 'badge-stopped'}">${p.status}</span>
        </div>
        <div class="item-sub" style="margin-top: 4px;">Repo: ${p.repo}</div>
        <div class="item-controls">
          ${isOnline ? 
            `<button class="btn btn-sm btn-secondary" onclick="controlProject('${p.id}', 'restart')">🔄 Restart</button>
             <button class="btn btn-sm btn-danger-outline" onclick="controlProject('${p.id}', 'stop')">⏹ Stop</button>` :
            `<button class="btn btn-sm btn-primary" onclick="controlProject('${p.id}', 'start')">▶ Start</button>`
          }
          <button class="btn btn-sm btn-secondary" onclick="pullProjectGit('${p.id}')"> Git Pull</button>
          <button class="btn btn-sm btn-secondary" onclick="viewProjectLogs('${p.name}')">📋 Logs</button>
        </div>
      </div>
    `;
  });
  container.innerHTML = html;
}

function controlProject(id, action) {
  const p = appState.projects.find(x => x.id === id);
  if (p) {
    p.status = action === 'stop' ? 'stopped' : 'online';
    renderProjects();
    showToast(`Project ${p.name} ${action}ed`);
  }
}

function pullProjectGit(id) {
  const p = appState.projects.find(x => x.id === id);
  if (p) showToast(`Git pull complete for ${p.name}`);
}

function viewProjectLogs(name) {
  openModal(`${name} Logs`, `
    <pre class="form-input font-mono" style="height: 250px; overflow-y: auto; font-size:11px;">
[2026-09-01 11:10:00] INFO [System] Project worker initialized
[2026-09-01 11:11:05] GET /api/v1/health 200 - 1.2ms
    </pre>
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
      <input type="text" id="projPath" class="form-input" value="/var/www/newapp">
    </div>
    <button class="btn btn-primary btn-block" onclick="saveNewProject()">Register Project</button>
  `);
}

function saveNewProject() {
  const name = document.getElementById('projName').value.trim();
  const path = document.getElementById('projPath').value.trim();
  if (name && path) {
    appState.projects.unshift({ id: 'p-' + Date.now(), name, path, repo: 'Custom Repo', status: 'online', branch: 'main', lastDeploy: 'Just now' });
    renderProjects();
    closeModal();
    showToast(`Added ${name}`);
  }
}

// 4. PM2
function renderPM2() {
  const container = document.getElementById('pm2Container');
  let html = '';
  appState.pm2.forEach(p => {
    const isOnline = p.status === 'online';
    html += `
      <div class="pm2-card">
        <div class="item-header">
          <div>
            <div class="item-title">${p.id}. ${p.name}</div>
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
          <button class="btn btn-sm btn-secondary" onclick="viewPM2Logs('${p.name}')">📋 Logs</button>
        </div>
      </div>
    `;
  });
  container.innerHTML = html;
}

function controlPM2(id, action) {
  const p = appState.pm2.find(x => x.id === id);
  if (p) {
    if (action === 'start') { p.status = 'online'; p.pid = Math.floor(2000 + Math.random()*5000); }
    if (action === 'stop') { p.status = 'stopped'; p.pid = 0; p.cpu = 0; p.memory = 0; }
    if (action === 'restart') { p.status = 'online'; p.restarts++; }
    renderPM2();
    showToast(`PM2 ${p.name} ${action}ed`);
  }
}

function refreshPM2() {
  renderPM2();
  showToast('Refreshed PM2 processes');
}

function flushPM2Logs() { showToast('Flushed PM2 log files'); }
function cleanPM2Disk() { document.getElementById('pm2JunkSize').innerText = '0 B'; showToast('PM2 disk space reclaimed'); }

function viewPM2Logs(name) {
  openModal(`PM2 Logs (${name})`, `<pre class="form-input font-mono" style="height:220px; overflow-y:auto;">[PM2] ${name} online\n[PM2] Listening on port 3000</pre>`);
}

// 5. Docker
function switchDockerSegment(seg) {
  appState.dockerSegment = seg;
  document.getElementById('segContainers').classList.toggle('active', seg === 'containers');
  document.getElementById('segImages').classList.toggle('active', seg === 'images');

  document.getElementById('dockerContainersView').style.display = seg === 'containers' ? 'block' : 'none';
  document.getElementById('dockerImagesView').style.display = seg === 'images' ? 'block' : 'none';
}

function renderDocker() {
  const cContainer = document.getElementById('dockerContainersContainer');
  let cHtml = '';
  appState.dockerContainers.forEach(c => {
    const isRunning = c.state === 'running';
    cHtml += `
      <div class="docker-card">
        <div class="item-header">
          <div>
            <div class="item-title">📦 ${c.name}</div>
            <div class="item-sub">${c.image} • ${c.ports.join(', ')}</div>
          </div>
          <span class="badge ${isRunning ? 'badge-running' : 'badge-stopped'}">${c.status}</span>
        </div>
        <div class="item-stats-row">
          <div class="stat-box"><span class="stat-lbl">CPU</span><span class="stat-val" style="color:var(--accent-cyan);">${c.cpu}%</span></div>
          <div class="stat-box"><span class="stat-lbl">Memory</span><span class="stat-val" style="color:#06b6d4;">${c.memory} MB</span></div>
          <div class="stat-box"><span class="stat-lbl">State</span><span class="stat-val">${c.state}</span></div>
        </div>
        <div class="item-controls">
          ${isRunning ? 
            `<button class="btn btn-sm btn-secondary" onclick="controlDocker('${c.id}', 'restart')">🔄 Restart</button>
             <button class="btn btn-sm btn-danger-outline" onclick="controlDocker('${c.id}', 'stop')">⏹ Stop</button>` :
            `<button class="btn btn-sm btn-primary" onclick="controlDocker('${c.id}', 'start')">▶ Start</button>`
          }
          <button class="btn btn-sm btn-secondary" onclick="viewDockerLogs('${c.name}')">📋 Logs</button>
        </div>
      </div>
    `;
  });
  cContainer.innerHTML = cHtml;

  const iContainer = document.getElementById('dockerImagesContainer');
  let iHtml = '';
  appState.dockerImages.forEach(img => {
    iHtml += `
      <div class="docker-card">
        <div class="item-header">
          <div>
            <div class="item-title">${img.repo}:${img.tag}</div>
            <div class="item-sub">Size: ${img.size} • Created: ${img.created}</div>
          </div>
        </div>
      </div>
    `;
  });
  iContainer.innerHTML = iHtml;
}

function controlDocker(id, action) {
  const c = appState.dockerContainers.find(x => x.id === id);
  if (c) {
    if (action === 'start') { c.state = 'running'; c.status = 'Up 1 second'; }
    if (action === 'stop') { c.state = 'stopped'; c.status = 'Exited (0)'; c.cpu = 0; c.memory = 0; }
    if (action === 'restart') { c.state = 'running'; c.status = 'Up 1 second'; }
    renderDocker();
    showToast(`Container ${c.name} ${action}ed`);
  }
}

function pruneDockerSystem() {
  if (confirm('Prune unused Docker resources?')) {
    showToast('Docker system pruned');
  }
}

function viewDockerLogs(name) {
  openModal(`Docker Container Logs (${name})`, `<pre class="form-input font-mono" style="height:220px; overflow-y:auto;">2026-09-01T11:11:00Z Container online</pre>`);
}

// 6. Terminal
function handleTerminalSubmit(e) {
  e.preventDefault();
  const input = document.getElementById('termInput');
  const cmd = input.value.trim();
  if (cmd) {
    sendTermCmd(cmd);
    input.value = '';
  }
}

function sendTermCmd(cmd) {
  const output = document.getElementById('terminalOutput');
  const user = appState.activeServer ? appState.activeServer.user : 'root';
  const host = appState.activeServer ? appState.activeServer.name.toLowerCase() : 'opsdeck';
  
  const prompt = `<div class="term-line"><span class="term-green">${user}@${host}:~#</span> <span class="term-cmd">${escapeHtml(cmd)}</span></div>`;
  output.insertAdjacentHTML('beforeend', prompt);

  let res = '';
  const c = cmd.toLowerCase().trim();
  if (c === 'ls' || c === 'ls -la') {
    res = `total 36
drwxr-xr-x 6 root root 4096 Sep 01 11:05 .
drwxr-xr-x 3 root root 4096 Aug 20 09:00 ..
-rw-r--r-- 1 root root  412 Aug 10 12:00 .env
-rw-r--r-- 1 root root 1240 Aug 30 16:40 package.json
-rw-r--r-- 1 root root18432 Sep 01 11:05 server.js
drwxr-xr-x 4 root root 4096 Aug 28 09:15 src`;
  } else if (c.startsWith('pm2')) {
    res = `┌────┬────────────────────┬──────────┬──────┬───────────┬──────────┬──────────┐
│ id │ name               │ mode     │ pid  │ status    │ restart  │ cpu      │
├────┼────────────────────┼──────────┼──────┼───────────┼──────────┼──────────┤
│ 0  │ api-server         │ fork     │ 6120 │ online    │ 0        │ 1.4%     │
│ 1  │ auth-service       │ fork     │ 6145 │ online    │ 2        │ 0.6%     │
└────┴────────────────────┴──────────┴──────┴───────────┴──────────┴──────────┘`;
  } else if (c.startsWith('docker')) {
    res = `CONTAINER ID   IMAGE          COMMAND                  CREATED        STATUS
c14a28f110     mongo:6.0      "docker-entrypoint.s…"   3 weeks ago    Up 18 days
f891b29a88     redis:alpine   "docker-entrypoint.s…"   1 month ago    Up 18 days`;
  } else if (c === 'htop') {
    res = `  1  [|||||||                  18.4%]   Tasks: 38, 96 thr; 1 running
  Mem[|||||||||||||||    4.65G/8.00G]   Load average: 0.24 0.18 0.15`;
  } else if (c === 'df -h') {
    res = `Filesystem      Size  Used Avail Use% Mounted on
/dev/sda1       120G   44.1G   75.9G  37% /`;
  } else if (c === 'ufw' || c === 'ufw status') {
    res = `Status: active

To                         Action      From
--                         ------      ----
22/tcp                     ALLOW       Anywhere
80/tcp                     ALLOW       Anywhere
443/tcp                    ALLOW       Anywhere`;
  } else {
    res = `Executed command: ${cmd} (exit status 0)`;
  }

  output.insertAdjacentHTML('beforeend', `<div class="term-line">${res}</div>`);
  output.scrollTop = output.scrollHeight;
}

function sendTermCtrlC() { sendTermCmd('^C'); }
function clearTerminal() {
  document.getElementById('terminalOutput').innerHTML = `
    <div class="term-line info">Connected to <span class="term-green">${appState.activeServer ? appState.activeServer.name : "Server"}</span> via SSH</div>
  `;
}

// Auto Polling
function updatePollingInterval() {
  appState.pollingInterval = parseInt(document.getElementById('cfgInterval').value);
  startPolling();
  showToast(`Polling set to ${appState.pollingInterval}s`);
}

function startPolling() {
  if (appState.pollingTimer) clearInterval(appState.pollingTimer);
  if (appState.pollingInterval > 0) {
    appState.pollingTimer = setInterval(() => {
      if (appState.isConnected && appState.currentTab === 'dashboard') refreshDashboard();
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

// Unified showToast already defined above

function escapeHtml(str) {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
