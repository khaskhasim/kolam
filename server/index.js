// =====================================================
// IOTPOND SERVER - MAIN FILE
// =====================================================

const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const cors = require('cors');

// Import modules
const db = require('./db');
const mqtt = require('./mqtt');
const ws = require('./websocket');

// =====================================================
// EXPRESS SETUP
// =====================================================

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 3000;
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
const ADMIN_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const ADMIN_COOKIE_NAME = 'iotpond_admin_session';
const ADMIN_COOKIE_SECURE = process.env.ADMIN_COOKIE_SECURE || 'auto';
const DEVICE_ONLINE_WINDOW_MS = 10 * 60 * 1000;
const JAKARTA_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const adminSessions = new Map();

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public'), { index: false }));
app.set('trust proxy', true);

function pruneAdminSessions() {
    const now = Date.now();
    for (const [token, session] of adminSessions.entries()) {
        if (session.expiresAt <= now) {
            adminSessions.delete(token);
        }
    }
}

function parseCookies(cookieHeader = '') {
    return cookieHeader
        .split(';')
        .map(part => part.trim())
        .filter(Boolean)
        .reduce((acc, part) => {
            const [key, ...rest] = part.split('=');
            acc[key] = decodeURIComponent(rest.join('=') || '');
            return acc;
        }, {});
}

function shouldUseSecureCookie(req) {
    const mode = String(ADMIN_COOKIE_SECURE).trim().toLowerCase();
    if (['1', 'true', 'yes', 'on'].includes(mode)) {
        return true;
    }

    if (['0', 'false', 'no', 'off'].includes(mode)) {
        return false;
    }

    return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

function setAdminCookie(req, res, token, expiresAt) {
    const parts = [
        `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
        'HttpOnly',
        'Path=/',
        'SameSite=Lax',
        `Expires=${new Date(expiresAt).toUTCString()}`
    ];

    if (shouldUseSecureCookie(req)) {
        parts.push('Secure');
    }

    res.setHeader('Set-Cookie', parts.join('; '));
}

function clearAdminCookie(req, res) {
    const parts = [
        `${ADMIN_COOKIE_NAME}=`,
        'HttpOnly',
        'Path=/',
        'SameSite=Lax',
        'Expires=Thu, 01 Jan 1970 00:00:00 GMT'
    ];

    if (shouldUseSecureCookie(req)) {
        parts.push('Secure');
    }

    res.setHeader('Set-Cookie', parts.join('; '));
}

function getAdminSession(req) {
    pruneAdminSessions();
    const cookies = parseCookies(req.headers.cookie || '');
    const token = cookies[ADMIN_COOKIE_NAME];

    if (!token || !adminSessions.has(token)) {
        return null;
    }

    return { token, ...adminSessions.get(token) };
}

function requireAdmin(req, res, next) {
    const session = getAdminSession(req);
    if (!session) {
        return res.status(401).json({ error: 'Unauthorized' });
    }

    req.adminSession = session;
    next();
}

function parseNumber(value, fallback) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function parseStoredTimestamp(value) {
    if (!value) {
        return null;
    }

    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value;
    }

    const text = String(value).trim();
    if (!text) {
        return null;
    }

    const normalized = JAKARTA_TIMESTAMP_PATTERN.test(text)
        ? `${text.replace(' ', 'T')}+07:00`
        : text;

    const date = new Date(normalized);
    return Number.isNaN(date.getTime()) ? null : date;
}

function validateDevicePayload(payload, { requireId = true } = {}) {
    const errors = [];
    const normalized = {
        id: (payload.id || '').trim(),
        name: (payload.name || '').trim(),
        ph_min: parseNumber(payload.ph_min, NaN),
        ph_max: parseNumber(payload.ph_max, NaN),
        tds_min: parseNumber(payload.tds_min, NaN),
        tds_max: parseNumber(payload.tds_max, NaN),
        temp_min: parseNumber(payload.temp_min, NaN),
        temp_max: parseNumber(payload.temp_max, NaN)
    };

    if (requireId) {
        if (!normalized.id) {
            errors.push('ID device wajib diisi');
        } else if (!/^[A-Za-z0-9_-]+$/.test(normalized.id)) {
            errors.push('ID device hanya boleh berisi huruf, angka, underscore, dan dash');
        }
    }

    if (!normalized.name) {
        errors.push('Nama device wajib diisi');
    }

    ['ph_min', 'ph_max', 'tds_min', 'tds_max', 'temp_min', 'temp_max'].forEach(key => {
        if (!Number.isFinite(normalized[key])) {
            errors.push(`${key} harus berupa angka`);
        }
    });

    if (Number.isFinite(normalized.ph_min) && Number.isFinite(normalized.ph_max) && normalized.ph_min >= normalized.ph_max) {
        errors.push('Rentang pH tidak valid');
    }

    if (Number.isFinite(normalized.tds_min) && Number.isFinite(normalized.tds_max) && normalized.tds_min >= normalized.tds_max) {
        errors.push('Rentang TDS tidak valid');
    }

    if (Number.isFinite(normalized.temp_min) && Number.isFinite(normalized.temp_max) && normalized.temp_min >= normalized.temp_max) {
        errors.push('Rentang suhu tidak valid');
    }

    return { errors, normalized };
}

function getPreferredDashboardDeviceId() {
    const devices = db.getAllDevices();
    const now = Date.now();
    const onlineDevices = devices.filter(device => {
        if (!device.last_seen) {
            return false;
        }

        const lastSeen = parseStoredTimestamp(device.last_seen);
        if (!lastSeen) {
            return false;
        }

        return (now - lastSeen.getTime()) < DEVICE_ONLINE_WINDOW_MS;
    });

    const sortedOnlineDevices = onlineDevices.sort((a, b) => {
        return parseStoredTimestamp(b.last_seen).getTime() - parseStoredTimestamp(a.last_seen).getTime();
    });

    const sortedKnownDevices = [...devices]
        .filter(device => parseStoredTimestamp(device.last_seen))
        .sort((a, b) => parseStoredTimestamp(b.last_seen).getTime() - parseStoredTimestamp(a.last_seen).getTime());

    const preferredDevice = sortedOnlineDevices[0] || sortedKnownDevices[0] || devices[0];
    return preferredDevice?.id || 'KOLAM-001';
}

// =====================================================
// API ROUTES
// =====================================================

// Health check
app.get('/api/health', (req, res) => {
    res.json({
        status: 'ok',
        mqtt: mqtt.isConnected(),
        uptime: Math.floor(process.uptime())
    });
});

// Get all devices
app.get('/api/devices', (req, res) => {
    res.json(db.getAllDevices());
});

// Get single device
app.get('/api/device/:id', (req, res) => {
    const device = db.getDevice(req.params.id);
    if (!device) {
        return res.status(404).json({ error: 'Device not found' });
    }
    res.json(device);
});

// Get latest data + online status
app.get('/api/device/:id/latest', (req, res) => {
    const device = db.getDevice(req.params.id);
    if (!device) {
        return res.status(404).json({ error: 'Device not found' });
    }

    const data = db.getLatestData(req.params.id);
    
    // Cek online (10 menit)
    let online = false;
    if (device.last_seen) {
        const lastSeen = parseStoredTimestamp(device.last_seen);
        if (lastSeen) {
            const diff = (Date.now() - lastSeen.getTime()) / 1000;
            online = diff < (DEVICE_ONLINE_WINDOW_MS / 1000);
        }
    }

    res.json({ device, data, online });
});

// Get history
app.get('/api/device/:id/history', (req, res) => {
    const device = db.getDevice(req.params.id);
    if (!device) {
        return res.status(404).json({ error: 'Device not found' });
    }

    const minutesQuery = Number(req.query.minutes);
    const hoursQuery = Number(req.query.hours);
    const minutes = Number.isFinite(minutesQuery) && minutesQuery > 0
        ? minutesQuery
        : Number.isFinite(hoursQuery) && hoursQuery > 0
            ? hoursQuery * 60
            : 24 * 60;

    res.json(db.getHistory(req.params.id, minutes));
});

// Get stats
app.get('/api/device/:id/stats', (req, res) => {
    const device = db.getDevice(req.params.id);
    if (!device) {
        return res.status(404).json({ error: 'Device not found' });
    }

    const minutesQuery = Number(req.query.minutes);
    const hoursQuery = Number(req.query.hours);
    const minutes = Number.isFinite(minutesQuery) && minutesQuery > 0
        ? minutesQuery
        : Number.isFinite(hoursQuery) && hoursQuery > 0
            ? hoursQuery * 60
            : 24 * 60;

    res.json(db.getStats(req.params.id, minutes));
});

// Get alerts
app.get('/api/device/:id/alerts', (req, res) => {
    const device = db.getDevice(req.params.id);
    if (!device) {
        return res.status(404).json({ error: 'Device not found' });
    }
    const limit = parseInt(req.query.limit) || 20;
    res.json(db.getAlerts(req.params.id, limit));
});

// Export CSV
app.get('/api/device/:id/export', (req, res) => {
    const device = db.getDevice(req.params.id);
    if (!device) {
        return res.status(404).json({ error: 'Device not found' });
    }

    const days = parseInt(req.query.days) || 7;
    const history = db.getHistory(req.params.id, days * 24);

    let csv = 'Timestamp,pH,TDS,Temperature\n';
    history.forEach(row => {
        csv += `${row.timestamp},${row.ph || ''},${row.tds || ''},${row.temperature || ''}\n`;
    });

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=${req.params.id}_${days}days.csv`);
    res.send(csv);
});

// =====================================================
// ADMIN API ROUTES
// =====================================================

app.post('/api/admin/login', (req, res) => {
    const { username, password } = req.body || {};

    if (username !== ADMIN_USERNAME || password !== ADMIN_PASSWORD) {
        return res.status(401).json({ error: 'Username atau password salah' });
    }

    const token = crypto.randomBytes(24).toString('hex');
    const expiresAt = Date.now() + ADMIN_SESSION_TTL_MS;
    adminSessions.set(token, {
        username: ADMIN_USERNAME,
        createdAt: Date.now(),
        expiresAt
    });

    setAdminCookie(req, res, token, expiresAt);
    res.json({
        user: {
            username: ADMIN_USERNAME,
            role: 'admin'
        },
        expires_at: new Date(expiresAt).toISOString()
    });
});

app.post('/api/admin/logout', requireAdmin, (req, res) => {
    adminSessions.delete(req.adminSession.token);
    clearAdminCookie(req, res);
    res.json({ success: true });
});

app.get('/api/admin/session', requireAdmin, (req, res) => {
    res.json({
        user: {
            username: req.adminSession.username,
            role: 'admin'
        },
        expires_at: new Date(req.adminSession.expiresAt).toISOString()
    });
});

app.get('/api/admin/summary', requireAdmin, (req, res) => {
    res.json(db.getAdminSummary());
});

app.get('/api/admin/mqtt', requireAdmin, (req, res) => {
    res.json({
        config: mqtt.getConfig(),
        status: mqtt.getStatus()
    });
});

app.post('/api/admin/mqtt/test', requireAdmin, async (req, res) => {
    const payload = req.body || {};

    try {
        const result = await mqtt.testConnection({
            host: payload.host,
            port: payload.port,
            username: payload.username || '',
            password: payload.password || '',
            clientId: payload.clientId,
            clean: payload.clean,
            connectTimeout: payload.connectTimeout,
            reconnectPeriod: payload.reconnectPeriod,
            subscriptions: Array.isArray(payload.subscriptions)
                ? payload.subscriptions
                : String(payload.subscriptions || '')
                    .split('\n')
                    .map(item => item.trim())
                    .filter(Boolean)
        });

        res.status(result.success ? 200 : 400).json(result);
    } catch (error) {
        res.status(400).json({ success: false, message: error.message || 'Gagal melakukan test koneksi MQTT' });
    }
});

app.put('/api/admin/mqtt', requireAdmin, (req, res) => {
    const payload = req.body || {};
    if (!payload.host || !payload.port) {
        return res.status(400).json({ error: 'Host dan port MQTT wajib diisi' });
    }

    try {
        const result = mqtt.updateConfig({
            host: payload.host,
            port: payload.port,
            username: payload.username || '',
            password: payload.password || '',
            clientId: payload.clientId,
            clean: payload.clean,
            connectTimeout: payload.connectTimeout,
            reconnectPeriod: payload.reconnectPeriod,
            subscriptions: Array.isArray(payload.subscriptions)
                ? payload.subscriptions
                : String(payload.subscriptions || '')
                    .split('\n')
                    .map(item => item.trim())
                    .filter(Boolean)
        });

        res.json({
            success: true,
            ...result
        });
    } catch (error) {
        res.status(400).json({ error: error.message || 'Gagal memperbarui konfigurasi MQTT' });
    }
});

app.get('/api/admin/devices', requireAdmin, (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const search = (req.query.search || '').trim();
    const status = ['all', 'online', 'offline'].includes(req.query.status) ? req.query.status : 'all';
    const offset = (page - 1) * limit;

    const filters = { search, status, limit, offset };
    const total = db.getAdminDeviceCount(filters);
    const devices = db.getAdminDeviceList(filters);

    res.json({
        items: devices,
        pagination: {
            page,
            limit,
            total,
            total_pages: Math.max(1, Math.ceil(total / limit))
        },
        filters: {
            search,
            status
        }
    });
});

app.post('/api/admin/devices', requireAdmin, (req, res) => {
    const { errors, normalized } = validateDevicePayload(req.body || {}, { requireId: true });
    if (errors.length > 0) {
        return res.status(400).json({ error: errors.join(', ') });
    }

    const existing = db.getDevice(normalized.id);
    if (existing) {
        return res.status(409).json({ error: 'ID device sudah digunakan' });
    }

    const created = db.createDevice(normalized.id, normalized.name);
    if (!created.success) {
        return res.status(400).json({ error: created.message || 'Gagal membuat device' });
    }

    const updated = db.updateDevice(normalized.id, normalized);
    if (!updated.success) {
        return res.status(400).json({ error: updated.message || 'Gagal menyimpan konfigurasi device' });
    }

    res.status(201).json({
        success: true,
        device: db.getDevice(normalized.id)
    });
});

app.put('/api/admin/device/:id', requireAdmin, (req, res) => {
    const device = db.getDevice(req.params.id);
    if (!device) {
        return res.status(404).json({ error: 'Device not found' });
    }

    const { errors, normalized } = validateDevicePayload(
        { ...req.body, id: req.params.id },
        { requireId: false }
    );

    if (errors.length > 0) {
        return res.status(400).json({ error: errors.join(', ') });
    }

    const result = db.updateDevice(req.params.id, normalized);
    if (!result.success) {
        return res.status(400).json({ error: result.message || 'Gagal memperbarui device' });
    }

    res.json({
        success: true,
        device: db.getDevice(req.params.id)
    });
});

app.delete('/api/admin/device/:id/data', requireAdmin, (req, res) => {
    const device = db.getDevice(req.params.id);
    if (!device) {
        return res.status(404).json({ error: 'Device not found' });
    }

    res.json({
        success: true,
        device_id: req.params.id,
        ...db.clearDeviceData(req.params.id)
    });
});

app.delete('/api/admin/device/:id', requireAdmin, (req, res) => {
    const device = db.getDevice(req.params.id);
    if (!device) {
        return res.status(404).json({ error: 'Device not found' });
    }

    res.json({
        success: true,
        device_id: req.params.id,
        ...db.deleteDevice(req.params.id)
    });
});

app.delete('/api/admin/data', requireAdmin, (req, res) => {
    res.json({
        success: true,
        ...db.clearAllData()
    });
});

// API 404 handler (harus sebelum SPA routing)
app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API not found' });
});

app.get('/login', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'public', 'login.html'));
});

app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'public', 'admin.html'));
});

// Dashboard route
app.get('/d/:id', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

app.get('/dashboard', (req, res) => {
    const deviceId = getPreferredDashboardDeviceId();
    res.redirect(`/d/${encodeURIComponent(deviceId)}`);
});

// Root route
app.get('/', (req, res) => {
    res.redirect('/login');
});

// =====================================================
// MQTT → WEBSOCKET BRIDGE
// =====================================================

mqtt.onDataCallbackSet((deviceId, messageType, data) => {
    if (messageType === 'data') {
        // Push data ke client yang join room ini
        ws.pushToDevice(deviceId, 'sensor-data', {
            device_id: deviceId,
            ...data,
            timestamp: new Date().toISOString()
        });

        // Cek dan push alert
        const device = db.getDevice(deviceId);
        if (device) {
            const alerts = [];
            
            if (data.ph != null) {
                if (data.ph > device.ph_max) {
                    alerts.push({ parameter: 'ph', value: data.ph, type: 'high', threshold: device.ph_max });
                } else if (data.ph < device.ph_min) {
                    alerts.push({ parameter: 'ph', value: data.ph, type: 'low', threshold: device.ph_min });
                }
            }
            
            if (data.tds != null) {
                if (data.tds > device.tds_max) {
                    alerts.push({ parameter: 'tds', value: data.tds, type: 'high', threshold: device.tds_max });
                } else if (data.tds < device.tds_min) {
                    alerts.push({ parameter: 'tds', value: data.tds, type: 'low', threshold: device.tds_min });
                }
            }
            
            if (data.temperature != null) {
                if (data.temperature > device.temp_max) {
                    alerts.push({ parameter: 'temperature', value: data.temperature, type: 'high', threshold: device.temp_max });
                } else if (data.temperature < device.temp_min) {
                    alerts.push({ parameter: 'temperature', value: data.temperature, type: 'low', threshold: device.temp_min });
                }
            }

            if (alerts.length > 0) {
                ws.pushToDevice(deviceId, 'alert', alerts);
            }
        }
    }
});

// =====================================================
// START SERVER
// =====================================================

function start() {
    // 1. Init Database
    db.initDatabase();

    // 2. Init WebSocket
    ws.initialize(server);

    // 3. Connect MQTT
    mqtt.connect();

    // 4. Cleanup lama
    setInterval(() => {
        db.cleanupOldData(30);
    }, 60 * 60 * 1000);

    // 5. Start HTTP
    server.listen(PORT, () => {
        const mqttConfig = mqtt.getConfig();
        const mqttTarget = mqttConfig.host
            ? `${mqttConfig.host}:${mqttConfig.port}`
            : 'belum dikonfigurasi';

        console.log('');
        console.log('═══════════════════════════════════════════');
        console.log('   🐟 iotPond Server Started');
        console.log('═══════════════════════════════════════════');
        console.log(`   🌐 HTTP:   http://localhost:${PORT}`);
        console.log(`   📡 MQTT:   ${mqttTarget}`);
        console.log(`   🔌 WS:     ws://localhost:${PORT}/ws`);
        console.log('═══════════════════════════════════════════');
        console.log('');
        console.log('   Dashboard: http://localhost:3000/d/KOLAM-001');
        console.log('');
    });
}

// Run
start();
