import type { Category, ProductFilters, SortOption } from '@/types';

/** Shop URL and product-list query, shared by the server page and the browser so both ask for the same list. */
type ListFilters = ProductFilters & { page?: number; pageSize?: number };
type ReadableParams = Pick<URLSearchParams, 'get' | 'has'>;

const CATEGORY_ID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const toSlug = (value: string) => value.toLowerCase().replace(/[\s_]+/g, '-').replace(/[^\w-]+/g, '');

/** ?category= accepts a category id or the slug of its name. */
export function findCategoryId(categories: Category[], value: string | null): string | undefined {
  if (!value) return undefined;
  return categories.find(category => CATEGORY_ID.test(value)
    ? category.id.toLowerCase() === value.toLowerCase()
    : category.name && toSlug(category.name) === value)?.id;
}

export function readShopView(params: ReadableParams, categories: Category[] | null): { filters: ListFilters; sort: SortOption } {
  const category = params.get('category');
  return {
    filters: {
      gender: (params.get('gender') as ProductFilters['gender']) ?? 'all',
      category_id: categories ? findCategoryId(categories, category) : category && CATEGORY_ID.test(category) ? category : undefined,
      search: params.get('search') ?? undefined,
      min_price: params.has('min_price') ? Number(params.get('min_price')) : undefined,
      max_price: params.has('max_price') ? Number(params.get('max_price')) : undefined,
      frame_shape: params.get('frame_shape') ?? undefined,
      page: 0,
      pageSize: 20,
    },
    sort: (params.get('sort') as SortOption) ?? 'newest',
  };
}

export function productListQuery(filters?: ListFilters, sort?: SortOption, outOfStockLast = false, quiz?: string): string {
  const params = new URLSearchParams();
  if (filters?.category_id) params.set('category_id', filters.category_id);
  if (filters?.gender && filters.gender !== 'all') params.set('gender', filters.gender);
  if (filters?.search) params.set('search', filters.search);
  if (filters?.min_price !== undefined) params.set('min_price', String(filters.min_price));
  if (filters?.max_price !== undefined) params.set('max_price', String(filters.max_price));
  if (filters?.frame_shape) params.set('frame_shape', filters.frame_shape);
  if (sort) params.set('sort', sort);
  if (quiz) params.set('quiz', quiz);
  if (outOfStockLast) params.set('outOfStockLast', 'true');
  params.set('page', String(filters?.page ?? 0));
  params.set('pageSize', String(filters?.pageSize ?? 20));
  return params.toString();
}
