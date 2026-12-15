# ABSPAY Android Production APK & Signed AAB Build Guide

## 1. Prerequisites
1. Configure your Hostinger VPS URL in `.env` or directly inside the app's **Server Endpoint** dialog (defaults to `https://www.abspay.tech/api/v1/`).
2. Download `google-services.json` from Firebase Console **strictly for FCM Push Notifications** and place it in `app/google-services.json`. Do not enable Firestore or Firebase Auth.

## 2. Generate Upload Keystore (First Time Only)
```bash
keytool -genkey -v -keystore my-upload-key.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
```

## 3. Build Release APK & Signed Android App Bundle (AAB)
```bash
export KEYSTORE_PATH="$(pwd)/my-upload-key.jks"
export STORE_PASSWORD="YOUR_STORE_PASSWORD"
export KEY_PASSWORD="YOUR_KEY_PASSWORD"

# Build signed release AAB for Google Play Store
./gradlew :app:bundleRelease

# Build signed release APK for direct distribution
./gradlew :app:assembleRelease
```

Outputs:
- Signed AAB: `app/build/outputs/bundle/release/app-release.aab`
- Signed APK: `app/build/outputs/apk/release/app-release.apk`
