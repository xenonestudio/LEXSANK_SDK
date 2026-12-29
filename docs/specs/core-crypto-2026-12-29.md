# @lexsank/core-crypto \- Arquitectura, Contratos y Plan de Desarrollo

**Fecha:** 2026-12-29  
**Módulo:** `@lexsank/core-crypto`

---

## 1\. Introducción y Visión General

`@lexsank/core-crypto` es la librería criptográfica central de la arquitectura Lexsank Nexus. Su objetivo es proveer primitivas robustas, seguras y de alto rendimiento para el manejo de hashing, firma digital, cifrado simétrico y derivación de claves, cumpliendo con los estándares de seguridad modernos de la industria.

---

## 2\. Arquitectura y Estructura de Capas

El módulo está diseñado bajo una estricta separación de responsabilidades en tres capas principales:

```
+-------------------------------------------------------+
|                 Capa de Interfaz / API                 |
|      (Exports públicos, Tipos TS, Adaptadores)        |
+-------------------------------------------------------+
                           |
                           v
+-------------------------------------------------------+
|             Capa de Lógica Criptográfica              |
|   (Hashing, Firmas Ed25519/ECDSA, AES-GCM, Argon2id)  |
+-------------------------------------------------------+
                           |
                           v
+-------------------------------------------------------+
|           Capa de Primitivas y de Bajo Nivel          |
|    (Web Crypto API, bindings nativos seguros, etc.)   |
+-------------------------------------------------------+
```

### Límites de Capa

1. **Capa de Primitivas (Low-Level):** Interactúa directamente con entornos seguros (Web Crypto API / Node.js `crypto`). Prohíbe estrictamente lógica de negocio o validación de esquemas.  
2. **Capa de Lógica Criptográfica:** Implementa los algoritmos y orquesta operaciones combinadas (ej. derivación de llaves \+ cifrado autenticado).  
3. **Capa de Interfaz / API:** Expone únicamente las funciones públicas tipadas y contratos TypeScript necesarios para el ecosistema Lexsank.

---

## 3\. Contratos y Especificación de Primitivas

### 3.1. Hashing

* **Algoritmos soportados:** SHA-256, SHA-512, BLAKE3 (vía bindings optimizados).  
* **Contrato TypeScript:**

```ts
export interface HashOptions {
  encoding?: 'hex' | 'base64' | 'buffer';
}
export function hash(data: Uint8Array | string, algorithm?: 'SHA-256' | 'SHA-512' | 'BLAKE3', options?: HashOptions): Promise<string | Uint8Array>;
```

### 3.2. Firma Digital

* **Algoritmos soportados:** Ed25519, ECDSA (p256 / secp256k1).  
* **Contrato TypeScript:**

```ts
export interface KeyPair {
  publicKey: Uint8Array;
  privateKey: Uint8Array;
}
export function generateKeyPair(algorithm: 'Ed25519' | 'ECDSA'): Promise<KeyPair>;
export function sign(message: Uint8Array, privateKey: Uint8Array, algorithm: string): Promise<Uint8Array>;
export function verify(message: Uint8Array, signature: Uint8Array, publicKey: Uint8Array, algorithm: string): Promise<boolean>;
```

### 3.3. Cifrado Simétrico

* **Algoritmos soportados:** AES-256-GCM (con autenticación AEAD integrada).  
* **Contrato TypeScript:**

```ts
export interface CipherPayload {
  ciphertext: Uint8Array;
  iv: Uint8Array;
  tag: Uint8Array;
}
export function encrypt(plaintext: Uint8Array, key: Uint8Array, iv?: Uint8Array): Promise<CipherPayload>;
export function decrypt(payload: CipherPayload, key: Uint8Array): Promise<Uint8Array>;
```

### 3.4. Derivación de Claves (KDF)

* **Algoritmos soportados:** Argon2id (recomendado), HKDF-SHA256.  
* **Contrato TypeScript:**

```ts
export interface KDFOptions {
  iterations?: number;
  memory?: number;
  parallelism?: number;
  salt?: Uint8Array;
  keyLength?: number;
}
export function deriveKey(secret: string | Uint8Array, options?: KDFOptions): Promise<Uint8Array>;
```

---

## 4\. Plan de Desarrollo y Hitos (Roadmap)

- **Fase 1: Diseño y Especificación de Interfaces (Semana 1\)**  
    
  - Definición de tipos y contratos en TypeScript.  
  - Validación de compatibilidad con Web Crypto API y Node.js.


- **Fase 2: Implementación de Primitivas Base (Semanas 2-3)**  
    
  - Módulos de Hashing y Cifrado Simétrico (AES-256-GCM).  
  - Pruebas unitarias de vectores de prueba oficiales (NIST / RFC).


- **Fase 3: Firma Digital y Derivación de Claves (Semanas 4-5)**  
    
  - Implementación de Ed25519 y Argon2id.  
  - Auditoría interna de gestión de memoria para evitar fugas de secretos en crudo.


- **Fase 4: Empaquetado, Documentación y Publicación (Semana 6\)**  
    
  - Integración continua (CI/CD) para pruebas multiplataforma.  
  - Publicación del paquete interno `@lexsank/core-crypto`.

  \---

  ## 5\. Actualización Arquitectónica Cruzada (2026-12-29)

  ### 5.1 Fuente Única de Verdad Criptográfica

* **Consolidación en `@lexsank/core-crypto`:** Todas las primitivas criptográficas puras del ecosistema (hashing SHA-256/SHA-512/BLAKE3, firmas Ed25519/ECDSA, cifrado simétrico AES-256-GCM y derivación de claves Argon2id/HKDF-SHA256) residen exclusivamente en este módulo.  
* Los módulos `@lexsank/core-policy`, `@lexsank/core-store`, `@lexsank/core-stream` y `@lexsank/core-graph` delegan aquí cualquier cálculo de digests/hashes o firmas.

  ### 5.2 Contratos Unificados (`Result` y `ClockProvider`)

  Las operaciones públicas adoptan `Result<T, CryptoError>` de `@lexsank/core-kernel` y `ClockProvider` de `@lexsank/core-time` para trazabilidad de emisión/expiración de claves y firmas sin depender de `Date.now()`.  
  `import type { Result } from "@lexsank/core-kernel";`  
  `import type { ClockProvider } from "@lexsank/core-time";`  
    
  `export interface CryptoOperationContext {`  
    `readonly clock?: ClockProvider;`  
    `readonly limits?: CryptoPerformanceBounds;`  
    `readonly signal?: AbortSignal;`  
  `}`

  ### 5.3 Cotas de Rendimiento por Defecto


| Parámetro | Valor por defecto | Descripción |
| :---- | :---- | :---- |
| `maxPayloadBytes` | `10485760` (10 MiB) | Tamaño máximo de entrada para hash/cifrado en una llamada |
| `maxKdfMemoryKiB` | `65536` (64 MiB) | Tope de memoria para Argon2id |
| `maxKdfIterations` | `10` | Máximo de iteraciones KDF permitidas |
| `timeoutMs` | `500` ms | Timeout cooperativo para operaciones criptográficas |

  