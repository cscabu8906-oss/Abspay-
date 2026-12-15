package com.example.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.data.remote.TransactionDto
import com.example.ui.theme.AbspayError
import com.example.ui.theme.AbspaySuccess
import com.example.ui.theme.AbspayWarning
import java.util.Locale

data class ServiceQuickItem(
    val code: String,
    val labelRes: Int,
    val icon: ImageVector
)

@Composable
fun HomeScreen(
    uiState: AbspayUiState,
    onServiceSelected: (String) -> Unit,
    onAddMoneyClick: () -> Unit,
    onLoginClick: () -> Unit,
    onNotificationsClick: () -> Unit,
    onRefresh: () -> Unit
) {
    val isSignedIn = uiState.sessionState == AuthSessionState.Authenticated
    val services = listOf(
        ServiceQuickItem("mobile", R.string.service_mobile, Icons.Default.Smartphone),
        ServiceQuickItem("dth", R.string.service_dth, Icons.Default.Tv),
        ServiceQuickItem("electricity", R.string.service_electricity, Icons.Default.Bolt),
        ServiceQuickItem("gas", R.string.service_gas, Icons.Default.LocalFireDepartment),
        ServiceQuickItem("water", R.string.service_water, Icons.Default.WaterDrop),
        ServiceQuickItem("broadband", R.string.service_broadband, Icons.Default.Wifi),
        ServiceQuickItem("fastag", R.string.service_fastag, Icons.Default.DirectionsCar),
        ServiceQuickItem("insurance", R.string.service_insurance, Icons.Default.Shield),
        ServiceQuickItem("loan", R.string.service_loan, Icons.Default.AccountBalance)
    )

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        // Header Row
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = if (isSignedIn) {
                            "Welcome, ${uiState.profile?.fullName?.ifBlank { "ABSPAY Retailer" } ?: "ABSPAY Retailer"}"
                        } else {
                            "ABSPAY Retailer"
                        },
                        style = MaterialTheme.typography.titleLarge
                    )
                    Text(
                        text = if (isSignedIn) {
                            val shop = uiState.retailerOverview?.retailerProfile?.shopName?.takeIf { it.isNotBlank() } ?: "RETAILER POS"
                            "$shop • Hostinger VPS Synced"
                        } else {
                            stringResource(id = R.string.tagline)
                        },
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.primary
                    )
                }

                Row {
                    IconButton(
                        onClick = onRefresh,
                        modifier = Modifier
                            .minimumInteractiveComponentSize()
                            .testTag("refresh_dashboard_button")
                    ) {
                        Icon(Icons.Default.Refresh, contentDescription = "Refresh Dashboard")
                    }
                    BadgedBox(
                        badge = {
                            if (uiState.unreadNotifications > 0) {
                                Badge { Text("${uiState.unreadNotifications}") }
                            }
                        }
                    ) {
                        IconButton(
                            onClick = onNotificationsClick,
                            modifier = Modifier
                                .minimumInteractiveComponentSize()
                                .testTag("notifications_bell_button")
                        ) {
                            Icon(
                                Icons.Default.Notifications,
                                contentDescription = stringResource(id = R.string.notifications_label)
                            )
                        }
                    }
                }
            }
        }

        // Hero Wallet / Website Banner Card
        item {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(176.dp)
                    .clip(RoundedCornerShape(22.dp))
            ) {
                Image(
                    painter = painterResource(id = R.drawable.img_hero_banner),
                    contentDescription = "ABSPAY Wallet Banner",
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(20.dp),
                    verticalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = if (isSignedIn) stringResource(id = R.string.wallet_balance) else "Hostinger VPS + PostgreSQL",
                            style = MaterialTheme.typography.bodyLarge,
                            color = Color(0xFFBAE6FD)
                        )
                        Surface(
                            color = Color.White.copy(alpha = 0.16f),
                            shape = RoundedCornerShape(999.dp)
                        ) {
                            Text(
                                text = if (uiState.vpsReachable == true) "LIVE SYNC" else "FCM + VPS",
                                style = MaterialTheme.typography.labelSmall,
                                color = Color.White,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                            )
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.Bottom
                    ) {
                        if (isSignedIn) {
                            val rupees = String.format(Locale.US, "%.2f", uiState.walletBalancePaise / 100.0)
                            Text(
                                text = "₹$rupees",
                                style = MaterialTheme.typography.displaySmall,
                                color = Color.White,
                                fontWeight = FontWeight.Bold
                            )
                            Button(
                                onClick = onAddMoneyClick,
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = Color.White,
                                    contentColor = MaterialTheme.colorScheme.secondary
                                ),
                                modifier = Modifier
                                    .minimumInteractiveComponentSize()
                                    .testTag("home_add_money_button")
                            ) {
                                Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(stringResource(id = R.string.add_money))
                            }
                        } else {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = "Retailer POS",
                                    style = MaterialTheme.typography.titleLarge,
                                    color = Color.White,
                                    fontWeight = FontWeight.Bold
                                )
                                Text(
                                    text = "Mobile, DTH & BBPS Commissions",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = Color(0xFFBAE6FD)
                                )
                            }
                            Button(
                                onClick = onLoginClick,
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = Color.White,
                                    contentColor = MaterialTheme.colorScheme.secondary
                                ),
                                modifier = Modifier
                                    .minimumInteractiveComponentSize()
                                    .testTag("home_otp_login_button")
                            ) {
                                Icon(Icons.Default.LockOpen, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(stringResource(id = R.string.btn_signin_signup))
                            }
                        }
                    }
                }
            }
        }

        // Quick Services Grid (3x3)
        item {
            Text(
                text = stringResource(id = R.string.quick_services),
                style = MaterialTheme.typography.titleMedium
            )
            Spacer(modifier = Modifier.height(10.dp))
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                services.chunked(3).forEach { rowItems ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        rowItems.forEach { item ->
                            Surface(
                                shape = RoundedCornerShape(16.dp),
                                color = MaterialTheme.colorScheme.surface,
                                tonalElevation = 1.dp,
                                modifier = Modifier
                                    .weight(1f)
                                    .minimumInteractiveComponentSize()
                                    .clip(RoundedCornerShape(16.dp))
                                    .clickable { onServiceSelected(item.code) }
                                    .testTag("service_tile_${item.code}")
                            ) {
                                Column(
                                    modifier = Modifier.padding(vertical = 14.dp, horizontal = 8.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(42.dp)
                                            .clip(CircleShape)
                                            .background(MaterialTheme.colorScheme.primaryContainer),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Icon(
                                            imageVector = item.icon,
                                            contentDescription = stringResource(id = item.labelRes),
                                            tint = MaterialTheme.colorScheme.primary
                                        )
                                    }
                                    Spacer(modifier = Modifier.height(8.dp))
                                    Text(
                                        text = stringResource(id = item.labelRes),
                                        style = MaterialTheme.typography.bodyMedium,
                                        fontWeight = FontWeight.SemiBold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        // Website-Synced Offers & Cashback
        if (uiState.offers.isNotEmpty()) {
            item {
                Text(
                    text = "Offers & Cashback",
                    style = MaterialTheme.typography.titleMedium
                )
                Spacer(modifier = Modifier.height(8.dp))
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    uiState.offers.take(4).forEach { offer ->
                        Card(
                            shape = RoundedCornerShape(14.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(14.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(offer.title, style = MaterialTheme.typography.titleMedium)
                                    Text(offer.description, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                Surface(color = MaterialTheme.colorScheme.primaryContainer, shape = RoundedCornerShape(8.dp)) {
                                    Text(offer.code, style = MaterialTheme.typography.labelSmall, modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp))
                                }
                            }
                        }
                    }
                }
            }
        }

        // Recent Transactions
        item {
            Text(
                text = stringResource(id = R.string.recent_transactions),
                style = MaterialTheme.typography.titleMedium
            )
        }

        if (uiState.recentTransactions.isEmpty()) {
            item {
                Card(
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(18.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            Icons.Default.ReceiptLong,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.primary
                        )
                        Spacer(modifier = Modifier.width(12.dp))
                        Text(
                            text = stringResource(id = R.string.no_transactions),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        } else {
            items(uiState.recentTransactions, key = { it.id }) { txn ->
                TransactionRowCard(txn = txn, onDownloadReceipt = null)
            }
        }
    }
}

@Composable
fun TransactionRowCard(
    txn: TransactionDto,
    onDownloadReceipt: ((String) -> Unit)?
) {
    val statusColor = when (txn.status.lowercase()) {
        "success" -> AbspaySuccess
        "failed", "refunded" -> AbspayError
        else -> AbspayWarning
    }
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        modifier = Modifier
            .fillMaxWidth()
            .testTag("txn_card_${txn.referenceId}")
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = txn.txnType.replace('_', ' ').uppercase(),
                    style = MaterialTheme.typography.titleMedium
                )
                Text(
                    text = txn.referenceId,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                if (!txn.failureReason.isNullOrBlank()) {
                    Text(
                        text = txn.failureReason,
                        style = MaterialTheme.typography.bodyMedium,
                        color = AbspayError
                    )
                }
            }
            Column(horizontalAlignment = Alignment.End) {
                val rupees = String.format(Locale.US, "%.2f", txn.amountPaise / 100.0)
                Text(
                    text = "₹$rupees",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold
                )
                Surface(
                    color = statusColor.copy(alpha = 0.14f),
                    shape = RoundedCornerShape(999.dp)
                ) {
                    Text(
                        text = txn.status.uppercase(),
                        style = MaterialTheme.typography.labelSmall,
                        color = statusColor,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                    )
                }
                if (onDownloadReceipt != null) {
                    TextButton(
                        onClick = { onDownloadReceipt(txn.id) },
                        modifier = Modifier.testTag("receipt_btn_${txn.referenceId}")
                    ) {
                        Icon(Icons.Default.Download, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(4.dp))
                        Text(stringResource(id = R.string.download_receipt))
                    }
                }
            }
        }
    }
}
