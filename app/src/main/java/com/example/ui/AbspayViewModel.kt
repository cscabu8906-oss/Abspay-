package com.example.ui

import android.app.Application
import android.content.Context
import android.os.Build
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.example.BuildConfig
import com.example.data.local.SessionPreferences
import com.example.data.remote.*
import com.example.util.ReceiptPdfGenerator
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.launch
import java.util.UUID

sealed interface AuthSessionState {
    data object Loading : AuthSessionState
    data object Unauthenticated : AuthSessionState
    data object Authenticated : AuthSessionState
}

data class AbspayUiState(
    val sessionState: AuthSessionState = AuthSessionState.Loading,
    val language: String = "en",
    val apiBaseUrl: String = BuildConfig.DEFAULT_API_BASE_URL,
    val vpsReachable: Boolean? = null,
    val vpsStatusText: String = "",
    val isBusy: Boolean = false,
    val bannerError: String? = null,
    val bannerSuccess: String? = null,
    // OTP login state
    val otpSent: Boolean = false,
    val otpCooldownSeconds: Int = 0,
    // Authenticated data from Hostinger VPS PostgreSQL
    val profile: UserProfileDto? = null,
    val unreadNotifications: Int = 0,
    val recentTransactions: List<TransactionDto> = emptyList(),
    val allTransactions: List<TransactionDto> = emptyList(),
    val offers: List<OfferDto> = emptyList(),
    val walletBalancePaise: Long = 0L,
    val walletLedger: List<WalletLedgerEntryDto> = emptyList(),
    val notifications: List<NotificationDto> = emptyList(),
    val devices: List<DeviceDto> = emptyList(),
    val tickets: List<SupportTicketDto> = emptyList(),
    val fetchedBillInfo: String? = null,
    val pendingGatewayOrder: PaymentOrderDto? = null,
    // Shared Website Offers + Retailer Outlet Hub state
    val websiteServices: List<ServiceCatalogItemDto> = emptyList(),
    val websiteOffers: List<OfferDto> = emptyList(),
    val retailerOverview: B2bOverviewResponse? = null
)

class AbspayViewModel(application: Application) : AndroidViewModel(application) {

    private val prefs = SessionPreferences(application.applicationContext)
    private val network = NetworkModule(prefs)

    private val _uiState = MutableStateFlow(AbspayUiState())
    val uiState: StateFlow<AbspayUiState> = _uiState.asStateFlow()

    init {
        viewModelScope.launch {
            combine(
                prefs.jwtTokenFlow,
                prefs.languageFlow,
                prefs.apiBaseUrlFlow
            ) { token, lang, baseUrl ->
                Triple(token, lang, baseUrl)
            }.collect { (token, lang, baseUrl) ->
                val session = if (token.isNullOrBlank()) {
                    AuthSessionState.Unauthenticated
                } else {
                    AuthSessionState.Authenticated
                }
                _uiState.update {
                    it.copy(
                        sessionState = session,
                        language = lang,
                        apiBaseUrl = baseUrl
                    )
                }
                if (session == AuthSessionState.Authenticated && _uiState.value.profile == null) {
                    refreshDashboard()
                }
            }
        }
        checkServerHealth()
        loadWebsiteBootstrap()
    }

    fun loadWebsiteBootstrap() {
        viewModelScope.launch {
            runCatching { network.api().getWebsiteBootstrap() }
                .onSuccess { boot ->
                    _uiState.update {
                        it.copy(
                            websiteServices = boot.services,
                            websiteOffers = boot.offers,
                            offers = if (it.offers.isEmpty()) boot.offers else it.offers
                        )
                    }
                }
        }
    }

    fun clearMessages() {
        _uiState.update { it.copy(bannerError = null, bannerSuccess = null) }
    }

    fun setLanguage(lang: String) {
        viewModelScope.launch {
            prefs.saveLanguage(lang)
            _uiState.update { it.copy(language = lang) }
            if (_uiState.value.sessionState == AuthSessionState.Authenticated) {
                runCatching {
                    network.api().updatePreferences(PreferencesRequest(preferredLanguage = lang))
                }
            }
        }
    }

    fun updateServerBaseUrl(newUrl: String) {
        viewModelScope.launch {
            val trimmed = newUrl.trim()
            if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
                prefs.saveApiBaseUrl(trimmed)
                network.invalidate()
                _uiState.update { it.copy(apiBaseUrl = trimmed, bannerSuccess = "VPS Endpoint updated") }
                checkServerHealth()
            } else {
                _uiState.update { it.copy(bannerError = "URL must start with https:// or http://") }
            }
        }
    }

    fun checkServerHealth() {
        viewModelScope.launch {
            val baseUrl = prefs.getApiBaseUrl()
            runCatching { network.api().checkHealth() }
                .onSuccess { health ->
                    _uiState.update {
                        it.copy(
                            vpsReachable = health.status == "ok",
                            vpsStatusText = "${health.service ?: "ABSPAY VPS"} (${health.database ?: "connected"})"
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update {
                        it.copy(
                            vpsReachable = false,
                            vpsStatusText = err.toFriendlyMessage(baseUrl)
                        )
                    }
                }
        }
    }

    fun sendOtp(channel: String, recipient: String) {
        if (recipient.isBlank()) {
            _uiState.update { it.copy(bannerError = "Enter a valid mobile number or email") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, bannerError = null, bannerSuccess = null) }
            val baseUrl = prefs.getApiBaseUrl()
            val deviceId = prefs.getOrCreateDeviceId()
            runCatching {
                network.api().sendOtp(
                    SendOtpRequest(
                        channel = channel,
                        recipient = recipient.trim(),
                        purpose = "login",
                        deviceFingerprint = deviceId
                    )
                )
            }.onSuccess { res ->
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        otpSent = true,
                        otpCooldownSeconds = res.resendCooldownSeconds,
                        bannerSuccess = "6-digit OTP sent via Hostinger VPS"
                    )
                }
                startOtpCooldownTimer(res.resendCooldownSeconds)
            }.onFailure { err ->
                _uiState.update { it.copy(isBusy = false, bannerError = err.toFriendlyMessage(baseUrl)) }
            }
        }
    }

    private fun startOtpCooldownTimer(seconds: Int) {
        viewModelScope.launch {
            var remaining = seconds
            while (remaining > 0) {
                delay(1000)
                remaining -= 1
                _uiState.update { it.copy(otpCooldownSeconds = remaining) }
            }
        }
    }

    fun verifyOtp(channel: String, recipient: String, otp: String, fullName: String) {
        if (otp.length != 6) {
            _uiState.update { it.copy(bannerError = "Enter the 6-digit OTP") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, bannerError = null, bannerSuccess = null) }
            val baseUrl = prefs.getApiBaseUrl()
            val deviceId = prefs.getOrCreateDeviceId()
            val fcmToken = prefs.getFcmToken()
            runCatching {
                network.api().verifyOtp(
                    VerifyOtpRequest(
                        channel = channel,
                        recipient = recipient.trim(),
                        otp = otp.trim(),
                        fullName = fullName.trim(),
                        preferredLanguage = _uiState.value.language,
                        deviceId = deviceId,
                        deviceName = "${Build.MANUFACTURER} ${Build.MODEL}",
                        osVersion = "Android ${Build.VERSION.RELEASE}",
                        appVersion = BuildConfig.VERSION_NAME,
                        fcmToken = fcmToken
                    )
                )
            }.onSuccess { res ->
                if (res.token.isNotBlank()) {
                    prefs.saveJwtToken(res.token)
                    _uiState.update {
                        it.copy(
                            isBusy = false,
                            otpSent = false,
                            profile = res.user,
                            walletBalancePaise = res.user?.walletBalancePaise ?: 0L,
                            sessionState = AuthSessionState.Authenticated
                        )
                    }
                    syncFcmTokenIfAvailable()
                    refreshDashboard()
                } else {
                    _uiState.update { it.copy(isBusy = false, bannerError = "Authentication failed") }
                }
            }.onFailure { err ->
                _uiState.update { it.copy(isBusy = false, bannerError = err.toFriendlyMessage(baseUrl)) }
            }
        }
    }

    fun registerUser(fullName: String, shopName: String, mobile: String, email: String, password: String) {
        val cleanDigits = mobile.filter { it.isDigit() }
        if (fullName.trim().length < 2) {
            _uiState.update { it.copy(bannerError = "Enter owner full name") }
            return
        }
        if (shopName.trim().length < 2) {
            _uiState.update { it.copy(bannerError = "Enter your shop / outlet name") }
            return
        }
        if (cleanDigits.length < 10) {
            _uiState.update { it.copy(bannerError = "Enter a valid 10-digit mobile number") }
            return
        }
        if (!email.contains("@") || !email.contains(".")) {
            _uiState.update { it.copy(bannerError = "Enter a valid email ID") }
            return
        }
        if (password.length < 8) {
            _uiState.update { it.copy(bannerError = "Password must be at least 8 characters") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, bannerError = null, bannerSuccess = null) }
            val baseUrl = prefs.getApiBaseUrl()
            val deviceId = prefs.getOrCreateDeviceId()
            val fcmToken = prefs.getFcmToken()
            runCatching {
                network.api().register(
                    RegisterRequest(
                        fullName = fullName.trim(),
                        shopName = shopName.trim(),
                        accountType = "retailer",
                        mobile = cleanDigits.takeLast(10),
                        email = email.trim().lowercase(),
                        password = password,
                        preferredLanguage = _uiState.value.language,
                        deviceId = deviceId,
                        deviceName = "${Build.MANUFACTURER} ${Build.MODEL}",
                        osVersion = "Android ${Build.VERSION.RELEASE}",
                        appVersion = BuildConfig.VERSION_NAME,
                        fcmToken = fcmToken
                    )
                )
            }.onSuccess { res ->
                if (res.token.isNotBlank()) {
                    prefs.saveJwtToken(res.token)
                    _uiState.update {
                        it.copy(
                            isBusy = false,
                            profile = res.user,
                            walletBalancePaise = res.user?.walletBalancePaise ?: 0L,
                            sessionState = AuthSessionState.Authenticated,
                            bannerSuccess = "Account created successfully"
                        )
                    }
                    syncFcmTokenIfAvailable()
                    refreshDashboard()
                }
            }.onFailure { err ->
                _uiState.update { it.copy(isBusy = false, bannerError = err.toFriendlyMessage(baseUrl)) }
            }
        }
    }

    fun loginWithPassword(identifier: String, password: String) {
        if (identifier.isBlank() || password.isBlank()) {
            _uiState.update { it.copy(bannerError = "Enter mobile number or email ID and password") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, bannerError = null, bannerSuccess = null) }
            val baseUrl = prefs.getApiBaseUrl()
            val deviceId = prefs.getOrCreateDeviceId()
            val fcmToken = prefs.getFcmToken()
            runCatching {
                network.api().loginWithPassword(
                    PasswordLoginRequest(
                        identifier = identifier.trim(),
                        password = password,
                        deviceId = deviceId,
                        deviceName = "${Build.MANUFACTURER} ${Build.MODEL}",
                        osVersion = "Android ${Build.VERSION.RELEASE}",
                        appVersion = BuildConfig.VERSION_NAME,
                        fcmToken = fcmToken
                    )
                )
            }.onSuccess { res ->
                if (res.token.isNotBlank()) {
                    prefs.saveJwtToken(res.token)
                    _uiState.update {
                        it.copy(
                            isBusy = false,
                            profile = res.user,
                            walletBalancePaise = res.user?.walletBalancePaise ?: 0L,
                            sessionState = AuthSessionState.Authenticated,
                            bannerSuccess = "Signed in successfully"
                        )
                    }
                    syncFcmTokenIfAvailable()
                    refreshDashboard()
                }
            }.onFailure { err ->
                _uiState.update { it.copy(isBusy = false, bannerError = err.toFriendlyMessage(baseUrl)) }
            }
        }
    }

    fun syncFcmTokenIfAvailable() {
        runCatching {
            if (FirebaseApp.getApps(getApplication()).isNotEmpty()) {
                FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
                    if (!token.isNullOrBlank()) {
                        viewModelScope.launch {
                            prefs.saveFcmToken(token)
                            val devId = prefs.getOrCreateDeviceId()
                            runCatching {
                                network.api().registerFcmToken(
                                    FcmTokenRequest(
                                        deviceId = devId,
                                        fcmToken = token,
                                        deviceName = "${Build.MANUFACTURER} ${Build.MODEL}"
                                    )
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    fun refreshDashboard() {
        viewModelScope.launch {
            val baseUrl = prefs.getApiBaseUrl()
            runCatching { network.api().getDashboard() }
                .onSuccess { dash ->
                    _uiState.update {
                        it.copy(
                            profile = dash.profile,
                            unreadNotifications = dash.unreadNotifications,
                            recentTransactions = dash.recentTransactions,
                            offers = dash.offers,
                            walletBalancePaise = dash.profile.walletBalancePaise
                        )
                    }
                    loadRetailerOverview()
                }
                .onFailure { err ->
                    _uiState.update { it.copy(bannerError = err.toFriendlyMessage(baseUrl)) }
                }
        }
    }

    fun loadWallet() {
        viewModelScope.launch {
            val baseUrl = prefs.getApiBaseUrl()
            runCatching { network.api().getWallet() }
                .onSuccess { w ->
                    _uiState.update {
                        it.copy(walletBalancePaise = w.walletBalancePaise, walletLedger = w.ledger)
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(bannerError = err.toFriendlyMessage(baseUrl)) }
                }
        }
    }

    fun loadTransactions(type: String? = null) {
        viewModelScope.launch {
            val baseUrl = prefs.getApiBaseUrl()
            runCatching { network.api().getTransactions(type = type) }
                .onSuccess { res ->
                    _uiState.update { it.copy(allTransactions = res.transactions) }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(bannerError = err.toFriendlyMessage(baseUrl)) }
                }
        }
    }

    fun submitMobileOrDthRecharge(
        serviceType: String,
        operatorCode: String,
        subscriberNumber: String,
        amountStr: String
    ) {
        val amount = amountStr.toDoubleOrNull()
        if (subscriberNumber.isBlank() || amount == null || amount < 10.0) {
            _uiState.update { it.copy(bannerError = "Enter valid subscriber number and amount (min ₹10)") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, bannerError = null, bannerSuccess = null) }
            val baseUrl = prefs.getApiBaseUrl()
            val idempotencyKey = UUID.randomUUID().toString()
            runCatching {
                if (serviceType == "dth") {
                    network.api().rechargeDth(
                        idempotencyKey = idempotencyKey,
                        body = DthRechargeRequest(
                            subscriberId = subscriberNumber.trim(),
                            operatorCode = operatorCode,
                            amountRupees = amount
                        )
                    )
                } else {
                    network.api().rechargeMobile(
                        idempotencyKey = idempotencyKey,
                        body = MobileRechargeRequest(
                            subscriberNumber = subscriberNumber.trim(),
                            operatorCode = operatorCode,
                            amountRupees = amount,
                            serviceType = serviceType
                        )
                    )
                }
            }.onSuccess { res ->
                val status = res.transaction?.status?.uppercase() ?: "PENDING"
                val ref = res.transaction?.referenceId ?: ""
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        bannerSuccess = "Recharge $status — Ref: $ref"
                    )
                }
                refreshDashboard()
                loadTransactions()
            }.onFailure { err ->
                _uiState.update { it.copy(isBusy = false, bannerError = err.toFriendlyMessage(baseUrl)) }
            }
        }
    }

    fun fetchBbpsBill(category: String, billerId: String, consumerNumber: String) {
        if (billerId.isBlank() || consumerNumber.isBlank()) {
            _uiState.update { it.copy(bannerError = "Biller ID and Consumer Number are required") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, bannerError = null, fetchedBillInfo = null) }
            val baseUrl = prefs.getApiBaseUrl()
            runCatching {
                network.api().fetchBill(BillFetchRequest(category, billerId.trim(), consumerNumber.trim()))
            }.onSuccess { res ->
                _uiState.update {
                    it.copy(isBusy = false, fetchedBillInfo = res.bill?.toString() ?: "Bill details retrieved")
                }
            }.onFailure { err ->
                _uiState.update { it.copy(isBusy = false, bannerError = err.toFriendlyMessage(baseUrl)) }
            }
        }
    }

    fun payBbpsBill(category: String, billerId: String, consumerNumber: String, amountStr: String) {
        val amount = amountStr.toDoubleOrNull()
        if (billerId.isBlank() || consumerNumber.isBlank() || amount == null || amount < 10.0) {
            _uiState.update { it.copy(bannerError = "Enter valid biller, consumer number, and amount") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, bannerError = null, bannerSuccess = null) }
            val baseUrl = prefs.getApiBaseUrl()
            runCatching {
                network.api().payBill(
                    idempotencyKey = UUID.randomUUID().toString(),
                    body = BillPayRequest(
                        category = category,
                        billerId = billerId.trim(),
                        billerName = billerId.trim(),
                        consumerNumber = consumerNumber.trim(),
                        amountRupees = amount
                    )
                )
            }.onSuccess { res ->
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        bannerSuccess = "Bill payment ${res.transaction?.status?.uppercase()} — Ref: ${res.transaction?.referenceId}"
                    )
                }
                refreshDashboard()
            }.onFailure { err ->
                _uiState.update { it.copy(isBusy = false, bannerError = err.toFriendlyMessage(baseUrl)) }
            }
        }
    }

    fun initiateWalletTopup(amountStr: String) {
        val amount = amountStr.toDoubleOrNull()
        if (amount == null || amount < 10.0) {
            _uiState.update { it.copy(bannerError = "Minimum wallet top-up is ₹10") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, bannerError = null, bannerSuccess = null) }
            val baseUrl = prefs.getApiBaseUrl()
            runCatching {
                network.api().initiatePayment(
                    idempotencyKey = UUID.randomUUID().toString(),
                    body = PaymentInitiateRequest(amountRupees = amount)
                )
            }.onSuccess { res ->
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        pendingGatewayOrder = res.order,
                        bannerSuccess = "Gateway Order Created: ${res.order?.gatewayOrderId}"
                    )
                }
            }.onFailure { err ->
                _uiState.update { it.copy(isBusy = false, bannerError = err.toFriendlyMessage(baseUrl)) }
            }
        }
    }

    fun downloadAndShareReceipt(context: Context, transactionId: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, bannerError = null) }
            val baseUrl = prefs.getApiBaseUrl()
            runCatching { network.api().getTransactionReceipt(transactionId) }
                .onSuccess { res ->
                    _uiState.update { it.copy(isBusy = false) }
                    ReceiptPdfGenerator.sharePdfReceipt(context, res.receipt)
                }
                .onFailure { err ->
                    _uiState.update { it.copy(isBusy = false, bannerError = err.toFriendlyMessage(baseUrl)) }
                }
        }
    }

    fun loadNotifications() {
        viewModelScope.launch {
            runCatching { network.api().getNotifications() }
                .onSuccess { res ->
                    _uiState.update { it.copy(notifications = res.notifications, unreadNotifications = 0) }
                    runCatching { network.api().markAllNotificationsRead() }
                }
        }
    }

    fun loadDevices() {
        viewModelScope.launch {
            runCatching { network.api().getDevices() }
                .onSuccess { res -> _uiState.update { it.copy(devices = res.devices) } }
        }
    }

    fun revokeDevice(deviceRecordId: String) {
        viewModelScope.launch {
            runCatching { network.api().revokeDevice(deviceRecordId) }
                .onSuccess {
                    _uiState.update { it.copy(bannerSuccess = "Device session revoked") }
                    loadDevices()
                }
        }
    }

    fun loadTickets() {
        viewModelScope.launch {
            runCatching { network.api().getSupportTickets() }
                .onSuccess { res -> _uiState.update { it.copy(tickets = res.tickets) } }
        }
    }

    fun submitSupportTicket(subject: String, message: String) {
        if (subject.isBlank() || message.isBlank()) {
            _uiState.update { it.copy(bannerError = "Subject and message are required") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, bannerError = null) }
            val baseUrl = prefs.getApiBaseUrl()
            runCatching {
                network.api().createSupportTicket(SupportTicketRequest(subject.trim(), message.trim()))
            }.onSuccess { res ->
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        bannerSuccess = "Ticket raised: ${res.ticket?.ticketNumber}"
                    )
                }
                loadTickets()
            }.onFailure { err ->
                _uiState.update { it.copy(isBusy = false, bannerError = err.toFriendlyMessage(baseUrl)) }
            }
        }
    }

    fun logout() {
        viewModelScope.launch {
            runCatching { network.api().logout() }
            prefs.clearSession()
            _uiState.update {
                AbspayUiState(
                    sessionState = AuthSessionState.Unauthenticated,
                    language = it.language,
                    apiBaseUrl = it.apiBaseUrl,
                    vpsReachable = it.vpsReachable,
                    vpsStatusText = it.vpsStatusText
                )
            }
        }
    }

    fun updateRetailerShopDetails(shopName: String, city: String, state: String, pincode: String) {
        if (shopName.isBlank()) {
            _uiState.update { it.copy(bannerError = "Enter your shop / outlet name") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, bannerError = null, bannerSuccess = null) }
            val baseUrl = prefs.getApiBaseUrl()
            runCatching {
                network.api().registerB2b(
                    B2bRegisterRequest(
                        accountType = "retailer",
                        shopName = shopName.trim(),
                        city = city.trim(),
                        state = state.trim(),
                        pincode = pincode.trim()
                    )
                )
            }.onSuccess {
                _uiState.update { it.copy(isBusy = false, bannerSuccess = "Retailer shop details saved on Hostinger VPS") }
                refreshDashboard()
                loadRetailerOverview()
            }.onFailure { err ->
                _uiState.update { it.copy(isBusy = false, bannerError = err.toFriendlyMessage(baseUrl)) }
            }
        }
    }

    fun loadRetailerOverview() {
        viewModelScope.launch {
            runCatching { network.api().getB2bOverview() }
                .onSuccess { data -> _uiState.update { it.copy(retailerOverview = data) } }
        }
    }

    fun requestSettlement(amountStr: String, accountMasked: String, ifsc: String) {
        val amount = amountStr.toDoubleOrNull()
        if (amount == null || amount < 500.0 || accountMasked.isBlank() || ifsc.isBlank()) {
            _uiState.update { it.copy(bannerError = "Minimum settlement ₹500 with valid account and IFSC") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, bannerError = null) }
            val baseUrl = prefs.getApiBaseUrl()
            runCatching {
                network.api().requestSettlement(SettlementRequest(amount, accountMasked.trim(), ifsc.trim().uppercase()))
            }.onSuccess {
                _uiState.update { it.copy(isBusy = false, bannerSuccess = "Settlement request submitted") }
                loadRetailerOverview()
            }.onFailure { err ->
                _uiState.update { it.copy(isBusy = false, bannerError = err.toFriendlyMessage(baseUrl)) }
            }
        }
    }
}
