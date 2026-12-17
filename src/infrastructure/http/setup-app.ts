import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AllExceptionsFilter } from './all-exceptions.filter';

export const API_PREFIX = 'api/v1';
export const SWAGGER_PATH = 'api/docs';

export const setupApp = <T extends INestApplication>(app: T): T => {
  app.setGlobalPrefix(API_PREFIX);
  // No upgrade-insecure-requests: over plain HTTP it makes browsers request
  // Swagger UI assets via HTTPS, which fails and leaves /api/docs blank.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: { upgradeInsecureRequests: null },
      },
    }),
  );
  app.enableCors({ origin: '*' });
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
