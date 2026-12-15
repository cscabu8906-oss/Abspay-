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

@Composable
fun RechargeScreen(
    uiState: AbspayUiState,
    initialServiceCode: String,
    onSubmitRecharge: (serviceType: String, operatorCode: String, subscriberNumber: String, amount: String) -> Unit,
    onFetchBill: (category: String, billerId: String, consumerNumber: String) -> Unit,
    onPayBill: (category: String, billerId: String, consumerNumber: String, amount: String) -> Unit
) {
    val allCategories = listOf(
        "mobile" to "Mobile",
        "dth" to "DTH",
        "electricity" to "Electricity",
        "gas" to "Gas",
        "water" to "Water",
        "broadband" to "Broadband",
        "fastag" to "FASTag",
        "insurance" to "Insurance",
        "loan" to "Loan EMI"
    )
    var selectedCategory by remember(initialServiceCode) {
        mutableStateOf(if (initialServiceCode.isNotBlank()) initialServiceCode else "mobile")
    }
    var mobileMode by remember { mutableStateOf("prepaid") }
    var operatorCode by remember(selectedCategory) {
        mutableStateOf(if (selectedCategory == "dth") "TATASKY" else "JIO")
    }
    var subscriberOrConsumer by remember { mutableStateOf("") }
    var billerId by remember { mutableStateOf("") }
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

        // Category selector chips
        @OptIn(ExperimentalLayoutApi::class)
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            allCategories.forEach { (code, label) ->
                FilterChip(
                    selected = selectedCategory == code,
                    onClick = { selectedCategory = code },
                    label = { Text(label) },
                    modifier = Modifier.testTag("category_chip_$code")
                )
            }
        }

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

        Card(
            shape = RoundedCornerShape(20.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(
                modifier = Modifier.padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                if (selectedCategory == "mobile" || selectedCategory == "dth") {
                    if (selectedCategory == "mobile") {
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            FilterChip(
                                selected = mobileMode == "prepaid",
                                onClick = { mobileMode = "prepaid" },
                                label = { Text("Prepaid") }
                            )
                            FilterChip(
                                selected = mobileMode == "postpaid",
                                onClick = { mobileMode = "postpaid" },
                                label = { Text("Postpaid") }
                            )
                        }
                    }

                    val operators = if (selectedCategory == "dth") {
                        listOf("TATASKY", "AIRTELDTH", "DISHTV", "SUNDIRECT", "D2H")
                    } else {
                        listOf("JIO", "AIRTEL", "VI", "BSNL")
                    }

                    Text("Select Operator", style = MaterialTheme.typography.labelLarge)
                    @OptIn(ExperimentalLayoutApi::class)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        operators.forEach { op ->
                            FilterChip(
                                selected = operatorCode == op,
                                onClick = { operatorCode = op },
                                label = { Text(op) },
                                modifier = Modifier.testTag("operator_chip_$op")
                            )
                        }
                    }

                    OutlinedTextField(
                        value = subscriberOrConsumer,
                        onValueChange = { subscriberOrConsumer = it },
                        label = {
                            Text(if (selectedCategory == "dth") "DTH Subscriber ID" else "10-digit Mobile Number")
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
                            val svc = if (selectedCategory == "dth") "dth" else mobileMode
                            onSubmitRecharge(svc, operatorCode, subscriberOrConsumer, amountStr)
                        },
                        enabled = !uiState.isBusy,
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
                    // BBPS Bill Payments (Electricity, Gas, Water, Broadband, FASTag, Insurance, Loan)
                    Text(
                        text = "BBPS ${selectedCategory.uppercase()} Payment",
                        style = MaterialTheme.typography.titleMedium
                    )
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
                        OutlinedButton(
                            onClick = { onFetchBill(selectedCategory, billerId, subscriberOrConsumer) },
                            enabled = !uiState.isBusy,
                            modifier = Modifier
                                .weight(1f)
                                .height(50.dp)
                                .testTag("fetch_bill_button")
                        ) {
                            Text(stringResource(id = R.string.fetch_bill))
                        }
                        Button(
                            onClick = { onPayBill(selectedCategory, billerId, subscriberOrConsumer, amountStr) },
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
