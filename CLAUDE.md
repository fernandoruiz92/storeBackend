# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

NestJS 11 REST API for a store, built with **hexagonal architecture (Ports & Adapters)** and **Railway Oriented Programming (ROP)**. Currently only a skeleton with a reference `health` endpoint; business domains are added through specs. README and specs are written in Spanish; code identifiers and comments are in English.

## Commands

```bash
npm install && cp .env.example .env
docker compose up -d          # local PostgreSQL 16 on :5432
npm run start:dev             # http://localhost:3000/api/v1, Swagger at /api/docs
npm run build                 # nest build -> dist/
npm run lint                  # ESLint + Prettier, runs with --fix
npm test                      # unit tests (test/unit/**/*.spec.ts)
npm run test:cov              # unit tests + coverage, global threshold 80% (fails below)
npm run test:e2e              # e2e tests (test/*.e2e-spec.ts)
npx jest test/unit/domain/result.spec.ts          # single unit test file
npx jest -t "returns 200"                         # tests matching a name
npx jest --config ./test/jest-e2e.json test/health.e2e-spec.ts   # single e2e file
```

Node 22 (`.nvmrc`). E2E tests do **not** need a running database: they override the TypeORM `DataSource` token and the port providers with mocks, and `test/setup-env.ts` sets the required env vars (note `THROTTLE_LIMIT=5` there, so rate limiting is testable).

## Architecture

Layers live in global folders under `src/` organized by type, not by feature. There are **no feature modules**: everything (controllers, adapters, use cases) is registered in the single `AppModule` (`src/app.module.ts`).

- `src/domain/` — pure TypeScript, no NestJS/TypeORM imports. Contains `result.ts` (`Result<T, E>`), `errors.ts` (`DomainError` subclasses), `models/`, and `ports/` (interfaces each exported alongside a `Symbol` injection token, e.g. `HEALTH_CHECK_PORT`).
- `src/application/use-cases/` — plain classes depending only on `domain` (no NestJS decorators). They are wired in `AppModule` with `useFactory` + `inject: [PORT_TOKEN]` precisely so this layer stays framework-free.
- `src/infrastructure/` — `adapters/` implement ports (`@Injectable`), `http/` holds controllers, response DTOs (Swagger classes), error mapping and `setup-app.ts`; `config/` holds `configuration.ts` and Joi `env.validation.ts` (app fails at boot if a required var is missing).

Path aliases `@domain/*`, `@application/*`, `@infrastructure/*` are defined in `tsconfig.json` and mirrored in both Jest configs (`package.json` and `test/jest-e2e.json`) — update all three if adding one.

### Adding a feature (pattern to follow)

1. Port interface + token in `domain/ports/`, model types in `domain/models/`.
2. Use case in `application/use-cases/` returning `Promise<Result<T, SomeDomainError>>`.
3. Adapter in `infrastructure/adapters/`, controller + response DTO in `infrastructure/http/`.
4. Register controller, `{ provide: TOKEN, useClass: Adapter }`, and the use case factory in `AppModule`.
5. Unit tests under `test/unit/` mirroring the `src/` path.

### ROP and error handling

- Use cases **never throw business errors**; they return `Result.ok(...)` / `Result.fail(new XError(...))`. Chain with `map`, `flatMap`, `mapAsync`, `flatMapAsync`, `mapError`, `match`.
- Controllers translate with `unwrapOrThrowHttp(result)` (`infrastructure/http/domain-error.mapper.ts`): `ValidationError`→400, `NotFoundError`→404, `ConflictError`→409, `ServiceUnavailableError`→503. New `DomainError` subclasses must be added to `domainErrorToHttpStatus` or they map to 500.
- `AllExceptionsFilter` produces the uniform error body `{ statusCode, code, message, timestamp, path }`; untyped errors become 500 with no internal message/stack.

### App bootstrap

`setupApp()` (`infrastructure/http/setup-app.ts`) applies global prefix `api/v1`, helmet, CORS open to any origin (`*`, no credentials), global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`), the exception filter, Swagger at `api/docs`, and a `/` → Swagger redirect. It is shared by `main.ts` and the e2e tests — put global app config there, not in `main.ts`. A global `ThrottlerGuard` is registered as `APP_GUARD`.

TypeORM uses `autoLoadEntities: true` and `synchronize: false` (schema changes need migrations, none exist yet).

## Spec workflow

Every change is first described as a spec in `specs/` (`NN-slug.md`) and implemented on its own branch `spec-NN-slug`. `specs/.spec-config.yml` controls the `/spec-impl` command: `AutoCreateBranch: true` (create branch without asking), `AutoCommitSteps: false` (do not commit steps; committing is up to the user).
