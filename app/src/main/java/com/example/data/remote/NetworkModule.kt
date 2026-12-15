package com.example.data.remote

import com.example.data.local.SessionPreferences
import com.squareup.moshi.Moshi
import com.squareup.moshi.kotlin.reflect.KotlinJsonAdapterFactory
import kotlinx.coroutines.runBlocking
import okhttp3.Authenticator
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.Route
import okhttp3.logging.HttpLoggingInterceptor
import org.json.JSONObject
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.converter.moshi.MoshiConverterFactory
import java.io.IOException
import java.util.concurrent.TimeUnit

class NetworkModule(private val prefs: SessionPreferences) {

    private val moshi: Moshi = Moshi.Builder()
        .addLast(KotlinJsonAdapterFactory())
        .build()

    @Volatile
    private var cachedBaseUrl: String? = null

    @Volatile
    private var cachedService: AbspayApiService? = null

    private val refreshLock = Any()

    private val bareClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .build()

    private val authInterceptor = Interceptor { chain ->
        val token = runBlocking { prefs.getJwtToken() }
        val reqBuilder = chain.request().newBuilder()
            .header("Accept", "application/json")
        if (!token.isNullOrBlank()) {
            reqBuilder.header("Authorization", "Bearer $token")
        }
        chain.proceed(reqBuilder.build())
    }

    private val tokenAuthenticator = object : Authenticator {
        override fun authenticate(route: Route?, response: Response): Request? {
            if (response.request.url.encodedPath.contains("auth/refresh")) {
                runBlocking { prefs.clearSession() }
                return null
            }
            if (responseCount(response) >= 2) {
                return null
            }

            synchronized(refreshLock) {
                val failedAuthHeader = response.request.header("Authorization")
                val currentToken = runBlocking { prefs.getJwtToken() }
                if (!currentToken.isNullOrBlank() && failedAuthHeader != "Bearer $currentToken") {
                    return response.request.newBuilder()
                        .header("Authorization", "Bearer $currentToken")
                        .build()
                }

                val refreshToken = runBlocking { prefs.getRefreshToken() }
                if (refreshToken.isNullOrBlank()) {
                    runBlocking { prefs.clearSession() }
                    return null
                }

                val baseUrl = runBlocking { prefs.getApiBaseUrl() }.let {
                    if (it.endsWith("/")) it else "$it/"
                }
                val payload = JSONObject()
                    .put("refreshToken", refreshToken)
                    .put("platform", "android")
                    .toString()

                val refreshReq = Request.Builder()
                    .url("${baseUrl}auth/refresh")
                    .post(payload.toRequestBody("application/json; charset=utf-8".toMediaType()))
                    .header("Accept", "application/json")
                    .header("X-Requested-With", "ABSPAY-Android")
                    .build()

                return runCatching {
                    bareClient.newCall(refreshReq).execute().use { refreshResp ->
                        val bodyStr = refreshResp.body?.string().orEmpty()
                        if (!refreshResp.isSuccessful) {
                            runBlocking { prefs.clearSession() }
                            return null
                        }
                        val json = JSONObject(bodyStr)
                        val newAccess = json.optString("token")
                        val newRefresh = json.optString("refreshToken").takeIf { it.isNotBlank() }
                        if (newAccess.isBlank()) {
                            runBlocking { prefs.clearSession() }
                            return null
                        }
                        runBlocking { prefs.saveTokens(newAccess, newRefresh) }
                        response.request.newBuilder()
                            .header("Authorization", "Bearer $newAccess")
                            .build()
                    }
                }.getOrElse {
                    null
                }
            }
        }
    }

    private fun responseCount(response: Response): Int {
        var count = 1
        var prior = response.priorResponse
        while (prior != null) {
            count++
            prior = prior.priorResponse
        }
        return count
    }

    private val okHttpClient: OkHttpClient = OkHttpClient.Builder()
        .addInterceptor(authInterceptor)
        .authenticator(tokenAuthenticator)
        .addInterceptor(HttpLoggingInterceptor().apply {
            level = HttpLoggingInterceptor.Level.BASIC
        })
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(35, TimeUnit.SECONDS)
        .writeTimeout(25, TimeUnit.SECONDS)
        .build()

    suspend fun api(): AbspayApiService {
        val baseUrl = prefs.getApiBaseUrl()
        val existing = cachedService
        if (existing != null && cachedBaseUrl == baseUrl) {
            return existing
        }
        val normalized = if (baseUrl.endsWith("/")) baseUrl else "$baseUrl/"
        val retrofit = Retrofit.Builder()
            .baseUrl(normalized)
            .client(okHttpClient)
            .addConverterFactory(MoshiConverterFactory.create(moshi))
            .build()
        val created = retrofit.create(AbspayApiService::class.java)
        cachedBaseUrl = baseUrl
        cachedService = created
        return created
    }

    fun invalidate() {
        cachedService = null
    }
}

fun Throwable.toFriendlyMessage(currentBaseUrl: String): String {
    return when (this) {
        is HttpException -> {
            val raw = response()?.errorBody()?.string().orEmpty()
            val parsed = runCatching { JSONObject(raw).optString("error") }.getOrNull()
            if (!parsed.isNullOrBlank()) parsed else "Server error (${code()})"
        }
        is IOException -> {
            "Cannot reach Hostinger VPS backend ($currentBaseUrl). Verify your server URL in Endpoint Settings."
        }
        else -> localizedMessage ?: "Unexpected error occurred"
    }
}
