# Keep WebView JavaScript bridge interfaces and annotated methods
-keepattributes JavascriptInterface,AnnotationDefault,*Annotation*
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.spacetotech.serverctl.MainActivity$SSHBridge { *; }
-keep class com.spacetotech.serverctl.MainActivity$BackupBridge { *; }
-keep class com.spacetotech.serverctl.MainActivity$AppLockBridge { *; }
-keep class com.spacetotech.serverctl.MainActivity$ThemeBridge { *; }
-keep class com.spacetotech.serverctl.MainActivity$AiChatBridge { *; }
-keep class com.spacetotech.serverctl.AiChatHelper { *; }

# JSch loads ciphers, KEX, MACs, signatures, and key formats via reflection
-keep class com.jcraft.jsch.** { *; }
-dontwarn com.jcraft.jsch.**

# BouncyCastle provider classes referenced reflectively by JSch / JCA
-keep class org.bouncycastle.jce.provider.** { *; }
-keep class org.bouncycastle.jcajce.** { *; }
-keep class org.bouncycastle.crypto.** { *; }
-keep class org.bouncycastle.math.** { *; }
-keep class org.bouncycastle.asn1.** { *; }
-keep class org.bouncycastle.util.** { *; }
-dontwarn org.bouncycastle.**

# AndroidX Biometric
-keep class androidx.biometric.** { *; }
