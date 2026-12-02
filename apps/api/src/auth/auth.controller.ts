import {
  Body,
  Controller,
  Get,
  Post,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard } from '../common/auth.guard.js';
import { CurrentUser } from '../common/current-user.decorator.js';
import { AuthenticatedUser } from '../common/auth.types.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { AuthService } from './auth.service.js';

const registerSchema = z
  .object({
    companyName: z.string().trim().min(2).max(150),
    organizationName: z.string().trim().min(2).max(150),
    billingEmail: z.string().trim().email().max(255),
    email: z.string().trim().email().max(255),
    password: z.string().min(12).max(128),
  })
  .strict();

const loginSchema = z
  .object({
    resellerId: z.string().uuid(),
    email: z.string().trim().email().max(255),
    password: z.string().min(12).max(128),
  })
  .strict();

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  register(@Body(new ZodValidationPipe(registerSchema)) body: z.infer<typeof registerSchema>) {
    return this.authService.register(body);
  }

  @Post('login')
  login(@Body(new ZodValidationPipe(loginSchema)) body: z.infer<typeof loginSchema>) {
    return this.authService.login(body);
  }

  @Get('me')
  @UseGuards(AuthGuard)
  me(@CurrentUser() user: AuthenticatedUser) {
    return user;
  }
}
