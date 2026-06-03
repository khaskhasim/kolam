(function attachUi(window) {
  const pond = window.IotPond;
  const {
    PARAM_CONFIG,
    state,
    dom,
    formatDateTime,
    formatRelativeTime,
    formatValue,
    getCurrentHistory,
    getLatestRow,
    getStatusClass,
    getStatusText
  } = pond;
  const jakartaClockFormatter = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  });

  function showToast(type, title, msg) {
    const icons = { success: '✅', warning: '⚠️', danger: '❌', info: 'ℹ️' };
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `
      <div class="toast-icon">${icons[type] || 'ℹ️'}</div>
      <div class="toast-body">
        <div class="toast-title">${title}</div>
        <div class="toast-msg">${msg}</div>
      </div>
    `;
    dom.toastContainer.appendChild(toast);

    window.setTimeout(() => {
      toast.style.animation = 'toastOut 0.3s ease forwards';
      window.setTimeout(() => toast.remove(), 300);
    }, 3500);
  }

  function setStatusBadge(element, statusClass) {
    element.className = `status-badge ${statusClass}`;
    element.innerHTML = `<div class="pulse-dot"></div>${getStatusText(statusClass)}`;
  }

  function updateClock() {
    const now = new Date();
    dom.liveClock.textContent = jakartaClockFormatter.format(now).replaceAll('.', ':');
  }

  function renderDeviceIdentity() {
    const id = state.device?.id || state.deviceId || 'KOLAM-001';
    dom.deviceIdDisplay.textContent = id;
    document.title = `iotPond — ${id}`;
  }

  function renderConnectionStatus() {
    const mqttConnected = Boolean(state.health?.mqtt);
    const mqttBackground = mqttConnected ? 'var(--success-bg)' : 'var(--warning-bg)';
    const mqttColor = mqttConnected ? 'var(--success)' : 'var(--warning)';
    const mqttBorder = mqttConnected ? 'rgba(16,185,129,0.2)' : 'rgba(245,158,11,0.2)';

    dom.mqttStatusBadge.style.background = mqttBackground;
    dom.mqttStatusBadge.style.color = mqttColor;
    dom.mqttStatusBadge.style.borderColor = mqttBorder;
    dom.mqttStatusBadge.innerHTML = `<div class="conn-dot" style="background:${mqttColor}"></div>${mqttConnected ? 'MQTT Terhubung' : 'MQTT Terputus'}`;
  }

  function renderSensorCards() {
    const latestRow = getLatestRow();
    const latestTime = latestRow?.time || null;

    ['ph', 'tds', 'suhu'].forEach(param => {
      const value = param === 'suhu' ? latestRow?.temperature : latestRow?.[param];
      dom[`${param}Value`].textContent = value == null ? '--' : formatValue(param, value);
      dom[`${param}Time`].textContent = latestTime ? formatRelativeTime(latestTime) : 'Belum ada data';
      setStatusBadge(dom[`${param}Status`], getStatusClass(param, value));
    });
  }

  function renderTable() {
    const rows = [...getCurrentHistory()].reverse().slice(0, 8);
    if (rows.length === 0) {
      dom.dataTableBody.innerHTML = `
        <tr>
          <td colspan="5" style="text-align:center;color:var(--text-muted);font-family:Inter,sans-serif;">Belum ada data sensor.</td>
        </tr>
      `;
      return;
    }

    dom.dataTableBody.innerHTML = rows.map(row => {
      const phStatus = getStatusClass('ph', row.ph);
      const tdsStatus = getStatusClass('tds', row.tds);
      const suhuStatus = getStatusClass('suhu', row.temperature);
      const status = [phStatus, tdsStatus, suhuStatus].includes('danger')
        ? 'danger'
        : [phStatus, tdsStatus, suhuStatus].includes('warning')
          ? 'warning'
          : 'normal';

      return `
        <tr>
          <td>${formatDateTime(row.time)}</td>
          <td>${row.ph == null ? '-' : formatValue('ph', row.ph)}</td>
          <td>${row.tds == null ? '-' : formatValue('tds', row.tds)}</td>
          <td>${row.temperature == null ? '-' : formatValue('suhu', row.temperature)}</td>
          <td><span class="table-status ${status}">${getStatusText(status)}</span></td>
        </tr>
      `;
    }).join('');
  }

  function renderNotifications() {
    const alerts = state.alerts.slice(0, 10);
    dom.notifBadge.textContent = alerts.length;
    dom.alertsBadge.textContent = alerts.length > 0 ? `${alerts.length} Baru` : '0 Baru';

    if (dom.navAlertBadge) {
      dom.navAlertBadge.textContent = String(alerts.length);
    }

    if (alerts.length === 0) {
      dom.notifDropdown.innerHTML = `
        <div class="notif-header">Notifikasi Terbaru</div>
        <div class="notif-item">
          <div class="notif-icon">✅</div>
          <div>
            <div class="notif-msg">Belum ada alert aktif</div>
            <div class="notif-time">Sistem stabil</div>
          </div>
        </div>
      `;
      return;
    }

    dom.notifDropdown.innerHTML = `
      <div class="notif-header">Notifikasi Terbaru</div>
      ${alerts.map(alert => `
        <div class="notif-item ${alert.type}">
          <div class="notif-icon">${alert.icon}</div>
          <div>
            <div class="notif-msg">${alert.msg}</div>
            <div class="notif-time">${formatRelativeTime(alert.createdAt)}</div>
          </div>
        </div>
      `).join('')}
    `;
  }

  function renderAlerts() {
    if (state.alerts.length === 0) {
      dom.alertList.innerHTML = `<div class="empty-alerts"><div class="icon">✅</div><p>Semua parameter normal</p></div>`;
      renderNotifications();
      return;
    }

    dom.alertList.innerHTML = state.alerts.map(alert => `
      <div class="alert-item ${alert.type}" data-alert-id="${alert.id}">
        <div class="alert-icon-wrap">${alert.icon}</div>
        <div class="alert-content">
          <div class="alert-msg">${alert.msg}</div>
          <div class="alert-detail">${alert.detail}</div>
          <div class="alert-time">${formatRelativeTime(alert.createdAt)}</div>
        </div>
        <button class="alert-dismiss" type="button" data-dismiss-alert="${alert.id}" aria-label="Tutup notifikasi">✕</button>
      </div>
    `).join('');

    renderNotifications();
  }

  function refreshRelativeTimestamps() {
    renderSensorCards();
    renderAlerts();
  }

  function renderAll() {
    renderDeviceIdentity();
    renderConnectionStatus();
    renderSensorCards();
    pond.renderSparklines();
    pond.renderChart();
    renderTable();
    renderAlerts();
  }

  pond.showToast = showToast;
  pond.setStatusBadge = setStatusBadge;
  pond.updateClock = updateClock;
  pond.renderDeviceIdentity = renderDeviceIdentity;
  pond.renderConnectionStatus = renderConnectionStatus;
  pond.renderSensorCards = renderSensorCards;
  pond.renderTable = renderTable;
  pond.renderNotifications = renderNotifications;
  pond.renderAlerts = renderAlerts;
  pond.refreshRelativeTimestamps = refreshRelativeTimestamps;
  pond.renderAll = renderAll;
})(window);
