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

    // Master Admin Authentication & Control Endpoints
    @POST("auth/admin/login")
    suspend fun adminLogin(@Body body: AdminLoginRequest): VerifyOtpResponse

    @GET("admin/overview")
    suspend fun getAdminOverview(): AdminOverviewResponse

    @GET("admin/user-data/users")
    suspend fun getAdminUsers(
        @Query("q") q: String? = null,
        @Query("role") role: String? = null,
        @Query("limit") limit: Int = 50
    ): AdminUsersListResponse

    @POST("admin/users")
    suspend fun createAdminUser(@Body body: AdminCreateUserRequest): GenericSuccessResponse

    @PATCH("admin/customers/{id}")
    suspend fun updateAdminCustomer(@Path("id") id: String, @Body body: AdminCustomerPatchRequest): GenericSuccessResponse

    @GET("admin/distributors")
    suspend fun getAdminDistributors(): AdminDistributorsResponse

    @POST("admin/distributors")
    suspend fun createAdminDistributor(@Body body: AdminCreateDistributorRequest): GenericSuccessResponse

    @PATCH("admin/distributors/{id}")
    suspend fun updateAdminDistributor(@Path("id") id: String, @Body body: AdminPatchDistributorRequest): GenericSuccessResponse

    @GET("admin/super-distributors")
    suspend fun getAdminSuperDistributors(): AdminSuperDistributorsResponse

    @POST("admin/super-distributors")
    suspend fun createAdminSuperDistributor(@Body body: AdminCreateSuperDistRequest): GenericSuccessResponse

    @PATCH("admin/super-distributors/{id}")
    suspend fun updateAdminSuperDistributor(@Path("id") id: String, @Body body: AdminPatchSuperDistRequest): GenericSuccessResponse

    @GET("admin/sub-api-partners")
    suspend fun getAdminSubApiPartners(): AdminSubApiPartnersResponse

    @POST("admin/sub-api-partners")
    suspend fun createAdminSubApiPartner(@Body body: AdminCreateSubPartnerRequest): AdminPartnerCreatedResponse

    @POST("admin/api-clients/{id}/rotate-secret")
    suspend fun rotateAdminApiClientSecret(@Path("id") id: String): AdminPartnerCreatedResponse

    @POST("admin/api-clients/{id}/revoke")
    suspend fun revokeAdminApiClient(@Path("id") id: String): GenericSuccessResponse

    @GET("admin/services")
    suspend fun getAdminServices(): AdminServicesResponse

    @retrofit2.http.PUT("admin/services/{code}")
    suspend fun updateAdminService(@Path("code") code: String, @Body body: AdminServiceUpdateRequest): GenericSuccessResponse

    @retrofit2.http.PUT("admin/operators/{code}")
    suspend fun updateAdminOperator(@Path("code") code: String, @Body body: AdminOperatorUpdateRequest): GenericSuccessResponse

    @GET("admin/api-providers")
    suspend fun getAdminApiProviders(): AdminApiProvidersResponse

    @GET("admin/services/analytics")
    suspend fun getAdminServiceAnalytics(): AdminServiceAnalyticsResponse

    @POST("admin/api-providers")
    suspend fun createAdminApiProvider(@Body body: AdminCreateProviderRequest): GenericSuccessResponse

    @retrofit2.http.PUT("admin/api-providers/{code}")
    suspend fun updateAdminApiProvider(@Path("code") code: String, @Body body: AdminUpdateProviderRequest): GenericSuccessResponse

    @POST("admin/api-providers/{code}/health-check")
    suspend fun pingAdminApiProvider(@Path("code") code: String): AdminHealthCheckResponse

    @GET("admin/otp/config")
    suspend fun getAdminOtpConfig(): AdminOtpConfigResponse

    @retrofit2.http.PUT("admin/otp/email")
    suspend fun saveAdminEmailOtp(@Body body: AdminEmailOtpSaveRequest): GenericSuccessResponse

    @POST("admin/otp/email/test")
    suspend fun testAdminEmailOtp(@Body body: AdminTestEmailOtpRequest): AdminOtpTestResponse

    @retrofit2.http.PUT("admin/otp/sms")
    suspend fun saveAdminSmsOtp(@Body body: AdminSmsOtpSaveRequest): GenericSuccessResponse

    @POST("admin/otp/sms/test")
    suspend fun testAdminSmsOtp(@Body body: AdminTestSmsOtpRequest): AdminOtpTestResponse

    @GET("admin/security/overview")
    suspend fun getAdminSecurityOverview(): AdminSecurityOverviewResponse

    @retrofit2.http.PUT("admin/security/2fa-policy")
    suspend fun saveAdminGlobal2faPolicy(@Body body: AdminTwoFactorPolicyDto): GenericSuccessResponse

    @POST("admin/security/backup-codes")
    suspend fun generateAdminBackupCodes(): AdminBackupCodesResponse

    @POST("admin/security/users/{id}/emergency-2fa-reset")
    suspend fun emergencyResetAdminUser2fa(@Path("id") id: String, @Body body: AdminReasonRequest): GenericSuccessResponse

    @POST("admin/sessions/{id}/revoke")
    suspend fun revokeAdminSession(@Path("id") id: String): GenericSuccessResponse

    @GET("admin/payment-gateways")
    suspend fun getAdminPaymentGateways(): AdminPaymentGatewaysResponse

    @retrofit2.http.PUT("admin/payment-gateways/{code}")
    suspend fun updateAdminPaymentGateway(@Path("code") code: String, @Body body: AdminUpdateProviderRequest): GenericSuccessResponse

    @GET("admin/commissions")
    suspend fun getAdminCommissions(): AdminCommissionsResponse

    @POST("admin/commissions")
    suspend fun createAdminCommission(@Body body: AdminCreateCommissionRequest): GenericSuccessResponse

    @POST("admin/commissions/preview")
    suspend fun previewAdminCommission(@Body body: AdminCommissionPreviewRequest): AdminCommissionPreviewResponse

    @GET("admin/transactions")
    suspend fun getAdminTransactions(
        @Query("q") q: String? = null,
        @Query("status") status: String? = null,
        @Query("limit") limit: Int = 40
    ): AdminTransactionsResponse

    @POST("admin/transactions/{id}/reconcile")
    suspend fun reconcileAdminTransaction(@Path("id") id: String): AdminReconcileResponse

    @POST("admin/refunds/{id}/process")
    suspend fun processAdminRefund(@Path("id") id: String, @Body body: AdminReasonRequest): GenericSuccessResponse

    @GET("admin/wallets")
    suspend fun getAdminWallets(): AdminWalletsResponse

    @POST("admin/users/{id}/wallet-adjust")
    suspend fun adjustAdminWallet(@Path("id") id: String, @Body body: AdminWalletAdjustRequest): GenericSuccessResponse

    @GET("admin/settlements")
    suspend fun getAdminSettlements(): AdminSettlementsResponse

    @POST("admin/settlements/{id}/process")
    suspend fun processAdminSettlement(@Path("id") id: String, @Body body: AdminSettlementProcessRequest): GenericSuccessResponse

    @GET("admin/roles")
    suspend fun getAdminRoles(): AdminRolesResponse

    @GET("admin/audit-logs")
    suspend fun getAdminAuditLogs(): AdminAuditLogsResponse

    @GET("admin/db-monitoring")
    suspend fun getAdminDbMonitoring(): AdminDbMonitoringResponse

    @POST("admin/notifications/broadcast")
    suspend fun broadcastAdminFcm(@Body body: AdminBroadcastFcmRequest): AdminBroadcastFcmResponse
}
