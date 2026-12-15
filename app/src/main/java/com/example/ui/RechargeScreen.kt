package com.example.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.ui.theme.AbspaySuccess
import java.util.Locale

@Composable
fun RechargeScreen(
    uiState: AbspayUiState,
    initialServiceCode: String,
    onSubmitRecharge: (serviceType: String, operatorCode: String, subscriberNumber: String, amount: String) -> Unit,
    onFetchBill: (category: String, billerId: String, consumerNumber: String) -> Unit,
    onPayBill: (category: String, billerId: String, consumerNumber: String, amount: String) -> Unit
) {
    val availableServices = uiState.enabledServices

    var selectedServiceCode by remember(initialServiceCode, availableServices) {
        val preferred = if (initialServiceCode.isNotBlank() && availableServices.any { it.serviceCode == initialServiceCode }) {
            initialServiceCode
        } else {
            availableServices.firstOrNull()?.serviceCode ?: ""
        }
        mutableStateOf(preferred)
    }

    val selectedService = availableServices.firstOrNull { it.serviceCode == selectedServiceCode }
        ?: availableServices.firstOrNull()

    var operatorCode by remember(selectedService?.serviceCode) {
        mutableStateOf(selectedService?.operators?.firstOrNull()?.operatorCode ?: "")
    }
    var subscriberOrConsumer by remember { mutableStateOf("") }
    var billerId by remember(selectedService?.serviceCode) {
        mutableStateOf(selectedService?.operators?.firstOrNull()?.operatorCode ?: "")
    }
    var amountStr by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text(
            text = stringResource(id = R.string.quick_services),
            style = MaterialTheme.typography.headlineMedium
        )

        if (!uiState.bannerError.isNullOrBlank()) {
            Surface(color = MaterialTheme.colorScheme.error.copy(alpha = 0.12f), shape = RoundedCornerShape(12.dp)) {
                Text(uiState.bannerError, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(12.dp))
            }
        }
        if (!uiState.bannerSuccess.isNullOrBlank()) {
            Surface(color = AbspaySuccess.copy(alpha = 0.12f), shape = RoundedCornerShape(12.dp)) {
                Text(uiState.bannerSuccess, color = AbspaySuccess, modifier = Modifier.padding(12.dp))
            }
        }

        if (selectedService == null) {
            Card(
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
            ) {
                Text(
                    text = "No services are currently enabled by Master Admin with an active provider for your retailer account.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(20.dp)
                )
            }
            return@Column
        }

        // Dynamic Admin-Enabled Service Category Chips
        @OptIn(ExperimentalLayoutApi::class)
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            availableServices.forEach { svc ->
                FilterChip(
                    selected = selectedService.serviceCode == svc.serviceCode,
                    onClick = { selectedServiceCode = svc.serviceCode },
                    label = { Text(svc.displayName) },
                    modifier = Modifier.testTag("category_chip_${svc.serviceCode}")
                )
            }
        }

        Card(
            shape = RoundedCornerShape(20.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(
                modifier = Modifier.padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                val minInr = String.format(Locale.US, "%.0f", selectedService.minAmountPaise / 100.0)
                val maxInr = String.format(Locale.US, "%.0f", selectedService.maxAmountPaise / 100.0)
                Text(
                    text = "${selectedService.displayName} • Limits: ₹$minInr – ₹$maxInr",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.primary
                )

                val isRechargeCategory = selectedService.serviceCode in listOf("mobile_prepaid", "mobile_postpaid", "dth")

                if (isRechargeCategory) {
                    if (selectedService.operators.isNotEmpty()) {
                        Text("Select Active Operator", style = MaterialTheme.typography.labelLarge)
                        @OptIn(ExperimentalLayoutApi::class)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            selectedService.operators.forEach { op ->
                                FilterChip(
                                    selected = operatorCode == op.operatorCode,
                                    onClick = { operatorCode = op.operatorCode },
                                    label = { Text(op.operatorName) },
                                    modifier = Modifier.testTag("operator_chip_${op.operatorCode}")
                                )
                            }
                        }
                    }

                    OutlinedTextField(
                        value = subscriberOrConsumer,
                        onValueChange = { subscriberOrConsumer = it },
                        label = {
                            Text(if (selectedService.serviceCode == "dth") "DTH Subscriber ID" else "10-digit Mobile Number")
                        },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("recharge_number_input")
                    )

                    OutlinedTextField(
                        value = amountStr,
                        onValueChange = { amountStr = it },
                        label = { Text("Amount (INR)") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("recharge_amount_input")
                    )

                    Button(
                        onClick = {
                            val svcType = when (selectedService.serviceCode) {
                                "dth" -> "dth"
                                "mobile_postpaid" -> "postpaid"
                                else -> "prepaid"
                            }
                            onSubmitRecharge(svcType, operatorCode, subscriberOrConsumer, amountStr)
                        },
                        enabled = !uiState.isBusy && operatorCode.isNotBlank(),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(52.dp)
                            .testTag("submit_recharge_button")
                    ) {
                        Icon(Icons.Default.Bolt, contentDescription = null)
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(stringResource(id = R.string.proceed_pay))
                    }
                } else {
                    // BBPS Bill Payments (Electricity, Gas, Water, Broadband, Landline, FASTag, Insurance, Loan)
                    if (selectedService.operators.isNotEmpty()) {
                        Text("Available Billers", style = MaterialTheme.typography.labelLarge)
                        @OptIn(ExperimentalLayoutApi::class)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            selectedService.operators.forEach { op ->
                                FilterChip(
                                    selected = billerId == op.operatorCode,
                                    onClick = { billerId = op.operatorCode },
                                    label = { Text(op.operatorName) },
                                    modifier = Modifier.testTag("biller_chip_${op.operatorCode}")
                                )
                            }
                        }
                    }

                    OutlinedTextField(
                        value = billerId,
                        onValueChange = { billerId = it },
                        label = { Text("Biller ID (e.g. WBSEDCL001)") },
                        singleLine = true,
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("bbps_biller_input")
                    )
                    OutlinedTextField(
                        value = subscriberOrConsumer,
                        onValueChange = { subscriberOrConsumer = it },
                        label = { Text("Consumer Number / Account / Vehicle No.") },
                        singleLine = true,
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("bbps_consumer_input")
                    )
                    OutlinedTextField(
                        value = amountStr,
                        onValueChange = { amountStr = it },
                        label = { Text("Bill Amount (INR)") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("bbps_amount_input")
                    )

                    if (!uiState.fetchedBillInfo.isNullOrBlank()) {
                        Surface(
                            color = MaterialTheme.colorScheme.primaryContainer,
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Text(
                                text = uiState.fetchedBillInfo,
                                style = MaterialTheme.typography.bodyMedium,
                                modifier = Modifier.padding(10.dp)
                            )
                        }
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        if (selectedService.billFetchSupported) {
                            OutlinedButton(
                                onClick = { onFetchBill(selectedService.serviceCode, billerId, subscriberOrConsumer) },
                                enabled = !uiState.isBusy,
                                modifier = Modifier
                                    .weight(1f)
                                    .height(50.dp)
                                    .testTag("fetch_bill_button")
                            ) {
                                Text(stringResource(id = R.string.fetch_bill))
                            }
                        }
                        Button(
                            onClick = { onPayBill(selectedService.serviceCode, billerId, subscriberOrConsumer, amountStr) },
                            enabled = !uiState.isBusy,
                            modifier = Modifier
                                .weight(1f)
                                .height(50.dp)
                                .testTag("pay_bill_button")
                        ) {
                            Text(stringResource(id = R.string.proceed_pay))
                        }
                    }
                }
            }
        }
    }
}
