// PROVIDED — shared frontend shell with graceful-degradation helper.
// Each module's page lives under public/<module>/; this is the shared shell.

'use strict';

// Graceful degradation: show an inline banner when a dependency endpoint errors
// (e.g., a module returns MODULE_UNAVAILABLE / 503). Never let the page crash.

function showBanner(message) {
  const banner = document.getElementById('error-banner');
  const text = document.getElementById('error-text');
  if (!banner) return;
  if (text) text.textContent = message;
  else banner.textContent = message;
  banner.style.display = 'block';
}

function hideBanner() {
  const banner = document.getElementById('error-banner');
  if (banner) banner.style.display = 'none';
}

async function apiFetch(path, options) {
  try {
    const res = await fetch(path, options);
    if (res.status === 503) {
      showBanner('A backend module is temporarily unavailable (503). Other sections remain usable.');
      return null;
    }
    return res;
  } catch (e) {
    showBanner('Network error: unable to reach the server.');
    return null;
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;',
  }[c]));
}

(() => {
  const state = {
    user: null,
    activeRoute: 'catalog',
    categories: [],
    categoryMap: new Map(),
    productMap: new Map(),
    cartCount: 0,
  };

  const formatCurrency = (val) => '$' + Number(val || 0).toFixed(2);

  function notify(message, variant = 'dark') {
    const stack = document.getElementById('toast-stack');
    const el = document.createElement('div');
    el.className = `toast align-items-center text-bg-${variant} border-0`;
    el.setAttribute('role', 'status');
    el.innerHTML = `
      <div class="d-flex">
        <div class="toast-body">${escapeHtml(message)}</div>
        <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button>
      </div>`;
    stack.appendChild(el);
    const toast = new bootstrap.Toast(el, { delay: 2800 });
    el.addEventListener('hidden.bs.toast', () => el.remove());
    toast.show();
  }

  async function request(method, endpoint, payload) {
    const opts = { method, headers: {} };
    if (payload !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(payload);
    }
    const res = await apiFetch('/api' + endpoint, opts);
    if (!res) return null;

    let body = null;
    try {
      body = await res.json();
    } catch {
      showBanner(`Unexpected non-JSON response (${res.status}) from ${endpoint}.`);
      return null;
    }
    return { ok: res.ok, status: res.status, body };
  }

  /* ---------------- Navigation & Shell ---------------- */

  function renderHeader() {
    const nav = document.getElementById('primary-nav');
    const controls = document.getElementById('account-controls');
    const isAdmin = state.user && Number(state.user.is_admin) === 1;

    const tabs = [{ id: 'catalog', label: 'Catalog', icon: 'bi-grid' }];
    if (state.user) {
      tabs.push({ id: 'cart', label: 'Cart', icon: 'bi-bag', badge: state.cartCount });
      tabs.push({ id: 'orders', label: 'Orders', icon: 'bi-receipt' });
      if (isAdmin) {
        tabs.push({ id: 'admin', label: 'Admin', icon: 'bi-sliders' });
      }
    }

    nav.innerHTML = tabs.map((t) => {
      const active = state.activeRoute === t.id ? 'active' : '';
      const badge = t.badge > 0
        ? `<span class="badge rounded-pill bg-dark ms-1">${t.badge}</span>`
        : '';
      return `
        <a href="#${t.id}" data-route="${t.id}" class="text-decoration-none cm-nav-pill ${active}">
          <i class="bi ${t.icon} me-1"></i>${t.label}${badge}
        </a>`;
    }).join('');

    if (state.user) {
      controls.innerHTML = `
        <span class="small text-muted d-none d-sm-inline">
          <i class="bi bi-person-circle me-1"></i>${escapeHtml(state.user.username)}
        </span>
        <button type="button" class="btn btn-outline-secondary btn-sm" data-action="logout">Sign Out</button>`;
    } else {
      controls.innerHTML = `
        <a href="#account" data-route="account" class="btn btn-accent btn-sm">Sign In / Register</a>`;
    }
  }

  async function navigate(route) {
    const valid = ['catalog', 'cart', 'orders', 'account', 'admin'];
    const target = valid.includes(route) ? route : 'catalog';

    if ((target === 'cart' || target === 'orders') && !state.user) {
      notify('Please sign in to view that section.', 'warning');
      return navigate('account');
    }
    if (target === 'admin' && (!state.user || Number(state.user.is_admin) !== 1)) {
      notify('Admin access required.', 'danger');
      return navigate('catalog');
    }

    state.activeRoute = target;
    if (window.location.hash !== '#' + target) {
      history.replaceState(null, '', '#' + target);
    }

    document.querySelectorAll('[data-panel]').forEach((el) => {
      el.classList.toggle('d-none', el.dataset.panel !== target);
    });
    renderHeader();

    if (target === 'catalog') await loadCatalog();
    if (target === 'cart') await loadCart();
    if (target === 'orders') await loadOrders();
    if (target === 'admin') await loadAdminDashboard();
  }

  /* ---------------- M2: Catalog ---------------- */

  async function loadCategories() {
    const res = await request('GET', '/catalog/categories');
    if (!res || !res.ok) return;

    state.categories = res.body.data || [];
    state.categoryMap.clear();
    state.categories.forEach((c) => state.categoryMap.set(Number(c.id), c.name));

    const filterSelect = document.getElementById('filter-category');
    filterSelect.innerHTML = '<option value="">All Categories</option>' +
      state.categories.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  }

  async function loadCatalog() {
    const params = new URLSearchParams();
    const q = document.getElementById('filter-query').value.trim();
    const cat = document.getElementById('filter-category').value;
    if (q) params.set('q', q);
    if (cat) params.set('category_id', cat);

    const qs = params.toString();
    const res = await request('GET', '/catalog/products' + (qs ? '?' + qs : ''));
    const grid = document.getElementById('product-list');
    const counter = document.getElementById('catalog-count');

    if (!res || !res.ok) {
      counter.textContent = 'Unavailable';
      return;
    }

    const items = res.body.data || [];
    items.forEach((p) => state.productMap.set(Number(p.id), p));
    counter.textContent = `${items.length} item${items.length === 1 ? '' : 's'} available`;

    if (items.length === 0) {
      grid.innerHTML = `
        <div class="col-12">
          <div class="cm-card p-5 text-center text-muted">
            <i class="bi bi-search fs-2 d-block mb-2"></i>
            No products matched your filter.
          </div>
        </div>`;
      return;
    }

    grid.innerHTML = items.map((p) => {
      const catName = state.categoryMap.get(Number(p.category_id)) || `Category #${p.category_id}`;
      const inStock = Number(p.stock) > 0;
      return `
        <div class="col-sm-6 col-lg-4">
          <article class="cm-card cm-product-card p-3 h-100 d-flex flex-column">
            <div class="d-flex justify-content-between align-items-center mb-2">
              <span class="cm-category-chip">${escapeHtml(catName)}</span>
              <span class="small ${inStock ? 'text-success' : 'text-danger'} fw-medium">
                ${inStock ? `${p.stock} left` : 'Sold out'}
              </span>
            </div>
            <h3 class="h6 fw-bold mb-1">${escapeHtml(p.name)}</h3>
            <p class="fs-5 fw-bold text-dark mb-3">${formatCurrency(p.price)}</p>
            <button type="button" class="btn btn-accent mt-auto w-100"
                    data-action="add-to-cart" data-id="${p.id}" ${inStock ? '' : 'disabled'}>
              <i class="bi bi-bag-plus me-1"></i>Add to Cart
            </button>
          </article>
        </div>`;
    }).join('');
  }

  /* ---------------- M3: Cart ---------------- */

  async function syncCartBadge() {
    if (!state.user) {
      state.cartCount = 0;
      renderHeader();
      return;
    }
    const res = await request('GET', '/cart');
    if (res && res.ok) {
      state.cartCount = (res.body.data || []).reduce((sum, item) => sum + Number(item.qty), 0);
      renderHeader();
    }
  }

  async function addToCart(productId) {
    if (!state.user) {
      notify('Sign in first to add items to your cart.', 'warning');
      return navigate('account');
    }
    const res = await request('POST', '/cart', { product_id: Number(productId), qty: 1 });
    if (!res) return;
    if (res.status === 401) {
      state.user = null;
      return navigate('account');
    }
    if (res.ok) {
      notify('Added to your cart.', 'success');
      await syncCartBadge();
    } else {
      notify(res.body.error || 'Could not add item.', 'danger');
    }
  }

  async function loadCart() {
    const container = document.getElementById('cart-container');
    const res = await request('GET', '/cart');
    if (!res) return;
    if (!res.ok) {
      container.innerHTML = `<div class="alert alert-warning">${escapeHtml(res.body.error || 'Unable to load cart.')}</div>`;
      return;
    }

    const lines = res.body.data || [];
    state.cartCount = lines.reduce((sum, l) => sum + Number(l.qty), 0);
    renderHeader();

    if (lines.length === 0) {
      container.innerHTML = `
        <div class="cm-card p-5 text-center">
          <i class="bi bi-bag-x fs-1 text-muted d-block mb-2"></i>
          <p class="text-muted mb-3">Your shopping cart is currently empty.</p>
          <button type="button" class="btn btn-accent" data-route="catalog">Browse Catalog</button>
        </div>`;
      return;
    }

    const rows = lines.map((line) => {
      const prod = state.productMap.get(Number(line.product_id));
      const title = prod ? prod.name : `Product #${line.product_id}`;
      return `
        <tr>
          <td class="fw-semibold">${escapeHtml(title)}</td>
          <td>${formatCurrency(line.unit_price)}</td>
          <td style="width: 140px;">
            <div class="input-group input-group-sm">
              <input type="number" min="1" class="form-control" id="cart-qty-${line.id}" value="${line.qty}">
              <button type="button" class="btn btn-outline-secondary" data-action="update-cart" data-id="${line.id}">Set</button>
            </div>
          </td>
          <td class="fw-semibold">${formatCurrency(line.subtotal)}</td>
          <td class="text-end">
            <button type="button" class="btn btn-sm btn-outline-danger" data-action="remove-cart" data-id="${line.id}">
              <i class="bi bi-trash"></i>
            </button>
          </td>
        </tr>`;
    }).join('');

    container.innerHTML = `
      <div class="row g-4">
        <div class="col-lg-8">
          <div class="cm-card p-3 table-responsive">
            <table class="table align-middle mb-0">
              <thead>
                <tr><th>Item</th><th>Unit Price</th><th>Quantity</th><th>Subtotal</th><th></th></tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        </div>
        <div class="col-lg-4">
          <div class="cm-card p-4">
            <h3 class="h6 fw-bold mb-3">Order Summary</h3>
            <div class="d-flex justify-content-between mb-3">
              <span class="text-muted">Total Due</span>
              <strong class="fs-5">${formatCurrency(res.body.total)}</strong>
            </div>
            <button type="button" class="btn btn-accent w-100 fw-semibold" data-action="checkout">
              Place Order
            </button>
          </div>
        </div>
      </div>`;
  }

  async function updateCartLine(lineId) {
    const input = document.getElementById('cart-qty-' + lineId);
    const qty = Number(input ? input.value : 1);
    const res = await request('PATCH', '/cart/' + lineId, { qty });
    if (res && res.ok) {
      notify('Quantity updated.');
      await loadCart();
    } else if (res) {
      notify(res.body.error || 'Update failed.', 'danger');
    }
  }

  async function removeCartLine(lineId) {
    const res = await request('DELETE', '/cart/' + lineId);
    if (res && res.ok) {
      notify('Item removed.');
      await loadCart();
    } else if (res) {
      notify(res.body.error || 'Remove failed.', 'danger');
    }
  }

  /* ---------------- M4: Orders ---------------- */

  async function placeOrder() {
    const res = await request('POST', '/orders');
    if (!res) return;
    if (res.ok) {
      state.cartCount = 0;
      notify('Order confirmed!', 'success');
      await navigate('orders');
    } else {
      notify(res.body.error || 'Checkout failed.', 'danger');
    }
  }

  async function loadOrders() {
    const container = document.getElementById('orders-container');
    const res = await request('GET', '/orders');
    if (!res) return;
    if (!res.ok) {
      container.innerHTML = `<div class="alert alert-warning">${escapeHtml(res.body.error || 'Could not load orders.')}</div>`;
      return;
    }

    const orders = res.body.data || [];
    if (orders.length === 0) {
      container.innerHTML = `
        <div class="cm-card p-5 text-center text-muted">
          You have not placed any orders yet.
        </div>`;
      return;
    }

    const rows = orders.map((o) => `
      <tr>
        <td class="fw-bold">#${o.id}</td>
        <td>${escapeHtml(o.created_at)}</td>
        <td class="fw-semibold">${formatCurrency(o.total)}</td>
        <td class="text-end">
          <button type="button" class="btn btn-sm btn-outline-dark" data-action="view-receipt" data-id="${o.id}">
            View Receipt
          </button>
        </td>
      </tr>`).join('');

    container.innerHTML = `
      <div class="cm-card p-3 table-responsive">
        <table class="table align-middle mb-0">
          <thead><tr><th>Order ID</th><th>Placed On</th><th>Total</th><th></th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  }

  async function openReceiptModal(orderId) {
    const res = await request('GET', '/orders/' + orderId);
    if (!res) return;
    if (!res.ok) {
      notify(res.body.error || 'Could not load receipt.', 'danger');
      return;
    }

    document.getElementById('receipt-modal-title').textContent = `Order #${res.body.id} Receipt`;
    const items = (res.body.items || []).map((item) => {
      const prod = state.productMap.get(Number(item.product_id));
      const label = prod ? prod.name : `Product #${item.product_id}`;
      return `
        <li class="list-group-item d-flex justify-content-between align-items-center">
          <div>
            <div class="fw-semibold">${escapeHtml(label)}</div>
            <small class="text-muted">${item.qty} × ${formatCurrency(item.unit_price)}</small>
          </div>
          <span class="fw-bold">${formatCurrency(Number(item.qty) * Number(item.unit_price))}</span>
        </li>`;
    }).join('');

    document.getElementById('receipt-modal-body').innerHTML = `
      <p class="small text-muted mb-2">Timestamp: ${escapeHtml(res.body.created_at || '')}</p>
      <ul class="list-group mb-3">${items}</ul>
      <div class="d-flex justify-content-between fw-bold fs-5">
        <span>Total Paid</span>
        <span>${formatCurrency(res.body.total)}</span>
      </div>`;

    new bootstrap.Modal(document.getElementById('orderReceiptModal')).show();
  }

  /* ---------------- M5: Admin ---------------- */

  async function loadAdminDashboard() {
    const catSelect = document.getElementById('admin-category-select');
    catSelect.innerHTML = state.categories
      .map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`)
      .join('');

    const prodRes = await request('GET', '/catalog/products');
    const prodBox = document.getElementById('admin-products-table');
    if (prodRes && prodRes.ok) {
      const list = prodRes.body.data || [];
      list.forEach((p) => state.productMap.set(Number(p.id), p));
      prodBox.innerHTML = `
        <table class="table table-sm align-middle mb-0">
          <thead><tr><th>ID</th><th>Name</th><th>Price</th><th>Stock</th><th></th></tr></thead>
          <tbody>
            ${list.map((p) => `
              <tr>
                <td>${p.id}</td>
                <td>${escapeHtml(p.name)}</td>
                <td>${formatCurrency(p.price)}</td>
                <td>${p.stock}</td>
                <td class="text-end">
                  <button type="button" class="btn btn-sm btn-outline-secondary" data-action="admin-edit" data-id="${p.id}">Edit</button>
                  <button type="button" class="btn btn-sm btn-outline-danger" data-action="admin-delete" data-id="${p.id}">Delete</button>
                </td>
              </tr>`).join('')}
          </tbody>
        </table>`;
    }

    const salesRes = await request('GET', '/admin/reports/sales');
    const salesBox = document.getElementById('admin-sales-table');
    if (salesRes && salesRes.ok) {
      document.getElementById('admin-revenue').textContent = formatCurrency(salesRes.body.revenue);
      const sales = salesRes.body.data || [];
      salesBox.innerHTML = sales.length === 0
        ? '<p class="text-muted small mb-0">No sales recorded yet.</p>'
        : `<table class="table table-sm align-middle mb-0">
            <thead><tr><th>Order</th><th>Customer ID</th><th>Total</th><th>Date</th></tr></thead>
            <tbody>
              ${sales.map((s) => `
                <tr>
                  <td>#${s.order_id}</td>
                  <td>${s.user_id}</td>
                  <td>${formatCurrency(s.total)}</td>
                  <td>${escapeHtml(s.created_at)}</td>
                </tr>`).join('')}
            </tbody>
          </table>`;
    } else if (salesRes) {
      salesBox.innerHTML = `<div class="alert alert-warning mb-0">${escapeHtml(salesRes.body.error || 'Report unavailable.')}</div>`;
    }
  }

  function populateAdminEditor(productId) {
    const p = state.productMap.get(Number(productId));
    if (!p) return;
    document.getElementById('admin-editor-heading').textContent = `Editing Product #${p.id}`;
    document.getElementById('admin-product-id').value = p.id;
    document.getElementById('admin-category-select').value = p.category_id;
    document.getElementById('admin-name-input').value = p.name;
    document.getElementById('admin-price-input').value = p.price;
    document.getElementById('admin-stock-input').value = p.stock;
  }

  function clearAdminEditor() {
    document.getElementById('admin-editor-heading').textContent = 'New Product';
    document.getElementById('admin-product-form').reset();
    document.getElementById('admin-product-id').value = '';
  }

  /* ---------------- Global Event Listeners ---------------- */

  document.addEventListener('click', async (event) => {
    const routeEl = event.target.closest('[data-route]');
    if (routeEl) {
      event.preventDefault();
      await navigate(routeEl.dataset.route);
      return;
    }

    const actionEl = event.target.closest('[data-action]');
    if (!actionEl) return;

    const action = actionEl.dataset.action;
    const id = actionEl.dataset.id;

    if (action === 'logout') {
      await request('POST', '/auth/logout');
      state.user = null;
      state.cartCount = 0;
      notify('Signed out.');
      await navigate('catalog');
    } else if (action === 'add-to-cart') {
      await addToCart(id);
    } else if (action === 'update-cart') {
      await updateCartLine(id);
    } else if (action === 'remove-cart') {
      await removeCartLine(id);
    } else if (action === 'checkout') {
      await placeOrder();
    } else if (action === 'view-receipt') {
      await openReceiptModal(id);
    } else if (action === 'admin-edit') {
      populateAdminEditor(id);
    } else if (action === 'admin-delete') {
      if (!confirm('Delete this product?')) return;
      const res = await request('DELETE', '/admin/products/' + id);
      if (res && res.ok) {
        notify('Product deleted.');
        await loadAdminDashboard();
      } else if (res) {
        notify(res.body.error || 'Delete failed.', 'danger');
      }
    }
  });

  document.getElementById('dismiss-banner').addEventListener('click', hideBanner);

  document.getElementById('filter-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await loadCatalog();
  });

  document.getElementById('filter-reset').addEventListener('click', async () => {
    document.getElementById('filter-query').value = '';
    document.getElementById('filter-category').value = '';
    await loadCatalog();
  });

  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const res = await request('POST', '/auth/login', {
      username: String(fd.get('username') || '').trim(),
      password: String(fd.get('password') || ''),
    });
    if (!res) return;
    if (res.ok) {
      state.user = res.body;
      e.target.reset();
      notify(`Welcome back, ${state.user.username}!`, 'success');
      await syncCartBadge();
      await navigate('catalog');
    } else {
      notify(res.body.error || 'Invalid credentials.', 'danger');
    }
  });

  document.getElementById('register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const res = await request('POST', '/auth/register', {
      username: String(fd.get('username') || '').trim(),
      password: String(fd.get('password') || ''),
    });
    if (!res) return;
    if (res.ok) {
      e.target.reset();
      notify('Account created! You can now sign in.', 'success');
    } else {
      const msg = res.body.fields ? `${res.body.error}: ${JSON.stringify(res.body.fields)}` : res.body.error;
      notify(msg || 'Registration failed.', 'danger');
    }
  });

  document.getElementById('admin-product-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('admin-product-id').value;
    const payload = {
      category_id: Number(document.getElementById('admin-category-select').value),
      name: document.getElementById('admin-name-input').value.trim(),
      price: Number(document.getElementById('admin-price-input').value),
      stock: Number(document.getElementById('admin-stock-input').value),
    };
    const res = id
      ? await request('PUT', '/admin/products/' + id, payload)
      : await request('POST', '/admin/products', payload);

    if (!res) return;
    if (res.ok) {
      clearAdminEditor();
      notify(id ? 'Product updated.' : 'Product created.', 'success');
      await loadAdminDashboard();
    } else {
      notify(res.body.error || 'Could not save product.', 'danger');
    }
  });

  document.getElementById('admin-form-reset').addEventListener('click', clearAdminEditor);

  /* ---------------- Bootstrap App ---------------- */

  document.addEventListener('DOMContentLoaded', async () => {
    const me = await request('GET', '/auth/me');
    if (me && me.ok) {
      state.user = me.body;
    }
    await loadCategories();
    await syncCartBadge();
    const initialRoute = window.location.hash.replace('#', '') || 'catalog';
    await navigate(initialRoute);
  });
})();