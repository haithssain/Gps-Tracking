'use client';

import { createContext, useContext } from 'react';
import type { ResellerConfig } from '@gps-tracking/shared-types';

export interface TenantBrand extends ResellerConfig {
  brandingError: boolean;
}

const BrandContext = createContext<TenantBrand>({
  id: '',
  companyName: 'Northstar',
  primaryColor: '#62d8b7',
  logoUrl: '',
  brandingError: false,
});

export function BrandProvider({
  brand,
  children,
}: {
  brand: TenantBrand;
  children: React.ReactNode;
}) {
  return <BrandContext.Provider value={brand}>{children}</BrandContext.Provider>;
}

export function useTenantBrand() {
  return useContext(BrandContext);
}
