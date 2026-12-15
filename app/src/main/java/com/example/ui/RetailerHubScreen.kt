package com.example.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountBalance
import androidx.compose.material.icons.filled.Percent
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.ui.theme.AbspayError
import com.example.ui.theme.AbspaySuccess
import com.example.ui.theme.AbspayWarning
import java.util.Locale

private fun fmtInr(paise: Long): String = String.format(Locale.US, "%.2f", paise / 100.0)

@Composable
fun RetailerHubScreen(
    uiState: AbspayUiState,
    onLoadRetailer: () -> Unit,
    onUpdateShopDetails: (shopName: String, city: String, state: String, pincode: String) -> Unit,
    onRequestSettlement: (amount: String, account: String, ifsc: String) -> Unit,
    onOpenLogin: () -> Unit
) {
    val isSignedIn = uiState.sessionState == AuthSessionState.Authenticated
    LaunchedEffect(isSignedIn, uiState.profile?.role) {
        if (isSignedIn) onLoadRetailer()
    }

    val retailer = uiState.retailerOverview?.retailerProfile
    var shopName by remember(retailer?.shopName) { mutableStateOf(retailer?.shopName ?: "") }
    var city by remember(retailer?.city) { mutableStateOf(retailer?.city ?: "") }
    var stateName by remember(retailer?.state) { mutableStateOf(retailer?.state ?: "") }
    var pincode by remember(retailer?.pincode) { mutableStateOf(retailer?.pincode ?: "") }

    var settleAmt by remember { mutableStateOf("") }
    var settleAcct by remember { mutableStateOf("") }
    var settleIfsc by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text(
            text = stringResource(id = R.string.retailer_hub_title),
            style = MaterialTheme.typography.headlineMedium
        )

        if (!uiState.bannerError.isNullOrBlank()) {
            Surface(
                color = MaterialTheme.colorScheme.error.copy(alpha = 0.12f),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(uiState.bannerError, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(12.dp))
            }
        }
        if (!uiState.bannerSuccess.isNullOrBlank()) {
            Surface(
                color = AbspaySuccess.copy(alpha = 0.12f),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(uiState.bannerSuccess, color = AbspaySuccess, modifier = Modifier.padding(12.dp))
            }
        }

        if (!isSignedIn) {
            Card(shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.Storefront, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Retailer Sign In Required", style = MaterialTheme.typography.titleMedium)
                    }
                    Text(
                        text = "Sign in or register your retail shop to view your outlet KYC status, commission slabs, POS volume, and bank settlements.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Button(
                        onClick = onOpenLogin,
                        modifier = Modifier.fillMaxWidth().height(50.dp).testTag("retailer_hub_signin_btn")
                    ) {
                        Text(stringResource(id = R.string.btn_signin_signup))
                    }
                }
            }
            return@Column
        }

        // Outlet Status Header Card
        Card(shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                        Icon(Icons.Default.Storefront, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                        Spacer(modifier = Modifier.width(10.dp))
                        Column {
                            Text(
                                text = retailer?.shopName?.ifBlank { "Retail Outlet" } ?: "Retail Outlet",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                text = "Tier: ${(retailer?.commissionTier ?: "standard").uppercase()} • KYC: ${(uiState.profile?.kycStatus ?: "pending").uppercase()}",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                    val statusText = (retailer?.status ?: "pending").uppercase()
                    val statusColor = when (statusText) {
                        "ACTIVE" -> AbspaySuccess
                        "SUSPENDED" -> AbspayError
                        else -> AbspayWarning
                    }
                    Surface(color = statusColor.copy(alpha = 0.14f), shape = RoundedCornerShape(999.dp)) {
                        Text(
                            text = statusText,
                            style = MaterialTheme.typography.labelSmall,
                            color = statusColor,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                        )
                    }
                }
            }
        }

        // Commission Summary System (Today / Month / Lifetime + Payouts)
        uiState.commissionSummary?.let { comm ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Card(modifier = Modifier.weight(1f), shape = RoundedCornerShape(14.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Text("Today Comm", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text("₹${fmtInr(comm.summary.todayCommissionPaise)}", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, color = AbspaySuccess)
                    }
                }
                Card(modifier = Modifier.weight(1f), shape = RoundedCornerShape(14.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Text("Month Comm", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text("₹${fmtInr(comm.summary.monthCommissionPaise)}", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, color = AbspaySuccess)
                    }
                }
                Card(modifier = Modifier.weight(1f), shape = RoundedCornerShape(14.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Text("Lifetime", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text("₹${fmtInr(comm.summary.lifetimeCommissionPaise)}", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                    }
                }
            }
        }

        // POS Metrics Row
        uiState.retailerOverview?.let { overview ->
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Card(
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                ) {
                    Column(modifier = Modifier.padding(14.dp)) {
                        Text("POS Volume", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = "₹${fmtInr(overview.stats.totalVolumePaise)}",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
                Card(
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                ) {
                    Column(modifier = Modifier.padding(14.dp)) {
                        Text("Commission Earned", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = "₹${fmtInr(overview.stats.totalCommissionPaise)}",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            color = AbspaySuccess
                        )
                    }
                }
            }

            // Active Retailer Commission Slabs & User Overrides
            Card(shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.Percent, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Retailer Commission Slabs", style = MaterialTheme.typography.titleMedium)
                    }
                    uiState.commissionSummary?.userOverrides?.forEach { ov ->
                        HorizontalDivider()
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("Custom Override: ${ov.serviceType.uppercase()} • ${ov.operatorCode}", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                            val suffix = if (ov.commissionMode == "percent") "%" else " ₹"
                            Text("+${ov.rateValue}$suffix", color = AbspaySuccess, fontWeight = FontWeight.Bold)
                        }
                    }
                    if (overview.commissionRates.isEmpty()) {
                        Text(
                            text = "Commission rates configured by ABSPAY Admin will appear here.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    } else {
                        overview.commissionRates.forEach { rule ->
                            HorizontalDivider()
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(rule.ruleName, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
                                    Text(
                                        text = "${rule.serviceType.replace('_', ' ').uppercase()} • ${rule.operatorCode}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                val rateSuffix = if (rule.commissionMode == "percent") "%" else " ₹"
                                Text(
                                    text = "+${rule.rateValue}$rateSuffix",
                                    style = MaterialTheme.typography.titleMedium,
                                    color = AbspaySuccess,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                }
            }
        }

        // Commission Payout History (Verified Success Only)
        uiState.commissionSummary?.history?.takeIf { it.isNotEmpty() }?.let { payouts ->
            Card(shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Verified Commission History", style = MaterialTheme.typography.titleMedium)
                    payouts.take(8).forEach { p ->
                        HorizontalDivider()
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text("${p.serviceType.uppercase()} • ${p.operatorCode}", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                                Text("Txn: ${p.txnReferenceId} (₹${fmtInr(p.txnAmountPaise)})", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            Text("+₹${fmtInr(p.commissionPaise)}", style = MaterialTheme.typography.titleSmall, color = AbspaySuccess, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }

        // Update Outlet / Shop Details
        Card(shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.VerifiedUser, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Outlet & KYC Address", style = MaterialTheme.typography.titleMedium)
                }
                OutlinedTextField(
                    value = shopName,
                    onValueChange = { shopName = it },
                    label = { Text(stringResource(id = R.string.label_shop_name)) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().testTag("retailer_shop_name_input")
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = city,
                        onValueChange = { city = it },
                        label = { Text("City") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedTextField(
                        value = stateName,
                        onValueChange = { stateName = it },
                        label = { Text("State") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                }
                OutlinedTextField(
                    value = pincode,
                    onValueChange = { if (it.length <= 6) pincode = it },
                    label = { Text("Pincode") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Button(
                    onClick = { onUpdateShopDetails(shopName, city, stateName, pincode) },
                    enabled = !uiState.isBusy,
                    modifier = Modifier.fillMaxWidth().height(48.dp).testTag("save_retailer_shop_btn")
                ) {
                    Text("Save Outlet Details")
                }
            }
        }

        // Bank Settlement (IMPS / NEFT)
        Card(shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.AccountBalance, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Bank Settlement (IMPS / NEFT)", style = MaterialTheme.typography.titleMedium)
                }
                OutlinedTextField(
                    value = settleAmt,
                    onValueChange = { settleAmt = it },
                    label = { Text("Amount in INR (min ₹500)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().testTag("settle_amount_input")
                )
                OutlinedTextField(
                    value = settleAcct,
                    onValueChange = { settleAcct = it },
                    label = { Text("Bank Account (Masked e.g. XXXX1234)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = settleIfsc,
                    onValueChange = { settleIfsc = it },
                    label = { Text("IFSC Code") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Button(
                    onClick = { onRequestSettlement(settleAmt, settleAcct, settleIfsc) },
                    enabled = !uiState.isBusy,
                    modifier = Modifier.fillMaxWidth().height(48.dp).testTag("submit_settlement_btn")
                ) {
                    Text("Submit Settlement Request")
                }

                uiState.retailerOverview?.settlements?.take(5)?.forEach { s ->
                    HorizontalDivider()
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column {
                            Text("₹${fmtInr(s.amountPaise)} -> ${s.bankAccountMasked}", style = MaterialTheme.typography.bodyMedium)
                            Text("${s.ifscCode} • ${s.utrNumber ?: "Pending UTR"}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Text(s.status.uppercase(), style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}
