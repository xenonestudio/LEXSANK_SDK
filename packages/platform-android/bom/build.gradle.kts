// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

plugins {
    `java-platform`
    `maven-publish`
}

group = "com.lexsank.sdk.designsystem"
version = "1.0.0"

javaPlatform {
    allowDependencies()
}

dependencies {
    constraints {
        api("com.lexsank.sdk.designsystem:sdk-tokens:$version")
        api("com.lexsank.sdk.designsystem:sdk-runtime:$version")
        api("com.lexsank.sdk.designsystem:sdk-spatial:$version")
        api("com.lexsank.sdk.designsystem:sdk-components:$version")
        api("com.lexsank.sdk.designsystem:sdk-xml-bridge:$version")
    }
}

publishing {
    publications {
        create<MavenPublication>("sdkBom") {
            from(components["javaPlatform"])
            artifactId = "sdk-bom"
        }
    }
}
