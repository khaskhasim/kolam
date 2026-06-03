// =====================================================
// WEBSOCKET MODULE (Socket.io)
// =====================================================

const { Server } = require('socket.io');

let io = null;

// =====================================================
// INITIALIZE
// =====================================================

function initialize(httpServer) {
    io = new Server(httpServer, {
        cors: {
            origin: '*',
            methods: ['GET', 'POST']
        }
        // HAPUS path: '/ws' 
    });

    io.on('connection', (socket) => {
        console.log(`🔌 Client connected: ${socket.id}`);

        socket.on('join-device', (deviceId) => {
            socket.join(deviceId);
            console.log(`📱 ${socket.id} joined: ${deviceId}`);
        });

        socket.on('leave-device', (deviceId) => {
            socket.leave(deviceId);
            console.log(`📱 ${socket.id} left: ${deviceId}`);
        });

        socket.on('disconnect', () => {
            console.log(`🔌 Client disconnected: ${socket.id}`);
        });
    });

    console.log('✅ WebSocket initialized');
}

// =====================================================
// PUSH DATA TO DEVICE ROOM
// =====================================================

function pushToDevice(deviceId, event, data) {
    if (io) {
        io.to(deviceId).emit(event, data);
    }
}

// =====================================================
// GET IO INSTANCE
// =====================================================

function getIO() {
    return io;
}

// =====================================================
// EXPORTS
// =====================================================

module.exports = {
    initialize,
    pushToDevice,
    getIO
};