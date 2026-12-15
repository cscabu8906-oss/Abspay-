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
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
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
    onPasswordLogin: (identifier: String, password: String) -> Unit,
    onRegisterUser: (fullName: String, shopName: String, mobile: String, email: String, password: String) -> Unit,
    onSendOtp: (channel: String, recipient: String) -> Unit,
    onVerifyOtp: (channel: String, recipient: String, otp: String, fullName: String) -> Unit,
    onSendResetOtp: (channel: String, recipient: String) -> Unit,
    onResetPassword: (channel: String, recipient: String, otp: String, newPassword: String, onDone: () -> Unit) -> Unit,
    onUpdateServerUrl: (String) -> Unit,
    onRefreshHealth: () -> Unit,
    onToggleDarkMode: (Boolean) -> Unit = {},
    onAdminLogin: (email: String, password: String, totpCode: String?) -> Unit = { _, _, _ -> }
) {
    var authTab by remember { mutableStateOf("signin") } // "signin", "signup", "otp", "forgot", "admin"

    // Password Sign-In state
    var loginIdentifier by remember { mutableStateOf("") }
    var loginPassword by remember { mutableStateOf("") }
    var showLoginPass by remember { mutableStateOf(false) }

    // Retailer Sign-Up state (Owner Name, Shop Name, Mobile Number, Email ID, Password)
    var signupName by remember { mutableStateOf("") }
    var signupShopName by remember { mutableStateOf("") }
    var signupMobile by remember { mutableStateOf("") }
    var signupEmail by remember { mutableStateOf("") }
    var signupPassword by remember { mutableStateOf("") }
    var showSignupPass by remember { mutableStateOf(false) }

    // OTP Login state
    var channel by remember { mutableStateOf("sms") }
    var recipient by remember { mutableStateOf("") }
    var fullName by remember { mutableStateOf("") }
    var otpCode by remember { mutableStateOf("") }

    // Forgot Password state
    var resetChannel by remember { mutableStateOf("sms") }
    var resetRecipient by remember { mutableStateOf("") }
    var resetOtp by remember { mutableStateOf("") }
    var resetNewPassword by remember { mutableStateOf("") }
    var showResetPass by remember { mutableStateOf(false) }

    // Master Admin login state
    var adminEmail by remember { mutableStateOf("") }
    var adminPassword by remember { mutableStateOf("") }
    var adminTotp by remember { mutableStateOf("") }
    var showAdminPass by remember { mutableStateOf(false) }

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
                                text = "ABSPAY RETAILER",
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

                    Row {
                        IconButton(
                            onClick = { onToggleDarkMode(!uiState.darkMode) },
                            modifier = Modifier
                                .minimumInteractiveComponentSize()
                                .testTag("login_theme_toggle")
                        ) {
                            Icon(
                                imageVector = if (uiState.darkMode) Icons.Default.LightMode else Icons.Default.DarkMode,
                                contentDescription = stringResource(id = R.string.theme_mode_label),
                                tint = Color.White
                            )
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
                }

                Spacer(modifier = Modifier.height(16.dp))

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

            // Auth Mode Switcher: Sign In | Sign Up | OTP Login | Forgot Password
            @OptIn(ExperimentalLayoutApi::class)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(
                    selected = authTab == "signin",
                    onClick = { authTab = "signin" },
                    label = { Text(stringResource(id = R.string.auth_tab_signin)) },
                    leadingIcon = { Icon(Icons.Default.Login, contentDescription = null) },
                    modifier = Modifier.testTag("auth_tab_signin")
                )
                FilterChip(
                    selected = authTab == "signup",
                    onClick = { authTab = "signup" },
                    label = { Text(stringResource(id = R.string.auth_tab_signup)) },
                    leadingIcon = { Icon(Icons.Default.PersonAdd, contentDescription = null) },
                    modifier = Modifier.testTag("auth_tab_signup")
                )
                FilterChip(
                    selected = authTab == "otp",
                    onClick = { authTab = "otp" },
                    label = { Text(stringResource(id = R.string.auth_tab_otp)) },
                    leadingIcon = { Icon(Icons.Default.Password, contentDescription = null) },
                    modifier = Modifier.testTag("auth_tab_otp")
                )
                FilterChip(
                    selected = authTab == "forgot",
                    onClick = { authTab = "forgot" },
                    label = { Text(stringResource(id = R.string.auth_tab_forgot)) },
                    leadingIcon = { Icon(Icons.Default.LockReset, contentDescription = null) },
                    modifier = Modifier.testTag("auth_tab_forgot")
                )
                FilterChip(
                    selected = authTab == "admin",
                    onClick = { authTab = "admin" },
                    label = { Text(stringResource(id = R.string.auth_tab_admin)) },
                    leadingIcon = { Icon(Icons.Default.AdminPanelSettings, contentDescription = null) },
                    modifier = Modifier.testTag("auth_tab_admin")
                )
            }

            Card(
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(20.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    when (authTab) {
                        "signin" -> {
                            Text(
                                text = stringResource(id = R.string.auth_signin_title),
                                style = MaterialTheme.typography.titleLarge
                            )
                            Text(
                                text = stringResource(id = R.string.auth_signin_subtitle),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )

                            OutlinedTextField(
                                value = loginIdentifier,
                                onValueChange = { loginIdentifier = it },
                                label = { Text(stringResource(id = R.string.label_mobile_or_email)) },
                                leadingIcon = { Icon(Icons.Default.Person, contentDescription = null) },
                                singleLine = true,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("signin_identifier_input")
                            )

                            OutlinedTextField(
                                value = loginPassword,
                                onValueChange = { loginPassword = it },
                                label = { Text(stringResource(id = R.string.label_password)) },
                                leadingIcon = { Icon(Icons.Default.Lock, contentDescription = null) },
                                trailingIcon = {
                                    IconButton(onClick = { showLoginPass = !showLoginPass }) {
                                        Icon(
                                            imageVector = if (showLoginPass) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                            contentDescription = "Toggle password visibility"
                                        )
                                    }
                                },
                                visualTransformation = if (showLoginPass) VisualTransformation.None else PasswordVisualTransformation(),
                                singleLine = true,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("signin_password_input")
                            )

                            Button(
                                onClick = { onPasswordLogin(loginIdentifier, loginPassword) },
                                enabled = !uiState.isBusy,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(50.dp)
                                    .testTag("signin_submit_button")
                            ) {
                                if (uiState.isBusy) {
                                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = Color.White)
                                } else {
                                    Text(stringResource(id = R.string.auth_tab_signin))
                                }
                            }

                            TextButton(
                                onClick = { authTab = "forgot" },
                                modifier = Modifier
                                    .align(Alignment.End)
                                    .testTag("forgot_password_link")
                            ) {
                                Text(stringResource(id = R.string.auth_tab_forgot))
                            }
                        }

                        "signup" -> {
                            Text(
                                text = stringResource(id = R.string.auth_signup_title),
                                style = MaterialTheme.typography.titleLarge
                            )
                            Text(
                                text = stringResource(id = R.string.auth_signup_subtitle),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )

                            OutlinedTextField(
                                value = signupName,
                                onValueChange = { signupName = it },
                                label = { Text(stringResource(id = R.string.label_name)) },
                                leadingIcon = { Icon(Icons.Default.Badge, contentDescription = null) },
                                singleLine = true,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("signup_name_input")
                            )

                            OutlinedTextField(
                                value = signupShopName,
                                onValueChange = { signupShopName = it },
                                label = { Text(stringResource(id = R.string.label_shop_name)) },
                                leadingIcon = { Icon(Icons.Default.Storefront, contentDescription = null) },
                                singleLine = true,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("signup_shop_input")
                            )

                            OutlinedTextField(
                                value = signupMobile,
                                onValueChange = { signupMobile = it },
                                label = { Text(stringResource(id = R.string.label_mobile_number)) },
                                leadingIcon = { Icon(Icons.Default.PhoneAndroid, contentDescription = null) },
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                                singleLine = true,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("signup_mobile_input")
                            )

                            OutlinedTextField(
                                value = signupEmail,
                                onValueChange = { signupEmail = it },
                                label = { Text(stringResource(id = R.string.label_email_id)) },
                                leadingIcon = { Icon(Icons.Default.Email, contentDescription = null) },
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                                singleLine = true,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("signup_email_input")
                            )

                            OutlinedTextField(
                                value = signupPassword,
                                onValueChange = { signupPassword = it },
                                label = { Text(stringResource(id = R.string.label_password_min8)) },
                                leadingIcon = { Icon(Icons.Default.Lock, contentDescription = null) },
                                trailingIcon = {
                                    IconButton(onClick = { showSignupPass = !showSignupPass }) {
                                        Icon(
                                            imageVector = if (showSignupPass) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                            contentDescription = "Toggle password visibility"
                                        )
                                    }
                                },
                                visualTransformation = if (showSignupPass) VisualTransformation.None else PasswordVisualTransformation(),
                                singleLine = true,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("signup_password_input")
                            )

                            Button(
                                onClick = { onRegisterUser(signupName, signupShopName, signupMobile, signupEmail, signupPassword) },
                                enabled = !uiState.isBusy,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(50.dp)
                                    .testTag("signup_submit_button")
                            ) {
                                if (uiState.isBusy) {
                                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = Color.White)
                                } else {
                                    Text(stringResource(id = R.string.btn_create_account))
                                }
                            }
                        }

                        "otp" -> {
                            Text(
                                text = stringResource(id = R.string.login_title),
                                style = MaterialTheme.typography.titleLarge
                            )
                            Text(
                                text = stringResource(id = R.string.login_subtitle),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )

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

                            OutlinedTextField(
                                value = fullName,
                                onValueChange = { fullName = it },
                                label = { Text(stringResource(id = R.string.label_full_name)) },
                                singleLine = true,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("full_name_input")
                            )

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
                                HorizontalDivider()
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

                        "forgot" -> {
                            Text(
                                text = stringResource(id = R.string.auth_forgot_title),
                                style = MaterialTheme.typography.titleLarge
                            )
                            Text(
                                text = stringResource(id = R.string.auth_forgot_subtitle),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )

                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                FilterChip(
                                    selected = resetChannel == "sms",
                                    onClick = { resetChannel = "sms" },
                                    label = { Text(stringResource(id = R.string.channel_sms)) },
                                    leadingIcon = { Icon(Icons.Default.Sms, contentDescription = null) },
                                    modifier = Modifier.testTag("reset_channel_sms")
                                )
                                FilterChip(
                                    selected = resetChannel == "email",
                                    onClick = { resetChannel = "email" },
                                    label = { Text(stringResource(id = R.string.channel_email)) },
                                    leadingIcon = { Icon(Icons.Default.Email, contentDescription = null) },
                                    modifier = Modifier.testTag("reset_channel_email")
                                )
                            }

                            OutlinedTextField(
                                value = resetRecipient,
                                onValueChange = { resetRecipient = it },
                                label = { Text(stringResource(id = R.string.label_mobile_or_email)) },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(
                                    keyboardType = if (resetChannel == "sms") KeyboardType.Phone else KeyboardType.Email
                                ),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("reset_recipient_input")
                            )

                            Button(
                                onClick = { onSendResetOtp(resetChannel, resetRecipient) },
                                enabled = !uiState.isBusy && uiState.otpCooldownSeconds == 0,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(50.dp)
                                    .testTag("send_reset_otp_button")
                            ) {
                                val txt = if (uiState.otpCooldownSeconds > 0) {
                                    "Resend in ${uiState.otpCooldownSeconds}s"
                                } else {
                                    stringResource(id = R.string.btn_send_otp)
                                }
                                Text(txt)
                            }

                            if (uiState.resetOtpSent) {
                                HorizontalDivider()
                                OutlinedTextField(
                                    value = resetOtp,
                                    onValueChange = { if (it.length <= 6) resetOtp = it },
                                    label = { Text(stringResource(id = R.string.label_enter_otp)) },
                                    singleLine = true,
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("reset_otp_input")
                                )

                                OutlinedTextField(
                                    value = resetNewPassword,
                                    onValueChange = { resetNewPassword = it },
                                    label = { Text(stringResource(id = R.string.label_new_password)) },
                                    leadingIcon = { Icon(Icons.Default.Lock, contentDescription = null) },
                                    trailingIcon = {
                                        IconButton(onClick = { showResetPass = !showResetPass }) {
                                            Icon(
                                                imageVector = if (showResetPass) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                                contentDescription = "Toggle password visibility"
                                            )
                                        }
                                    },
                                    visualTransformation = if (showResetPass) VisualTransformation.None else PasswordVisualTransformation(),
                                    singleLine = true,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("reset_new_password_input")
                                )

                                Button(
                                    onClick = {
                                        onResetPassword(resetChannel, resetRecipient, resetOtp, resetNewPassword) {
                                            authTab = "signin"
                                            resetOtp = ""
                                            resetNewPassword = ""
                                        }
                                    },
                                    enabled = !uiState.isBusy && resetOtp.length == 6 && resetNewPassword.length >= 8,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(50.dp)
                                        .testTag("submit_reset_password_button")
                                ) {
                                    Text(stringResource(id = R.string.btn_reset_password))
                                }
                            }
                        }

                        "admin" -> {
                            Text(
                                text = stringResource(id = R.string.admin_panel_title),
                                style = MaterialTheme.typography.titleLarge
                            )
                            Text(
                                text = stringResource(id = R.string.admin_login_subtitle),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )

                            OutlinedTextField(
                                value = adminEmail,
                                onValueChange = { adminEmail = it },
                                label = { Text(stringResource(id = R.string.label_email_id)) },
                                leadingIcon = { Icon(Icons.Default.AdminPanelSettings, contentDescription = null) },
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                                singleLine = true,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("admin_email_input")
                            )

                            OutlinedTextField(
                                value = adminPassword,
                                onValueChange = { adminPassword = it },
                                label = { Text(stringResource(id = R.string.label_password)) },
                                leadingIcon = { Icon(Icons.Default.Lock, contentDescription = null) },
                                trailingIcon = {
                                    IconButton(onClick = { showAdminPass = !showAdminPass }) {
                                        Icon(
                                            imageVector = if (showAdminPass) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                            contentDescription = "Toggle password visibility"
                                        )
                                    }
                                },
                                visualTransformation = if (showAdminPass) VisualTransformation.None else PasswordVisualTransformation(),
                                singleLine = true,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("admin_password_input")
                            )

                            OutlinedTextField(
                                value = adminTotp,
                                onValueChange = { adminTotp = it },
                                label = { Text(stringResource(id = R.string.label_2fa_code)) },
                                leadingIcon = { Icon(Icons.Default.VerifiedUser, contentDescription = null) },
                                singleLine = true,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("admin_totp_input")
                            )

                            Button(
                                onClick = { onAdminLogin(adminEmail, adminPassword, adminTotp) },
                                enabled = !uiState.isBusy,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(50.dp)
                                    .testTag("admin_signin_submit_button")
                            ) {
                                if (uiState.isBusy) {
                                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = Color.White)
                                } else {
                                    Text("Sign In to Master Admin")
                                }
                            }
                        }
                    }
                }
            }

            Surface(
                shape = RoundedCornerShape(14.dp),
                color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.65f),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = stringResource(id = R.string.retailer_only_notice),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(14.dp)
                )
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
                    text = "Point ABSPAY Android to your centralized Hostinger VPS API URL (e.g., https://www.abspay.tech/api/v1/ or http://10.0.2.2:4000/api/v1/).",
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
