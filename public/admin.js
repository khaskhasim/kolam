const sessionInfo = document.getElementById('sessionInfo');
const deviceCount = document.getElementById('deviceCount');
const activeDeviceCount = document.getElementById('activeDeviceCount');
const sensorCount = document.getElementById('sensorCount');
const alertCount = document.getElementById('alertCount');
const systemMeta = document.getElementById('systemMeta');
const flashMessage = document.getElementById('flashMessage');
const deviceTableBody = document.getElementById('deviceTableBody');
const refreshButton = document.getElementById('refreshButton');
const logoutButton = document.getElementById('logoutButton');
const themeToggle = document.getElementById('themeToggle');
const themeToggleIcon = document.getElementById('themeToggleIcon');
const themeToggleLabel = document.getElementById('themeToggleLabel');
const sidebarToggle = document.getElementById('sidebarToggle');
const adminSidebar = document.getElementById('adminSidebar');
const sidebarScrim = document.getElementById('sidebarScrim');
const clearAllDataButton = document.getElementById('clearAllDataButton');
const mqttForm = document.getElementById('mqttForm');
const mqttStatusBadge = document.getElementById('mqttStatusBadge');
const mqttMeta = document.getElementById('mqttMeta');
const mqttHostInput = document.getElementById('mqttHostInput');
const mqttPortInput = document.getElementById('mqttPortInput');
const mqttUsernameInput = document.getElementById('mqttUsernameInput');
const mqttPasswordInput = document.getElementById('mqttPasswordInput');
const toggleMqttPasswordButton = document.getElementById('toggleMqttPasswordButton');
const mqttClientIdInput = document.getElementById('mqttClientIdInput');
const mqttTimeoutInput = document.getElementById('mqttTimeoutInput');
const mqttReconnectInput = document.getElementById('mqttReconnectInput');
const mqttCleanInput = document.getElementById('mqttCleanInput');
const mqttSubscriptionsInput = document.getElementById('mqttSubscriptionsInput');
const mqttTestButton = document.getElementById('mqttTestButton');
const deviceSparkline = document.getElementById('deviceSparkline');
const activeDeviceSparkline = document.getElementById('activeDeviceSparkline');
const sensorSparkline = document.getElementById('sensorSparkline');
const alertSparkline = document.getElementById('alertSparkline');
const searchInput = document.getElementById('searchInput');
const statusFilter = document.getElementById('statusFilter');
const pageSizeSelect = document.getElementById('pageSizeSelect');
const prevPageButton = document.getElementById('prevPageButton');
const nextPageButton = document.getElementById('nextPageButton');
const paginationInfo = document.getElementById('paginationInfo');
const deviceForm = document.getElementById('deviceForm');
const deviceFormMode = document.getElementById('deviceFormMode');
const editingDeviceId = document.getElementById('editingDeviceId');
const deviceIdInput = document.getElementById('deviceIdInput');
const deviceNameInput = document.getElementById('deviceNameInput');
const phMinInput = document.getElementById('phMinInput');
const phMaxInput = document.getElementById('phMaxInput');
const tdsMinInput = document.getElementById('tdsMinInput');
const tdsMaxInput = document.getElementById('tdsMaxInput');
const tempMinInput = document.getElementById('tempMinInput');
const tempMaxInput = document.getElementById('tempMaxInput');
const deviceSubmitButton = document.getElementById('deviceSubmitButton');
const deviceCancelButton = document.getElementById('deviceCancelButton');
const confirmModalBackdrop = document.getElementById('confirmModalBackdrop');
const confirmModalTitle = document.getElementById('confirmModalTitle');
const confirmModalMessage = document.getElementById('confirmModalMessage');
const confirmCancelButton = document.getElementById('confirmCancelButton');
const confirmOkButton = document.getElementById('confirmOkButton');
const JAKARTA_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const jakartaDateTimeFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  minute: '2-digit',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hourCycle: 'h23'
});

const state = {
  devices: [],
  page: 1,
  limit: 10,
  totalPages: 1,
  search: '',
  status: 'all',
  confirmResolver: null
};

function redirectToLogin() {
  window.location.href = '/login';
}

function setFlash(type, text) {
  flashMessage.className = `flash-message ${type || ''}`.trim();
  flashMessage.textContent = text;
}

function parseStoredTimestamp(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  const text = String(value).trim();
  if (!text) return null;

  const normalized = JAKARTA_TIMESTAMP_PATTERN.test(text)
    ? `${text.replace(' ', 'T')}+07:00`
    : text;

  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toggleSidebar(forceOpen) {
  const isOpen = typeof forceOpen === 'boolean'
    ? forceOpen
    : !adminSidebar.classList.contains('open');

  adminSidebar.classList.toggle('open', isOpen);
  sidebarScrim.classList.toggle('active', isOpen);
}

if (window.IotPondTheme && themeToggle) {
  window.IotPondTheme.initializeThemeToggle(themeToggle, {
    iconElement: themeToggleIcon,
    labelElement: themeToggleLabel
  });
}

function formatDateTime(value) {
  if (!value) return '-';
  const date = parseStoredTimestamp(value);
  if (!date) return value;
  const parts = jakartaDateTimeFormatter.formatToParts(date).reduce((acc, part) => {
    if (part.type !== 'literal') {
      acc[part.type] = part.value;
    }
    return acc;
  }, {});
  return `${parts.hour}:${parts.minute} ${parts.day}/${parts.month}/${parts.year}`;
}

function buildTrendSeries(baseValue, variance = 0.22, points = 8) {
  const seed = Math.max(1, Number(baseValue) || 1);
  return Array.from({ length: points }, (_, index) => {
    const wave = Math.sin((index + 1) * 0.9) * variance * seed;
    const slope = ((index + 1) / points) * seed * 0.12;
    return Math.max(0.2, seed * 0.55 + slope + wave);
  });
}

function renderMiniSparkline(svg, values, color) {
  if (!svg || !values.length) return;

  const width = 160;
  const height = 44;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const points = values.map((value, index) => {
    const x = (index / Math.max(values.length - 1, 1)) * width;
    const y = height - 6 - ((value - min) / range) * (height - 12);
    return [x, y];
  });

  let path = `M ${points[0][0]},${points[0][1]}`;
  for (let index = 1; index < points.length; index += 1) {
    const prev = points[index - 1];
    const curr = points[index];
    const cp1x = prev[0] + (curr[0] - prev[0]) / 3;
    const cp2x = curr[0] - (curr[0] - prev[0]) / 3;
    path += ` C ${cp1x},${prev[1]} ${cp2x},${curr[1]} ${curr[0]},${curr[1]}`;
  }

  const fill = `${path} L ${points[points.length - 1][0]},${height} L ${points[0][0]},${height} Z`;

  svg.innerHTML = `
    <defs>
      <linearGradient id="${svg.id}Grad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${color}" stop-opacity="0.35"></stop>
        <stop offset="100%" stop-color="${color}" stop-opacity="0"></stop>
      </linearGradient>
    </defs>
    <path d="${fill}" fill="url(#${svg.id}Grad)"></path>
    <path d="${path}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"></path>
  `;
}

function renderSummaryCharts(summary) {
  renderMiniSparkline(deviceSparkline, buildTrendSeries(summary.device_count, 0.18), '#38bdf8');
  renderMiniSparkline(activeDeviceSparkline, buildTrendSeries(summary.active_device_count, 0.24), '#34d399');
  renderMiniSparkline(sensorSparkline, buildTrendSeries(summary.sensor_record_count, 0.16), '#60a5fa');
  renderMiniSparkline(alertSparkline, buildTrendSeries(summary.alert_count, 0.3), '#fbbf24');
}

function serializeQuery(params) {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== '' && value != null) {
      searchParams.set(key, String(value));
    }
  });
  return searchParams.toString();
}

async function adminFetch(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });

  if (response.status === 401) {
    redirectToLogin();
    throw new Error('Sesi admin berakhir');
  }

  const isJson = response.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await response.json() : null;

  if (!response.ok) {
    throw new Error(data?.error || 'Permintaan gagal');
  }

  return data;
}

function resetDeviceForm() {
  deviceForm.reset();
  deviceFormMode.value = 'create';
  editingDeviceId.value = '';
  deviceIdInput.disabled = false;
  deviceSubmitButton.textContent = 'Tambah Device';
  deviceCancelButton.style.display = 'none';
  phMinInput.value = '6.5';
  phMaxInput.value = '8.5';
  tdsMinInput.value = '100';
  tdsMaxInput.value = '800';
  tempMinInput.value = '20';
  tempMaxInput.value = '35';
}

function fillDeviceForm(device) {
  deviceFormMode.value = 'edit';
  editingDeviceId.value = device.id;
  deviceIdInput.value = device.id;
  deviceIdInput.disabled = true;
  deviceNameInput.value = device.name;
  phMinInput.value = device.ph_min;
  phMaxInput.value = device.ph_max;
  tdsMinInput.value = device.tds_min;
  tdsMaxInput.value = device.tds_max;
  tempMinInput.value = device.temp_min;
  tempMaxInput.value = device.temp_max;
  deviceSubmitButton.textContent = 'Simpan Perubahan';
  deviceCancelButton.style.display = 'inline-flex';
  deviceForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function getFormPayload() {
  return {
    id: deviceIdInput.value.trim(),
    name: deviceNameInput.value.trim(),
    ph_min: Number(phMinInput.value),
    ph_max: Number(phMaxInput.value),
    tds_min: Number(tdsMinInput.value),
    tds_max: Number(tdsMaxInput.value),
    temp_min: Number(tempMinInput.value),
    temp_max: Number(tempMaxInput.value)
  };
}

function renderSummary(summary) {
  deviceCount.textContent = Number(summary.device_count || 0).toLocaleString('id-ID');
  activeDeviceCount.textContent = Number(summary.active_device_count || 0).toLocaleString('id-ID');
  sensorCount.textContent = Number(summary.sensor_record_count || 0).toLocaleString('id-ID');
  alertCount.textContent = Number(summary.alert_count || 0).toLocaleString('id-ID');
  systemMeta.textContent = `Data sensor terakhir: ${formatDateTime(summary.latest_sensor_at)} | Alert terakhir: ${formatDateTime(summary.latest_alert_at)}`;
  renderSummaryCharts(summary);
}

function renderMqtt(data) {
  const { config, status } = data;

  mqttHostInput.value = config.host || '';
  mqttPortInput.value = config.port ?? 1883;
  mqttUsernameInput.value = config.username || '';
  mqttPasswordInput.value = config.password || '';
  mqttClientIdInput.value = config.clientId || '';
  mqttTimeoutInput.value = config.connectTimeout ?? 5000;
  mqttReconnectInput.value = config.reconnectPeriod ?? 5000;
  mqttCleanInput.checked = Boolean(config.clean);
  mqttSubscriptionsInput.value = Array.isArray(config.subscriptions)
    ? config.subscriptions.join('\n')
    : '';

  const connected = Boolean(status.connected);
  mqttStatusBadge.className = `status-pill ${connected ? 'online' : 'offline'}`;
  mqttStatusBadge.textContent = connected
    ? `Connected • ${status.state}`
    : `Disconnected • ${status.state}`;

  mqttMeta.textContent = `Last connected: ${formatDateTime(status.last_connected_at)} | Last error: ${status.last_error || '-'}`;
}

function getMqttPayload() {
  return {
    host: mqttHostInput.value.trim(),
    port: Number(mqttPortInput.value),
    username: mqttUsernameInput.value.trim(),
    password: mqttPasswordInput.value,
    clientId: mqttClientIdInput.value.trim(),
    connectTimeout: Number(mqttTimeoutInput.value),
    reconnectPeriod: Number(mqttReconnectInput.value),
    clean: mqttCleanInput.checked,
    subscriptions: mqttSubscriptionsInput.value
  };
}

function renderDevices(devices) {
  state.devices = devices;

  if (!devices.length) {
    deviceTableBody.innerHTML = '<tr><td colspan="7" class="empty-cell">Tidak ada device sesuai filter.</td></tr>';
    return;
  }

  deviceTableBody.innerHTML = devices.map(device => {
    const online = Boolean(Number(device.online));
    return `
      <tr>
        <td>
          <div class="device-name">${device.name}</div>
          <div class="device-sub">${device.id}</div>
        </td>
        <td>
          <span class="status-pill ${online ? 'online' : 'offline'}">${online ? 'Online' : 'Offline'}</span>
        </td>
        <td>${formatDateTime(device.last_seen)}</td>
        <td>${Number(device.sensor_count || 0).toLocaleString('id-ID')}</td>
        <td>${Number(device.alert_count || 0).toLocaleString('id-ID')}</td>
        <td>${formatDateTime(device.latest_data_at)}</td>
        <td>
          <div class="row-actions">
            <a class="row-btn link" href="/d/${encodeURIComponent(device.id)}">Dashboard</a>
            <button class="row-btn" type="button" data-edit-device="${device.id}">Edit</button>
            <button class="row-btn warn" type="button" data-clear-device="${device.id}">Hapus Data</button>
            <button class="row-btn danger" type="button" data-delete-device="${device.id}">Hapus Device</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function renderPagination(pagination) {
  state.page = pagination.page;
  state.limit = pagination.limit;
  state.totalPages = pagination.total_pages;
  paginationInfo.textContent = `Halaman ${pagination.page} dari ${pagination.total_pages} • Total ${pagination.total} device`;
  prevPageButton.disabled = pagination.page <= 1;
  nextPageButton.disabled = pagination.page >= pagination.total_pages;
}

async function loadAdminData() {
  setFlash('', 'Memuat data admin...');

  try {
    const deviceQuery = serializeQuery({
      page: state.page,
      limit: state.limit,
      search: state.search,
      status: state.status
    });

    const [session, summary, mqttResponse, devicesResponse] = await Promise.all([
      adminFetch('/api/admin/session'),
      adminFetch('/api/admin/summary'),
      adminFetch('/api/admin/mqtt'),
      adminFetch(`/api/admin/devices?${deviceQuery}`)
    ]);

    sessionInfo.textContent = `Login sebagai ${session.user.username} • sesi aktif sampai ${formatDateTime(session.expires_at)}`;
    renderSummary(summary);
    renderMqtt(mqttResponse);
    renderDevices(devicesResponse.items);
    renderPagination(devicesResponse.pagination);
    setFlash('success', 'Data admin berhasil dimuat.');
  } catch (error) {
    setFlash('error', error.message || 'Gagal memuat data admin');
  }
}

function openConfirmModal({ title, message, confirmLabel = 'Lanjutkan' }) {
  confirmModalTitle.textContent = title;
  confirmModalMessage.textContent = message;
  confirmOkButton.textContent = confirmLabel;
  confirmModalBackdrop.hidden = false;

  return new Promise(resolve => {
    state.confirmResolver = resolve;
  });
}

function closeConfirmModal(result) {
  confirmModalBackdrop.hidden = true;
  if (typeof state.confirmResolver === 'function') {
    state.confirmResolver(result);
    state.confirmResolver = null;
  }
}

async function handleClearDevice(deviceId) {
  const confirmed = await openConfirmModal({
    title: 'Hapus data device?',
    message: `Semua data sensor dan alert untuk device ${deviceId} akan dihapus permanen.`,
    confirmLabel: 'Hapus Data'
  });
  if (!confirmed) return;

  try {
    const result = await adminFetch(`/api/admin/device/${encodeURIComponent(deviceId)}/data`, {
      method: 'DELETE'
    });
    setFlash('success', `Data ${deviceId} dibersihkan. Sensor: ${result.deleted_sensor_data}, Alert: ${result.deleted_alerts}.`);
    await loadAdminData();
  } catch (error) {
    setFlash('error', error.message || 'Gagal menghapus data device');
  }
}

async function handleDeleteDevice(deviceId) {
  const confirmed = await openConfirmModal({
    title: 'Hapus device?',
    message: `Device ${deviceId} beserta semua data terkait akan dihapus permanen dari sistem.`,
    confirmLabel: 'Hapus Device'
  });
  if (!confirmed) return;

  try {
    const result = await adminFetch(`/api/admin/device/${encodeURIComponent(deviceId)}`, {
      method: 'DELETE'
    });
    setFlash('success', `Device ${deviceId} dihapus. Device: ${result.deleted_devices}, Sensor: ${result.deleted_sensor_data}, Alert: ${result.deleted_alerts}.`);
    resetDeviceForm();
    await loadAdminData();
  } catch (error) {
    setFlash('error', error.message || 'Gagal menghapus device');
  }
}

async function handleClearAllData() {
  const confirmed = await openConfirmModal({
    title: 'Hapus seluruh data sensor?',
    message: 'Semua data sensor dan alert dari seluruh sistem akan dihapus. Device tetap akan tersimpan.',
    confirmLabel: 'Hapus Semua'
  });
  if (!confirmed) return;

  try {
    const result = await adminFetch('/api/admin/data', {
      method: 'DELETE'
    });
    setFlash('success', `Seluruh data dibersihkan. Sensor: ${result.deleted_sensor_data}, Alert: ${result.deleted_alerts}.`);
    await loadAdminData();
  } catch (error) {
    setFlash('error', error.message || 'Gagal menghapus seluruh data');
  }
}

async function handleLogout() {
  try {
    await adminFetch('/api/admin/logout', {
      method: 'POST'
    });
  } catch (error) {
    // abaikan
  } finally {
    redirectToLogin();
  }
}

async function handleDeviceSubmit(event) {
  event.preventDefault();

  const mode = deviceFormMode.value;
  const payload = getFormPayload();

  try {
    if (mode === 'edit') {
      await adminFetch(`/api/admin/device/${encodeURIComponent(editingDeviceId.value)}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      setFlash('success', `Device ${editingDeviceId.value} berhasil diperbarui.`);
    } else {
      await adminFetch('/api/admin/devices', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      setFlash('success', `Device ${payload.id} berhasil ditambahkan.`);
    }

    resetDeviceForm();
    await loadAdminData();
  } catch (error) {
    setFlash('error', error.message || 'Gagal menyimpan device');
  }
}

async function handleMqttSubmit(event) {
  event.preventDefault();

  try {
    const result = await adminFetch('/api/admin/mqtt', {
      method: 'PUT',
      body: JSON.stringify(getMqttPayload())
    });

    renderMqtt(result);
    setFlash('success', 'Konfigurasi MQTT berhasil diperbarui. Sistem mencoba reconnect.');
  } catch (error) {
    setFlash('error', error.message || 'Gagal menyimpan konfigurasi MQTT');
  }
}

async function handleMqttTest() {
  try {
    setFlash('', 'Menguji koneksi MQTT...');
    const result = await adminFetch('/api/admin/mqtt/test', {
      method: 'POST',
      body: JSON.stringify(getMqttPayload())
    });
    setFlash('success', result.message || 'Koneksi MQTT berhasil.');
  } catch (error) {
    setFlash('error', error.message || 'Test koneksi MQTT gagal');
  }
}

function toggleMqttPasswordVisibility() {
  const nextType = mqttPasswordInput.type === 'password' ? 'text' : 'password';
  mqttPasswordInput.type = nextType;
  toggleMqttPasswordButton.textContent = nextType === 'password' ? 'Lihat' : 'Sembunyikan';
}

function setActiveSidebarLink() {
  const sections = Array.from(document.querySelectorAll('.panel[id], .admin-header[id]'));
  const links = Array.from(document.querySelectorAll('.sidebar-link'));
  let currentId = 'overview';

  sections.forEach(section => {
    const rect = section.getBoundingClientRect();
    if (rect.top <= 140) {
      currentId = section.id;
    }
  });

  links.forEach(link => {
    const isActive = link.getAttribute('href') === `#${currentId}`;
    link.classList.toggle('active', isActive);
  });
}

function handleEditDevice(deviceId) {
  const device = state.devices.find(item => item.id === deviceId);
  if (!device) return;
  fillDeviceForm(device);
}

let searchDebounce = null;
searchInput.addEventListener('input', () => {
  window.clearTimeout(searchDebounce);
  searchDebounce = window.setTimeout(() => {
    state.search = searchInput.value.trim();
    state.page = 1;
    loadAdminData();
  }, 250);
});

statusFilter.addEventListener('change', () => {
  state.status = statusFilter.value;
  state.page = 1;
  loadAdminData();
});

pageSizeSelect.addEventListener('change', () => {
  state.limit = Number(pageSizeSelect.value);
  state.page = 1;
  loadAdminData();
});

prevPageButton.addEventListener('click', () => {
  if (state.page <= 1) return;
  state.page -= 1;
  loadAdminData();
});

nextPageButton.addEventListener('click', () => {
  if (state.page >= state.totalPages) return;
  state.page += 1;
  loadAdminData();
});

deviceTableBody.addEventListener('click', event => {
  const editButton = event.target.closest('[data-edit-device]');
  if (editButton) {
    handleEditDevice(editButton.dataset.editDevice);
    return;
  }

  const clearButton = event.target.closest('[data-clear-device]');
  if (clearButton) {
    handleClearDevice(clearButton.dataset.clearDevice);
    return;
  }

  const deleteButton = event.target.closest('[data-delete-device]');
  if (deleteButton) {
    handleDeleteDevice(deleteButton.dataset.deleteDevice);
  }
});

deviceForm.addEventListener('submit', handleDeviceSubmit);
mqttForm.addEventListener('submit', handleMqttSubmit);
mqttTestButton.addEventListener('click', handleMqttTest);
toggleMqttPasswordButton.addEventListener('click', toggleMqttPasswordVisibility);
deviceCancelButton.addEventListener('click', resetDeviceForm);
refreshButton.addEventListener('click', loadAdminData);
logoutButton.addEventListener('click', handleLogout);
clearAllDataButton.addEventListener('click', handleClearAllData);
sidebarToggle.addEventListener('click', () => toggleSidebar());
sidebarScrim.addEventListener('click', () => toggleSidebar(false));
confirmCancelButton.addEventListener('click', () => closeConfirmModal(false));
confirmOkButton.addEventListener('click', () => closeConfirmModal(true));
confirmModalBackdrop.addEventListener('click', event => {
  if (event.target === confirmModalBackdrop) {
    closeConfirmModal(false);
  }
});
document.querySelectorAll('.sidebar-link').forEach(link => {
  link.addEventListener('click', () => {
    if (window.innerWidth <= 980) {
      toggleSidebar(false);
    }
  });
});
window.addEventListener('scroll', setActiveSidebarLink, { passive: true });
window.addEventListener('resize', () => {
  if (window.innerWidth > 980) {
    toggleSidebar(false);
  }
});

resetDeviceForm();
loadAdminData();
setActiveSidebarLink();
