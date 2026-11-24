# Android APK signing

The Android workflow builds a signed release APK, uploads it as an artifact, and publishes `Mediveu-ERP.apk` to the latest GitHub release. Configure all four GitHub Actions secrets to use the persistent production key: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD`. The workflow decodes the keystore outside the repository and Gradle signs the release variant with it.

If any secret is missing, CI uses `app/mediveu-fallback.keystore` so builds remain installable and repeatably signed. This fallback private key is committed to the repository and is therefore not a production secret; anyone with repository access can extract it and sign an app update. Configure the four GitHub secrets before distributing production APKs. Never replace a signing key after distribution if users need seamless over-install updates.

Each CI run increments `versionCode` using the GitHub run number and attempt; local builds use a timestamp-based code. APKs already distributed with the previous ephemeral debug certificate cannot be updated with this new release key: Android may require one uninstall when switching certificates, which can erase app-local data. Subsequent APKs signed with the same configured key install over one another.
