import React, { useEffect, useMemo, useState } from "react";

const API_URL = "http://127.0.0.1:4000";
const OFFLINE_QUEUE_KEY = "pc_shop_offline_queue_v1";

interface Product {
  id: string;
  category_slug: string;
  brand_name: string;
  sku: string;
  name: string;
  slug: string;
  condition: string;
  price_cents: number;
  stock_qty: number;
  specs: Record<string, unknown>;
}

interface Order {
  id: string;
  status: string;
  total_cents: number;
  created_at: string;
}

type QueuedAction =
  | {
      id: string;
      type: "checkout";
      items: Array<{ productId: string; quantity: number }>;
      createdAt: string;
    }
  | {
      id: string;
      type: "create_product";
      payload: Record<string, unknown>;
      createdAt: string;
    };

function loadQueue(): QueuedAction[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as QueuedAction[]) : [];
  } catch {
    return [];
  }
}

function saveQueue(queue: QueuedAction[]) {
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
}

export default function App() {
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("newest");
  const [email, setEmail] = useState("gamer@example.com");
  const [password, setPassword] = useState("StrongPassword123!");
  const [token, setToken] = useState<string>("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [queue, setQueue] = useState<QueuedAction[]>(() => loadQueue());
  const [statusMsg, setStatusMsg] = useState("");

  const [newName, setNewName] = useState("");
  const [newSku, setNewSku] = useState("");
  const [newBrand, setNewBrand] = useState("AMD");
  const [newCategory, setNewCategory] = useState("pc-components");
  const [newPriceDollars, setNewPriceDollars] = useState("449");
  const [newStock, setNewStock] = useState("5");
  const [newTdpW, setNewTdpW] = useState("120");
  const [newLengthMm, setNewLengthMm] = useState("");
  const [newWattageW, setNewWattageW] = useState("");
  const [newMaxGpuMm, setNewMaxGpuMm] = useState("");

  const [selectedCaseId, setSelectedCaseId] = useState("");
  const [selectedPsuId, setSelectedPsuId] = useState("");
  const [selectedGpuId, setSelectedGpuId] = useState("");

  useEffect(() => {
    saveQueue(queue);
  }, [queue]);

  async function loadProducts() {
    const params = new URLSearchParams();
    if (search.trim()) params.set("q", search.trim());
    if (sort) params.set("sort", sort);
    try {
      const res = await fetch(`${API_URL}/products?${params.toString()}`);
      const data = await res.json();
      setProducts(data.products ?? []);
    } catch {
      setStatusMsg("API unreachable — viewing cached/offline state.");
    }
  }

  async function loadOrders(authToken = token) {
    if (!authToken) return;
    try {
      const res = await fetch(`${API_URL}/orders`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      if (res.ok) {
        const data = await res.json();
        setOrders(data.orders ?? []);
      }
    } catch {
      // Keep existing order list when offline
    }
  }

  useEffect(() => {
    loadProducts();
  }, [search, sort]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await fetch(`${API_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg(data.error ?? "Login failed");
        return;
      }
      setToken(data.accessToken);
      setStatusMsg(`Signed in as ${data.user.email} (${data.user.role})`);
      await loadOrders(data.accessToken);
    } catch {
      setStatusMsg("Cannot reach API to sign in.");
    }
  }

  function addToCart(productId: string) {
    setCart((prev) => ({ ...prev, [productId]: (prev[productId] ?? 0) + 1 }));
  }

  function enqueueAction(action: QueuedAction) {
    setQueue((prev) => [...prev, action]);
  }

  async function syncOfflineQueue() {
    if (!token) {
      setStatusMsg("Sign in first to sync queued actions.");
      return;
    }
    if (queue.length === 0) {
      setStatusMsg("Offline queue is empty.");
      return;
    }

    const remaining: QueuedAction[] = [];
    let syncedCount = 0;

    for (const action of queue) {
      try {
        if (action.type === "checkout") {
          const res = await fetch(`${API_URL}/orders`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({ items: action.items })
          });
          if (!res.ok) {
            remaining.push(action);
            continue;
          }
          syncedCount += 1;
        } else if (action.type === "create_product") {
          const res = await fetch(`${API_URL}/admin/products`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`
            },
            body: JSON.stringify(action.payload)
          });
          if (!res.ok) {
            remaining.push(action);
            continue;
          }
          syncedCount += 1;
        }
      } catch {
        remaining.push(action);
      }
    }

    setQueue(remaining);
    setStatusMsg(`Synced ${syncedCount} queued action(s); ${remaining.length} remaining.`);
    await Promise.all([loadProducts(), loadOrders()]);
  }

  async function checkout() {
    const items = Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([productId, quantity]) => ({ productId, quantity }));

    if (items.length === 0) {
      setStatusMsg("Cart is empty.");
      return;
    }

    if (!token) {
      setStatusMsg("Log in first to place an order.");
      return;
    }

    try {
      const res = await fetch(`${API_URL}/orders`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ items })
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg(data.error ?? "Checkout failed");
        return;
      }
      setCart({});
      setStatusMsg(`Order ${data.order.id.slice(0, 8)} confirmed ($${(data.order.total_cents / 100).toFixed(2)})`);
      await Promise.all([loadProducts(), loadOrders()]);
    } catch {
      enqueueAction({
        id: crypto.randomUUID(),
        type: "checkout",
        items,
        createdAt: new Date().toISOString()
      });
      setCart({});
      setStatusMsg("API offline — order queued locally for sync.");
    }
  }

  async function cancelOrder(orderId: string) {
    if (!token) return;
    const res = await fetch(`${API_URL}/orders/${orderId}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusMsg(data.error ?? "Could not cancel order");
      return;
    }
    setStatusMsg(`Order ${orderId.slice(0, 8)} cancelled and stock restored.`);
    await Promise.all([loadProducts(), loadOrders()]);
  }

  async function createProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!token) {
      setStatusMsg("Admin login required.");
      return;
    }
    const slug = `${newName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now()}`;
    const priceCents = Math.round(Number(newPriceDollars) * 100);
    const specs: Record<string, number> = {};
    if (newTdpW) specs.tdp_w = Number(newTdpW);
    if (newLengthMm) specs.length_mm = Number(newLengthMm);
    if (newWattageW) specs.wattage_w = Number(newWattageW);
    if (newMaxGpuMm) specs.max_gpu_length_mm = Number(newMaxGpuMm);

    const payload = {
      categorySlug: newCategory,
      brandName: newBrand,
      sku: newSku,
      name: newName,
      slug,
      condition: "new",
      priceCents,
      costCents: Math.round(priceCents * 0.82),
      stockQty: Number(newStock),
      status: "active",
      specs
    };

    try {
      const res = await fetch(`${API_URL}/admin/products`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg(data.error ?? "Failed to create product");
        return;
      }
      setNewName("");
      setNewSku("");
      setStatusMsg(`Created product: ${data.product.name}`);
      await loadProducts();
    } catch {
      enqueueAction({
        id: crypto.randomUUID(),
        type: "create_product",
        payload,
        createdAt: new Date().toISOString()
      });
      setNewName("");
      setNewSku("");
      setStatusMsg("API offline — product creation queued locally for sync.");
    }
  }

  const compatibilityReport = useMemo(() => {
    const pcCase = products.find((p) => p.id === selectedCaseId);
    const psu = products.find((p) => p.id === selectedPsuId);
    const gpu = products.find((p) => p.id === selectedGpuId);

    const issues: string[] = [];
    const gpuLen = Number(gpu?.specs?.length_mm ?? 0);
    const maxGpuLen = Number(pcCase?.specs?.max_gpu_length_mm ?? 0);
    const gpuTdp = Number(gpu?.specs?.tdp_w ?? 0);
    const psuWatts = Number(psu?.specs?.wattage_w ?? 0);
    const recommendedWatts = gpuTdp > 0 ? gpuTdp + 150 : 0;

    if (pcCase && gpu && gpuLen > 0 && maxGpuLen > 0 && gpuLen > maxGpuLen) {
      issues.push(`GPU length (${gpuLen}mm) exceeds case clearance (${maxGpuLen}mm).`);
    }
    if (psu && gpu && gpuTdp > 0 && psuWatts > 0 && psuWatts < recommendedWatts) {
      issues.push(`PSU wattage (${psuWatts}W) is below recommended ${recommendedWatts}W (GPU ${gpuTdp}W + 150W headroom).`);
    }

    return { pcCase, psu, gpu, gpuLen, maxGpuLen, gpuTdp, psuWatts, recommendedWatts, issues };
  }, [products, selectedCaseId, selectedPsuId, selectedGpuId]);

  const cartCount = Object.values(cart).reduce((sum, n) => sum + n, 0);

  return (
    <div className="container">
      <div className="topbar">
        <div className="brand">PC SHOP // STOREFRONT & ADMIN</div>
        <form className="row" onSubmit={handleLogin}>
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" />
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" />
          <button type="submit" className="primary">{token ? "Re-auth" : "Sign In"}</button>
          <button type="button" onClick={checkout}>Checkout ({cartCount})</button>
          <button type="button" onClick={syncOfflineQueue}>Sync Queue ({queue.length})</button>
        </form>
      </div>

      {statusMsg && <p className="muted">{statusMsg}</p>}

      <div className="row">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search GPU, CPU, SKU, brand..."
        />
        <select value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="newest">Newest</option>
          <option value="price_asc">Price: Low to High</option>
          <option value="price_desc">Price: High to Low</option>
        </select>
      </div>

      <h2 className="section-title">Catalog</h2>
      <div className="grid">
        {products.map((p) => (
          <div className="card" key={p.id}>
            <div className="muted">{p.brand_name} • {p.sku}</div>
            <h3>{p.name}</h3>
            <div className="price">${(p.price_cents / 100).toFixed(2)}</div>
            <p className="muted">In stock: {p.stock_qty} • {p.condition}</p>
            <button
              className="primary"
              disabled={p.stock_qty <= 0}
              onClick={() => addToCart(p.id)}
            >
              Add to Cart ({cart[p.id] ?? 0})
            </button>
          </div>
        ))}
      </div>

      <h2 className="section-title">PC Compatibility Check</h2>
      <div className="card">
        <div className="row">
          <select value={selectedCaseId} onChange={(e) => setSelectedCaseId(e.target.value)}>
            <option value="">Select Case</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <select value={selectedPsuId} onChange={(e) => setSelectedPsuId(e.target.value)}>
            <option value="">Select PSU</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <select value={selectedGpuId} onChange={(e) => setSelectedGpuId(e.target.value)}>
            <option value="">Select GPU</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
        <div style={{ marginTop: 12 }}>
          {compatibilityReport.issues.length === 0 ? (
            <span style={{ color: "var(--accent-2)" }}>
              No conflicts detected for selected parts.
            </span>
          ) : (
            compatibilityReport.issues.map((issue) => (
              <div key={issue} style={{ color: "var(--danger)" }}>{issue}</div>
            ))
          )}
        </div>
      </div>

      {token && (
        <>
          <h2 className="section-title">My Orders</h2>
          <div className="grid">
            {orders.map((o) => (
              <div className="card" key={o.id}>
                <div><strong>Order {o.id.slice(0, 8)}</strong> — {o.status}</div>
                <div className="price">${(o.total_cents / 100).toFixed(2)}</div>
                <div className="muted">{new Date(o.created_at).toLocaleString()}</div>
                {o.status !== "cancelled" && (
                  <button className="danger" style={{ marginTop: 10 }} onClick={() => cancelOrder(o.id)}>
                    Cancel & Restock
                  </button>
                )}
              </div>
            ))}
          </div>

          <h2 className="section-title">Admin: Add Product</h2>
          <form className="card row" onSubmit={createProduct}>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Product Name" required />
            <input value={newSku} onChange={(e) => setNewSku(e.target.value)} placeholder="SKU (e.g. CPU-7800X3D)" required />
            <input value={newBrand} onChange={(e) => setNewBrand(e.target.value)} placeholder="Brand" required />
            <input value={newCategory} onChange={(e) => setNewCategory(e.target.value)} placeholder="Category" required />
            <input type="number" value={newPriceDollars} onChange={(e) => setNewPriceDollars(e.target.value)} placeholder="Price USD" required />
            <input type="number" value={newStock} onChange={(e) => setNewStock(e.target.value)} placeholder="Stock" required />
            <input type="number" value={newTdpW} onChange={(e) => setNewTdpW(e.target.value)} placeholder="TDP (W)" />
            <input type="number" value={newLengthMm} onChange={(e) => setNewLengthMm(e.target.value)} placeholder="Length (mm)" />
            <input type="number" value={newWattageW} onChange={(e) => setNewWattageW(e.target.value)} placeholder="PSU Watts" />
            <input type="number" value={newMaxGpuMm} onChange={(e) => setNewMaxGpuMm(e.target.value)} placeholder="Max GPU (mm)" />
            <button type="submit" className="primary">Create Product</button>
          </form>
        </>
      )}
    </div>
  );
}