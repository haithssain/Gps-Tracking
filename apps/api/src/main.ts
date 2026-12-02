import 'reflect-metadata';
import './config/environment.js';
import { json, urlencoded, type Request } from 'express';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required');
  }
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must contain at least 32 characters');
  }

  const app = await NestFactory.create(AppModule, { bodyParser: false });
  app.use(
    json({
      limit: '2mb',
      verify: (request, _response, body) => {
        (request as Request & { rawBody?: Buffer }).rawBody = Buffer.from(body);
      },
    }),
  );
  app.use(urlencoded({ extended: true, limit: '2mb' }));
  app.setGlobalPrefix('api/v1');
  app.enableCors({
    origin:
      process.env.CORS_ORIGIN?.split(',').map((value) => value.trim()) || [
        'http://localhost:3001',
      ],
  });
  app.enableShutdownHooks();
  await app.listen(Number(process.env.API_PORT || 3000));
}

void bootstrap();
