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
- Productos: `GET http://localhost:3000/api/v1/products`
- **Swagger: `http://localhost:3000/api/docs`** (JSON en `/api/docs-json`; `http://localhost:3000/` redirige aquí)

### Listado de productos

Lista los productos de la tabla `products` (la tabla ya existe; esta API no la crea ni la migra), ordenados por `name ASC, id ASC`.

| Param | Default | Reglas |
| --- | --- | --- |
| `page` | 1 | entero ≥ 1 |
| `limit` | 5 | entero de 1 a 50 |
| `filter` | — | opcional, máx. 200 caracteres; coincidencia parcial sin distinguir mayúsculas en `sku`, `name` o `description` |

```bash
curl "http://localhost:3000/api/v1/products?page=1&limit=5&filter=camisa"
```

```json
{
  "items": [
    {
      "id": "6f1c2a4e-3b7d-4c1a-9f2e-8d5b6a7c9e01",
      "sku": "CAM-001",
      "name": "Camisa algodón",
      "description": "Camisa 100% algodón",
      "price": 89900,
      "stock": 12,
      "imageUrl": "https://example.com/images/cam-001.png"
    }
  ],
  "meta": { "page": 1, "limit": 5, "totalItems": 12, "totalPages": 3 }
}
```

`price` está en pesos colombianos (COP). Un parámetro inválido o no declarado responde 400; si la base de datos falla, 503 con `code: "DATABASE_UNAVAILABLE"`.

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
    ├── persistence/                 # Entidades TypeORM (product.orm-entity.ts)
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
- Path aliases: `@domain/*`, `@application/*`, `@infrastructure/*`. Si añades uno, actualiza `tsconfig.json`, la configuración de Jest en `package.json` y `test/jest-e2e.json`.

### Añadir una feature

1. Puerto (interfaz + token `Symbol`) en `domain/ports/` y tipos en `domain/models/`.
2. Caso de uso en `application/use-cases/` que devuelve `Promise<Result<T, XError>>`.
3. Adaptador en `infrastructure/adapters/`; controlador y DTO de respuesta (Swagger) en `infrastructure/http/`.
4. Registro en `AppModule`: el controlador, `{ provide: TOKEN, useClass: Adapter }` y el caso de uso con `useFactory` + `inject: [TOKEN]`.
5. Tests unitarios en `test/unit/`, con la misma ruta que en `src/`.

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

Una subclase nueva de `DomainError` debe añadirse a `domainErrorToHttpStatus`; si no, se responde con 500.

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
| `npm run start:debug` | Igual que `start:dev`, con el inspector de Node activo |
| `npm run build` | Compila a `dist/` |
| `npm run start:prod` | Ejecuta la versión compilada |
| `npm run lint` | ESLint + Prettier (corrige con `--fix`) |
| `npm run format` | Formatea `src/` y `test/` con Prettier |
| `npm test` | Tests unitarios (`test/unit/**/*.spec.ts`, espejo de `src/`) |
| `npm run test:watch` | Tests unitarios en modo watch |
| `npm run test:cov` | Tests unitarios con cobertura (umbral global 80%) |
| `npm run test:e2e` | Tests end-to-end (`test/*.e2e-spec.ts`) |

## Tests

```bash
npx jest test/unit/domain/result.spec.ts                          # un archivo unitario
npx jest -t "returns 200"                                         # tests cuyo nombre coincide
npx jest --config ./test/jest-e2e.json test/health.e2e-spec.ts    # un archivo e2e
```

- Los tests e2e **no necesitan base de datos**: sustituyen el `DataSource` de TypeORM y los puertos por mocks.
- `test/setup-env.ts` define las variables de entorno de los e2e. Usa `THROTTLE_LIMIT=5` para poder probar el rate limit.
- La cobertura excluye `main.ts`, `*.module.ts` y `*.port.ts`. `npm run test:cov` falla si alguna métrica global baja del 80%.

## Base de datos

TypeORM usa `autoLoadEntities: true` y `synchronize: false`: el esquema nunca se sincroniza automáticamente. Todo cambio de esquema necesita una migración (todavía no hay ninguna).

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

- Fichero: `specs/NN-slug.md`. Rama: `spec-NN-slug`.
- El comando `/spec-impl` implementa una spec. Su comportamiento se configura en `specs/.spec-config.yml`:

| Opción | Valor actual | Efecto |
| --- | --- | --- |
| `AutoCreateBranch` | `true` | Crea la rama `spec-NN-slug` sin preguntar (`false`: pide confirmación) |
| `AutoCommitSteps` | `false` | No hace commits; los hace el desarrollador (`true`: un commit por paso, `spec-NN-step-MM`) |

La base actual viene de la spec 01 (esqueleto backend hexagonal), disponible en el historial de git (commit `9e4dce7`).
