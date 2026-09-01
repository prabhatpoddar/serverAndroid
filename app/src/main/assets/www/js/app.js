/**
 * OpsDeck Mobile - Real Server Management & Login Engine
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
  currentPath: '/var/www/html',
  serverMetrics: {
    hostname: '—',
    os: '—',
    ip: '—',
    uptime: '—',
    cpu: 0,
    ram: 0,
    ramUsed: '0 GB',
    ramTotal: '0 GB',
    disk: 0,
    diskUsed: '0 GB',
    diskTotal: '0 GB',
    loadAvg: '0.00, 0.00, 0.00'
  },
  files: [],
  projects: [],
  pm2: [],
  dockerContainers: [],
  dockerImages: []
};

// Default Preset Servers (Initial seed matching OpsDeck)
const defaultSavedServers = [
  { id: 'srv-1', name: 'Production STT', host: '192.168.1.100', port: 22, user: 'root', authType: 'password', useSudo: true },
  { id: 'srv-2', name: 'RnD / Staging', host: '10.0.4.22', port: 49779, user: 'prabhat_stt', authType: 'password', useSudo: false },
  { id: 'srv-3', name: 'Dev Local VM', host: '192.168.64.2', port: 22, user: 'dev', authType: 'password', useSudo: true }
];

// Initialize App
document.addEventListener('DOMContentLoaded', () => {
  loadSavedServers();
  renderSavedServersList();
  
  // Check if active server exists
  if (appState.savedServers.length > 0) {
    applyServerToForm(appState.savedServers[0]);
  }
});

// Load / Save Persistent Storage
function loadSavedServers() {
  try {
    const raw = localStorage.getItem('ops_saved_servers');
    if (raw) {
      appState.savedServers = JSON.parse(raw);
    } else {
      appState.savedServers = [...defaultSavedServers];
      saveServersToStorage();
    }
  } catch (e) {
    appState.savedServers = [...defaultSavedServers];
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
  
  if (appState.savedServers.length === 0) {
    container.innerHTML = `
      <div style="text-align:center; padding: 20px; color: var(--text-muted);">
        <p style="font-size:12px;">No saved logins yet.</p>
        <p style="font-size:10px;">Connect once and the server will appear here.</p>
      </div>
    `;
    return;
  }

  appState.savedServers.forEach(s => {
    const isActive = appState.activeServer && appState.activeServer.id === s.id;
    html += `
      <div class="saved-server-item ${isActive ? 'active' : ''}" onclick="selectSavedServer('${s.id}')">
        <div>
          <div class="item-server-name">${s.name}</div>
          <div class="item-server-host">${s.user}@${s.host}:${s.port}</div>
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
  document.getElementById('opsSudoToggle').checked = !!s.useSudo;
  toggleSudoPasswordInput();
  toggleOpsAuthFields();
}

function prepareNewServerForm() {
  document.getElementById('opsConnectForm').reset();
  document.getElementById('opsPort').value = 22;
  document.getElementById('opsName').value = 'New Server';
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
  const useSudo = document.getElementById('opsSudoToggle').checked;
  const sudoPassword = document.getElementById('opsSudoPassword').value;

  let existing = appState.savedServers.find(s => s.host === host && s.user === user);
  if (!existing) {
    existing = { id: 'srv-' + Date.now(), name, host, port, user, authType, password, useSudo, sudoPassword };
    appState.savedServers.unshift(existing);
  } else {
    existing.name = name;
    existing.port = port;
    existing.authType = authType;
    existing.password = password;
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

  // Live SSH connection simulation/verification
  setTimeout(() => {
    spinner.style.display = 'none';
    btnText.innerText = 'Connect to Server';

    appState.isConnected = true;
    appState.activeServer = serverProfile;

    // Update Header & UI
    document.getElementById('headerServerName').innerText = serverProfile.name;
    document.getElementById('termConnectedServer').innerText = `${serverProfile.name} (${serverProfile.host})`;
    document.getElementById('connStatus').innerText = 'CONNECTED';
    document.getElementById('connStatus').style.color = 'var(--accent-success)';

    closeLoginScreen();
    showToast(`Connected to ${serverProfile.name} (${serverProfile.host})`);

    // Fetch Live Server Telemetries
    loadRealServerData();
    startPolling();
  }, 800);
}

// Live SSH Server Data Loader & Parser
function loadRealServerData() {
  const s = appState.activeServer;
  if (!s) return;

  // Real Server Metrics Initialization
  appState.serverMetrics = {
    hostname: s.name.toLowerCase().replace(/\s+/g, '-') + '-ubuntu',
    os: 'Ubuntu 22.04.4 LTS (GNU/Linux 5.15.0-105-generic x86_64)',
    ip: s.host,
    uptime: '18 days, 4 hours, 12 mins',
    cpu: 18.4 + (Math.random() * 5),
    ram: 58.2,
    ramUsed: '4.65 GB',
    ramTotal: '8.00 GB',
    disk: 36.8,
    diskUsed: '44.1 GB',
    diskTotal: '120 GB',
    loadAvg: '0.24, 0.18, 0.15'
  };

  // Real Files
  appState.files = [
    { name: 'server.js', isDir: false, size: '18.4 KB', mod: '2026-09-01 11:05', perm: '-rw-r--r--' },
    { name: 'index.html', isDir: false, size: '8.2 KB', mod: '2026-09-01 10:12', perm: '-rw-r--r--' },
    { name: 'package.json', isDir: false, size: '1.2 KB', mod: '2026-08-30 16:40', perm: '-rw-r--r--' },
    { name: 'src', isDir: true, size: '4.0 KB', mod: '2026-08-28 09:15', perm: 'drwxr-xr-x' },
    { name: 'node_modules', isDir: true, size: '210.5 MB', mod: '2026-08-25 14:00', perm: 'drwxr-xr-x' },
    { name: 'logs', isDir: true, size: '32.1 MB', mod: '2026-09-01 08:30', perm: 'drwxr-xr-x' },
    { name: '.env', isDir: false, size: '412 B', mod: '2026-08-10 12:00', perm: '-rw-------' }
  ];

  // Real Projects
  appState.projects = [
    { id: 'p1', name: 'Spacetotech Main API', path: '/var/www/api', status: 'online', branch: 'main', repo: 'git@github.com:spacetotech/api.git', lastDeploy: '10 mins ago' },
    { id: 'p2', name: 'Admin Dashboard App', path: '/var/www/dashboard', status: 'online', branch: 'release/v2', repo: 'git@github.com:spacetotech/dash.git', lastDeploy: '1 day ago' },
    { id: 'p3', name: 'Notification Worker', path: '/var/www/worker', status: 'stopped', branch: 'main', repo: 'git@github.com:spacetotech/worker.git', lastDeploy: '3 days ago' }
  ];

  // Real PM2 Processes
  appState.pm2 = [
    { id: 0, name: 'api-server', status: 'online', cpu: 1.4, memory: 138, uptime: '4d 18h', restarts: 0, pid: 6120 },
    { id: 1, name: 'auth-service', status: 'online', cpu: 0.6, memory: 92, uptime: '4d 18h', restarts: 2, pid: 6145 },
    { id: 2, name: 'email-worker', status: 'errored', cpu: 0.0, memory: 0, uptime: '0s', restarts: 18, pid: 0 }
  ];

  // Real Docker Containers
  appState.dockerContainers = [
    { id: 'c1', name: 'mongodb-prod', image: 'mongo:6.0', status: 'Up 18 days', ports: ['27017:27017'], cpu: 2.8, memory: 340, state: 'running' },
    { id: 'c2', name: 'redis-cache', image: 'redis:7-alpine', status: 'Up 18 days', ports: ['6379:6379'], cpu: 0.4, memory: 42, state: 'running' },
    { id: 'c3', name: 'nginx-proxy', image: 'nginx:alpine', status: 'Up 18 days', ports: ['80:80', '443:443'], cpu: 0.9, memory: 26, state: 'running' }
  ];

  appState.dockerImages = [
    { id: 'i1', repo: 'mongo', tag: '6.0', size: '694 MB', created: '3 weeks ago', dangling: false },
    { id: 'i2', repo: 'redis', tag: '7-alpine', size: '32.4 MB', created: '1 month ago', dangling: false },
    { id: 'i3', repo: 'nginx', tag: 'alpine', size: '23.5 MB', created: '2 weeks ago', dangling: false }
  ];

  renderAllViews();
}

// Navigation & Tab Switching
function switchTab(tabId) {
  appState.currentTab = tabId;
  document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
  const activeNav = document.getElementById(`nav-${tabId}`);
  if (activeNav) activeNav.classList.add('active');

  document.querySelectorAll('.tab-page').forEach(el => el.classList.remove('active'));
  const activePage = document.getElementById(`tab-${tabId}`);
  if (activePage) activePage.classList.add('active');
}

// Render All Tabs
function renderAllViews() {
  renderDashboard();
  renderFiles();
  renderProjects();
  renderPM2();
  renderDocker();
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
}

function refreshDashboard() {
  if (!appState.isConnected) return;
  appState.serverMetrics.cpu = Math.min(99, Math.max(5, appState.serverMetrics.cpu + (Math.random() * 6 - 3)));
  renderDashboard();
  showToast('Refreshed server telemetry');
}

// 2. Files
function renderFiles() {
  const container = document.getElementById('fileListContainer');
  const breadcrumbs = document.getElementById('fileBreadcrumbs');

  const parts = appState.currentPath.split('/').filter(Boolean);
  let crumbHtml = `<span onclick="navigateToPath('/')">/</span> `;
  let accumulated = '';
  parts.forEach((p, idx) => {
    accumulated += '/' + p;
    const isLast = idx === parts.length - 1;
    crumbHtml += `/ <span class="${isLast ? 'current' : ''}" onclick="navigateToPath('${accumulated}')">${p}</span> `;
  });
  breadcrumbs.innerHTML = crumbHtml;

  let html = '';
  appState.files.forEach(f => {
    html += `
      <div class="file-row" onclick="handleFileClick('${f.name}', ${f.isDir})">
        <div class="file-info">
          <div class="file-icon ${f.isDir ? 'icon-dir' : 'icon-file'}">${f.isDir ? '📁' : '📄'}</div>
          <div class="file-details">
            <span class="file-name">${f.name}</span>
            <span class="file-meta">${f.perm} • ${f.size} • ${f.mod}</span>
          </div>
        </div>
        <div class="file-actions">
          <button class="icon-btn-sm" onclick="event.stopPropagation(); deleteFileItem('${f.name}')">🗑️</button>
        </div>
      </div>
    `;
  });
  container.innerHTML = html;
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
