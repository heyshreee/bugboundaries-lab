import { useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { apiGet, apiDelete, apiPost } from '../api'
import { useAuth, useToast } from '../App'

export default function Cart() {
  const { user, loadCartCount } = useAuth();
  const addToast = useToast();
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const loadCart = async () => {
    try {
      const data = await apiGet('/api/cart');
      setItems(data.items);
      setTotal(data.total);
    } catch {
      if (!user) { setItems([]); return; }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadCart(); }, []);

  const removeItem = async (id) => {
    await apiDelete(`/api/cart/${id}`);
    loadCart();
    loadCartCount();
  };

  const checkout = async () => {
    try {
      await apiPost('/api/orders', { shipping_address: {} });
      addToast('Order placed!', 'success');
      loadCartCount();
      navigate('/orders');
    } catch (err) {
      addToast(err.error || 'Checkout failed', 'error');
    }
  };

  if (loading) return <div className="loading">Loading cart...</div>;

  if (!user) {
    return (
      <div className="page-content">
        <p>Please <Link to="/login">login</Link> to view your cart.</p>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="page-content">
        <p>Your cart is empty. <Link to="/">Continue shopping</Link></p>
      </div>
    );
  }

  return (
    <div className="page-content">
      <h2>Your Cart</h2>
      <table className="cart-table">
        <thead>
          <tr>
            <th>Product</th>
            <th className="text-right">Price</th>
            <th className="text-center">Qty</th>
            <th className="text-right">Total</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {items.map(item => (
            <tr key={item.id}>
              <td>{item.name}</td>
              <td className="text-right">${parseFloat(item.price).toFixed(2)}</td>
              <td className="text-center">{item.quantity}</td>
              <td className="text-right">${(item.price * item.quantity).toFixed(2)}</td>
              <td>
                <button className="btn btn-sm btn-outline" onClick={() => removeItem(item.id)}>
                  Remove
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="cart-total">Total: ${total.toFixed(2)}</div>
      <div className="cart-actions">
        <button className="btn btn-primary" onClick={checkout}>Checkout</button>
      </div>
    </div>
  );
}
