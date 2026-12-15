package com.example.ui.admin

import com.example.data.local.SessionPreferences
import com.example.data.remote.*
import com.example.ui.AbspayUiState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class AdminSection(val titleEn: String, val titleBn: String, val titleHi: String) {
    OVERVIEW("Dashboard", "ড্যাশবোর্ড", "डैशबोर्ड"),
    USERS("Users", "ইউজার", "यूज़र्स"),
    DISTRIBUTORS("Distributors", "ডিস্ট্রিবিউটর", "डिस्ट्रीब्यूटर"),
    SUPER_DISTRIBUTORS("Super Dist.", "সুপার ডিস্ট.", "सुपर डिस्ट."),
    SUB_PARTNERS("Sub API Partners", "সাব এপিআই", "सब API पार्टनर"),
    SERVICES("Services", "সার্ভিস", "सेवाएं"),
    SERVICE_APIS("Service APIs", "সার্ভিস API", "सर्विस APIs"),
    OTP_SETUP("OTP Setup", "OTP সেটআপ", "OTP सेटअप"),
    SECURITY_2FA("2FA & Security", "2FA ও সুরক্ষা", "2FA और सुरक्षा"),
    LIVE_TXNS("Live Txns", "লাইভ লেনদেন", "लाइव लेनदेन"),
    GATEWAYS("Gateways", "পেমেন্ট গেটওয়ে", "पेमेंट गेटवे"),
    COMMISSIONS("Commissions", "কমিশন", "कमीशन"),
    WALLETS("Wallets & Payouts", "ওয়ালেট ও পেআউট", "वॉलेट और पेआउट"),
    RBAC_DB("RBAC & DB", "RBAC ও ডেটাবেস", "RBAC और DB");

    fun label(lang: String): String = when (lang) {
        "bn" -> titleBn
        "hi" -> titleHi
        else -> titleEn
    }
}

data class AdminPanelState(
    val currentSection: AdminSection = AdminSection.OVERVIEW,
    val isLoading: Boolean = false,
    val error: String? = null,
    val success: String? = null,
    val overview: AdminOverviewResponse? = null,
    val users: List<AdminUserDto> = emptyList(),
    val distributors: List<AdminDistributorDto> = emptyList(),
    val superDistributors: List<AdminSuperDistributorDto> = emptyList(),
    val subPartners: List<AdminSubApiPartnerDto> = emptyList(),
    val webhookLogs: List<AdminWebhookLogDto> = emptyList(),
    val services: List<AdminServiceConfigDto> = emptyList(),
    val operators: List<AdminOperatorConfigDto> = emptyList(),
    val apiProviders: List<AdminApiProviderDto> = emptyList(),
    val serviceAnalytics: List<AdminServiceAnalyticDto> = emptyList(),
    val otpConfig: AdminOtpConfigResponse? = null,
    val securityOverview: AdminSecurityOverviewResponse? = null,
    val paymentGateways: AdminPaymentGatewaysResponse? = null,
    val commissions: List<AdminCommissionRuleDto> = emptyList(),
    val commissionPreview: AdminCommissionPreviewDto? = null,
    val transactions: List<AdminTransactionDto> = emptyList(),
    val wallets: List<AdminWalletUserDto> = emptyList(),
    val walletLedger: List<WalletLedgerEntryDto> = emptyList(),
    val settlements: List<AdminSettlementItemDto> = emptyList(),
    val roles: List<AdminRoleItemDto> = emptyList(),
    val auditLogs: List<AdminAuditLogDto> = emptyList(),
    val dbStatus: AdminDbStatusDto? = null,
    val oneTimeSecretTitle: String? = null,
    val oneTimeSecretBody: String? = null
)

class AdminController(
    private val prefs: SessionPreferences,
    private val network: NetworkModule,
    private val scope: CoroutineScope,
    private val uiState: MutableStateFlow<AbspayUiState>
) {
    private fun updatePanel(transform: (AdminPanelState) -> AdminPanelState) {
        uiState.update { it.copy(adminPanel = transform(it.adminPanel)) }
    }

    fun selectSection(section: AdminSection) {
        updatePanel { it.copy(currentSection = section, error = null, success = null) }
        loadSection(section)
    }

    fun clearNotices() {
        updatePanel { it.copy(error = null, success = null) }
    }

    fun dismissOneTimeDialog() {
        updatePanel { it.copy(oneTimeSecretTitle = null, oneTimeSecretBody = null) }
    }

    private fun runAdminCall(
        successMsg: String? = null,
        refreshSection: AdminSection? = null,
        block: suspend (AbspayApiService) -> Unit
    ) {
        scope.launch {
            updatePanel { it.copy(isLoading = true, error = null, success = null) }
            val baseUrl = prefs.getApiBaseUrl()
            runCatching { block(network.api()) }
                .onSuccess {
                    updatePanel {
                        it.copy(
                            isLoading = false,
                            success = successMsg ?: it.success
                        )
                    }
                    if (refreshSection != null) {
                        loadSection(refreshSection)
                    }
                }
                .onFailure { err ->
                    updatePanel {
                        it.copy(
                            isLoading = false,
                            error = err.toFriendlyMessage(baseUrl)
                        )
                    }
                }
        }
    }

    fun loadSection(section: AdminSection = uiState.value.adminPanel.currentSection) {
        scope.launch {
            updatePanel { it.copy(isLoading = true, error = null) }
            val baseUrl = prefs.getApiBaseUrl()
            runCatching {
                val api = network.api()
                when (section) {
                    AdminSection.OVERVIEW -> {
                        val ov = api.getAdminOverview()
                        updatePanel { it.copy(overview = ov) }
                    }
                    AdminSection.USERS -> {
                        val res = api.getAdminUsers(limit = 60)
                        updatePanel { it.copy(users = res.customers) }
                    }
                    AdminSection.DISTRIBUTORS -> {
                        val dist = api.getAdminDistributors()
                        val sup = api.getAdminSuperDistributors()
                        updatePanel {
                            it.copy(
                                distributors = dist.distributors,
                                superDistributors = sup.superDistributors
                            )
                        }
                    }
                    AdminSection.SUPER_DISTRIBUTORS -> {
                        val sup = api.getAdminSuperDistributors()
                        updatePanel { it.copy(superDistributors = sup.superDistributors) }
                    }
                    AdminSection.SUB_PARTNERS -> {
                        val res = api.getAdminSubApiPartners()
                        updatePanel {
                            it.copy(
                                subPartners = res.partners,
                                webhookLogs = res.webhookLogs
                            )
                        }
                    }
                    AdminSection.SERVICES -> {
                        val res = api.getAdminServices()
                        updatePanel {
                            it.copy(
                                services = res.services,
                                operators = res.operators
                            )
                        }
                    }
                    AdminSection.SERVICE_APIS -> {
                        val prov = api.getAdminApiProviders()
                        val analytics = api.getAdminServiceAnalytics()
                        updatePanel {
                            it.copy(
                                apiProviders = prov.providers,
                                serviceAnalytics = analytics.analytics
                            )
                        }
                    }
                    AdminSection.OTP_SETUP -> {
                        val res = api.getAdminOtpConfig()
                        updatePanel { it.copy(otpConfig = res) }
                    }
                    AdminSection.SECURITY_2FA -> {
                        val res = api.getAdminSecurityOverview()
                        updatePanel { it.copy(securityOverview = res) }
                    }
                    AdminSection.LIVE_TXNS -> {
                        val res = api.getAdminTransactions(limit = 50)
                        updatePanel { it.copy(transactions = res.transactions) }
                    }
                    AdminSection.GATEWAYS -> {
                        val res = api.getAdminPaymentGateways()
                        updatePanel { it.copy(paymentGateways = res) }
                    }
                    AdminSection.COMMISSIONS -> {
                        val res = api.getAdminCommissions()
                        updatePanel { it.copy(commissions = res.commissions) }
                    }
                    AdminSection.WALLETS -> {
                        val w = api.getAdminWallets()
                        val s = api.getAdminSettlements()
                        updatePanel {
                            it.copy(
                                wallets = w.wallets,
                                walletLedger = w.ledger,
                                settlements = s.settlements
                            )
                        }
                    }
                    AdminSection.RBAC_DB -> {
                        val roles = api.getAdminRoles()
                        val audit = api.getAdminAuditLogs()
                        val db = api.getAdminDbMonitoring()
                        updatePanel {
                            it.copy(
                                roles = roles.roles,
                                auditLogs = audit.auditLogs,
                                dbStatus = db.databaseStatus
                            )
                        }
                    }
                }
            }.onSuccess {
                updatePanel { it.copy(isLoading = false) }
            }.onFailure { err ->
                updatePanel { it.copy(isLoading = false, error = err.toFriendlyMessage(baseUrl)) }
            }
        }
    }

    fun searchUsers(query: String, role: String? = null) {
        runAdminCall { api ->
            val res = api.getAdminUsers(
                q = query.trim().ifBlank { null },
                role = role?.takeIf { it.isNotBlank() && it != "ALL" },
                limit = 60
            )
            updatePanel { it.copy(users = res.customers) }
        }
    }

    fun createUser(fullName: String, mobile: String, email: String, password: String, role: String) {
        if (fullName.isBlank() || mobile.filter { it.isDigit() }.length < 10 || !email.contains("@") || password.length < 8) {
            updatePanel { it.copy(error = "Provide valid name, 10-digit mobile, email & min 8 char password") }
            return
        }
        runAdminCall("User created", AdminSection.USERS) { api ->
            api.createAdminUser(AdminCreateUserRequest(fullName.trim(), mobile.filter { it.isDigit() }.takeLast(10), email.trim(), password, role))
        }
    }

    fun setUserStatus(userId: String, isActive: Boolean, reason: String) {
        if (!isActive && reason.trim().length < 4) {
            updatePanel { it.copy(error = "Suspension requires a clear reason (min 4 characters)") }
            return
        }
        runAdminCall(if (isActive) "User activated" else "User suspended", AdminSection.USERS) { api ->
            api.updateAdminCustomer(
                userId,
                AdminCustomerPatchRequest(
                    isActive = isActive,
                    suspensionReason = if (isActive) null else reason.trim()
                )
            )
        }
    }

    fun updateUserKycAndRole(userId: String, kycStatus: String, role: String) {
        runAdminCall("User KYC & role updated", AdminSection.USERS) { api ->
            api.updateAdminCustomer(userId, AdminCustomerPatchRequest(kycStatus = kycStatus, role = role))
        }
    }

    fun createDistributor(req: AdminCreateDistributorRequest) {
        runAdminCall("Distributor created", AdminSection.DISTRIBUTORS) { api ->
            api.createAdminDistributor(req)
        }
    }

    fun toggleDistributorStatus(id: String, nextStatus: String) {
        runAdminCall("Distributor updated ($nextStatus)", AdminSection.DISTRIBUTORS) { api ->
            api.updateAdminDistributor(id, AdminPatchDistributorRequest(status = nextStatus))
        }
    }

    fun createSuperDistributor(req: AdminCreateSuperDistRequest) {
        runAdminCall("Super Distributor created", AdminSection.SUPER_DISTRIBUTORS) { api ->
            api.createAdminSuperDistributor(req)
        }
    }

    fun toggleSuperDistributorStatus(id: String, nextStatus: String, reason: String = "") {
        runAdminCall("Super Distributor updated ($nextStatus)", AdminSection.SUPER_DISTRIBUTORS) { api ->
            api.updateAdminSuperDistributor(id, AdminPatchSuperDistRequest(status = nextStatus, reason = reason.ifBlank { null }))
        }
    }

    fun createSubApiPartner(req: AdminCreateSubPartnerRequest) {
        runAdminCall("Sub API Partner provisioned", AdminSection.SUB_PARTNERS) { api ->
            val res = api.createAdminSubApiPartner(req)
            res.oneTimeCredentials?.let { creds ->
                updatePanel {
                    it.copy(
                        oneTimeSecretTitle = "Sub API Credentials (Copy Once)",
                        oneTimeSecretBody = "Client ID: ${creds.clientId}\nAPI Secret: ${creds.apiSecret}\nHMAC Secret: ${creds.hmacSigningSecret}\n\n${creds.note}"
                    )
                }
            }
        }
    }

    fun rotateSubApiSecret(clientId: String) {
        runAdminCall("API secret rotated", AdminSection.SUB_PARTNERS) { api ->
            val res = api.rotateAdminApiClientSecret(clientId)
            res.oneTimeCredentials?.let { creds ->
                updatePanel {
                    it.copy(
                        oneTimeSecretTitle = "New Rotated API Credentials",
                        oneTimeSecretBody = "Client ID: ${creds.clientId}\nAPI Secret: ${creds.apiSecret}\nHMAC Secret: ${creds.hmacSigningSecret}\n\n${creds.note}"
                    )
                }
            }
        }
    }

    fun revokeSubApiClient(clientId: String) {
        runAdminCall("API client revoked", AdminSection.SUB_PARTNERS) { api ->
            api.revokeAdminApiClient(clientId)
        }
    }

    fun toggleService(code: String, isEnabled: Boolean? = null, maintenanceMode: Boolean? = null, b2bEnabled: Boolean? = null) {
        runAdminCall("Service $code updated", AdminSection.SERVICES) { api ->
            api.updateAdminService(code, AdminServiceUpdateRequest(isEnabled, maintenanceMode, b2bEnabled))
        }
    }

    fun toggleOperator(code: String, isEnabled: Boolean) {
        runAdminCall("Operator $code updated", AdminSection.SERVICES) { api ->
            api.updateAdminOperator(code, AdminOperatorUpdateRequest(isEnabled))
        }
    }

    fun createApiProvider(req: AdminCreateProviderRequest) {
        runAdminCall("API Provider created", AdminSection.SERVICE_APIS) { api ->
            api.createAdminApiProvider(req)
        }
    }

    fun updateApiProvider(code: String, req: AdminUpdateProviderRequest) {
        runAdminCall("Provider $code updated", AdminSection.SERVICE_APIS) { api ->
            api.updateAdminApiProvider(code, req)
        }
    }

    fun pingApiProvider(code: String) {
        runAdminCall(refreshSection = AdminSection.SERVICE_APIS) { api ->
            val res = api.pingAdminApiProvider(code)
            val h = res.health
            updatePanel {
                it.copy(
                    success = "Health ${h?.providerCode ?: code}: ${h?.status ?: "ok"} (${h?.latencyMs ?: 0}ms) ${h?.message.orEmpty()}"
                )
            }
        }
    }

    fun saveEmailOtp(req: AdminEmailOtpSaveRequest) {
        runAdminCall("Email SMTP OTP settings saved", AdminSection.OTP_SETUP) { api ->
            api.saveAdminEmailOtp(req)
        }
    }

    fun testEmailOtp(recipientEmail: String) {
        runAdminCall("Test Email OTP dispatched", AdminSection.OTP_SETUP) { api ->
            val res = api.testAdminEmailOtp(AdminTestEmailOtpRequest(recipientEmail.trim()))
            updatePanel { it.copy(success = "Test Email OTP sent to ${res.recipientMasked}") }
        }
    }

    fun saveSmsOtp(req: AdminSmsOtpSaveRequest) {
        runAdminCall("SMS DLT OTP settings saved", AdminSection.OTP_SETUP) { api ->
            api.saveAdminSmsOtp(req)
        }
    }

    fun testSmsOtp(recipientMobile: String) {
        runAdminCall("Test SMS OTP dispatched", AdminSection.OTP_SETUP) { api ->
            val res = api.testAdminSmsOtp(AdminTestSmsOtpRequest(recipientMobile.trim()))
            updatePanel { it.copy(success = "Test SMS OTP sent to ${res.recipientMasked}") }
        }
    }

    fun saveGlobal2faPolicy(enforcement: String, enforcePrivileged: Boolean) {
        runAdminCall("Global 2FA policy updated", AdminSection.SECURITY_2FA) { api ->
            api.saveAdminGlobal2faPolicy(AdminTwoFactorPolicyDto(enforcement, enforcePrivileged))
        }
    }

    fun generateBackupCodes() {
        runAdminCall("8 Backup recovery codes generated", AdminSection.SECURITY_2FA) { api ->
            val res = api.generateAdminBackupCodes()
            updatePanel {
                it.copy(
                    oneTimeSecretTitle = "Admin 2FA Backup Recovery Codes",
                    oneTimeSecretBody = res.backupCodes.joinToString("\n") + "\n\n${res.note}"
                )
            }
        }
    }

    fun revokeSession(sessionId: String) {
        runAdminCall("Session revoked", AdminSection.SECURITY_2FA) { api ->
            api.revokeAdminSession(sessionId)
        }
    }

    fun emergencyReset2fa(userId: String, reason: String) {
        if (reason.trim().length < 4) {
            updatePanel { it.copy(error = "Provide a mandatory audit reason (min 4 chars)") }
            return
        }
        runAdminCall("User 2FA reset completed", AdminSection.SECURITY_2FA) { api ->
            api.emergencyResetAdminUser2fa(userId, AdminReasonRequest(reason.trim()))
        }
    }

    fun searchTransactions(query: String, status: String?) {
        runAdminCall { api ->
            val res = api.getAdminTransactions(
                q = query.trim().ifBlank { null },
                status = status?.takeIf { it.isNotBlank() && it != "ALL" },
                limit = 60
            )
            updatePanel { it.copy(transactions = res.transactions) }
        }
    }

    fun reconcileTransaction(txnId: String) {
        runAdminCall(refreshSection = AdminSection.LIVE_TXNS) { api ->
            val res = api.reconcileAdminTransaction(txnId)
            updatePanel { it.copy(success = res.message ?: "Upstream verification completed") }
        }
    }

    fun refundTransaction(txnId: String, reason: String) {
        if (reason.trim().length < 4) {
            updatePanel { it.copy(error = "Provide a clear refund reason (min 4 chars)") }
            return
        }
        runAdminCall("Refund processed & wallet credited", AdminSection.LIVE_TXNS) { api ->
            api.processAdminRefund(txnId, AdminReasonRequest(reason.trim()))
        }
    }

    fun updatePaymentGateway(code: String, req: AdminUpdateProviderRequest) {
        runAdminCall("Gateway $code updated", AdminSection.GATEWAYS) { api ->
            api.updateAdminPaymentGateway(code, req)
        }
    }

    fun createCommission(req: AdminCreateCommissionRequest) {
        runAdminCall("Commission rule created", AdminSection.COMMISSIONS) { api ->
            api.createAdminCommission(req)
        }
    }

    fun calculateCommissionPreview(role: String, serviceType: String, operatorCode: String, amountStr: String) {
        val amount = amountStr.toDoubleOrNull()
        if (amount == null || amount <= 0) {
            updatePanel { it.copy(error = "Enter a valid positive rupees amount") }
            return
        }
        runAdminCall { api ->
            val res = api.previewAdminCommission(
                AdminCommissionPreviewRequest(role, serviceType, operatorCode.ifBlank { "ALL" }, amount)
            )
            updatePanel { it.copy(commissionPreview = res.preview) }
        }
    }

    fun adjustWallet(userId: String, direction: String, amountStr: String, reason: String) {
        val amount = amountStr.toDoubleOrNull()
        if (amount == null || amount <= 0 || reason.trim().length < 4) {
            updatePanel { it.copy(error = "Enter valid positive amount and audit reason (min 4 chars)") }
            return
        }
        runAdminCall("Wallet $direction ₹$amount recorded", AdminSection.WALLETS) { api ->
            api.adjustAdminWallet(userId, AdminWalletAdjustRequest(direction, amount, reason.trim()))
        }
    }

    fun processSettlement(settlementId: String, status: String, utr: String) {
        runAdminCall("Settlement marked $status", AdminSection.WALLETS) { api ->
            api.processAdminSettlement(settlementId, AdminSettlementProcessRequest(status, utr.trim()))
        }
    }

    fun broadcastFcm(title: String, body: String) {
        if (title.isBlank() || body.isBlank()) {
            updatePanel { it.copy(error = "FCM Broadcast title and message are required") }
            return
        }
        runAdminCall { api ->
            val res = api.broadcastAdminFcm(AdminBroadcastFcmRequest(title.trim(), body.trim()))
            updatePanel { it.copy(success = "FCM Broadcast dispatched to ${res.dispatchedCount} users") }
        }
    }
}
