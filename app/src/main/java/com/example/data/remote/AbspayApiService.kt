package com.example.data.remote

import okhttp3.ResponseBody
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query
import retrofit2.http.Streaming

interface AbspayApiService {

    @GET("health")
    suspend fun checkHealth(): HealthResponse

    @POST("auth/otp/send")
    suspend fun sendOtp(@Body body: SendOtpRequest): SendOtpResponse

    @POST("auth/otp/verify")
    suspend fun verifyOtp(@Body body: VerifyOtpRequest): VerifyOtpResponse

    @POST("auth/register")
    suspend fun register(@Body body: RegisterRequest): VerifyOtpResponse

    @POST("auth/login")
    suspend fun loginWithPassword(@Body body: PasswordLoginRequest): VerifyOtpResponse

    @POST("auth/forgot-password")
    suspend fun forgotPassword(@Body body: ForgotPasswordRequest): SendOtpResponse

    @POST("auth/reset-password")
    suspend fun resetPassword(@Body body: ResetPasswordRequest): GenericMessageResponse

    @POST("auth/logout")
    suspend fun logout(): GenericSuccessResponse

    @GET("devices")
    suspend fun getDevices(): DevicesResponse

    @POST("devices/fcm-token")
    suspend fun registerFcmToken(@Body body: FcmTokenRequest): GenericSuccessResponse

    @DELETE("devices/{id}")
    suspend fun revokeDevice(@Path("id") id: String): GenericSuccessResponse

    @GET("services/available")
    suspend fun getAvailableServices(): ServicesAvailableResponse

    @GET("customer/dashboard")
    suspend fun getDashboard(): DashboardResponse

    @PATCH("customer/preferences")
    suspend fun updatePreferences(@Body body: PreferencesRequest): GenericSuccessResponse

    @GET("wallet")
    suspend fun getWallet(
        @Query("preset") preset: String? = null,
        @Query("from") from: String? = null,
        @Query("to") to: String? = null,
        @Query("ledgerCategory") ledgerCategory: String? = null,
        @Query("status") status: String? = null,
        @Query("search") search: String? = null,
        @Query("limit") limit: Int = 80
    ): WalletResponse

    @Streaming
    @GET("wallet/reports/export")
    suspend fun exportWalletReport(
        @Query("format") format: String = "csv",
        @Query("preset") preset: String? = null,
        @Query("from") from: String? = null,
        @Query("to") to: String? = null,
        @Query("ledgerCategory") ledgerCategory: String? = null,
        @Query("status") status: String? = null,
        @Query("search") search: String? = null
    ): ResponseBody

    @GET("reports/transactions")
    suspend fun getTransactionReports(
        @Query("serviceCategory") serviceCategory: String? = null,
        @Query("status") status: String? = null,
        @Query("transactionId") transactionId: String? = null,
        @Query("mobileNumber") mobileNumber: String? = null,
        @Query("operator") operator: String? = null,
        @Query("preset") preset: String? = null,
        @Query("from") from: String? = null,
        @Query("to") to: String? = null,
        @Query("limit") limit: Int = 80
    ): TransactionsListResponse

    @Streaming
    @GET("reports/transactions/export")
    suspend fun exportTransactionReports(
        @Query("format") format: String = "csv",
        @Query("serviceCategory") serviceCategory: String? = null,
        @Query("status") status: String? = null,
        @Query("transactionId") transactionId: String? = null,
        @Query("mobileNumber") mobileNumber: String? = null,
        @Query("operator") operator: String? = null,
        @Query("preset") preset: String? = null,
        @Query("from") from: String? = null,
        @Query("to") to: String? = null
    ): ResponseBody

    @GET("commissions/summary")
    suspend fun getCommissionSummary(): CommissionSummaryResponse

    @GET("transactions")
    suspend fun getTransactions(
        @Query("type") type: String? = null,
        @Query("limit") limit: Int = 50
    ): TransactionsListResponse

    @GET("transactions/{id}/receipt")
    suspend fun getTransactionReceipt(@Path("id") id: String): ReceiptResponse

    @Streaming
    @GET("transactions/{id}/receipt")
    suspend fun downloadTransactionReceiptPdf(
        @Path("id") id: String,
        @Query("format") format: String = "pdf"
    ): ResponseBody

    @POST("recharge/mobile")
    suspend fun rechargeMobile(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body body: MobileRechargeRequest
    ): RechargeActionResponse

    @POST("recharge/dth")
    suspend fun rechargeDth(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body body: DthRechargeRequest
    ): RechargeActionResponse

    @POST("bills/fetch")
    suspend fun fetchBill(@Body body: BillFetchRequest): BillFetchResponse

    @POST("bills/pay")
    suspend fun payBill(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body body: BillPayRequest
    ): RechargeActionResponse

    @POST("payments/initiate")
    suspend fun initiatePayment(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body body: PaymentInitiateRequest
    ): PaymentInitiateResponse

    @POST("payments/verify")
    suspend fun verifyPayment(@Body body: PaymentVerifyRequest): GenericSuccessResponse

    @GET("notifications")
    suspend fun getNotifications(): NotificationsResponse

    @POST("notifications/read-all")
    suspend fun markAllNotificationsRead(): GenericSuccessResponse

    @GET("support/tickets")
    suspend fun getSupportTickets(): SupportTicketsResponse

    @POST("support/tickets")
    suspend fun createSupportTicket(@Body body: SupportTicketRequest): SupportCreateResponse

    @GET("website/bootstrap")
    suspend fun getWebsiteBootstrap(): WebsiteBootstrapResponse

    @GET("offers")
    suspend fun getOffers(): OffersResponse

    @POST("auth/b2b/register")
    suspend fun registerB2b(@Body body: B2bRegisterRequest): GenericSuccessResponse

    @GET("b2b/overview")
    suspend fun getB2bOverview(): B2bOverviewResponse

    @POST("b2b/settlements")
    suspend fun requestSettlement(@Body body: SettlementRequest): GenericSuccessResponse
}
