# Fase 3: Motor Cinemático, Físicas de Resorte, FLIP y Óptica Espacial (`@sdk/core-kinematics`)

## 1. Propósito y Fronteras Arquitectónicas

El paquete `@sdk/core-kinematics` constituye el motor de movimiento, geometría y óptica perceptual del SDK. Su objetivo es reemplazar las animaciones basadas en curvas de tiempo rígidas (`cubic-bezier`) por simulaciones físicas continuas e interrumpibles, manteniendo una **arquitectura 100% agnóstica al motor de renderizado** (opera exclusivamente sobre vectores numéricos, matrices de transformación y marcas de tiempo de alta precisión `DOMHighResTimeStamp` / `System.nanoTime()`).

Sus cuatro responsabilidades críticas son:

1. **Simulación Física Continua e Interrumpible**: Resolver la ecuación del oscilador armónico amortiguado conservando posición $x(t)$ y velocidad $v(t)$ cuando el usuario interrumpe o revierte una interacción en pleno vuelo.
2. **Motor de Inversión Geométrica FLIP (*First, Last, Invert, Play*)**: Calcular matrices de transformación relativa y contra-escala inversa para morphing de contenedores y transiciones de layout compartido sin distorsión tipográfica ni *layout thrashing*.
3. **Óptica Espacial Reactiva**: Calcular vectores de incidencia lumínica, atenuación gaussiana especular y oclusión ambiental dinámica en función de la elevación $Z$ y el punto de contacto o puntero.
4. **Control de Presupuesto de Fotograma (*Frame Budget Scheduler*)**: Orquestar todas las simulaciones activas dentro de un único bucle sincronizado a $120\text{ Hz}$ ($\Delta t \le 8.33\text{ ms}$), deteniendo automáticamente el reloj cuando todas las partículas alcanzan el reposo mecánico (consumo de CPU $0\%$ en estado *idle*).

---

## 2. Estructura Interna del Paquete `@sdk/core-kinematics`

```text
packages/core-kinematics/
├── package.json
├── tsconfig.json
└── src/
    ├── index.ts                     # Exportaciones públicas del motor cinemático
    ├── types.ts                     # SpringConfig, KinematicState, Rect2D, TransformMatrix2D
    ├── spring-solver.ts             # Integrador analítico y RK4 para osciladores armónicos
    ├── kinematic-scheduler.ts       # Bucle maestro rAF / VSync con auto-suspensión en reposo
    ├── flip-coordinator.ts          # Pipeline FLIP de 4 fases con contra-escala de hijos
    ├── optical-engine.ts            # Vectores de luz cenital, especular gaussiano y oclusión Z
    └── __tests__/
        ├── spring-solver.spec.ts    # Pruebas de conservación de momento e interrupción
        ├── flip-coordinator.spec.ts # Verificación de matrices de inversión y contra-escala
        └── optical-engine.spec.ts   # Precisión de vectores de luz y degradado de oclusión
```

---

## 3. Contratos Matemáticos y Tipos (`types.ts`)

```typescript
export interface SpringConfig {
  /** Constante de rigidez del resorte (N/m). Valores típicos: 180 - 600 */
  readonly stiffness: number;
  /** Coeficiente de amortiguamiento (N·s/m). Controla la oscilación */
  readonly damping: number;
  /** Masa virtual del elemento (kg). Por defecto: 1 */
  readonly mass: number;
  /** Umbral de desplazamiento para declarar reposo mecánico */
  readonly restDelta: number;
  /** Umbral de velocidad para declarar reposo mecánico */
  readonly restSpeed: number;
}

export interface KinematicParticle {
  position: number;
  velocity: number;
  target: number;
  readonly config: SpringConfig;
  isAtRest: boolean;
}

export interface Rect2D {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly borderRadius?: number;
}

export interface FlipTransform {
  readonly translateX: number;
  readonly translateY: number;
  readonly scaleX: number;
  readonly scaleY: number;
  /** Factores inversos (1 / scale) para evitar estiramiento en contenido interno */
  readonly inverseScaleX: number;
  readonly inverseScaleY: number;
  readonly borderRadius: number;
}

export interface Vector2D {
  readonly x: number;
  readonly y: number;
}

export interface Vector3D {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}
```

### Presets Físicos Calibrados (Sincronizados con `@sdk/core-tokens`)

| Perfil Cinemático | Rigidez ($k$) | Amortiguamiento ($c$) | Masa ($m$) | Razón de Amortiguamiento ($\zeta$) | Comportamiento Perceptual |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **`snappy`** | $500$ | $35$ | $1.0$ | $0.78$ *(subamortiguado leve)* | Botones, toggles, píldoras de tabs; respuesta inmediata sin rebote molesto. |
| **`fluid`** | $320$ | $32$ | $1.0$ | $0.89$ *(casi crítico)* | Despliegue de menús, acordeones, popovers; movimiento sedoso y controlado. |
| **`spatial`** | $260$ | $32.2$ | $1.0$ | $1.00$ *(amortiguamiento crítico)* | Modales, sheets, morphing FLIP de tarjetas; cero sobreimpulso (*overshoot*). |
| **`elastic`** | $420$ | $22$ | $1.0$ | $0.54$ *(subamortiguado)* | Microinteracciones lúdicas, badges, indicadores de notificación. |
| **`instant`** | $\infty$ | $\infty$ | $1.0$ | $1.00$ | Modo `prefers-reduced-motion`; salto inmediato al valor objetivo. |

*(La razón de amortiguamiento se calcula mediante $\zeta = \frac{c}{2\sqrt{k \cdot m}}$. Cuando $\zeta = 1$, el sistema alcanza el equilibrio en el menor tiempo posible sin oscilar).*

---

## 4. Solucionador Analítico de Resortes (`spring-solver.ts`)

En lugar de utilizar integración de Euler simple (que pierde precisión y puede volverse inestable si hay caídas de fotogramas en dispositivos de gama baja), el SDK implementa la **solución analítica exacta** de la ecuación diferencial de segundo orden:

$$m \frac{d^2x}{dt^2} + c \frac{dx}{dt} + k(x - x_{\text{target}}) = 0$$

Al usar la solución cerrada en función de $\Delta t$ (en segundos), el resultado en $t = 100\text{ ms}$ es **idéntico** tanto en una pantalla de $144\text{ Hz}$ como en una de $60\text{ Hz}$ o tras un bloqueo temporal del hilo principal.

```typescript
import { KinematicParticle, SpringConfig } from './types';

export const SPRING_PRESETS: Record<string, SpringConfig> = {
  snappy: { stiffness: 500, damping: 35, mass: 1, restDelta: 0.001, restSpeed: 0.001 },
  fluid: { stiffness: 320, damping: 32, mass: 1, restDelta: 0.001, restSpeed: 0.001 },
  spatial: { stiffness: 260, damping: 32.25, mass: 1, restDelta: 0.001, restSpeed: 0.001 },
  elastic: { stiffness: 420, damping: 22, mass: 1, restDelta: 0.001, restSpeed: 0.001 },
  instant: { stiffness: Infinity, damping: Infinity, mass: 1, restDelta: 0.001, restSpeed: 0.001 },
};

export function stepSpringParticle(particle: KinematicParticle, dtSeconds: number): void {
  const { stiffness: k, damping: c, mass: m, restDelta, restSpeed } = particle.config;

  // Soporte inmediato para prefers-reduced-motion o perfil instantáneo
  if (!Number.isFinite(k) || dtSeconds <= 0) {
    particle.position = particle.target;
    particle.velocity = 0;
    particle.isAtRest = true;
    return;
  }

  // Limitamos dt a un máximo de 64ms (~15 FPS) para evitar saltos bruscos tras pestaña en segundo plano
  const dt = Math.min(dtSeconds, 0.064);

  const x0 = particle.position - particle.target;
  const v0 = particle.velocity;

  const omega0 = Math.sqrt(k / m); // Frecuencia natural no amortiguada
  const zeta = c / (2 * Math.sqrt(k * m)); // Razón de amortiguamiento

  let nextOffset: number;
  let nextVelocity: number;

  if (zeta < 1) {
    // Caso 1: Sistema Subamortiguado (oscilación decreciente)
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const envelope = Math.exp(-zeta * omega0 * dt);
    const cosTerm = Math.cos(omegaD * dt);
    const sinTerm = Math.sin(omegaD * dt);
    const coeffB = (zeta * omega0 * x0 + v0) / omegaD;

    nextOffset = envelope * (x0 * cosTerm + coeffB * sinTerm);
    nextVelocity =
      envelope *
      ((coeffB * omegaD - x0 * zeta * omega0) * cosTerm -
        (x0 * omegaD + coeffB * zeta * omega0) * sinTerm);
  } else if (Math.abs(zeta - 1) < 1e-6) {
    // Caso 2: Amortiguamiento Crítico (máxima velocidad sin rebote)
    const envelope = Math.exp(-omega0 * dt);
    const coeffB = v0 + omega0 * x0;

    nextOffset = envelope * (x0 + coeffB * dt);
    nextVelocity = envelope * (v0 - omega0 * coeffB * dt);
  } else {
    // Caso 3: Sistema Sobreamortiguado (retorno lento sin oscilación)
    const s = Math.sqrt(zeta * zeta - 1);
    const r1 = -omega0 * (zeta - s);
    const r2 = -omega0 * (zeta + s);
    const c2 = (v0 - r1 * x0) / (r2 - r1);
    const c1 = x0 - c2;

    const exp1 = Math.exp(r1 * dt);
    const exp2 = Math.exp(r2 * dt);

    nextOffset = c1 * exp1 + c2 * exp2;
    nextVelocity = c1 * r1 * exp1 + c2 * r2 * exp2;
  }

  particle.position = particle.target + nextOffset;
  particle.velocity = nextVelocity;

  // Evaluación de reposo mecánico para suspender el bucle de animación
  if (Math.abs(nextOffset) <= restDelta && Math.abs(nextVelocity) <= restSpeed) {
    particle.position = particle.target;
    particle.velocity = 0;
    particle.isAtRest = true;
  } else {
    particle.isAtRest = false;
  }
}
```

### Garantía de Conservación de Momento ante Interrupción
Cuando un componente recibe un evento `CLOSE_REQUESTED` mientras aún está ejecutando `OPEN_REQUESTED`, el controlador **no crea una nueva partícula**. Simplemente muta el destino sobre la partícula activa:

```typescript
particle.target = nextTarget;
particle.isAtRest = false;
scheduler.wake();
```
Dado que `stepSpringParticle` lee el `particle.velocity` actual ($v_0$), la trayectoria describe una curva $C^1$-continua (velocidad y posición continuas), desacelerando suavemente y regresando hacia el nuevo destino.

---

## 5. Planificador de Fotogramas Auto-Suspendible (`kinematic-scheduler.ts`)

Para cumplir con el presupuesto de rendimiento a $120\text{ Hz}$ ($< 2.5\text{ ms}$ por frame), todas las simulaciones activas se registran en un único `KinematicScheduler`. El scheduler acepta una función `requestFrame` inyectada por la plataforma (`requestAnimationFrame` en Web, `withFrameNanos` en Jetpack Compose).

```typescript
export type FrameCallback = (timestampMs: number, dtSeconds: number) => boolean; // retorna true si sigue activo
export type FrameRequester = (cb: (timestampMs: number) => void) => number;
export type FrameCanceler = (id: number) => void;

export class KinematicScheduler {
  private readonly tasks = new Set<FrameCallback>();
  private frameId: number | null = null;
  private lastTimestampMs: number | null = null;

  constructor(
    private readonly requestFrame: FrameRequester,
    private readonly cancelFrame: FrameCanceler
  ) {}

  public register(task: FrameCallback): () => void {
    this.tasks.add(task);
    this.wake();
    return () => {
      this.tasks.delete(task);
      if (this.tasks.size === 0) {
        this.sleep();
      }
    };
  }

  public wake(): void {
    if (this.frameId !== null || this.tasks.size === 0) return;
    this.lastTimestampMs = null;
    this.frameId = this.requestFrame(this.tick);
  }

  private readonly tick = (timestampMs: number): void => {
    const dtSeconds =
      this.lastTimestampMs === null ? 1 / 120 : (timestampMs - this.lastTimestampMs) / 1000;
    this.lastTimestampMs = timestampMs;

    for (const task of Array.from(this.tasks)) {
      const keepAlive = task(timestampMs, dtSeconds);
      if (!keepAlive) {
        this.tasks.delete(task);
      }
    }

    if (this.tasks.size > 0) {
      this.frameId = this.requestFrame(this.tick);
    } else {
      this.sleep();
    }
  };

  private sleep(): void {
    if (this.frameId !== null) {
      this.cancelFrame(this.frameId);
      this.frameId = null;
    }
    this.lastTimestampMs = null;
  }
}
```

---

## 6. Motor Geométrico FLIP con Contra-Escala Inversa (`flip-coordinator.ts`)

Cuando un elemento cambia de posición o dimensiones en el árbol de layout (por ejemplo, el indicador activo de unas `Tabs` que viaja de una pestaña estrecha a una ancha, o una tarjeta que se expande a un modal), el `FlipCoordinator` calcula la transformación inversa exacta y aplica **corrección de escala a los hijos** para evitar que el texto o los iconos se deformen durante el vuelo.

```typescript
import { FlipTransform, Rect2D, SpringConfig } from './types';
import { SPRING_PRESETS, stepSpringParticle } from './spring-solver';

export class FlipTransition {
  private readonly progressParticle = {
    position: 0,
    velocity: 0,
    target: 1,
    config: SPRING_PRESETS.spatial,
    isAtRest: false,
  };

  private readonly deltaX: number;
  private readonly deltaY: number;
  private readonly startScaleX: number;
  private readonly startScaleY: number;
  private readonly startRadius: number;
  private readonly endRadius: number;

  constructor(
    firstRect: Rect2D,
    lastRect: Rect2D,
    config: SpringConfig = SPRING_PRESETS.spatial
  ) {
    this.progressParticle.config = config;

    // 1. Cálculo de inversión geométrica (First - Last)
    this.deltaX = firstRect.x - lastRect.x;
    this.deltaY = firstRect.y - lastRect.y;
    this.startScaleX = lastRect.width > 0 ? firstRect.width / lastRect.width : 1;
    this.startScaleY = lastRect.height > 0 ? firstRect.height / lastRect.height : 1;
    this.startRadius = firstRect.borderRadius ?? 0;
    this.endRadius = lastRect.borderRadius ?? 0;
  }

  public step(dtSeconds: number): { transform: FlipTransform; done: boolean } {
    stepSpringParticle(this.progressParticle, dtSeconds);
    const p = this.progressParticle.position; // 0 -> 1
    const invP = 1 - p;

    const translateX = this.deltaX * invP;
    const translateY = this.deltaY * invP;
    const scaleX = this.startScaleX + (1 - this.startScaleX) * p;
    const scaleY = this.startScaleY + (1 - this.startScaleY) * p;

    // 2. Contra-escala inversa para proteger nodos hijos contra deformación óptica
    const inverseScaleX = scaleX !== 0 ? 1 / scaleX : 1;
    const inverseScaleY = scaleY !== 0 ? 1 / scaleY : 1;

    // 3. Compensación de radio de borde para mantener esquinas circulares bajo escala no uniforme
    const rawRadius = this.startRadius + (this.endRadius - this.startRadius) * p;
    const borderRadius = rawRadius * Math.min(inverseScaleX, inverseScaleY);

    return {
      transform: {
        translateX,
        translateY,
        scaleX,
        scaleY,
        inverseScaleX,
        inverseScaleY,
        borderRadius,
      },
      done: this.progressParticle.isAtRest,
    };
  }
}
```

---

## 7. Motor de Óptica Espacial y Oclusión (`optical-engine.ts`)

El módulo `optical-engine.ts` calcula de forma determinista las propiedades de iluminación y profundidad de cualquier superficie en función de su nivel de elevación $Z$ y la posición relativa del puntero o contacto táctil.

```typescript
import { Rect2D, Vector2D, Vector3D } from './types';

export interface OpticalSurfaceOutput {
  /** Intensidad del brillo especular en el borde (0.0 a 1.0) */
  readonly specularIntensity: number;
  /** Ángulo de incidencia de la luz en radianes para gradientes direccionales */
  readonly lightAngleRad: number;
  /** Radio de difusión de oclusión ambiental en px/dp */
  readonly occlusionBlurRadius: number;
  /** Desplazamiento vertical de la oclusión proyectada */
  readonly occlusionOffsetY: number;
  /** Opacidad de la sombra de oclusión ambiental */
  readonly occlusionAlpha: number;
}

/** Fuente de luz ambiental global ubicada en posición cenital-frontal */
const GLOBAL_LIGHT_SOURCE: Vector3D = { x: 0, y: -1, z: 1.5 };

export function computeOpticalSurface(
  surfaceRect: Rect2D,
  elevationZ: number,
  pointerGlobal: Vector2D | null,
  sigmaRadius = 220
): OpticalSurfaceOutput {
  const centerX = surfaceRect.x + surfaceRect.width * 0.5;
  const centerY = surfaceRect.y + surfaceRect.height * 0.5;

  let specularIntensity = 0.08 + Math.min(elevationZ * 0.004, 0.14);
  let lightAngleRad = Math.atan2(GLOBAL_LIGHT_SOURCE.y, GLOBAL_LIGHT_SOURCE.x);

  if (pointerGlobal !== null) {
    const dx = pointerGlobal.x - centerX;
    const dy = pointerGlobal.y - centerY;
    const distanceSq = dx * dx + dy * dy;

    // Atenuación gaussiana: I(d) = exp(-d^2 / (2 * sigma^2))
    const gaussianFalloff = Math.exp(-distanceSq / (2 * sigmaRadius * sigmaRadius));
    specularIntensity = Math.min(1, specularIntensity + gaussianFalloff * 0.35);
    lightAngleRad = Math.atan2(dy, dx);
  }

  // La oclusión ambiental crece proporcionalmente a la elevación Z sobre el lienzo
  const clampedZ = Math.max(0, elevationZ);
  const occlusionBlurRadius = clampedZ * 1.5;
  const occlusionOffsetY = clampedZ * 0.5;
  const occlusionAlpha = Math.min(0.35, 0.04 + clampedZ * 0.011);

  return {
    specularIntensity,
    lightAngleRad,
    occlusionBlurRadius,
    occlusionOffsetY,
    occlusionAlpha,
  };
}
```

---

## 8. Criterios de Verificación y Benchmarking (Definition of Done)

Para dar por completada y validada la **Fase 3**, el paquete `@sdk/core-kinematics` debe superar las siguientes verificaciones automatizadas:

1. **Invarianza de Frecuencia de Refresco**: Ejecutar `stepSpringParticle` durante $1.0\text{ s}$ simulado en pasos de $60\text{ Hz}$ ($\Delta t = 16.66\text{ ms}$) frente a pasos de $120\text{ Hz}$ ($\Delta t = 8.33\text{ ms}$). La diferencia de posición final debe ser $\Delta x < 10^{-12}$ (precisión de punto flotante doble).
2. **Continuidad $C^1$ ante Interrupciones**: Invertir el `target` de una partícula en $t = 90\text{ ms}$ y verificar que $\text{sign}(v(t^+)) = \text{sign}(v(t^-))$ en el instante inmediato posterior a la interrupción (cero saltos de velocidad).
3. **Precisión de Contra-Escala FLIP**: Verificar que para cualquier par $(R_0, R_1)$, el producto `transform.scaleX * transform.inverseScaleX === 1` y que en $p = 0$ los vértices transformados coinciden exactamente con $R_0$.
4. **Cero Consumo en Reposo**: Verificar que tras alcanzar `isAtRest === true` en todas las partículas registradas, `KinematicScheduler` invoca `cancelFrame` y mantiene `frameId === null`.