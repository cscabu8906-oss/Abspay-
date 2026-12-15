package com.example

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.example.ui.*
import com.example.ui.theme.AbspayTheme
import com.example.util.LocaleHelper

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            val viewModel: AbspayViewModel = viewModel()
            val uiState by viewModel.uiState.collectAsStateWithLifecycle()
            var showSplash by remember { mutableStateOf(true) }

            val baseContext = LocalContext.current
            val localizedContext = remember(uiState.language, baseContext) {
                LocaleHelper.localizedContext(baseContext, uiState.language)
            }

            CompositionLocalProvider(LocalContext provides localizedContext) {
                AbspayTheme {
                    if (showSplash) {
                        SplashScreen(onSplashComplete = { showSplash = false })
                    } else {
                        when (uiState.sessionState) {
                            AuthSessionState.Loading -> SplashScreen(onSplashComplete = {})
                            AuthSessionState.Unauthenticated -> LoginScreen(
                                uiState = uiState,
                                onLanguageSelected = viewModel::setLanguage,
                                onSendOtp = viewModel::sendOtp,
                                onVerifyOtp = viewModel::verifyOtp,
                                onUpdateServerUrl = viewModel::updateServerBaseUrl,
                                onRefreshHealth = viewModel::checkServerHealth
                            )
                            AuthSessionState.Authenticated -> AbspayMainShell(
                                uiState = uiState,
                                viewModel = viewModel
                            )
                        }
                    }
                }
            }
        }
    }
}
