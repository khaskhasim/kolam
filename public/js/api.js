(function attachApi(window) {
  const pond = window.IotPond;
  const { RANGE_TO_MINUTES, state, normalizeHistory, normalizeAlerts } = pond;

  const api = {
    async getJson(url) {
      const response = await fetch(url, {
        headers: { Accept: 'application/json' }
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} untuk ${url}`);
      }

      return response.json();
    },

    getDevices() {
      return api.getJson('/api/devices');
    },

    getHealth() {
      return api.getJson('/api/health');
    },

    getLatest(deviceId) {
      return api.getJson(`/api/device/${encodeURIComponent(deviceId)}/latest`);
    },

    getHistory(deviceId, minutes) {
      return api.getJson(`/api/device/${encodeURIComponent(deviceId)}/history?minutes=${minutes}`);
    },

    getAlerts(deviceId, limit = 20) {
      return api.getJson(`/api/device/${encodeURIComponent(deviceId)}/alerts?limit=${limit}`);
    }
  };

  async function fetchHistoryForRange(range) {
    const minutes = RANGE_TO_MINUTES[range];
    const history = normalizeHistory(await api.getHistory(state.deviceId, minutes));
    state.historyByRange.set(range, history);
    return history;
  }

  async function refreshAlerts() {
    const alerts = await api.getAlerts(state.deviceId, 20);
    state.alerts = normalizeAlerts(alerts);
  }

  async function refreshCoreData({ includeCurrentRange = true } = {}) {
    const [health, latest] = await Promise.all([
      api.getHealth(),
      api.getLatest(state.deviceId)
    ]);

    state.health = health;
    state.latest = latest;
    state.device = latest.device;
    state.latestOnline = latest.online;

    const rangesToFetch = new Set(['24j']);
    if (includeCurrentRange) {
      rangesToFetch.add(state.currentRange);
    }

    await Promise.all(Array.from(rangesToFetch).map(range => fetchHistoryForRange(range)));
    await refreshAlerts();
  }

  pond.api = api;
  pond.fetchHistoryForRange = fetchHistoryForRange;
  pond.refreshAlerts = refreshAlerts;
  pond.refreshCoreData = refreshCoreData;
})(window);
