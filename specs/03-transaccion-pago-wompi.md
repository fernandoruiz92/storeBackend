# SPEC 03 — Transacción de pago con tarjeta vía Wompi, entrega y actualización de stock

> **Status:** aprobado
> **Depends on:** SPEC 01 (`01-listado-productos`, en la rama `spec-01-listado-productos`, aún sin mergear)
> **Date:** 2026-12-16
> **Objective:** Exponer `POST /api/v1/transactions`, que crea una transacción `PENDING` con su cliente y su entrega y la cobra con tarjeta en Wompi, y `GET /api/v1/transactions/:id`, que sondea Wompi y, al llegar a estado final, actualiza la transacción, la entrega y el stock del producto.

## Por qué existe esta spec

Cubre los pasos 5 y 6 del proceso de negocio general: el clic en "Pagar" y lo que ocurre cuando el pago termina.
Wompi sandbox suele responder `PENDING` al crear la transacción y el estado final llega segundos después.
Por eso el flujo se parte en dos endpoints: uno crea y cobra, el otro sondea y finaliza.
No se usa el webhook de eventos de Wompi porque exige una URL pública, difícil de tener en local.

Como en la SPEC 01, las tablas `customers`, `transactions` y `deliveries` y sus enums ya existen en la base de datos y no los gestiona esta API.
La spec solo las mapea con entidades TypeORM, sin migración.

## Scope

**In:**

- `POST /api/v1/transactions`: valida la entrada y crea o actualiza el cliente por email (upsert). Crea la transacción `PENDING` y la entrega `PENDING` en una sola transacción de BD. Después tokeniza la tarjeta en Wompi, obtiene los tokens de aceptación, crea la transacción en Wompi y devuelve la transacción con su `id` y su `reference`.
- `GET /api/v1/transactions/:id`: devuelve la transacción. Si sigue `PENDING` y tiene `gatewayTransactionId`, consulta Wompi. Si Wompi devuelve un estado final, la finaliza.
- Finalización idempotente: actualiza `status`, `status_message` y `finalized_at`. Con `APPROVED` descuenta stock de forma atómica y pasa la entrega a `ASSIGNED`. Con `DECLINED`, `VOIDED` o `ERROR`, pasa la entrega a `CANCELLED`.
- Validación de tarjeta en el backend: Luhn, franquicia por BIN (solo VISA y MASTERCARD), CVC, vencimiento, titular y cuotas.
- Importes enviados por el frontend (`productAmount`, `baseFee`, `deliveryFee`, `totalAmount`), con la única comprobación de que `totalAmount` es la suma de los otros tres.
- Puerto `PaymentGatewayPort` y adaptador Wompi con el `fetch` nativo de Node 22.
- Puerto `TransactionRepositoryPort` y adaptador TypeORM. `ProductRepositoryPort` gana el método `findById`.
- Entidades TypeORM de `customers`, `transactions` y `deliveries`.
- Variables de entorno de Wompi validadas con Joi.
- Tests unitarios y e2e. Documentación en Swagger y en `README.md`.

**Out of scope (for future specs):**

- Webhook de eventos de Wompi.
- Reembolso o anulación (`VOIDED`) en Wompi cuando se aprueba sin stock.
- Transiciones de entrega `SHIPPED` y `DELIVERED` (logística).
- Cálculo de tarifas en el backend (tarifa base y envío por configuración o por destino).
- Endpoint de resumen de pago (`GET /checkout/summary`).
- Detalle de producto (`GET /products/:id`) como endpoint HTTP.
- Medios de pago distintos de tarjeta (Nequi, PSE, etc.) y franquicias distintas de VISA y MASTERCARD.
- Listado o búsqueda de transacciones y de clientes.
- Migraciones y seed de las tablas.
- Autenticación de clientes.
- Frontend (página de producto, modal de tarjeta, backdrop de resumen).

## Data model

Tablas existentes (no se modifican):

```sql
CREATE TYPE transaction_status AS ENUM ('PENDING', 'APPROVED', 'DECLINED', 'VOIDED', 'ERROR');
CREATE TYPE delivery_status    AS ENUM ('PENDING', 'ASSIGNED', 'SHIPPED', 'DELIVERED', 'CANCELLED');
CREATE TYPE card_brand         AS ENUM ('VISA', 'MASTERCARD');

-- customers(id, full_name, email UNIQUE, phone_number, legal_id_type, legal_id)
-- transactions(id, reference UNIQUE, customer_id, product_id, quantity,
--   product_amount, base_fee, delivery, total_amount, currency,
--   status, status_message, gateway_transaction_id UNIQUE, payment_method_type,
--   card_brand, card_last_four, installments, created_at, updated_at, finalized_at)
-- deliveries(id, transaction_id UNIQUE, customer_id, recipient_name, phone_number,
--   address_line_1, city, region, country, postal_code, status, created_at, updated_at)
```

Las columnas `updated_at` no tienen trigger: el adaptador las pone a `NOW()` en cada `UPDATE`.

Dominio (sin imports de NestJS ni TypeORM):

```ts
// src/domain/models/transaction.ts
type TransactionStatus = 'PENDING' | 'APPROVED' | 'DECLINED' | 'VOIDED' | 'ERROR';
type FinalTransactionStatus = Exclude<TransactionStatus, 'PENDING'>;
type CardBrand = 'VISA' | 'MASTERCARD';

type TransactionAmounts = {
  productAmount: number; // COP enteros, enviados por el frontend
  baseFee: number;
  deliveryFee: number;   // columna `delivery`
  totalAmount: number;   // = productAmount + baseFee + deliveryFee
};

type Transaction = {
  id: string;
  reference: string;               // 'TX-20261216-AB12CD34'
  customerId: string;
  productId: string;
  quantity: number;
  amounts: TransactionAmounts;
  currency: 'COP';
  status: TransactionStatus;
  statusMessage: string | null;
  gatewayTransactionId: string | null;
  cardBrand: CardBrand;
  cardLastFour: string;
  installments: number;
  createdAt: Date;
  finalizedAt: Date | null;
  delivery: Delivery;
};

const MAX_QUANTITY = 10;
const OUT_OF_STOCK_MESSAGE = 'OUT_OF_STOCK_REFUND_REQUIRED';

// src/domain/models/customer.ts
type CustomerData = {
  fullName: string;
  email: string;          // se normaliza a minúsculas
  phoneNumber: string;
  legalIdType?: 'CC' | 'CE' | 'NIT' | 'PP';
  legalId?: string;
};

// src/domain/models/delivery.ts
type DeliveryStatus = 'PENDING' | 'ASSIGNED' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED';
type DeliveryData = {
  recipientName: string;
  phoneNumber: string;
  addressLine1: string;
  city: string;
  region: string;
  country: string;        // ISO 3166-1 alfa-2, por defecto 'CO'
  postalCode?: string;
};
type Delivery = DeliveryData & { id: string; status: DeliveryStatus };

// src/domain/models/payment-card.ts
type PaymentCard = {
  number: string;         // solo dígitos, 16
  cvc: string;            // 3 dígitos
  expMonth: string;       // '01'..'12'
  expYear: string;        // 2 dígitos, 'YY'
  cardHolder: string;
  installments: number;   // 1..36
};
// Funciones puras: isValidLuhn(number), detectCardBrand(number): CardBrand | null,
// isExpired(expMonth, expYear, now): boolean
// VISA: empieza por 4. MASTERCARD: 51–55 o 2221–2720.
```

Puertos:

```ts
// src/domain/ports/payment-gateway.port.ts
type GatewayTransactionResult = {
  gatewayTransactionId: string;
  status: TransactionStatus;
  statusMessage: string | null;
};
interface PaymentGatewayPort {
  tokenizeCard(card: PaymentCard): Promise<Result<string, ValidationError | ServiceUnavailableError>>;
  createTransaction(input: {
    reference: string;
    amountInCents: number;     // totalAmount * 100
    currency: 'COP';
    customerEmail: string;
    cardToken: string;
    installments: number;
  }): Promise<Result<GatewayTransactionResult, ServiceUnavailableError>>;
  getTransaction(gatewayTransactionId: string):
    Promise<Result<GatewayTransactionResult, ServiceUnavailableError>>;
}
const PAYMENT_GATEWAY_PORT = Symbol('PAYMENT_GATEWAY_PORT');

// src/domain/ports/transaction-repository.port.ts
interface TransactionRepositoryPort {
  // Una transacción de BD: upsert del cliente por email + transactions PENDING + deliveries PENDING.
  createPending(input: {
    reference: string;
    productId: string;
    quantity: number;
    amounts: TransactionAmounts;
    customer: CustomerData;
    delivery: DeliveryData;
    cardBrand: CardBrand;
    cardLastFour: string;
    installments: number;
  }): Promise<Transaction>;
  attachGatewayTransaction(id: string, gatewayTransactionId: string): Promise<void>;
  // Una transacción de BD con SELECT ... FOR UPDATE. Si ya no está PENDING, no hace nada.
  finalize(id: string, result: { status: FinalTransactionStatus; statusMessage: string | null; gatewayTransactionId?: string }):
    Promise<Transaction>;
  findById(id: string): Promise<Transaction | null>;
}
const TRANSACTION_REPOSITORY_PORT = Symbol('TRANSACTION_REPOSITORY_PORT');

// src/domain/ports/product-repository.port.ts (se amplía)
interface ProductRepositoryPort {
  findPage(...): ...;                          // existente (SPEC 01)
  findById(id: string): Promise<Product | null>;
}
```

Reglas de `finalize` dentro de la transacción de BD:

| Estado final | Transacción | Stock | Entrega |
| --- | --- | --- | --- |
| `APPROVED` con stock | `APPROVED`, `finalized_at = NOW()` | `UPDATE products SET stock = stock - :qty WHERE id = :id AND stock >= :qty` afecta 1 fila | `ASSIGNED` |
| `APPROVED` sin stock | `APPROVED`, `status_message = 'OUT_OF_STOCK_REFUND_REQUIRED'` | el `UPDATE` afecta 0 filas; el stock no cambia | `CANCELLED` |
| `DECLINED` / `VOIDED` / `ERROR` | estado recibido, `status_message` de Wompi | sin cambios | `CANCELLED` |

Generación de `reference`: `'TX-' + yyyyMMdd (UTC) + '-' + 8 caracteres [A-Z0-9]` aleatorios (`crypto.randomBytes`, en el caso de uso vía un generador inyectado para poder testear).

Variables de entorno nuevas (obligatorias):

| Variable | Ejemplo | Descripción |
| --- | --- | --- |
| `WOMPI_BASE_URL` | `https://api-sandbox.co.uat.wompi.dev/v1` | URL base de la API de Wompi |
| `WOMPI_PUBLIC_KEY` | `pub_stagtest_...` | Llave pública (tokens y aceptación) |
| `WOMPI_PRIVATE_KEY` | `prv_stagtest_...` | Llave privada (crear y consultar transacciones) |
| `WOMPI_INTEGRITY_SECRET` | `stagtest_integrity_...` | Secreto de la firma de integridad |
| `WOMPI_TIMEOUT_MS` | `10000` | Opcional, por defecto `10000` |

Llamadas del adaptador Wompi:

| Paso | Llamada | Auth |
| --- | --- | --- |
| Tokenizar | `POST /tokens/cards` `{ number, cvc, exp_month, exp_year, card_holder }` | `Bearer WOMPI_PUBLIC_KEY` |
| Aceptación | `GET /merchants/{WOMPI_PUBLIC_KEY}` → `presigned_acceptance.acceptance_token` y `presigned_personal_data_auth.acceptance_token` | — |
| Crear | `POST /transactions` `{ amount_in_cents, currency, signature, customer_email, reference, acceptance_token, accept_personal_auth, payment_method: { type: 'CARD', token, installments } }` | `Bearer WOMPI_PRIVATE_KEY` |
| Consultar | `GET /transactions/{id}` | `Bearer WOMPI_PRIVATE_KEY` |

`signature = sha256(reference + amount_in_cents + currency + WOMPI_INTEGRITY_SECRET)` en hexadecimal.

Contrato HTTP:

```
POST /api/v1/transactions
```

```json
{
  "productId": "6f1c...",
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
}
```

| Campo | Reglas |
| --- | --- |
| `productId` | UUID |
| `quantity` | entero 1 a 10, ≤ stock actual |
| `amounts.*` | enteros ≥ 0; `productAmount` > 0; `totalAmount = productAmount + baseFee + deliveryFee` |
| `customer.fullName` | 1–150 caracteres |
| `customer.email` | email válido, ≤ 150 |
| `customer.phoneNumber` / `delivery.phoneNumber` | 7–20 caracteres, dígitos y `+` opcional al inicio |
| `customer.legalIdType` | opcional, `CC`, `CE`, `NIT` o `PP` |
| `customer.legalId` | opcional, ≤ 30; obligatorio si viene `legalIdType` |
| `card.number` | 16 dígitos, Luhn válido, VISA o MASTERCARD |
| `card.cvc` | 3 dígitos |
| `card.expMonth` / `card.expYear` | `01`–`12` / 2 dígitos; no vencida a fin de mes |
| `card.cardHolder` | 5–100 caracteres |
| `card.installments` | entero 1 a 36 |
| `delivery.addressLine1` / `city` / `region` | ≤ 200 / ≤ 100 / ≤ 100 |
| `delivery.country` | opcional, 2 letras mayúsculas, por defecto `CO` |
| `delivery.postalCode` | opcional, ≤ 10 |

Respuesta `201` de `POST` y `200` de `GET /api/v1/transactions/:id` (mismo esquema):

```json
{
  "id": "0b7e...",
  "reference": "TX-20261216-AB12CD34",
  "status": "PENDING",
  "statusMessage": null,
  "productId": "6f1c...",
  "quantity": 1,
  "amounts": { "productAmount": 89900, "baseFee": 3000, "deliveryFee": 12000, "totalAmount": 104900 },
  "currency": "COP",
  "cardBrand": "VISA",
  "cardLastFour": "4242",
  "installments": 1,
  "createdAt": "2026-12-16T15:00:00.000Z",
  "finalizedAt": null,
  "delivery": { "id": "9a2d...", "status": "PENDING" }
}
```

Errores (formato único del proyecto):

| Caso | HTTP | `code` |
| --- | --- | --- |
| DTO inválido o parámetro no declarado | 400 | (ValidationPipe) |
| `totalAmount` no cuadra | 400 | `AMOUNT_MISMATCH` |
| Luhn inválido | 400 | `INVALID_CARD_NUMBER` |
| Franquicia distinta de VISA/MASTERCARD | 400 | `UNSUPPORTED_CARD_BRAND` |
| Tarjeta vencida | 400 | `CARD_EXPIRED` |
| `:id` no es UUID | 400 | (ParseUUIDPipe) |
| Producto no existe | 404 | `PRODUCT_NOT_FOUND` |
| Transacción no existe | 404 | `TRANSACTION_NOT_FOUND` |
| `quantity` > stock al crear | 409 | `INSUFFICIENT_STOCK` |
| BD caída | 503 | `DATABASE_UNAVAILABLE` |
| Wompi caído en `GET` (la transacción sigue `PENDING`) | 200 | — (se devuelve el estado guardado) |

Convenciones:

- Una vez creada la transacción `PENDING`, un fallo de Wompi en `POST` no devuelve error HTTP. La transacción se finaliza como `ERROR`, con `status_message` (`CARD_TOKENIZATION_FAILED` o `GATEWAY_UNAVAILABLE`) y la entrega en `CANCELLED`. Se responde `201` con ese estado.
- Si Wompi responde un estado final ya en `POST`, se finaliza en ese momento.
- El número de tarjeta y el CVC nunca se persisten ni se escriben en logs ni en respuestas de error. Solo se guardan `card_brand` y `card_last_four`.
- `email` se guarda en minúsculas y con trim.

## Implementation plan

1. Crear `src/domain/models/transaction.ts`, `customer.ts`, `delivery.ts` y `payment-card.ts` con los tipos y constantes del modelo. Añadir a `payment-card.ts` las funciones puras `isValidLuhn`, `detectCardBrand` e `isExpired`. Tests en `test/unit/domain/models/payment-card.spec.ts` con números de prueba VISA (`4242424242424242`) y MASTERCARD (`5555555555554444`, `2223003122003222`), un Luhn inválido, una AMEX (`378282246310005` → `null`) y vencimientos en el mes actual y en el anterior.
2. Crear `src/domain/ports/payment-gateway.port.ts` y `src/domain/ports/transaction-repository.port.ts` con interfaces y tokens. Añadir `findById` a `ProductRepositoryPort` e implementarlo en `TypeOrmProductRepositoryAdapter` (con test). Verificar: `npm run build` pasa.
3. Añadir las variables `WOMPI_*` a `src/infrastructure/config/configuration.ts` (sección `wompi`), a `env.validation.ts` (Joi, obligatorias salvo `WOMPI_TIMEOUT_MS`), a `.env.example` y a `test/setup-env.ts`. Ampliar los tests de configuración y validación.
4. Crear en `src/infrastructure/persistence/` `customer.orm-entity.ts`, `transaction.orm-entity.ts` y `delivery.orm-entity.ts`. Mapear explícitamente los nombres de columna snake_case, con transformer `bigint` → `number` en los importes y `enumName` en los enums existentes. Registrarlas con `TypeOrmModule.forFeature` en `AppModule`. Verificar: `npm run start:dev` arranca contra la BD local sin errores.
5. Crear `src/infrastructure/adapters/typeorm-transaction-repository.adapter.ts` con `createPending`, `attachGatewayTransaction` y `findById`. `createPending` usa `DataSource.transaction`: `INSERT ... ON CONFLICT (email) DO UPDATE` del cliente, insert de la transacción y de la entrega. Tests con `EntityManager` mockeado.
6. Añadir `finalize` al mismo adaptador. Usa `DataSource.transaction`, bloquea la fila con `SELECT ... FOR UPDATE` y sale sin cambios si ya no está `PENDING`. Aplica la tabla de reglas del modelo de datos y pone `updated_at = NOW()`. Tests de los cuatro casos de la tabla y del caso idempotente.
7. Crear `src/infrastructure/adapters/wompi-payment-gateway.adapter.ts` con `fetch` y `AbortSignal.timeout(WOMPI_TIMEOUT_MS)`. Calcula la firma de integridad con `node:crypto` y obtiene los tokens de aceptación antes de crear la transacción. Mapea los estados de Wompi al dominio. Un 4xx de tokenización devuelve `ValidationError` (`CARD_TOKENIZATION_FAILED`). Red, timeout o 5xx devuelven `ServiceUnavailableError` (`GATEWAY_UNAVAILABLE`). Nunca escribe el body de la tarjeta en logs. Tests con `fetch` mockeado: cabeceras de auth, firma correcta, cuerpo de `POST /transactions`, mapeo de estados y errores.
8. Crear `src/application/use-cases/create-transaction.use-case.ts`. Valida importes y tarjeta (Luhn, franquicia, vencimiento) con las funciones de dominio. Carga el producto (404) y comprueba el stock (409). Genera la `reference` con el generador inyectado y llama a `createPending`. Después tokeniza, crea la transacción en Wompi, guarda el `gatewayTransactionId` y finaliza si el estado ya es final. Ante un fallo de Wompi, finaliza como `ERROR`. Las excepciones del repositorio pasan a `ServiceUnavailableError` (`DATABASE_UNAVAILABLE`). Devuelve `Result` y nunca lanza. Tests con puertos mockeados.
9. Crear `src/application/use-cases/get-transaction.use-case.ts`. Devuelve 404 si no existe. Si está `PENDING` con `gatewayTransactionId`, consulta Wompi: con estado final llama a `finalize`, y si Wompi falla devuelve el estado guardado. Tests con puertos mockeados.
10. Crear en `src/infrastructure/http/` `create-transaction.request.dto.ts` (DTOs anidados con `ValidateNested` y `class-validator`), `transaction.response.ts` (Swagger) y `transactions.controller.ts` con `@Post()` y `@Get(':id')` (`ParseUUIDPipe`) en la ruta `transactions`, usando `unwrapOrThrowHttp`. Tests unitarios del controlador.
11. Registrar en `AppModule` el `TransactionsController`, `PAYMENT_GATEWAY_PORT` → `WompiPaymentGatewayAdapter`, `TRANSACTION_REPOSITORY_PORT` → `TypeOrmTransactionRepositoryAdapter` y las factories de ambos casos de uso. Verificar: los endpoints aparecen en `/api/docs` y una compra con la tarjeta de prueba `4242424242424242` contra Wompi sandbox llega a `APPROVED` sondeando el `GET`.
12. Crear `test/transactions.e2e-spec.ts` con `supertest`, que sustituye los dos puertos nuevos, `PRODUCT_REPOSITORY_PORT` y el `DataSource` por mocks. Casos: creación `201` `PENDING`, `GET` que finaliza `APPROVED`, `GET` que finaliza `DECLINED`, importes que no cuadran → 400, Luhn inválido → 400, AMEX → 400, tarjeta vencida → 400, producto inexistente → 404, stock insuficiente → 409, `:id` no UUID → 400, campo no declarado → 400, fallo de Wompi en `POST` → 201 `ERROR`.
13. Documentar en `README.md` los dos endpoints con ejemplo, el flujo de sondeo y las variables `WOMPI_*`.

## Acceptance criteria

- [ ] `POST /api/v1/transactions` con datos válidos y Wompi en `PENDING` responde 201 con `status: "PENDING"`, un `id` UUID y una `reference` con formato `TX-YYYYMMDD-XXXXXXXX`.
- [ ] Tras ese `POST` existen en BD una fila en `transactions` (`PENDING`, con `gateway_transaction_id`) y una en `deliveries` (`PENDING`) enlazadas al cliente.
- [ ] Un segundo `POST` con el mismo email no crea un cliente nuevo y actualiza `full_name` y `phone_number`.
- [ ] `GET /api/v1/transactions/:id` con Wompi en `APPROVED` devuelve `status: "APPROVED"`, `finalizedAt` no nulo y `delivery.status: "ASSIGNED"`, y el `stock` del producto baja exactamente en `quantity`.
- [ ] Con Wompi en `DECLINED`, `VOIDED` o `ERROR`, el `GET` devuelve ese estado, `delivery.status: "CANCELLED"` y el stock no cambia.
- [ ] Con `APPROVED` y stock insuficiente al finalizar, la transacción queda `APPROVED` con `statusMessage: "OUT_OF_STOCK_REFUND_REQUIRED"`, la entrega `CANCELLED` y el stock no es negativo.
- [ ] Repetir el `GET` sobre una transacción ya finalizada no llama a Wompi ni vuelve a descontar stock.
- [ ] Dos `GET` concurrentes sobre la misma transacción `PENDING` que llega a `APPROVED` descuentan el stock una sola vez.
- [ ] Si Wompi no responde durante el `GET`, se responde 200 con el estado guardado (`PENDING`).
- [ ] Si Wompi falla durante el `POST`, se responde 201 con `status: "ERROR"` y `delivery.status: "CANCELLED"`.
- [ ] `totalAmount` distinto de `productAmount + baseFee + deliveryFee` responde 400 con `code: "AMOUNT_MISMATCH"`.
- [ ] Un número que no pasa Luhn responde 400 `INVALID_CARD_NUMBER`; una AMEX válida responde 400 `UNSUPPORTED_CARD_BRAND`; una tarjeta vencida responde 400 `CARD_EXPIRED`.
- [ ] `4242424242424242` se guarda como `card_brand = 'VISA'`, `card_last_four = '4242'`; `5555555555554444` como `MASTERCARD`, `4444`.
- [ ] El número completo y el CVC no aparecen en ninguna tabla, log ni respuesta de error.
- [ ] Un `productId` inexistente responde 404 `PRODUCT_NOT_FOUND`; un `:id` de transacción inexistente responde 404 `TRANSACTION_NOT_FOUND`.
- [ ] `quantity` mayor que el stock responde 409 `INSUFFICIENT_STOCK` y no crea filas.
- [ ] `quantity = 0`, `quantity = 11`, `installments = 37` y un campo no declarado responden 400.
- [ ] La firma enviada a Wompi es `sha256(reference + amount_in_cents + 'COP' + WOMPI_INTEGRITY_SECRET)` y `amount_in_cents = totalAmount * 100`.
- [ ] La app no arranca si falta `WOMPI_BASE_URL`, `WOMPI_PUBLIC_KEY`, `WOMPI_PRIVATE_KEY` o `WOMPI_INTEGRITY_SECRET`, e indica cuál falta.
- [ ] Ningún archivo en `src/domain` ni `src/application` importa `@nestjs/*`, `typeorm` ni `node:crypto`.
- [ ] `CreateTransactionUseCase` y `GetTransactionUseCase` devuelven `Result` y no lanzan excepciones.
- [ ] No se crea ninguna migración y `synchronize` sigue en `false`.
- [ ] `GET /api/docs` documenta ambos endpoints con el cuerpo de entrada y el esquema de respuesta.
- [ ] `npm run lint`, `npm run build`, `npm run test:cov` (≥ 80%) y `npm run test:e2e` pasan.

## Decisions

- **Sí:** `POST` que crea y cobra + `GET` que sondea y finaliza. Wompi sandbox responde `PENDING` y el estado final llega después; no requiere URL pública.
- **No:** un único `POST` síncrono con sondeo interno. Peticiones largas y riesgo de timeout en el cliente.
- **No:** webhook de eventos de Wompi. Necesita URL pública y validación de firma del evento; queda para otra spec.
- **Sí:** el backend recibe los datos de tarjeta y los tokeniza en Wompi. Decisión del usuario: simplifica el frontend.
- **No:** tokenizar en el frontend con la llave pública. Era la opción recomendada por PCI, descartada por el usuario.
- **Sí:** las tarifas (`baseFee`, `deliveryFee`) y `productAmount` llegan del frontend; el backend solo comprueba que `totalAmount` es la suma. Decisión del usuario.
- **No:** recalcular `productAmount` con el precio de la BD ni configurar tarifas por entorno. Descartado por el usuario; ver riesgos.
- **Sí:** descontar stock solo al finalizar `APPROVED`, con `UPDATE ... WHERE stock >= qty` en la misma transacción de BD que la transacción y la entrega. Evita stock negativo sin lógica de compensación.
- **No:** reservar stock al crear `PENDING`. Obliga a devolverlo en `DECLINED`/`ERROR`/`VOIDED`.
- **Sí:** con `APPROVED` sin stock, la transacción queda `APPROVED` con `OUT_OF_STOCK_REFUND_REQUIRED` y la entrega `CANCELLED`. El cobro es real y no se puede ocultar.
- **No:** anular en Wompi automáticamente. Más alcance; el reembolso va en otra spec.
- **Sí:** entrega creada `PENDING` junto a la transacción; `APPROVED` → `ASSIGNED`, resto → `CANCELLED`. Los datos de entrega se guardan desde el inicio.
- **No:** `SHIPPED` y `DELIVERED` en esta spec. Pertenecen a logística.
- **Sí:** upsert del cliente por email. Respeta el `UNIQUE` de `email` y permite compras repetidas.
- **Sí:** `quantity` de 1 a 10 y ≤ stock. El tope evita compras masivas por abuso.
- **Sí:** el número de transacción es el `id` UUID, y la `reference` es legible (`TX-YYYYMMDD-XXXXXXXX`). El `id` sirve para el sondeo y la `reference` se envía a Wompi y se muestra al cliente.
- **Sí:** validar Luhn, franquicia por BIN y vencimiento en el backend. Rechaza tarjetas mal formadas antes de llamar a Wompi.
- **Sí:** `legalIdType` y `legalId` opcionales, como en la tabla.
- **Sí:** `fetch` nativo de Node 22 con `AbortSignal.timeout`. Evita una dependencia HTTP nueva.
- **No:** `axios` / `@nestjs/axios`. No aporta nada necesario aquí.
- **Sí:** firma de integridad y aceptación de términos (`acceptance_token`, `accept_personal_auth`) obtenidos por el backend. Wompi los exige para crear la transacción.
- **Sí:** una vez creada la fila `PENDING`, un fallo de Wompi en `POST` finaliza la transacción como `ERROR` y responde 201. La fila no queda `PENDING` para siempre.
- **Sí:** `finalize` idempotente con `SELECT ... FOR UPDATE`. El sondeo del frontend puede lanzar `GET` concurrentes.
- **Sí:** mapear tablas existentes sin migración, igual que la SPEC 01.
- **Sí:** spec numerada `03`. El `02` queda reservado para la rama `spec-02-imagenes-productos`.

## Risks

| Risk | Mitigation |
| --- | --- |
| Los importes vienen del frontend y pueden manipularse (pagar menos que el precio real) | Aceptado por el usuario. El backend comprueba al menos que `totalAmount` cuadra. Recalcular `productAmount` desde la BD es un cambio pequeño en `CreateTransactionUseCase` si se decide más adelante. |
| El backend recibe número de tarjeta y CVC (alcance PCI DSS) | Solo HTTPS en despliegue. No se persisten. No se loguean (ni en `AllExceptionsFilter` ni en el adaptador). Test que verifica que no aparecen en respuestas de error. |
| Upsert por email permite que un tercero sobrescriba nombre y teléfono de un cliente existente | Aceptable sin autenticación de clientes; la entrega guarda su propio nombre y teléfono por transacción. |
| Cobro aprobado sin stock disponible | `status_message = 'OUT_OF_STOCK_REFUND_REQUIRED'` permite localizar los casos; el reembolso va en otra spec. |
| El cliente cierra el navegador y nadie sondea: la transacción queda `PENDING` | Cualquier `GET` posterior la finaliza. Un job de conciliación o el webhook irían en otra spec. |
| `GET` concurrentes descuentan stock dos veces | `SELECT ... FOR UPDATE` y salida temprana si ya no está `PENDING`; test de idempotencia. |
| Cambios en la API de Wompi (campos de aceptación, URL sandbox) | Toda la integración está aislada en `WompiPaymentGatewayAdapter`; la URL va por entorno. |
| Las entidades no coinciden con las tablas reales (enums, `delivery` como nombre de columna) | Mapeo explícito de columnas y `enumName`; `synchronize: false`; verificación manual en el paso 4 contra la BD local. |
| SPEC 01 no está mergeada en `main` (`Product`, `ProductRepositoryPort`, `ProductOrmEntity` no existen ahí) | La rama `spec-03-transaccion-pago-wompi` debe partir de `spec-01-listado-productos`, o esta debe mergearse antes. |
| El rate limit global (100/min) corta el sondeo de varios clientes tras una misma IP | El frontend sondea cada 2–3 s con un máximo de intentos; ajustar `THROTTLE_LIMIT` si hace falta. |

## What is **not** in this spec

- Webhook de eventos de Wompi y job de conciliación.
- Reembolso o anulación de pagos.
- Estados de entrega `SHIPPED` y `DELIVERED`.
- Cálculo de tarifas en el backend y endpoint de resumen.
- Endpoint de detalle de producto.
- Otros medios de pago y franquicias.
- Listados de transacciones y clientes.
- Migraciones, seed y autenticación.
- Frontend.

Cada uno de estos, cuando llegue, va en su propia spec.
