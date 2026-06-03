(function attachCore(window) {
  const RANGE_TO_MINUTES = {
    '5m': 5,
    '10m': 10,
    '30m': 30,
    '1j': 60,
    '24j': 24 * 60,
    '1mg': 24 * 60 * 7,
    '1bl': 24 * 60 * 30
  };

  const PARAM_CONFIG = {
    ph: {
      label: 'pH',
      unit: 'pH',
      color: '#8b5cf6',
      accentVar: 'var(--accent-purple)',
      decimals: 2,
      gradientId: 'chartGradPh',
      normalRange: device => ({ min: device.ph_min, max: device.ph_max }),
      getValue: row => row?.ph
    },
    tds: {
      label: 'TDS',
      unit: 'ppm',
      color: '#06b6d4',
      accentVar: 'var(--accent-cyan)',
      decimals: 0,
      gradientId: 'chartGradTds',
      normalRange: device => ({ min: device.tds_min, max: device.tds_max }),
      getValue: row => row?.tds
    },
    suhu: {
      label: 'Suhu',
      unit: '°C',
      color: '#f97316',
      accentVar: 'var(--accent-orange)',
      decimals: 1,
      gradientId: 'chartGradSuhu',
      normalRange: device => ({ min: device.temp_min, max: device.temp_max }),
      getValue: row => row?.temperature
    }
  };

  const state = {
    currentParam: 'ph',
    currentRange: '24j',
    deviceId: null,
    device: null,
    devices: [],
    latest: null,
    latestOnline: false,
    historyByRange: new Map(),
    alerts: [],
    seenAlertIds: new Set(),
    health: null,
    socket: null,
    chartMeta: null,
    refreshTimer: null,
    clockTimer: null,
    relativeTimer: null
  };

  const dom = {};
  const JAKARTA_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
  const jakartaTimeFormatter = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });

  function queryRequired(id) {
    const element = document.getElementById(id);
    if (!element) {
      throw new Error(`Elemen #${id} tidak ditemukan`);
    }
    return element;
  }

  function cacheDom() {
    [
      'liveClock',
      'connStatus',
      'mqttStatusBadge',
      'deviceIdDisplay',
      'notifToggle',
      'notifBadge',
      'notifDropdown',
      'phStatus',
      'phValue',
      'phTime',
      'phSparkline',
      'tdsStatus',
      'tdsValue',
      'tdsTime',
      'tdsSparkline',
      'suhuStatus',
      'suhuValue',
      'suhuTime',
      'suhuSparkline',
      'mainChart',
      'chartGrid',
      'chartArea',
      'chartAxes',
      'chartHoverGroup',
      'hoverLine',
      'hoverDot',
      'chartOverlay',
      'chartTooltip',
      'ttTime',
      'ttVal',
      'statCurrent',
      'statUnit',
      'statAvg',
      'statAvgBar',
      'statMin',
      'statMinTime',
      'statMax',
      'statMaxTime',
      'viewAllDataLink',
      'dataTableBody',
      'alertsBadge',
      'alertList',
      'toastContainer'
    ].forEach(id => {
      dom[id] = queryRequired(id);
    });

    dom.themeToggle = document.getElementById('themeToggle');
    dom.themeToggleIcon = document.getElementById('themeToggleIcon');
    dom.themeToggleLabel = document.getElementById('themeToggleLabel');
    dom.paramButtons = Array.from(document.querySelectorAll('#paramBtns [data-param]'));
    dom.rangeButtons = Array.from(document.querySelectorAll('#rangeBtns [data-range]'));
  }

  function getDeviceIdFromLocation() {
    const pathMatch = window.location.pathname.match(/^\/d\/([^/]+)$/);
    if (pathMatch) {
      return decodeURIComponent(pathMatch[1]);
    }

    const params = new URLSearchParams(window.location.search);
    return params.get('device');
  }

  function formatValue(param, value) {
    if (value == null || Number.isNaN(Number(value))) {
      return '-';
    }

    const config = PARAM_CONFIG[param];
    return Number(value).toFixed(config.decimals);
  }

  function parseStoredTimestamp(input) {
    if (!input) {
      return null;
    }

    if (input instanceof Date) {
      return Number.isNaN(input.getTime()) ? null : input;
    }

    const text = String(input).trim();
    if (!text) {
      return null;
    }

    const normalized = JAKARTA_TIMESTAMP_PATTERN.test(text)
      ? `${text.replace(' ', 'T')}+07:00`
      : text;

    const date = new Date(normalized);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function formatDateTime(date) {
    const parsedDate = parseStoredTimestamp(date);
    if (!parsedDate) {
      return '-';
    }

    const parts = jakartaTimeFormatter.formatToParts(parsedDate).reduce((acc, part) => {
      if (part.type !== 'literal') {
        acc[part.type] = part.value;
      }
      return acc;
    }, {});
    return `${parts.hour}:${parts.minute} WIB`;
  }

  function formatRelativeTime(input) {
    const date = parseStoredTimestamp(input);
    if (!date) {
      return '-';
    }

    const diffSeconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
    if (diffSeconds < 5) return 'baru saja';
    if (diffSeconds < 60) return `${diffSeconds} detik lalu`;

    const diffMinutes = Math.floor(diffSeconds / 60);
    if (diffMinutes < 60) return `${diffMinutes} menit lalu`;

    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) return `${diffHours} jam lalu`;

    const diffDays = Math.floor(diffHours / 24);
    return `${diffDays} hari lalu`;
  }

  function formatUptime(seconds) {
    const totalSeconds = Number(seconds) || 0;
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);

    if (days > 0) return `${days}h ${hours}j`;
    if (hours > 0) return `${hours}j ${minutes}m`;
    return `${minutes}m`;
  }

  function normalizeHistory(rows) {
    return rows
      .map(row => {
        const timestampText = row.timestamp || row.created_at;
        const time = parseStoredTimestamp(timestampText);
        if (!time) {
          return null;
        }
        return {
          ph: row.ph == null ? null : Number(row.ph),
          tds: row.tds == null ? null : Number(row.tds),
          temperature: row.temperature == null ? null : Number(row.temperature),
          time,
          timestamp: time.toISOString()
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.time - b.time);
  }

  function normalizeAlerts(rows) {
    return rows.map(row => {
      const normalizedParam = row.parameter === 'temperature' ? 'suhu' : row.parameter;
      const parameterLabel = normalizedParam === 'suhu' ? 'Suhu' : normalizedParam.toUpperCase();
      const unit = PARAM_CONFIG[normalizedParam].unit;
      const type = row.type === 'high' ? 'high' : 'low';
      const icon = type === 'high' ? '🔺' : '🔻';

      return {
        id: row.id,
        type,
        icon,
        msg: `${parameterLabel} ${type === 'high' ? 'di atas' : 'di bawah'} batas normal`,
        detail: `Nilai: ${formatValue(normalizedParam, row.value)} ${unit} | Ambang: ${row.threshold == null ? '-' : formatValue(normalizedParam, row.threshold)} ${unit}`,
        createdAt: row.created_at
      };
    });
  }

  function getCurrentHistory() {
    return state.historyByRange.get(state.currentRange) || [];
  }

  function getLatestRow() {
    const row = state.latest?.data;
    if (!row) return null;

    const createdAt = row.created_at || row.timestamp || state.latest?.timestamp;
    const time = createdAt ? parseStoredTimestamp(createdAt) : new Date();
    return {
      ph: row.ph == null ? null : Number(row.ph),
      tds: row.tds == null ? null : Number(row.tds),
      temperature: row.temperature == null ? null : Number(row.temperature),
      time,
      timestamp: time.toISOString()
    };
  }

  function getLatestValue(param) {
    const row = getLatestRow();
    if (!row) return null;
    return PARAM_CONFIG[param].getValue(row);
  }

  function getRangeDataset(history, param) {
    const getValue = PARAM_CONFIG[param].getValue;
    const dataset = history
      .map(item => ({ time: item.time, value: getValue(item) }))
      .filter(item => item.value != null);

    if (dataset.length >= 2) {
      return dataset;
    }

    if (dataset.length === 1) {
      const base = dataset[0];
      return [
        { time: new Date(base.time.getTime() - 60 * 1000), value: base.value },
        base
      ];
    }

    const latestValue = getLatestValue(param);
    if (latestValue != null) {
      const now = new Date();
      return [
        { time: new Date(now.getTime() - 60 * 1000), value: latestValue },
        { time: now, value: latestValue }
      ];
    }

    return [];
  }

  function getStatusClass(param, value) {
    if (value == null || !state.device) {
      return 'warning';
    }

    const range = PARAM_CONFIG[param].normalRange(state.device);
    if (value < range.min || value > range.max) {
      return 'danger';
    }

    return 'normal';
  }

  function getStatusText(statusClass) {
    if (statusClass === 'danger') return 'Kritis';
    if (statusClass === 'warning') return 'Perhatian';
    return 'Normal';
  }

  window.IotPond = {
    RANGE_TO_MINUTES,
    PARAM_CONFIG,
    state,
    dom,
    queryRequired,
    cacheDom,
    getDeviceIdFromLocation,
    formatValue,
    parseStoredTimestamp,
    formatDateTime,
    formatRelativeTime,
    formatUptime,
    normalizeHistory,
    normalizeAlerts,
    getCurrentHistory,
    getLatestRow,
    getLatestValue,
    getRangeDataset,
    getStatusClass,
    getStatusText
  };
})(window);
