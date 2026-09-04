import { useState, useEffect, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { apiGet } from '../api'
import ProductCard from '../components/ProductCard'

export default function Home() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [sort, setSort] = useState(searchParams.get('sort') || '');

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      const category = searchParams.get('category');
      if (category) params.category = category;
      if (search) params.search = search;
      if (sort) params.sort = sort;
      const query = new URLSearchParams(params).toString();
      const data = await apiGet(`/api/products${query ? '?' + query : ''}`);
      setProducts(data.products);
    } catch {
      setProducts([]);
    } finally {
      setLoading(false);
    }
  }, [searchParams, search, sort]);

  useEffect(() => { loadProducts(); }, [loadProducts]);

  useEffect(() => {
    const t = setTimeout(() => {
      const params = {};
      const category = searchParams.get('category');
      if (category) params.category = category;
      if (search) params.search = search;
      if (sort) params.sort = sort;
      setSearchParams(params, { replace: true });
    }, 300);
    return () => clearTimeout(t);
  }, [search, sort, searchParams, setSearchParams]);

  return (
    <>
      <div className="hero">
        <h1>Welcome to ShopSphere</h1>
        <p>Your one-stop shop for tech products, software, and services.</p>
      </div>
      <section className="products-section">
        <h2>Featured Products</h2>
        <div className="filters">
          <input
            type="text"
            placeholder="Search products..."
            className="search-input"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <select className="sort-select" value={sort} onChange={e => setSort(e.target.value)}>
            <option value="">Featured</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
            <option value="newest">Newest</option>
          </select>
        </div>
        {loading ? (
          <div className="loading">Loading products...</div>
        ) : products.length === 0 ? (
          <div className="loading">No products found.</div>
        ) : (
          <div className="product-grid">
            {products.map(p => <ProductCard key={p.id} product={p} />)}
          </div>
        )}
      </section>
    </>
  );
}
