# SPEC 05 — Despliegue en AWS (EC2 + Docker + HTTPS)

> **Status:** aprobado
> **Depends on:** —
> **Date:** 2026-12-17
> **Objective:** Publicar el backend en una instancia EC2 de la capa gratuita de AWS, con HTTPS y conectado a la base RDS PostgreSQL existente, sin tocar el código de la aplicación.

## Por qué existe esta spec

El backend solo corre en local. El frontend se sirve por HTTPS, así que necesita una API también en HTTPS; si no, el navegador bloquea las llamadas por contenido mixto.
Además, `.env.example` estaba versionado con el host y la contraseña reales de RDS.

## Scope

**In:**

- `.env.example` con valores de ejemplo, sin credenciales reales, y la variable opcional `API_DOMAIN` documentada.
- `docker-compose.prod.yml`: servicio `api` (imagen `store-backend`, construida con `docker build`, solo expuesta en la red interna) y servicio `caddy` (puertos 80/443, certificado de Let's Encrypt automático).
- `Caddyfile`: reverse proxy de `{$API_DOMAIN}` a `api:3000`.
- `.dockerignore`: excluir `Caddyfile` y `docker-compose.prod.yml` de la imagen.
- `README.md`: sección "Despliegue en AWS" y fila `API_DOMAIN` en la tabla de variables.

**Out of scope:**

- CI/CD (GitHub Actions, ECR, despliegue automático).
- Migraciones de TypeORM: el esquema ya existe en RDS.
- Infraestructura como código (Terraform o CloudFormation).
- Balanceador de carga, autoescalado o varias instancias.

## Decisions

- **Sí:** EC2 t3.micro + Docker. Entra en la capa gratuita y es la opción más simple.
- **No:** App Runner, ECS/Fargate o Elastic Beanstalk con balanceador. Generan costos fuera de la capa gratuita o añaden piezas que no hacen falta.
- **Sí:** Caddy con un dominio gratuito (DuckDNS o sslip.io). Da HTTPS sin costo y renueva el certificado solo.
- **Sí:** construir la imagen con `docker build` y que Compose solo la ejecute (`pull_policy: never`). Así no hace falta instalar buildx en Amazon Linux.
- **Sí:** `DB_SSL_REJECT_UNAUTHORIZED=false` contra RDS. Evita empaquetar el bundle de CA de RDS; el tráfico va cifrado y se queda dentro de la VPC.

## Acceptance criteria

- [ ] `.env.example` no contiene hosts ni contraseñas reales.
- [ ] `curl https://<API_DOMAIN>/api/v1/health` responde 200.
- [ ] `https://<API_DOMAIN>/api/docs` muestra Swagger.
- [ ] El puerto 3000 no es accesible desde Internet; solo 80/443.
- [ ] Tras `sudo reboot`, `store-api` y `store-caddy` vuelven a estar *Up*.
- [ ] RDS solo acepta conexiones en 5432 desde el security group de la EC2.

## Risks

| Risk | Mitigation |
| --- | --- |
| La contraseña de RDS quedó en el historial de git. | Cambiar la contraseña maestra de RDS y no reutilizarla. |
| `npm ci` o `nest build` se queda sin memoria en una t3.micro (1 GB). | Crear 1 GB de swap antes del primer build. |
| Se acaban los créditos del Free plan de AWS. | Revisar el saldo en Billing; usar una sola IP pública y apagar lo que no se use. |
