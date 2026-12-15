package com.example.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.example.R

@Composable
fun TransactionsScreen(
    uiState: AbspayUiState,
    onLoadTransactions: (String?) -> Unit,
    onDownloadReceipt: (android.content.Context, String) -> Unit
) {
    val context = LocalContext.current
    var selectedType by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(selectedType) {
        onLoadTransactions(selectedType)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .padding(16.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = stringResource(id = R.string.recent_transactions),
                style = MaterialTheme.typography.headlineMedium
            )
            IconButton(
                onClick = { onLoadTransactions(selectedType) },
                modifier = Modifier
                    .minimumInteractiveComponentSize()
                    .testTag("refresh_txns_button")
            ) {
                Icon(Icons.Default.Refresh, contentDescription = "Refresh Transactions")
            }
        }

        Spacer(modifier = Modifier.height(10.dp))

        @OptIn(ExperimentalLayoutApi::class)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(
                null to "All",
                "mobile_recharge" to "Mobile",
                "dth_recharge" to "DTH",
                "bill_payment" to "Bills",
                "wallet_topup" to "Top-up"
            ).forEach { (code, label) ->
                FilterChip(
                    selected = selectedType == code,
                    onClick = { selectedType = code },
                    label = { Text(label) },
                    modifier = Modifier.testTag("txn_filter_${code ?: "all"}")
                )
            }
        }

        Spacer(modifier = Modifier.height(12.dp))

        if (uiState.allTransactions.isEmpty()) {
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = stringResource(id = R.string.no_transactions),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(20.dp)
                )
            }
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(uiState.allTransactions, key = { it.id }) { txn ->
                    TransactionRowCard(
                        txn = txn,
                        onDownloadReceipt = { id -> onDownloadReceipt(context, id) }
                    )
                }
            }
        }
    }
}
