const WebSocket = require('ws');
const jwt = require('jsonwebtoken');
const config = require('../config/env');

let wss = null;

function initWebSocketServer(httpServer) {
  wss = new WebSocket.Server({ server: httpServer, path: '/ws/live' });

  wss.on('connection', (ws, req) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const token = url.searchParams.get('token');
      if (!token) {
        ws.close(4001, 'Authentication token required');
        return;
      }
      const claims = jwt.verify(token, config.jwtSecret);
      ws.user = claims;
      ws.send(JSON.stringify({ type: 'connected', role: claims.role, ts: new Date().toISOString() }));
    } catch {
      ws.close(4003, 'Invalid token');
    }
  });

  return wss;
}

function broadcastEvent(event) {
  if (!wss) return;
  const payload = JSON.stringify({ ...event, ts: new Date().toISOString() });
  for (const client of wss.clients) {
    if (client.readyState !== WebSocket.OPEN || !client.user) continue;
    const isAdmin = ['super_admin', 'company_admin'].includes(client.user.role);
    if (isAdmin || (event.userId && event.userId === client.user.sub)) {
      client.send(payload);
    }
  }
}

module.exports = { initWebSocketServer, broadcastEvent };
