.PHONY: apk clean

apk:
	@export ANDROID_HOME=$${ANDROID_HOME:-$$HOME/Library/Android/sdk}; \
	export JAVA_HOME=$${JAVA_HOME:-$$(/usr/libexec/java_home -v 17 2>/dev/null || echo /opt/homebrew/opt/openjdk@17)}; \
	export PATH="$$JAVA_HOME/bin:$$PATH"; \
	GRADLE_BIN=$$(command -v gradle || echo /opt/homebrew/bin/gradle); \
	"$$GRADLE_BIN" assembleDebug
	cp app/build/outputs/apk/debug/app-debug.apk ServerCTL-v1.0.0.apk
	@echo "Built ServerCTL-v1.0.0.apk successfully!"

clean:
	rm -rf .gradle build app/build ServerCTL-v1.0.0.apk
