// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React from 'react';
import { cn } from '../utils/cn.js';

export interface SdkPortalRootProps extends React.HTMLAttributes<HTMLDivElement> {
  readonly theme?: 'dark' | 'light';
  readonly children?: React.ReactNode;
}

/**
 * Controlled portal root preserving OKLCH theme context and CSS cascade isolation
 * for Strangler Fig adoption alongside legacy CSS frameworks.
 */
export const SdkPortalRoot = React.forwardRef<HTMLDivElement, SdkPortalRootProps>(
  ({ theme = 'dark', className, children, ...props }, ref) => (
    <div
      ref={ref}
      data-sdk-portal-root="true"
      data-theme={theme}
      className={cn('relative isolate', className)}
      {...props}
    >
      {children}
    </div>
  )
);
SdkPortalRoot.displayName = 'SdkPortalRoot';
