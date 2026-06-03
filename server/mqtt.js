// =====================================================
// MQTT MODULE
// =====================================================

const mqtt = require('mqtt');
const db = require('./db');

function getEnvNumber(name, fallback) {
    const value = Number(process.env[name]);
    return Number.isFinite(value) ? value : fallback;
}

function getEnvBoolean(name, fallback) {
    const value = process.env[name];
    if (value == null || value === '') {
        return fallback;
    }

    return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

function getEnvSubscriptions() {
    const raw = process.env.MQTT_SUBSCRIPTIONS;
    if (!raw) {
        return ['sensor/phtds/data', 'sensor/phtds/status'];
    }

    return raw
        .split(/[\n,]/)
        .map(topic => topic.trim())
        .filter(Boolean);
}

// Konfigurasi MQTT
const MQTT_CONFIG = {
    host: process.env.MQTT_HOST || '',
    port: getEnvNumber('MQTT_PORT', 1883),
    username: process.env.MQTT_USERNAME ?? '',
    password: process.env.MQTT_PASSWORD ?? '',
    clientId: process.env.MQTT_CLIENT_ID || ('iotpond_server_' + Math.random().toString(16).substr(2, 8)),
    clean: getEnvBoolean('MQTT_CLEAN', true),
    connectTimeout: getEnvNumber('MQTT_CONNECT_TIMEOUT', 5000),
    reconnectPeriod: getEnvNumber('MQTT_RECONNECT_PERIOD', 5000)
};
const FORCE_MQTT_CONFIG_FROM_ENV = getEnvBoolean('MQTT_FORCE_CONFIG', false);

let client = null;
let onDataCallback = null;
let connectionState = 'disconnected';
let lastError = null;
let lastConnectedAt = null;
let subscriptions = getEnvSubscriptions();
let persistedConfigLoaded = false;

function normalizeConfig(input = {}) {
    return {
        host: typeof input.host === 'string' && input.host.trim()
            ? input.host.trim()
            : MQTT_CONFIG.host,
        port: input.port != null && Number.isFinite(Number(input.port))
            ? Number(input.port)
            : MQTT_CONFIG.port,
        username: typeof input.username === 'string' ? input.username : MQTT_CONFIG.username,
        password: typeof input.password === 'string' ? input.password : MQTT_CONFIG.password,
        clientId: typeof input.clientId === 'string' && input.clientId.trim()
            ? input.clientId.trim()
            : MQTT_CONFIG.clientId,
        clean: input.clean != null ? Boolean(input.clean) : MQTT_CONFIG.clean,
        connectTimeout: input.connectTimeout != null && Number.isFinite(Number(input.connectTimeout))
            ? Number(input.connectTimeout)
            : MQTT_CONFIG.connectTimeout,
        reconnectPeriod: input.reconnectPeriod != null && Number.isFinite(Number(input.reconnectPeriod))
            ? Number(input.reconnectPeriod)
            : MQTT_CONFIG.reconnectPeriod,
        subscriptions: Array.isArray(input.subscriptions) && input.subscriptions.length > 0
            ? input.subscriptions.map(topic => String(topic).trim()).filter(Boolean)
            : [...subscriptions]
    };
}

function applyConfig(input = {}) {
    const config = normalizeConfig(input);
    MQTT_CONFIG.host = config.host;
    MQTT_CONFIG.port = config.port;
    MQTT_CONFIG.username = config.username;
    MQTT_CONFIG.password = config.password;
    MQTT_CONFIG.clientId = config.clientId;
    MQTT_CONFIG.clean = config.clean;
    MQTT_CONFIG.connectTimeout = config.connectTimeout;
    MQTT_CONFIG.reconnectPeriod = config.reconnectPeriod;
    subscriptions = config.subscriptions;
    return getConfig();
}

function ensurePersistedConfigLoaded() {
    if (persistedConfigLoaded) {
        return;
    }

    persistedConfigLoaded = true;
    if (FORCE_MQTT_CONFIG_FROM_ENV) {
        db.saveMqttConfig(getConfig());
        return;
    }

    const savedConfig = db.getMqttConfig();
    if (savedConfig) {
        applyConfig(savedConfig);
    } else {
        db.saveMqttConfig(getConfig());
    }
}

// =====================================================
// CONNECT TO BROKER
// =====================================================

function connect() {
    ensurePersistedConfigLoaded();

    if (!MQTT_CONFIG.host || !String(MQTT_CONFIG.host).trim()) {
        connectionState = 'disconnected';
        lastError = 'MQTT host belum dikonfigurasi';
        console.log('⚠️ MQTT belum dikonfigurasi. Atur host dan kredensial dari panel admin.');
        return;
    }

    if (client) {
        client.removeAllListeners();
        client.end(true);
        client = null;
    }

    connectionState = 'connecting';
    lastError = null;
    console.log('📡 Connecting to MQTT broker...');
    console.log(`   Host: ${MQTT_CONFIG.host}:${MQTT_CONFIG.port}`);

    client = mqtt.connect(MQTT_CONFIG);

    client.on('connect', () => {
        connectionState = 'connected';
        lastConnectedAt = new Date().toISOString();
        console.log('✅ MQTT Connected!');

        // Subscribe ke topic yang dipakai ESP32
        subscriptions.forEach(topic => {
            client.subscribe(topic, { qos: 0 }, (err) => {
                if (!err) console.log(`📡 Subscribed to: ${topic}`);
            });
        });
    });

    client.on('message', handleIncomingMessage);
    client.on('error', (err) => {
        connectionState = 'error';
        lastError = err.message;
        console.error('❌ MQTT Error:', err.message);
    });
    client.on('reconnect', () => {
        connectionState = 'reconnecting';
        console.log('🔄 MQTT Reconnecting...');
    });
    client.on('close', () => {
        if (connectionState !== 'disconnected') {
            connectionState = 'closed';
        }
        console.log('🔌 MQTT Closed');
    });
    client.on('offline', () => {
        connectionState = 'offline';
        console.log('📡 MQTT Offline');
    });
}

// =====================================================
// HANDLE INCOMING MESSAGE
// =====================================================

function handleIncomingMessage(topic, message) {
    try {
        const messageType = topic.split('/').pop(); // 'data' atau 'status'
        const data = JSON.parse(message.toString());

        // Ambil device_id dari payload JSON (bukan dari topic)
        const deviceId = data.device_id || 'UNKNOWN';

        console.log(`📩 ${topic} → ${deviceId}`);

        if (messageType === 'data') {
            handleSensorData(deviceId, data);
        } else if (messageType === 'status') {
            handleDeviceStatus(deviceId, data);
        }

        // Callback ke websocket
        if (onDataCallback) {
            onDataCallback(deviceId, messageType, data);
        }

    } catch (err) {
        console.error('❌ MQTT parse error:', err.message);
    }
}

// =====================================================
// HANDLE SENSOR DATA
// =====================================================

function handleSensorData(deviceId, data) {
    // Auto-register jika device belum ada
    const device = db.getDevice(deviceId);
    if (!device) {
        console.log(`⚠️ Auto-register: ${deviceId}`);
        db.createDevice(deviceId, deviceId);
    }

    // Simpan data
    db.saveSensorData(deviceId, data);
    
    // Update last seen
    db.updateDeviceLastSeen(deviceId);
    
    // Check alerts
    db.checkAndCreateAlert(deviceId, data);

    // Log
    console.log(`   pH: ${data.ph?.toFixed(2) || 'N/A'}, TDS: ${data.tds || 'N/A'}, Temp: ${data.temperature?.toFixed(1) || 'N/A'}`);
}

// =====================================================
// HANDLE DEVICE STATUS
// =====================================================

function handleDeviceStatus(deviceId, data) {
    console.log(`🔌 Device ${deviceId}: ${data.status}`);
    if (data.status === 'online') {
        db.updateDeviceLastSeen(deviceId);
    }
}

// =====================================================
// CALLBACK SETTER
// =====================================================

function onDataCallbackSet(callback) {
    onDataCallback = callback;
}

// =====================================================
// STATUS CHECK
// =====================================================

function isConnected() {
    return client && client.connected;
}

// =====================================================
// DISCONNECT
// =====================================================

function disconnect() {
    connectionState = 'disconnected';
    if (client) {
        client.end(true);
        client = null;
    }
}

function getConfig() {
    return {
        host: MQTT_CONFIG.host,
        port: MQTT_CONFIG.port,
        username: MQTT_CONFIG.username,
        password: MQTT_CONFIG.password,
        clientId: MQTT_CONFIG.clientId,
        clean: MQTT_CONFIG.clean,
        connectTimeout: MQTT_CONFIG.connectTimeout,
        reconnectPeriod: MQTT_CONFIG.reconnectPeriod,
        subscriptions: [...subscriptions]
    };
}

function getStatus() {
    return {
        connected: Boolean(client && client.connected),
        state: connectionState,
        last_error: lastError,
        last_connected_at: lastConnectedAt
    };
}

function updateConfig(nextConfig = {}) {
    const config = applyConfig(nextConfig);
    db.saveMqttConfig(config);
    connect();
    return {
        config,
        status: getStatus()
    };
}

function testConnection(nextConfig = {}) {
    const config = normalizeConfig(nextConfig);

    return new Promise((resolve) => {
        const timeoutMs = Math.max(1000, config.connectTimeout || 5000);
        let settled = false;

        const tempClient = mqtt.connect({
            ...config,
            reconnectPeriod: 0
        });

        const finish = (result) => {
            if (settled) return;
            settled = true;
            tempClient.removeAllListeners();
            tempClient.end(true);
            resolve(result);
        };

        const timer = setTimeout(() => {
            finish({
                success: false,
                message: 'Timeout saat mencoba koneksi MQTT'
            });
        }, timeoutMs + 1000);

        tempClient.on('connect', () => {
            clearTimeout(timer);
            finish({
                success: true,
                message: 'Koneksi MQTT berhasil'
            });
        });

        tempClient.on('error', (error) => {
            clearTimeout(timer);
            finish({
                success: false,
                message: error.message || 'Koneksi MQTT gagal'
            });
        });
    });
}

// =====================================================
// EXPORTS
// =====================================================

module.exports = {
    connect,
    disconnect,
    isConnected,
    onDataCallbackSet,
    getConfig,
    getStatus,
    updateConfig,
    testConnection
};
