import React, { useMemo, useState } from 'react';

const API = 'http://localhost:3000/api';

export default function App() {
  const [token, setToken] = useState('');
  const [email, setEmail] = useState('buyer@agri.local');
  const [password, setPassword] = useState('pass1234');
  const [role, setRole] = useState('buyer');
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [report, setReport] = useState(null);

  const authHeaders = useMemo(() => {
    if (!token) return {};
    return { Authorization: `Bearer ${token}` };
  }, [token]);

  async function register() {
    await fetch(`${API}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, role })
    });
    alert('Registered');
  }

  async function login() {
    const res = await fetch(`${API}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    setToken(data.accessToken || '');
  }

  async function loadProducts() {
    const res = await fetch(`${API}/products`, { headers: authHeaders });
    setProducts(await res.json());
  }

  async function loadOrders() {
    const res = await fetch(`${API}/orders`, { headers: authHeaders });
    setOrders(await res.json());
  }

  async function loadReport() {
    const res = await fetch(`${API}/reports/daily`, { headers: authHeaders });
    setReport(await res.json());
  }

  return (
    <div className="app">
      <h1>Agri Procurement Platform</h1>

      <section>
        <h2>Authentication</h2>
        <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email" />
        <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="password" type="password" />
        <select value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="farmer">farmer</option>
          <option value="buyer">buyer</option>
          <option value="processor">processor</option>
          <option value="admin">admin</option>
        </select>
        <button onClick={register}>Register</button>
        <button onClick={login}>Login</button>
        <div className="token">Token: {token ? token.slice(0, 48) + '...' : 'none'}</div>
      </section>

      <section>
        <h2>Data</h2>
        <button onClick={loadProducts}>Load Products</button>
        <button onClick={loadOrders}>Load Orders</button>
        <button onClick={loadReport}>Load Daily Report</button>
      </section>

      <section>
        <h3>Products</h3>
        <pre>{JSON.stringify(products, null, 2)}</pre>
      </section>

      <section>
        <h3>Orders</h3>
        <pre>{JSON.stringify(orders, null, 2)}</pre>
      </section>

      <section>
        <h3>Report</h3>
        <pre>{JSON.stringify(report, null, 2)}</pre>
      </section>
    </div>
  );
}
