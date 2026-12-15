package com.example.data.remote

import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

interface AbspayApiService {

    @GET("health")
    suspend fun checkHealth(): HealthResponse

    @POST("auth/otp/send")
    suspend fun sendOtp(@Body body: SendOtpRequest): SendOtpResponse

    @POST("auth/otp/verify")
    suspend fun verifyOtp(@Body body: VerifyOtpRequest): VerifyOtpResponse

    @POST("auth/logout")
    suspend fun logout(): GenericSuccessResponse

    @GET("devices")
    suspend fun getDevices(): DevicesResponse

    @POST("devices/fcm-token")
    suspend fun registerFcmToken(@Body body: FcmTokenRequest): GenericSuccessResponse

    @DELETE("devices/{id}")
    suspend fun revokeDevice(@Path("id") id: String): GenericSuccessResponse

    @GET("customer/dashboard")
    suspend fun getDashboard(): DashboardResponse

    @PATCH("customer/preferences")
    suspend fun updatePreferences(@Body body: PreferencesRequest): GenericSuccessResponse

    @GET("wallet")
    suspend fun getWallet(): WalletResponse

    @GET("transactions")
    suspend fun getTransactions(
        @Query("type") type: String? = null,
        @Query("limit") limit: Int = 50
    ): TransactionsListResponse

    @GET("transactions/{id}/receipt")
    suspend fun getTransactionReceipt(@Path("id") id: String): ReceiptResponse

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

    @POST("b2b/api-clients")
    suspend fun createApiClient(@Body body: CreateApiClientRequest): CreateApiClientResponse

    @POST("b2b/settlements")
    suspend fun requestSettlement(@Body body: SettlementRequest): GenericSuccessResponse

    @POST("auth/admin/login")
    suspend fun adminLogin(@Body body: AdminLoginRequest): VerifyOtpResponse

    @GET("admin/overview")
    suspend fun getAdminOverview(): AdminOverviewResponse

    @GET("admin/companies")
    suspend fun getAdminCompanies(): AdminCompaniesResponse

    @PATCH("admin/companies/{id}")
    suspend fun approveCompany(@Path("id") id: String, @Body body: ApproveCompanyRequest): GenericSuccessResponse

    @GET("admin/providers")
    suspend fun getAdminProviders(): AdminProvidersResponse

    @POST("admin/notifications/broadcast")
    suspend fun broadcastFcm(@Body body: FcmBroadcastRequest): GenericSuccessResponse
}
