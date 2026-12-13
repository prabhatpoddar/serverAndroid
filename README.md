# ServerCTL for Android

Android companion app for ServerCTL (`com.spacetotech.serverctl`), using a WebView UI backed by a native JSch SSH bridge (`AndroidSSH`).

## Prerequisites

- Android SDK (`ANDROID_HOME`, defaults to `$HOME/Library/Android/sdk`)
- JDK 17
- Gradle (8.x)

## Build

```bash
make apk
```

Or run Gradle directly:

```bash
gradle assembleDebug
```

The debug APK is written to `app/build/outputs/apk/debug/app-debug.apk` (and copied to `ServerCTL-v1.0.0.apk` when using `make apk`).

## License

Licensed under the [MIT License](LICENSE).
# serverAndroid
