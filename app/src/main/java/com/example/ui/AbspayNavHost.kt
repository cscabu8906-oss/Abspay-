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
import androidx.compose.ui.Alignment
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
import com.example.ui.admin.AdminShellScreen

private val ADMIN_ROLES = setOf("super_admin", "admin", "finance_manager", "support_manager", "api_manager")

object AbspayRoutes {
    const val HOME = "home"
    const val RECHARGE = "recharge/{service}"
    const val RETAILER = "retailer"
    const val WALLET = "wallet"
    const val ACCOUNT = "account"
    const val LOGIN = "login"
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

    if (uiState.sessionState == AuthSessionState.Loading) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator()
        }
        return
    }

    val isAuthenticated = uiState.sessionState == AuthSessionState.Authenticated
    val isAdminRole = uiState.profile?.role in ADMIN_ROLES

    if (isAuthenticated && isAdminRole) {
        AdminShellScreen(uiState = uiState, viewModel = viewModel)
        return
    }

    val navItems = if (isAuthenticated) {
        listOf(
            Triple(AbspayRoutes.HOME, R.string.nav_home, Icons.Default.Home),
            Triple("recharge/default", R.string.nav_recharge, Icons.Default.Bolt),
            Triple(AbspayRoutes.RETAILER, R.string.nav_retailer, Icons.Default.Storefront),
            Triple(AbspayRoutes.WALLET, R.string.nav_wallet, Icons.Default.AccountBalanceWallet),
            Triple(AbspayRoutes.ACCOUNT, R.string.nav_account, Icons.Default.ManageAccounts)
        )
    } else {
        listOf(
            Triple(AbspayRoutes.HOME, R.string.nav_home, Icons.Default.Home),
            Triple(AbspayRoutes.LOGIN, R.string.auth_tab_signin, Icons.Default.LockOpen)
        )
    }

    BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
        val useRail = maxWidth >= 700.dp

        if (useRail) {
            Row(modifier = Modifier.fillMaxSize()) {
                if (currentRoute != AbspayRoutes.LOGIN || !isAuthenticated) {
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
                }
                Box(modifier = Modifier.weight(1f).statusBarsPadding()) {
                    AbspayNavGraph(navController, uiState, viewModel)
                }
            }
        } else {
            Scaffold(
                contentWindowInsets = WindowInsets.safeDrawing,
                bottomBar = {
                    if (currentRoute != AbspayRoutes.LOGIN || !isAuthenticated) {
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
    val isAuthenticated = uiState.sessionState == AuthSessionState.Authenticated

    @Composable
    fun PrivateLoginGate() {
        LoginScreen(
            uiState = uiState,
            onLanguageSelected = viewModel::setLanguage,
            onPasswordLogin = viewModel::loginWithPassword,
            onRegisterUser = viewModel::registerUser,
            onSendOtp = viewModel::sendOtp,
            onVerifyOtp = viewModel::verifyOtp,
            onSendResetOtp = viewModel::sendPasswordResetOtp,
            onResetPassword = viewModel::resetPasswordWithOtp,
            onUpdateServerUrl = viewModel::updateServerBaseUrl,
            onRefreshHealth = viewModel::checkServerHealth,
            onToggleDarkMode = viewModel::setDarkMode,
            onAdminLogin = viewModel::loginAsAdmin
        )
    }

    NavHost(navController = navController, startDestination = AbspayRoutes.HOME) {
        composable(AbspayRoutes.HOME) {
            HomeScreen(
                uiState = uiState,
                onServiceSelected = { svc ->
                    viewModel.clearMessages()
                    if (isAuthenticated) {
                        navController.navigate("recharge/$svc")
                    } else {
                        navController.navigate(AbspayRoutes.LOGIN)
                    }
                },
                onAddMoneyClick = {
                    viewModel.clearMessages()
                    if (isAuthenticated) {
                        navController.navigate(AbspayRoutes.WALLET)
                    } else {
                        navController.navigate(AbspayRoutes.LOGIN)
                    }
                },
                onLoginClick = {
                    viewModel.clearMessages()
                    navController.navigate(AbspayRoutes.LOGIN)
                },
                onNotificationsClick = {
                    viewModel.clearMessages()
                    if (isAuthenticated) {
                        navController.navigate(AbspayRoutes.ACCOUNT)
                    } else {
                        navController.navigate(AbspayRoutes.LOGIN)
                    }
                },
                onRefresh = {
                    viewModel.loadWebsiteBootstrap()
                    if (isAuthenticated) {
                        viewModel.refreshDashboard()
                    }
                }
            )
        }
        composable(AbspayRoutes.RECHARGE) { entry ->
            if (!isAuthenticated) {
                PrivateLoginGate()
            } else {
                val svc = entry.arguments?.getString("service") ?: "default"
                RechargeScreen(
                    uiState = uiState,
                    initialServiceCode = if (svc == "default") "" else svc,
                    onSubmitRecharge = viewModel::submitMobileOrDthRecharge,
                    onFetchBill = viewModel::fetchBbpsBill,
                    onPayBill = viewModel::payBbpsBill
                )
            }
        }
        composable(AbspayRoutes.RETAILER) {
            if (!isAuthenticated) {
                PrivateLoginGate()
            } else {
                RetailerHubScreen(
                    uiState = uiState,
                    onLoadRetailer = {
                        viewModel.loadRetailerOverview()
                        viewModel.loadCommissionSummary()
                    },
                    onUpdateShopDetails = viewModel::updateRetailerShopDetails,
                    onRequestSettlement = viewModel::requestSettlement,
                    onOpenLogin = { navController.navigate(AbspayRoutes.LOGIN) }
                )
            }
        }
        composable(AbspayRoutes.WALLET) {
            if (!isAuthenticated) {
                PrivateLoginGate()
            } else {
                Column(modifier = Modifier.fillMaxSize()) {
                    var showHistory by remember { mutableStateOf(false) }
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        FilterChip(selected = !showHistory, onClick = { showHistory = false }, label = { Text("Wallet & Ledger") })
                        FilterChip(selected = showHistory, onClick = { showHistory = true }, label = { Text("Reports & Receipts") })
                    }
                    if (!showHistory) {
                        WalletScreen(
                            uiState = uiState,
                            onRefreshWallet = viewModel::loadWallet,
                            onExportWallet = viewModel::exportWalletReport,
                            onInitiateTopup = viewModel::initiateWalletTopup
                        )
                    } else {
                        TransactionsScreen(
                            uiState = uiState,
                            onLoadTransactions = viewModel::loadTransactions,
                            onExportTransactions = viewModel::exportTransactionReport,
                            onDownloadReceipt = viewModel::downloadAndShareReceipt
                        )
                    }
                }
            }
        }
        composable(AbspayRoutes.ACCOUNT) {
            if (!isAuthenticated) {
                PrivateLoginGate()
            } else {
                SettingsScreen(
                    uiState = uiState,
                    onLanguageSelected = viewModel::setLanguage,
                    onLoadDevices = viewModel::loadDevices,
                    onRevokeDevice = viewModel::revokeDevice,
                    onLoadNotifications = viewModel::loadNotifications,
                    onLoadTickets = viewModel::loadTickets,
                    onSubmitTicket = viewModel::submitSupportTicket,
                    onUpdateServerUrl = viewModel::updateServerBaseUrl,
                    onLogout = viewModel::logout,
                    onToggleDarkMode = viewModel::setDarkMode
                )
            }
        }
        composable(AbspayRoutes.LOGIN) {
            LaunchedEffect(uiState.sessionState) {
                if (uiState.sessionState == AuthSessionState.Authenticated) {
                    navController.navigate(AbspayRoutes.HOME) {
                        popUpTo(AbspayRoutes.HOME) { inclusive = true }
                    }
                }
            }
            PrivateLoginGate()
        }
    }
}
