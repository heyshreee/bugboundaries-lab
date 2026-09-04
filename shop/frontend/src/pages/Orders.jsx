import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { apiGet } from '../api'
import { useAuth } from '../App'

export default function Orders() {
  const { user } = useAuth();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const data = await apiGet('/api/orders');
        setOrders(data.orders);
      } catch {
        setOrders([]);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) return <div className="loading">Loading orders...</div>;

  if (!user) {
    return (
      <div className="page-content">
        <p>Please <Link to="/login">login</Link> to view your orders.</p>
      </div>
    );
  }

  if (orders.length === 0) {
    return (
      <div className="page-content">
        <h2>Your Orders</h2>
        <p>No orders yet. <Link to="/">Start shopping</Link></p>
      </div>
    );
  }

  return (
    <div className="page-content">
      <h2>Your Orders</h2>
      {orders.map(order => (
        <div key={order.id} className="order-card">
          <div className="order-header">
            <div>
              <strong>Order #{order.id.substring(0, 8)}</strong>
              <span className={`order-status status-${order.status}`}>{order.status}</span>
            </div>
            <div className="order-date">{new Date(order.created_at).toLocaleDateString()}</div>
          </div>
          <div className="order-summary">
            {order.item_count} item(s) &middot; Total: <strong>${parseFloat(order.total).toFixed(2)}</strong>
          </div>
        </div>
      ))}
    </div>
  );
}
