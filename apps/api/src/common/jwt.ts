import { UnauthorizedException } from '@nestjs/common';
import { sign, verify } from 'jsonwebtoken';
import { z } from 'zod';
import type { AuthenticatedUser } from './auth.types.js';

const jwtIssuer = 'gps-tracking-api';
const jwtAudience = 'gps-tracking-clients';
const authenticatedUserSchema = z.object({
  userId: z.string().uuid(),
  resellerId: z.string().uuid(),
  organizationId: z.string().uuid(),
  role: z.enum(['ADMIN', 'MANAGER', 'VIEWER']),
});

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('JWT_SECRET must contain at least 32 characters');
  }
  return secret;
}

export function issueAccessToken(user: AuthenticatedUser): string {
  return sign(user, getJwtSecret(), {
    algorithm: 'HS256',
    audience: jwtAudience,
    expiresIn: '1h',
    issuer: jwtIssuer,
  });
}

export function verifyAccessToken(token: string): AuthenticatedUser {
  const secret = getJwtSecret();
  let claims: string | Record<string, unknown>;
  try {
    claims = verify(token, secret, {
      algorithms: ['HS256'],
      audience: jwtAudience,
      issuer: jwtIssuer,
    });
  } catch {
    throw new UnauthorizedException('Invalid or expired bearer token');
  }
  if (typeof claims === 'string') {
    throw new UnauthorizedException('Invalid bearer token claims');
  }

  const parsed = authenticatedUserSchema.safeParse(claims);
  if (!parsed.success) {
    throw new UnauthorizedException('Invalid bearer token claims');
  }
  return parsed.data;
}
