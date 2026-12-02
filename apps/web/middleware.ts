import { resellerConfigSchema } from '@gps-tracking/shared-types';
import { NextRequest, NextResponse } from 'next/server';

const defaultBrand = {
  id: '',
  companyName: 'Northstar',
  primaryColor: '#62d8b7',
  logoUrl: '',
};

function isBrandingHost(value: string | null): value is string {
  return Boolean(value && /^[a-z0-9.-]+(?::\d{1,5})?$/i.test(value));
}

export async function middleware(request: NextRequest) {
  const headers = new Headers(request.headers);
  const host = request.headers.get('host');
  let brand = defaultBrand;
  let brandingError = false;

  if (isBrandingHost(host)) {
    try {
      const apiUrl =
        process.env.API_INTERNAL_URL ?? 'http://localhost:3000/api/v1';
      const response = await fetch(
        `${apiUrl}/public/branding?host=${encodeURIComponent(host)}`,
        { cache: 'no-store' },
      );
      if (response.ok) {
        const parsed = resellerConfigSchema.safeParse(await response.json());
        if (parsed.success) {
          brand = parsed.data;
        } else {
          brandingError = true;
        }
      } else if (response.status !== 404) {
        brandingError = true;
      }
    } catch {
      brandingError = true;
    }
  }

  headers.set('x-tenant-id', brand.id);
  headers.set('x-tenant-company', brand.companyName);
  headers.set('x-tenant-primary-color', brand.primaryColor);
  headers.set('x-tenant-logo-url', brand.logoUrl);
  headers.set('x-tenant-branding-error', String(brandingError));
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|.*\\.).*)'],
};
