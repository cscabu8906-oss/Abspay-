package com.example.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PictureAsPdf
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.TableChart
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
    onLoadTransactions: (serviceCategory: String?, status: String?, transactionId: String?, mobileNumber: String?, operator: String?, preset: String?) -> Unit,
    onExportTransactions: (android.content.Context, format: String, serviceCategory: String?, status: String?, transactionId: String?, mobileNumber: String?, preset: String?) -> Unit,
    onDownloadReceipt: (android.content.Context, String) -> Unit
) {
    val context = LocalContext.current
    var selectedCategory by remember { mutableStateOf<String?>(null) }
    var selectedStatus by remember { mutableStateOf<String?>(null) }
    var selectedPreset by remember { mutableStateOf<String?>(null) }
    var searchTxnId by remember { mutableStateOf("") }
    var searchMobile by remember { mutableStateOf("") }

    LaunchedEffect(selectedCategory, selectedStatus, selectedPreset) {
        onLoadTransactions(selectedCategory, selectedStatus, searchTxnId, searchMobile, null, selectedPreset)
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
                text = "Recharge & Bill Reports",
                style = MaterialTheme.typography.headlineMedium
            )
            IconButton(
                onClick = { onLoadTransactions(selectedCategory, selectedStatus, searchTxnId, searchMobile, null, selectedPreset) },
                modifier = Modifier
                    .minimumInteractiveComponentSize()
                    .testTag("refresh_txns_button")
            ) {
                Icon(Icons.Default.Refresh, contentDescription = "Refresh Transactions")
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        // Service Category Tabs
        @OptIn(ExperimentalLayoutApi::class)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf(
                null to "All",
                "mobile_recharge" to "Mobile",
                "dth_recharge" to "DTH",
                "electricity" to "Electricity",
                "gas" to "Gas",
                "water" to "Water",
                "other_bills" to "Other Bills"
            ).forEach { (code, label) ->
                FilterChip(
                    selected = selectedCategory == code,
                    onClick = { selectedCategory = code },
                    label = { Text(label) },
                    modifier = Modifier.testTag("txn_filter_${code ?: "all"}")
                )
            }
        }

        // Date Preset & Status Chips
        @OptIn(ExperimentalLayoutApi::class)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf(null to "Any Date", "today" to "Today", "yesterday" to "Yesterday", "7d" to "7d", "30d" to "30d").forEach { (p, label) ->
                FilterChip(selected = selectedPreset == p, onClick = { selectedPreset = p }, label = { Text(label) })
            }
            listOf(null to "All Status", "success" to "Success", "pending" to "Pending", "failed" to "Failed").forEach { (st, label) ->
                FilterChip(selected = selectedStatus == st, onClick = { selectedStatus = st }, label = { Text(label) })
            }
        }

        Spacer(modifier = Modifier.height(6.dp))

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = searchTxnId,
                onValueChange = { searchTxnId = it },
                label = { Text("Txn Ref ID") },
                singleLine = true,
                modifier = Modifier.weight(1f)
            )
            OutlinedTextField(
                value = searchMobile,
                onValueChange = { searchMobile = it },
                label = { Text("Mobile / Consumer") },
                singleLine = true,
                modifier = Modifier.weight(1f)
            )
            IconButton(
                onClick = { onLoadTransactions(selectedCategory, selectedStatus, searchTxnId, searchMobile, null, selectedPreset) },
                modifier = Modifier.minimumInteractiveComponentSize().testTag("search_txns_button")
            ) {
                Icon(Icons.Default.Search, contentDescription = "Filter Transactions")
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedButton(
                onClick = { onExportTransactions(context, "csv", selectedCategory, selectedStatus, searchTxnId, searchMobile, selectedPreset) },
                enabled = !uiState.isBusy,
                modifier = Modifier.weight(1f).testTag("txns_export_csv_button")
            ) {
                Icon(Icons.Default.TableChart, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text("CSV Report")
            }
            Button(
                onClick = { onExportTransactions(context, "pdf", selectedCategory, selectedStatus, searchTxnId, searchMobile, selectedPreset) },
                enabled = !uiState.isBusy,
                modifier = Modifier.weight(1f).testTag("txns_export_pdf_button")
            ) {
                Icon(Icons.Default.PictureAsPdf, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text("PDF Report")
            }
        }

        Spacer(modifier = Modifier.height(10.dp))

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
