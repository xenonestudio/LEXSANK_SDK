<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->
<!-- Creado: 2026-12-16 | Editado: 2026-12-16 -->

# Fase 4 — Planificador Multiplexado, Framing Binario de 18 Bytes y Backpressure (DWRR)

**Paquete:** `@lexsank/core-transport` (`packages/level-1/core-transport`)  
**Módulos añadidos:**
- `src/mux-frame.ts`: Frame binario Big-Endian de 18 bytes (`0x4C53` `"LS"`), `encodeMuxFrame`/`decodeMuxFrame`, `encodeCreditGrantPayload`/`decodeCreditGrantPayload`.
- `src/scheduler.ts`: `MultiplexedChannelScheduler` (4 anillos de prioridad estricta `0..3` + DWRR con pesos, fragmentación automática con `FIN` y control de flujo por créditos por canal).
- `src/reassembler.ts`: `FrameReassembler` (orden secuencial estricto `OUT_OF_ORDER_FRAGMENT`, cuota `REASSEMBLY_BUFFER_EXCEEDED` y expiración por TTL vía `ClockProvider`).
