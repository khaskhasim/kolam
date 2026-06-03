(function attachApp(window) {
  const pond = window.IotPond;
  const {
    RANGE_TO_MINUTES,
    state,
    dom,
    cacheDom,
    getDeviceIdFromLocation,
    showToast,
    refreshAlerts,
    refreshCoreData,
    fetchHistoryForRange
  } = pond;

  function mergeIncomingHistoryRow(row) {
    Object.keys(RANGE_TO_MINUTES).forEach(range => {
      const history = state.historyByRange.get(range);
      if (!history) return;

      const cutoff = Date.now() - (RANGE_TO_MINUTES[range] * 60 * 1000);
      const nextHistory = history
        .filter(item => item.time.getTime() >= cutoff)
        .concat(row)
        .sort((a, b) => a.time - b.time);

      state.historyByRange.set(range, nextHistory);
    });
  }

  function rememberCurrentAlerts() {
    state.alerts.forEach(alert => {
      if (alert?.id != null) {
        state.seenAlertIds.add(String(alert.id));
      }
    });
  }

  function handleIncomingSensorData(payload) {
    if (!payload || payload.device_id !== state.deviceId) {
      return;
    }

    const timestamp = payload.timestamp || new Date().toISOString();
    const time = new Date(timestamp);
    const row = {
      ph: payload.ph == null ? null : Number(payload.ph),
      tds: payload.tds == null ? null : Number(payload.tds),
      temperature: payload.temperature == null ? null : Number(payload.temperature),
      time,
      timestamp: time.toISOString()
    };

    state.latest = {
      device: state.device,
      data: {
        ph: row.ph,
        tds: row.tds,
        temperature: row.temperature,
        created_at: row.timestamp
      },
      online: true
    };
    state.latestOnline = true;
    mergeIncomingHistoryRow(row);
    pond.renderAll();
  }

  async function handleIncomingAlerts(payload) {
    if (!Array.isArray(payload) || payload.length === 0) {
      return;
    }

    await refreshAlerts();
    const unseenAlerts = state.alerts.filter(alert => {
      if (alert?.id == null) {
        return false;
      }
      return !state.seenAlertIds.has(String(alert.id));
    });

    if (unseenAlerts.length > 0) {
      showToast('warning', 'Alert Baru', `Terdapat ${unseenAlerts.length} alert baru dari sensor.`);
      unseenAlerts.forEach(alert => {
        state.seenAlertIds.add(String(alert.id));
      });
    }

    pond.renderAlerts();
  }

  function bindSocket() {
    if (typeof window.io !== 'function') {
      return;
    }

    state.socket = window.io();
    state.socket.on('connect', () => {
      state.socket.emit('join-device', state.deviceId);
    });
    state.socket.on('sensor-data', handleIncomingSensorData);
    state.socket.on('alert', handleIncomingAlerts);
  }

  function unbindSocket() {
    if (!state.socket) return;
    state.socket.emit('leave-device', state.deviceId);
    state.socket.disconnect();
    state.socket = null;
  }

  function toggleNotifDropdown() {
    dom.notifDropdown.classList.toggle('open');
  }

  async function copyDeviceId() {
    const text = state.deviceId || dom.deviceIdDisplay.textContent.trim();

    try {
      await navigator.clipboard.writeText(text);
      showToast('success', 'Disalin!', `${text} berhasil disalin ke clipboard`);
    } catch (error) {
      showToast('info', 'Device ID', text);
    }
  }

  function hideDropdownsOnOutsideClick(event) {
    if (!event.target.closest('.dropdown-wrapper')) {
      document.querySelectorAll('.dropdown-menu').forEach(menu => menu.classList.remove('open'));
    }
  }

  function dismissAlert(alertId) {
    const target = dom.alertList.querySelector(`[data-alert-id="${alertId}"]`);
    if (!target) return;

    target.classList.add('dismissing');
    window.setTimeout(() => {
      state.alerts = state.alerts.filter(alert => String(alert.id) !== String(alertId));
      pond.renderAlerts();
    }, 300);
  }

  function setActiveButtons() {
    dom.paramButtons.forEach(button => {
      const isActive = button.dataset.param === state.currentParam;
      button.className = 'btn-toggle';
      if (isActive) {
        button.classList.add(`${state.currentParam}-active`);
      }
    });

    dom.rangeButtons.forEach(button => {
      button.classList.toggle('active', button.dataset.range === state.currentRange);
    });
  }

  function handleParamChange(param) {
    if (!pond.PARAM_CONFIG[param]) return;
    state.currentParam = param;
    setActiveButtons();
    pond.renderChart();
  }

  async function handleRangeChange(range) {
    if (!RANGE_TO_MINUTES[range]) return;
    state.currentRange = range;
    setActiveButtons();

    if (!state.historyByRange.has(range)) {
      await fetchHistoryForRange(range);
    }

    pond.renderSparklines();
    pond.renderChart();
    pond.renderTable();
  }

  function bindEvents() {
    if (window.IotPondTheme && dom.themeToggle) {
      window.IotPondTheme.initializeThemeToggle(dom.themeToggle, {
        iconElement: dom.themeToggleIcon,
        labelElement: dom.themeToggleLabel
      });
    }

    dom.deviceIdDisplay.addEventListener('click', copyDeviceId);
    dom.deviceIdDisplay.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        copyDeviceId();
      }
    });

    dom.notifToggle.addEventListener('click', toggleNotifDropdown);
    document.addEventListener('click', hideDropdownsOnOutsideClick);

    dom.paramButtons.forEach(button => {
      button.addEventListener('click', () => {
        handleParamChange(button.dataset.param);
      });
    });

    dom.rangeButtons.forEach(button => {
      button.addEventListener('click', () => {
        handleRangeChange(button.dataset.range);
      });
    });

    dom.viewAllDataLink.addEventListener('click', event => {
      event.preventDefault();
      showToast('info', 'Tabel Data', 'Menampilkan 8 data terbaru dari backend.');
    });

    dom.mainChart.addEventListener('mousemove', pond.handleChartHover);
    dom.mainChart.addEventListener('mouseleave', pond.hideTooltip);

    dom.alertList.addEventListener('click', event => {
      const dismissButton = event.target.closest('[data-dismiss-alert]');
      if (!dismissButton) return;
      dismissAlert(dismissButton.dataset.dismissAlert);
    });

    window.addEventListener('resize', () => {
      pond.renderChart();
    });
  }

  async function initializeState() {
    state.devices = await pond.api.getDevices();

    const requestedDeviceId = getDeviceIdFromLocation();
    const matchedDevice = state.devices.find(device => device.id === requestedDeviceId);
    const preferredDevice = state.devices.find(device => device.last_seen) || state.devices[0];

    state.deviceId = matchedDevice?.id || preferredDevice?.id || requestedDeviceId || 'KOLAM-001';

    if (!matchedDevice && state.deviceId) {
      const nextUrl = `/d/${encodeURIComponent(state.deviceId)}`;
      if (window.location.pathname !== nextUrl) {
        window.history.replaceState({}, '', nextUrl);
      }
    }

    await refreshCoreData();
    rememberCurrentAlerts();
  }

  function startTimers() {
    pond.updateClock();
    pond.refreshRelativeTimestamps();

    state.clockTimer = window.setInterval(pond.updateClock, 1000);
    state.relativeTimer = window.setInterval(pond.refreshRelativeTimestamps, 1000);
    state.refreshTimer = window.setInterval(async () => {
      try {
        await refreshCoreData();
        rememberCurrentAlerts();
        pond.renderAll();
      } catch (error) {
        console.error(error);
      }
    }, 30000);
  }

  async function init() {
    cacheDom();
    bindEvents();
    setActiveButtons();

    try {
      await initializeState();
      pond.renderAll();
      bindSocket();
      startTimers();
    } catch (error) {
      console.error(error);
      showToast('danger', 'Gagal Memuat Dashboard', 'Tidak bisa mengambil data dari backend.');
      dom.mqttStatusBadge.style.background = 'var(--danger-bg)';
      dom.mqttStatusBadge.style.color = 'var(--danger)';
      dom.mqttStatusBadge.style.borderColor = 'rgba(239,68,68,0.2)';
      dom.mqttStatusBadge.innerHTML = '<div class="conn-dot" style="background:var(--danger)"></div>MQTT Terputus';
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
