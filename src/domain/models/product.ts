export type Product = {
  id: string;
  sku: string;
  name: string;
  description: string;
  /** Real price in Colombian pesos (COP), integer. */
  price: number;
  stock: number;
  imageUrl: string;
};

export type ProductFilters = {
  /** Free text matched partially against sku, name or description. */
  filter?: string;
};
