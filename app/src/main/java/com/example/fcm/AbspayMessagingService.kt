package com.example.fcm

import android.Manifest
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.example.AbspayApplication
import com.example.MainActivity
import com.example.R
import com.example.data.local.SessionPreferences
import com.example.data.remote.FcmTokenRequest
import com.example.data.remote.NetworkModule
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * Firebase Cloud Messaging (FCM) ONLY push service.
 * ABSPAY does NOT use Firestore, Realtime Database, Firebase Auth, Functions, or Storage.
 */
class AbspayMessagingService : FirebaseMessagingService() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        val prefs = SessionPreferences(applicationContext)
        serviceScope.launch {
            prefs.saveFcmToken(token)
            val jwt = prefs.getJwtToken()
            if (!jwt.isNullOrBlank()) {
                val deviceId = prefs.getOrCreateDeviceId()
                runCatching {
                    NetworkModule(prefs).api().registerFcmToken(
                        FcmTokenRequest(
                            deviceId = deviceId,
                            fcmToken = token,
                            deviceName = "${Build.MANUFACTURER} ${Build.MODEL}"
                        )
                    )
                }
            }
        }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        val title = message.notification?.title ?: message.data["title"] ?: "ABSPAY Alert"
        val body = message.notification?.body ?: message.data["body"] ?: "Transaction update received."

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ActivityCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            return
        }

        val tapIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            tapIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(this, AbspayApplication.FCM_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification_abspay)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()

        NotificationManagerCompat.from(this).notify(System.currentTimeMillis().toInt(), notification)
    }
}
