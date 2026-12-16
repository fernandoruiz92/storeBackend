export type PageRequest = { page: number; limit: number };

export type PageMeta = {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
};

export type Page<T> = {
  items: T[];
  meta: PageMeta;
};

export const DEFAULT_PAGE = 1;
export const DEFAULT_PAGE_LIMIT = 5;
export const MAX_PAGE_LIMIT = 50;
