import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AllExceptionsFilter } from './all-exceptions.filter';

export const API_PREFIX = 'api/v1';
export const SWAGGER_PATH = 'api/docs';

export const setupApp = <T extends INestApplication>(app: T): T => {
  const config = app.get(ConfigService);

  app.setGlobalPrefix(API_PREFIX);
  app.use(helmet());
  app.enableCors({
    origin: config.get<string[]>('cors.origins', []),
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Store Backend API')
      .setDescription('Store backend built with hexagonal architecture')
      .setVersion('1.0')
      .build(),
  );
  SwaggerModule.setup(SWAGGER_PATH, app, document);

  const httpAdapter = app.getHttpAdapter();
  httpAdapter.get('/', (_req: unknown, res: unknown) => {
    httpAdapter.redirect(res, 302, `/${SWAGGER_PATH}`);
  });

  return app;
};
