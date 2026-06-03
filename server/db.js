// =====================================================
// DATABASE MODULE - SQLite
// =====================================================

const Database = require('better-sqlite3');
const path = require('path');
const DEVICE_ONLINE_WINDOW_MINUTES = 10;
const JAKARTA_TIMEZONE = 'Asia/Jakarta';
const JAKARTA_SQL_OFFSET = '+7 hours';
const fs = require('fs');

// Buat folder data jika belum ada
const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir);
}

// Koneksi database
const db = new Database(path.join(dataDir, 'iotpond.db'));
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');

function getJakartaFormatter() {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: JAKARTA_TIMEZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23'
    });
}

function getJakartaTimestamp(date = new Date()) {
    const parts = getJakartaFormatter().formatToParts(date).reduce((acc, part) => {
        if (part.type !== 'literal') {
            acc[part.type] = part.value;
        }
        return acc;
    }, {});

    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

function getJakartaNowSql(...modifiers) {
    const modifierSql = modifiers
        .filter(Boolean)
        .map(modifier => `, '${modifier}'`)
        .join('');
    return `datetime('now', '${JAKARTA_SQL_OFFSET}'${modifierSql})`;
}

function migrateLegacyTimestampsToJakarta() {
    const migrationKey = 'timezone_jakarta_migrated_v1';
    if (getSetting(migrationKey) === '1') {
        return;
    }

    const migrate = db.transaction(() => {
        db.exec(`
            UPDATE devices
            SET
                last_seen = CASE
                    WHEN last_seen IS NULL OR TRIM(last_seen) = '' THEN last_seen
                    ELSE datetime(last_seen, '${JAKARTA_SQL_OFFSET}')
                END,
                created_at = CASE
                    WHEN created_at IS NULL OR TRIM(created_at) = '' THEN created_at
                    ELSE datetime(created_at, '${JAKARTA_SQL_OFFSET}')
                END
        `);

        db.exec(`
            UPDATE sensor_data
            SET created_at = CASE
                WHEN created_at IS NULL OR TRIM(created_at) = '' THEN created_at
                ELSE datetime(created_at, '${JAKARTA_SQL_OFFSET}')
            END
        `);

        db.exec(`
            UPDATE alerts
            SET created_at = CASE
                WHEN created_at IS NULL OR TRIM(created_at) = '' THEN created_at
                ELSE datetime(created_at, '${JAKARTA_SQL_OFFSET}')
            END
        `);

        db.exec(`
            UPDATE app_settings
            SET updated_at = CASE
                WHEN updated_at IS NULL OR TRIM(updated_at) = '' THEN updated_at
                ELSE datetime(updated_at, '${JAKARTA_SQL_OFFSET}')
            END
        `);

        setSetting(migrationKey, '1');
    });

    migrate();
}

// =====================================================
// INIT DATABASE
// =====================================================

function initDatabase() {
    db.exec(`
        CREATE TABLE IF NOT EXISTS devices (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            ph_min REAL DEFAULT 6.5,
            ph_max REAL DEFAULT 8.5,
            tds_min INTEGER DEFAULT 100,
            tds_max INTEGER DEFAULT 800,
            temp_min REAL DEFAULT 20.0,
            temp_max REAL DEFAULT 35.0,
            last_seen TEXT,
            created_at TEXT DEFAULT (datetime('now'))
        )
    `);

    db.exec(`
        CREATE TABLE IF NOT EXISTS sensor_data (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            device_id TEXT NOT NULL,
            ph REAL,
            tds INTEGER,
            temperature REAL,
            ph_voltage REAL,
            tds_voltage REAL,
            wifi_rssi INTEGER,
            uptime INTEGER,
            created_at TEXT DEFAULT (datetime('now')),
            FOREIGN KEY (device_id) REFERENCES devices(id)
        )
    `);

    db.exec(`
        CREATE INDEX IF NOT EXISTS idx_sensor_data_device 
        ON sensor_data(device_id, created_at DESC)
    `);

    db.exec(`
        CREATE TABLE IF NOT EXISTS alerts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            device_id TEXT NOT NULL,
            parameter TEXT NOT NULL,
            value REAL NOT NULL,
            type TEXT NOT NULL,
            threshold REAL,
            created_at TEXT DEFAULT (datetime('now')),
            FOREIGN KEY (device_id) REFERENCES devices(id)
        )
    `);

    db.exec(`
        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT DEFAULT (datetime('now'))
        )
    `);

    migrateLegacyTimestampsToJakarta();

    // Sample devices
    const count = db.prepare('SELECT COUNT(*) as count FROM devices').get();
    if (count.count === 0) {
        db.prepare(`
            INSERT INTO devices (id, name) VALUES 
            ('KOLAM-001', 'Kolam Lele'),
            ('KOLAM-002', 'Kolam Nila'),
            ('KOLAM-003', 'Kolam Udang')
        `).run();
        console.log('✅ Sample devices created');
    }

    console.log('✅ Database initialized');
}

// =====================================================
// DEVICE FUNCTIONS
// =====================================================

function getDevice(deviceId) {
    return db.prepare('SELECT * FROM devices WHERE id = ?').get(deviceId);
}

function getAllDevices() {
    return db.prepare('SELECT * FROM devices ORDER BY id').all();
}

function getAdminDeviceList(options = {}) {
    const {
        search = '',
        status = 'all',
        limit = 10,
        offset = 0
    } = options;

    const where = [];
    const params = [];

    if (search) {
        where.push('(d.id LIKE ? OR d.name LIKE ?)');
        const pattern = `%${search}%`;
        params.push(pattern, pattern);
    }

    if (status === 'online') {
        where.push(`d.last_seen IS NOT NULL AND d.last_seen >= ${getJakartaNowSql(`-${DEVICE_ONLINE_WINDOW_MINUTES} minutes`)}`);
    } else if (status === 'offline') {
        where.push(`(d.last_seen IS NULL OR d.last_seen < ${getJakartaNowSql(`-${DEVICE_ONLINE_WINDOW_MINUTES} minutes`)})`);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    return db.prepare(`
        SELECT
            d.*,
            CASE
                WHEN d.last_seen IS NOT NULL
                     AND d.last_seen >= ${getJakartaNowSql(`-${DEVICE_ONLINE_WINDOW_MINUTES} minutes`)}
                THEN 1
                ELSE 0
            END as online,
            (
                SELECT COUNT(*)
                FROM sensor_data s
                WHERE s.device_id = d.id
            ) as sensor_count,
            (
                SELECT COUNT(*)
                FROM alerts a
                WHERE a.device_id = d.id
            ) as alert_count,
            (
                SELECT MAX(created_at)
                FROM sensor_data s
                WHERE s.device_id = d.id
            ) as latest_data_at
        FROM devices d
        ${whereSql}
        ORDER BY d.id
        LIMIT ?
        OFFSET ?
    `).all(...params, limit, offset);
}

function getAdminDeviceCount(options = {}) {
    const {
        search = '',
        status = 'all'
    } = options;

    const where = [];
    const params = [];

    if (search) {
        where.push('(id LIKE ? OR name LIKE ?)');
        const pattern = `%${search}%`;
        params.push(pattern, pattern);
    }

    if (status === 'online') {
        where.push(`last_seen IS NOT NULL AND last_seen >= ${getJakartaNowSql(`-${DEVICE_ONLINE_WINDOW_MINUTES} minutes`)}`);
    } else if (status === 'offline') {
        where.push(`(last_seen IS NULL OR last_seen < ${getJakartaNowSql(`-${DEVICE_ONLINE_WINDOW_MINUTES} minutes`)})`);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    return db.prepare(`SELECT COUNT(*) as count FROM devices ${whereSql}`).get(...params).count;
}

function createDevice(deviceId, name) {
    try {
        db.prepare(`
            INSERT INTO devices (
                id, name, ph_min, ph_max, tds_min, tds_max, temp_min, temp_max, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            deviceId,
            name,
            6.5,
            8.5,
            100,
            800,
            20.0,
            35.0,
            getJakartaTimestamp()
        );
        return { success: true };
    } catch (err) {
        return { success: false, message: err.message };
    }
}

function updateDevice(deviceId, payload) {
    try {
        const result = db.prepare(`
            UPDATE devices
            SET
                name = ?,
                ph_min = ?,
                ph_max = ?,
                tds_min = ?,
                tds_max = ?,
                temp_min = ?,
                temp_max = ?
            WHERE id = ?
        `).run(
            payload.name,
            payload.ph_min,
            payload.ph_max,
            payload.tds_min,
            payload.tds_max,
            payload.temp_min,
            payload.temp_max,
            deviceId
        );

        return {
            success: result.changes > 0
        };
    } catch (err) {
        return { success: false, message: err.message };
    }
}

function updateDeviceLastSeen(deviceId) {
    db.prepare('UPDATE devices SET last_seen = ? WHERE id = ?').run(getJakartaTimestamp(), deviceId);
}

// =====================================================
// SETTINGS FUNCTIONS
// =====================================================

function getSetting(key) {
    const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
    return row ? row.value : null;
}

function setSetting(key, value) {
    db.prepare(`
        INSERT INTO app_settings (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET
            value = excluded.value,
            updated_at = excluded.updated_at
    `).run(key, value, getJakartaTimestamp());
}

function getMqttConfig() {
    const raw = getSetting('mqtt_config');
    if (!raw) return null;

    try {
        return JSON.parse(raw);
    } catch (error) {
        return null;
    }
}

function saveMqttConfig(config) {
    setSetting('mqtt_config', JSON.stringify(config));
}

// =====================================================
// SENSOR DATA FUNCTIONS
// =====================================================

function saveSensorData(deviceId, data) {
    db.prepare(`
        INSERT INTO sensor_data 
        (device_id, ph, tds, temperature, ph_voltage, tds_voltage, wifi_rssi, uptime, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        deviceId,
        data.ph,
        data.tds,
        data.temperature,
        data.ph_voltage || null,
        data.tds_voltage || null,
        data.wifi_rssi || null,
        data.uptime || null,
        getJakartaTimestamp()
    );
}

function getLatestData(deviceId) {
    return db.prepare(`
        SELECT * FROM sensor_data 
        WHERE device_id = ? 
        ORDER BY created_at DESC 
        LIMIT 1
    `).get(deviceId);
}

function getHistory(deviceId, minutes = 24 * 60) {
    return db.prepare(`
        SELECT ph, tds, temperature, created_at as timestamp
        FROM sensor_data 
        WHERE device_id = ? 
            AND created_at >= datetime('now', '${JAKARTA_SQL_OFFSET}', '-' || ? || ' minutes')
        ORDER BY created_at ASC
    `).all(deviceId, minutes);
}

function getStats(deviceId, minutes = 24 * 60) {
    const phStats = db.prepare(`
        SELECT 
            MIN(ph) as min, MAX(ph) as max, AVG(ph) as avg,
            (SELECT ph FROM sensor_data WHERE device_id = ? ORDER BY created_at DESC LIMIT 1) as current
        FROM sensor_data 
        WHERE device_id = ? AND created_at >= datetime('now', '${JAKARTA_SQL_OFFSET}', '-' || ? || ' minutes') AND ph IS NOT NULL
    `).get(deviceId, deviceId, minutes);

    const tdsStats = db.prepare(`
        SELECT 
            MIN(tds) as min, MAX(tds) as max, AVG(tds) as avg,
            (SELECT tds FROM sensor_data WHERE device_id = ? ORDER BY created_at DESC LIMIT 1) as current
        FROM sensor_data 
        WHERE device_id = ? AND created_at >= datetime('now', '${JAKARTA_SQL_OFFSET}', '-' || ? || ' minutes') AND tds IS NOT NULL
    `).get(deviceId, deviceId, minutes);

    const tempStats = db.prepare(`
        SELECT 
            MIN(temperature) as min, MAX(temperature) as max, AVG(temperature) as avg,
            (SELECT temperature FROM sensor_data WHERE device_id = ? ORDER BY created_at DESC LIMIT 1) as current
        FROM sensor_data 
        WHERE device_id = ? AND created_at >= datetime('now', '${JAKARTA_SQL_OFFSET}', '-' || ? || ' minutes') AND temperature IS NOT NULL
    `).get(deviceId, deviceId, minutes);

    return { ph: phStats, tds: tdsStats, temperature: tempStats };
}

// =====================================================
// ALERT FUNCTIONS
// =====================================================

function checkAndCreateAlert(deviceId, data) {
    const device = getDevice(deviceId);
    if (!device) return [];
    const alerts = [];

    if (data.ph != null) {
        if (data.ph > device.ph_max) {
            const a = createAlert(deviceId, 'ph', data.ph, 'high', device.ph_max);
            if (a) alerts.push(a);
        } else if (data.ph < device.ph_min) {
            const a = createAlert(deviceId, 'ph', data.ph, 'low', device.ph_min);
            if (a) alerts.push(a);
        }
    }

    if (data.tds != null) {
        if (data.tds > device.tds_max) {
            const a = createAlert(deviceId, 'tds', data.tds, 'high', device.tds_max);
            if (a) alerts.push(a);
        } else if (data.tds < device.tds_min) {
            const a = createAlert(deviceId, 'tds', data.tds, 'low', device.tds_min);
            if (a) alerts.push(a);
        }
    }

    if (data.temperature != null) {
        if (data.temperature > device.temp_max) {
            const a = createAlert(deviceId, 'temperature', data.temperature, 'high', device.temp_max);
            if (a) alerts.push(a);
        } else if (data.temperature < device.temp_min) {
            const a = createAlert(deviceId, 'temperature', data.temperature, 'low', device.temp_min);
            if (a) alerts.push(a);
        }
    }

    return alerts;
}

function createAlert(deviceId, parameter, value, type, threshold) {
    const recent = db.prepare(`
        SELECT id FROM alerts 
        WHERE device_id = ? AND parameter = ? AND type = ? 
            AND created_at >= ${getJakartaNowSql('-1 hours')}
    `).get(deviceId, parameter, type);

    if (recent) return null;

    const result = db.prepare(`
        INSERT INTO alerts (device_id, parameter, value, type, threshold, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
    `).run(deviceId, parameter, value, type, threshold, getJakartaTimestamp());

    console.log(`⚠️ Alert: ${deviceId} ${parameter} ${type} (${value})`);

    return { 
        id: result.lastInsertRowid, 
        device_id: deviceId, 
        parameter, 
        value, 
        type, 
        threshold 
    };
}

function getAlerts(deviceId, limit = 20) {
    return db.prepare(`
        SELECT * FROM alerts 
        WHERE device_id = ? 
        ORDER BY created_at DESC 
        LIMIT ?
    `).all(deviceId, limit);
}

function cleanupOldData(days = 30) {
    const result = db.prepare(`
        DELETE FROM sensor_data 
        WHERE created_at < datetime('now', '${JAKARTA_SQL_OFFSET}', '-' || ? || ' days')
    `).run(days);
    if (result.changes > 0) {
        console.log(`🗑️ Cleaned ${result.changes} old records`);
    }
}

function getAdminSummary() {
    const deviceCount = db.prepare('SELECT COUNT(*) as count FROM devices').get().count;
    const sensorCount = db.prepare('SELECT COUNT(*) as count FROM sensor_data').get().count;
    const alertCount = db.prepare('SELECT COUNT(*) as count FROM alerts').get().count;
    const activeDeviceCount = db.prepare(`
        SELECT COUNT(*) as count
        FROM devices
        WHERE last_seen IS NOT NULL
          AND last_seen >= ${getJakartaNowSql(`-${DEVICE_ONLINE_WINDOW_MINUTES} minutes`)}
    `).get().count;
    const latestSensorAt = db.prepare('SELECT MAX(created_at) as latest FROM sensor_data').get().latest;
    const latestAlertAt = db.prepare('SELECT MAX(created_at) as latest FROM alerts').get().latest;

    return {
        device_count: deviceCount,
        sensor_record_count: sensorCount,
        alert_count: alertCount,
        active_device_count: activeDeviceCount,
        latest_sensor_at: latestSensorAt,
        latest_alert_at: latestAlertAt
    };
}

function runClearDeviceData(deviceId) {
    const deletedAlerts = db.prepare('DELETE FROM alerts WHERE device_id = ?').run(deviceId).changes;
    const deletedSensorData = db.prepare('DELETE FROM sensor_data WHERE device_id = ?').run(deviceId).changes;
    return {
        deleted_alerts: deletedAlerts,
        deleted_sensor_data: deletedSensorData
    };
}

function clearDeviceData(deviceId) {
    const transaction = db.transaction((id) => runClearDeviceData(id));
    return transaction(deviceId);
}

function clearAllData() {
    const transaction = db.transaction(() => {
        const deletedAlerts = db.prepare('DELETE FROM alerts').run().changes;
        const deletedSensorData = db.prepare('DELETE FROM sensor_data').run().changes;
        return {
            deleted_alerts: deletedAlerts,
            deleted_sensor_data: deletedSensorData
        };
    });

    return transaction();
}

function deleteDevice(deviceId) {
    const transaction = db.transaction((id) => {
        const deletedData = runClearDeviceData(id);
        const deletedDevices = db.prepare('DELETE FROM devices WHERE id = ?').run(id).changes;

        return {
            deleted_devices: deletedDevices,
            ...deletedData
        };
    });

    return transaction(deviceId);
}

// =====================================================
// EXPORTS
// =====================================================

module.exports = {
    initDatabase,
    getDevice,
    getAllDevices,
    getAdminDeviceList,
    getAdminDeviceCount,
    getAdminSummary,
    createDevice,
    updateDevice,
    updateDeviceLastSeen,
    getSetting,
    setSetting,
    getMqttConfig,
    saveMqttConfig,
    saveSensorData,
    getLatestData,
    getHistory,
    getStats,
    checkAndCreateAlert,
    getAlerts,
    cleanupOldData,
    clearDeviceData,
    clearAllData,
    deleteDevice,
    db
};
