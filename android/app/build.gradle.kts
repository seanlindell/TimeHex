import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// The Play upload key, described by a properties file outside the checkout so that
// every worktree finds it (android/README.md, "Releasing to Google Play"). Without
// one, release builds still work but come out unsigned.
val uploadKeyFile: File = file(
    providers.environmentVariable("TIMEHEX_ANDROID_UPLOAD_KEY")
        .getOrElse("${System.getProperty("user.home")}/.timehex/android-upload.properties"),
)
val uploadKey: Properties? = providers.fileContents(layout.projectDirectory.file(uploadKeyFile.path))
    .asText.orNull?.let { text -> Properties().apply { load(text.reader()) } }

android {
    namespace = "net.timehex.app"
    // The current AndroidX artifacts are built against 37.2; targetSdk stays at
    // 36 until the app has been checked against 37's behaviour changes.
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }

    defaultConfig {
        applicationId = "net.timehex.app"
        minSdk = 26
        targetSdk = 36
        // Google Play refuses a versionCode it has seen: raise it for every upload.
        versionCode = 3
        versionName = "0.1.0"
    }

    signingConfigs {
        uploadKey?.let { key ->
            fun value(name: String) =
                requireNotNull(key.getProperty(name)) { "$uploadKeyFile has no $name" }
            create("upload") {
                // Relative to the properties file.
                storeFile = uploadKeyFile.resolveSibling(value("storeFile"))
                storePassword = value("storePassword")
                keyAlias = value("keyAlias")
                // keytool's PKCS12 keystores use one password for both.
                keyPassword = key.getProperty("keyPassword") ?: value("storePassword")
            }
        }
    }

    buildTypes {
        debug {
            // Debug builds fall back to the host's `pnpm dev` (see ApiEnvironment).
            buildConfigField("String", "DEFAULT_SERVER", "\"http://10.0.2.2:3000\"")
            buildConfigField("String", "DEFAULT_SERVER_SUMMARY", "\"The local development server debug builds start on.\"")
        }
        release {
            signingConfig = signingConfigs.findByName("upload")
            buildConfigField("String", "DEFAULT_SERVER", "\"https://timehex.net\"")
            buildConfigField("String", "DEFAULT_SERVER_SUMMARY", "\"The hosted TimeHex service.\"")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    lint {
        abortOnError = true
        // Like `pnpm lint` for the web app, a warning fails the check.
        warningsAsErrors = true
        checkReleaseBuilds = false
        // Version bumps are deliberate (gradle/libs.versions.toml), not a lint failure.
        disable += setOf("GradleDependency", "NewerVersionAvailable", "AndroidGradlePluginVersion")
        // targetSdk moves to 37 once the app has been run against 37's behaviour changes (see defaultConfig).
        disable += "OldTargetApi"
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

kotlin {
    jvmToolchain(17)
}

dependencies {
    implementation(libs.androidx.browser)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.process)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons)
    implementation(libs.androidx.glance.appwidget)
    implementation(libs.androidx.glance.material3)
    implementation(libs.androidx.work.runtime.ktx)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    debugImplementation(libs.androidx.compose.ui.tooling)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
}
