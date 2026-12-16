// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { useState } from 'react';
import {
  AccessibilityProvider,
  BentoCell,
  BentoGrid,
  FloatingDock,
  SdkDensityProvider,
  SdkPortalRoot,
  SpatialBadge,
  SpatialButton,
  SpatialDataTable,
  SpatialDialog,
  SpatialInput,
  SpatialSurface,
  SpatialSwitch,
  SpatialTabs,
  SpatialTabsList,
  SpatialTabsPanel,
  SpatialTabsTrigger,
} from '@lexsank/platform-web';
import type { DensityMode } from '@lexsank/platform-web';

declare global {
  interface Window {
    __SDK_RENDER_COUNT__?: number;
  }
}

function InstrumentedSurfaceChild(): React.ReactElement {
  if (typeof window !== 'undefined') {
    window.__SDK_RENDER_COUNT__ = (window.__SDK_RENDER_COUNT__ ?? 0) + 1;
  }
  return (
    <div className="flex flex-col gap-1">
      <span className="sdk-type-overline sdk-text-secondary">
        Óptica Reactiva 120Hz
      </span>
      <p className="sdk-type-h2 sdk-text-primary">Superficie Z3 con 0 re-renders</p>
      <p className="sdk-type-body sdk-text-secondary">
        Mueve el puntero sobre esta superficie para proyectar luz gaussiana en GPU.
      </p>
    </div>
  );
}

const SAMPLE_ROWS = [
  { id: 'core-tokens', name: 'core-tokens', p95Ms: 0.12 },
  { id: 'core-kinematics', name: 'core-kinematics', p95Ms: 0.41 },
  { id: 'platform-web', name: 'platform-web', p95Ms: 1.18 },
] as const;

export function App(): React.ReactElement {
  const [density, setDensity] = useState<DensityMode>('comfortable');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [telemetryOn, setTelemetryOn] = useState(true);
  const [query, setQuery] = useState('');

  return (
    <AccessibilityProvider>
      <SdkPortalRoot theme="dark">
        <SdkDensityProvider mode={density} className="mx-auto max-w-5xl px-6 py-10 pb-28">
          <main className="flex flex-col gap-8">
            <header className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="sdk-type-overline sdk-text-secondary">
                  LEXSANK_SDK v1.0
                </p>
                <h1 className="sdk-type-display sdk-text-primary">Sandbox Espacial Web</h1>
              </div>
              <div className="flex items-center gap-2">
                <SpatialBadge tone="success" liveDot>
                  120 FPS Ready
                </SpatialBadge>
                <SpatialButton variant="secondary" onClick={() => setDensity(density === 'compact' ? 'comfortable' : 'compact')}>
                  Densidad: {density}
                </SpatialButton>
                <SpatialButton variant="primary" onClick={() => setDialogOpen(true)}>
                  Abrir Diálogo
                </SpatialButton>
              </div>
            </header>

            <SpatialSurface
              data-testid="stress-surface"
              elevation="floating"
              interactiveLight
              className="p-6"
            >
              <InstrumentedSurfaceChild />
            </SpatialSurface>

            <BentoGrid>
              <BentoCell span="2x1">
                <SpatialTabs defaultValue="arquitectura">
                  <SpatialTabsList>
                    <SpatialTabsTrigger value="arquitectura">Arquitectura</SpatialTabsTrigger>
                    <SpatialTabsTrigger value="tokens">Tokens OKLCH</SpatialTabsTrigger>
                    <SpatialTabsTrigger value="cinematica">Cinemática</SpatialTabsTrigger>
                  </SpatialTabsList>
                  <SpatialTabsPanel value="arquitectura" className="pt-3 sdk-type-body sdk-text-secondary">
                    Núcleo agnóstico separado en core-tokens, core-bus, core-kinematics y core-a11y.
                  </SpatialTabsPanel>
                  <SpatialTabsPanel value="tokens" className="pt-3 sdk-type-body sdk-text-secondary">
                    Paridad perceptual Delta-E 2000 &lt; 1.0 entre Web (OKLCH) y Android (Oklab).
                  </SpatialTabsPanel>
                  <SpatialTabsPanel value="cinematica" className="pt-3 sdk-type-body sdk-text-secondary">
                    Solucionador analítico de resortes invariante a 60Hz y 120Hz.
                  </SpatialTabsPanel>
                </SpatialTabs>
              </BentoCell>

              <BentoCell span="2x1" className="flex flex-col gap-4">
                <SpatialInput
                  label="Filtro de telemetría"
                  placeholder="ej. 120Hz"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onClear={() => setQuery('')}
                  suffix="ms"
                />
                <div className="flex items-center justify-between">
                  <span className="sdk-type-label text-white">Telemetría activa</span>
                  <SpatialSwitch
                    checked={telemetryOn}
                    onCheckedChange={setTelemetryOn}
                    aria-label="Activar telemetría"
                  />
                </div>
              </BentoCell>
            </BentoGrid>

            <SpatialDataTable
              rows={SAMPLE_ROWS}
              getRowId={(r) => r.id}
              columns={[
                { key: 'name', header: 'Paquete', render: (r) => r.name },
                {
                  key: 'p95',
                  header: 'P95 (ms)',
                  numeric: true,
                  sortable: true,
                  sortValue: (r) => r.p95Ms,
                  render: (r) => `${r.p95Ms.toFixed(2)} ms`,
                },
              ]}
            />

            <SpatialDialog open={dialogOpen} onOpenChange={setDialogOpen} title="Inspector Espacial">
              <p className="sdk-type-body sdk-text-secondary">
                Diálogo con resorte interrumpible y FocusTrapStack LIFO.
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <SpatialButton variant="ghost" onClick={() => setDialogOpen(false)}>
                  Cerrar
                </SpatialButton>
              </div>
            </SpatialDialog>
          </main>

          <FloatingDock
            hidden={dialogOpen}
            items={[
              { id: 'home', label: 'Inicio', icon: <span aria-hidden="true">⌂</span>, active: true, onClick: () => {} },
              { id: 'dialog', label: 'Inspector', icon: <span aria-hidden="true">◎</span>, onClick: () => setDialogOpen(true) },
            ]}
          />
        </SdkDensityProvider>
      </SdkPortalRoot>
    </AccessibilityProvider>
  );
}
