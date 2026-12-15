package com.example.ui

import android.annotation.SuppressLint
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.example.ui.theme.AbspaySuccess
import java.util.Locale

@Composable
fun PortalsScreen(
    uiState: AbspayUiState,
    onLoadB2b: () -> Unit,
    onRegisterB2b: (accountType: String, businessName: String, extra: String) -> Unit,
    onCreateApiClient: (companyId: String, clientName: String) -> Unit,
    onRequestSettlement: (amount: String, account: String, ifsc: String) -> Unit,
    onAdminLogin: (email: String, password: String, totp: String) -> Unit,
    onLoadAdmin: () -> Unit,
    onApproveCompany: (String) -> Unit,
    onBroadcastFcm: (String, String) -> Unit,
    onOpenOtpLogin: () -> Unit
) {
    var activeTab by remember { mutableStateOf("b2b") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
    ) {
        Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
            Text("ABSPAY Portals & Website Sync", style = MaterialTheme.typography.headlineMedium)
            Spacer(modifier = Modifier.height(8.dp))
            @OptIn(ExperimentalLayoutApi::class)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(
                    "b2b" to "B2B Portal",
                    "api" to "API Docs",
                    "admin" to "Admin Panel",
                    "web" to "Live Web"
                ).forEach { (key, label) ->
                    FilterChip(
                        selected = activeTab == key,
                        onClick = { activeTab = key },
                        label = { Text(label) },
                        modifier = Modifier.testTag("portal_tab_$key")
                    )
                }
            }
        }

        if (!uiState.bannerError.isNullOrBlank()) {
            Surface(
                color = MaterialTheme.colorScheme.error.copy(alpha = 0.12f),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp)
            ) {
                Text(uiState.bannerError, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(12.dp))
            }
        }
        if (!uiState.bannerSuccess.isNullOrBlank()) {
            Surface(
                color = AbspaySuccess.copy(alpha = 0.12f),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp)
            ) {
                Text(uiState.bannerSuccess, color = AbspaySuccess, modifier = Modifier.padding(12.dp))
            }
        }

        when (activeTab) {
            "b2b" -> B2bPortalTab(
                uiState = uiState,
                onLoadB2b = onLoadB2b,
                onRegisterB2b = onRegisterB2b,
                onCreateApiClient = onCreateApiClient,
                onRequestSettlement = onRequestSettlement,
                onOpenOtpLogin = onOpenOtpLogin
            )
            "api" -> ApiDeveloperDocsTab()
            "admin" -> AdminControlTab(
                uiState = uiState,
                onAdminLogin = onAdminLogin,
                onLoadAdmin = onLoadAdmin,
                onApproveCompany = onApproveCompany,
                onBroadcastFcm = onBroadcastFcm
            )
            "web" -> LiveWebsiteMirrorTab(websiteUrl = uiState.websiteRootUrl)
        }
    }
}

@Composable
private fun B2bPortalTab(
    uiState: AbspayUiState,
    onLoadB2b: () -> Unit,
    onRegisterB2b: (String, String, String) -> Unit,
    onCreateApiClient: (String, String) -> Unit,
    onRequestSettlement: (String, String, String) -> Unit,
    onOpenOtpLogin: () -> Unit
) {
    val isB2bRole = uiState.profile?.role in listOf("company_admin", "distributor", "retailer", "super_admin")
    LaunchedEffect(isB2bRole) {
        if (isB2bRole) onLoadB2b()
    }

    var roleType by remember { mutableStateOf("company_admin") }
    var businessName by remember { mutableStateOf("") }
    var extraField by remember { mutableStateOf("") }
    var newClientName by remember { mutableStateOf("") }
    var settleAmt by remember { mutableStateOf("") }
    var settleAcct by remember { mutableStateOf("") }
    var settleIfsc by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        if (uiState.sessionState != AuthSessionState.Authenticated) {
            Card(shape = RoundedCornerShape(16.dp)) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Sign in Required for B2B Portal", style = MaterialTheme.typography.titleMedium)
                    Text("Authenticate via Hostinger VPS OTP to register as a Company, Distributor, or Retailer and generate Master Recharge API keys.")
                    Button(onClick = onOpenOtpLogin, modifier = Modifier.testTag("b2b_otp_login_btn")) {
                        Text("Sign In with OTP")
                    }
                }
            }
        } else {
            if (isB2bRole && uiState.b2bOverview != null) {
                val b2b = uiState.b2bOverview
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Card(modifier = Modifier.weight(1f), shape = RoundedCornerShape(14.dp)) {
                        Column(modifier = Modifier.padding(14.dp)) {
                            Text("Volume", style = MaterialTheme.typography.labelSmall)
                            Text(
                                "₹${String.format(Locale.US, "%.2f", b2b.stats.totalVolumePaise / 100.0)}",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                    Card(modifier = Modifier.weight(1f), shape = RoundedCornerShape(14.dp)) {
                        Column(modifier = Modifier.padding(14.dp)) {
                            Text("Commission", style = MaterialTheme.typography.labelSmall)
                            Text(
                                "₹${String.format(Locale.US, "%.2f", b2b.stats.totalCommissionPaise / 100.0)}",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }

                if (b2b.companies.isNotEmpty()) {
                    Card(shape = RoundedCornerShape(16.dp)) {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Master API Clients (${b2b.apiClients.size})", style = MaterialTheme.typography.titleMedium)
                            OutlinedTextField(
                                value = newClientName,
                                onValueChange = { newClientName = it },
                                label = { Text("New API Client Name") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                            Button(
                                onClick = { onCreateApiClient(b2b.companies.first().id, newClientName) },
                                modifier = Modifier.fillMaxWidth().testTag("create_api_client_btn")
                            ) {
                                Text("Generate Client ID & HMAC Secret")
                            }
                            uiState.createdApiCredentials?.let { creds ->
                                Surface(color = MaterialTheme.colorScheme.primaryContainer, shape = RoundedCornerShape(10.dp)) {
                                    Column(modifier = Modifier.padding(10.dp)) {
                                        Text("Client ID: ${creds.clientId}", style = MaterialTheme.typography.labelSmall)
                                        Text("API Secret: ${creds.apiSecret}", style = MaterialTheme.typography.labelSmall)
                                        Text("HMAC Secret: ${creds.hmacSigningSecret}", style = MaterialTheme.typography.labelSmall)
                                    }
                                }
                            }
                            b2b.apiClients.forEach { c ->
                                Text("${c.clientName} (${c.clientId}) — ${c.status}", style = MaterialTheme.typography.bodyMedium)
                            }
                        }
                    }
                }

                Card(shape = RoundedCornerShape(16.dp)) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Request Bank Settlement (IMPS/NEFT)", style = MaterialTheme.typography.titleMedium)
                        OutlinedTextField(value = settleAmt, onValueChange = { settleAmt = it }, label = { Text("Amount (min ₹500)") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = settleAcct, onValueChange = { settleAcct = it }, label = { Text("Masked Account (e.g. XXXX1234)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = settleIfsc, onValueChange = { settleIfsc = it }, label = { Text("IFSC Code") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        Button(onClick = { onRequestSettlement(settleAmt, settleAcct, settleIfsc) }, modifier = Modifier.fillMaxWidth()) {
                            Text("Submit Settlement")
                        }
                    }
                }
            }

            Card(shape = RoundedCornerShape(16.dp)) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("B2B / Distributor / Retailer Onboarding", style = MaterialTheme.typography.titleMedium)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("company_admin" to "Company", "distributor" to "Distributor", "retailer" to "Retailer").forEach { (k, lbl) ->
                            FilterChip(selected = roleType == k, onClick = { roleType = k }, label = { Text(lbl) })
                        }
                    }
                    OutlinedTextField(value = businessName, onValueChange = { businessName = it }, label = { Text("Company / Shop Name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = extraField, onValueChange = { extraField = it }, label = { Text("GSTIN or Territory") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Button(
                        onClick = { onRegisterB2b(roleType, businessName, extraField) },
                        modifier = Modifier.fillMaxWidth().testTag("submit_b2b_reg_btn")
                    ) {
                        Text("Submit B2B Application")
                    }
                }
            }
        }
    }
}

@Composable
private fun ApiDeveloperDocsTab() {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Card(shape = RoundedCornerShape(16.dp)) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("ABSPAY Master Recharge API v1.0", style = MaterialTheme.typography.titleLarge)
                Text("Same centralized Hostinger VPS endpoints powering the Website Developer Portal:")
                Surface(color = MaterialTheme.colorScheme.surfaceVariant, shape = RoundedCornerShape(10.dp)) {
                    Text(
                        text = "X-Client-Id: abs_live_...\nX-Timestamp: <epoch_ms>\nX-Signature: HMAC_SHA256(hmac_secret, ts:method:path:body)\nIdempotency-Key: <uuid>",
                        style = MaterialTheme.typography.labelSmall,
                        modifier = Modifier.padding(12.dp)
                    )
                }
                listOf(
                    "GET /api/master/v1/status — Client permissions & sandbox/live status",
                    "GET /api/master/v1/wallet/balance — Partner wallet float",
                    "POST /api/master/v1/recharge — Mobile & DTH recharge (sandbox & live)",
                    "POST /api/master/v1/bills/pay — Authorized BBPS bill payment",
                    "GET /api/master/v1/transactions/:referenceId — Live status reconciliation"
                ).forEach { endpoint ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.Api, contentDescription = null, modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(endpoint, style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
        }
    }
}

@Composable
private fun AdminControlTab(
    uiState: AbspayUiState,
    onAdminLogin: (String, String, String) -> Unit,
    onLoadAdmin: () -> Unit,
    onApproveCompany: (String) -> Unit,
    onBroadcastFcm: (String, String) -> Unit
) {
    val isAdmin = uiState.profile?.role in listOf("super_admin", "company_admin")
    LaunchedEffect(isAdmin) {
        if (isAdmin) onLoadAdmin()
    }

    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var totp by remember { mutableStateOf("") }
    var fcmTitle by remember { mutableStateOf("") }
    var fcmBody by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        if (!isAdmin) {
            Card(shape = RoundedCornerShape(16.dp)) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Master Admin 2FA Login", style = MaterialTheme.typography.titleLarge)
                    Text("Requires Argon2id Admin credentials + 6-digit Authenticator TOTP code.")
                    OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("Admin Email") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = password, onValueChange = { password = it }, label = { Text("Password") }, visualTransformation = PasswordVisualTransformation(), singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = totp, onValueChange = { if (it.length <= 6) totp = it }, label = { Text("2FA TOTP Code") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.fillMaxWidth())
                    Button(
                        onClick = { onAdminLogin(email, password, totp) },
                        enabled = !uiState.isBusy,
                        modifier = Modifier.fillMaxWidth().testTag("admin_login_btn")
                    ) {
                        Text("Authenticate Master Panel")
                    }
                }
            }
        } else {
            uiState.adminMetrics?.let { m ->
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Card(modifier = Modifier.weight(1f), shape = RoundedCornerShape(14.dp)) {
                        Column(modifier = Modifier.padding(14.dp)) {
                            Text("Users", style = MaterialTheme.typography.labelSmall)
                            Text("${m.totalCustomers}", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                        }
                    }
                    Card(modifier = Modifier.weight(1f), shape = RoundedCornerShape(14.dp)) {
                        Column(modifier = Modifier.padding(14.dp)) {
                            Text("Wallet Float", style = MaterialTheme.typography.labelSmall)
                            Text("₹${String.format(Locale.US, "%.2f", m.totalWalletFloatPaise / 100.0)}", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }

            Card(shape = RoundedCornerShape(16.dp)) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("B2B Company Approvals (${uiState.adminCompanies.size})", style = MaterialTheme.typography.titleMedium)
                    uiState.adminCompanies.forEach { c ->
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("${c.companyName} (${c.approvalStatus})", modifier = Modifier.weight(1f))
                            if (c.approvalStatus != "approved") {
                                TextButton(onClick = { onApproveCompany(c.id) }) { Text("Approve") }
                            }
                        }
                    }
                }
            }

            Card(shape = RoundedCornerShape(16.dp)) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Firebase FCM Push Broadcast", style = MaterialTheme.typography.titleMedium)
                    OutlinedTextField(value = fcmTitle, onValueChange = { fcmTitle = it }, label = { Text("Announcement Title") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = fcmBody, onValueChange = { fcmBody = it }, label = { Text("Message") }, modifier = Modifier.fillMaxWidth())
                    Button(onClick = { onBroadcastFcm(fcmTitle, fcmBody) }, modifier = Modifier.fillMaxWidth()) {
                        Text("Broadcast Push Alert")
                    }
                }
            }
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun LiveWebsiteMirrorTab(websiteUrl: String) {
    var loadError by remember { mutableStateOf<String?>(null) }

    Column(modifier = Modifier.fillMaxSize()) {
        Surface(
            color = MaterialTheme.colorScheme.surfaceVariant,
            modifier = Modifier.fillMaxWidth()
        ) {
            Text(
                text = "Synced Web Portal: $websiteUrl",
                style = MaterialTheme.typography.labelSmall,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
            )
        }
        if (loadError != null) {
            Card(
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.padding(16.dp).fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Website Unavailable at $websiteUrl", style = MaterialTheme.typography.titleMedium)
                    Text(
                        text = loadError ?: "",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.error
                    )
                    Text(
                        text = "Deploy /backend + /web on your Hostinger VPS (deploy/deploy-vps.sh) or update your VPS URL in Account -> Hostinger VPS Endpoint.",
                        style = MaterialTheme.typography.bodyMedium
                    )
                }
            }
        } else {
            AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = { ctx ->
                    WebView(ctx).apply {
                        settings.javaScriptEnabled = true
                        settings.domStorageEnabled = true
                        webViewClient = object : WebViewClient() {
                            override fun onReceivedError(
                                view: WebView?,
                                request: WebResourceRequest?,
                                error: WebResourceError?
                            ) {
                                if (request?.isForMainFrame == true) {
                                    loadError = error?.description?.toString() ?: "Unable to connect to $websiteUrl"
                                }
                            }
                        }
                        loadUrl(websiteUrl)
                    }
                }
            )
        }
    }
}
