# SyriaHC Android app

The app shows the platform (app.syriahc.com) full screen as a **Trusted Web Activity**: Chrome runs the pages, so sign-in, notifications, uploads and downloads behave exactly as on the website. Every change to the platform reaches the app at once; a new app version is only needed for a new icon, name or Android setting.

- Package: `com.syriahc.app`, name "صحة تك | SyriaHC", Android 7.0 (API 24) and newer, target API 36.
- Generated with Bubblewrap 1.27.0 (`twa-manifest.json` holds its settings).
- Second trusted site: `syriahc.com` (the directory of hospitals, labs and pharmacies opens inside the app too).

## How Android trusts the site

Both sites publish `/.well-known/assetlinks.json` (source: `platform/public/.well-known/assetlinks.json`; the platform serves it from `src/pages.js`, the website build copies it in `scripts/build.mjs`). It names the package and the SHA-256 fingerprints of the signing certificates. Without a matching fingerprint the app still works, but shows an address bar like a browser tab.

When the app is in Google Play with **Play App Signing**, Google signs the copies people install with its own key. Then add Google's fingerprint (Play Console → the app → Test and release → App integrity → App signing key certificate → SHA-256) to `sha256_cert_fingerprints`, next to ours, and deploy.

## Signing key

The upload key is **not** in this repository: it is on the operator's PC in `%USERPROFILE%\Documents\SyriaHC-App\syriahc-upload.jks`, alias `syriahc`, password in `LIESMICH.txt` next to it. Keep a second copy somewhere safe. Its SHA-256 fingerprint is
`D4:4C:CF:2F:FF:EA:04:33:14:C0:81:C0:F4:E7:6D:FE:D7:B5:85:90:23:AB:76:63:E0:CB:89:4C:8A:59:9D:55`.

## Build

Needs JDK 17 and the Android SDK (`platforms;android-36`, `build-tools;35.0.0`).

```sh
export JAVA_HOME="/c/Program Files/Microsoft/jdk-17.0.7.7-hotspot"
export ANDROID_HOME="$LOCALAPPDATA/Android/Sdk"
cd android && ./gradlew assembleRelease bundleRelease
```

Then sign (the password is asked for):

```sh
BT="$ANDROID_HOME/build-tools/35.0.0"; KEY=~/Documents/SyriaHC-App/syriahc-upload.jks
"$BT/zipalign" -f -p 4 app/build/outputs/apk/release/app-release-unsigned.apk syriahc.apk
"$BT/apksigner.bat" sign --ks "$KEY" --ks-key-alias syriahc syriahc.apk          # for installing directly on a phone
"$JAVA_HOME/bin/jarsigner" -keystore "$KEY" -signedjar syriahc.aab app/build/outputs/bundle/release/app-release.aab syriahc   # for Google Play
```

For a new version raise `appVersionCode` (and `appVersionName`) in `twa-manifest.json` and `app/build.gradle`.
