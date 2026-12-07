'use strict';

const $ = (id) => document.getElementById(id);

function show(text) {
  $('message').textContent = text;
}

// Send a request. Returns the JSON body, or null after showing the error.
async function api(path, method = 'GET', body) {
  $('error-banner').style.display = 'none';
  try {
    const res = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    if (res.ok) return json;
    $('error-banner').textContent = json.error + ' ' + JSON.stringify(json.fields || '');
  } catch (e) {
    $('error-banner').textContent = 'Service unreachable';
  }
  $('error-banner').style.display = 'block';
  return null;
}

// textContent (not innerHTML) so product names cannot inject HTML.
function addRow(tbody, values) {
  const tr = tbody.insertRow();
  values.forEach((v) => { tr.insertCell().textContent = v; });
  return tr;
}

async function loadProducts() {
  const result = await api('/api/catalog/products');
  if (!result) return;
  $('products').replaceChildren();
  result.data.forEach((p) => {
    const tr = addRow($('products'), [p.id, p.name, p.category_id, p.price, p.stock]);
    const cell = tr.insertCell();

    const edit = document.createElement('button');
    edit.textContent = 'Edit';
    edit.onclick = () => {
      const form = $('product-form');
      ['id', 'name', 'category_id', 'price', 'stock'].forEach((k) => {
        form.elements[k].value = p[k];
      });
    };

    const remove = document.createElement('button');
    remove.textContent = 'Delete';
    remove.onclick = async () => {
      if (!confirm('Delete ' + p.name + '?')) return;
      if (await api('/api/admin/products/' + p.id, 'DELETE')) {
        show('Deleted');
        loadProducts();
      }
    };

    cell.append(edit, remove);
  });
}

$('login-form').onsubmit = async (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.target));
  const user = await api('/api/auth/login', 'POST', data);
  if (user) show(user.is_admin ? 'Logged in as admin' : 'This user is not an admin');
};

$('product-form').onsubmit = async (event) => {
  event.preventDefault();
  const form = event.target;
  const { id, ...data } = Object.fromEntries(new FormData(form));
  const path = '/api/admin/products' + (id ? '/' + id : '');
  if (await api(path, id ? 'PUT' : 'POST', data)) {
    show('Saved');
    form.reset();
    loadProducts();
  }
};

$('report-button').onclick = async () => {
  const report = await api('/api/admin/reports/sales');
  if (!report) return;
  $('revenue').textContent = report.revenue.toFixed(2);
  $('sales').replaceChildren();
  report.data.forEach((s) => addRow($('sales'), [s.order_id, s.user_id, s.total, s.created_at]));
};

loadProducts();
