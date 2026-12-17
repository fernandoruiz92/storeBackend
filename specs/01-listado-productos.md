# SPEC 01 — Listado paginado y filtrable de productos

> **Status:** Aprobado
> **Depends on:** —
> **Date:** 2026-12-16 
> **Objective:** Exponer `GET /api/v1/products` que lista los productos de la tabla `products`, filtrando con un único texto opcional que busca en `sku`, `name` y `description`, y paginando con 5 elementos por página por defecto, configurable por parámetro v2.

## Por qué existe esta spec

Es el primer dominio de negocio sobre el esqueleto hexagonal existente (descrito en `CLAUDE.md`).
La tabla `products` ya existe en la base de datos y no la gestiona esta API.
Por eso la spec solo mapea la tabla con una entidad TypeORM, sin migración ni seed.

## Scope

**In:**

- Endpoint `GET /api/v1/products` con query params `page`, `limit` y `filter`.
- Un único filtro `filter`, parcial e insensible a mayúsculas (`ILIKE '%valor%'`), aplicado a `sku`, `name` y `description` combinados con OR.
- Paginación por `page`/`limit`: `page` por defecto 1, `limit` por defecto 5, máximo 50.
- Respuesta `{ items, meta: { page, limit, totalItems, totalPages } }`.
- Orden fijo `name ASC, id ASC`.
- Modelo de dominio `Product`, puerto `ProductRepositoryPort`, caso de uso `ListProductsUseCase`.
- Entidad TypeORM que mapea la tabla `products` existente y adaptador de repositorio.
- DTO de query con `class-validator` y DTOs de respuesta documentados en Swagger.
- Tests unitarios y e2e.

**Out of scope (for future specs):**

- Migración TypeORM de la tabla `products` (la tabla ya existe y se crea fuera de esta API).
- Seed de productos.
- Detalle de producto (`GET /products/:id`).
- Crear, editar o borrar productos.
- Ordenación configurable por parámetro.
- Filtros por precio o stock.
- Caché de resultados.

## Data model

Tabla existente (no se modifica):

```sql
CREATE TABLE IF NOT EXISTS products (
    id             UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    sku            VARCHAR(40)   NOT NULL UNIQUE,
    name           VARCHAR(120)  NOT NULL,
    description    TEXT          NOT NULL,
    price          BIGINT        NOT NULL CHECK (price > 0),
    stock          INTEGER       NOT NULL DEFAULT 0 CHECK (stock >= 0),
    image_url      VARCHAR(500)  NOT NULL
);
```

Dominio (sin imports de NestJS ni TypeORM):

```ts
// src/domain/models/product.ts
type Product = {
  id: string;
  sku: string;
  name: string;
  description: string;
  price: number;    // precio real en pesos colombianos (COP), entero
  stock: number;
  imageUrl: string;
};

type ProductFilters = { filter?: string }; // busca en sku, name o description

// src/domain/models/pagination.ts
type PageRequest = { page: number; limit: number };
type Page<T> = {
  items: T[];
  meta: { page: number; limit: number; totalItems: number; totalPages: number };
};
const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_LIMIT = 5;
const MAX_PAGE_LIMIT = 50;
```

```ts
// src/domain/ports/product-repository.port.ts
interface ProductRepositoryPort {
  findPage(
    filters: ProductFilters,
    page: PageRequest,
  ): Promise<{ items: Product[]; totalItems: number }>;
}
const PRODUCT_REPOSITORY_PORT = Symbol('PRODUCT_REPOSITORY_PORT');
```

Infraestructura:

```ts
// src/infrastructure/persistence/product.orm-entity.ts
@Entity('products')
class ProductOrmEntity {
  id: string;          // uuid
  sku: string;
  name: string;
  description: string;
  price: number;       // bigint con transformer string -> number
  stock: number;
  imageUrl: string;    // columna image_url
}
```

Contrato HTTP:

```
GET /api/v1/products?page=1&limit=5&filter=camisa
```

| Param | Tipo | Default | Reglas |
| --- | --- | --- | --- |
| `page` | entero | 1 | ≥ 1 |
| `limit` | entero | 5 | 1 a 50 |
| `filter` | string | — | opcional, trim, máx. 200 caracteres; busca en `sku`, `name` o `description` |

```json
{
  "items": [
    {
      "id": "6f1c...",
      "sku": "CAM-001",
      "name": "Camisa algodón",
      "description": "Camisa 100% algodón",
      "price": 89900,
      "stock": 12,
      "imageUrl": "https://..."
    }
  ],
  "meta": { "page": 1, "limit": 5, "totalItems": 12, "totalPages": 3 }
}
```

Convenciones:

- `totalPages = ceil(totalItems / limit)`; con `totalItems = 0` vale `0`.
- Una `page` mayor que `totalPages` responde 200 con `items: []` y la `meta` real.
- Un `filter` vacío o solo con espacios tras el trim se ignora.
- En el filtro se escapan `%`, `_` y `\` para que se busquen literalmente.
- Los valores siempre van como parámetros de la consulta, nunca concatenados en el SQL.

## Implementation plan

1. Crear `src/domain/models/product.ts` y `src/domain/models/pagination.ts` con los tipos y constantes del modelo de datos. Crear `src/domain/ports/product-repository.port.ts` con la interfaz y el token `PRODUCT_REPOSITORY_PORT`. Verificar: `npm run build` pasa.
2. Crear `src/application/use-cases/list-products.use-case.ts`. `execute(filters, pageRequest)` devuelve `Promise<Result<Page<Product>, ValidationError | ServiceUnavailableError>>`. Valida `page ≥ 1` y `1 ≤ limit ≤ MAX_PAGE_LIMIT` (`ValidationError` con código `INVALID_PAGINATION`). Normaliza el filtro (trim, se descarta si queda vacío). Llama al puerto y calcula `totalPages`. Si el puerto lanza, devuelve `ServiceUnavailableError` con código `DATABASE_UNAVAILABLE`. Tests en `test/unit/application/use-cases/list-products.use-case.spec.ts` con el puerto mockeado.
3. Crear `src/infrastructure/persistence/product.orm-entity.ts` con `@Entity('products')`, columna `image_url` mapeada a `imageUrl` y transformer `bigint` → `number` en `price`. Registrar `TypeOrmModule.forFeature([ProductOrmEntity])` en `AppModule`. Verificar: `npm run start:dev` arranca sin errores.
4. Crear `src/infrastructure/adapters/typeorm-product-repository.adapter.ts` que implementa `ProductRepositoryPort` con `createQueryBuilder`: si hay `filter`, un único `andWhere` con `(sku ILIKE :filter OR name ILIKE :filter OR description ILIKE :filter)` y `ESCAPE '\'`, `orderBy name ASC, id ASC`, `skip((page - 1) * limit)`, `take(limit)` y `getManyAndCount()`. Mapea la entidad ORM a `Product`. Tests en `test/unit/infrastructure/adapters/typeorm-product-repository.adapter.spec.ts` con el query builder mockeado (condición OR aplicada, escape de comodines, offset correcto, mapeo).
5. Crear en `src/infrastructure/http/` el `ListProductsQueryDto` (`class-validator` + `class-transformer`, defaults 1 y 5), `ProductResponse` y `ProductPageResponse` con decoradores Swagger, y `ProductsController` con `@Get()` en la ruta `products` que llama al caso de uso y usa `unwrapOrThrowHttp`. Tests unitarios del controlador.
6. Registrar en `AppModule` el `ProductsController`, `{ provide: PRODUCT_REPOSITORY_PORT, useClass: TypeOrmProductRepositoryAdapter }` y la factory de `ListProductsUseCase` con `inject: [PRODUCT_REPOSITORY_PORT]`. Verificar: `GET /api/v1/products` responde y aparece en `/api/docs`.
7. Crear `test/products.e2e-spec.ts` con `supertest` que sustituye `PRODUCT_REPOSITORY_PORT` y el `DataSource` por mocks. Casos: defaults, `limit` personalizado, filtro pasado al puerto, filtro en blanco ignorado, `page`/`limit` inválidos → 400, parámetro desconocido → 400, fallo del puerto → 503 con el formato único de error.
8. Añadir el endpoint a la sección de endpoints de `README.md` con un ejemplo de petición.

## Acceptance criteria

- [ ] `GET /api/v1/products` sin parámetros responde 200 con como máximo 5 `items` y `meta.page = 1`, `meta.limit = 5`.
- [ ] `GET /api/v1/products?limit=10` responde como máximo 10 `items` y `meta.limit = 10`.
- [ ] `GET /api/v1/products?page=2&limit=5` devuelve los elementos 6 a 10 según el orden `name ASC, id ASC`.
- [ ] `meta.totalItems` es el número total de productos que cumplen el filtro, no solo los de la página.
- [ ] `meta.totalPages` es `ceil(totalItems / limit)` y vale `0` sin resultados.
- [ ] Una `page` mayor que `totalPages` responde 200 con `items: []`.
- [ ] `?filter=CAMISA` devuelve productos cuyo `sku`, `name` o `description` contiene "camisa" sin distinguir mayúsculas.
- [ ] Los antiguos parámetros `sku`, `name` y `description` responden 400 (parámetro no declarado).
- [ ] `?filter=%` no devuelve todos los productos: `%` se busca como carácter literal.
- [ ] `?page=0`, `?page=abc`, `?limit=0` y `?limit=51` responden 400 con el formato único de error.
- [ ] Un parámetro no declarado (p. ej. `?foo=1`) responde 400.
- [ ] Si la base de datos falla, el endpoint responde 503 con `code: "DATABASE_UNAVAILABLE"`.
- [ ] `price` se devuelve como `number` en el JSON, no como string.
- [ ] Ningún archivo en `src/domain` ni `src/application` importa `@nestjs/*` ni `typeorm`.
- [ ] `ListProductsUseCase` devuelve `Result` y no lanza excepciones.
- [ ] No se crea ninguna migración y `synchronize` sigue en `false`.
- [ ] `GET /api/docs` documenta el endpoint con sus query params y el esquema de respuesta.
- [ ] `npm run lint`, `npm run build`, `npm run test:cov` (≥ 80%) y `npm run test:e2e` pasan.

## Decisions

- **Sí:** mapear la tabla `products` existente sin migración. La tabla se crea fuera de esta API.
- **No:** migración ni seed en esta spec. Duplicaría el esquema que ya existe.
- **Sí:** un único parámetro `filter` con `ILIKE` parcial sobre `sku`, `name` y `description` combinados con OR. Es la búsqueda que espera el usuario de una tienda (una sola caja de texto) y simplifica el contrato.
- **No:** `sku` exacto. Se prefirió un comportamiento uniforme en los tres campos.
- **No:** tres filtros independientes (`sku`, `name`, `description`) combinados con AND. Se sustituyeron por el filtro único; obligaban al cliente a saber en qué campo buscar.
- **Sí:** escapar `%`, `_` y `\` en el filtro. Evita que el usuario fuerce comodines y resultados inesperados.
- **Sí:** paginación `page`/`limit` con `limit` por defecto 5 y máximo 50. El tope evita consultas grandes por abuso (OWASP API4).
- **No:** `offset`/`limit`. `page` es más simple de consumir desde el frontend.
- **No:** `limit` sin máximo. Permitiría volcar la tabla completa en una sola petición.
- **Sí:** respuesta `{ items, meta }`. El frontend necesita `totalPages` para pintar el paginador.
- **Sí:** orden fijo `name ASC, id ASC`. Sin orden estable la paginación repite u omite filas; `id` desempata nombres iguales.
- **No:** orden configurable. Se deja para otra spec si se necesita.
- **Sí:** `price` en pesos colombianos (COP) expuesto como `number`. Los precios en COP caben de sobra en `Number.MAX_SAFE_INTEGER`.
- **No:** exponer `price` como string. Complica el consumo sin beneficio real para estos importes.
- **Sí:** validar paginación en el DTO y también en el caso de uso. El DTO da el 400 en HTTP; el caso de uso protege el dominio si se reutiliza sin HTTP.
- **Sí:** convertir excepciones del puerto en `ServiceUnavailableError`. Mantiene ROP: el caso de uso nunca lanza.
- **Sí:** spec numerada `01`, sin dependencias declaradas. `specs/` no contiene specs previas; el esqueleto se describe en `CLAUDE.md`.

## Risks

| Risk | Mitigation |
| --- | --- |
| La entidad no coincide con la tabla real (nombres de columna, tipos) | Mapeo explícito de `image_url`; `synchronize: false` impide que TypeORM altere la tabla; verificación manual en el paso 3 contra la BD local. |
| `pg` devuelve `BIGINT` como string | Transformer en la columna `price` que convierte a `number`; test unitario del mapeo. |
| `ILIKE '%x%'` no usa índices y es lento con muchas filas | Aceptable con el volumen esperado de una tienda; un índice trigram (`pg_trgm`) iría en otra spec si hiciera falta. |
| Inyección SQL vía filtro | Solo parámetros del query builder; nunca concatenación de strings. |
| La rama `spec-01-...` ya existe por el esqueleto | La rama de esta spec es `spec-01-listado-productos`, con slug distinto. |

## What is **not** in this spec

- Migración y seed de la tabla `products`.
- Detalle, alta, edición y borrado de productos.
- Ordenación configurable.
- Filtros por precio o stock.
- Caché.

Cada uno de estos, cuando llegue, va en su propia spec.
