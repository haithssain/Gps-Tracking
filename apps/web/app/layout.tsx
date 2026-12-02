import type { CSSProperties, ReactNode } from 'react';
import { headers } from 'next/headers';
import 'maplibre-gl/dist/maplibre-gl.css';
import './globals.css';
import { BrandProvider, type TenantBrand } from '@/components/brand-provider';

export const metadata = {
  title: 'Fleet tracking',
  description: 'Multi-tenant GPS fleet tracking and telematics',
};

export default async function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  const requestHeaders = await headers();
  const brand: TenantBrand = {
    id: requestHeaders.get('x-tenant-id') ?? '',
    companyName: requestHeaders.get('x-tenant-company') ?? 'Northstar',
    primaryColor:
      requestHeaders.get('x-tenant-primary-color') ?? '#62d8b7',
    logoUrl: requestHeaders.get('x-tenant-logo-url') ?? '',
    brandingError: requestHeaders.get('x-tenant-branding-error') === 'true',
  };
  const style = {
    '--brand-primary': brand.primaryColor,
  } as CSSProperties;

  return (
    <html lang="fr">
      <body style={style}>
        <BrandProvider brand={brand}>{children}</BrandProvider>
      </body>
    </html>
  );
}
