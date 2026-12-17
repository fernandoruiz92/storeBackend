# SPEC 06 — Swagger visible sobre HTTP (CSP sin upgrade-insecure-requests)

> **Status:** aprobado
> **Depends on:** 05
> **Date:** 2026-12-17
> **Objective:** Que Swagger UI cargue cuando la API se sirve por HTTP plano, como en Elastic Beanstalk con instancia única.

## Por qué existe esta spec

`helmet()` con su configuración por defecto envía `Content-Security-Policy: ...; upgrade-insecure-requests`. Con esa directiva el navegador pide por HTTPS el CSS y el JS de Swagger UI. En un entorno que solo sirve HTTP (Elastic Beanstalk con instancia única, sin balanceador) esas peticiones fallan y `/api/docs` queda en blanco. La API responde bien; solo falla la interfaz de Swagger.

## Scope

**In:**

- `src/infrastructure/http/setup-app.ts`: configurar helmet con `contentSecurityPolicy.directives.upgradeInsecureRequests: null`.
- `test/unit/infrastructure/http/setup-app.spec.ts`: comprobar que la CSP sigue presente y no incluye `upgrade-insecure-requests`.

**Out of scope:**

- Servir HTTPS en Elastic Beanstalk (CloudFront, balanceador o certificado propio).
- Cambiar el resto de cabeceras de helmet, incluida `Strict-Transport-Security`: los navegadores la ignoran cuando llega por HTTP.

## Decisions

- **Sí:** quitar solo `upgrade-insecure-requests`. Las demás directivas de la CSP y las cabeceras de helmet se mantienen.
- **Sí:** aplicarlo siempre, no según el entorno. Detrás de HTTPS (Caddy, spec 05) la directiva no aporta nada, porque todos los recursos de Swagger son del mismo origen.

## Acceptance criteria

- [ ] La respuesta incluye `Content-Security-Policy` sin `upgrade-insecure-requests`.
- [ ] `http://<entorno-beanstalk>/api/docs` muestra Swagger UI en el navegador.
- [ ] `npm run lint`, `npm run test:cov` y `npm run test:e2e` pasan.
