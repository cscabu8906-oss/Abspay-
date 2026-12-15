package com.example

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import com.google.firebase.FirebaseApp

class AbspayApplication : Application() {

    companion object {
        const val FCM_CHANNEL_ID = "abspay_alerts"
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        // Safely check/init Firebase ONLY for FCM if google-services.json is bundled.
        // Never throws when google-services.json is absent during pre-VPS staging.
        runCatching {
            if (FirebaseApp.getApps(this).isEmpty()) {
                FirebaseApp.initializeApp(this)
            }
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                FCM_CHANNEL_ID,
                "ABSPAY Transaction & Security Alerts",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Recharge, Bill Payment, Wallet, Refund, and Security OTP Alerts"
            }
            val manager = getSystemService(NotificationManager::class.java)
            manager?.createNotificationChannel(channel)
        }
    }
}
