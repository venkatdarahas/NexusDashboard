
const http = require('http');
const fs = require('fs');
const path = require('path');
const si = require('systeminformation');
const WebSocket = require('ws');

const PORT = 3000;

// ==========================================
// HTTP SERVER
// ==========================================

const server = http.createServer((req, res) => {

    const requestedPath = req.url.split('?')[0];

    const filePath = path.join(
        __dirname,
        requestedPath === '/' ? 'index.html' : requestedPath.replace(/^\/+/, '')
    );

    // Prevent directory traversal
    if (!filePath.startsWith(__dirname + path.sep) &&
        filePath !== path.join(__dirname, 'index.html')) {
        res.writeHead(403);
        return res.end('Forbidden');
    }

    const ext = path.extname(filePath).toLowerCase();

    const mime = {
        '.html': 'text/html',
        '.js': 'application/javascript',
        '.css': 'text/css',
        '.json': 'application/json',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.svg': 'image/svg+xml',
        '.ico': 'image/x-icon'
    };

    fs.readFile(filePath, (err, data) => {

        if (err) {
            res.writeHead(404);
            return res.end('File not found');
        }

        res.writeHead(200, {
            'Content-Type': mime[ext] || 'application/octet-stream',
            'Cache-Control': 'no-store'
        });

        res.end(data);
    });
});

// ==========================================
// WEBSOCKET SERVER
// ==========================================

const wss = new WebSocket.Server({ server });

wss.on('connection', ws => {

    console.log('Dashboard connected');

    ws.send(JSON.stringify({
        type: 'connected',
        message: 'System monitor connected'
    }));

    ws.on('close', () => {
        console.log('Dashboard disconnected');
    });

    ws.on('error', error => {
        console.error('WebSocket error:', error.message);
    });
});

// ==========================================
// SYSTEM DATA COLLECTION
// ==========================================

async function broadcastStats() {

    try {

        const [
            cpu,
            memory,
            graphics,
            cpuSpeed,
            os,
            system,
            time
        ] = await Promise.all([
            si.currentLoad(),
            si.mem(),
            si.graphics(),
            si.cpuCurrentSpeed(),
            si.osInfo(),
            si.system(),
            si.time()
        ]);

        // CPU
        // IMPORTANT: currentLoad uses capital L.
        const cpuData = {
            load: Number(cpu.currentLoad.toFixed(2)),

            cores: cpu.cpus.map(core =>
                Number(core.load.toFixed(2))
            ),

            physicalCores: cpu.physicalCores,
            logicalCores: cpu.cpus.length,

            frequency: cpuSpeed.avg,
            maxFrequency: cpuSpeed.max
        };

        // RAM
        const memoryData = {
            total: memory.total,
            used: memory.used,
            free: memory.free,
            available: memory.available,

            usage: Number(
                ((memory.used / memory.total) * 100).toFixed(2)
            )
        };

        // GPU
        const gpuData = graphics.controllers.map(gpu => ({
            model: gpu.model || 'Unknown',
            manufacturer: gpu.vendor || 'Unknown',

            memoryTotal: gpu.vram || null,
            memoryUsed: gpu.memoryUsed || null,

            utilization: gpu.utilizationGpu ?? null,
            temperature: gpu.temperatureGpu ?? null,
            clock: gpu.clockCore ?? null
        }));

        // SYSTEM
        const systemData = {
            hostname: os.hostname,
            operatingSystem: `${os.distro} ${os.release}`,
            architecture: os.arch,

            manufacturer: system.manufacturer,
            model: system.model,

            uptime: time.uptime
        };

        // COMPLETE PAYLOAD
        const stats = {
            timestamp: Date.now(),

            cpu: cpuData,
            memory: memoryData,
            gpu: gpuData,
            system: systemData
        };

        const payload = JSON.stringify({
            type: 'stats',
            data: stats
        });

        // Send to connected dashboards
        let sent = 0;

        wss.clients.forEach(client => {

            if (client.readyState === WebSocket.OPEN) {
                client.send(payload);
                sent++;
            }

        });

        // Terminal output
        console.clear();

        console.log('================================');
        console.log('     SYSTEM INTELLIGENCE');
        console.log('================================');

        console.log(
            `CPU Usage: ${cpuData.load}%`
        );

        console.log(
            `CPU Cores: ${cpuData.logicalCores}`
        );

        console.log(
            `RAM Usage: ${memoryData.usage}%`
        );

        console.log(
            `GPU Count: ${gpuData.length}`
        );

        console.log(
            `Connected Dashboards: ${sent}`
        );

        console.log('================================');

    } catch (error) {

        console.error(
            'Error collecting system statistics:',
            error.message
        );

    }
}

// ==========================================
// START SERVER
// ==========================================

server.listen(PORT, '127.0.0.1', () => {

    console.log('================================');
    console.log('SYSTEM INTELLIGENCE SERVER');
    console.log('================================');

    console.log(`Dashboard: http://localhost:${PORT}`);
    console.log(`WebSocket: ws://localhost:${PORT}`);

    console.log('================================');
    console.log('Broadcast loop running...');

    // Initial collection
    broadcastStats();

    // Update every second
    setInterval(broadcastStats, 1000);

});

// ==========================================
// SHUTDOWN
// ==========================================

process.on('SIGINT', () => {

    console.log('\nShutting down system monitor...');

    wss.close();
    server.close(() => process.exit(0));

});
