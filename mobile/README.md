# 一杆入袋 · PRO POOL — Mobile (Android Capacitor)

Android APK wrapper around the standalone web build (`dist/pro-pool.html`).
Runs the exact same WebGL2 3D 8-ball pool game as <https://www.xingshuwen.com/games/pool/>
offline in a native Android shell, with online 2-player rooms connecting to
`wss://www.xingshuwen.com/pool-ws/`.

## Download

Prebuilt signed APKs are attached to GitHub Releases:
<https://github.com/XingS117/pro-pool/releases/latest>

- File: `PRO-POOL-1.3.0-android.apk` (Android 7.0+ / API 24+, signed with project release key)
- For iPhone / iPad and HarmonyOS, open <https://www.xingshuwen.com/games/pool/> in your browser and choose **Add to Home Screen / Install app** (PWA).

## Build from source

Requirements: Node.js 22+, JDK 21, Android SDK (API 36).

```bash
# 1. Build the single-file web bundle from the repository root
node scripts/build-standalone.mjs

# 2. Sync web assets into Capacitor Android
cd mobile
npm install
npm run sync:android

# 3. Build APK with Gradle (set PRO_POOL_KEYSTORE_* env vars for release signing)
cd android
./gradlew assembleRelease
```

`.github/workflows/android-build.yml` builds and verifies the signed APK on `ubuntu-latest`
(via `workflow_dispatch` or `android-v*` tags) and attaches it to a GitHub Release.
