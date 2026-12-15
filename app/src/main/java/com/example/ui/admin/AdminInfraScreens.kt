package com.example.ui.admin

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.data.remote.*
import com.example.ui.AbspayUiState
import com.example.ui.AbspayViewModel
import com.example.ui.theme.AbspayError
import com.example.ui.theme.AbspaySuccess

@Composable
fun AdminInfraSections(
    uiState: AbspayUiState,
    viewModel: AbspayViewModel
) {
    when (uiState.adminPanel.currentSection) {
        AdminSection.SERVICES -> ServicesControlTab(uiState, viewModel)
        AdminSection.SERVICE_APIS -> ServiceApisTab(uiState, viewModel)
        AdminSection.OTP_SETUP -> OtpSetupTab(uiState, viewModel)
        AdminSection.SECURITY_2FA -> Security2faTab(uiState, viewModel)
        AdminSection.GATEWAYS -> PaymentGatewaysTab(uiState, viewModel)
        AdminSection.COMMISSIONS -> CommissionsTab(uiState, viewModel)
        AdminSection.RBAC_DB -> RbacAndDbTab(uiState, viewModel)
        else -> Unit
    }
}

@Composable
private fun ServicesControlTab(uiState: AbspayUiState, viewModel: AbspayViewModel) {
    val services = uiState.adminPanel.services
    val operators = uiState.adminPanel.operators

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text("Services & B2B API Availability", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        if (services.isEmpty()) {
            AdminEmptyCard("No service configurations found.")
        } else {
            services.forEach { s ->
                Card(shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text("${s.displayName} (${s.serviceCode})", fontWeight = FontWeight.Bold)
                                Text("Provider: ${s.providerCode} • Daily Limit: ${formatRupeesFromPaise(s.dailyLimitPaise)}", style = MaterialTheme.typography.bodySmall)
                            }
                            Switch(
                                checked = s.isEnabled,
                                onCheckedChange = { viewModel.admin.toggleService(s.serviceCode, isEnabled = it) }
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            FilterChip(
                                selected = s.maintenanceMode,
                                onClick = { viewModel.admin.toggleService(s.serviceCode, maintenanceMode = !s.maintenanceMode) },
                                label = { Text(if (s.maintenanceMode) "Maintenance ON" else "Maintenance OFF") }
                            )
                            FilterChip(
                                selected = s.b2bApiEnabled,
                                onClick = { viewModel.admin.toggleService(s.serviceCode, b2bEnabled = !s.b2bApiEnabled) },
                                label = { Text("B2B API") }
                            )
                        }
                    }
                }
            }
        }

        Text("Operators (${operators.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        operators.forEach { op ->
            Card(shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text(op.operatorName, fontWeight = FontWeight.SemiBold)
                        Text("${op.operatorCode} • ${op.serviceCode}", style = MaterialTheme.typography.labelSmall)
                    }
                    Switch(
                        checked = op.isEnabled,
                        onCheckedChange = { viewModel.admin.toggleOperator(op.operatorCode, it) }
                    )
                }
            }
        }
    }
}

@Composable
private fun ServiceApisTab(uiState: AbspayUiState, viewModel: AbspayViewModel) {
    val providers = uiState.adminPanel.apiProviders
    val analytics = uiState.adminPanel.serviceAnalytics
    var showAdd by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Button(
            onClick = { showAdd = !showAdd },
            modifier = Modifier.fillMaxWidth().height(48.dp).testTag("admin_add_provider_toggle")
        ) {
            Icon(Icons.Default.Add, contentDescription = null)
            Spacer(Modifier.width(6.dp))
            Text(if (showAdd) "Hide Provider Form" else "Add Upstream Service API")
        }

        if (showAdd) {
            var code by remember { mutableStateOf("") }
            var name by remember { mutableStateOf("") }
            var category by remember { mutableStateOf("mobile_recharge") }
            var baseUrl by remember { mutableStateOf("") }
            var apiKey by remember { mutableStateOf("") }
            var apiSecret by remember { mutableStateOf("") }
            Card(shape = RoundedCornerShape(16.dp)) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = code, onValueChange = { code = it }, label = { Text("Provider Code (e.g. recharge_alt)") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Provider Name") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = category, onValueChange = { category = it }, label = { Text("Category (mobile_recharge / bbps)") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = baseUrl, onValueChange = { baseUrl = it }, label = { Text("HTTPS Base URL") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = apiKey, onValueChange = { apiKey = it }, label = { Text("API Key (AES-GCM encrypted)") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = apiSecret, onValueChange = { apiSecret = it }, label = { Text("API Secret") }, modifier = Modifier.fillMaxWidth())
                    Button(
                        onClick = {
                            viewModel.admin.createApiProvider(AdminCreateProviderRequest(code.trim(), name.trim(), category.trim(), baseUrl.trim(), apiKey, apiSecret))
                            showAdd = false
                        },
                        modifier = Modifier.fillMaxWidth().height(48.dp)
                    ) { Text("Save Upstream Provider") }
                }
            }
        }

        providers.forEach { p ->
            Card(shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("${p.providerName} (${p.providerCode})", fontWeight = FontWeight.Bold)
                        AdminStatusBadge(p.lastHealthStatus)
                    }
                    Text("URL: ${p.baseUrl ?: "Not set"} • Key: ${p.maskedApiKey.ifBlank { "Not configured" }}", style = MaterialTheme.typography.bodySmall)
                    Text("Mode: ${if (p.isSandbox) "Sandbox" else "Live"} • Latency: ${p.lastLatencyMs ?: 0}ms", style = MaterialTheme.typography.labelSmall)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = { viewModel.admin.pingApiProvider(p.providerCode) }, modifier = Modifier.height(48.dp)) {
                            Icon(Icons.Default.HealthAndSafety, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Ping Health")
                        }
                        OutlinedButton(
                            onClick = { viewModel.admin.updateApiProvider(p.providerCode, AdminUpdateProviderRequest(isSandbox = !p.isSandbox)) },
                            modifier = Modifier.height(48.dp)
                        ) { Text(if (p.isSandbox) "Switch Live" else "Switch Sandbox") }
                    }
                }
            }
        }

        if (analytics.isNotEmpty()) {
            Text("Service API Success Analytics", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            analytics.forEach { a ->
                Card(shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                    Row(modifier = Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("${a.serviceCode} (Ok ${a.successCount}/${a.total})", fontWeight = FontWeight.SemiBold)
                        Text(formatRupeesFromPaise(a.successVolumePaise), color = AbspaySuccess, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}

@Composable
private fun OtpSetupTab(uiState: AbspayUiState, viewModel: AbspayViewModel) {
    val cfg = uiState.adminPanel.otpConfig
    var smtpHost by remember(cfg) { mutableStateOf(cfg?.emailOtp?.host ?: "") }
    var smtpPort by remember(cfg) { mutableStateOf((cfg?.emailOtp?.port ?: 465).toString()) }
    var smtpUser by remember(cfg) { mutableStateOf(cfg?.emailOtp?.username ?: "") }
    var smtpPass by remember { mutableStateOf("") }
    var senderName by remember(cfg) { mutableStateOf(cfg?.emailOtp?.senderName ?: "ABSPAY Security") }
    var senderEmail by remember(cfg) { mutableStateOf(cfg?.emailOtp?.senderEmail ?: "") }
    var testEmail by remember { mutableStateOf("") }

    var smsProvider by remember(cfg) { mutableStateOf(cfg?.smsOtp?.providerName ?: "MSG91") }
    var smsUrl by remember(cfg) { mutableStateOf(cfg?.smsOtp?.providerUrl ?: "") }
    var smsAuthKey by remember { mutableStateOf("") }
    var entityId by remember(cfg) { mutableStateOf(cfg?.smsOtp?.entityId ?: "") }
    var senderId by remember(cfg) { mutableStateOf(cfg?.smsOtp?.senderId ?: "ABSPAY") }
    var testMobile by remember { mutableStateOf("") }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Card(shape = RoundedCornerShape(16.dp)) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Email OTP (Hostinger SMTP)", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                OutlinedTextField(value = smtpHost, onValueChange = { smtpHost = it }, label = { Text("SMTP Host") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = smtpPort, onValueChange = { smtpPort = it }, label = { Text("SMTP Port") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = smtpUser, onValueChange = { smtpUser = it }, label = { Text("SMTP Username") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = smtpPass, onValueChange = { smtpPass = it }, label = { Text(if (cfg?.emailOtp?.hasPassword == true) "SMTP Password (configured, leave blank to keep)" else "SMTP Password") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = senderName, onValueChange = { senderName = it }, label = { Text("Sender Name") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = senderEmail, onValueChange = { senderEmail = it }, label = { Text("Sender Email") }, modifier = Modifier.fillMaxWidth())
                Button(
                    onClick = {
                        viewModel.admin.saveEmailOtp(
                            AdminEmailOtpSaveRequest(smtpHost.trim(), smtpPort.toIntOrNull() ?: 465, smtpUser.trim(), smtpPass.ifBlank { null }, senderName.trim(), senderEmail.trim())
                        )
                    },
                    modifier = Modifier.fillMaxWidth().height(48.dp)
                ) { Text("Save Email SMTP Settings") }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = testEmail, onValueChange = { testEmail = it }, label = { Text("Test Email") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedButton(onClick = { viewModel.admin.testEmailOtp(testEmail) }, modifier = Modifier.height(48.dp)) { Text("Send Test") }
                }
            }
        }

        Card(shape = RoundedCornerShape(16.dp)) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("SMS OTP Gateway (Indian DLT)", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                OutlinedTextField(value = smsProvider, onValueChange = { smsProvider = it }, label = { Text("Provider Name") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = smsUrl, onValueChange = { smsUrl = it }, label = { Text("Gateway HTTPS URL") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = smsAuthKey, onValueChange = { smsAuthKey = it }, label = { Text(if (cfg?.smsOtp?.hasAuthKey == true) "Auth Key (configured)" else "Auth Key") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = entityId, onValueChange = { entityId = it }, label = { Text("DLT Entity ID") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = senderId, onValueChange = { senderId = it }, label = { Text("DLT Sender ID") }, modifier = Modifier.fillMaxWidth())
                Button(
                    onClick = {
                        viewModel.admin.saveSmsOtp(
                            AdminSmsOtpSaveRequest(smsProvider.trim(), smsUrl.trim(), smsAuthKey.ifBlank { null }, entityId.trim(), senderId.trim())
                        )
                    },
                    modifier = Modifier.fillMaxWidth().height(48.dp)
                ) { Text("Save SMS OTP Settings") }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = testMobile, onValueChange = { testMobile = it }, label = { Text("Test 10-Digit Mobile") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedButton(onClick = { viewModel.admin.testSmsOtp(testMobile) }, modifier = Modifier.height(48.dp)) { Text("Send Test") }
                }
            }
        }

        Text("Recent Masked OTP Logs", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        (cfg?.deliveryLogs ?: emptyList()).take(10).forEach { log ->
            Card(shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                Row(modifier = Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("${log.channel.uppercase()} • ${log.recipientMasked} (${log.purpose})", style = MaterialTheme.typography.bodySmall)
                    AdminStatusBadge(log.status)
                }
            }
        }
    }
}

@Composable
private fun Security2faTab(uiState: AbspayUiState, viewModel: AbspayViewModel) {
    val sec = uiState.adminPanel.securityOverview
    var enforcement by remember(sec) { mutableStateOf(sec?.policy?.globalEnforcement ?: "optional") }
    var enforcePriv by remember(sec) { mutableStateOf(sec?.policy?.enforcePrivilegedRoles ?: true) }
    var resetReason by remember { mutableStateOf("Device lost / admin verified") }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Card(shape = RoundedCornerShape(16.dp)) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("2FA Policy & Recovery", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Text(
                    "Users with TOTP: ${sec?.stats?.totpEnabledUsers ?: 0}/${sec?.stats?.totalUsers ?: 0} • Remaining Backup Codes: ${sec?.myRemainingBackupCodes ?: 0}",
                    style = MaterialTheme.typography.bodySmall
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("optional", "recommended", "mandatory").forEach { mode ->
                        FilterChip(selected = enforcement == mode, onClick = { enforcement = mode }, label = { Text(mode.uppercase()) })
                    }
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("Enforce 2FA on Privileged Roles")
                    Switch(checked = enforcePriv, onCheckedChange = { enforcePriv = it })
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { viewModel.admin.saveGlobal2faPolicy(enforcement, enforcePriv) }, modifier = Modifier.weight(1f).height(48.dp)) {
                        Text("Save Policy")
                    }
                    OutlinedButton(onClick = { viewModel.admin.generateBackupCodes() }, modifier = Modifier.weight(1f).height(48.dp).testTag("admin_generate_backup_codes")) {
                        Text("8 Backup Codes")
                    }
                }
            }
        }

        Text("Active Sessions (${sec?.activeSessions?.size ?: 0})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        (sec?.activeSessions ?: emptyList()).forEach { s ->
            Card(shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                Row(modifier = Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("${s.fullName} (${s.role})", fontWeight = FontWeight.SemiBold)
                        Text("${s.deviceName ?: s.platform} • ${s.ipAddress ?: ""}", style = MaterialTheme.typography.labelSmall)
                    }
                    TextButton(onClick = { viewModel.admin.revokeSession(s.id) }) {
                        Text("Revoke", color = AbspayError)
                    }
                }
            }
        }

        if (!sec?.suspiciousUsers.isNullOrEmpty()) {
            Text("Suspicious Accounts", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            OutlinedTextField(value = resetReason, onValueChange = { resetReason = it }, label = { Text("Emergency 2FA Reset Audit Reason") }, modifier = Modifier.fillMaxWidth())
            sec!!.suspiciousUsers.forEach { u ->
                Card(shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                    Row(modifier = Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("${u.fullName} (${u.role})", modifier = Modifier.weight(1f))
                        OutlinedButton(onClick = { viewModel.admin.emergencyReset2fa(u.id, resetReason) }, modifier = Modifier.height(48.dp)) {
                            Text("Reset 2FA")
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PaymentGatewaysTab(uiState: AbspayUiState, viewModel: AbspayViewModel) {
    val pg = uiState.adminPanel.paymentGateways
    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        pg?.summary?.let { s ->
            Card(shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp)) {
                    Text("Captured Volume: ${formatRupeesFromPaise(s.capturedVolumePaise)}", fontWeight = FontWeight.Bold)
                    Text("Captured: ${s.capturedCount} • Pending: ${s.pendingCount} • Failed: ${s.failedCount}", style = MaterialTheme.typography.bodySmall)
                }
            }
        }
        (pg?.gateways ?: emptyList()).forEach { g ->
            var keyId by remember { mutableStateOf("") }
            var keySecret by remember { mutableStateOf("") }
            Card(shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("${g.providerName} (${g.providerCode})", fontWeight = FontWeight.Bold)
                        Switch(checked = g.isActive, onCheckedChange = { viewModel.admin.updatePaymentGateway(g.providerCode, AdminUpdateProviderRequest(isActive = it)) })
                    }
                    Text("Methods: ${g.supportedMethods.joinToString()} • Sandbox: ${g.isSandbox}", style = MaterialTheme.typography.bodySmall)
                    OutlinedTextField(value = keyId, onValueChange = { keyId = it }, label = { Text("New Key ID (optional)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = keySecret, onValueChange = { keySecret = it }, label = { Text("New Key Secret (optional)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Button(
                        onClick = {
                            viewModel.admin.updatePaymentGateway(
                                g.providerCode,
                                AdminUpdateProviderRequest(keyId = keyId.ifBlank { null }, keySecret = keySecret.ifBlank { null })
                            )
                            keyId = ""
                            keySecret = ""
                        },
                        modifier = Modifier.fillMaxWidth().height(48.dp)
                    ) { Text("Update Gateway Credentials") }
                }
            }
        }
    }
}

@Composable
private fun CommissionsTab(uiState: AbspayUiState, viewModel: AbspayViewModel) {
    val rules = uiState.adminPanel.commissions
    val preview = uiState.adminPanel.commissionPreview
    var role by remember { mutableStateOf("retailer") }
    var serviceType by remember { mutableStateOf("mobile_prepaid") }
    var amountStr by remember { mutableStateOf("1000") }

    var ruleName by remember { mutableStateOf("") }
    var rateStr by remember { mutableStateOf("2.0") }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Card(shape = RoundedCornerShape(16.dp)) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Live Commission Preview Calculator", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                OutlinedTextField(value = role, onValueChange = { role = it }, label = { Text("Role (retailer / distributor / sub_api_partner)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = serviceType, onValueChange = { serviceType = it }, label = { Text("Service Type") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = amountStr, onValueChange = { amountStr = it }, label = { Text("Transaction Amount (INR)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Button(
                    onClick = { viewModel.admin.calculateCommissionPreview(role, serviceType, "ALL", amountStr) },
                    modifier = Modifier.fillMaxWidth().height(48.dp).testTag("admin_commission_preview_button")
                ) {
                    Icon(Icons.Default.Calculate, contentDescription = null)
                    Spacer(Modifier.width(6.dp))
                    Text("Calculate Commission")
                }
                if (preview != null) {
                    Text(
                        text = "Commission: ₹${preview.commissionRupees} • Dist Share: ₹${preview.distributorShareRupees} • Super Share: ₹${preview.superDistributorShareRupees} • Net Debit: ₹${preview.netPayableRupees}",
                        color = AbspaySuccess,
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
        }

        Card(shape = RoundedCornerShape(16.dp)) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Add Commission Rule", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                OutlinedTextField(value = ruleName, onValueChange = { ruleName = it }, label = { Text("Rule Name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = rateStr, onValueChange = { rateStr = it }, label = { Text("Rate %") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Button(
                    onClick = {
                        viewModel.admin.createCommission(
                            AdminCreateCommissionRequest(ruleName.trim(), role.trim(), serviceType.trim(), "ALL", "percent", rateStr.toDoubleOrNull() ?: 1.0)
                        )
                        ruleName = ""
                    },
                    modifier = Modifier.fillMaxWidth().height(48.dp)
                ) { Text("Create Commission Rule") }
            }
        }

        rules.forEach { r ->
            Card(shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                Row(modifier = Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(r.ruleName, fontWeight = FontWeight.SemiBold)
                        Text("${r.targetRole} • ${r.serviceType} (${r.operatorCode}) • Rate: ${r.rateValue} (${r.commissionMode})", style = MaterialTheme.typography.bodySmall)
                    }
                    AdminStatusBadge(if (r.isActive) "active" else "inactive")
                }
            }
        }
    }
}

@Composable
private fun RbacAndDbTab(uiState: AbspayUiState, viewModel: AbspayViewModel) {
    val db = uiState.adminPanel.dbStatus
    val roles = uiState.adminPanel.roles
    val logs = uiState.adminPanel.auditLogs

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Card(shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("PostgreSQL Database Monitoring (Read-Only)", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                if (db == null) {
                    Text("Loading database telemetry...", style = MaterialTheme.typography.bodySmall)
                } else {
                    AdminStatusBadge(db.connectionStatus)
                    Text("Health: ${db.healthStatus} • Storage: ${db.storageUsedFormatted}", style = MaterialTheme.typography.bodySmall)
                    Text("Users: ${db.totalRegisteredUsers} • Transactions: ${db.totalTransactions}", style = MaterialTheme.typography.bodySmall)
                    Text(db.version, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }

        Text("RBAC Roles Matrix (${roles.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        roles.forEach { r ->
            Card(shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(12.dp)) {
                    Text("${r.displayName} (${r.role})", fontWeight = FontWeight.Bold)
                    Text(
                        r.permissions.filterValues { it }.keys.joinToString(", ").ifBlank { "Standard access" },
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }

        Text("Immutable Audit Logs (${logs.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        logs.take(15).forEach { l ->
            Card(shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                Row(modifier = Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(l.action, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodySmall)
                        Text("${l.actorRole ?: "-"} • ${l.resourceType} • ${l.ipAddress ?: ""}", style = MaterialTheme.typography.labelSmall)
                    }
                    AdminStatusBadge(l.severity)
                }
            }
        }
    }
}
