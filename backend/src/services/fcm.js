const fs = require('fs');
const admin = require('firebase-admin');
const config = require('../config/env');
const { pool } = require('../db/pool');

// IMPORTANT: Firebase Admin SDK is initialized ONLY for Firebase Cloud Messaging (FCM).
// ABSPAY does NOT use Firestore, Realtime Database, Firebase Auth, Functions, or Storage.
let messagingInstance = null;

function initFcmOnly() {
  if (messagingInstance) return messagingInstance;
  if (!config.firebaseServiceAccountPath || !fs.existsSync(config.firebaseServiceAccountPath)) {
    return null;
  }
  try {
    if (admin.apps.length === 0) {
      const serviceAccount = JSON.parse(fs.readFileSync(config.firebaseServiceAccountPath, 'utf8'));
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount)
      });
    }
    messagingInstance = admin.messaging();
    return messagingInstance;
  } catch (err) {
    console.error('[FCM Init Error]', err.message);
    return null;
  }
}

async function sendNotification({ userId, eventType, title, body, dataPayload = {} }) {
  // Always persist business notification record in Hostinger PostgreSQL first
  const inserted = await pool.query(
    `INSERT INTO notifications (user_id, event_type, title, body, data_payload, delivery_status)
     VALUES ($1, $2, $3, $4, $5::jsonb, 'queued')
     RETURNING id`,
    [userId, eventType, title, body, JSON.stringify(dataPayload)]
  );
  const notificationId = inserted.rows[0].id;

  const messaging = initFcmOnly();
  if (!messaging) {
    await pool.query(
      `UPDATE notifications SET delivery_status = 'in_app_only' WHERE id = $1`,
      [notificationId]
    );
    return { notificationId, deliveredViaFcm: false, reason: 'FCM service account not configured on VPS' };
  }

  const deviceRes = await pool.query(
    `SELECT id, fcm_token FROM devices
     WHERE user_id = $1 AND is_revoked = FALSE AND fcm_token IS NOT NULL AND fcm_token <> ''`,
    [userId]
  );

  if (deviceRes.rows.length === 0) {
    await pool.query(
      `UPDATE notifications SET delivery_status = 'in_app_only' WHERE id = $1`,
      [notificationId]
    );
    return { notificationId, deliveredViaFcm: false, reason: 'No active FCM device token' };
  }

  const tokens = deviceRes.rows.map((d) => d.fcm_token);
  const stringData = Object.fromEntries(
    Object.entries({ ...dataPayload, eventType, notificationId }).map(([k, v]) => [k, String(v)])
  );

  try {
    const response = await messaging.sendEachForMulticast({
      tokens,
      notification: { title, body },
      data: stringData,
      android: {
        priority: 'high',
        notification: { channelId: 'abspay_alerts', sound: 'default' }
      }
    });

    const firstSuccess = response.responses.find((r) => r.success);
    await pool.query(
      `UPDATE notifications
       SET delivery_status = $1, fcm_message_id = $2
       WHERE id = $3`,
      [response.successCount > 0 ? 'sent' : 'failed', firstSuccess?.messageId || null, notificationId]
    );

    return {
      notificationId,
      deliveredViaFcm: response.successCount > 0,
      successCount: response.successCount,
      failureCount: response.failureCount
    };
  } catch (err) {
    await pool.query(`UPDATE notifications SET delivery_status = 'failed' WHERE id = $1`, [notificationId]);
    return { notificationId, deliveredViaFcm: false, error: err.message };
  }
}

async function broadcastAnnouncement({ title, body, dataPayload = {} }) {
  const usersRes = await pool.query('SELECT id FROM customers WHERE is_active = TRUE');
  const results = [];
  for (const u of usersRes.rows) {
    results.push(
      await sendNotification({
        userId: u.id,
        eventType: 'admin_announcement',
        title,
        body,
        dataPayload
      })
    );
  }
  return results;
}

module.exports = { initFcmOnly, sendNotification, broadcastAnnouncement };
