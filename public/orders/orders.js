'use strict';

let latestDetail = 0;

function formatMoney(value) {
  return '$' + Number(value).toFixed(2);
}

async function readJson(res) {
  try {
    return await res.json();
  } catch (e) {
    return null;
  }
}

async function loadCatalogNames() {
  const names = {};
  const res = await apiFetch('/api/catalog/products');
  const body = res && res.status === 200 ? await readJson(res) : null;
  if (!body || !Array.isArray(body.data)) {
    showBanner('Product names could not be loaded, so products are shown by number.');
    return names;
  }
  body.data.forEach((product) => {
    names[product.id] = product.name;
  });
  return names;
}

function productLabel(names, productId) {
  return names[productId] || 'Product no. ' + productId;
}

function itemsTableHtml(items, names, total) {
  const rows = items.map((item) => `
      <tr>
        <td>${escapeHtml(productLabel(names, item.product_id))}</td>
        <td>${escapeHtml(item.qty)}</td>
        <td>${escapeHtml(formatMoney(item.unit_price))}</td>
        <td>${escapeHtml(formatMoney(item.qty * item.unit_price))}</td>
      </tr>`).join('');
  return `
    <table>
      <caption>Items</caption>
      <thead>
        <tr>
          <th scope="col">Product</th>
          <th scope="col">Quantity</th>
          <th scope="col">Unit price</th>
          <th scope="col">Line total</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr>
          <th scope="row" colspan="3">Total</th>
          <td>${escapeHtml(formatMoney(total))}</td>
        </tr>
      </tfoot>
    </table>`;
}

function orderRowHtml(order) {
  const id = escapeHtml(order.id);
  return `
    <tr>
      <td>#${id}</td>
      <td>${escapeHtml(order.created_at)}</td>
      <td>${escapeHtml(formatMoney(order.total))}</td>
      <td><button type="button" data-id="${id}">View</button></td>
    </tr>`;
}

async function loadHistory() {
  const status = document.getElementById('orders-status');
  const res = await apiFetch('/api/orders');
  if (!res) {
    status.textContent = 'Your orders are unavailable right now.';
    return;
  }
  if (res.status === 401) {
    status.textContent = 'Log in first to see your orders.';
    return;
  }
  const body = await readJson(res);
  if (res.status !== 200 || !body || !Array.isArray(body.data)) {
    status.textContent = 'Something went wrong (status ' + res.status + ').';
    return;
  }
  if (body.data.length === 0) {
    status.textContent = 'You have not ordered anything yet.';
    return;
  }
  body.data.sort((a, b) => b.id - a.id);
  document.getElementById('history-rows').innerHTML = body.data.map(orderRowHtml).join('');
  document.getElementById('orders-list').style.display = 'block';
  status.textContent = '';
}

async function showOrder(id) {
  const status = document.getElementById('detail-status');
  const content = document.getElementById('detail-content');
  latestDetail += 1;
  const request = latestDetail;
  document.getElementById('order-detail').style.display = 'block';
  content.innerHTML = '';
  status.textContent = 'Loading order #' + id + '...';
  const res = await apiFetch('/api/orders/' + id);
  const order = res && res.status === 200 ? await readJson(res) : null;
  const names = order ? await loadCatalogNames() : {};
  if (request !== latestDetail) {
    return;
  }
  if (!res) {
    status.textContent = 'This order is unavailable right now.';
    return;
  }
  const messages = {
    401: 'Log in first to see this order.',
    403: 'You are not allowed to view this order.',
    404: 'There is no order with this number.'
  };
  if (messages[res.status]) {
    status.textContent = messages[res.status];
    return;
  }
  if (!order || !Array.isArray(order.items)) {
    status.textContent = 'Something went wrong (status ' + res.status + ').';
    return;
  }
  status.textContent = '';
  content.innerHTML = `
    <h3>Order #${escapeHtml(order.id)}</h3>
    <p>Placed on ${escapeHtml(order.created_at)}</p>
    <p>Total: ${escapeHtml(formatMoney(order.total))}</p>` +
    itemsTableHtml(order.items, names, order.total);
}

function onViewClick(event) {
  const id = event.target.dataset.id;
  if (id) {
    hideBanner();
    showOrder(id);
  }
}

async function loadCartSummary() {
  const summary = document.getElementById('cart-summary');
  const res = await apiFetch('/api/cart');
  if (res && res.status === 401) {
    summary.textContent = 'Log in first to see your cart.';
    return false;
  }
  const cart = res && res.status === 200 ? await readJson(res) : null;
  if (!cart || !Array.isArray(cart.data)) {
    summary.textContent = 'Your cart cannot be shown right now. You can still place your order.';
    return false;
  }
  if (cart.data.length === 0) {
    summary.textContent = 'There is nothing in your cart.';
    return false;
  }
  const names = await loadCatalogNames();
  summary.innerHTML = itemsTableHtml(cart.data, names, cart.total);
  return true;
}

async function showCheckoutResult(res, status) {
  if (!res) {
    status.textContent = 'Checkout is unavailable right now.';
    return;
  }
  const body = await readJson(res);
  if (res.status === 201 && body) {
    const id = escapeHtml(body.id);
    status.innerHTML = `Order #${id} is saved. It comes to ${escapeHtml(formatMoney(body.total))}.
      <a href="/orders/">View my orders</a>`;
    await loadCartSummary();
  } else if (res.status === 400 && body && body.error === 'CART_EMPTY') {
    const hasLines = await loadCartSummary();
    status.textContent = hasLines
      ? 'Your cart has changed. Check it and place the order again.'
      : 'Your order was not placed.';
  } else if (res.status === 409 && body && body.error === 'INSUFFICIENT_STOCK') {
    const names = await loadCatalogNames();
    status.textContent = 'We do not have enough of ' + productLabel(names, body.product_id) +
      '. Lower its quantity in your cart and try again.';
  } else if (res.status === 401) {
    status.textContent = 'Log in first to place an order.';
  } else {
    status.textContent = 'Something went wrong (status ' + res.status + ').';
  }
}

async function placeOrder() {
  const button = document.getElementById('place-order');
  const status = document.getElementById('checkout-status');
  button.disabled = true;
  hideBanner();
  status.textContent = 'Placing your order...';
  const res = await apiFetch('/api/orders', { method: 'POST' });
  await showCheckoutResult(res, status);
  button.disabled = false;
}

function startOrdersPage() {
  document.getElementById('history-rows').addEventListener('click', onViewClick);
  loadHistory();
}

async function startCheckoutPage() {
  const button = document.getElementById('place-order');
  button.addEventListener('click', placeOrder);
  await loadCartSummary();
  button.disabled = false;
}

function startOrders() {
  if (document.getElementById('history-rows')) {
    startOrdersPage();
  }
  if (document.getElementById('place-order')) {
    startCheckoutPage();
  }
}

document.addEventListener('DOMContentLoaded', startOrders);
