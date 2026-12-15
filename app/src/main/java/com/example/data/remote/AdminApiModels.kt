package com.example.data.remote

import com.squareup.moshi.Json
import com.squareup.moshi.JsonClass

@JsonClass(generateAdapter = true)
data class AdminLoginRequest(
    val email: String,
    val password: String,
    val totpCode: String? = null,
    val deviceId: String,
    val deviceName: String,
    val platform: String = "android",
    val osVersion: String,
    val appVersion: String,
    val fcmToken: String? = null
)

@JsonClass(generateAdapter = true)
data class AdminMetricsDto(
    val totalRegisteredUsers: Int = 0,
    val activeUsers: Int = 0,
    val blockedUsers: Int = 0,
    val totalWalletFloatPaise: Long = 0L,
    val totalCompanies: Int = 0,
    val pendingCompanies: Int = 0,
    val totalSuperDistributors: Int = 0,
    val totalDistributors: Int = 0,
    val totalRetailers: Int = 0,
    val totalSubApiPartners: Int = 0,
    val totalTransactions: Int = 0,
    val totalRechargeAmountPaise: Long = 0L,
    val totalBillPaymentAmountPaise: Long = 0L,
    val successfulTransactions: Int = 0,
    val pendingTransactions: Int = 0,
    val failedTransactions: Int = 0,
    val totalWalletCreditPaise: Long = 0L,
    val totalWalletDebitPaise: Long = 0L,
    val totalCommissionPaise: Long = 0L,
    val netBusinessRevenuePaise: Long = 0L,
    val pendingRefunds: Int = 0,
    val pendingSettlements: Int = 0,
    val apiCalls24h: Int = 0
)

@JsonClass(generateAdapter = true)
data class AdminDailySeriesDto(
    val day: String = "",
    @Json(name = "txn_count") val txnCount: Int = 0,
    @Json(name = "success_count") val successCount: Int = 0,
    @Json(name = "volume_paise") val volumePaise: Long = 0L
)

@JsonClass(generateAdapter = true)
data class AdminCategorySplitDto(
    @Json(name = "txn_type") val txnType: String = "",
    val count: Int = 0,
    @Json(name = "volume_paise") val volumePaise: Long = 0L
)

@JsonClass(generateAdapter = true)
data class AdminChartsDto(
    val dailyVolume7d: List<AdminDailySeriesDto> = emptyList(),
    val categorySplit: List<AdminCategorySplitDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class AdminOverviewResponse(
    val metrics: AdminMetricsDto = AdminMetricsDto(),
    val charts: AdminChartsDto = AdminChartsDto()
)

@JsonClass(generateAdapter = true)
data class AdminUserDto(
    val id: String = "",
    @Json(name = "full_name") val fullName: String = "",
    val mobile: String? = null,
    val email: String? = null,
    val role: String = "customer",
    @Json(name = "kyc_status") val kycStatus: String = "pending",
    @Json(name = "wallet_balance_paise") val walletBalancePaise: Long = 0L,
    @Json(name = "daily_txn_limit_paise") val dailyTxnLimitPaise: Long = 50000000L,
    @Json(name = "suspicious_flag") val suspiciousFlag: Boolean = false,
    @Json(name = "suspension_reason") val suspensionReason: String? = null,
    @Json(name = "is_active") val isActive: Boolean = true,
    @Json(name = "totp_enabled") val totpEnabled: Boolean = false,
    @Json(name = "two_factor_policy") val twoFactorPolicy: String? = null,
    @Json(name = "total_txns") val totalTxns: Int = 0,
    @Json(name = "total_volume_paise") val totalVolumePaise: Long = 0L,
    @Json(name = "created_at") val createdAt: String = ""
)

@JsonClass(generateAdapter = true)
data class AdminUsersListResponse(
    val customers: List<AdminUserDto> = emptyList(),
    val total: Int = 0
)

@JsonClass(generateAdapter = true)
data class AdminCustomerPatchRequest(
    val isActive: Boolean? = null,
    val suspensionReason: String? = null,
    val kycStatus: String? = null,
    val role: String? = null,
    val dailyTxnLimitRupees: Double? = null
)

@JsonClass(generateAdapter = true)
data class AdminCreateUserRequest(
    val fullName: String,
    val mobile: String,
    val email: String,
    val password: String,
    val role: String
)

@JsonClass(generateAdapter = true)
data class AdminDistributorDto(
    val id: String = "",
    @Json(name = "user_id") val userId: String = "",
    @Json(name = "business_name") val businessName: String = "",
    @Json(name = "full_name") val fullName: String = "",
    val mobile: String? = null,
    val email: String? = null,
    val territory: String = "",
    @Json(name = "super_distributor_id") val superDistributorId: String? = null,
    @Json(name = "super_distributor_name") val superDistributorName: String? = null,
    @Json(name = "commission_tier") val commissionTier: String = "gold",
    @Json(name = "commission_share_percent") val commissionSharePercent: Double = 0.0,
    @Json(name = "max_retailers") val maxRetailers: Int = 50,
    @Json(name = "retailer_count") val retailerCount: Int = 0,
    @Json(name = "wallet_balance_paise") val walletBalancePaise: Long = 0L,
    val status: String = "active"
)

@JsonClass(generateAdapter = true)
data class AdminDistributorsResponse(
    val distributors: List<AdminDistributorDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class AdminCreateDistributorRequest(
    val fullName: String,
    val businessName: String,
    val mobile: String,
    val email: String,
    val password: String,
    val territory: String,
    val superDistributorId: String? = null,
    val commissionSharePercent: Double = 0.25
)

@JsonClass(generateAdapter = true)
data class AdminPatchDistributorRequest(
    val status: String? = null,
    val superDistributorId: String? = null,
    val commissionSharePercent: Double? = null
)

@JsonClass(generateAdapter = true)
data class AdminSuperDistributorDto(
    val id: String = "",
    @Json(name = "user_id") val userId: String = "",
    @Json(name = "business_name") val businessName: String = "",
    @Json(name = "full_name") val fullName: String = "",
    val mobile: String? = null,
    val email: String? = null,
    val region: String = "ALL",
    @Json(name = "commission_tier") val commissionTier: String = "super_gold",
    @Json(name = "commission_share_percent") val commissionSharePercent: Double = 0.5,
    @Json(name = "distributor_count") val distributorCount: Int = 0,
    @Json(name = "max_distributors") val maxDistributors: Int = 100,
    @Json(name = "wallet_balance_paise") val walletBalancePaise: Long = 0L,
    @Json(name = "own_volume_paise") val ownVolumePaise: Long = 0L,
    val status: String = "active"
)

@JsonClass(generateAdapter = true)
data class AdminSuperDistributorsResponse(
    val superDistributors: List<AdminSuperDistributorDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class AdminCreateSuperDistRequest(
    val fullName: String,
    val businessName: String,
    val mobile: String,
    val email: String,
    val password: String,
    val region: String = "IN",
    val commissionSharePercent: Double = 0.5
)

@JsonClass(generateAdapter = true)
data class AdminPatchSuperDistRequest(
    val status: String,
    val reason: String? = null
)

@JsonClass(generateAdapter = true)
data class AdminSubApiPartnerDto(
    val id: String = "",
    @Json(name = "partner_name") val partnerName: String = "",
    @Json(name = "full_name") val fullName: String = "",
    val email: String? = null,
    @Json(name = "api_client_id") val apiClientId: String? = null,
    @Json(name = "client_id") val clientId: String? = null,
    @Json(name = "api_key_preview") val apiKeyPreview: String? = null,
    @Json(name = "live_enabled") val liveEnabled: Boolean = false,
    @Json(name = "rate_limit_per_min") val rateLimitPerMin: Int = 60,
    @Json(name = "wallet_balance_paise") val walletBalancePaise: Long = 0L,
    @Json(name = "total_api_txns") val totalApiTxns: Int = 0,
    @Json(name = "api_volume_paise") val apiVolumePaise: Long = 0L,
    @Json(name = "webhook_url") val webhookUrl: String? = null,
    val status: String = "active"
)

@JsonClass(generateAdapter = true)
data class AdminWebhookLogDto(
    val id: String = "",
    @Json(name = "client_name") val clientName: String? = null,
    @Json(name = "event_type") val eventType: String = "",
    @Json(name = "target_url") val targetUrl: String = "",
    @Json(name = "http_status") val httpStatus: Int? = null,
    val status: String = ""
)

@JsonClass(generateAdapter = true)
data class AdminSubApiPartnersResponse(
    val partners: List<AdminSubApiPartnerDto> = emptyList(),
    val webhookLogs: List<AdminWebhookLogDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class AdminCreateSubPartnerRequest(
    val fullName: String,
    val partnerName: String,
    val email: String,
    val mobile: String,
    val password: String,
    val webhookUrl: String = "",
    val ipWhitelist: List<String> = emptyList(),
    val allowedServices: List<String> = listOf("mobile_prepaid", "dth", "electricity"),
    val rateLimitPerMin: Int = 60
)

@JsonClass(generateAdapter = true)
data class AdminOneTimeCredsDto(
    val clientId: String = "",
    val apiSecret: String = "",
    val hmacSigningSecret: String = "",
    val note: String = ""
)

@JsonClass(generateAdapter = true)
data class AdminPartnerCreatedResponse(
    val success: Boolean = false,
    val oneTimeCredentials: AdminOneTimeCredsDto? = null
)

@JsonClass(generateAdapter = true)
data class AdminServiceConfigDto(
    @Json(name = "service_code") val serviceCode: String = "",
    @Json(name = "display_name") val displayName: String = "",
    val category: String = "",
    @Json(name = "provider_code") val providerCode: String = "",
    @Json(name = "is_enabled") val isEnabled: Boolean = true,
    @Json(name = "maintenance_mode") val maintenanceMode: Boolean = false,
    @Json(name = "b2b_api_enabled") val b2bApiEnabled: Boolean = true,
    @Json(name = "min_amount_paise") val minAmountPaise: Long = 1000L,
    @Json(name = "max_amount_paise") val maxAmountPaise: Long = 5000000L,
    @Json(name = "daily_limit_paise") val dailyLimitPaise: Long = 25000000L
)

@JsonClass(generateAdapter = true)
data class AdminOperatorConfigDto(
    @Json(name = "operator_code") val operatorCode: String = "",
    @Json(name = "operator_name") val operatorName: String = "",
    @Json(name = "service_code") val serviceCode: String = "",
    @Json(name = "is_enabled") val isEnabled: Boolean = true
)

@JsonClass(generateAdapter = true)
data class AdminServicesResponse(
    val services: List<AdminServiceConfigDto> = emptyList(),
    val operators: List<AdminOperatorConfigDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class AdminServiceUpdateRequest(
    val isEnabled: Boolean? = null,
    val maintenanceMode: Boolean? = null,
    val b2bApiEnabled: Boolean? = null
)

@JsonClass(generateAdapter = true)
data class AdminOperatorUpdateRequest(
    val isEnabled: Boolean
)

@JsonClass(generateAdapter = true)
data class AdminApiProviderDto(
    @Json(name = "provider_code") val providerCode: String = "",
    @Json(name = "provider_name") val providerName: String = "",
    val category: String = "",
    @Json(name = "base_url") val baseUrl: String? = null,
    @Json(name = "is_sandbox") val isSandbox: Boolean = true,
    @Json(name = "is_active") val isActive: Boolean = true,
    @Json(name = "routing_weight") val routingWeight: Int = 100,
    @Json(name = "timeout_ms") val timeoutMs: Int = 15000,
    @Json(name = "last_health_status") val lastHealthStatus: String = "unknown",
    @Json(name = "last_latency_ms") val lastLatencyMs: Int? = null,
    val hasApiKey: Boolean = false,
    val hasApiSecret: Boolean = false,
    val hasWebhookSecret: Boolean = false,
    val maskedApiKey: String = "",
    @Json(name = "supported_methods") val supportedMethods: List<String> = emptyList()
)

@JsonClass(generateAdapter = true)
data class AdminApiProvidersResponse(
    val providers: List<AdminApiProviderDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class AdminServiceAnalyticDto(
    @Json(name = "service_code") val serviceCode: String = "",
    val total: Int = 0,
    @Json(name = "success_count") val successCount: Int = 0,
    @Json(name = "pending_count") val pendingCount: Int = 0,
    @Json(name = "failed_count") val failedCount: Int = 0,
    @Json(name = "success_volume_paise") val successVolumePaise: Long = 0L
)

@JsonClass(generateAdapter = true)
data class AdminServiceAnalyticsResponse(
    val analytics: List<AdminServiceAnalyticDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class AdminCreateProviderRequest(
    val providerCode: String,
    val providerName: String,
    val category: String,
    val baseUrl: String,
    val apiKey: String = "",
    val apiSecret: String = ""
)

@JsonClass(generateAdapter = true)
data class AdminUpdateProviderRequest(
    val baseUrl: String? = null,
    val isActive: Boolean? = null,
    val isSandbox: Boolean? = null,
    val apiKey: String? = null,
    val keyId: String? = null,
    val keySecret: String? = null,
    val webhookSecret: String? = null,
    val supportedMethods: List<String>? = null
)

@JsonClass(generateAdapter = true)
data class AdminHealthResultDto(
    val providerCode: String = "",
    val status: String = "",
    val latencyMs: Int? = null,
    val message: String? = null
)

@JsonClass(generateAdapter = true)
data class AdminHealthCheckResponse(
    val success: Boolean = false,
    val health: AdminHealthResultDto? = null
)

@JsonClass(generateAdapter = true)
data class AdminEmailOtpConfigDto(
    val host: String = "",
    val port: Int = 465,
    val username: String = "",
    val hasPassword: Boolean = false,
    val senderName: String = "",
    val senderEmail: String = "",
    val expiryMinutes: Int = 10,
    val resendCooldownSeconds: Int = 60
)

@JsonClass(generateAdapter = true)
data class AdminSmsOtpConfigDto(
    val providerName: String = "",
    val providerUrl: String = "",
    val hasAuthKey: Boolean = false,
    val entityId: String = "",
    val senderId: String = "",
    val expiryMinutes: Int = 10,
    val resendCooldownSeconds: Int = 60,
    val maxPerHour: Int = 5
)

@JsonClass(generateAdapter = true)
data class AdminOtpDeliveryLogDto(
    val id: String = "",
    val channel: String = "",
    @Json(name = "recipient_masked") val recipientMasked: String = "",
    val purpose: String = "",
    val status: String = "",
    @Json(name = "created_at") val createdAt: String = ""
)

@JsonClass(generateAdapter = true)
data class AdminOtpConfigResponse(
    val emailOtp: AdminEmailOtpConfigDto = AdminEmailOtpConfigDto(),
    val smsOtp: AdminSmsOtpConfigDto = AdminSmsOtpConfigDto(),
    val deliveryLogs: List<AdminOtpDeliveryLogDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class AdminEmailOtpSaveRequest(
    val host: String,
    val port: Int,
    val username: String,
    val password: String? = null,
    val senderName: String,
    val senderEmail: String,
    val expiryMinutes: Int = 10
)

@JsonClass(generateAdapter = true)
data class AdminSmsOtpSaveRequest(
    val providerName: String,
    val providerUrl: String,
    val authKey: String? = null,
    val entityId: String,
    val senderId: String,
    val expiryMinutes: Int = 10
)

@JsonClass(generateAdapter = true)
data class AdminTestEmailOtpRequest(val recipientEmail: String)

@JsonClass(generateAdapter = true)
data class AdminTestSmsOtpRequest(val recipientMobile: String)

@JsonClass(generateAdapter = true)
data class AdminOtpTestResponse(
    val success: Boolean = false,
    val recipientMasked: String = ""
)

@JsonClass(generateAdapter = true)
data class AdminTwoFactorPolicyDto(
    val globalEnforcement: String = "optional",
    val enforcePrivilegedRoles: Boolean = true
)

@JsonClass(generateAdapter = true)
data class AdminSecurityStatsDto(
    @Json(name = "total_users") val totalUsers: Int = 0,
    @Json(name = "totp_enabled_users") val totpEnabledUsers: Int = 0,
    @Json(name = "admin_totp_enabled") val adminTotpEnabled: Int = 0,
    @Json(name = "total_admins") val totalAdmins: Int = 0,
    @Json(name = "suspicious_accounts") val suspiciousAccounts: Int = 0
)

@JsonClass(generateAdapter = true)
data class AdminActiveSessionDto(
    val id: String = "",
    @Json(name = "full_name") val fullName: String = "",
    val role: String = "",
    @Json(name = "device_name") val deviceName: String? = null,
    val platform: String = "",
    @Json(name = "ip_address") val ipAddress: String? = null
)

@JsonClass(generateAdapter = true)
data class AdminSecurityOverviewResponse(
    val policy: AdminTwoFactorPolicyDto = AdminTwoFactorPolicyDto(),
    val stats: AdminSecurityStatsDto = AdminSecurityStatsDto(),
    val activeSessions: List<AdminActiveSessionDto> = emptyList(),
    val suspiciousUsers: List<AdminUserDto> = emptyList(),
    val myRemainingBackupCodes: Int = 0
)

@JsonClass(generateAdapter = true)
data class AdminBackupCodesResponse(
    val success: Boolean = false,
    val backupCodes: List<String> = emptyList(),
    val note: String = ""
)

@JsonClass(generateAdapter = true)
data class AdminReasonRequest(val reason: String)

@JsonClass(generateAdapter = true)
data class AdminPaymentRecordDto(
    val id: String = "",
    @Json(name = "full_name") val fullName: String = "",
    @Json(name = "gateway_code") val gatewayCode: String = "",
    @Json(name = "gateway_order_id") val gatewayOrderId: String = "",
    @Json(name = "amount_paise") val amountPaise: Long = 0L,
    @Json(name = "signature_verified") val signatureVerified: Boolean = false,
    @Json(name = "webhook_verified") val webhookVerified: Boolean = false,
    val status: String = ""
)

@JsonClass(generateAdapter = true)
data class AdminPaymentSummaryDto(
    @Json(name = "captured_count") val capturedCount: Int = 0,
    @Json(name = "pending_count") val pendingCount: Int = 0,
    @Json(name = "failed_count") val failedCount: Int = 0,
    @Json(name = "captured_volume_paise") val capturedVolumePaise: Long = 0L
)

@JsonClass(generateAdapter = true)
data class AdminPaymentGatewaysResponse(
    val gateways: List<AdminApiProviderDto> = emptyList(),
    val paymentRecords: List<AdminPaymentRecordDto> = emptyList(),
    val summary: AdminPaymentSummaryDto = AdminPaymentSummaryDto()
)

@JsonClass(generateAdapter = true)
data class AdminCommissionRuleDto(
    val id: String = "",
    @Json(name = "rule_name") val ruleName: String = "",
    @Json(name = "target_role") val targetRole: String = "",
    @Json(name = "service_type") val serviceType: String = "",
    @Json(name = "operator_code") val operatorCode: String = "ALL",
    @Json(name = "commission_mode") val commissionMode: String = "percent",
    @Json(name = "rate_value") val rateValue: Double = 0.0,
    @Json(name = "distributor_share_percent") val distributorSharePercent: Double = 0.0,
    @Json(name = "super_distributor_share_percent") val superDistributorSharePercent: Double = 0.0,
    @Json(name = "is_active") val isActive: Boolean = true
)

@JsonClass(generateAdapter = true)
data class AdminCommissionsResponse(
    val commissions: List<AdminCommissionRuleDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class AdminCreateCommissionRequest(
    val ruleName: String,
    val targetRole: String,
    val serviceType: String,
    val operatorCode: String = "ALL",
    val commissionMode: String = "percent",
    val rateValue: Double,
    val distributorSharePercent: Double = 0.0,
    val superDistributorSharePercent: Double = 0.0
)

@JsonClass(generateAdapter = true)
data class AdminCommissionPreviewRequest(
    val role: String,
    val serviceType: String,
    val operatorCode: String = "ALL",
    val amountRupees: Double
)

@JsonClass(generateAdapter = true)
data class AdminCommissionPreviewDto(
    val source: String = "",
    val commissionRupees: Double = 0.0,
    val distributorShareRupees: Double = 0.0,
    val superDistributorShareRupees: Double = 0.0,
    val netPayableRupees: Double = 0.0,
    val rateValue: Double = 0.0,
    val commissionMode: String = "percent"
)

@JsonClass(generateAdapter = true)
data class AdminCommissionPreviewResponse(
    val success: Boolean = false,
    val preview: AdminCommissionPreviewDto? = null
)

@JsonClass(generateAdapter = true)
data class AdminTransactionDto(
    val id: String = "",
    @Json(name = "reference_id") val referenceId: String = "",
    @Json(name = "user_id") val userId: String = "",
    @Json(name = "full_name") val fullName: String = "",
    @Json(name = "customer_number_masked") val customerNumberMasked: String = "",
    @Json(name = "txn_type") val txnType: String = "",
    @Json(name = "service_code") val serviceCode: String? = null,
    @Json(name = "operator_label") val operatorLabel: String = "",
    @Json(name = "provider_txn_id") val providerTxnId: String? = null,
    @Json(name = "amount_paise") val amountPaise: Long = 0L,
    @Json(name = "commission_paise") val commissionPaise: Long = 0L,
    val status: String = "",
    @Json(name = "created_at") val createdAt: String = ""
)

@JsonClass(generateAdapter = true)
data class AdminTransactionsResponse(
    val transactions: List<AdminTransactionDto> = emptyList(),
    val total: Int = 0
)

@JsonClass(generateAdapter = true)
data class AdminReconcileResponse(
    val success: Boolean = false,
    val message: String? = null
)

@JsonClass(generateAdapter = true)
data class AdminWalletUserDto(
    val id: String = "",
    @Json(name = "full_name") val fullName: String = "",
    val mobile: String? = null,
    val email: String? = null,
    val role: String = "",
    @Json(name = "wallet_balance_paise") val walletBalancePaise: Long = 0L
)

@JsonClass(generateAdapter = true)
data class AdminWalletsResponse(
    val wallets: List<AdminWalletUserDto> = emptyList(),
    val ledger: List<WalletLedgerEntryDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class AdminWalletAdjustRequest(
    val direction: String,
    val amountRupees: Double,
    val reason: String
)

@JsonClass(generateAdapter = true)
data class AdminSettlementItemDto(
    val id: String = "",
    @Json(name = "full_name") val fullName: String = "",
    @Json(name = "bank_account_masked") val bankAccountMasked: String = "",
    @Json(name = "ifsc_code") val ifscCode: String = "",
    @Json(name = "amount_paise") val amountPaise: Long = 0L,
    val status: String = ""
)

@JsonClass(generateAdapter = true)
data class AdminSettlementsResponse(
    val settlements: List<AdminSettlementItemDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class AdminSettlementProcessRequest(
    val status: String,
    val utrNumber: String = ""
)

@JsonClass(generateAdapter = true)
data class AdminRoleItemDto(
    val role: String = "",
    @Json(name = "display_name") val displayName: String = "",
    val permissions: Map<String, Boolean> = emptyMap()
)

@JsonClass(generateAdapter = true)
data class AdminRolesResponse(
    val roles: List<AdminRoleItemDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class AdminAuditLogDto(
    val id: String = "",
    @Json(name = "actor_role") val actorRole: String? = null,
    val action: String = "",
    @Json(name = "resource_type") val resourceType: String = "",
    @Json(name = "ip_address") val ipAddress: String? = null,
    val severity: String = "info",
    @Json(name = "created_at") val createdAt: String = ""
)

@JsonClass(generateAdapter = true)
data class AdminAuditLogsResponse(
    val auditLogs: List<AdminAuditLogDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class AdminDbStatusDto(
    val connectionStatus: String = "unknown",
    val version: String = "",
    val totalRegisteredUsers: Int = 0,
    val totalTransactions: Int = 0,
    val storageUsedFormatted: String = "0 MB",
    val healthStatus: String = "unknown"
)

@JsonClass(generateAdapter = true)
data class AdminDbMonitoringResponse(
    val databaseStatus: AdminDbStatusDto = AdminDbStatusDto()
)

@JsonClass(generateAdapter = true)
data class AdminBroadcastFcmRequest(
    val title: String,
    val body: String
)

@JsonClass(generateAdapter = true)
data class AdminBroadcastFcmResponse(
    val success: Boolean = false,
    val dispatchedCount: Int = 0
)
