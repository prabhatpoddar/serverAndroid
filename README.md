# ServerCTL for Android

Android companion app for ServerCTL (`com.spacetotech.serverctl`), using a WebView UI backed by a native JSch SSH bridge (`AndroidSSH`).

## Prerequisites

- Android SDK (`ANDROID_HOME`, defaults to `$HOME/Library/Android/sdk`)
- JDK 17
- Gradle (8.x+)

## Versioning & Build

App version (`versionCode` and `versionName`) is resolved automatically in `app/build.gradle`:

- From an exact semver git tag on `HEAD` (e.g. `v1.2.0` -> `1.2.0`)
- Or automatically incremented from the latest `vX.Y.Z` tag + commits ahead (or `1.0.<commitCount>` before the first semver tag)
- Or explicitly overridden with `-PversionName=1.2.0 -PversionCode=20`

Build the versioned release APK (`ServerCTL-v<version>.apk`):

```bash
make apk
```

Or run Gradle directly:

```bash
gradle assembleRelease   # outputs app/build/outputs/apk/release/ServerCTL-v<version>.apk
gradle assembleDebug     # outputs app/build/outputs/apk/debug/ServerCTL-v<version>-debug.apk
```

For production release signing (required so Google Play Protect and Android security scanners do not block the APK as debug-signed), generate a keystore once with:

```bash
make keystore
```

Or supply `RELEASE_STORE_FILE`, `RELEASE_STORE_PASSWORD`, `RELEASE_KEY_ALIAS`, and `RELEASE_KEY_PASSWORD` via `keystore.properties` (gitignored), Gradle properties, environment variables, or GitHub Actions secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`). Release builds (`assembleRelease` / `bundleRelease`) refuse to fall back to the Android debug key.

## License

Licensed under the [MIT License](LICENSE).
