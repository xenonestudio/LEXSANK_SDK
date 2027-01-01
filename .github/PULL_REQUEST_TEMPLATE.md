## Resumen del cambio
- **Issue relacionado:** Closes #
- **Módulos afectados:** (ej. `core-transport`, `custody-adaptive`, `platform-web`)
- **Tamaño del CL:** idealmente ≤ 200–400 líneas (separar refactors de cambios de lógica)

## Checklist de verificación local (Shift-Left)
- [ ] `npm run secret:scan` sin hallazgos (`findings=0`)
- [ ] `npm run audit:arch` ejecutado con `violations=0`
- [ ] `npm run build:sdk` y `npm run typecheck` sin errores
- [ ] `npm run verify:all` (incluye `formal:check` y `fuzz`) aprobado
- [ ] `npm run release:check` validado (si cambia API pública, se actualizó `docs/api-surface.lock.json`)
- [ ] Test enfocado en comportamiento observable y *edge cases* añadido para el cambio
- [ ] Código generado por IA revisado línea por línea (dependencias, APIs reales y complejidad)
- [ ] Entrada registrada en `BITACORA.md` si aplica cambio arquitectónico o de seguridad

## Convención de severidad en Code Review
- **`[blocking]`** — Debe corregirse antes del merge (bugs, vulnerabilidades, fallos de diseño).
- **`[suggestion]`** — Mejora válida, pero no bloquea.
- **`[nit]`** — Detalle menor o preferencia opcional.
