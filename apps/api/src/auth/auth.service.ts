import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { DatabaseService } from '../database/database.service.js';
import type { AuthenticatedUser } from '../common/auth.types.js';
import { issueAccessToken } from '../common/jwt.js';

interface RegisterInput {
  companyName: string;
  organizationName: string;
  billingEmail: string;
  email: string;
  password: string;
}

interface LoginInput {
  resellerId: string;
  email: string;
  password: string;
}

@Injectable()
export class AuthService {
  constructor(private readonly database: DatabaseService) {}

  async register(input: RegisterInput) {
    const resellerId = randomUUID();
    const organizationId = randomUUID();
    const userId = randomUUID();
    const passwordHash = await bcrypt.hash(input.password, 12);

    try {
      await this.database.withTenant(resellerId, async (client) => {
        await client.query(
          'INSERT INTO resellers (id, company_name) VALUES ($1, $2)',
          [resellerId, input.companyName],
        );
        await client.query(
          `INSERT INTO organizations (id, reseller_id, name, billing_email)
           VALUES ($1, $2, $3, $4)`,
          [organizationId, resellerId, input.organizationName, input.billingEmail],
        );
        await client.query(
          `INSERT INTO users (id, reseller_id, organization_id, email, password_hash, role)
           VALUES ($1, $2, $3, lower($4), $5, 'ADMIN')`,
          [userId, resellerId, organizationId, input.email, passwordHash],
        );
      }, organizationId);
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('An account with these details already exists');
      }
      throw error;
    }

    const user: AuthenticatedUser = {
      userId,
      resellerId,
      organizationId,
      role: 'ADMIN',
    };
    return { ...this.issueToken(user), user };
  }

  async login(input: LoginInput) {
    const account = await this.database.withTenant(input.resellerId, async (client) => {
      const result = await client.query<{
        id: string;
        reseller_id: string;
        organization_id: string;
        role: AuthenticatedUser['role'];
        password_hash: string;
      }>(
        `SELECT id, reseller_id, organization_id, role, password_hash
         FROM users WHERE reseller_id = $1 AND email = lower($2)`,
        [input.resellerId, input.email],
      );
      return result.rows[0];
    });

    if (!account || !(await bcrypt.compare(input.password, account.password_hash))) {
      throw new UnauthorizedException('Invalid email, reseller or password');
    }

    const user: AuthenticatedUser = {
      userId: account.id,
      resellerId: account.reseller_id,
      organizationId: account.organization_id,
      role: account.role,
    };
    return { ...this.issueToken(user), user };
  }

  private issueToken(user: AuthenticatedUser) {
    return {
      accessToken: issueAccessToken(user),
      tokenType: 'Bearer',
      expiresIn: '1h',
    };
  }
}
