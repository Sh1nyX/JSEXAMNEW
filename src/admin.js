const CATEGORIES = [
  'Home appliances',
  'Computer components',
  'Gaming gear',
  'Furniture',
  'Pets & animals',
  'After Dark collection (18+)',
  'Sports & fitness',
  'Home & living'
];

function loadCurrentUserFromStorage() {
  const raw = localStorage.getItem('currentUser');
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

let lastProducts = [];

document.addEventListener('DOMContentLoaded', () => {
  const currentUser = loadCurrentUserFromStorage();

  if (!currentUser || currentUser.role !== 'admin') {
    alert('Access denied. Admins only.');
    window.location.href = '/';
    return;
  }
  const logoLink = document.getElementById('admin-logo-link');
  if (logoLink) {
    logoLink.addEventListener('click', (e) => {
      e.preventDefault();
      window.location.href = '/';
    });
  }

  console.log('Admin panel loaded for:', currentUser.username);

  const showProductsBtn = document.getElementById('admin-show-products');
  const addProductBtn = document.getElementById('admin-add-product');
  const blockUsersBtn = document.getElementById('admin-block-user');
  const couponsBtn = document.getElementById('admin-coupons');
  const content = document.getElementById('admin-content-area');

  if (!content) return;

  if (showProductsBtn) {
    showProductsBtn.addEventListener('click', () => {
      renderProductsList(content);
    });
  }

  if (addProductBtn) {
    addProductBtn.addEventListener('click', () => {
      renderAddProductForm(content);
    });
  }

  if (blockUsersBtn) {
    blockUsersBtn.addEventListener('click', () => {
      renderUsersList(content);
    });
  }

  if (couponsBtn) {
    couponsBtn.addEventListener('click', () => {
      renderCouponsAdminView(content);
    });
  }

  const stored = localStorage.getItem('currentUser');
  let user = null;

  try {
    user = stored ? JSON.parse(stored) : null;
  } catch {
    user = null;
  }

  if (!user || user.role !== 'admin') {
    // не админ → выкидываем
    window.location.href = '/';
    return;
  }

  // по умолчанию показываем список товаров
  renderProductsList(content);
});

// ====== РЕНДЕР СПИСКА ТОВАРОВ (с Edit/Delete) ======
async function renderProductsList(container) {
  container.innerHTML = '<p>Loading products...</p>';

  try {
    const resp = await fetch('/api/admin/products');
    const data = await resp.json();

    if (!resp.ok) {
      container.innerHTML = `<p>Error: ${data.error || 'Failed to load products.'}</p>`;
      return;
    }

    if (!Array.isArray(data) || data.length === 0) {
      container.innerHTML = '<p>No products found.</p>';
      return;
    }

    lastProducts = data;

    const table = document.createElement('table');
    table.classList.add('admin-products-table');

    const thead = document.createElement('thead');
    thead.innerHTML = `
      <tr>
        <th>ID</th>
        <th>Name</th>
        <th>Category</th>
        <th>Price</th>
        <th>Discount</th>
        <th>Actions</th>
      </tr>
    `;
    table.appendChild(thead);

    const tbody = document.createElement('tbody');

    data.forEach(p => {
      const tr = document.createElement('tr');

      const tdId = document.createElement('td');
      tdId.textContent = p.id;

      const tdName = document.createElement('td');
      tdName.textContent = p.name;

      const tdCat = document.createElement('td');
      tdCat.textContent = p.category;

      const tdPrice = document.createElement('td');
      tdPrice.textContent = Number(p.price).toFixed(2) + '$';

      const tdDiscount = document.createElement('td');
      tdDiscount.textContent = Number(p.discount_price || 0).toFixed(2) + '$';

      const tdActions = document.createElement('td');

      const editBtn = document.createElement('button');
      editBtn.textContent = 'Edit';
      editBtn.classList.add('admin-table-btn');
      editBtn.addEventListener('click', () => {
        renderEditProductForm(container, p);
      });

      const deleteBtn = document.createElement('button');
      deleteBtn.textContent = 'Delete';
      deleteBtn.classList.add('admin-table-btn');
      deleteBtn.addEventListener('click', () => {
        handleDeleteProduct(container, p.id);
      });

      tdActions.appendChild(editBtn);
      tdActions.appendChild(deleteBtn);

      tr.appendChild(tdId);
      tr.appendChild(tdName);
      tr.appendChild(tdCat);
      tr.appendChild(tdPrice);
      tr.appendChild(tdDiscount);
      tr.appendChild(tdActions);

      tbody.appendChild(tr);
    });

    table.appendChild(tbody);

    container.innerHTML = '';
    container.appendChild(table);
  } catch (err) {
    console.error('Admin load products error:', err);
    container.innerHTML = '<p>Network error while loading products.</p>';
  }
}

// ====== УДАЛЕНИЕ ТОВАРА ======
async function handleDeleteProduct(container, productId) {
  if (!confirm('Delete product #' + productId + '?')) return;

  try {
    const resp = await fetch(`/api/admin/products/${productId}`, {
      method: 'DELETE'
    });

    const data = await resp.json();

    if (!resp.ok) {
      alert(data.error || 'Failed to delete product.');
      return;
    }

    alert('Product deleted.');
    renderProductsList(container);
  } catch (err) {
    console.error('Admin delete product error:', err);
    alert('Network or server error.');
  }
}

// ====== ФОРМА ДОБАВЛЕНИЯ ТОВАРА ======
function renderAddProductForm(container) {
  container.innerHTML = '';

  const form = document.createElement('form');
  form.classList.add('admin-form');

  form.innerHTML = `
    <h3>Add new product</h3>

    <label>
      <span>Name</span>
      <input type="text" id="admin-product-name" required>
    </label>

    <label>
      <span>Category</span>
      <select id="admin-product-category" required>
        ${CATEGORIES.map(c => `<option value="${c}">${c}</option>`).join('')}
      </select>
    </label>

    <label>
      <span>Price</span>
      <input type="number" step="0.01" id="admin-product-price" required>
    </label>

    <label>
      <span>Discount price (optional)</span>
      <input type="number" step="0.01" id="admin-product-discount">
    </label>

    <label>
      <span>Description</span>
      <textarea id="admin-product-description" rows="3"></textarea>
    </label>

    <label>
      <span>Characteristics (JSON object, optional)</span>
      <textarea id="admin-product-char" rows="3" placeholder='{"Key": "Value"}'></textarea>
    </label>

    <label>
      <span>Image URL (optional)</span>
      <input type="text" id="admin-product-image">
    </label>

    <button type="submit">Create product</button>
    <div id="admin-product-error" style="color:#c00;font-size:13px;"></div>
  `;

  container.appendChild(form);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    const name = document.getElementById('admin-product-name').value.trim();
    const category = document.getElementById('admin-product-category').value;
    const price = document.getElementById('admin-product-price').value;
    const discount = document.getElementById('admin-product-discount').value;
    const description = document.getElementById('admin-product-description').value;
    const charText = document.getElementById('admin-product-char').value.trim();
    const imageUrl = document.getElementById('admin-product-image').value.trim();
    const errorEl = document.getElementById('admin-product-error');

    errorEl.textContent = '';

    let characteristics = null;
    if (charText) {
      try {
        const parsed = JSON.parse(charText);
        if (typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Characteristics must be an object.');
        }
        characteristics = parsed;
      } catch (err) {
        errorEl.textContent = 'Invalid JSON in characteristics.';
        return;
      }
    }

    try {
      const resp = await fetch('/api/admin/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          category,
          price,
          discount_price: discount || null,
          description,
          characteristics,
          image_url: imageUrl || null
        })
      });

      const data = await resp.json();

      if (!resp.ok) {
        errorEl.textContent = data.error || 'Failed to create product.';
        return;
      }

      alert('Product created (id = ' + data.id + ').');
      renderProductsList(container);
    } catch (err) {
      console.error('Admin add product error:', err);
      errorEl.textContent = 'Network or server error.';
    }
  });
}

// ====== ФОРМА РЕДАКТИРОВАНИЯ ТОВАРА ======
function renderEditProductForm(container, product) {
  container.innerHTML = '';

  // подготовим текст характеристик
  let charText = '';
  if (product.characteristics) {
    try {
      const parsed =
        typeof product.characteristics === 'string'
          ? JSON.parse(product.characteristics)
          : product.characteristics;
      charText = JSON.stringify(parsed, null, 2);
    } catch {
      charText = '';
    }
  }

  const form = document.createElement('form');
  form.classList.add('admin-form');

  form.innerHTML = `
    <h3>Edit product #${product.id}</h3>

    <label>
      <span>Name</span>
      <input type="text" id="edit-product-name" required value="${product.name}">
    </label>

    <label>
      <span>Category</span>
      <select id="edit-product-category" required>
        ${CATEGORIES.map(c => `<option value="${c}" ${c === product.category ? 'selected' : ''}>${c}</option>`).join('')}
      </select>
    </label>

    <label>
      <span>Price</span>
      <input type="number" step="0.01" id="edit-product-price" required value="${product.price}">
    </label>

    <label>
      <span>Discount price (optional)</span>
      <input type="number" step="0.01" id="edit-product-discount" value="${product.discount_price || ''}">
    </label>

    <label>
      <span>Description</span>
      <textarea id="edit-product-description" rows="3">${product.description || ''}</textarea>
    </label>

    <label>
      <span>Characteristics (JSON object, optional)</span>
      <textarea id="edit-product-char" rows="3" placeholder='{"Key": "Value"}'>${charText}</textarea>
    </label>

    <label>
      <span>Image URL (optional)</span>
      <input type="text" id="edit-product-image" value="${product.image_url || ''}">
    </label>

    <button type="submit">Save changes</button>
    <div id="edit-product-error" style="color:#c00;font-size:13px;"></div>
  `;

  container.appendChild(form);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    const name = document.getElementById('edit-product-name').value.trim();
    const category = document.getElementById('edit-product-category').value;
    const price = document.getElementById('edit-product-price').value;
    const discount = document.getElementById('edit-product-discount').value;
    const description = document.getElementById('edit-product-description').value;
    const charText2 = document.getElementById('edit-product-char').value.trim();
    const imageUrl = document.getElementById('edit-product-image').value.trim();
    const errorEl = document.getElementById('edit-product-error');

    errorEl.textContent = '';

    let characteristics = null;
    if (charText2) {
      try {
        const parsed = JSON.parse(charText2);
        if (typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Characteristics must be an object.');
        }
        characteristics = parsed;
      } catch (err) {
        errorEl.textContent = 'Invalid JSON in characteristics.';
        return;
      }
    }

    try {
      const resp = await fetch(`/api/admin/products/${product.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          category,
          price,
          discount_price: discount || null,
          description,
          characteristics,
          image_url: imageUrl || null
        })
      });

      const data = await resp.json();

      if (!resp.ok) {
        errorEl.textContent = data.error || 'Failed to update product.';
        return;
      }

      alert('Product updated.');
      renderProductsList(container);
    } catch (err) {
      console.error('Admin update product error:', err);
      errorEl.textContent = 'Network or server error.';
    }
  });
}

// ====== СПИСОК ПОЛЬЗОВАТЕЛЕЙ + БЛОКИРОВКА ======
async function renderUsersList(container) {
  container.innerHTML = '<p>Loading users...</p>';

  try {
    const resp = await fetch('/api/admin/users');
    const data = await resp.json();

    if (!resp.ok) {
      container.innerHTML = `<p>Error: ${data.error || 'Failed to load users.'}</p>`;
      return;
    }

    if (!Array.isArray(data) || data.length === 0) {
      container.innerHTML = '<p>No users found.</p>';
      return;
    }

    const table = document.createElement('table');
    table.classList.add('admin-products-table');

    const thead = document.createElement('thead');
    thead.innerHTML = `
      <tr>
        <th>ID</th>
        <th>Username</th>
        <th>Role</th>
        <th>Status</th>
        <th>Actions</th>
      </tr>
    `;
    table.appendChild(thead);

    const tbody = document.createElement('tbody');

    data.forEach(u => {
      const tr = document.createElement('tr');

      const tdId = document.createElement('td');
      tdId.textContent = u.id;

      const tdName = document.createElement('td');
      tdName.textContent = u.username;

      const tdRole = document.createElement('td');
      tdRole.textContent = u.role;

      const tdStatus = document.createElement('td');
      tdStatus.textContent = u.is_blocked ? 'Blocked' : 'Active';

      const tdActions = document.createElement('td');

      const btn = document.createElement('button');
      btn.classList.add('admin-table-btn');

      const blocked = !!u.is_blocked;

      if (u.username === 'admin') {
        // не даём блокировать самого админа
        btn.textContent = 'Protected';
        btn.disabled = true;
      } else if (blocked) {
        btn.textContent = 'Unblock';
        btn.addEventListener('click', () => {
          updateUserBlockStatus(container, u.id, false);
        });
      } else {
        btn.textContent = 'Block';
        btn.addEventListener('click', () => {
          updateUserBlockStatus(container, u.id, true);
        });
      }

      tdActions.appendChild(btn);

      tr.appendChild(tdId);
      tr.appendChild(tdName);
      tr.appendChild(tdRole);
      tr.appendChild(tdStatus);
      tr.appendChild(tdActions);

      tbody.appendChild(tr);
    });

    table.appendChild(tbody);

    container.innerHTML = '';
    container.appendChild(table);
  } catch (err) {
    console.error('Admin load users error:', err);
    container.innerHTML = '<p>Network error while loading users.</p>';
  }
}

async function updateUserBlockStatus(container, userId, shouldBlock)
{
  if (
    !confirm(
      (shouldBlock ? 'Block' : 'Unblock') + ' user #' + userId + '?'
    )
  ) {
    return;
  }

  try {
    const resp = await fetch(`/api/admin/users/${userId}/block`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_blocked: shouldBlock })
    });

    const data = await resp.json();

    if (!resp.ok) {
      alert(data.error || 'Failed to update user.');
      return;
    }

    renderUsersList(container);
  } catch (err) {
    console.error('Admin block user error:', err);
    alert('Network or server error.');
  }
}

async function renderCouponsAdminView(container) {
  container.innerHTML = '<p>Loading coupons...</p>';

  try {
    // грузим пользователей, товары и купоны параллельно
    const [usersResp, productsResp, couponsResp] = await Promise.all([
      fetch('/api/admin/users'),
      fetch('/api/admin/products'),
      fetch('/api/admin/coupons')
    ]);

    const users = await usersResp.json();
    const products = await productsResp.json();
    const coupons = await couponsResp.json();

    if (!usersResp.ok || !productsResp.ok || !couponsResp.ok) {
      container.innerHTML = '<p>Failed to load coupons data.</p>';
      return;
    }

    // мапы для удобства
    const usersMap = {};
    users.forEach(u => { usersMap[u.id] = u.username; });

    const productsMap = {};
    products.forEach(p => { productsMap[p.id] = p.name; });

    container.innerHTML = '';

    // ---- ФОРМА СОЗДАНИЯ КУПОНА ----
    const form = document.createElement('form');
    form.classList.add('admin-form');

    form.innerHTML = `
      <h3>Create coupon</h3>

      <label>
        <span>User</span>
        <select id="admin-coupon-user" required>
          ${users.map(u => `<option value="${u.id}">${u.username}</option>`).join('')}
        </select>
      </label>

      <label>
        <span>Product</span>
        <select id="admin-coupon-product" required>
          ${products.map(p => `<option value="${p.id}">${p.name}</option>`).join('')}
        </select>
      </label>

      <label>
        <span>Discount percent</span>
        <input type="number" id="admin-coupon-percent" min="1" max="90" required>
      </label>

      <button type="submit">Create coupon</button>
      <div id="admin-coupon-error" style="color:#c00;font-size:13px;"></div>
    `;

    container.appendChild(form);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const userId = Number(document.getElementById('admin-coupon-user').value);
      const productId = Number(document.getElementById('admin-coupon-product').value);
      const percent = Number(document.getElementById('admin-coupon-percent').value);
      const errorEl = document.getElementById('admin-coupon-error');
      errorEl.textContent = '';

      if (!userId || !productId || !percent || percent <= 0 || percent > 90) {
        errorEl.textContent = 'Percent must be between 1 and 90.';
        return;
      }

      try {
        const resp = await fetch('/api/admin/coupons', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            user_id: userId,
            product_id: productId,
            discount_percent: percent
          })
        });

        const data = await resp.json();

        if (!resp.ok) {
          errorEl.textContent = data.error || 'Failed to create coupon.';
          return;
        }

        alert('Coupon created.');
        renderCouponsAdminView(container); // перезагрузка списка
      } catch (err) {
        console.error('Admin create coupon error:', err);
        errorEl.textContent = 'Network or server error.';
      }
    });

    // ---- ПОИСК ----
    const searchWrapper = document.createElement('div');
    searchWrapper.style.margin = '16px 0';

    searchWrapper.innerHTML = `
      <input type="text" id="admin-coupon-search" 
             placeholder="Search by username or product..."
             style="border:2px solid #000;padding:4px 6px;width:260px;font-size:14px;">
    `;

    container.appendChild(searchWrapper);

    const tableWrapper = document.createElement('div');
    container.appendChild(tableWrapper);

    function filterAndRender() {
      const query = (document.getElementById('admin-coupon-search').value || '')
        .trim()
        .toLowerCase();

      const filtered = !query
        ? coupons
        : coupons.filter(c => {
          const uname = (usersMap[c.user_id] || '').toLowerCase();
          const pname = (productsMap[c.product_id] || '').toLowerCase();
          return uname.includes(query) || pname.includes(query);
        });

      renderAdminCouponsTable(tableWrapper, filtered, usersMap, productsMap, container);
    }

    document
      .getElementById('admin-coupon-search')
      .addEventListener('input', filterAndRender);

    filterAndRender();
  } catch (err) {
    console.error('Admin coupons load error:', err);
    container.innerHTML = '<p>Network error while loading coupons.</p>';
  }
}

function renderAdminCouponsTable(wrapper, coupons, usersMap, productsMap, mainContainer) {
  wrapper.innerHTML = '';

  if (!coupons.length) {
    wrapper.innerHTML = '<p>No coupons found.</p>';
    return;
  }

  const table = document.createElement('table');
  table.classList.add('admin-products-table');

  const thead = document.createElement('thead');
  thead.innerHTML = `
    <tr>
      <th>ID</th>
      <th>User</th>
      <th>Product</th>
      <th>Percent</th>
      <th>Applied</th>
      <th>Used</th>
      <th>Actions</th>
    </tr>
  `;
  table.appendChild(thead);

  const tbody = document.createElement('tbody');

  coupons.forEach(c => {
    const tr = document.createElement('tr');

    const tdId = document.createElement('td');
    tdId.textContent = c.id;

    const tdUser = document.createElement('td');
    tdUser.textContent = usersMap[c.user_id] || c.user_id;

    const tdProduct = document.createElement('td');
    tdProduct.textContent = productsMap[c.product_id] || c.product_id;

    const tdPercent = document.createElement('td');
    tdPercent.textContent = `${c.discount_percent}%`;

    const tdApplied = document.createElement('td');
    tdApplied.textContent = c.is_applied ? 'Yes' : 'No';

    const tdUsed = document.createElement('td');
    tdUsed.textContent = c.is_used ? 'Yes' : 'No';

    const tdActions = document.createElement('td');

    const delBtn = document.createElement('button');
    delBtn.textContent = 'Delete';
    delBtn.classList.add('admin-table-btn');
    delBtn.addEventListener('click', () => {
      handleDeleteCoupon(mainContainer, c.id);
    });

    tdActions.appendChild(delBtn);

    tr.appendChild(tdId);
    tr.appendChild(tdUser);
    tr.appendChild(tdProduct);
    tr.appendChild(tdPercent);
    tr.appendChild(tdApplied);
    tr.appendChild(tdUsed);
    tr.appendChild(tdActions);

    tbody.appendChild(tr);
  });

  table.appendChild(tbody);
  wrapper.appendChild(table);
}

async function handleDeleteCoupon(container, couponId) {
  if (!confirm('Delete coupon #' + couponId + '?')) return;

  try {
    const resp = await fetch(`/api/admin/coupons/${couponId}`, {
      method: 'DELETE'
    });

    const data = await resp.json();

    if (!resp.ok) {
      alert(data.error || 'Failed to delete coupon.');
      return;
    }

    alert('Coupon deleted.');
    renderCouponsAdminView(container);
  } catch (err) {
    console.error('Admin delete coupon error:', err);
    alert('Network or server error.');
  }
}
