package com.example.ui.admin

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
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
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.data.remote.AdminDailySeriesDto
import com.example.ui.AbspayUiState
import com.example.ui.AbspayViewModel
import com.example.ui.theme.AbspayElectric
import com.example.ui.theme.AbspayError
import com.example.ui.theme.AbspaySuccess
import com.example.ui.theme.AbspayWarning
import kotlinx.coroutines.launch
import java.util.Locale

internal fun formatRupeesFromPaise(paise: Long): String =
    "₹" + String.format(Locale.US, "%,.2f", paise / 100.0)

internal fun AdminSection.icon(): ImageVector = when (this) {
    AdminSection.OVERVIEW -> Icons.Default.Dashboard
    AdminSection.USERS -> Icons.Default.People
    AdminSection.DISTRIBUTORS -> Icons.Default.Hub
    AdminSection.SUPER_DISTRIBUTORS -> Icons.Default.AccountTree
    AdminSection.SUB_PARTNERS -> Icons.Default.Api
    AdminSection.SERVICES -> Icons.Default.MiscellaneousServices
    AdminSection.SERVICE_APIS -> Icons.Default.Dns
    AdminSection.OTP_SETUP -> Icons.Default.Sms
    AdminSection.SECURITY_2FA -> Icons.Default.Security
    AdminSection.LIVE_TXNS -> Icons.Default.ReceiptLong
    AdminSection.GATEWAYS -> Icons.Default.Payment
    AdminSection.COMMISSIONS -> Icons.Default.Percent
    AdminSection.WALLETS -> Icons.Default.AccountBalanceWallet
    AdminSection.RBAC_DB -> Icons.Default.AdminPanelSettings
}

@Composable
internal fun AdminStatusBadge(status: String) {
    val norm = status.lowercase(Locale.US)
    val tint = when {
        norm in listOf("active", "success", "verified", "captured", "healthy", "sent", "settled", "delivered") -> AbspaySuccess
        norm in listOf("pending", "processing", "degraded", "sandbox") -> AbspayWarning
        else -> AbspayError
    }
    Surface(
        color = tint.copy(alpha = 0.14f),
        shape = RoundedCornerShape(8.dp)
    ) {
        Text(
            text = status.uppercase(Locale.US),
            color = tint,
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
        )
    }
}

@Composable
internal fun AdminEmptyCard(message: String) {
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        modifier = Modifier.fillMaxWidth()
    ) {
        Text(
            text = message,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(16.dp)
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AdminShellScreen(
    uiState: AbspayUiState,
    viewModel: AbspayViewModel
) {
    val panel = uiState.adminPanel
    val drawerState = rememberDrawerState(initialValue = DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboardManager.current

    LaunchedEffect(Unit) {
        viewModel.admin.loadSection(panel.currentSection)
    }

    BackHandler(enabled = panel.currentSection != AdminSection.OVERVIEW) {
        viewModel.admin.selectSection(AdminSection.OVERVIEW)
    }

    val drawerContent: @Composable () -> Unit = {
        ModalDrawerSheet(
            modifier = Modifier.widthIn(max = 300.dp)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxHeight()
                    .verticalScroll(rememberScrollState())
                    .padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Text(
                    text = "ABSPAY MASTER ADMIN",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                )
                Text(
                    text = "${uiState.profile?.fullName ?: "Admin"} • ${uiState.profile?.role?.uppercase(Locale.US) ?: ""}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 2.dp)
                )
                HorizontalDivider(modifier = Modifier.padding(vertical = 8.dp))

                AdminSection.entries.forEach { sec ->
                    NavigationDrawerItem(
                        selected = panel.currentSection == sec,
                        onClick = {
                            viewModel.admin.selectSection(sec)
                            scope.launch { drawerState.close() }
                        },
                        icon = { Icon(sec.icon(), contentDescription = null) },
                        label = { Text(sec.label(uiState.language)) },
                        modifier = Modifier
                            .heightIn(min = 48.dp)
                            .testTag("admin_nav_${sec.name.lowercase(Locale.US)}")
                    )
                }
            }
        }
    }

    BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
        val wideLayout = maxWidth >= 840.dp

        val mainScaffold: @Composable () -> Unit = {
            Scaffold(
                contentWindowInsets = WindowInsets.safeDrawing,
                topBar = {
                    TopAppBar(
                        title = {
                            Column {
                                Text(
                                    text = panel.currentSection.label(uiState.language),
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.Bold
                                )
                                Text(
                                    text = "Hostinger VPS • PostgreSQL Live",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        },
                        navigationIcon = {
                            if (!wideLayout) {
                                IconButton(
                                    onClick = { scope.launch { drawerState.open() } },
                                    modifier = Modifier.testTag("admin_drawer_menu_button")
                                ) {
                                    Icon(Icons.Default.Menu, contentDescription = "Menu")
                                }
                            }
                        },
                        actions = {
                            TextButton(
                                onClick = {
                                    val next = when (uiState.language) {
                                        "en" -> "bn"
                                        "bn" -> "hi"
                                        else -> "en"
                                    }
                                    viewModel.setLanguage(next)
                                },
                                modifier = Modifier.testTag("admin_lang_cycle_button")
                            ) {
                                Text(uiState.language.uppercase(Locale.US))
                            }
                            IconButton(
                                onClick = { viewModel.setDarkMode(!uiState.darkMode) },
                                modifier = Modifier.testTag("admin_theme_toggle_button")
                            ) {
                                Icon(
                                    imageVector = if (uiState.darkMode) Icons.Default.LightMode else Icons.Default.DarkMode,
                                    contentDescription = "Toggle theme"
                                )
                            }
                            IconButton(
                                onClick = { viewModel.admin.loadSection(panel.currentSection) },
                                modifier = Modifier.testTag("admin_refresh_button")
                            ) {
                                Icon(Icons.Default.Refresh, contentDescription = "Refresh")
                            }
                            IconButton(
                                onClick = { viewModel.logout() },
                                modifier = Modifier.testTag("admin_logout_button")
                            ) {
                                Icon(Icons.Default.Logout, contentDescription = "Logout")
                            }
                        }
                    )
                }
            ) { innerPadding ->
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(MaterialTheme.colorScheme.background)
                        .padding(innerPadding)
                ) {
                    if (panel.isLoading) {
                        LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    }

                    if (!panel.error.isNullOrBlank()) {
                        Surface(
                            color = MaterialTheme.colorScheme.error.copy(alpha = 0.14f),
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp, vertical = 6.dp),
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = panel.error,
                                    color = MaterialTheme.colorScheme.error,
                                    style = MaterialTheme.typography.bodySmall,
                                    modifier = Modifier.weight(1f)
                                )
                                TextButton(onClick = { viewModel.admin.clearNotices() }) { Text("Dismiss") }
                            }
                        }
                    }

                    if (!panel.success.isNullOrBlank()) {
                        Surface(
                            color = AbspaySuccess.copy(alpha = 0.14f),
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp, vertical = 6.dp),
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = panel.success,
                                    color = AbspaySuccess,
                                    style = MaterialTheme.typography.bodySmall,
                                    modifier = Modifier.weight(1f)
                                )
                                TextButton(onClick = { viewModel.admin.clearNotices() }) { Text("OK") }
                            }
                        }
                    }

                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .widthIn(max = 960.dp)
                            .align(Alignment.CenterHorizontally)
                    ) {
                        when (panel.currentSection) {
                            AdminSection.OVERVIEW -> AdminOverviewSection(uiState, viewModel)
                            AdminSection.USERS,
                            AdminSection.DISTRIBUTORS,
                            AdminSection.SUPER_DISTRIBUTORS,
                            AdminSection.SUB_PARTNERS,
                            AdminSection.LIVE_TXNS,
                            AdminSection.WALLETS -> AdminNetworkSections(uiState, viewModel)
                            AdminSection.SERVICES,
                            AdminSection.SERVICE_APIS,
                            AdminSection.OTP_SETUP,
                            AdminSection.SECURITY_2FA,
                            AdminSection.GATEWAYS,
                            AdminSection.COMMISSIONS,
                            AdminSection.RBAC_DB -> AdminInfraSections(uiState, viewModel)
                        }
                    }
                }
            }
        }

        if (wideLayout) {
            PermanentNavigationDrawer(drawerContent = drawerContent) {
                mainScaffold()
            }
        } else {
            ModalNavigationDrawer(
                drawerState = drawerState,
                drawerContent = drawerContent
            ) {
                mainScaffold()
            }
        }
    }

    if (!panel.oneTimeSecretTitle.isNullOrBlank() && !panel.oneTimeSecretBody.isNullOrBlank()) {
        AlertDialog(
            onDismissRequest = { viewModel.admin.dismissOneTimeDialog() },
            title = { Text(panel.oneTimeSecretTitle) },
            text = {
                Text(
                    text = panel.oneTimeSecretBody,
                    style = MaterialTheme.typography.bodySmall
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        clipboard.setText(AnnotatedString(panel.oneTimeSecretBody))
                        viewModel.admin.dismissOneTimeDialog()
                    },
                    modifier = Modifier.testTag("admin_copy_secret_button")
                ) {
                    Icon(Icons.Default.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Copy & Close")
                }
            },
            dismissButton = {
                TextButton(onClick = { viewModel.admin.dismissOneTimeDialog() }) {
                    Text("Close")
                }
            }
        )
    }
}

@Composable
private fun AdminOverviewSection(
    uiState: AbspayUiState,
    viewModel: AbspayViewModel
) {
    val ov = uiState.adminPanel.overview
    val m = ov?.metrics
    var fcmTitle by remember { mutableStateOf("") }
    var fcmBody by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        if (m == null) {
            AdminEmptyCard("Loading live Master Admin telemetry from Hostinger PostgreSQL...")
        } else {
            @OptIn(ExperimentalLayoutApi::class)
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                val kpis = listOf(
                    "Registered Users" to "${m.totalRegisteredUsers} (${m.activeUsers} active)",
                    "Wallet Float" to formatRupeesFromPaise(m.totalWalletFloatPaise),
                    "Total Txns" to "${m.totalTransactions} (${m.successfulTransactions} ok)",
                    "Recharge Volume" to formatRupeesFromPaise(m.totalRechargeAmountPaise),
                    "BBPS Volume" to formatRupeesFromPaise(m.totalBillPaymentAmountPaise),
                    "Commission Earned" to formatRupeesFromPaise(m.totalCommissionPaise),
                    "Super Dist / Dist" to "${m.totalSuperDistributors} / ${m.totalDistributors}",
                    "Sub API Partners" to "${m.totalSubApiPartners} (${m.apiCalls24h} /24h)"
                )
                kpis.forEach { (label, value) ->
                    Card(
                        shape = RoundedCornerShape(14.dp),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                        modifier = Modifier.widthIn(min = 158.dp, max = 230.dp)
                    ) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Spacer(Modifier.height(4.dp))
                            Text(value, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }

            // 7-Day Live Transaction Volume Bar Chart (Compose Canvas)
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("7-Day Live Volume", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    val series = ov.charts.dailyVolume7d
                    if (series.isEmpty()) {
                        Text("No transaction volume in the last 7 days.", style = MaterialTheme.typography.bodySmall)
                    } else {
                        AdminVolumeBarChart(series)
                    }
                }
            }

            // Category Split
            if (ov.charts.categorySplit.isNotEmpty()) {
                Card(
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Service Category Split", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        ov.charts.categorySplit.forEach { cat ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text("${cat.txnType.uppercase(Locale.US)} (${cat.count})", style = MaterialTheme.typography.bodyMedium)
                                Text(formatRupeesFromPaise(cat.volumePaise), fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
            }
        }

        // FCM Broadcast Card (FCM Push Notification Only)
        Card(
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Notifications, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                    Spacer(Modifier.width(8.dp))
                    Text("FCM Push Notification Broadcast", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                }
                OutlinedTextField(
                    value = fcmTitle,
                    onValueChange = { fcmTitle = it },
                    label = { Text("Notification Title") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().testTag("admin_fcm_title_input")
                )
                OutlinedTextField(
                    value = fcmBody,
                    onValueChange = { fcmBody = it },
                    label = { Text("Announcement Message") },
                    minLines = 2,
                    modifier = Modifier.fillMaxWidth().testTag("admin_fcm_body_input")
                )
                Button(
                    onClick = {
                        viewModel.admin.broadcastFcm(fcmTitle, fcmBody)
                        fcmTitle = ""
                        fcmBody = ""
                    },
                    modifier = Modifier.fillMaxWidth().height(48.dp).testTag("admin_fcm_send_button")
                ) {
                    Icon(Icons.Default.Send, contentDescription = null)
                    Spacer(Modifier.width(8.dp))
                    Text("Send FCM Broadcast")
                }
            }
        }
    }
}

@Composable
private fun AdminVolumeBarChart(series: List<AdminDailySeriesDto>) {
    val maxVal = (series.maxOfOrNull { it.volumePaise } ?: 1L).coerceAtLeast(1L)
    val barColor = AbspayElectric
    val trackColor = MaterialTheme.colorScheme.surfaceVariant
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Canvas(
            modifier = Modifier
                .fillMaxWidth()
                .height(140.dp)
        ) {
            val count = series.size.coerceAtLeast(1)
            val slotWidth = size.width / count
            val barWidth = (slotWidth * 0.56f).coerceAtLeast(12f)
            series.forEachIndexed { idx, item ->
                val ratio = (item.volumePaise.toFloat() / maxVal.toFloat()).coerceIn(0.04f, 1f)
                val barHeight = size.height * ratio
                val left = idx * slotWidth + (slotWidth - barWidth) / 2f
                drawRoundRect(
                    color = trackColor,
                    topLeft = Offset(left, 0f),
                    size = Size(barWidth, size.height),
                    cornerRadius = CornerRadius(10f, 10f)
                )
                drawRoundRect(
                    color = barColor,
                    topLeft = Offset(left, size.height - barHeight),
                    size = Size(barWidth, barHeight),
                    cornerRadius = CornerRadius(10f, 10f)
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            series.forEach { item ->
                Text(
                    text = item.day.takeLast(5),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}
