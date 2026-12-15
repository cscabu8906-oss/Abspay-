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
fun AdminNetworkSections(
    uiState: AbspayUiState,
    viewModel: AbspayViewModel
) {
    when (uiState.adminPanel.currentSection) {
        AdminSection.USERS -> UsersManagementTab(uiState, viewModel)
        AdminSection.DISTRIBUTORS -> DistributorsTab(uiState, viewModel)
        AdminSection.SUPER_DISTRIBUTORS -> SuperDistributorsTab(uiState, viewModel)
        AdminSection.SUB_PARTNERS -> SubApiPartnersTab(uiState, viewModel)
        AdminSection.LIVE_TXNS -> LiveTransactionsTab(uiState, viewModel)
        AdminSection.WALLETS -> WalletsSettlementsTab(uiState, viewModel)
        else -> Unit
    }
}

@Composable
private fun UsersManagementTab(uiState: AbspayUiState, viewModel: AbspayViewModel) {
    val users = uiState.adminPanel.users
    var query by remember { mutableStateOf("") }
    var showCreate by remember { mutableStateOf(false) }
    var suspendTarget by remember { mutableStateOf<AdminUserDto?>(null) }
    var suspendReason by remember { mutableStateOf("") }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                label = { Text("Search name, mobile, email") },
                singleLine = true,
                modifier = Modifier.weight(1f).testTag("admin_user_search_input")
            )
            Button(
                onClick = { viewModel.admin.searchUsers(query) },
                modifier = Modifier.height(48.dp).testTag("admin_user_search_button")
            ) {
                Icon(Icons.Default.Search, contentDescription = "Search")
            }
            OutlinedButton(
                onClick = { showCreate = !showCreate },
                modifier = Modifier.height(48.dp).testTag("admin_user_add_toggle")
            ) {
                Icon(Icons.Default.Add, contentDescription = "Create User")
            }
        }

        if (showCreate) {
            var fullName by remember { mutableStateOf("") }
            var mobile by remember { mutableStateOf("") }
            var email by remember { mutableStateOf("") }
            var password by remember { mutableStateOf("") }
            var role by remember { mutableStateOf("retailer") }
            Card(shape = RoundedCornerShape(16.dp)) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Create User Account", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    OutlinedTextField(value = fullName, onValueChange = { fullName = it }, label = { Text("Full Name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = mobile, onValueChange = { mobile = it }, label = { Text("10-Digit Mobile") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("Email ID") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = password, onValueChange = { password = it }, label = { Text("Password (min 8 chars)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    @OptIn(ExperimentalLayoutApi::class)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("retailer", "distributor", "super_distributor", "support_manager", "finance_manager").forEach { r ->
                            FilterChip(selected = role == r, onClick = { role = r }, label = { Text(r) })
                        }
                    }
                    Button(
                        onClick = {
                            viewModel.admin.createUser(fullName, mobile, email, password, role)
                            showCreate = false
                        },
                        modifier = Modifier.fillMaxWidth().height(48.dp).testTag("admin_create_user_submit")
                    ) { Text("Create User") }
                }
            }
        }

        if (users.isEmpty()) {
            AdminEmptyCard("No users found for current search.")
        } else {
            users.forEach { u ->
                Card(shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(u.fullName, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                                Text("${u.mobile ?: "-"} • ${u.email ?: "-"}", style = MaterialTheme.typography.bodySmall)
                            }
                            AdminStatusBadge(if (u.isActive) "active" else "suspended")
                        }
                        Text(
                            text = "Role: ${u.role} • KYC: ${u.kycStatus} • Wallet: ${formatRupeesFromPaise(u.walletBalancePaise)} • Txns: ${u.totalTxns}",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        if (!u.suspensionReason.isNullOrBlank()) {
                            Text("Reason: ${u.suspensionReason}", color = AbspayError, style = MaterialTheme.typography.labelSmall)
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (u.isActive) {
                                OutlinedButton(
                                    onClick = {
                                        suspendTarget = u
                                        suspendReason = ""
                                    },
                                    modifier = Modifier.height(48.dp).testTag("admin_suspend_user_${u.id}")
                                ) {
                                    Text("Suspend", color = AbspayError)
                                }
                            } else {
                                Button(
                                    onClick = { viewModel.admin.setUserStatus(u.id, true, "") },
                                    modifier = Modifier.height(48.dp).testTag("admin_activate_user_${u.id}")
                                ) { Text("Activate") }
                            }
                            if (u.kycStatus != "verified") {
                                OutlinedButton(
                                    onClick = { viewModel.admin.updateUserKycAndRole(u.id, "verified", u.role) },
                                    modifier = Modifier.height(48.dp)
                                ) { Text("Verify KYC") }
                            }
                        }
                    }
                }
            }
        }
    }

    suspendTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { suspendTarget = null },
            title = { Text("Suspend ${target.fullName}") },
            text = {
                OutlinedTextField(
                    value = suspendReason,
                    onValueChange = { suspendReason = it },
                    label = { Text("Mandatory Suspension Reason") },
                    minLines = 2,
                    modifier = Modifier.fillMaxWidth().testTag("admin_suspend_reason_input")
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.admin.setUserStatus(target.id, false, suspendReason)
                        suspendTarget = null
                    },
                    modifier = Modifier.testTag("admin_confirm_suspend_button")
                ) { Text("Confirm Suspend") }
            },
            dismissButton = {
                TextButton(onClick = { suspendTarget = null }) { Text("Cancel") }
            }
        )
    }
}

@Composable
private fun DistributorsTab(uiState: AbspayUiState, viewModel: AbspayViewModel) {
    val list = uiState.adminPanel.distributors
    var showForm by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Button(
            onClick = { showForm = !showForm },
            modifier = Modifier.fillMaxWidth().height(48.dp).testTag("admin_toggle_create_dist")
        ) {
            Icon(Icons.Default.Add, contentDescription = null)
            Spacer(Modifier.width(6.dp))
            Text(if (showForm) "Hide Form" else "Create Distributor")
        }

        if (showForm) {
            var fullName by remember { mutableStateOf("") }
            var bizName by remember { mutableStateOf("") }
            var mobile by remember { mutableStateOf("") }
            var email by remember { mutableStateOf("") }
            var password by remember { mutableStateOf("") }
            var territory by remember { mutableStateOf("") }
            var sharePct by remember { mutableStateOf("0.25") }
            Card(shape = RoundedCornerShape(16.dp)) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = fullName, onValueChange = { fullName = it }, label = { Text("Owner Full Name") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = bizName, onValueChange = { bizName = it }, label = { Text("Business Name") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = mobile, onValueChange = { mobile = it }, label = { Text("Mobile") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("Email") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = password, onValueChange = { password = it }, label = { Text("Password") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = territory, onValueChange = { territory = it }, label = { Text("Territory / District") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = sharePct, onValueChange = { sharePct = it }, label = { Text("Commission Share %") }, modifier = Modifier.fillMaxWidth())
                    Button(
                        onClick = {
                            viewModel.admin.createDistributor(
                                AdminCreateDistributorRequest(
                                    fullName = fullName.trim(),
                                    businessName = bizName.trim(),
                                    mobile = mobile.filter { it.isDigit() }.takeLast(10),
                                    email = email.trim(),
                                    password = password,
                                    territory = territory.trim(),
                                    commissionSharePercent = sharePct.toDoubleOrNull() ?: 0.25
                                )
                            )
                            showForm = false
                        },
                        modifier = Modifier.fillMaxWidth().height(48.dp).testTag("admin_submit_create_dist")
                    ) { Text("Provision Distributor") }
                }
            }
        }

        if (list.isEmpty()) {
            AdminEmptyCard("No Distributors registered on Hostinger VPS yet.")
        } else {
            list.forEach { d ->
                Card(shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(d.businessName, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                            AdminStatusBadge(d.status)
                        }
                        Text("${d.fullName} • ${d.territory} • Retailers: ${d.retailerCount}/${d.maxRetailers}", style = MaterialTheme.typography.bodySmall)
                        Text("Wallet: ${formatRupeesFromPaise(d.walletBalancePaise)} • Share: ${d.commissionSharePercent}%", style = MaterialTheme.typography.bodySmall)
                        val next = if (d.status == "active") "suspended" else "active"
                        OutlinedButton(
                            onClick = { viewModel.admin.toggleDistributorStatus(d.id, next) },
                            modifier = Modifier.height(48.dp)
                        ) { Text(if (d.status == "active") "Suspend" else "Activate") }
                    }
                }
            }
        }
    }
}

@Composable
private fun SuperDistributorsTab(uiState: AbspayUiState, viewModel: AbspayViewModel) {
    val list = uiState.adminPanel.superDistributors
    var showForm by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Button(
            onClick = { showForm = !showForm },
            modifier = Modifier.fillMaxWidth().height(48.dp).testTag("admin_toggle_create_super_dist")
        ) {
            Icon(Icons.Default.Add, contentDescription = null)
            Spacer(Modifier.width(6.dp))
            Text(if (showForm) "Hide Form" else "Create Super Distributor")
        }

        if (showForm) {
            var fullName by remember { mutableStateOf("") }
            var bizName by remember { mutableStateOf("") }
            var mobile by remember { mutableStateOf("") }
            var email by remember { mutableStateOf("") }
            var password by remember { mutableStateOf("") }
            var region by remember { mutableStateOf("East India") }
            Card(shape = RoundedCornerShape(16.dp)) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = fullName, onValueChange = { fullName = it }, label = { Text("Owner Name") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = bizName, onValueChange = { bizName = it }, label = { Text("Agency Name") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = mobile, onValueChange = { mobile = it }, label = { Text("Mobile") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("Email") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = password, onValueChange = { password = it }, label = { Text("Password") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = region, onValueChange = { region = it }, label = { Text("Region / State") }, modifier = Modifier.fillMaxWidth())
                    Button(
                        onClick = {
                            viewModel.admin.createSuperDistributor(
                                AdminCreateSuperDistRequest(
                                    fullName = fullName.trim(),
                                    businessName = bizName.trim(),
                                    mobile = mobile.filter { it.isDigit() }.takeLast(10),
                                    email = email.trim(),
                                    password = password,
                                    region = region.trim()
                                )
                            )
                            showForm = false
                        },
                        modifier = Modifier.fillMaxWidth().height(48.dp).testTag("admin_submit_create_super_dist")
                    ) { Text("Create Super Distributor") }
                }
            }
        }

        if (list.isEmpty()) {
            AdminEmptyCard("No Super Distributors onboarded yet.")
        } else {
            list.forEach { s ->
                Card(shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(s.businessName, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                            AdminStatusBadge(s.status)
                        }
                        Text("${s.fullName} • ${s.region} • Distributors: ${s.distributorCount}/${s.maxDistributors}", style = MaterialTheme.typography.bodySmall)
                        Text("Wallet: ${formatRupeesFromPaise(s.walletBalancePaise)} • Own Vol: ${formatRupeesFromPaise(s.ownVolumePaise)}", style = MaterialTheme.typography.bodySmall)
                        val next = if (s.status == "active") "suspended" else "active"
                        OutlinedButton(
                            onClick = { viewModel.admin.toggleSuperDistributorStatus(s.id, next, "Admin status toggle") },
                            modifier = Modifier.height(48.dp)
                        ) { Text(if (s.status == "active") "Suspend" else "Activate") }
                    }
                }
            }
        }
    }
}

@Composable
private fun SubApiPartnersTab(uiState: AbspayUiState, viewModel: AbspayViewModel) {
    val partners = uiState.adminPanel.subPartners
    var showForm by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Button(
            onClick = { showForm = !showForm },
            modifier = Modifier.fillMaxWidth().height(48.dp).testTag("admin_toggle_create_sub_partner")
        ) {
            Icon(Icons.Default.Add, contentDescription = null)
            Spacer(Modifier.width(6.dp))
            Text(if (showForm) "Hide Form" else "Issue Sub API Partner Key")
        }

        if (showForm) {
            var fullName by remember { mutableStateOf("") }
            var partnerName by remember { mutableStateOf("") }
            var email by remember { mutableStateOf("") }
            var mobile by remember { mutableStateOf("") }
            var password by remember { mutableStateOf("") }
            var webhookUrl by remember { mutableStateOf("") }
            Card(shape = RoundedCornerShape(16.dp)) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = fullName, onValueChange = { fullName = it }, label = { Text("Partner Contact Name") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = partnerName, onValueChange = { partnerName = it }, label = { Text("Company / Brand Name") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("Email") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = mobile, onValueChange = { mobile = it }, label = { Text("Mobile") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = password, onValueChange = { password = it }, label = { Text("Portal Password") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = webhookUrl, onValueChange = { webhookUrl = it }, label = { Text("HTTPS Webhook URL") }, modifier = Modifier.fillMaxWidth())
                    Button(
                        onClick = {
                            viewModel.admin.createSubApiPartner(
                                AdminCreateSubPartnerRequest(
                                    fullName = fullName.trim(),
                                    partnerName = partnerName.trim(),
                                    email = email.trim(),
                                    mobile = mobile.filter { it.isDigit() }.takeLast(10),
                                    password = password,
                                    webhookUrl = webhookUrl.trim()
                                )
                            )
                            showForm = false
                        },
                        modifier = Modifier.fillMaxWidth().height(48.dp).testTag("admin_submit_create_sub_partner")
                    ) { Text("Create Partner & Generate Secret") }
                }
            }
        }

        if (partners.isEmpty()) {
            AdminEmptyCard("No Sub API Partners configured yet.")
        } else {
            partners.forEach { p ->
                Card(shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(p.partnerName, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                            AdminStatusBadge(p.status)
                        }
                        Text("Client ID: ${p.clientId ?: "-"} • Key: ${p.apiKeyPreview ?: "-"}", style = MaterialTheme.typography.bodySmall)
                        Text("Wallet: ${formatRupeesFromPaise(p.walletBalancePaise)} • API Txns: ${p.totalApiTxns} • RPM: ${p.rateLimitPerMin}", style = MaterialTheme.typography.bodySmall)
                        val cid = p.apiClientId ?: ""
                        if (cid.isNotBlank()) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(onClick = { viewModel.admin.rotateSubApiSecret(cid) }, modifier = Modifier.height(48.dp)) {
                                    Icon(Icons.Default.Key, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("Rotate")
                                }
                                OutlinedButton(onClick = { viewModel.admin.revokeSubApiClient(cid) }, modifier = Modifier.height(48.dp)) {
                                    Text("Revoke", color = AbspayError)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun LiveTransactionsTab(uiState: AbspayUiState, viewModel: AbspayViewModel) {
    val txns = uiState.adminPanel.transactions
    var search by remember { mutableStateOf("") }
    var statusFilter by remember { mutableStateOf("ALL") }
    var refundTarget by remember { mutableStateOf<AdminTransactionDto?>(null) }
    var refundReason by remember { mutableStateOf("") }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = search,
                onValueChange = { search = it },
                label = { Text("Search Ref ID / User") },
                singleLine = true,
                modifier = Modifier.weight(1f).testTag("admin_txn_search_input")
            )
            Button(
                onClick = { viewModel.admin.searchTransactions(search, statusFilter) },
                modifier = Modifier.height(48.dp).testTag("admin_txn_search_button")
            ) { Icon(Icons.Default.Search, contentDescription = "Filter") }
        }
        @OptIn(ExperimentalLayoutApi::class)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf("ALL", "success", "pending", "failed", "refunded").forEach { st ->
                FilterChip(
                    selected = statusFilter == st,
                    onClick = {
                        statusFilter = st
                        viewModel.admin.searchTransactions(search, st)
                    },
                    label = { Text(st.uppercase()) }
                )
            }
        }

        if (txns.isEmpty()) {
            AdminEmptyCard("No transactions match the selected filter.")
        } else {
            txns.forEach { t ->
                Card(shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("${t.referenceId} • ${formatRupeesFromPaise(t.amountPaise)}", fontWeight = FontWeight.Bold)
                            AdminStatusBadge(t.status)
                        }
                        Text("${t.fullName} • ${t.operatorLabel} (${t.customerNumberMasked})", style = MaterialTheme.typography.bodySmall)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (t.status == "pending") {
                                Button(onClick = { viewModel.admin.reconcileTransaction(t.id) }, modifier = Modifier.height(48.dp)) {
                                    Text("Verify Upstream")
                                }
                            }
                            if (t.status == "failed" || t.status == "pending") {
                                OutlinedButton(onClick = { refundTarget = t; refundReason = "" }, modifier = Modifier.height(48.dp)) {
                                    Text("Refund", color = AbspayError)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    refundTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { refundTarget = null },
            title = { Text("Refund ${target.referenceId}") },
            text = {
                OutlinedTextField(
                    value = refundReason,
                    onValueChange = { refundReason = it },
                    label = { Text("Mandatory Refund Audit Reason") },
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                Button(onClick = {
                    viewModel.admin.refundTransaction(target.id, refundReason)
                    refundTarget = null
                }) { Text("Process Refund") }
            },
            dismissButton = {
                TextButton(onClick = { refundTarget = null }) { Text("Cancel") }
            }
        )
    }
}

@Composable
private fun WalletsSettlementsTab(uiState: AbspayUiState, viewModel: AbspayViewModel) {
    val wallets = uiState.adminPanel.wallets
    val settlements = uiState.adminPanel.settlements
    var selectedUserId by remember { mutableStateOf("") }
    var direction by remember { mutableStateOf("credit") }
    var amountStr by remember { mutableStateOf("") }
    var reason by remember { mutableStateOf("") }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Card(shape = RoundedCornerShape(16.dp)) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Audited Wallet Adjustment", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                if (wallets.isNotEmpty() && selectedUserId.isBlank()) {
                    selectedUserId = wallets.first().id
                }
                @OptIn(ExperimentalLayoutApi::class)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    wallets.take(6).forEach { w ->
                        FilterChip(
                            selected = selectedUserId == w.id,
                            onClick = { selectedUserId = w.id },
                            label = { Text("${w.fullName} (${formatRupeesFromPaise(w.walletBalancePaise)})") }
                        )
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = direction == "credit", onClick = { direction = "credit" }, label = { Text("Credit (+)") })
                    FilterChip(selected = direction == "debit", onClick = { direction = "debit" }, label = { Text("Debit (-)") })
                }
                OutlinedTextField(value = amountStr, onValueChange = { amountStr = it }, label = { Text("Amount (INR)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = reason, onValueChange = { reason = it }, label = { Text("Mandatory Audit Reason") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Button(
                    onClick = {
                        viewModel.admin.adjustWallet(selectedUserId, direction, amountStr, reason)
                        amountStr = ""
                        reason = ""
                    },
                    enabled = selectedUserId.isNotBlank(),
                    modifier = Modifier.fillMaxWidth().height(48.dp).testTag("admin_wallet_adjust_submit")
                ) { Text("Commit Ledger Adjustment") }
            }
        }

        Text("Bank Settlement Queue (${settlements.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        if (settlements.isEmpty()) {
            AdminEmptyCard("No settlement requests queued.")
        } else {
            settlements.forEach { s ->
                var utr by remember { mutableStateOf("") }
                Card(shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("${s.fullName} • ${formatRupeesFromPaise(s.amountPaise)}", fontWeight = FontWeight.Bold)
                            AdminStatusBadge(s.status)
                        }
                        Text("${s.bankAccountMasked} • IFSC ${s.ifscCode}", style = MaterialTheme.typography.bodySmall)
                        if (s.status == "pending") {
                            OutlinedTextField(value = utr, onValueChange = { utr = it }, label = { Text("Bank UTR / Reference") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(onClick = { viewModel.admin.processSettlement(s.id, "settled", utr) }, modifier = Modifier.height(48.dp)) {
                                    Text("Approve & Settle", color = MaterialTheme.colorScheme.onPrimary)
                                }
                                OutlinedButton(onClick = { viewModel.admin.processSettlement(s.id, "rejected", "Rejected by Admin") }, modifier = Modifier.height(48.dp)) {
                                    Text("Reject", color = AbspayError)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
