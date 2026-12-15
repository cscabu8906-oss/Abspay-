package com.example.ui

import androidx.compose.foundation.Image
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.ui.theme.AbspayElectric
import com.example.ui.theme.AbspayNavy
import com.example.ui.theme.AbspayRoyal
import com.example.ui.theme.AbspaySuccess

@Composable
fun LoginScreen(
    uiState: AbspayUiState,
    onLanguageSelected: (String) -> Unit,
    onSendOtp: (channel: String, recipient: String) -> Unit,
    onVerifyOtp: (channel: String, recipient: String, otp: String, fullName: String) -> Unit,
    onUpdateServerUrl: (String) -> Unit,
    onRefreshHealth: () -> Unit
) {
    var channel by remember { mutableStateOf("sms") }
    var recipient by remember { mutableStateOf("") }
    var fullName by remember { mutableStateOf("") }
    var otpCode by remember { mutableStateOf("") }
    var showServerDialog by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .verticalScroll(rememberScrollState())
    ) {
        // Branded Header
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(
                    Brush.linearGradient(listOf(AbspayNavy, AbspayRoyal, AbspayElectric))
                )
                .statusBarsPadding()
                .padding(horizontal = 20.dp, vertical = 24.dp)
        ) {
            Column {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Image(
                            painter = painterResource(id = R.drawable.img_abspay_logo),
                            contentDescription = "ABSPAY Emblem",
                            modifier = Modifier
                                .size(44.dp)
                                .clip(RoundedCornerShape(12.dp)),
                            contentScale = ContentScale.Crop
                        )
                        Spacer(modifier = Modifier.width(12.dp))
                        Column {
                            Text(
                                text = "ABSPAY",
                                style = MaterialTheme.typography.titleLarge,
                                color = Color.White,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                text = stringResource(id = R.string.tagline),
                                style = MaterialTheme.typography.bodyMedium,
                                color = Color(0xFFBAE6FD)
                            )
                        }
                    }

                    IconButton(
                        onClick = { showServerDialog = true },
                        modifier = Modifier
                            .minimumInteractiveComponentSize()
                            .testTag("server_settings_button")
                    ) {
                        Icon(
                            imageVector = Icons.Default.Dns,
                            contentDescription = stringResource(id = R.string.server_settings),
                            tint = Color.White
                        )
                    }
                }

                Spacer(modifier = Modifier.height(16.dp))

                // Language Pills (EN / বাংলা / हिन्दी)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("en" to "English", "bn" to "বাংলা", "hi" to "हिन्दी").forEach { (code, label) ->
                        FilterChip(
                            selected = uiState.language == code,
                            onClick = { onLanguageSelected(code) },
                            label = { Text(label) },
                            modifier = Modifier.testTag("lang_chip_$code"),
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = Color.White,
                                selectedLabelColor = AbspayRoyal,
                                containerColor = Color.White.copy(alpha = 0.16f),
                                labelColor = Color.White
                            ),
                            border = null
                        )
                    }
                }
            }
        }

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .widthIn(max = 560.dp)
                .align(Alignment.CenterHorizontally)
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            // Hostinger VPS Connection Indicator
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = MaterialTheme.colorScheme.surface,
                tonalElevation = 2.dp,
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(
                            imageVector = if (uiState.vpsReachable == true) Icons.Default.CloudDone else Icons.Default.CloudOff,
                            contentDescription = "Hostinger VPS Status",
                            tint = if (uiState.vpsReachable == true) AbspaySuccess else MaterialTheme.colorScheme.error
                        )
                        Spacer(modifier = Modifier.width(10.dp))
                        Column {
                            Text(
                                text = if (uiState.vpsReachable == true) "Hostinger VPS Connected" else "VPS Endpoint Setup",
                                style = MaterialTheme.typography.titleMedium
                            )
                            Text(
                                text = uiState.apiBaseUrl,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                    TextButton(
                        onClick = onRefreshHealth,
                        modifier = Modifier.testTag("ping_vps_button")
                    ) {
                        Text("Test")
                    }
                }
            }

            if (!uiState.bannerError.isNullOrBlank()) {
                Surface(
                    color = MaterialTheme.colorScheme.error.copy(alpha = 0.12f),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = uiState.bannerError,
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }

            if (!uiState.bannerSuccess.isNullOrBlank()) {
                Surface(
                    color = AbspaySuccess.copy(alpha = 0.12f),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = uiState.bannerSuccess,
                        color = AbspaySuccess,
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }

            // OTP Card
            Card(
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(20.dp)) {
                    Text(
                        text = stringResource(id = R.string.login_title),
                        style = MaterialTheme.typography.titleLarge
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = stringResource(id = R.string.login_subtitle),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Spacer(modifier = Modifier.height(16.dp))

                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        FilterChip(
                            selected = channel == "sms",
                            onClick = { channel = "sms" },
                            label = { Text(stringResource(id = R.string.channel_sms)) },
                            leadingIcon = { Icon(Icons.Default.Sms, contentDescription = null) },
                            modifier = Modifier.testTag("channel_sms_chip")
                        )
                        FilterChip(
                            selected = channel == "email",
                            onClick = { channel = "email" },
                            label = { Text(stringResource(id = R.string.channel_email)) },
                            leadingIcon = { Icon(Icons.Default.Email, contentDescription = null) },
                            modifier = Modifier.testTag("channel_email_chip")
                        )
                    }

                    Spacer(modifier = Modifier.height(14.dp))

                    OutlinedTextField(
                        value = recipient,
                        onValueChange = { recipient = it },
                        label = { Text(stringResource(id = R.string.label_mobile_or_email)) },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(
                            keyboardType = if (channel == "sms") KeyboardType.Phone else KeyboardType.Email
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("otp_recipient_input")
                    )

                    Spacer(modifier = Modifier.height(12.dp))

                    OutlinedTextField(
                        value = fullName,
                        onValueChange = { fullName = it },
                        label = { Text(stringResource(id = R.string.label_full_name)) },
                        singleLine = true,
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("full_name_input")
                    )

                    Spacer(modifier = Modifier.height(16.dp))

                    Button(
                        onClick = { onSendOtp(channel, recipient) },
                        enabled = !uiState.isBusy && uiState.otpCooldownSeconds == 0,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(50.dp)
                            .testTag("send_otp_button")
                    ) {
                        if (uiState.isBusy && !uiState.otpSent) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(20.dp),
                                strokeWidth = 2.dp,
                                color = Color.White
                            )
                        } else {
                            val txt = if (uiState.otpCooldownSeconds > 0) {
                                "Resend in ${uiState.otpCooldownSeconds}s"
                            } else {
                                stringResource(id = R.string.btn_send_otp)
                            }
                            Text(txt)
                        }
                    }

                    if (uiState.otpSent) {
                        Spacer(modifier = Modifier.height(16.dp))
                        HorizontalDivider()
                        Spacer(modifier = Modifier.height(16.dp))

                        OutlinedTextField(
                            value = otpCode,
                            onValueChange = { if (it.length <= 6) otpCode = it },
                            label = { Text(stringResource(id = R.string.label_enter_otp)) },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("otp_code_input")
                        )

                        Spacer(modifier = Modifier.height(14.dp))

                        Button(
                            onClick = { onVerifyOtp(channel, recipient, otpCode, fullName) },
                            enabled = !uiState.isBusy && otpCode.length == 6,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(50.dp)
                                .testTag("verify_otp_button")
                        ) {
                            Text(stringResource(id = R.string.btn_verify_otp))
                        }
                    }
                }
            }
        }
    }

    if (showServerDialog) {
        ServerEndpointDialog(
            currentUrl = uiState.apiBaseUrl,
            onDismiss = { showServerDialog = false },
            onSave = {
                onUpdateServerUrl(it)
                showServerDialog = false
            }
        )
    }
}

@Composable
fun ServerEndpointDialog(
    currentUrl: String,
    onDismiss: () -> Unit,
    onSave: (String) -> Unit
) {
    var draft by remember { mutableStateOf(currentUrl) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(id = R.string.server_settings)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = "Point ABSPAY Android to your centralized Hostinger VPS API URL (e.g., https://api.abspay.in/api/v1/ or http://10.0.2.2:4000/api/v1/).",
                    style = MaterialTheme.typography.bodyMedium
                )
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("vps_url_input")
                )
            }
        },
        confirmButton = {
            Button(
                onClick = { onSave(draft) },
                modifier = Modifier.testTag("save_vps_url_button")
            ) {
                Text("Save")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        }
    )
}
