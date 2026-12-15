package com.example.ui

import androidx.compose.foundation.background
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.ui.theme.AbspayError
import com.example.ui.theme.AbspaySuccess

@Composable
fun SettingsScreen(
    uiState: AbspayUiState,
    onLanguageSelected: (String) -> Unit,
    onLoadDevices: () -> Unit,
    onRevokeDevice: (String) -> Unit,
    onLoadNotifications: () -> Unit,
    onLoadTickets: () -> Unit,
    onSubmitTicket: (String, String) -> Unit,
    onUpdateServerUrl: (String) -> Unit,
    onLogout: () -> Unit,
    onToggleDarkMode: (Boolean) -> Unit = {}
) {
    var showServerDialog by remember { mutableStateOf(false) }
    var showSupportDialog by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        onLoadDevices()
        onLoadNotifications()
        onLoadTickets()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text(
            text = stringResource(id = R.string.nav_account),
            style = MaterialTheme.typography.headlineMedium
        )

        if (!uiState.bannerSuccess.isNullOrBlank()) {
            Surface(color = AbspaySuccess.copy(alpha = 0.12f), shape = RoundedCornerShape(12.dp)) {
                Text(uiState.bannerSuccess, color = AbspaySuccess, modifier = Modifier.padding(12.dp))
            }
        }
        if (!uiState.bannerError.isNullOrBlank()) {
            Surface(color = MaterialTheme.colorScheme.error.copy(alpha = 0.12f), shape = RoundedCornerShape(12.dp)) {
                Text(uiState.bannerError, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(12.dp))
            }
        }

        // Language Selection (EN / বাংলা / हिन्दी)
        Card(
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Translate, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(stringResource(id = R.string.language_label), style = MaterialTheme.typography.titleMedium)
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("en" to "English", "bn" to "বাংলা", "hi" to "हिन्दी").forEach { (code, label) ->
                        FilterChip(
                            selected = uiState.language == code,
                            onClick = { onLanguageSelected(code) },
                            label = { Text(label) },
                            modifier = Modifier.testTag("settings_lang_$code")
                        )
                    }
                }
            }
        }

        // Light / Dark Mode Switch
        Card(
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = if (uiState.darkMode) Icons.Default.DarkMode else Icons.Default.LightMode,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(stringResource(id = R.string.theme_mode_label), style = MaterialTheme.typography.titleMedium)
                }
                Switch(
                    checked = uiState.darkMode,
                    onCheckedChange = onToggleDarkMode,
                    modifier = Modifier.testTag("settings_dark_mode_switch")
                )
            }
        }

        // FCM Notifications History (from Hostinger PostgreSQL)
        Card(
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.NotificationsActive, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("${stringResource(id = R.string.notifications_label)} (FCM)", style = MaterialTheme.typography.titleMedium)
                }
                if (uiState.notifications.isEmpty()) {
                    Text(
                        "No notifications stored on server yet.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                } else {
                    uiState.notifications.take(5).forEach { n ->
                        HorizontalDivider()
                        Text(n.title, style = MaterialTheme.typography.labelLarge)
                        Text(n.body, style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
        }

        // Device Management
        Card(
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Devices, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(stringResource(id = R.string.devices_label), style = MaterialTheme.typography.titleMedium)
                }
                if (uiState.devices.isEmpty()) {
                    Text(
                        "Device list loads when connected to Hostinger VPS.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                } else {
                    uiState.devices.forEach { dev ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(dev.deviceName, style = MaterialTheme.typography.bodyLarge)
                                Text(
                                    text = "${dev.platform} • ${dev.lastIp ?: ""} • ${if (dev.isRevoked) "Revoked" else "Active"}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            if (!dev.isRevoked) {
                                TextButton(
                                    onClick = { onRevokeDevice(dev.id) },
                                    modifier = Modifier.testTag("revoke_device_${dev.id}")
                                ) {
                                    Text("Revoke", color = AbspayError)
                                }
                            }
                        }
                    }
                }
            }
        }

        // Actions: Support, Server Endpoint, Secure Logout
        OutlinedButton(
            onClick = { showSupportDialog = true },
            modifier = Modifier
                .fillMaxWidth()
                .height(50.dp)
                .testTag("open_support_button")
        ) {
            Icon(Icons.Default.SupportAgent, contentDescription = null)
            Spacer(modifier = Modifier.width(8.dp))
            Text("${stringResource(id = R.string.support_label)} (${uiState.tickets.size})")
        }

        OutlinedButton(
            onClick = { showServerDialog = true },
            modifier = Modifier
                .fillMaxWidth()
                .height(50.dp)
                .testTag("settings_server_button")
        ) {
            Icon(Icons.Default.Dns, contentDescription = null)
            Spacer(modifier = Modifier.width(8.dp))
            Text(stringResource(id = R.string.server_settings))
        }

        val isSignedIn = uiState.sessionState == AuthSessionState.Authenticated
        Button(
            onClick = onLogout,
            colors = ButtonDefaults.buttonColors(
                containerColor = if (isSignedIn) AbspayError else MaterialTheme.colorScheme.primary
            ),
            modifier = Modifier
                .fillMaxWidth()
                .height(52.dp)
                .testTag("secure_logout_button")
        ) {
            Icon(if (isSignedIn) Icons.Default.Logout else Icons.Default.Login, contentDescription = null)
            Spacer(modifier = Modifier.width(8.dp))
            Text(stringResource(id = if (isSignedIn) R.string.secure_logout else R.string.btn_signin_signup))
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

    if (showSupportDialog) {
        var subject by remember { mutableStateOf("") }
        var message by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showSupportDialog = false },
            title = { Text(stringResource(id = R.string.support_label)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = subject,
                        onValueChange = { subject = it },
                        label = { Text("Subject") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = message,
                        onValueChange = { message = it },
                        label = { Text("Describe issue or reference ID") },
                        minLines = 3,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(onClick = {
                    onSubmitTicket(subject, message)
                    showSupportDialog = false
                }) { Text("Submit") }
            },
            dismissButton = {
                TextButton(onClick = { showSupportDialog = false }) { Text("Close") }
            }
        )
    }
}
