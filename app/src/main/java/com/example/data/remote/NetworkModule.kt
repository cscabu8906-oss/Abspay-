package com.example.data.remote

import com.example.data.local.SessionPreferences
import com.squareup.moshi.Moshi
import com.squareup.moshi.kotlin.reflect.KotlinJsonAdapterFactory
import kotlinx.coroutines.runBlocking
import okhttp3.Interceptor
import okhttp3.OkHttpClient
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

    private val authInterceptor = Interceptor { chain ->
        val token = runBlocking { prefs.getJwtToken() }
        val reqBuilder = chain.request().newBuilder()
            .header("Accept", "application/json")
        if (!token.isNullOrBlank()) {
            reqBuilder.header("Authorization", "Bearer $token")
        }
        chain.proceed(reqBuilder.build())
    }

    private val okHttpClient: OkHttpClient = OkHttpClient.Builder()
        .addInterceptor(authInterceptor)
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
