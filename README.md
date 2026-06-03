# iotPond

Dashboard monitoring kualitas air kolam berbasis `Node.js`, `Express`, `SQLite`, `MQTT`, dan `Socket.IO`.

Proyek ini dipakai untuk:
- memantau data sensor `pH`, `TDS`, dan `suhu`
- menerima data realtime dari device melalui MQTT
- menampilkan dashboard monitoring live
- menyediakan panel admin untuk manajemen device, data, dan konfigurasi MQTT

## Fitur

- Dashboard monitoring realtime
- Grafik tren sensor dengan rentang:
  - `5 menit`
  - `10 menit`
  - `30 menit`
  - `1 jam`
  - `24 jam`
  - `1 minggu`
  - `1 bulan`
- Notifikasi alert berbasis ambang batas sensor
- Admin panel dengan:
  - login admin
  - daftar device
  - tambah / edit device
  - hapus data device
  - hapus device
  - hapus seluruh data sensor
  - konfigurasi MQTT
  - test koneksi MQTT
- Penyimpanan lokal dengan SQLite
- Dukungan tema `dark` dan `light`
- Siap dijalankan via Docker

## Stack

- Backend: `Node.js`, `Express`, `Socket.IO`
- Database: `better-sqlite3`
- Messaging: `MQTT`
- Frontend: HTML, CSS, JavaScript modular
- Deployment: Docker, Docker Compose

## Struktur Folder

```text
iotPond/
├── public/                 # Frontend dashboard, login, admin
│   ├── js/                 # Modular JS dashboard
│   ├── index.html
│   ├── styles.css
│   ├── login.html
│   ├── admin.html
│   └── ...
├── server/                 # Backend Express, DB, MQTT, WebSocket
│   ├── index.js
│   ├── db.js
│   ├── mqtt.js
│   └── websocket.js
├── data/                   # File SQLite
├── docker/                 # Konfigurasi broker Mosquitto
├── Dockerfile
├── docker-compose.yml
└── package.json
```

## Prasyarat

- Node.js `18+`
- npm

Untuk mode Docker:
- Docker
- Docker Compose

## Menjalankan Secara Lokal

1. Install dependency:

```bash
npm install
```

2. Jalankan mode development:

```bash
npm run dev
```

Atau mode normal:

```bash
npm start
```

3. Buka aplikasi:

- Login: `http://localhost:3000/login`
- Admin: `http://localhost:3000/admin`
- Dashboard: `http://localhost:3000/dashboard`

## Kredensial Admin Default

```text
username: admin
password: admin123
```

Sebaiknya ganti di environment production:

```bash
ADMIN_USERNAME=admin
ADMIN_PASSWORD=password-baru
```

## MQTT

Secara default aplikasi subscribe ke topic:

```text
sensor/phtds/data
sensor/phtds/status
```

Contoh payload data:

```json
{
  "device_id": "esp32_phtds",
  "ph": 7.12,
  "tds": 342,
  "temperature": 28.4
}
```

Contoh payload status:

```json
{
  "device_id": "esp32_phtds",
  "status": "online"
}
```

## Environment Variable

Variable yang bisa dipakai:

```bash
PORT=3000
NODE_ENV=production

ADMIN_USERNAME=admin
ADMIN_PASSWORD=admin123

MQTT_HOST=203.175.127.139
MQTT_PORT=1883
MQTT_USERNAME=admin
MQTT_PASSWORD=admin
MQTT_CLIENT_ID=iotpond_server_custom
MQTT_CLEAN=true
MQTT_CONNECT_TIMEOUT=5000
MQTT_RECONNECT_PERIOD=5000
MQTT_SUBSCRIPTIONS=sensor/phtds/data,sensor/phtds/status
MQTT_FORCE_CONFIG=false
```

Catatan:
- konfigurasi MQTT juga bisa diubah dari panel admin
- jika `MQTT_FORCE_CONFIG=true`, nilai dari environment akan diprioritaskan saat startup container

## Menjalankan Dengan Docker

### File yang digunakan

- [Dockerfile](./Dockerfile)
- [docker-compose.yml](./docker-compose.yml)

### Build dan run

```bash
docker compose up --build -d
```

Setelah container aktif, konfigurasi broker MQTT bisa diubah dari halaman admin dan akan disimpan ke SQLite.

Kalau kamu ingin seed konfigurasi awal dari environment saat startup pertama:

```bash
MQTT_HOST=host.docker.internal MQTT_PORT=1883 MQTT_USERNAME=admin MQTT_PASSWORD=admin docker compose up --build -d
```

Kalau EMQX kamu ada di host atau IP lain, ganti `MQTT_HOST` sesuai alamat broker:

```bash
MQTT_HOST=203.175.127.139 MQTT_PORT=1883 MQTT_USERNAME=admin MQTT_PASSWORD=admin docker compose up --build -d
```

### Akses service

- Web app: `http://localhost:${WEB_PORT:-3000}`

### Cek status

```bash
docker compose ps
docker compose logs -f
```

### Stop service

```bash
docker compose down
```

### Stop dan hapus volume

```bash
docker compose down -v
```

Catatan:
- SQLite disimpan persisten di volume `iotpond-data`
- Compose ini tidak membuat broker MQTT sendiri; aplikasi langsung terhubung ke broker eksternal
- Konfigurasi MQTT utama dikelola dari panel admin dan disimpan di database
- Environment `MQTT_*` hanya dipakai sebagai nilai awal atau override jika `MQTT_FORCE_CONFIG=true`

## Route Penting

### Halaman

- `/login`
- `/admin`
- `/dashboard`
- `/d/:id`

### API umum

- `GET /api/health`
- `GET /api/devices`
- `GET /api/device/:id`
- `GET /api/device/:id/latest`
- `GET /api/device/:id/history`
- `GET /api/device/:id/stats`
- `GET /api/device/:id/alerts`
- `GET /api/device/:id/export`

### API admin

- `POST /api/admin/login`
- `POST /api/admin/logout`
- `GET /api/admin/session`
- `GET /api/admin/summary`
- `GET /api/admin/devices`
- `POST /api/admin/devices`
- `PUT /api/admin/device/:id`
- `DELETE /api/admin/device/:id/data`
- `DELETE /api/admin/device/:id`
- `DELETE /api/admin/data`
- `GET /api/admin/mqtt`
- `PUT /api/admin/mqtt`
- `POST /api/admin/mqtt/test`

## Database

Database memakai SQLite dan disimpan di:

```text
data/iotpond.db
```

Tabel utama:
- `devices`
- `sensor_data`
- `alerts`
- `app_settings`

## Timezone

Aplikasi sudah diselaraskan ke timezone:

```text
Asia/Jakarta (WIB)
```

Ini berlaku untuk:
- penyimpanan timestamp
- status online device
- tampilan waktu di dashboard
- tampilan waktu di admin

## Catatan Deploy

- Jangan commit file database production ke repository
- Ganti kredensial admin default sebelum production
- Kalau pakai broker MQTT eksternal, ubah `MQTT_HOST`, `MQTT_PORT`, `MQTT_USERNAME`, dan `MQTT_PASSWORD`
- Untuk production yang lebih serius, pertimbangkan menambahkan:
  - reverse proxy `Nginx`
  - HTTPS
  - backup volume SQLite
  - monitoring container

## Lisensi

Belum ditentukan.
