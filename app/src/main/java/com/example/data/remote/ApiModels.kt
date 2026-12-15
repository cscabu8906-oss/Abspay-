package com.example.data.remote

import com.squareup.moshi.Json
import com.squareup.moshi.JsonClass

@JsonClass(generateAdapter = true)
data class HealthResponse(
    val status: String,
    val service: String? = null,
    val database: String? = null,
    val firebaseMode: String? = null
)

@JsonClass(generateAdapter = true)
data class SendOtpRequest(
    val channel: String,
    val recipient: String,
    val purpose: String = "login",
    val deviceFingerprint: String
)

@JsonClass(generateAdapter = true)
data class SendOtpResponse(
    val success: Boolean = false,
    val otpId: String? = null,
    val channel: String? = null,
    val expiresInSeconds: Int = 300,
    val resendCooldownSeconds: Int = 45
)

@JsonClass(generateAdapter = true)
data class VerifyOtpRequest(
    val channel: String,
    val recipient: String,
    val otp: String,
    val purpose: String = "login",
    val fullName: String = "",
    val preferredLanguage: String = "en",
    val deviceId: String,
    val deviceName: String,
    val platform: String = "android",
    val osVersion: String,
    val appVersion: String,
    val fcmToken: String? = null
)

@JsonClass(generateAdapter = true)
data class UserProfileDto(
    val id: String,
    val fullName: String = "",
    val mobile: String? = null,
    val email: String? = null,
    val role: String = "customer",
    val kycStatus: String = "pending",
    val preferredLanguage: String = "en",
    val walletBalancePaise: Long = 0L
)

@JsonClass(generateAdapter = true)
data class VerifyOtpResponse(
    val success: Boolean = false,
    val token: String = "",
    val user: UserProfileDto? = null
)

@JsonClass(generateAdapter = true)
data class TransactionDto(
    val id: String,
    @Json(name = "reference_id") val referenceId: String = "",
    @Json(name = "txn_type") val txnType: String = "",
    @Json(name = "amount_paise") val amountPaise: Long = 0L,
    @Json(name = "fee_paise") val feePaise: Long = 0L,
    @Json(name = "commission_paise") val commissionPaise: Long = 0L,
    @Json(name = "net_amount_paise") val netAmountPaise: Long = 0L,
    val status: String = "pending",
    @Json(name = "provider_code") val providerCode: String? = null,
    @Json(name = "provider_txn_id") val providerTxnId: String? = null,
    @Json(name = "operator_ref") val operatorRef: String? = null,
    @Json(name = "failure_reason") val failureReason: String? = null,
    @Json(name = "created_at") val createdAt: String = ""
)

@JsonClass(generateAdapter = true)
data class OfferDto(
    val id: String,
    val code: String = "",
    val title: String = "",
    val description: String = "",
    @Json(name = "service_type") val serviceType: String = "",
    @Json(name = "cashback_percent") val cashbackPercent: Double = 0.0
)

@JsonClass(generateAdapter = true)
data class DashboardResponse(
    val profile: UserProfileDto,
    val unreadNotifications: Int = 0,
    val recentTransactions: List<TransactionDto> = emptyList(),
    val offers: List<OfferDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class PreferencesRequest(
    val fullName: String? = null,
    val preferredLanguage: String? = null
)

@JsonClass(generateAdapter = true)
data class WalletLedgerEntryDto(
    val id: String,
    @Json(name = "entry_type") val entryType: String = "",
    @Json(name = "amount_paise") val amountPaise: Long = 0L,
    @Json(name = "balance_before_paise") val balanceBeforePaise: Long = 0L,
    @Json(name = "balance_after_paise") val balanceAfterPaise: Long = 0L,
    val narration: String = "",
    @Json(name = "created_at") val createdAt: String = ""
)

@JsonClass(generateAdapter = true)
data class WalletResponse(
    val walletBalancePaise: Long = 0L,
    val ledger: List<WalletLedgerEntryDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class TransactionsListResponse(
    val transactions: List<TransactionDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class ReceiptDataDto(
    val brand: String = "ABSPAY",
    val tagline: String = "",
    val referenceId: String = "",
    val status: String = "",
    val txnType: String = "",
    val amountRupees: String = "0.00",
    val feeRupees: String = "0.00",
    val operatorRef: String? = null,
    val providerTxnId: String? = null,
    val subscriberNumber: String = "",
    val operatorOrBiller: String = "",
    val customerName: String = "",
    val customerMobile: String = "",
    val createdAt: String = ""
)

@JsonClass(generateAdapter = true)
data class ReceiptResponse(
    val receipt: ReceiptDataDto
)

@JsonClass(generateAdapter = true)
data class MobileRechargeRequest(
    val subscriberNumber: String,
    val operatorCode: String,
    val circleCode: String = "IN",
    val amountRupees: Double,
    val serviceType: String = "prepaid"
)

@JsonClass(generateAdapter = true)
data class DthRechargeRequest(
    val subscriberId: String,
    val operatorCode: String,
    val amountRupees: Double
)

@JsonClass(generateAdapter = true)
data class RechargeActionResponse(
    val success: Boolean = false,
    val duplicate: Boolean = false,
    val transaction: TransactionDto? = null
)

@JsonClass(generateAdapter = true)
data class BillFetchRequest(
    val category: String,
    val billerId: String,
    val consumerNumber: String
)

@JsonClass(generateAdapter = true)
data class BillFetchResponse(
    val success: Boolean = false,
    val bill: Map<String, Any>? = null
)

@JsonClass(generateAdapter = true)
data class BillPayRequest(
    val category: String,
    val billerId: String,
    val billerName: String,
    val consumerNumber: String,
    val amountRupees: Double,
    val bbpsRefId: String? = null
)

@JsonClass(generateAdapter = true)
data class PaymentInitiateRequest(
    val amountRupees: Double
)

@JsonClass(generateAdapter = true)
data class PaymentOrderDto(
    val gatewayCode: String = "",
    val gatewayOrderId: String = "",
    val keyId: String = "",
    val amountPaise: Long = 0L,
    val currency: String = "INR"
)

@JsonClass(generateAdapter = true)
data class PaymentInitiateResponse(
    val success: Boolean = false,
    val order: PaymentOrderDto? = null,
    val transaction: TransactionDto? = null
)

@JsonClass(generateAdapter = true)
data class PaymentVerifyRequest(
    val gatewayOrderId: String,
    val gatewayPaymentId: String,
    val gatewaySignature: String
)

@JsonClass(generateAdapter = true)
data class NotificationDto(
    val id: String,
    @Json(name = "event_type") val eventType: String = "",
    val title: String = "",
    val body: String = "",
    @Json(name = "delivery_status") val deliveryStatus: String = "",
    @Json(name = "is_read") val isRead: Boolean = false,
    @Json(name = "created_at") val createdAt: String = ""
)

@JsonClass(generateAdapter = true)
data class NotificationsResponse(
    val notifications: List<NotificationDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class DeviceDto(
    val id: String,
    @Json(name = "device_id") val deviceId: String = "",
    @Json(name = "device_name") val deviceName: String = "",
    val platform: String = "android",
    @Json(name = "os_version") val osVersion: String? = null,
    @Json(name = "last_ip") val lastIp: String? = null,
    @Json(name = "is_revoked") val isRevoked: Boolean = false,
    @Json(name = "last_active_at") val lastActiveAt: String = ""
)

@JsonClass(generateAdapter = true)
data class DevicesResponse(
    val devices: List<DeviceDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class FcmTokenRequest(
    val deviceId: String,
    val fcmToken: String,
    val deviceName: String
)

@JsonClass(generateAdapter = true)
data class SupportTicketRequest(
    val subject: String,
    val message: String,
    val transactionId: String? = null
)

@JsonClass(generateAdapter = true)
data class SupportTicketDto(
    val id: String,
    @Json(name = "ticket_number") val ticketNumber: String = "",
    val subject: String = "",
    val message: String = "",
    val status: String = "open",
    @Json(name = "admin_reply") val adminReply: String? = null,
    @Json(name = "created_at") val createdAt: String = ""
)

@JsonClass(generateAdapter = true)
data class SupportTicketsResponse(
    val tickets: List<SupportTicketDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class SupportCreateResponse(
    val success: Boolean = false,
    val ticket: SupportTicketDto? = null
)

@JsonClass(generateAdapter = true)
data class GenericSuccessResponse(
    val success: Boolean = false
)

@JsonClass(generateAdapter = true)
data class ServiceCatalogItemDto(
    val code: String = "",
    val name: String = "",
    val subtitle: String = ""
)

@JsonClass(generateAdapter = true)
data class WebsiteBootstrapResponse(
    val brand: String = "ABSPAY",
    val tagline: String = "",
    val offers: List<OfferDto> = emptyList(),
    val services: List<ServiceCatalogItemDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class OffersResponse(
    val offers: List<OfferDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class B2bRegisterRequest(
    val accountType: String,
    val companyName: String = "",
    val shopName: String = "",
    val gstin: String = "",
    val territory: String = ""
)

@JsonClass(generateAdapter = true)
data class CompanyDto(
    val id: String,
    @Json(name = "company_name") val companyName: String = "",
    val gstin: String? = null,
    @Json(name = "approval_status") val approvalStatus: String = "pending"
)

@JsonClass(generateAdapter = true)
data class ApiClientDto(
    val id: String,
    @Json(name = "client_name") val clientName: String = "",
    @Json(name = "client_id") val clientId: String = "",
    @Json(name = "sandbox_enabled") val sandboxEnabled: Boolean = true,
    @Json(name = "live_enabled") val liveEnabled: Boolean = false,
    val status: String = "pending",
    @Json(name = "company_name") val companyName: String? = null
)

@JsonClass(generateAdapter = true)
data class SettlementDto(
    val id: String,
    @Json(name = "bank_account_masked") val bankAccountMasked: String = "",
    @Json(name = "ifsc_code") val ifscCode: String = "",
    @Json(name = "amount_paise") val amountPaise: Long = 0L,
    val status: String = "requested"
)

@JsonClass(generateAdapter = true)
data class B2bStatsDto(
    @Json(name = "total_count") val totalCount: Int = 0,
    @Json(name = "total_volume_paise") val totalVolumePaise: Long = 0L,
    @Json(name = "total_commission_paise") val totalCommissionPaise: Long = 0L
)

@JsonClass(generateAdapter = true)
data class B2bOverviewResponse(
    val role: String = "",
    val walletBalancePaise: Long = 0L,
    val companies: List<CompanyDto> = emptyList(),
    val apiClients: List<ApiClientDto> = emptyList(),
    val settlements: List<SettlementDto> = emptyList(),
    val stats: B2bStatsDto = B2bStatsDto()
)

@JsonClass(generateAdapter = true)
data class CreateApiClientRequest(
    val companyId: String,
    val clientName: String
)

@JsonClass(generateAdapter = true)
data class ApiClientCredentialsDto(
    val clientId: String = "",
    val apiSecret: String = "",
    val hmacSigningSecret: String = ""
)

@JsonClass(generateAdapter = true)
data class CreateApiClientResponse(
    val success: Boolean = false,
    val credentials: ApiClientCredentialsDto? = null
)

@JsonClass(generateAdapter = true)
data class SettlementRequest(
    val amountRupees: Double,
    val bankAccountMasked: String,
    val ifscCode: String,
    val settlementMode: String = "IMPS"
)

@JsonClass(generateAdapter = true)
data class AdminLoginRequest(
    val email: String,
    val password: String,
    val totpCode: String
)

@JsonClass(generateAdapter = true)
data class AdminMetricsDto(
    val totalCustomers: Int = 0,
    val totalWalletFloatPaise: Long = 0L,
    val totalCompanies: Int = 0,
    val pendingCompanies: Int = 0,
    val totalTransactions: Int = 0,
    val successfulVolumePaise: Long = 0L,
    val apiCalls24h: Int = 0
)

@JsonClass(generateAdapter = true)
data class AdminOverviewResponse(
    val metrics: AdminMetricsDto = AdminMetricsDto()
)

@JsonClass(generateAdapter = true)
data class AdminCompaniesResponse(
    val companies: List<CompanyDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class ApproveCompanyRequest(
    val approvalStatus: String = "approved"
)

@JsonClass(generateAdapter = true)
data class ProviderSettingDto(
    @Json(name = "provider_code") val providerCode: String = "",
    @Json(name = "provider_name") val providerName: String = "",
    val category: String = "",
    @Json(name = "is_sandbox") val isSandbox: Boolean = true,
    @Json(name = "is_active") val isActive: Boolean = false
)

@JsonClass(generateAdapter = true)
data class AdminProvidersResponse(
    val providers: List<ProviderSettingDto> = emptyList()
)

@JsonClass(generateAdapter = true)
data class FcmBroadcastRequest(
    val title: String,
    val body: String
)

