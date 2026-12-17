# storeBackend

API REST de la tienda construida con **NestJS** siguiendo **arquitectura hexagonal (Ports & Adapters)** y **Railway Oriented Programming (ROP)**.

Este repositorio contiene: estructura por capas, configuración validada, seguridad, manejo de errores, conexión a PostgreSQL y un endpoint `health` de referencia. Los dominios de negocio se añaden en specs posteriores (`specs/`).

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
- Transacciones: `POST http://localhost:3000/api/v1/transactions` y `GET http://localhost:3000/api/v1/transactions/:id`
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

### Transacciones de pago con tarjeta (Wompi)

Cobra un producto con tarjeta (VISA o MASTERCARD) a través de Wompi y registra el cliente, la transacción y la entrega. Las tablas `customers`, `transactions` y `deliveries` ya existen; esta API no las crea ni las migra.

#### Flujo de sondeo

1. El frontend genera el `id` (UUID) de la transacción y envía `POST /api/v1/transactions`. El backend valida la entrada, crea o actualiza el cliente por email y guarda la transacción `PENDING` y su entrega `PENDING`. Después tokeniza la tarjeta en Wompi, obtiene los tokens de aceptación y crea la transacción en Wompi. Responde `201` con la transacción, normalmente en `PENDING`.
2. El frontend sondea `GET /api/v1/transactions/:id` cada 2–3 s, con un número máximo de intentos. Mientras la transacción siga `PENDING`, cada `GET` consulta Wompi.
3. Cuando Wompi devuelve un estado final, la transacción se finaliza una sola vez, aunque lleguen `GET` concurrentes (`SELECT ... FOR UPDATE`):

| Estado de Wompi | Transacción | Stock | Entrega |
| --- | --- | --- | --- |
| `APPROVED` con stock | `APPROVED` | baja en `quantity` | `ASSIGNED` |
| `APPROVED` sin stock | `APPROVED`, `statusMessage: "OUT_OF_STOCK_REFUND_REQUIRED"` | sin cambios | `CANCELLED` |
| `DECLINED`, `VOIDED` o `ERROR` | ese estado | sin cambios | `CANCELLED` |

- Si Wompi falla durante el `POST` después de guardar la transacción, se responde `201` y el estado depende de si pudo haber cobro (ver [Resultado desconocido y conciliación](#resultado-desconocido-y-conciliación)).
- Si Wompi no responde durante el `GET`, se responde `200` con el estado guardado.
- El número de tarjeta y el CVC no se guardan ni se escriben en logs: solo `cardBrand` y `cardLastFour`.
- Los importes los envía el frontend; el backend solo comprueba que `totalAmount = productAmount + baseFee + deliveryFee`.

#### Idempotencia

El `id` lo genera el cliente. Repetir el `POST` nunca cobra dos veces. El `id` se comprueba antes que la tarjeta y el stock:

| Caso | Respuesta |
| --- | --- |
| `id` nuevo | crea y cobra, `201` |
| `id` existente, con el mismo `productId` y `totalAmount` | `201` con la transacción guardada, sin llamar a Wompi |
| `id` existente, con otro `productId` o `totalAmount` | `409` `TRANSACTION_ID_CONFLICT` |

Dos `POST` simultáneos con el mismo `id` dejan una sola fila (`INSERT ... ON CONFLICT (id) DO NOTHING`), y solo cobra el que la crea.

#### Resultado desconocido y conciliación

| Fallo durante el cobro | ¿Pudo cobrar? | Transacción |
| --- | --- | --- |
| Tokenización o tokens de aceptación | no | `ERROR`, `CARD_TOKENIZATION_FAILED` o `GATEWAY_UNAVAILABLE` |
| Wompi responde 4xx al cobro, salvo 408 | no | `ERROR`, `GATEWAY_REJECTED` |
| Red, timeout, 408, 5xx, JSON inválido o respuesta sin `id` | no se sabe | `PENDING`, sin `gatewayTransactionId` |

En el último caso, cada `GET` busca la transacción en Wompi por `reference`:

| Búsqueda | Acción |
| --- | --- |
| encontrada | guarda el id de Wompi y finaliza si el estado es final |
| lista vacía, menos de 2 minutos desde `createdAt` | sigue `PENDING` |
| lista vacía, 2 minutos o más | `ERROR`, `GATEWAY_TRANSACTION_NOT_FOUND` |
| error o respuesta inesperada | sigue `PENDING` |

**Límite: la búsqueda por referencia está sin verificar con una llave válida.** `GET /transactions?reference={reference}` no aparece en la documentación pública de Wompi.
El 2026-12-17 se comprobó en sandbox, sin llaves reales:

- Con `reference`, la ruta responde 401 por la llave. Sin `reference`, responde 422 porque exige `from_date`, `until_date`, `page` y `page_size`. Una ruta inexistente responde 404. Todo apunta a que el filtro existe.
- Falta confirmar la forma de la respuesta. El adaptador espera `{ "data": [{ "id", "reference", "status", "status_message" }] }` y exige que la `reference` coincida.
- Cualquier otra respuesta deja la transacción en `PENDING`, nunca en `ERROR`. En ese caso hay que revisarla a mano en el panel de Wompi.

#### Crear una transacción

```bash
curl -X POST http://localhost:3000/api/v1/transactions \
  -H "Content-Type: application/json" \
  -d '{
    "id": "3f0c8a52-7d0e-4c55-9b1a-2f6f0a7f1c11",
    "productId": "6f1c2a4e-3b7d-4c1a-9f2e-8d5b6a7c9e01",
    "quantity": 1,
    "amounts": { "productAmount": 89900, "baseFee": 3000, "deliveryFee": 12000, "totalAmount": 104900 },
    "customer": {
      "fullName": "Ana Pérez",
      "email": "ana@example.com",
      "phoneNumber": "3001234567",
      "legalIdType": "CC",
      "legalId": "1020304050"
    },
    "card": {
      "number": "4242424242424242",
      "cvc": "123",
      "expMonth": "08",
      "expYear": "28",
      "cardHolder": "ANA PEREZ",
      "installments": 1
    },
    "delivery": {
      "recipientName": "Ana Pérez",
      "phoneNumber": "3001234567",
      "addressLine1": "Calle 10 # 20-30",
      "city": "Bogotá",
      "region": "Cundinamarca",
      "country": "CO",
      "postalCode": "110111"
    }
  }'
```

| Campo | Reglas |
| --- | --- |
| `id` | UUID generado por el cliente |
| `productId` | UUID |
| `quantity` | entero de 1 a 10, ≤ stock actual |
| `amounts.*` | enteros ≥ 0 en COP; `productAmount` > 0; `totalAmount` = suma de los otros tres |
| `customer.fullName` | 1–150 caracteres |
| `customer.email` | email válido, ≤ 150; se guarda en minúsculas |
| `customer.phoneNumber` / `delivery.phoneNumber` | 7–20 caracteres, dígitos y `+` opcional al inicio |
| `customer.legalIdType` | obligatorio: `CC`, `CE`, `NIT` o `PP` |
| `customer.legalId` | obligatorio. `CC` y `CE`: 6–10 dígitos. `NIT`: 9 o 10 dígitos, sin guion. `PP`: 5–20 letras o dígitos |
| `card.number` | 16 dígitos, Luhn válido, VISA o MASTERCARD |
| `card.cvc` | 3 dígitos |
| `card.expMonth` / `card.expYear` | `01`–`12` / 2 dígitos; no vencida a fin de mes |
| `card.cardHolder` | 5–100 caracteres |
| `card.installments` | entero de 1 a 36 |
| `delivery.addressLine1` / `city` / `region` | ≤ 200 / ≤ 100 / ≤ 100 |
| `delivery.country` | opcional, 2 letras mayúsculas, por defecto `CO` |
| `delivery.postalCode` | opcional, ≤ 10 |

Respuesta `201` (el `GET` devuelve el mismo esquema con `200`):

```json
{
  "id": "3f0c8a52-7d0e-4c55-9b1a-2f6f0a7f1c11",
  "reference": "TX-20261216-AB12CD34",
  "status": "PENDING",
  "statusMessage": null,
  "productId": "6f1c2a4e-3b7d-4c1a-9f2e-8d5b6a7c9e01",
  "quantity": 1,
  "amounts": { "productAmount": 89900, "baseFee": 3000, "deliveryFee": 12000, "totalAmount": 104900 },
  "currency": "COP",
  "cardBrand": "VISA",
  "cardLastFour": "4242",
  "installments": 1,
  "createdAt": "2026-12-16T15:00:00.000Z",
  "finalizedAt": null,
  "delivery": { "id": "9a2d4c1e-0000-4000-8000-000000000001", "status": "PENDING" }
}
```

El `id` (UUID) sirve para el sondeo; la `reference` (`TX-YYYYMMDD-XXXXXXXX`) se envía a Wompi y se muestra al cliente.

#### Consultar (y finalizar) una transacción

```bash
curl http://localhost:3000/api/v1/transactions/3f0c8a52-7d0e-4c55-9b1a-2f6f0a7f1c11
```

#### Errores

| Caso | HTTP | `code` |
| --- | --- | --- |
| Cuerpo inválido o campo no declarado | 400 | `BAD_REQUEST` |
| `totalAmount` no cuadra | 400 | `AMOUNT_MISMATCH` |
| `legalId` no corresponde a `legalIdType` | 400 | `INVALID_LEGAL_ID` |
| Luhn inválido | 400 | `INVALID_CARD_NUMBER` |
| Franquicia distinta de VISA/MASTERCARD | 400 | `UNSUPPORTED_CARD_BRAND` |
| Tarjeta vencida | 400 | `CARD_EXPIRED` |
| `:id` no es UUID | 400 | `BAD_REQUEST` |
| Producto no existe | 404 | `PRODUCT_NOT_FOUND` |
| Transacción no existe | 404 | `TRANSACTION_NOT_FOUND` |
| `quantity` mayor que el stock | 409 | `INSUFFICIENT_STOCK` |
| `id` ya usado con otro producto o total | 409 | `TRANSACTION_ID_CONFLICT` |
| Base de datos caída | 503 | `DATABASE_UNAVAILABLE` |

Tarjetas de prueba de Wompi sandbox: `4242424242424242` (VISA, aprobada) y `4111111111111111` (VISA, rechazada).

## Estructura

```
src/
├── main.ts                          # Crea la app, llama a setupApp y listen
├── app.module.ts                    # Único @Module: Config, Throttler, TypeORM, controllers y providers
├── domain/                          # Sin NestJS ni TypeORM
│   ├── result.ts                    # Result<T, E> para ROP
│   ├── errors.ts                    # DomainError y errores tipados
│   ├── models/                      # Tipos y reglas puras (product.ts, transaction.ts, payment-card.ts, ...)
│   └── ports/                       # Interfaces + tokens de inyección (payment-gateway.port.ts, ...)
├── application/
│   └── use-cases/                   # Casos de uso: dependen solo de domain
└── infrastructure/
    ├── config/                      # configuration.ts y env.validation.ts (Joi, falla al arrancar)
    ├── adapters/                    # Implementaciones de los puertos (TypeORM, Wompi con fetch nativo)
    ├── persistence/                 # Entidades TypeORM (products, customers, transactions, deliveries)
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
- CORS abierto a cualquier origen (`Access-Control-Allow-Origin: *`), sin credenciales.
- Rate limit global con `@nestjs/throttler` (`THROTTLE_LIMIT` peticiones cada `THROTTLE_TTL_MS`; si se supera, responde 429).
- `ValidationPipe` global con `whitelist` y `forbidNonWhitelisted`.
- Errores 500 sin detalles internos; la configuración se valida al arrancar.
- Datos de tarjeta: el número y el CVC solo se reenvían a Wompi para tokenizar; nunca se guardan, ni se escriben en logs, ni aparecen en respuestas de error. Desplegar solo detrás de HTTPS.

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
| `THROTTLE_TTL_MS` | No | `60000` | Ventana del rate limit en ms |
| `THROTTLE_LIMIT` | No | `100` | Peticiones permitidas por ventana |
| `WOMPI_BASE_URL` | **Sí** | — | URL base de la API de Wompi (sandbox: `https://api-sandbox.co.uat.wompi.dev/v1`) |
| `WOMPI_PUBLIC_KEY` | **Sí** | — | Llave pública (`pub_stagtest_...`): tokenización de tarjetas y tokens de aceptación |
| `WOMPI_PRIVATE_KEY` | **Sí** | — | Llave privada (`prv_stagtest_...`): crear y consultar transacciones |
| `WOMPI_INTEGRITY_SECRET` | **Sí** | — | Secreto de la firma de integridad: `sha256(reference + amount_in_cents + currency + secreto)` |
| `WOMPI_TIMEOUT_MS` | No | `10000` | Timeout de cada llamada a Wompi en ms |
| `API_DOMAIN` | Solo en `docker-compose.prod.yml` | — | Dominio público para el que Caddy emite el certificado HTTPS (no la lee la app) |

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

- Los tests e2e **no necesitan base de datos ni Wompi**: sustituyen el `DataSource` de TypeORM, los repositorios y los puertos (incluido `PAYMENT_GATEWAY_PORT`) por mocks.
- `test/setup-env.ts` define las variables de entorno de los e2e. Usa `THROTTLE_LIMIT=5` para poder probar el rate limit.
- La cobertura excluye `main.ts`, `*.module.ts` y `*.port.ts`. `npm run test:cov` falla si alguna métrica global baja del 80%.

## Modelo de datos

```mermaid
erDiagram
    customers ||--o{ transactions : "realiza"
    products  ||--o{ transactions : "se compra en"
    transactions ||--o| deliveries : "genera"
    customers ||--o{ deliveries : "recibe"

    products {
        UUID id PK
        VARCHAR sku UK
        VARCHAR name
        TEXT description
        BIGINT price
        INTEGER stock
        VARCHAR image_url
    }
    customers {
        UUID id PK
        VARCHAR full_name
        VARCHAR email UK
        VARCHAR phone_number
        VARCHAR legal_id_type
        VARCHAR legal_id
    }
    transactions {
        UUID id PK
        VARCHAR reference UK
        UUID customer_id FK
        UUID product_id FK
        INTEGER quantity
        BIGINT product_amount
        BIGINT base_fee
        BIGINT delivery
        BIGINT total_amount
        CHAR currency
        transaction_status status
        VARCHAR status_message
        VARCHAR gateway_transaction_id UK
        VARCHAR payment_method_type
        card_brand card_brand
        CHAR card_last_four
        SMALLINT installments
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
        TIMESTAMPTZ finalized_at
    }
    deliveries {
        UUID id PK
        UUID transaction_id FK, UK
        UUID customer_id FK
        VARCHAR recipient_name
        VARCHAR phone_number
        VARCHAR address_line_1
        VARCHAR city
        VARCHAR region
        CHAR country
        VARCHAR postal_code
        delivery_status status
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
    }
```

### Relaciones

| Relación | Cardinalidad | Clave foránea | Al borrar el padre |
| --- | --- | --- | --- |
| `customers` → `transactions` | 1 : N | `transactions.customer_id` | `RESTRICT` (no se puede borrar un cliente con transacciones) |
| `products` → `transactions` | 1 : N | `transactions.product_id` | `RESTRICT` (no se puede borrar un producto con transacciones) |
| `transactions` → `deliveries` | 1 : 0..1 | `deliveries.transaction_id` (`UNIQUE`) | `CASCADE` (la entrega se borra con la transacción) |
| `customers` → `deliveries` | 1 : N | `deliveries.customer_id` | `RESTRICT` |

### Tablas

- **`products`**: catálogo. `sku` único; `price` es un importe entero en pesos, sin centavos (> 0; se multiplica por 100 al enviarlo a Wompi); `stock` ≥ 0.
- **`customers`**: comprador. `email` único y validado con `CHECK`; documento de identidad opcional (`CC`, `CE`, `NIT`, `PP`…).
- **`transactions`**: pago con tarjeta de un producto. `reference` es la referencia propia enviada a la pasarela y `gateway_transaction_id` el id de Wompi. Importes: `product_amount + base_fee + delivery = total_amount` (moneda por defecto `COP`). De la tarjeta solo se guardan marca y últimos 4 dígitos; `installments` entre 1 y 36.
- **`deliveries`**: envío de una transacción, con los datos del destinatario y la dirección (`country` por defecto `CO`).

Tipos enumerados:

- `transaction_status`: `PENDING`, `APPROVED`, `DECLINED`, `VOIDED`, `ERROR`.
- `delivery_status`: `PENDING`, `ASSIGNED`, `SHIPPED`, `DELIVERED`, `CANCELLED`.
- `card_brand`: `VISA`, `MASTERCARD`.

## Docker

```bash
# PostgreSQL para desarrollo
docker compose up -d
docker compose down

# Imagen de producción (multi-stage, usuario no root)
docker build -t store-backend .
docker run --rm -p 3000:3000 --env-file .env -e DB_HOST=host.docker.internal store-backend
```

## Despliegue en AWS (EC2 + Docker + HTTPS)

Despliegue en una sola instancia EC2 de la capa gratuita, con la base en RDS PostgreSQL. `docker-compose.prod.yml` levanta dos contenedores: la API y [Caddy](https://caddyserver.com), que sirve HTTPS con un certificado de Let's Encrypt que obtiene y renueva solo.

### 1. Instancia EC2 (en la misma región y VPC que RDS)

- AMI **Amazon Linux 2023**, tipo **t3.micro** (*Free tier eligible*), en una subred pública con IP pública. Opcional: una Elastic IP.
- Security group `store-backend-sg`: 22 (solo desde tu IP), 80 y 443 (desde `0.0.0.0/0`). El puerto 3000 **no** se abre.
- En el security group de RDS: entrada en 5432 con origen `store-backend-sg`. Cuando todo funcione, quita las reglas `0.0.0.0/0` y desactiva *Publicly accessible* en RDS.

### 2. Dominio gratuito

Crea un subdominio en [DuckDNS](https://www.duckdns.org) (por ejemplo, `store-api.duckdns.org`) que apunte a la IP pública. Sin registro también sirve `<ip-con-guiones>.sslip.io` (por ejemplo, `3-15-20-1.sslip.io`).

### 3. Preparar la instancia

```bash
ssh -i store.pem ec2-user@<IP_PUBLICA>
sudo dnf update -y && sudo dnf install -y docker git
sudo systemctl enable --now docker
sudo usermod -aG docker ec2-user          # sal y vuelve a entrar por SSH
# Docker Compose (Amazon Linux no lo incluye)
sudo mkdir -p /usr/local/lib/docker/cli-plugins
sudo curl -SL https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64 \
  -o /usr/local/lib/docker/cli-plugins/docker-compose
sudo chmod +x /usr/local/lib/docker/cli-plugins/docker-compose
# 1 GB de swap: t3.micro tiene 1 GB de RAM y el build de Nest puede quedarse sin memoria
sudo dd if=/dev/zero of=/swapfile bs=1M count=1024 && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile swap swap defaults 0 0' | sudo tee -a /etc/fstab
```

### 4. Configurar y arrancar

```bash
git clone <url-del-repo> storeBackend && cd storeBackend
cp .env.example .env && nano .env
docker build -t store-backend .
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml logs -f api
```

Valores de producción en `.env`: `DB_HOST` = endpoint de RDS, `DB_SSL=true`, `DB_SSL_REJECT_UNAUTHORIZED=false`, credenciales reales de la base y de Wompi, y `API_DOMAIN` = el dominio del paso 2. `NODE_ENV` y `PORT` los fija el compose. El `.env` **nunca** se sube a git.

### 5. Verificar y actualizar

```bash
curl https://<API_DOMAIN>/api/v1/health      # 200
# Swagger: https://<API_DOMAIN>/api/docs

# Desplegar una versión nueva
git pull && docker build -t store-backend . \
  && docker compose -f docker-compose.prod.yml up -d && docker image prune -f
```

Los contenedores usan `restart: unless-stopped`, así que vuelven a levantarse solos después de reiniciar la instancia.

## Specs

Cada cambio se describe primero en una spec en `specs/` y se implementa en su propia rama.

- Fichero: `specs/NN-slug.md`. Rama: `spec-NN-slug`.
- El comando `/spec-impl` implementa una spec. Su comportamiento se configura en `specs/.spec-config.yml`:

| Opción | Valor actual | Efecto |
| --- | --- | --- |
| `AutoCreateBranch` | `true` | Crea la rama `spec-NN-slug` sin preguntar (`false`: pide confirmación) |
| `AutoCommitSteps` | `false` | No hace commits; los hace el desarrollador (`true`: un commit por paso, `spec-NN-step-MM`) |

La base actual viene de la spec 01 (esqueleto backend hexagonal), disponible en el historial de git (commit `9e4dce7`).
