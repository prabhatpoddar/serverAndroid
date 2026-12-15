.PHONY: apk release bundle debug keystore clean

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
	APKSIGNER=$$(find "$$ANDROID_HOME/build-tools" -name apksigner -type f 2>/dev/null | sort -V | tail -n 1); \
	if [ -n "$$APKSIGNER" ]; then "$$APKSIGNER" verify --verbose --min-sdk-version 24 "$$APK_PATH"; fi; \
	rm -f ServerCTL-*.apk; \
	cp "$$APK_PATH" .; \
	echo "Built $$(basename "$$APK_PATH") successfully!"

bundle:
	@$(GRADLE_DETECT); \
	"$$GRADLE_BIN" bundleRelease; \
	echo "Built release AAB in app/build/outputs/bundle/release/"

keystore:
	@if [ -f release.keystore ] || [ -f keystore.properties ]; then \
		echo "release.keystore or keystore.properties already exists. Refusing to overwrite." >&2; \
		exit 1; \
	fi; \
	export JAVA_HOME=$${JAVA_HOME:-$$(/usr/libexec/java_home -v 17 2>/dev/null || echo /opt/homebrew/opt/openjdk@17)}; \
	export PATH="$$JAVA_HOME/bin:$$PATH"; \
	read -r -s -p "Enter keystore password (min 6 chars): " PASS; echo; \
	if [ $${#PASS} -lt 6 ]; then echo "Password must be at least 6 characters." >&2; exit 1; fi; \
	keytool -genkeypair -v \
		-keystore release.keystore \
		-storetype PKCS12 \
		-alias serverctl \
		-keyalg RSA \
		-keysize 4096 \
		-validity 10000 \
		-storepass "$$PASS" \
		-keypass "$$PASS" \
		-dname "CN=ServerCTL, O=Spacetotech, C=US"; \
	printf 'RELEASE_STORE_FILE=release.keystore\nRELEASE_STORE_PASSWORD=%s\nRELEASE_KEY_ALIAS=serverctl\nRELEASE_KEY_PASSWORD=%s\n' "$$PASS" "$$PASS" > keystore.properties; \
	chmod 600 release.keystore keystore.properties; \
	echo "Created release.keystore and keystore.properties (both gitignored). Keep a secure backup of release.keystore!"

debug:
	@$(GRADLE_DETECT); \
	"$$GRADLE_BIN" assembleDebug; \
	APK_PATH=$$(find app/build/outputs/apk/debug -maxdepth 1 -name 'ServerCTL-v*-debug.apk' | head -n 1); \
	if [ -z "$$APK_PATH" ]; then echo "Debug APK not found" >&2; exit 1; fi; \
	cp "$$APK_PATH" .; \
	echo "Built $$(basename "$$APK_PATH") successfully!"

clean:
	rm -rf .gradle build app/build ServerCTL-*.apk
