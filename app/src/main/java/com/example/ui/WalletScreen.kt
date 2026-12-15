package com.example.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.ui.theme.*
import java.util.Locale

private fun fmtPaise(paise: Long): String = String.format(Locale.US, "%.2f", paise / 100.0)

@Composable
fun WalletScreen(
    uiState: AbspayUiState,
    onRefreshWallet: (preset: String?, from: String?, to: String?, ledgerCategory: String?, status: String?, search: String?) -> Unit,
    onExportWallet: (android.content.Context, format: String, preset: String?, ledgerCategory: String?, search: String?) -> Unit,
    onInitiateTopup: (String) -> Unit
) {
    val context = LocalContext.current
    var topupAmount by remember { mutableStateOf("") }
    var datePreset by remember { mutableStateOf<String?>(null) }
    var ledgerCategory by remember { mutableStateOf<String?>(null) }
    var searchText by remember { mutableStateOf("") }

    LaunchedEffect(datePreset, ledgerCategory) {
        onRefreshWallet(datePreset, null, null, ledgerCategory, null, searchText)
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Available Balance Card
        item {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(
                        Brush.linearGradient(listOf(AbspayNavy, AbspayRoyal, AbspayElectric)),
                        shape = RoundedCornerShape(22.dp)
                    )
                    .padding(22.dp)
            ) {
                Column {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.AccountBalanceWallet, contentDescription = null, tint = Color(0xFFBAE6FD))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = stringResource(id = R.string.wallet_balance),
                            style = MaterialTheme.typography.titleMedium,
                            color = Color(0xFFBAE6FD)
                        )
                    }
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        text = "₹${fmtPaise(uiState.walletBalancePaise)}",
                        style = MaterialTheme.typography.displaySmall,
                        color = Color.White,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }

        // Complete Wallet Summary
        uiState.walletSummary?.let { summary ->
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        WalletSummaryChip("Total Credit", "₹${fmtPaise(summary.totalCreditPaise)}", AbspaySuccess, Modifier.weight(1f))
                        WalletSummaryChip("Total Debit", "₹${fmtPaise(summary.totalDebitPaise)}", AbspayError, Modifier.weight(1f))
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        WalletSummaryChip("Commission", "₹${fmtPaise(summary.totalCommissionPaise)}", AbspaySuccess, Modifier.weight(1f))
                        WalletSummaryChip("Refunds", "₹${fmtPaise(summary.totalRefundPaise)}", AbspayWarning, Modifier.weight(1f))
                        WalletSummaryChip("Pending (${summary.pendingTransactionsCount})", "₹${fmtPaise(summary.pendingAmountPaise)}", MaterialTheme.colorScheme.primary, Modifier.weight(1f))
                    }
                }
            }
        }

        if (!uiState.bannerError.isNullOrBlank()) {
            item {
                Surface(color = MaterialTheme.colorScheme.error.copy(alpha = 0.12f), shape = RoundedCornerShape(12.dp)) {
                    Text(uiState.bannerError, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(12.dp))
                }
            }
        }
        if (!uiState.bannerSuccess.isNullOrBlank()) {
            item {
                Surface(color = AbspaySuccess.copy(alpha = 0.12f), shape = RoundedCornerShape(12.dp)) {
                    Text(uiState.bannerSuccess, color = AbspaySuccess, modifier = Modifier.padding(12.dp))
                }
            }
        }

        // Wallet Top-up Card
        item {
            Card(
                shape = RoundedCornerShape(18.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
            ) {
                Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        text = "${stringResource(id = R.string.add_money)} (UPI / Payment Gateway)",
                        style = MaterialTheme.typography.titleMedium
                    )
                    OutlinedTextField(
                        value = topupAmount,
                        onValueChange = { topupAmount = it },
                        label = { Text("Amount in INR (min ₹10)") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("wallet_topup_input")
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("200", "500", "1000", "2000").forEach { preset ->
                            AssistChip(
                                onClick = { topupAmount = preset },
                                label = { Text("₹$preset") }
                            )
                        }
                    }
                    Button(
                        onClick = { onInitiateTopup(topupAmount) },
                        enabled = !uiState.isBusy,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(50.dp)
                            .testTag("wallet_add_money_button")
                    ) {
                        Text(stringResource(id = R.string.add_money))
                    }
                    if (uiState.pendingGatewayOrder != null) {
                        Surface(
                            color = MaterialTheme.colorScheme.primaryContainer,
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Text(
                                text = "Gateway Order Ready: ${uiState.pendingGatewayOrder.gatewayOrderId} (${uiState.pendingGatewayOrder.gatewayCode})",
                                style = MaterialTheme.typography.bodyMedium,
                                modifier = Modifier.padding(10.dp)
                            )
                        }
                    }
                }
            }
        }

        // Wallet Ledger Filters + Reports Export (CSV / PDF)
        item {
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Wallet Ledger & Reports", style = MaterialTheme.typography.titleMedium)

                    @OptIn(ExperimentalLayoutApi::class)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf(
                            null to "All Dates",
                            "today" to "Today",
                            "yesterday" to "Yesterday",
                            "7d" to "7 Days",
                            "30d" to "30 Days"
                        ).forEach { (code, label) ->
                            FilterChip(
                                selected = datePreset == code,
                                onClick = { datePreset = code },
                                label = { Text(label) },
                                modifier = Modifier.testTag("wallet_date_${code ?: "all"}")
                            )
                        }
                    }

                    @OptIn(ExperimentalLayoutApi::class)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf(
                            null to "All Types",
                            "wallet_deposit" to "Deposit",
                            "recharge_debit" to "Recharge",
                            "bill_payment_debit" to "Bill Pay",
                            "commission_credit" to "Commission",
                            "refund_credit" to "Refund",
                            "admin_adjustment" to "Adjustment",
                            "reversal" to "Reversal"
                        ).forEach { (cat, label) ->
                            FilterChip(
                                selected = ledgerCategory == cat,
                                onClick = { ledgerCategory = cat },
                                label = { Text(label) }
                            )
                        }
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        OutlinedTextField(
                            value = searchText,
                            onValueChange = { searchText = it },
                            label = { Text("Search Ref / Narration") },
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                        IconButton(
                            onClick = { onRefreshWallet(datePreset, null, null, ledgerCategory, null, searchText) },
                            modifier = Modifier.minimumInteractiveComponentSize().testTag("wallet_search_button")
                        ) {
                            Icon(Icons.Default.Search, contentDescription = "Apply Wallet Search")
                        }
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedButton(
                            onClick = { onExportWallet(context, "csv", datePreset, ledgerCategory, searchText) },
                            enabled = !uiState.isBusy,
                            modifier = Modifier.weight(1f).testTag("wallet_export_csv_button")
                        ) {
                            Icon(Icons.Default.TableChart, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Export CSV")
                        }
                        Button(
                            onClick = { onExportWallet(context, "pdf", datePreset, ledgerCategory, searchText) },
                            enabled = !uiState.isBusy,
                            modifier = Modifier.weight(1f).testTag("wallet_export_pdf_button")
                        ) {
                            Icon(Icons.Default.PictureAsPdf, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Export PDF")
                        }
                    }
                }
            }
        }

        if (uiState.walletLedger.isEmpty()) {
            item {
                Card(
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                ) {
                    Text(
                        text = "No wallet ledger entries match the current filter.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(18.dp)
                    )
                }
            }
        } else {
            items(uiState.walletLedger, key = { it.id }) { entry ->
                val isCredit = entry.entryType.equals("credit", ignoreCase = true)
                Card(
                    shape = RoundedCornerShape(14.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(14.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(
                                imageVector = if (isCredit) Icons.Default.ArrowDownward else Icons.Default.ArrowUpward,
                                contentDescription = entry.entryType,
                                tint = if (isCredit) AbspaySuccess else AbspayError
                            )
                            Spacer(modifier = Modifier.width(10.dp))
                            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(entry.narration, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
                                Text(
                                    text = "${entry.ledgerCategory.replace('_', ' ').uppercase()} • ${entry.status.uppercase()}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.primary
                                )
                                if (!entry.referenceNumber.isNullOrBlank()) {
                                    Text(
                                        text = "Ref: ${entry.referenceNumber}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                Text(
                                    text = "Open: ₹${fmtPaise(entry.balanceBeforePaise)} -> Close: ₹${fmtPaise(entry.balanceAfterPaise)}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                        Text(
                            text = "${if (isCredit) "+" else "-"}₹${fmtPaise(entry.amountPaise)}",
                            style = MaterialTheme.typography.titleMedium,
                            color = if (isCredit) AbspaySuccess else AbspayError,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun WalletSummaryChip(label: String, value: String, color: Color, modifier: Modifier = Modifier) {
    Card(
        modifier = modifier,
        shape = RoundedCornerShape(12.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Column(modifier = Modifier.padding(10.dp)) {
            Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(modifier = Modifier.height(2.dp))
            Text(value, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, color = color)
        }
    }
}
