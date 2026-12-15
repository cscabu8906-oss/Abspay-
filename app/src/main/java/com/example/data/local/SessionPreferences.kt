package com.example.data.local

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.example.BuildConfig
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import java.util.UUID

private val Context.dataStore by preferencesDataStore(name = "abspay_session_prefs")

class SessionPreferences(private val context: Context) {

    companion object {
        private val KEY_JWT_TOKEN = stringPreferencesKey("jwt_token")
        private val KEY_REFRESH_TOKEN = stringPreferencesKey("refresh_token")
        private val KEY_LANGUAGE = stringPreferencesKey("preferred_language")
        private val KEY_DARK_MODE = booleanPreferencesKey("dark_mode_enabled")
        private val KEY_DEVICE_ID = stringPreferencesKey("device_id")
        private val KEY_API_BASE_URL = stringPreferencesKey("api_base_url")
        private val KEY_FCM_TOKEN = stringPreferencesKey("fcm_token")
    }

    val jwtTokenFlow: Flow<String?> = context.dataStore.data.map { it[KEY_JWT_TOKEN] }
    val refreshTokenFlow: Flow<String?> = context.dataStore.data.map { it[KEY_REFRESH_TOKEN] }
    val languageFlow: Flow<String> = context.dataStore.data.map { it[KEY_LANGUAGE] ?: "en" }
    val darkModeFlow: Flow<Boolean> = context.dataStore.data.map { it[KEY_DARK_MODE] ?: false }
    val apiBaseUrlFlow: Flow<String> = context.dataStore.data.map {
        it[KEY_API_BASE_URL] ?: BuildConfig.DEFAULT_API_BASE_URL
    }

    suspend fun getOrCreateDeviceId(): String {
        val existing = context.dataStore.data.map { it[KEY_DEVICE_ID] }.first()
        if (!existing.isNullOrBlank()) return existing
        val created = "and_${UUID.randomUUID()}"
        context.dataStore.edit { it[KEY_DEVICE_ID] = created }
        return created
    }

    suspend fun getJwtToken(): String? = jwtTokenFlow.first()

    suspend fun getRefreshToken(): String? = refreshTokenFlow.first()

    suspend fun saveJwtToken(token: String) {
        context.dataStore.edit { it[KEY_JWT_TOKEN] = token }
    }

    suspend fun saveTokens(accessToken: String, refreshToken: String?) {
        context.dataStore.edit { prefs ->
            prefs[KEY_JWT_TOKEN] = accessToken
            if (!refreshToken.isNullOrBlank()) {
                prefs[KEY_REFRESH_TOKEN] = refreshToken
            }
        }
    }

    suspend fun clearSession() {
        context.dataStore.edit { prefs ->
            prefs.remove(KEY_JWT_TOKEN)
            prefs.remove(KEY_REFRESH_TOKEN)
        }
    }

    suspend fun saveLanguage(lang: String) {
        context.dataStore.edit { it[KEY_LANGUAGE] = lang }
    }

    suspend fun saveDarkMode(enabled: Boolean) {
        context.dataStore.edit { it[KEY_DARK_MODE] = enabled }
    }

    suspend fun getApiBaseUrl(): String = apiBaseUrlFlow.first()

    suspend fun saveApiBaseUrl(url: String) {
        val normalized = if (url.endsWith("/")) url else "$url/"
        context.dataStore.edit { it[KEY_API_BASE_URL] = normalized }
    }

    suspend fun saveFcmToken(token: String) {
        context.dataStore.edit { it[KEY_FCM_TOKEN] = token }
    }

    suspend fun getFcmToken(): String? = context.dataStore.data.map { it[KEY_FCM_TOKEN] }.first()
}
