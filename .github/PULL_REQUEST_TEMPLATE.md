## Resumen del cambio
- **Issue relacionado:** Closes #
- **Módulos afectados:** (ej. `core-transport`, `custody-adaptive`, `platform-web`)

## Checklist de verificación local
- [ ] `npm run audit:arch` ejecutado con `violations=0`
- [ ] `npm run build:v020` y `npm run typecheck` sin errores
- [ ] `npm run verify:all` (incluye `formal:check` y `fuzz`) aprobado
- [ ] `npm run release:check` validado (si cambia API pública, se actualizó `docs/api-surface.lock.json`)
- [ ] Test de regresión añadido para el Issue referenciado
- [ ] Entrada registrada en `BITACORA.md` si aplica cambio arquitectónico o de seguridad
