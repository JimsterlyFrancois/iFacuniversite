export function configureGroovyReleaseGradle(source) {
  if (typeof source !== "string" || !source.trim()) throw new Error("empty_gradle_file");
  if (source.includes("ifacRelease")) throw new Error("release_signing_already_configured");
  if (!/android\s*\{/.test(source)) throw new Error("android_block_not_found");
  if (!/defaultConfig\s*\{/.test(source)) throw new Error("default_config_block_not_found");
  if (!/buildTypes\s*\{\s*release\s*\{/.test(source)) throw new Error("release_build_type_not_found");

  let result = source.replace(/android\s*\{/, `android {
    signingConfigs {
        ifacRelease {
            storeFile file(System.getenv("ANDROID_KEYSTORE_PATH"))
            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
            keyAlias System.getenv("ANDROID_KEY_ALIAS")
            keyPassword System.getenv("ANDROID_KEY_PASSWORD")
        }
    }`);

  result = result.replace(/defaultConfig\s*\{/, `defaultConfig {
        def ifacVersionCode = System.getenv("ANDROID_VERSION_CODE")
        if (!(ifacVersionCode ==~ /[1-9][0-9]*/)) {
            throw new GradleException("ANDROID_VERSION_CODE must be a positive integer.")
        }
        def ifacVersionName = System.getenv("ANDROID_VERSION_NAME")
        if (!ifacVersionName?.trim()) {
            throw new GradleException("ANDROID_VERSION_NAME is required.")
        }
        versionCode ifacVersionCode.toInteger()
        versionName ifacVersionName`);

  result = result.replace(/buildTypes\s*\{\s*release\s*\{/, `buildTypes {
        release {
            signingConfig signingConfigs.ifacRelease`);
  return result;
}

export function configureKotlinReleaseGradle(source) {
  if (typeof source !== "string" || !source.trim()) throw new Error("empty_gradle_file");
  if (source.includes("ifacRelease")) throw new Error("release_signing_already_configured");
  if (!/android\s*\{/.test(source)) throw new Error("android_block_not_found");
  if (!/defaultConfig\s*\{/.test(source)) throw new Error("default_config_block_not_found");
  if (!/buildTypes\s*\{\s*getByName\("release"\)\s*\{/.test(source)) {
    throw new Error("release_build_type_not_found");
  }

  let result = source.replace(/android\s*\{/, `android {
    signingConfigs {
        create("ifacRelease") {
            storeFile = file(System.getenv("ANDROID_KEYSTORE_PATH"))
            storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
            keyAlias = System.getenv("ANDROID_KEY_ALIAS")
            keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
        }
    }`);

  result = result.replace(/defaultConfig\s*\{/, `defaultConfig {
        val ifacVersionCode = System.getenv("ANDROID_VERSION_CODE")
            ?: throw GradleException("ANDROID_VERSION_CODE is required.")
        if (!ifacVersionCode.matches(Regex("[1-9][0-9]*"))) {
            throw GradleException("ANDROID_VERSION_CODE must be a positive integer.")
        }
        val ifacVersionName = System.getenv("ANDROID_VERSION_NAME")?.takeIf { it.isNotBlank() }
            ?: throw GradleException("ANDROID_VERSION_NAME is required.")
        versionCode = ifacVersionCode.toInt()
        versionName = ifacVersionName`);

  result = result.replace(
    /buildTypes\s*\{\s*getByName\("release"\)\s*\{/,
    `buildTypes {
        getByName("release") {
            signingConfig = signingConfigs.getByName("ifacRelease")`
  );
  return result;
}
