package com.example.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.filled.ArrowDownward
import androidx.compose.material.icons.filled.ArrowUpward
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.ui.theme.*
import java.util.Locale

@Composable
fun WalletScreen(
    uiState: AbspayUiState,
    onRefreshWallet: () -> Unit,
    onInitiateTopup: (String) -> Unit
) {
    var topupAmount by remember { mutableStateOf("") }

    LaunchedEffect(Unit) {
        onRefreshWallet()
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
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
                    val rupees = String.format(Locale.US, "%.2f", uiState.walletBalancePaise / 100.0)
                    Text(
                        text = "₹$rupees",
                        style = MaterialTheme.typography.displaySmall,
                        color = Color.White,
                        fontWeight = FontWeight.Bold
                    )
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

        item {
            Text("Wallet Ledger (PostgreSQL Audit Trail)", style = MaterialTheme.typography.titleMedium)
        }

        if (uiState.walletLedger.isEmpty()) {
            item {
                Card(
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                ) {
                    Text(
                        text = "No wallet ledger entries recorded yet.",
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
                            Column {
                                Text(entry.narration, style = MaterialTheme.typography.bodyLarge)
                                Text(
                                    text = "Bal after: ₹${String.format(Locale.US, "%.2f", entry.balanceAfterPaise / 100.0)}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                        Text(
                            text = "${if (isCredit) "+" else "-"}₹${String.format(Locale.US, "%.2f", entry.amountPaise / 100.0)}",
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
