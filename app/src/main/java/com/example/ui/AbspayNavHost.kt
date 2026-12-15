package com.example.ui

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.example.R

object AbspayRoutes {
    const val HOME = "home"
    const val RECHARGE = "recharge/{service}"
    const val WALLET = "wallet"
    const val HISTORY = "history"
    const val ACCOUNT = "account"
}

@Composable
fun AbspayMainShell(
    uiState: AbspayUiState,
    viewModel: AbspayViewModel
) {
    val context = LocalContext.current
    val navController = rememberNavController()
    val backStack by navController.currentBackStackEntryAsState()
    val currentRoute = backStack?.destination?.route ?: AbspayRoutes.HOME

    // Request POST_NOTIFICATIONS runtime permission on Android 13+ for FCM push alerts
    val notificationPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission(),
        onResult = { granted ->
            if (granted) viewModel.syncFcmTokenIfAvailable()
        }
    )

    LaunchedEffect(Unit) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    val navItems = listOf(
        Triple(AbspayRoutes.HOME, R.string.nav_home, Icons.Default.Home),
        Triple("recharge/mobile", R.string.nav_recharge, Icons.Default.Bolt),
        Triple(AbspayRoutes.WALLET, R.string.nav_wallet, Icons.Default.AccountBalanceWallet),
        Triple(AbspayRoutes.HISTORY, R.string.nav_history, Icons.Default.ReceiptLong),
        Triple(AbspayRoutes.ACCOUNT, R.string.nav_account, Icons.Default.ManageAccounts)
    )

    BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
        val useRail = maxWidth >= 700.dp

        if (useRail) {
            Row(modifier = Modifier.fillMaxSize()) {
                NavigationRail(modifier = Modifier.statusBarsPadding()) {
                    navItems.forEach { (route, labelRes, icon) ->
                        val selected = currentRoute.startsWith(route.substringBefore('/'))
                        NavigationRailItem(
                            selected = selected,
                            onClick = {
                                viewModel.clearMessages()
                                navController.navigate(route) { launchSingleTop = true }
                            },
                            icon = { Icon(icon, contentDescription = stringResource(id = labelRes)) },
                            label = { Text(stringResource(id = labelRes)) },
                            modifier = Modifier.testTag("rail_${route.substringBefore('/')}")
                        )
                    }
                }
                Box(modifier = Modifier.weight(1f).statusBarsPadding()) {
                    AbspayNavGraph(navController, uiState, viewModel)
                }
            }
        } else {
            Scaffold(
                contentWindowInsets = WindowInsets.safeDrawing,
                bottomBar = {
                    NavigationBar {
                        navItems.forEach { (route, labelRes, icon) ->
                            val selected = currentRoute.startsWith(route.substringBefore('/'))
                            NavigationBarItem(
                                selected = selected,
                                onClick = {
                                    viewModel.clearMessages()
                                    navController.navigate(route) { launchSingleTop = true }
                                },
                                icon = { Icon(icon, contentDescription = stringResource(id = labelRes)) },
                                label = { Text(stringResource(id = labelRes)) },
                                modifier = Modifier.testTag("nav_${route.substringBefore('/')}")
                            )
                        }
                    }
                }
            ) { innerPadding ->
                Box(modifier = Modifier.padding(innerPadding)) {
                    AbspayNavGraph(navController, uiState, viewModel)
                }
            }
        }
    }
}

@Composable
private fun AbspayNavGraph(
    navController: androidx.navigation.NavHostController,
    uiState: AbspayUiState,
    viewModel: AbspayViewModel
) {
    NavHost(navController = navController, startDestination = AbspayRoutes.HOME) {
        composable(AbspayRoutes.HOME) {
            HomeScreen(
                uiState = uiState,
                onServiceSelected = { svc ->
                    viewModel.clearMessages()
                    navController.navigate("recharge/$svc")
                },
                onAddMoneyClick = {
                    viewModel.clearMessages()
                    navController.navigate(AbspayRoutes.WALLET)
                },
                onNotificationsClick = {
                    viewModel.clearMessages()
                    navController.navigate(AbspayRoutes.ACCOUNT)
                },
                onRefresh = { viewModel.refreshDashboard() }
            )
        }
        composable(AbspayRoutes.RECHARGE) { entry ->
            val svc = entry.arguments?.getString("service") ?: "mobile"
            RechargeScreen(
                uiState = uiState,
                initialServiceCode = svc,
                onSubmitRecharge = viewModel::submitMobileOrDthRecharge,
                onFetchBill = viewModel::fetchBbpsBill,
                onPayBill = viewModel::payBbpsBill
            )
        }
        composable(AbspayRoutes.WALLET) {
            WalletScreen(
                uiState = uiState,
                onRefreshWallet = viewModel::loadWallet,
                onInitiateTopup = viewModel::initiateWalletTopup
            )
        }
        composable(AbspayRoutes.HISTORY) {
            TransactionsScreen(
                uiState = uiState,
                onLoadTransactions = viewModel::loadTransactions,
                onDownloadReceipt = viewModel::downloadAndShareReceipt
            )
        }
        composable(AbspayRoutes.ACCOUNT) {
            SettingsScreen(
                uiState = uiState,
                onLanguageSelected = viewModel::setLanguage,
                onLoadDevices = viewModel::loadDevices,
                onRevokeDevice = viewModel::revokeDevice,
                onLoadNotifications = viewModel::loadNotifications,
                onLoadTickets = viewModel::loadTickets,
                onSubmitTicket = viewModel::submitSupportTicket,
                onUpdateServerUrl = viewModel::updateServerBaseUrl,
                onLogout = viewModel::logout
            )
        }
    }
}
