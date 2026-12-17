# SPEC 04 — CORS abierto a cualquier origen

> **Status:** aprobado
> **Depends on:** —
> **Date:** 2026-12-17
> **Objective:** Eliminar la variable de entorno `CORS_ORIGINS` y configurar CORS para que la API acepte peticiones de cualquier origen (`Access-Control-Allow-Origin: *`).

## Por qué existe esta spec

Hoy CORS solo acepta los orígenes que lista `CORS_ORIGINS`, y la variable es obligatoria al arrancar.
Cada frontend nuevo (otro puerto, un dominio de despliegue, una preview) exige tocar la configuración del backend.
La API no tiene autenticación ni usa cookies, así que restringir el origen no protege ningún dato de sesión.
Abrir CORS quita esa fricción sin cambiar la superficie de seguridad real.

## Scope

**In:**

- `setupApp()` (`src/infrastructure/http/setup-app.ts`) llama a `app.enableCors({ origin: '*' })`, sin `credentials`. Métodos y cabeceras usan los valores por defecto del paquete `cors`.
- Eliminar `CORS_ORIGINS` de `EnvironmentVariables` y del esquema Joi (`src/infrastructure/config/env.validation.ts`).
- Eliminar `cors` de `AppConfig`, de `configuration()` y la función `parseList`, que solo usa CORS (`src/infrastructure/config/configuration.ts`).
- Quitar la línea `CORS_ORIGINS=...` de `.env.example` y del `.env` local.
- Actualizar los tests que mencionan la variable:
  - `test/setup-env.ts`
  - `test/unit/infrastructure/config/configuration.spec.ts`
  - `test/unit/infrastructure/config/env.validation.spec.ts`
  - `test/unit/infrastructure/http/setup-app.spec.ts`
- Actualizar la documentación: `README.md` (sección "Seguridad" y tabla "Variables de entorno") y `CLAUDE.md` (sección "App bootstrap").

**Out of scope (for future specs):**

- Credenciales CORS (`credentials: true`), cookies o autenticación.
- Restringir los métodos o las cabeceras permitidos.
- Una lista de orígenes configurable por entorno (por ejemplo, abierto en desarrollo y restringido en producción).
- Cambios en helmet, el rate limit u otras cabeceras de seguridad.

## Data model

Esta spec no introduce estructuras de datos nuevas.
Solo elimina un campo de la configuración existente:

```ts
// src/infrastructure/config/configuration.ts
export interface AppConfig {
  nodeEnv: string;
  port: number;
  database: DatabaseConfig;
  // cors: { origins: string[] };  <- se elimina
  throttle: { ttlMs: number; limit: number };
  wompi: WompiConfig;
}
```

Configuración CORS resultante en `setupApp()`:

```ts
app.enableCors({ origin: '*' });
```

## Implementation plan

1. En `src/infrastructure/http/setup-app.ts`, cambia `enableCors` a `{ origin: '*' }` y deja de leer `cors.origins` de `ConfigService`. En `test/unit/infrastructure/http/setup-app.spec.ts`, reemplaza el test `allows only configured CORS origins` por uno que envía dos `Origin` distintos (`http://allowed.test` y `http://other.test`). El test comprueba que ambas respuestas llevan `access-control-allow-origin: *` y ninguna lleva `access-control-allow-credentials`. Añade un caso de preflight (`OPTIONS /api/v1/items` con `Access-Control-Request-Method: POST`) que responde `204` con `access-control-allow-origin: *`. Quita `CORS_ORIGINS` del entorno o de la configuración que monte ese test, si la usa.
2. En `src/infrastructure/config/configuration.ts`, elimina `cors` de `AppConfig`, la línea `cors: { ... }` de `configuration()` y la función `parseList`. En `test/unit/infrastructure/config/configuration.spec.ts`, quita `CORS_ORIGINS` de la entrada y `cors` del objeto esperado.
3. En `src/infrastructure/config/env.validation.ts`, elimina `CORS_ORIGINS` de `EnvironmentVariables` y del esquema Joi. En `test/unit/infrastructure/config/env.validation.spec.ts`, quítala de `validEnv`, del caso de valores por defecto y de la lista `it.each` de variables obligatorias. Añade un caso que valide un entorno sin `CORS_ORIGINS` y compruebe que no hay error.
4. Quita `process.env.CORS_ORIGINS` de `test/setup-env.ts`. Quita la línea `CORS_ORIGINS=...` de `.env.example` y de `.env`.
5. En `README.md`, cambia "CORS restringido a `CORS_ORIGINS`." por "CORS abierto a cualquier origen (`Access-Control-Allow-Origin: *`), sin credenciales." y borra la fila `CORS_ORIGINS` de la tabla de variables. En `CLAUDE.md`, cambia "CORS from `CORS_ORIGINS`" por "CORS open to any origin (`*`, no credentials)".

## Acceptance criteria

- [ ] `grep -rn CORS_ORIGINS src test .env.example .env README.md CLAUDE.md` no devuelve resultados.
- [ ] La app arranca con `npm run start:dev` sin `CORS_ORIGINS` en `.env`.
- [ ] La app también arranca si `CORS_ORIGINS` sigue definida en el entorno: se ignora gracias a `allowUnknown: true`.
- [ ] Una petición `GET` con cualquier cabecera `Origin` recibe `Access-Control-Allow-Origin: *`.
- [ ] Ninguna respuesta incluye `Access-Control-Allow-Credentials`.
- [ ] Un preflight `OPTIONS` con `Access-Control-Request-Method: POST` responde `204` con `Access-Control-Allow-Origin: *`.
- [ ] `npm run lint`, `npm run build`, `npm run test:cov` (umbral del 80%) y `npm run test:e2e` pasan.

## Decisions

- **Sí:** `origin: '*'`. Es la forma más simple de aceptar cualquier origen, y la API no necesita credenciales.
- **No:** `origin: true` (reflejar el origen de la petición). Solo aporta algo con credenciales, y aquí no las hay.
- **No:** `credentials: true`. La API no tiene autenticación ni cookies. Con cualquier origen permitido, habilitarlas expondría a CSRF entre sitios.
- **Sí:** métodos y cabeceras por defecto del paquete `cors` (`GET,HEAD,PUT,PATCH,POST,DELETE`, con las cabeceras pedidas en el preflight reflejadas). Cubren el uso actual y no obligan a tocar CORS cuando se añadan endpoints.
- **No:** restringir a `GET` y `POST`. Añade mantenimiento sin beneficio real si no hay credenciales.
- **Sí:** eliminar `parseList`. Solo la usaba `CORS_ORIGINS`, y dejarla sería código muerto.
- **No:** mantener `CORS_ORIGINS` como variable opcional. El usuario pidió eliminarla, y una variable que ya no hace nada confunde.
- **Sí:** limpiar también el `.env` local y `CLAUDE.md`, para que nada mencione la variable.

## Risks

| Risk | Mitigation |
| --- | --- |
| Cualquier web puede llamar a la API desde el navegador de un usuario. | La API no tiene sesión ni cookies, así que no hay datos de sesión que robar. El rate limit global (`ThrottlerGuard`) sigue activo. Si algún día se añade autenticación con cookies, hará falta una spec que vuelva a restringir los orígenes. |
| Algún despliegue sigue teniendo `CORS_ORIGINS` definida. | Joi usa `allowUnknown: true`, así que la variable se ignora y no rompe el arranque. |

## What is **not** in this spec

- Credenciales CORS, cookies o autenticación.
- Restringir los métodos o las cabeceras.
- Una configuración CORS distinta por entorno.
- Cambios en helmet o en el rate limit.

Cada uno, si llega, va en su propia spec.
