# storeBackend

API REST de la tienda construida con **NestJS** siguiendo **arquitectura hexagonal (Ports & Adapters)** y **Railway Oriented Programming (ROP)**.

Este repositorio contiene el esqueleto base: estructura por capas, configuración validada, seguridad, manejo de errores, conexión a PostgreSQL y un endpoint `health` de referencia. Los dominios de negocio se añaden en specs posteriores (`specs/`).

## Requisitos

- Node.js 22 (ver `.nvmrc`) y npm
- Docker y Docker Compose (para PostgreSQL local y la imagen de producción)

## Puesta en marcha

```bash
nvm use
npm install
cp .env.example .env
docker compose up -d        # PostgreSQL 16 en localhost:5432
npm run start:dev
```

- API: `http://localhost:3000/api/v1`
- Health: `GET http://localhost:3000/api/v1/health`
- **Swagger: `http://localhost:3000/api/docs`** (JSON en `/api/docs-json`; `http://localhost:3000/` redirige aquí)

## Estructura

```
src/
├── main.ts                          # Crea la app, llama a setupApp y listen
├── app.module.ts                    # Único @Module: Config, Throttler, TypeORM, controllers y providers
├── domain/                          # Sin NestJS ni TypeORM
│   ├── result.ts                    # Result<T, E> para ROP
│   ├── errors.ts                    # DomainError y errores tipados
│   ├── models/                      # Tipos de dominio (health-status.ts)
│   └── ports/                       # Interfaces + tokens de inyección (health-check.port.ts)
├── application/
│   └── use-cases/                   # Casos de uso: dependen solo de domain
└── infrastructure/
    ├── config/                      # configuration.ts y env.validation.ts (Joi, falla al arrancar)
    ├── adapters/                    # Implementaciones de los puertos
    └── http/                        # Controladores, DTOs de respuesta, setup-app.ts,
                                     # domain-error.mapper.ts, all-exceptions.filter.ts
```

Carpetas globales por capa, organizadas por tipo. No hay módulos por feature: todo se registra en `AppModule`.

### Reglas de dependencias

| Capa | Puede depender de | No puede depender de |
| --- | --- | --- |
| `domain` | nada externo | NestJS, TypeORM, `application`, `infrastructure` |
| `application` | `domain` y puertos | NestJS, TypeORM, `infrastructure` |
| `infrastructure` | todo lo anterior y frameworks | — |

- Los puertos son interfaces con un token de inyección (p. ej. `HEALTH_CHECK_PORT`).
- Los adaptadores (`infrastructure/adapters`) implementan los puertos.
- Los casos de uso se instancian en `app.module.ts` con `useFactory`, para que `application` no dependa de NestJS.
- Path aliases: `@domain/*`, `@application/*`, `@infrastructure/*`.

## Railway Oriented Programming

Los casos de uso **no lanzan errores de negocio**: devuelven un `Result<T, E>` (`src/domain/result.ts`), que es `Ok` (vía feliz) o `Fail` (vía de error con un `DomainError`).

```ts
const reserved = await validateOrder(input)            // Result<Order, ValidationError>
  .flatMapAsync((order) => reserveStock(order));       // Result<Order, ValidationError | ConflictError>

reserved.map(toSummary).match({
  ok: (summary) => summary,
  fail: (error) => { throw toHttpException(error); },
});
```

API: `Result.ok`, `Result.fail`, `isOk`, `isFail`, `map`, `mapError`, `flatMap`, `mapAsync`, `flatMapAsync` y `match`.

Los controladores solo traducen el `Result` a HTTP con `unwrapOrThrowHttp` (`domain-error.mapper.ts`):

| Error de dominio | HTTP |
| --- | --- |
| `ValidationError` | 400 |
| `NotFoundError` | 404 |
| `ConflictError` | 409 |
| `ServiceUnavailableError` | 503 |
| Cualquier error no tipado | 500 (sin stack ni mensaje interno) |

Todas las respuestas de error tienen el mismo formato:

```json
{
  "statusCode": 503,
  "code": "DATABASE_UNAVAILABLE",
  "message": "Database is unavailable",
  "timestamp": "2026-12-16T10:00:00.000Z",
  "path": "/api/v1/health"
}
```

## Seguridad

- `helmet` (cabeceras seguras, sin `X-Powered-By`).
- CORS restringido a `CORS_ORIGINS`.
- Rate limit global con `@nestjs/throttler` (`THROTTLE_LIMIT` peticiones cada `THROTTLE_TTL_MS`; si se supera, responde 429).
- `ValidationPipe` global con `whitelist` y `forbidNonWhitelisted`.
- Errores 500 sin detalles internos; la configuración se valida al arrancar.

## Variables de entorno

| Variable | Obligatoria | Por defecto | Descripción |
| --- | --- | --- | --- |
| `NODE_ENV` | No | `development` | `development`, `test` o `production` |
| `PORT` | No | `3000` | Puerto HTTP |
| `DB_HOST` | **Sí** | — | Host de PostgreSQL |
| `DB_PORT` | No | `5432` | Puerto de PostgreSQL |
| `DB_USER` | **Sí** | — | Usuario de PostgreSQL |
| `DB_PASSWORD` | **Sí** | — | Contraseña de PostgreSQL |
| `DB_NAME` | **Sí** | — | Base de datos |
| `DB_SSL` | No | `false` | Conecta a PostgreSQL por SSL (necesario en la mayoría de Postgres gestionados) |
| `DB_SSL_REJECT_UNAUTHORIZED` | No | `true` | Verifica el certificado del servidor; `false` para certificados autofirmados |
| `CORS_ORIGINS` | **Sí** | — | Orígenes permitidos separados por comas |
| `THROTTLE_TTL_MS` | No | `60000` | Ventana del rate limit en ms |
| `THROTTLE_LIMIT` | No | `100` | Peticiones permitidas por ventana |

Si falta una variable obligatoria, la aplicación no arranca e indica cuál falta.

## Comandos

| Comando | Descripción |
| --- | --- |
| `npm run start:dev` | Arranca en modo desarrollo con recarga |
| `npm run build` | Compila a `dist/` |
| `npm run start:prod` | Ejecuta la versión compilada |
| `npm run lint` | ESLint + Prettier |
| `npm test` | Tests unitarios (`test/unit/**/*.spec.ts`, espejo de `src/`) |
| `npm run test:cov` | Tests unitarios con cobertura (umbral global 80%) |
| `npm run test:e2e` | Tests end-to-end (`test/*.e2e-spec.ts`) |

## Docker

```bash
# PostgreSQL para desarrollo
docker compose up -d
docker compose down

# Imagen de producción (multi-stage, usuario no root)
docker build -t store-backend .
docker run --rm -p 3000:3000 --env-file .env -e DB_HOST=host.docker.internal store-backend
```

## Specs

Cada cambio se describe primero en una spec en `specs/` y se implementa en su propia rama.
