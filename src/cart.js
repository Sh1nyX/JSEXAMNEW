// ===== КОНСТАНТЫ =====
const CART_STORAGE_KEY = 'cartItems';
const CHECKOUT_STORAGE_KEY = 'checkoutItems';

// ===== currentUser из localStorage (на будущее для серверной корзины) =====
function loadCurrentUserFromStorage() {
  const raw = localStorage.getItem('currentUser');
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const currentUser = loadCurrentUserFromStorage();
// пока серверной корзины нет — работаем с localStorage
const useServerCart = false; // !!(currentUser && currentUser.id);

// ===== ЛОКАЛЬНАЯ КОРЗИНА =====
function loadCartItemsLocal() {
  const raw = localStorage.getItem(CART_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCartItemsLocal(items) {
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
}

// ====== СЕРВЕРНАЯ КОРЗИНА (на будущее) ======
async function fetchCartFromServer() {
  const resp = await fetch(`/api/users/${currentUser.id}/cart`);
  if (!resp.ok) throw new Error('Failed to load cart from server');
  const data = await resp.json();

  // нормализуем к общему виду
  return data.map((row) => ({
    productId: row.product_id,
    name: row.name,
    imageUrl: row.image_url || '/src/images/placeholder.svg',
    quantity: Number(row.quantity) || 1,
    unitPrice: Number(row.unit_price) || 0
  }));
}

async function updateCartItemServer(productId, quantity) {
  await fetch(`/api/users/${currentUser.id}/cart`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ product_id: productId, quantity })
  });
}

async function deleteCartItemServer(productId) {
  await fetch(`/api/users/${currentUser.id}/cart`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ product_id: productId })
  });
}

async function checkoutServer() {
  const resp = await fetch(`/api/users/${currentUser.id}/cart/checkout`, {
    method: 'POST'
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data.error || 'Checkout failed.');
  }
  return data;
}

/* --------------------------------------
   HELPERS ДЛЯ РАЗНЫХ ФОРМАТОВ ОБЪЕКТА
-------------------------------------- */

// ID товара (для сервера; для local будем работать по индексу)
function resolveProductId(item) {
  return (
    item.productId ||
    item.product_id ||
    item.id ||
    item.productID ||
    null
  );
}

// количество
function resolveQuantity(item) {
  if ('quantity' in item) return Number(item.quantity) || 0;
  if ('qty' in item) return Number(item.qty) || 0;
  if ('count' in item) return Number(item.count) || 0;
  return 1;
}

// название
function resolveName(item) {
  return (
    item.name ||
    item.productName ||
    item.title ||
    'Product'
  );
}

// цена за единицу
function resolveUnitPrice(item) {
  // если в объекте уже есть unitPrice — используем его
  if (item.unitPrice != null && !isNaN(Number(item.unitPrice))) {
    return Number(item.unitPrice);
  }

  // discount / final
  const discount =
    item.discountPrice ??
    item.discount_price ??
    item.finalPrice ??
    item.final_price;

  const price =
    item.price ??
    item.basePrice ??
    null;

  if (discount != null && !isNaN(Number(discount))) {
    return Number(discount);
  }
  if (price != null && !isNaN(Number(price))) {
    return Number(price);
  }

  return 0;
}

// картинка
function resolveImageUrl(item) {
  return (
    item.imageUrl ||
    item.image_url ||
    '/src/images/placeholder.svg'
  );
}

/* --------------------------------------
   РЕНДЕР КОРЗИНЫ
-------------------------------------- */

async function renderCart() {
  const listEl = document.getElementById('cart-list');
  const summaryEl = document.getElementById('cart-summary');
  const emptyEl = document.getElementById('cart-empty-message');
  const totalEl = document.getElementById('cart-total-amount');

  if (!listEl || !summaryEl || !emptyEl || !totalEl) return;

  let items;
  try {
    if (useServerCart) {
      items = await fetchCartFromServer();
    } else {
      items = loadCartItemsLocal();
    }
  } catch (err) {
    console.error('Cart load error:', err);
    items = [];
  }

  console.log('[cart] items:', items);

  listEl.innerHTML = '';

  if (!items.length) {
    emptyEl.style.display = 'block';
    summaryEl.style.display = 'none';
    totalEl.textContent = '0.00$';
    return;
  }

  emptyEl.style.display = 'none';
  summaryEl.style.display = 'flex';

  let total = 0;

  items.forEach((item, index) => {
    const row = document.createElement('div');
    row.classList.add('cart-item-row');

    // ----- КАРТИНКА -----
    const imgWrap = document.createElement('div');
    imgWrap.classList.add('cart-item-image-wrapper');
    const img = document.createElement('img');
    img.src = resolveImageUrl(item);
    img.alt = resolveName(item);
    imgWrap.appendChild(img);

    // ----- КОЛИЧЕСТВО -----
    const qtyWrap = document.createElement('div');
    qtyWrap.classList.add('cart-item-qty');
    const qtyInput = document.createElement('input');
    qtyInput.type = 'number';
    qtyInput.min = '1';
    const quantity = resolveQuantity(item) || 1;
    qtyInput.value = quantity;
    qtyWrap.appendChild(qtyInput);

    // ----- ЦЕНА -----
    const priceWrap = document.createElement('div');
    priceWrap.classList.add('cart-item-price');
    const unitPrice = resolveUnitPrice(item);
    const linePrice = unitPrice * quantity;
    total += linePrice;
    priceWrap.textContent = linePrice.toFixed(2) + '$';

    // ----- КНОПКА УДАЛЕНИЯ -----
    const removeBtn = document.createElement('button');
    removeBtn.classList.add('cart-item-remove-btn');
    const removeIcon = document.createElement('img');
    removeIcon.src = '/src/images/can.svg';
    removeIcon.alt = 'Remove';
    removeBtn.appendChild(removeIcon);

    // ====== ОБРАБОТЧИКИ ======

    // изменение количества
    qtyInput.addEventListener('change', async () => {
      let val = parseInt(qtyInput.value, 10);
      if (isNaN(val) || val < 1) val = 1;
      qtyInput.value = val;

      if (useServerCart) {
        const pid = resolveProductId(item);
        if (pid != null) {
          try {
            await updateCartItemServer(pid, val);
          } catch (err) {
            console.error('Update server quantity error:', err);
          }
        }
      } else {
        // работаем по ИНДЕКСУ, а не по id — чтобы поддержать любые старые структуры
        const localItems = loadCartItemsLocal();
        if (localItems[index]) {
          localItems[index].quantity = val;
          saveCartItemsLocal(localItems);
        }
      }

      // перерисовываем корзину полностью (обновит цены и total)
      renderCart();
    });

    // удаление
    removeBtn.addEventListener('click', async () => {
      if (useServerCart) {
        const pid = resolveProductId(item);
        if (pid != null) {
          try {
            await deleteCartItemServer(pid);
          } catch (err) {
            console.error('Delete server cart item error:', err);
          }
        }
      } else {
        const localItems = loadCartItemsLocal();
        // удаляем по ИНДЕКСУ
        localItems.splice(index, 1);
        saveCartItemsLocal(localItems);
      }

      renderCart();
    });

    // собираем строку
    row.appendChild(imgWrap);
    row.appendChild(qtyWrap);
    row.appendChild(priceWrap);
    row.appendChild(removeBtn);

    listEl.appendChild(row);
  });

  totalEl.textContent = total.toFixed(2) + '$';
}

/* --------------------------------------
   ОФОРМЛЕНИЕ ЗАКАЗА
-------------------------------------- */

function setupCheckout() {
  const checkoutBtn = document.getElementById('cart-checkout-btn');
  if (!checkoutBtn) return;

  checkoutBtn.addEventListener('click', () => {
    // Пользователь явно хочет оформить КОРЗИНУ,
    // поэтому старый quick-заказ нам больше не нужен
    localStorage.removeItem(CHECKOUT_STORAGE_KEY);

    window.location.href = '/src/checkout.html';
  });
}

/* --------------------------------------
   INIT
-------------------------------------- */

document.addEventListener('DOMContentLoaded', () => {
  renderCart();
  setupCheckout();

  const logo = document.getElementById('cart-logo-link');
  if (logo) {
    logo.addEventListener('click', (e) => {
      e.preventDefault();
      window.location.href = '/';
    });
  }
});
