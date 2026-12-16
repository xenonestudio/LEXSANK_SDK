<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-15 | Editado: 2026-12-15 -->

# Manual de Diseño de APIs, Funciones y Seguridad End-to-End del SDK

Este documento establece los estándares obligatorios para el diseño de **interfaces públicas (APIs)**, **firmas de funciones** y **arquitectura de seguridad** en todas las capas del SDK (`core-*`, `platform-web` y `platform-android`), garantizando ergonomía para el desarrollador, estabilidad de contratos y protección contra vulnerabilidades de interfaz, memoria y cadena de suministro.

---

## 1. Diseño de APIs Públicas: Principios de Ergonomía y Estabilidad

Una API de SDK debe ser **fácil de usar correctamente y difícil de usar mal** (*Pit of Success*). Toda interfaz expuesta en Web y Android se rige por cinco reglas de diseño:

### 1.1 Divulgación Progresiva (*Progressive Disclosure*)
* **Valores por Defecto Inteligentes**: Ningún componente debe exigir configuraciones complejas para funcionar en su caso de uso estándar. Por ejemplo, `<SpatialTabs defaultValue="general">` funciona sin configurar resortes ni modos de activación, pero permite inyectar `springConfig` o `activationMode="manual"` cuando se requiere control fino.
* **Prohibición de Props Booleanas Explosivas**: Evita multiplicar banderas booleanas mutuamente excluyentes (ej. `isPrimary`, `isSecondary`, `isGhost`). Usa siempre **uniones discriminadas** en TypeScript (`variant: 'primary' | 'secondary' | 'ghost'`) y **enums / sealed interfaces** en Kotlin (`SpatialButtonVariant.Primary`).

### 1.2 Simetría Nominal entre Web y Android
Los nombres de componentes, propiedades lógicas y eventos deben mantener correspondencia semántica directa entre plataformas, adaptándose únicamente a las convenciones idiomáticas de cada lenguaje:

| Concepto del SDK | Firma en Web (React / TypeScript) | Firma en Android (Jetpack Compose / Kotlin) |
| :--- | :--- | :--- |
| **Nivel de Elevación** | `elevation?: 'canvas' \| 'sunken' \| 'raised' \| 'floating' \| 'overlay' \| 'top'` | `elevation: ElevationLevel = ElevationLevel.Raised` |
| **Iluminación Reactiva** | `interactiveLight?: boolean` | `interactiveLight: Boolean = false` |
| **Perfil Cinemático** | `spring?: KinematicProfile \| SpringConfig` | `springProfile: KinematicProfile = KinematicProfile.Snappy` |
| **Estado Controlado** | `open?: boolean`, `onOpenChange?: (open: boolean) => void` | `isOpen: Boolean`, `onOpenChange: (Boolean) -> Unit` |
| **Densidad Visual** | `<SdkDensityProvider mode="compact">` | `CompositionLocalProvider(LocalSdkDensity provides ...)` |

### 1.3 Patrón Controlado vs. No Controlado Unificado
Todo componente con estado interactivo (`Tabs`, `Dialog`, `Switch`, `BottomSheet`) debe soportar ambos modos mediante un único hook/primitiva interna (`useControllableState`):
* **No Controlado (`defaultValue` / `defaultOpen`)**: El `ReactiveBus` interno gestiona el estado de forma autónoma.
* **Controlado (`value` + `onValueChange`)**: La aplicación anfitriona es la fuente de verdad; el bus sincroniza su estado interno sin provocar bucles infinitos de actualización.

---

## 2. Arquitectura y Contratos de Funciones

### 2.1 Diseño de Firmas con Opciones Estructuradas (*Options Object Pattern*)
* **Regla de los 3 Parámetros**: Si una función pública recibe más de **2 parámetros**, debe aceptar un único objeto de configuración tipado (`options: Readonly<...>`). Esto evita errores posicionales y permite añadir parámetros opcionales en el futuro sin romper retrocompatibilidad (`MINOR` SemVer).
* **Tipos de Retorno Explícitos**: Toda función exportada debe declarar explícitamente su tipo de retorno en la firma (nunca depender de inferencia implícita), asegurando contratos estables para `@microsoft/api-extractor` y `binary-compatibility-validator`.

### 2.2 Manejo Determinista de Errores (Sin Excepciones Silenciosas)
* **Validación en Frontera (*Fail-Fast* en Desarrollo)**: En `devMode`, las entradas inválidas (como constantes de resorte negativas $k \le 0$ o radios negativos) lanzan un `SdkInvariantError` con código diagnóstico claro (`SDK_KIN_001`).
* **Degradación Segura en Producción**: En `production`, las funciones matemáticas y de renderizado aplican saneamiento (*clamping*) seguro (`Math.max(0, value)`) para evitar que un dato corrupto de red provoque un fallo fatal (*crash*) en la UI del cliente.

```typescript
// Ejemplo de contrato seguro con saneamiento en producción y diagnóstico en desarrollo
export interface ClampedSpringInput {
  readonly stiffness: number;
  readonly damping: number;
  readonly mass?: number;
}

export function sanitizeSpringParameters(
  input: ClampedSpringInput,
  devMode = false
): Required<ClampedSpringInput> {
  if (devMode && (input.stiffness < 0 || input.damping < 0 || (input.mass ?? 1) <= 0)) {
    throw new Error(
      `[SDK_KIN_001] Parámetros físicos inválidos: stiffness=${input.stiffness}, damping=${input.damping}, mass=${input.mass ?? 1}`
    );
  }

  return {
    stiffness: Number.isFinite(input.stiffness) ? Math.max(0, input.stiffness) : 500,
    damping: Number.isFinite(input.damping) ? Math.max(0, input.damping) : 35,
    mass: input.mass !== undefined && Number.isFinite(input.mass) ? Math.max(0.01, input.mass) : 1,
  };
}
```

---

## 3. Seguridad End-to-End en el SDK

Aunque un SDK de interfaz de usuario no gestiona directamente bases de datos, constituye la **primera línea de defensa** frente a ataques de inyección en el cliente, secuestro de eventos y compromisos en la cadena de suministro.

### 3.1 Prevención de Inyección CSS y XSS en Tokens y Superficies
1. **Saneamiento Estricto de Tokens Dinámicos**:
   * Cuando una aplicación anfitriona personaliza temas dinámicos en tiempo de ejecución (por ejemplo, colores de marca cargados desde una API de cliente), **nunca** se debe interpolar texto crudo dentro de etiquetas `<style>` o `dangerouslySetInnerHTML`.
   * Los valores OKLCH dinámicos deben validarse mediante expresiones regulares estrictas y asignarse exclusivamente a través de la API tipada `element.style.setProperty('--sdk-accent', validatedOklch)`.
2. **Prohibición de `innerHTML` y Renderizado Crudo**:
   * Ningún componente del SDK (`SpatialTooltip`, `SpatialToastStack`, `SpatialDataTable`) debe aceptar ni renderizar cadenas HTML sin escapar. Todo contenido textual se renderiza como nodos de texto seguros (`ReactNode` / `AnnotatedString` en Compose).
3. **Compatibilidad con Políticas de Seguridad de Contenidos (CSP Estricto)**:
   * El SDK debe operar al $100\%$ bajo directivas `Content-Security-Policy` estrictas (`style-src 'self'`, `script-src 'self'`, sin `'unsafe-inline'` ni `'unsafe-eval'`).
   * Las hojas de estilo (`tokens.generated.css` y `base.css`) se distribuyen como archivos CSS estáticos compilados en *build-time* y las mutaciones cinemáticas usan propiedades CSSOM (`el.style.transform`), completamente permitidas por CSP.

### 3.2 Seguridad de Eventos, Portales y Contención de Foco (*UI Redressing / Clickjacking*)
1. **Aislamiento de Portales (`<SdkPortalRoot>`)**:
   * Los elementos flotantes de alta prioridad (`SpatialDialog`, `SpatialCommandPalette`) deben montarse en un nodo raíz controlado con aislamiento de apilamiento (`isolation: isolate`), impidiendo que scripts de terceros o *widgets* externos superpongan capas falsas sobre botones críticos (como acciones `variant="danger"`).
2. **Integridad de Interacción (`isTrusted`) en Acciones Destructivas**:
   * Para acciones críticas o de confirmación de seguridad, los controladores internos pueden verificar `event.isTrusted === true` en Web para evitar disparos sintéticos automatizados mediante scripts maliciosos en el DOM.
3. **Limpieza de Datos Sensibles en Memoria**:
   * Los componentes de entrada (`SpatialInput` con `type="password"` o códigos OTP) no deben almacenar historial de valores en los *snapshots* de depuración del `ReactiveBus` ni emitir payloads con el valor en claro hacia telemetría o logs de `devMode`.

```typescript
// Filtro de privacidad obligatorio en el logger de depuración del ReactiveBus
export function redactSensitivePayload(
  eventType: string,
  payload: unknown
): unknown {
  const SENSITIVE_PATTERN = /(password|token|secret|pin|otp|cvv|credential)/i;
  if (SENSITIVE_PATTERN.test(eventType)) {
    return '[REDACTED_SENSITIVE_EVENT]';
  }
  if (payload && typeof payload === 'object') {
    const sanitized: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(payload as Record<string, unknown>)) {
      sanitized[key] = SENSITIVE_PATTERN.test(key) ? '[REDACTED]' : val;
    }
    return sanitized;
  }
  return payload;
}
```

### 3.3 Seguridad de la Cadena de Suministro (*Supply Chain Security*)
1. **Cero Dependencias de Terceros en el Núcleo (`packages/core-*`)**:
   * Al mantener `dependencies: {}` en `core-tokens`, `core-bus`, `core-kinematics` y `core-a11y`, se elimina al $100\%$ el riesgo de ataques de compromiso de dependencias transitivas en los motores fundamentales del SDK.
2. **Publicación Confiable y Firma de Artefactos**:
   * **Web (NPM)**: Publicación automatizada exclusivamente desde GitHub Actions / CI mediante **NPM Provenance** (`--provenance`), generando atestaciones criptográficas verificables que vinculan cada paquete publicado con su commit exacto en el repositorio fuente.
   * **Android (Maven Central)**: Todos los artefactos `.aar`, `.pom` y `.module` deben firmarse criptográficamente con claves **GPG / Sigstore** antes de su promoción a producción.
3. **Auditoría de Dependencias Bloqueante en CI**:
   * Ejecución obligatoria de `pnpm audit --audit-level=high` (Web) y `dependencyCheckAnalyze` (Gradle/Android) en cada Pull Request, bloqueando cualquier versión con vulnerabilidades conocidas (`CVE` de severidad alta o crítica).

---

## 4. Checklist de Seguridad y API antes de Publicar

Antes de aprobar la publicación de cualquier versión `MINOR` o `MAJOR`, el equipo valida los siguientes 6 controles:

1. **Estabilidad de Firma**: Los reportes de `@microsoft/api-extractor` (Web) y `binary-compatibility-validator` (Android) confirman cero cambios rupturistas no autorizados.
2. **Conformidad CSP**: La aplicación *Sandbox* corre sin errores bajo `Content-Security-Policy: default-src 'self'; style-src 'self'`.
3. **Saneamiento de Temas Dinámicos**: Ningún token inyectado en runtime permite escapar de una propiedad CSS personalizada (`--sdk-*`).
4. **Redacción de Telemetría**: Los campos marcados como sensibles (`password`, `token`, `otp`) nunca aparecen en logs del `ReactiveBus`.
5. **Integridad de Dependencias**: `packages/core-*` mantiene `0` dependencias externas en tiempo de ejecución.
6. **Atestación Criptográfica**: Los paquetes publicados incluyen firma GPG (Android) y atestación `--provenance` (NPM).
