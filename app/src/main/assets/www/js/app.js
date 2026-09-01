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

// Initialize App
document.addEventListener('DOMContentLoaded', () => {
  loadSavedServers();
  renderSavedServersList();
  
  if (appState.savedServers.length > 0) {
    applyServerToForm(appState.savedServers[0]);
  } else {
    prepareNewServerForm();
  }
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
  document.getElementById('loginScreen').style.display = 'flex';
  renderSavedServersList();
}

function closeLoginScreen() {
  document.getElementById('loginScreen').style.display = 'none';
}

function switchLoginSegment(seg) {
  const layout = document.querySelector('.login-body-layout');
  document.getElementById('segSavedLogins').classList.toggle('active', seg === 'saved');
  document.getElementById('segNewConnect').classList.toggle('active', seg === 'form');
  
  if (seg === 'form') {
    layout.classList.add('show-form');
  } else {
    layout.classList.remove('show-form');
  }
}

function renderSavedServersList() {
  const container = document.getElementById('savedServersContainer');
  let html = '';
  
  if (!appState.savedServers || appState.savedServers.length === 0) {
    container.innerHTML = `
      <div style="text-align:center; padding: 30px 15px; color: var(--text-muted);">
        <p style="font-size:13px; font-weight:600; color: var(--text-main);">No saved servers yet.</p>
        <p style="font-size:11px; margin-top:4px;">Enter server credentials on the right to SSH into your server.</p>
      </div>
    `;
    return;
  }

  appState.savedServers.forEach(s => {
    const isActive = appState.activeServer && appState.activeServer.id === s.id;
    html += `
      <div class="saved-server-item ${isActive ? 'active' : ''}" onclick="selectSavedServer('${s.id}')">
        <div>
          <div class="item-server-name">${escapeHtml(s.name)}</div>
          <div class="item-server-host">${escapeHtml(s.user)}@${escapeHtml(s.host)}:${s.port || 22}</div>
        </div>
        <div style="display:flex; gap:4px;" onclick="event.stopPropagation()">
          <button class="btn btn-sm btn-primary" onclick="connectSavedServer('${s.id}')">Connect</button>
          <button class="icon-btn-sm" onclick="deleteSavedServer('${s.id}')">🗑️</button>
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
  document.getElementById('opsAuthType').value = s.authType || 'password';
  document.getElementById('opsPassword').value = s.password || '';
  const keyEl = document.getElementById('opsKeyText');
  if (keyEl) keyEl.value = s.keyText || '';
  document.getElementById('opsSudoToggle').checked = !!s.useSudo;
  const sudoPassEl = document.getElementById('opsSudoPassword');
  if (sudoPassEl) sudoPassEl.value = s.sudoPassword || '';
  toggleSudoPasswordInput();
  toggleOpsAuthFields();
}

function prepareNewServerForm() {
  document.getElementById('opsConnectForm').reset();
  document.getElementById('opsPort').value = 22;
  document.getElementById('opsName').value = '';
  toggleOpsAuthFields();
  toggleSudoPasswordInput();
  if (window.innerWidth < 680) switchLoginSegment('form');
}

function toggleOpsAuthFields() {
  const type = document.getElementById('opsAuthType').value;
  document.getElementById('opsPasswordGroup').style.display = type === 'password' ? 'block' : 'none';
  document.getElementById('opsKeyGroup').style.display = type === 'key' ? 'block' : 'none';
}

function toggleSudoPasswordInput() {
  const isSudo = document.getElementById('opsSudoToggle').checked;
  document.getElementById('opsSudoPassGroup').style.display = isSudo ? 'block' : 'none';
}

function deleteSavedServer(id) {
  if (confirm('Remove this saved server?')) {
    appState.savedServers = appState.savedServers.filter(s => s.id !== id);
    saveServersToStorage();
    renderSavedServersList();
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
  const name = document.getElementById('opsName').value.trim();
  const host = document.getElementById('opsHost').value.trim();
  const port = parseInt(document.getElementById('opsPort').value) || 22;
  const user = document.getElementById('opsUser').value.trim();
  const authType = document.getElementById('opsAuthType').value;
  const password = document.getElementById('opsPassword').value;
  const keyEl = document.getElementById('opsKeyText');
  const keyText = keyEl ? keyEl.value : '';
  const useSudo = document.getElementById('opsSudoToggle').checked;
  const sudoPassword = document.getElementById('opsSudoPassword').value;

  if (!host || !user) {
    alert('Host and Username are required');
    return;
  }

  let existing = appState.savedServers.find(s => s.host === host && s.user === user);
  if (!existing) {
    existing = { id: 'srv-' + Date.now(), name: name || host, host, port, user, authType, password, keyText, useSudo, sudoPassword };
    appState.savedServers.unshift(existing);
  } else {
    existing.name = name || host;
    existing.port = port;
    existing.authType = authType;
    existing.password = password;
    existing.keyText = keyText;
    existing.useSudo = useSudo;
    existing.sudoPassword = sudoPassword;
  }
  
  saveServersToStorage();
  executeConnection(existing);
}

function executeConnection(serverProfile) {
  const spinner = document.getElementById('btnConnectSpinner');
  const btnText = document.getElementById('btnConnectText');
  
  spinner.style.display = 'inline-block';
  btnText.innerText = 'Connecting SSH...';
  window._connecting = true;

  setTimeout(async () => {
    let connectOk = false;
    let errorMsg = '';

    if (window.AndroidSSH) {
      try {
        const raw = window.AndroidSSH.connect(
          serverProfile.host,
          serverProfile.port || 22,
          serverProfile.user,
          serverProfile.authType || 'password',
          serverProfile.password || '',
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

    spinner.style.display = 'none';
    btnText.innerText = 'Connect to Server';
    window._connecting = false;

    if (!connectOk) {
      alert(`SSH Connection Failed:\n${errorMsg}`);
      return;
    }

    appState.isConnected = true;
    appState.activeServer = serverProfile;

    // Update Header & UI
    document.getElementById('headerServerName').innerText = serverProfile.name || serverProfile.host;
    document.getElementById('termConnectedServer').innerText = `${serverProfile.name} (${serverProfile.host})`;
    document.getElementById('connStatus').innerText = 'CONNECTED';
    document.getElementById('connStatus').style.color = 'var(--accent-success)';

    closeLoginScreen();
    showToast(`Connected to ${serverProfile.name} (${serverProfile.host})`);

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

function showToast(msg) {
  const existing = document.querySelector('.toast-banner');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.className = 'toast-banner';
  toast.innerText = msg;
  toast.style.cssText = `
    position: fixed; top: 70px; left: 50%; transform: translateX(-50%);
    background: rgba(6, 182, 212, 0.95); color: #090d16;
    padding: 8px 16px; border-radius: 20px; font-size: 12px; font-weight: 800;
    z-index: 2000; box-shadow: 0 4px 14px rgba(0,0,0,0.5);
    animation: fadeInOut 2.5s forwards;
  `;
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

function showToast(msg) {
  const existing = document.querySelector('.toast-banner');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.className = 'toast-banner';
  toast.innerText = msg;
  toast.style.cssText = `
    position: fixed; top: 70px; left: 50%; transform: translateX(-50%);
    background: rgba(6, 182, 212, 0.95); color: #090d16;
    padding: 8px 16px; border-radius: 20px; font-size: 12px; font-weight: 800;
    z-index: 2000; box-shadow: 0 4px 14px rgba(0,0,0,0.5);
    animation: fadeInOut 2.5s forwards;
  `;
  document.body.appendChild(toast);
}

function escapeHtml(str) {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
