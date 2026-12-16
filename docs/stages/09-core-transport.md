<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-16 | Editado: 2026-12-16 -->

# Fase 2 — Contrato Base de Transporte y Serialización Determinista (`@lexsank/core-transport`)

**Paquete:** `@lexsank/core-transport` (`packages/level-1/core-transport`)  
**Contratos:** Frame binario Big-Endian `"LXSK"` (`0x4C58534B`), `TransportHeader` con SemVer (`SCHEMA_MAJOR_MISMATCH`), `CanonicalJsonCodec` (`0x01`, Base64url sin padding), `BinaryTlvCodec` (`0x02`), `encodeFrame` / `decodeFrame` y `WebCryptoFrameSigner` (HMAC-SHA256 32B + `timingSafeEqualBytes`).
