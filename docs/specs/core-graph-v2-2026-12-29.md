\# Arquitectura de @lexsank/core-graph

\- \*\*Paquete:\*\* \`@lexsank/core-graph\`  
\- \*\*Nivel arquitectónico:\*\* Nivel 1 (Núcleo puro)  
\- \*\*Fecha:\*\* 2026-12-29  
\- \*\*Carpeta:\*\* \`lexsank\_nexus\`

\#\# 1\. Propósito y Alcance  
\`@lexsank/core-graph\` provee los primitivos puros para la \*\*estructuración, consulta y resolución de dependencias en grafos dirigidos\*\*, \*\*trazabilidad de linaje\*\* y \*\*modelado de relaciones\*\* dentro del ecosistema LexSank Nexus.

\#\# 2\. Límites de Capa y Restricciones  
\- \*\*Cero dependencias externas\*\* (sin librerías de terceros).  
\- \*\*Cero módulos nativos\*\* (portable entre runtimes JS/TS: Node, navegador, edge/workers).  
\- \*\*Sin acoplamiento a persistencia, red ni E/S\*\* (la persistencia y transporte viven en adaptadores de capas superiores).  
\- \*\*Tipado estricto en TypeScript\*\* (sin \`any\`, contratos explícitos e inmutabilidad por defecto).

\#\# 3\. Contratos Principales  
\- \*\*\`NodeId\` / \`EdgeId\`:\*\* Identificadores nominales/tipados para nodos y aristas.  
\- \*\*\`GraphNode\<TData\>\`:\*\* Nodo inmutable con \`id\`, \`kind\`, \`metadata\`/\`data\`.  
\- \*\*\`GraphEdge\<TRelation\>\`:\*\* Arista dirigida con \`id\`, \`from\`, \`to\`, \`relation\`, \`weight?\`.  
\- \*\*\`DirectedGraph\<TNode, TEdge\>\`:\*\* Estructura inmutable/indexada con listas de adyacencia de entrada y salida.  
\- \*\*\`LineageQuery\` / \`LineageTrace\`:\*\* Contratos para rastrear ancestros, descendientes y caminos de linaje.  
\- \*\*\`DependencyResolution\`:\*\* Ordenamiento topológico, detección de ciclos y subgrafos de impacto.  
\- \*\*Errores tipados:\*\* \`CycleDetectedError\`, \`NodeNotFoundError\`, \`DuplicateNodeError\`.

\#\# 4\. Capacidades del Módulo  
1\. \*\*Estructuración:\*\* Inserción/actualización pura de nodos y aristas con validación referencial.  
2\. \*\*Consulta:\*\* Vecinos entrantes/salientes, filtrado por \`kind\` o \`relation\`, búsqueda de caminos.  
3\. \*\*Resolución de dependencias:\*\* Orden topológico (Kahn/DFS), detección y reporte exacto de ciclos.  
4\. \*\*Trazabilidad de linaje:\*\* Recorridos upstream/downstream acotados por profundidad para evitar explosión combinatoria.  
5\. \*\*Serialización estable:\*\* Exportación/importación determinista (JSON canónico) para pruebas, caché y adaptadores.

\#\# 5\. Plan de Desarrollo  
1\. \*\*Fase 1 — Contratos base y tipos:\*\* Definir \`NodeId\`, \`EdgeId\`, \`GraphNode\`, \`GraphEdge\`, errores tipados y constructores validados.  
2\. \*\*Fase 2 — Motor de grafo dirigido:\*\* Implementar índices de adyacencia inmutables y operaciones básicas de consulta.  
3\. \*\*Fase 3 — Resolución y linaje:\*\* Implementar orden topológico, detección de ciclos y trazabilidad upstream/downstream con límite de profundidad.  
4\. \*\*Fase 4 — Serialización y pruebas:\*\* Añadir serialización determinista y suite de pruebas unitarias (grafos vacíos, ciclos, nodos aislados, diamantes y linaje profundo).

---

## 6\. Actualización Arquitectónica Cruzada (2026-12-29)

### 6.1 Delimitación y Dependencias Cruzadas

- Los hashes/digests de serialización determinista de grafos se delegan a `@lexsank/core-crypto`.  
- La persistencia del grafo y sus índices vive en adaptadores de capas superiores apoyados en `@lexsank/core-store`.

### 6.2 Contratos Unificados (`Result` y `ClockProvider`)

Se reemplazan lanzamientos de excepciones ad-hoc por `Result<T, GraphError>` de `@lexsank/core-kernel` (encapsulando `CycleDetectedError`, `NodeNotFoundError`, `DuplicateNodeError`) y se inyecta `ClockProvider` de `@lexsank/core-time` para marcas de tiempo deterministas en trazas de linaje.

```ts
import type { Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";

export interface GraphTraversalOptions {
  readonly clock?: ClockProvider;
  readonly limits?: GraphPerformanceBounds;
  readonly signal?: AbortSignal;
}
```

### 6.3 Cotas de Rendimiento por Defecto

| Parámetro | Valor por defecto | Descripción |
| :---- | :---- | :---- |
| `maxDepth` | `64` | Profundidad máxima en recorridos de linaje upstream/downstream |
| `maxNodes` | `10000` | Límite de nodos visitados por consulta |
| `maxEdges` | `50000` | Límite de aristas recorridas por operación |
| `timeoutMs` | `200` ms | Tiempo máximo cooperativo de resolución/linaje |

