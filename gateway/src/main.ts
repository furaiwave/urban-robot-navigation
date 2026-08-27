import 'reflect-metadata';

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module';

const PORT = Number(process.env['PORT'] ?? 3000);

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.enableCors({ origin: true });
  await app.listen(PORT);
  new Logger('Bootstrap').log(`Gateway слухає http://127.0.0.1:${PORT}`);
}

void bootstrap();
