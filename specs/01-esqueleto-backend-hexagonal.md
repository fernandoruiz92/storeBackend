# SPEC 01 — Esqueleto del backend NestJS con arquitectura hexagonal

> **Status:** Aprobado
> **Depends on:** —
> **Date:** 2026-12-16
> **Objective:** Crear el proyecto `storeBackend` en NestJS con la estructura hexagonal por módulos, los transversales de seguridad, configuración, errores y ROP, conexión a PostgreSQL y un módulo `health` de referencia, listo para añadir los dominios de negocio en specs posteriores.

## Por qué existe esta spec

La prueba evalúa arquitectura hexagonal (Ports & Adapters), ROP, OWASP, cobertura >80% y despliegue.
Si cada dominio (productos, transacciones, clientes, entregas) define estas bases por su cuenta, quedarán inconsistentes.
Esta spec fija una sola vez la estructura y las piezas compartidas, y las demuestra con un módulo pequeño (`health`) que sigue el patrón completo.

## Scope

**In:**

- Proyecto NestJS en `C:\Personal\storeBackend` con Node 22, npm, TypeScript estricto, ESLint y Prettier.
- Repositorio git inicializado con `.gitignore` y `.nvmrc`.
- Estructura hexagonal por módulo: `src/modules/<modulo>/{domain,application,infrastructure}` más `src/shared` y `src/config`.
- Path aliases `@shared/*`, `@modules/*`, `@config/*` en `tsconfig.json` y Jest.
- Tipo `Result<T, E>` propio para ROP en `src/shared/domain/result.ts`.
- Jerarquía de errores de dominio tipados y su mapeo a HTTP con un filtro global.
- Configuración con `@nestjs/config` y validación Joi que falla al arrancar si falta una variable.
- `.env.example` con todas las variables.
- Seguridad: `helmet`, CORS configurable, rate limit con `@nestjs/throttler`, `ValidationPipe` global con `whitelist` y `forbidNonWhitelisted`.
- Prefijo global `/api/v1` y Swagger en `/api/docs`.
- Conexión TypeORM a PostgreSQL sin entidades (`autoLoadEntities: true`, `synchronize: false`).
- `docker-compose.yml` con PostgreSQL 16 para desarrollo local.
- Módulo `health` hexagonal: `GET /api/v1/health` verifica la base de datos.
- `Dockerfile` multi-stage de producción y `.dockerignore`.
- Jest con umbral de cobertura global del 80%.
- `README.md` con estructura de carpetas, variables y comandos.

**Out of scope (for future specs):**

- Módulos de negocio: `product`, `transaction`, `customer`, `delivery` (cada uno en su spec).
- Migraciones TypeORM y seed de productos (llegan con la spec de productos).
- Integración con la API de la pasarela de pagos y sus variables de entorno.
- Despliegue en AWS e infraestructura como código.
- Pipeline de CI.
- Frontend.

## Data model

Esta spec no introduce tablas ni entidades persistidas.
Introduce estas estructuras compartidas.

```ts
// src/shared/domain/result.ts
type Result<T, E extends DomainError = DomainError> = Ok<T> | Fail<E>;
// API mínima: Result.ok(value), Result.fail(error), isOk(), isFail(),
// map(fn), flatMap(fn), mapError(fn), match({ ok, fail })
// Async: ResultAsync helpers o flatMap que acepte Promise<Result<...>>
```

```ts
// src/shared/domain/errors/
abstract class DomainError { code: string; message: string; }
class ValidationError extends DomainError {}         // -> 400
class NotFoundError extends DomainError {}           // -> 404
class ConflictError extends DomainError {}           // -> 409
class ServiceUnavailableError extends DomainError {} // -> 503
// Cualquier error no tipado -> 500 sin exponer stack ni mensaje interno
```

```ts
// Formato único de error HTTP
{ statusCode: number; code: string; message: string | string[]; timestamp: string; path: string }
```

```ts
// src/modules/health/domain/
type HealthStatus = { status: 'up' | 'down'; database: 'up' | 'down'; checkedAt: string };
interface HealthCheckPort { checkDatabase(): Promise<boolean>; } // token: HEALTH_CHECK_PORT
```

Variables de entorno (`.env.example`):

```
NODE_ENV=development
PORT=3000
DB_HOST=localhost
DB_PORT=5432
DB_USER=store
DB_PASSWORD=store
DB_NAME=store
CORS_ORIGINS=http://localhost:5173
THROTTLE_TTL_MS=60000
THROTTLE_LIMIT=100
```

Estructura de carpetas objetivo:

```
storeBackend/
├── src/
│   ├── main.ts
│   ├── app.module.ts
│   ├── config/
│   │   ├── configuration.ts
│   │   └── env.validation.ts
│   ├── shared/
│   │   ├── domain/
│   │   │   ├── result.ts
│   │   │   └── errors/
│   │   └── infrastructure/
│   │       ├── database/database.module.ts
│   │       └── http/
│   │           ├── setup-app.ts
│   │           ├── domain-error.mapper.ts
│   │           └── all-exceptions.filter.ts
│   └── modules/
│       └── health/
│           ├── domain/
│           │   ├── health-status.ts
│           │   └── ports/health-check.port.ts
│           ├── application/
│           │   └── check-health.use-case.ts
│           ├── infrastructure/
│           │   ├── adapters/typeorm-health-check.adapter.ts
│           │   └── http/health.controller.ts
│           └── health.module.ts
├── test/
├── specs/
├── docker-compose.yml
├── Dockerfile
├── .dockerignore
├── .env.example
├── .nvmrc
└── README.md
```

Convenciones:

- `domain` no importa nada de NestJS, TypeORM ni `infrastructure`.
- `application` depende solo de `domain` y de puertos (interfaces + tokens de inyección).
- `infrastructure` implementa puertos (adapters) y expone controladores HTTP.
- Los casos de uso devuelven `Result` y nunca lanzan errores de negocio.
- Los controladores solo traducen `Result` a respuesta HTTP mediante `domain-error.mapper.ts`.
- Los tests unitarios viven junto al archivo: `*.spec.ts`.

## Implementation plan

1. Crear el proyecto con `nest new storeBackend --package-manager npm --skip-git` en `C:\Personal`. Eliminar `app.controller.ts`, `app.service.ts` y su test de ejemplo. Añadir `.nvmrc` con `22`. Ejecutar `git init` con `.gitignore` que incluya `.env`. Verificar: `npm run start:dev` arranca.
2. Activar `strict` en `tsconfig.json` y configurar los path aliases `@shared/*`, `@modules/*`, `@config/*` en `tsconfig.json` y `moduleNameMapper` de Jest. Configurar en Jest `coverageThreshold.global` en 80 y `collectCoverageFrom` excluyendo `main.ts`, `*.module.ts` y `*.port.ts`. Verificar: `npm test` y `npm run lint` pasan.
3. Añadir `@nestjs/config` y `joi`. Crear `src/config/configuration.ts`, `src/config/env.validation.ts` y `.env.example`. Registrar `ConfigModule.forRoot({ isGlobal: true, validationSchema })`. Tests del esquema. Verificar: arrancar sin `DB_HOST` falla con mensaje claro.
4. Crear `src/shared/domain/result.ts` con su API y `result.spec.ts` cubriendo ok, fail, map, flatMap (sync y async), mapError y match.
5. Crear `src/shared/domain/errors/` con `DomainError` y los cuatro errores tipados, más tests.
6. Crear `src/shared/infrastructure/http/domain-error.mapper.ts` y `all-exceptions.filter.ts` con el formato único de error. Tests de cada mapeo, de `HttpException` de Nest y del error desconocido sin fuga de detalles.
7. Crear `src/shared/infrastructure/http/setup-app.ts` que aplique prefijo `api/v1`, `helmet`, CORS desde `CORS_ORIGINS`, `ValidationPipe` global, el filtro global y Swagger en `/api/docs`. Registrar `ThrottlerModule` y `ThrottlerGuard` global en `AppModule`. `main.ts` solo llama a `setupApp` y `listen`. Verificar: `/api/docs` carga y las respuestas incluyen cabeceras de `helmet`.
8. Crear `docker-compose.yml` con `postgres:16-alpine`, volumen nombrado y healthcheck. Crear `src/shared/infrastructure/database/database.module.ts` con `TypeOrmModule.forRootAsync` desde config, `autoLoadEntities: true` y `synchronize: false`. Verificar: `docker compose up -d` y la API conecta.
9. Crear el módulo `health`: `HealthStatus`, `HealthCheckPort` y token `HEALTH_CHECK_PORT` en `domain`; `CheckHealthUseCase` en `application` que devuelve `Result<HealthStatus, ServiceUnavailableError>`; `TypeOrmHealthCheckAdapter` (ejecuta `SELECT 1`) y `HealthController` en `infrastructure`. Tests unitarios del caso de uso, el adaptador y el controlador con mocks del puerto.
10. Añadir un test e2e en `test/health.e2e-spec.ts` con `supertest` que sustituye el puerto por un mock y valida 200 y 503 y el formato de error.
11. Crear `Dockerfile` multi-stage (`node:22-alpine`, build y runtime con `npm ci --omit=dev`, usuario no root, `EXPOSE 3000`) y `.dockerignore`. Verificar: `docker build` termina sin errores.
12. Escribir `README.md`: descripción, requisitos, estructura hexagonal, explicación de ROP, variables de entorno, comandos (`start:dev`, `test`, `test:cov`, `test:e2e`, docker) y URL de Swagger.

## Acceptance criteria

- [ ] `C:\Personal\storeBackend` es un repositorio git y `.env` está en `.gitignore`.
- [ ] Ningún archivo, nombre de paquete ni texto del repo contiene la palabra del nombre de la empresa de la prueba.
- [ ] `npm run build` termina sin errores con `strict: true`.
- [ ] `npm run lint` termina sin errores.
- [ ] `npm run test:cov` pasa y la cobertura global es ≥ 80% en líneas, ramas, funciones y sentencias.
- [ ] `npm run test:e2e` pasa.
- [ ] Arrancar sin una variable obligatoria hace que la app falle al iniciar indicando la variable.
- [ ] Con `docker compose up -d` y `npm run start:dev`, `GET /api/v1/health` responde 200 con `status: "up"` y `database: "up"`.
- [ ] Con la base de datos detenida, `GET /api/v1/health` responde 503 con el formato único de error.
- [ ] `GET /api/docs` muestra Swagger con el endpoint de health documentado.
- [ ] Las respuestas incluyen las cabeceras de `helmet` (p. ej. `X-Content-Type-Options: nosniff`) y no incluyen `X-Powered-By`.
- [ ] Superar `THROTTLE_LIMIT` peticiones dentro de `THROTTLE_TTL_MS` devuelve 429.
- [ ] Un error no controlado devuelve 500 sin stack ni mensaje interno en el cuerpo.
- [ ] Ningún archivo en `src/modules/*/domain` ni `src/shared/domain` importa `@nestjs/*` ni `typeorm`.
- [ ] `CheckHealthUseCase` devuelve `Result` y no lanza excepciones.
- [ ] `docker build -t store-backend .` termina sin errores y la imagen corre con usuario no root.
- [ ] `README.md` documenta estructura, variables, comandos y URL de Swagger.

## Decisions

- **Sí:** SPEC 01 solo esqueleto. Los dominios de negocio van en specs separadas para mantener cada una pequeña y verificable.
- **No:** backend completo en una spec. Toca más de cuatro dominios.
- **Sí:** PostgreSQL + TypeORM. Recomendado por la prueba, integración nativa con Nest y disponible en RDS.
- **No:** Prisma. Su cliente generado tiende a filtrarse al dominio.
- **No:** DynamoDB. Stock y transacciones son más difíciles de modelar con consistencia.
- **Sí:** `Result<T, E>` propio. Sin dependencias, fácil de testear y de explicar en la entrevista.
- **No:** `neverthrow` y `fp-ts`. Añaden dependencia o curva de aprendizaje sin necesidad.
- **Sí:** carpetas por módulo (`src/modules/<modulo>/{domain,application,infrastructure}`). Escala por feature y encaja con los módulos de Nest.
- **No:** carpetas por capa global. Se enreda al crecer.
- **Sí:** módulo `health` como referencia del patrón completo. Demuestra puerto, adaptador, caso de uso y controlador sin inventar dominio de negocio.
- **No:** crear carpetas vacías de `product`, `transaction`, `customer`, `delivery`. Cada spec crea su módulo.
- **Sí:** `synchronize: false` y sin migraciones en esta spec. No hay entidades todavía; las migraciones llegan con productos.
- **No:** `synchronize: true` en desarrollo. Oculta problemas de esquema que aparecerían en producción.
- **Sí:** Swagger habilitado en todos los entornos. La prueba exige una URL pública de Swagger o Postman en el README.
- **Sí:** Node 22 LTS, npm, ESLint + Prettier del CLI de Nest.
- **Sí:** `setup-app.ts` separado de `main.ts`. Permite reutilizar la misma configuración en los tests e2e.
- **Sí:** proyecto y specs en `C:\Personal\storeBackend`. Las specs viajan con el repo.

## Risks

| Risk | Mitigation |
| --- | --- |
| Postgres no disponible al arrancar en local | `docker-compose.yml` con healthcheck; TypeORM con reintentos de conexión configurados. |
| Cobertura < 80% por archivos de arranque | `collectCoverageFrom` excluye `main.ts`, `*.module.ts` y `*.port.ts`; la lógica de arranque vive en `setup-app.ts`, que sí se prueba vía e2e. |
| Path aliases rompen Jest o el build | Mismo mapeo en `tsconfig.json` y `moduleNameMapper`; el paso 2 se verifica con `npm test` y `npm run build`. |
| Credenciales en el repo público | `.env` en `.gitignore`; solo `.env.example` con valores locales de ejemplo. |

## What is **not** in this spec

- Módulos `product`, `transaction`, `customer`, `delivery`.
- Migraciones y seed de productos.
- Integración con la pasarela de pagos.
- Despliegue en AWS, IaC y CI.
- Frontend.

Cada uno de estos, cuando llegue, va en su propia spec.
