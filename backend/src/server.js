const http = require('http');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const config = require('./config/env');
const { pool } = require('./db/pool');
const { initFcmOnly } = require('./services/fcm');
const { cleanupExpiredOtps } = require('./services/otp');
const { initWebSocketServer } = require('./services/websocket');

const authRoutes = require('./routes/auth');
const customerRoutes = require('./routes/customer');
const rechargeRoutes = require('./routes/recharge');
const masterApiRoutes = require('./routes/masterApi');
const b2bRoutes = require('./routes/b2b');
const adminRoutes = require('./routes/admin');

const app = express();
app.set('trust proxy', 1);

app.use(helmet({
  contentSecurityPolicy: false // Web portal uses inline modern UI templates cleanly; Nginx enforces strict CSP in prod
}));
const allowedOrigins = config.webOrigin === '*'
  ? true
  : config.webOrigin.split(',').map((o) => o.trim()).filter(Boolean);
app.use(cors({ origin: allowedOrigins, credentials: true }));

app.use(express.json({
  limit: '1mb',
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  }
}));

app.use('/api/', rateLimit({
  windowMs: 60 * 1000,
  max: 180,
  standardHeaders: true,
  legacyHeaders: false
}));

// Health & readiness probe
app.get('/api/v1/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({
      status: 'ok',
      service: 'ABSPAY Hostinger VPS Central Backend',
      database: 'postgresql_connected',
      firebaseMode: 'fcm_push_only',
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    res.status(503).json({ status: 'degraded', error: err.message });
  }
});

// Unified REST API Routes
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/customer', customerRoutes);
app.use('/api/v1/recharge', rechargeRoutes);
app.use('/api/v1', rechargeRoutes); // exposes /api/v1/bills/* and /api/v1/payments/*
app.use('/api/v1', customerRoutes); // exposes /api/v1/wallet, /api/v1/transactions, /api/v1/notifications, /api/v1/offers, /api/v1/support/*
app.use('/api/v1', authRoutes);     // exposes /api/v1/devices/*
app.use('/api/v1/b2b', b2bRoutes);
app.use('/api/v1/admin', adminRoutes);

// B2B Master Recharge API (HMAC + IP Whitelist)
app.use('/api/master/v1', masterApiRoutes);

// Serve centralized Website, B2B/Distributor/Retailer Portals, Admin Panel, and API Developer Portal
const webDir = path.join(__dirname, '../../web');
app.use(express.static(webDir));
app.get([
  '/', '/portal', '/dashboard', '/admin', '/admin/*', '/docs', '/b2b', '/api-dashboard',
  '/services', '/wallet', '/reports', '/commissions', '/about', '/forgot-password'
], (_req, res) => {
  res.sendFile(path.join(webDir, 'index.html'));
});

const server = http.createServer(app);
initWebSocketServer(server);
initFcmOnly();

// Periodic OTP cleanup (every 6 hours)
setInterval(() => {
  cleanupExpiredOtps().catch(() => {});
}, 6 * 60 * 60 * 1000);

server.listen(config.port, () => {
  console.log(`[ABSPAY Backend] Running on port ${config.port} (${config.nodeEnv})`);
});
