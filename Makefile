.PHONY: apk release debug clean

GRADLE_DETECT = \
	export ANDROID_HOME=$${ANDROID_HOME:-$$HOME/Library/Android/sdk}; \
	export JAVA_HOME=$${JAVA_HOME:-$$(/usr/libexec/java_home -v 17 2>/dev/null || echo /opt/homebrew/opt/openjdk@17)}; \
	export PATH="$$JAVA_HOME/bin:$$PATH"; \
	GRADLE_BIN=$$(command -v gradle || ls /opt/homebrew/bin/gradle 2>/dev/null || find "$$HOME/.gradle/wrapper/dists" -name gradle -type f 2>/dev/null | head -n 1); \
	if [ -z "$$GRADLE_BIN" ]; then echo "Gradle binary not found" >&2; exit 1; fi

apk: release

release:
	@$(GRADLE_DETECT); \
	"$$GRADLE_BIN" assembleRelease; \
	APK_PATH=$$(find app/build/outputs/apk/release -maxdepth 1 -name 'ServerCTL-v*.apk' | head -n 1); \
	if [ -z "$$APK_PATH" ]; then echo "Release APK not found" >&2; exit 1; fi; \
	rm -f ServerCTL-*.apk; \
	cp "$$APK_PATH" .; \
	echo "Built $$(basename "$$APK_PATH") successfully!"

debug:
	@$(GRADLE_DETECT); \
	"$$GRADLE_BIN" assembleDebug; \
	APK_PATH=$$(find app/build/outputs/apk/debug -maxdepth 1 -name 'ServerCTL-v*-debug.apk' | head -n 1); \
	if [ -z "$$APK_PATH" ]; then echo "Debug APK not found" >&2; exit 1; fi; \
	cp "$$APK_PATH" .; \
	echo "Built $$(basename "$$APK_PATH") successfully!"

clean:
	rm -rf .gradle build app/build ServerCTL-*.apk
