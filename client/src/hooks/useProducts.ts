'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { productListQuery } from '@/lib/shop-query';
import type { Product, ProductFilters, SortOption } from '@/types';

/** Products already rendered on the server, with the query they answer. */
export interface InitialProducts { query: string; data: Product[]; count: number }

const getActualPrice = (p: Product) => {
  const hasDiscount = p.discount != null && p.discount > 0;
  if (hasDiscount && p.price != null) return Math.round(p.price * (1 - p.discount! / 100));
  return p.final_price ?? p.price ?? 0;
};

// ?? useProducts ???????????????????????????????????????????????????????????
export function useProducts(filters?: ProductFilters & { page?: number; pageSize?: number }, sort?: SortOption, outOfStockLast = false, quiz?: string, initial?: InitialProducts | null) {
  const query = productListQuery(filters, sort, outOfStockLast, quiz);
  // Server-rendered products show at once. They are refreshed quietly, without a loading state.
  const [seed] = useState(initial?.query === query ? initial : null);
  const shownQuery = useRef(seed?.query ?? null);
  const [products, setProducts]     = useState<Product[]>(seed?.data ?? []);
  const [loading, setLoading]       = useState(!seed);
  const [error, setError]           = useState<string | null>(null);
  const [totalCount, setTotalCount] = useState(seed?.count ?? 0);
  const [alternatives, setAlternatives] = useState<Product[]>([]);
  const [strongCount, setStrongCount] = useState(0);

  const fetchProducts = useCallback(async (signal?: AbortSignal) => {
    if (shownQuery.current !== query) setLoading(true);
    setError(null);
    try {
      // _t busts any CDN / browser cache
      const res  = await fetch(`/api/products?${query}&_t=${Date.now()}`, { cache: 'no-store', signal });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load products');

      if (quiz && (!Array.isArray(json.data) || !Array.isArray(json.alternatives)
        || typeof json.quiz?.strongCount !== 'number')) {
        throw new Error('Les recommandations sont indisponibles. Veuillez réessayer.');
      }
      if (signal?.aborted) return;
      setAlternatives(json.alternatives ?? []);
      setStrongCount(json.quiz?.strongCount ?? 0);
      setTotalCount(json.count ?? 0);
      setProducts(json.data ?? []);
      shownQuery.current = query;
    } catch (e: any) {
      if (e.name === 'AbortError') return;
      if (shownQuery.current === query) return; // keep the products already on screen
      setError(e instanceof Error ? e.message : 'Failed to load products');
    } finally { if (!signal?.aborted) setLoading(false); }
  }, [query, quiz]);

  useEffect(() => {
    const controller = new AbortController();
    fetchProducts(controller.signal);
    return () => controller.abort();
  }, [fetchProducts]);
  return { products, alternatives, strongCount, loading, error, totalCount, refetch: fetchProducts };
}

// ?? useProduct (single) ???????????????????????????????????????????????????
export function useProduct(id: string) {
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    fetch(`/api/products/${id}`)
      .then(r => r.json())
      .then(({ data, error: err }) => {
        if (err) setError(err);
        else setProduct(data as Product);
        setLoading(false);
      })
      .catch(e => { setError(e.message); setLoading(false); });
  }, [id]);

  return { product, loading, error };
}

// ?? useFeaturedProducts ???????????????????????????????????????????????????
export function useFeaturedProducts(limit = 6) {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading]   = useState(true);

  useEffect(() => {
    fetch(`/api/products?pageSize=${limit}&sort=newest&outOfStockLast=true`)
      .then(r => r.json())
      .then(({ data }) => { setProducts((data as Product[]) ?? []); setLoading(false); })
      .catch(() => setLoading(false));
  }, [limit]);

  return { products, loading };
}