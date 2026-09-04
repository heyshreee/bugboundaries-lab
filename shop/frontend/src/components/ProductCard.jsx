import { useAuth, useToast } from '../App'
import { useNavigate } from 'react-router-dom'
import { apiPost } from '../api'

export default function ProductCard({ product }) {
  const { user, loadCartCount } = useAuth();
  const addToast = useToast();
  const navigate = useNavigate();

  const addToCart = async () => {
    if (!user) { navigate('/login'); return; }
    try {
      await apiPost('/api/cart', { product_id: product.id });
      loadCartCount();
      addToast('Added to cart!', 'success');
    } catch {
      addToast('Failed to add to cart', 'error');
    }
  };

  const rating = Math.round(product.avg_rating || 0);
  const stars = '\u2605'.repeat(rating) + '\u2606'.repeat(5 - rating);

  return (
    <div className="product-card">
      <h3>{product.name}</h3>
      <p className="description">{product.short_description || product.description || ''}</p>
      <div className="price">
        ${parseFloat(product.price).toFixed(2)}
        {product.compare_at_price && (
          <span className="compare">${parseFloat(product.compare_at_price).toFixed(2)}</span>
        )}
      </div>
      <div className="meta">
        <span className="rating">{stars} ({product.review_count || 0})</span>
        <span>{product.category_name || ''}</span>
      </div>
      {product.tags && product.tags.length > 0 && (
        <div className="tags">
          {product.tags.map((t, i) => <span key={i} className="tag">{t}</span>)}
        </div>
      )}
      <button className="btn btn-primary btn-sm" onClick={addToCart}>Add to Cart</button>
    </div>
  );
}
