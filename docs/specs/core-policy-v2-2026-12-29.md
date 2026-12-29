\<\!-- LexSank \- [lexsank@lexsank.xyz](mailto:lexsank@lexsank.xyz) \- [http\://lexsank.xyz](http://lexsank.xyz) \--\>  
\<\!-- Creado: 2026-12-29 \| Editado: 2026-12-29 \--\>

\# Arquitectura, Contratos, Límites de Capa y Plan de Desarrollo: @lexsank/core-policy

\*\*Fecha:\*\* 2026-12-29  
\*\*Proyecto:\*\* LexSank Nexus / LEXSANK\_SDK (\`packages/level-1/core-policy\`)  
\*\*Módulo:\*\* \`@lexsank/core-policy\`  
\*\*Nivel:\*\* Nivel 1 (Dominio Puro — Sin dependencias externas ni módulos nativos)  
\*\*Firma:\*\* LexSank \- [lexsank@lexsank.xyz](mailto:lexsank@lexsank.xyz) \- [http\://lexsank.xyz](http://lexsank.xyz)

\---

\#\# 1\. Visión General y Arquitectura

\`@lexsank/core-policy\` es el motor puro de Nivel 1 encargado de la \*\*compilación determinista de políticas\*\*, la \*\*evaluación simbólica\*\* y el \*\*sandboxing estricto de reglas\*\* dentro del ecosistema LexSank Nexus. Permite definir, validar, compilar y evaluar políticas de autorización, gobernanza y negocio (incluyendo reglas ABAC, cuotas y restricciones de seguridad) de forma 100% isomórfica, reproducible y sin efectos secundarios.

\#\#\# Principios Rectores  
1\. \*\*Cero dependencias externas:\*\* Solo ECMAScript 2022+ y primitivas de Nivel 0 (\`@lexsank/core-kernel\`, \`@lexsank/core-canonical\`, \`@lexsank/core-time\`, \`@lexsank/core-patterns\`).  
2\. \*\*Determinismo absoluto:\*\* Dos compilaciones o evaluaciones con la misma política, contexto e instante de \`ClockProvider\` producen exactamente el mismo IR, huella SHA-256 y decisión.  
3\. \*\*Errores explícitos (\`Result\<T, E\>\`):\*\* Ninguna operación de compilación o evaluación lanza excepciones no controladas.  
4\. \*\*Privacidad por defecto:\*\* Los errores, trazas simbólicas y registros de explicación sanean entradas sensibles mediante \`redactObject\` y bloquean claves prohibidas (\`\_\_proto\_\_\`, \`constructor\`, \`prototype\`).

\#\#\# Componentes Arquitectónicos

\`\`\`text  
\+-------------------------------------------------------------------+  
\| @lexsank/core-policy \|  
\| \|  
\| \+-----------------------+ \+-------------------------------+ \|  
\| \| Policy Compiler \| \--\> \| Canonical Policy IR (AST) \| \|  
\| \| (Parse \+ Normalize \+ \| \| (Sorted, Hashed, Immutable) \| \|  
\| \| Static Type/Safety) \| \+-------------------------------+ \|  
\| \+-----------------------+ \| \|  
\| v \|  
\| \+-----------------------+ \+-------------------------------+ \|  
\| \| Rule Sandbox Guard \| \<-\> \| Symbolic & Concrete Eval \| \|  
\| \| (Step/Depth/Time/Mem \| \| (Partial Eval, Constraints, \| \|  
\| \| Allowlist, Freeze) \| \| Obligations, Explain Trace) \| \|  
\| \+-----------------------+ \+-------------------------------+ \|  
\+-------------------------------------------------------------------+  
\`\`\`

1\. \*\*Compilador Determinista de Políticas (\`PolicyCompiler\`):\*\*

- Parsea y valida la especificación de políticas, normaliza operadores lógicos (conmutatividad, eliminación de redundancias y ordenamiento lexicográfico canónico).  
- Emite una Representación Intermedia inmutable (\`CompiledPolicyIR\`) con huella criptográfica reproducible (\`policyDigestHex\`) calculada sobre \`canonicalJson\`.  
- Realiza verificación estática previa a la ejecución: detección de reglas muertas, conflictos obvios (\`deny\`/\`allow\` idénticos) y referencias a funciones no autorizadas.  
  2\. \*\*Evaluador Simbólico y Concreto (\`SymbolicPolicyEvaluator\`):\*\*  
- \*\*Evaluación concreta:\*\* Resuelve \`allow\` / \`deny\` / \`indeterminate\` frente a un contexto completo, retornando obligaciones (\`PolicyObligation\[\]\`) y los identificadores de reglas coincidentes (\`matchedRuleIds\`).  
- \*\*Evaluación simbólica (evaluación parcial):\*\* Permite dejar atributos como variables simbólicas (\`unknown\`) para simplificar una política a un conjunto residual de condiciones/restricciones (\`ResidualConstraint\[\]\`), habilitando análisis \*what-if\*, verificación de alcance y empuje de filtros hacia capas inferiores.  
  3\. \*\*Sandboxing de Reglas (\`PolicySandboxGuard\`):\*\*  
- Aislamiento estático y en tiempo de ejecución basado en lista blanca estricta de operadores y funciones puras.  
- Límites duros configurables: \`maxDepth\`, \`maxNodes\`, \`maxSteps\`, \`maxRulesEvaluated\` y \`timeoutMs\` (cooperativo con \`AbortSignal\`).  
- Prohibición total de acceso a globales (\`globalThis\`, \`process\`, \`Function\`, \`eval\`), I/O, red, sistema de archivos, \`Date.now()\` y mutación de prototipos.

\---

\#\# 2\. Estructura de Directorios y Contratos TypeScript

\#\#\# 2.1 Estructura de Directorios Propuesta

\`\`\`text  
packages/level-1/core-policy/  
├── package.json  
├── tsconfig.json  
├── src/  
│ ├── index.ts \# Barril público de exportaciones  
│ ├── errors.ts \# PolicyError, códigos tipados y diagnósticos  
│ ├── types.ts \# Contratos de políticas, IR, evaluación y sandbox  
│ ├── compiler/  
│ │ ├── compiler.ts \# PolicyCompiler y normalización canónica  
│ │ ├── optimizer.ts \# Plegado de constantes y eliminación de redundancias  
│ │ └── validator.ts \# Validación estática de tipos, conflictos y claves  
│ ├── evaluator/  
│ │ ├── concrete.ts \# Evaluación determinista sobre hechos concretos  
│ │ ├── symbolic.ts \# Evaluación parcial y simplificación de restricciones  
│ │ └── trace.ts \# Generación de trazas explicables sanitizadas  
│ └── sandbox/  
│ ├── guard.ts \# Allowlist estática y anti-prototype-pollution  
│ └── budget.ts \# Presupuesto de pasos, profundidad y tiempo  
└── tests/  
├── compiler.test.ts  
├── symbolic-eval.test.ts  
└── sandbox-bounds.test.ts  
\`\`\`

\#\#\# 2.2 Contratos e Interfaces Principales (\`src/types.ts\`)

\`\`\`typescript  
import type { ExecutionContext, Result } from "@lexsank/core-kernel";  
import type { ClockProvider } from "@lexsank/core-time";

export type PolicyEffect \= "allow" \| "deny";  
export type PolicyDecisionOutcome \= "allow" \| "deny" \| "indeterminate";  
export type CombiningAlgorithm \= "deny-overrides" \| "allow-overrides" \| "first-applicable";

export type SymbolicValue \=  
\| { readonly kind: "literal"; readonly value: string \| number \| boolean \| null }  
\| { readonly kind: "symbol"; readonly name: string }  
\| { readonly kind: "set"; readonly values: readonly (string \| number \| boolean)\[\] };

export type PolicyExpr \=  
\| { readonly op: "const"; readonly value: boolean }  
\| { readonly op: "var"; readonly path: readonly string\[\] }  
\| { readonly op: "eq" \| "neq" \| "gt" \| "gte" \| "lt" \| "lte" \| "in" \| "matches"; readonly left: PolicyExpr \| SymbolicValue; readonly right: PolicyExpr \| SymbolicValue }  
\| { readonly op: "not"; readonly expr: PolicyExpr }  
\| { readonly op: "and" \| "or"; readonly exprs: readonly PolicyExpr\[\] };

export interface PolicyRule {  
readonly id: string;  
readonly description?: string;  
readonly effect: PolicyEffect;  
readonly priority: number;  
readonly condition: PolicyExpr;  
readonly obligations?: readonly PolicyObligation\[\];  
}

export interface PolicyObligation {  
readonly code: string;  
readonly params?: Readonly\<Record\<string, string \| number \| boolean\>\>;  
}

export interface PolicySandboxLimits {  
readonly maxDepth: number; // Defecto: 24  
readonly maxNodes: number; // Defecto: 2000  
readonly maxSteps: number; // Defecto: 5000  
readonly maxRulesEvaluated: number; // Defecto: 512  
readonly timeoutMs: number; // Defecto: 25  
}

export interface CompiledPolicyIR {  
readonly policyId: string;  
readonly version: string;  
readonly algorithm: CombiningAlgorithm;  
readonly rules: readonly PolicyRule\[\]; // Orden canónico determinista  
readonly digestHex: string; // SHA-256 sobre canonicalJson  
readonly compiledAt: string; // Timestamp vía ClockProvider  
}

export interface PolicyEvaluationResult {  
readonly outcome: PolicyDecisionOutcome;  
readonly policyId: string;  
readonly policyDigestHex: string;  
readonly matchedRuleIds: readonly string\[\];  
readonly obligations: readonly PolicyObligation\[\];  
readonly residualCondition?: PolicyExpr; // Presente en evaluación simbólica parcial  
readonly stepsUsed: number;  
readonly evaluatedAt: string;  
}

export interface PolicyCompileOptions {  
readonly algorithm?: CombiningAlgorithm;  
readonly sandbox?: Partial\<PolicySandboxLimits\>;  
readonly clock: ClockProvider;  
readonly context?: ExecutionContext;  
}

export interface PolicyEvaluateOptions {  
readonly sandbox?: Partial\<PolicySandboxLimits\>;  
readonly unknownPaths?: readonly string\[\]; // Activa evaluación simbólica parcial  
readonly includeTrace?: boolean;  
readonly clock: ClockProvider;  
readonly context?: ExecutionContext;  
}

export interface ICorePolicyEngine {  
compile(  
policyId: string,  
version: string,  
rules: readonly PolicyRule\[\],  
options: PolicyCompileOptions  
): Result\<CompiledPolicyIR, PolicyError\>;

evaluate(  
compiled: CompiledPolicyIR,  
facts: Readonly\<Record\<string, unknown\>\>,  
options: PolicyEvaluateOptions  
): Result\<PolicyEvaluationResult, PolicyError\>;

evaluateSymbolic(  
compiled: CompiledPolicyIR,  
partialFacts: Readonly\<Record\<string, unknown\>\>,  
options: PolicyEvaluateOptions  
): Result\<PolicyEvaluationResult, PolicyError\>;  
}  
\`\`\`

\#\#\# 2.3 Códigos de Error Tipados (\`src/errors.ts\`)

\`\`\`typescript  
export type PolicyErrorCode \=  
\| "PARSE\_ERROR"  
\| "INVALID\_POLICY"  
\| "CONFLICTING\_RULE"  
\| "FORBIDDEN\_KEY"  
\| "SANDBOX\_VIOLATION"  
\| "BUDGET\_EXCEEDED"  
\| "TIMEOUT\_EXCEEDED"  
\| "ABORTED";

export interface PolicyError {  
readonly code: PolicyErrorCode;  
readonly message: string;  
readonly ruleId?: string;  
readonly path?: readonly string\[\];  
}  
\`\`\`

\---

\#\# 3\. Límites de Capa (Layer Boundaries)

| Capa | Responsabilidad | Restricciones Estrictas |
| :---- | :---- | :---- |
| \*\*Nivel 0\*\* (\`core-canonical\`, \`core-time\`, \`core-kernel\`, \`core-patterns\`) | Serialización canónica, \`redactObject\`, \`ClockProvider\`, \`Result\<T, E\>\`, \`ExecutionContext\` y \`PatternIndex\`. | Cero dependencias externas; nunca importa Nivel 1 ni Nivel 2\. |
| \*\*Nivel 1\*\* (\`@lexsank/core-policy\`) | Compilación determinista de políticas, normalización de IR, evaluación concreta y simbólica, sandboxing de reglas y generación de trazas puras. | Prohibido: dependencias npm externas, módulos nativos de Node.js, I/O, red, disco, \`Date.now()\`, estado global mutable o importación cruzada hacia paquetes hermanos de Nivel 1\. |
| \*\*Nivel 2\*\* (Adaptadores y Puentes: \`adapter-persistence\`, \`app-shell\`) | Persistencia de políticas compiladas/versionadas, cachés L1 por tenant, integración con \`PolicyDecisionAuditEmitter\` y sumideros de auditoría/telemetría. | Orquesta la comunicación entre \`@lexsank/core-policy\`, \`@lexsank/core-security\`, \`@lexsank/core-audit\` y \`@lexsank/core-store\`. |
| \*\*Nivel 3\*\* (Aplicación y Dominio LexSank Nexus) | Autorización de flujos de negocio, reglas de clientes, paneles de administración y simulación \*what-if\* de políticas. | Consume únicamente los contratos públicos de Nivel 1/2. |

\---

\#\# 4\. Plan de Desarrollo

| Fase | Hito | Entregables Principales | Estado |
| :---- | :---- | :---- | :---- |
| \*\*Fase 1\*\* | Especificación y Contratos | Definición de tipos inmutables, IR canónico, límites de sandbox, códigos de error y límites de capa. | Completado (2026-12-29) |
| \*\*Fase 2\*\* | Compilador Determinista | Implementación de \`PolicyCompiler\`, normalización/ordenamiento canónico, plegado de constantes y cálculo de \`digestHex\`. | En progreso |
| \*\*Fase 3\*\* | Evaluador Simbólico y Concreto | Motor de evaluación concreta, evaluación parcial con \`unknownPaths\`, extracción de \`residualCondition\` y algoritmos de combinación. | Planeado |
| \*\*Fase 4\*\* | Sandboxing y Límites de Recursos | \`PolicySandboxGuard\`, allowlist estática, anti-prototype-pollution y control de \`maxDepth\`, \`maxNodes\`, \`maxSteps\` y \`AbortSignal\`. | Planeado |
| \*\*Fase 5\*\* | Pruebas y Auditoría de Gobernanza | Suites unitarias de determinismo, fuzzing de reglas hostiles, verificación de cero dependencias y publicación en el monorepo. | Planeado |

\---

LexSank \- [lexsank@lexsank.xyz](mailto:lexsank@lexsank.xyz) \- [http\://lexsank.xyz](http://lexsank.xyz)

---

## Actualización Arquitectónica Cruzada (2026-12-29)

### 1\. Refactorización de Alcance (Sin Solapamientos)

- **Responsabilidad exclusiva de `@lexsank/core-policy`:** Compilación a **IR canónico (`CompiledPolicyIR`)**, **decisiones ABAC** (`allow` / `deny` / `indeterminate` con algoritmos de combinación y obligaciones) y **evaluación simbólica / parcial** (`ResidualConstraint[]`).  
- **Excluido (delegado):**  
  - Expresiones aritméticas generales, lógica libre, precisión monetaria (BCV / IVA 16%) y scripts aislados pertenecen exclusivamente a `@lexsank/core-eval`.  
  - El cálculo de digests criptográficos (`policyDigestHex`, SHA-256) y cualquier firma/hashing puro se delegan exclusivamente a `@lexsank/core-crypto`.

### 2\. Contratos Unificados (`Result` y `ClockProvider`)

- Todas las operaciones de compilación y evaluación retornan `Result<T, PolicyError>` de `@lexsank/core-kernel`.  
- Toda referencia temporal determinista se obtiene de `ClockProvider` de `@lexsank/core-time`.

### 3\. Cotas de Rendimiento por Defecto

| Parámetro | Valor por defecto | Descripción |
| :---- | :---- | :---- |
| `maxDepth` | `32` | Profundidad máxima del árbol IR de políticas |
| `maxNodes` | `2048` | Número máximo de nodos AST/IR por política |
| `maxSteps` | `10000` | Límite de pasos en evaluación concreta/simbólica |
| `maxRulesEvaluated` | `500` | Máximo de reglas evaluadas por decisión |
| `timeoutMs` | `50` ms | Tiempo máximo cooperativo de evaluación |

