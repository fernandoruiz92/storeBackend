import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { setupApp } from '@infrastructure/http/setup-app';

async function bootstrap(): Promise<void> {
  const app = setupApp(await NestFactory.create(AppModule));
  await app.listen(app.get(ConfigService).getOrThrow<number>('port'));
}
void bootstrap();
