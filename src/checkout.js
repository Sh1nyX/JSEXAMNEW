const CART_STORAGE_KEY = 'cartItems';
const CHECKOUT_STORAGE_KEY = 'checkoutItems';
const ORDERS_STORAGE_KEY = 'ordersHistory';

// источник текущего заказа: 'quick', 'cart' или 'none'
let currentOrderSource = 'none';

function loadOrderItems() {
  // 1) пробуем быстрый заказ
  const quickRaw = localStorage.getItem(CHECKOUT_STORAGE_KEY);
  if (quickRaw) {
    try {
      const arr = JSON.parse(quickRaw);
      if (Array.isArray(arr) && arr.length > 0) {
        currentOrderSource = 'quick';
        return arr;
      }
    } catch {
      // игнорируем ошибку и идём дальше
    }
  }

  // 2) если быстрых нет — берём обычную корзину
  const cartRaw = localStorage.getItem(CART_STORAGE_KEY);
  if (cartRaw) {
    try {
      const arr = JSON.parse(cartRaw);
      if (Array.isArray(arr) && arr.length > 0) {
        currentOrderSource = 'cart';
        return arr;
      }
    } catch {
      // тоже игнорируем
    }
  }

  currentOrderSource = 'none';
  return [];
}

// ===== ТЕКУЩИЙ ПОЛЬЗОВАТЕЛЬ (на будущее, если будем делать серверную корзину) =====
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
// пока checkout полностью работает с localStorage
const useServerCart = false;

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

function loadOrdersHistory() {
  const raw = localStorage.getItem(ORDERS_STORAGE_KEY);
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function saveOrdersHistory(list) {
  localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(list));
}

// достаём картинку для элемента
function resolveImageUrl(item) {
  return (
    item.imageUrl ||
    item.image_url ||
    '/src/images/placeholder.svg'
  );
}

// создаём объект заказа из массива items (те же объекты, что в корзине / quick)
function createOrderFromItems(items) {
  // используем уже существующие хелперы в checkout.js:
  // resolveProductId, resolveQuantity, resolveNameAndPriceFromCartItem

  const normalizedItems = [];
  let total = 0;

  items.forEach((raw) => {
    const productId = resolveProductId(raw);
    const quantity = resolveQuantity(raw) || 1;
    const { name, unitPrice } = resolveNameAndPriceFromCartItem(raw);
    const imageUrl = resolveImageUrl(raw);

    if (!name || unitPrice == null) return;

    const linePrice = unitPrice * quantity;
    total += linePrice;

    normalizedItems.push({
      productId,
      name,
      imageUrl,
      quantity,
      unitPrice
    });
  });

  if (!normalizedItems.length) return null;

  const nowIso = new Date().toISOString();
  const orders = loadOrdersHistory();

  // простой генератор id
  const orderId = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  const order = {
    id: orderId,
    createdAt: nowIso,
    finalStatusAt: null,
    status: 'packaging',        // стартовая стадия
    errorReason: null,
    cancelledByUser: false,
    items: normalizedItems,
    total
  };

  orders.push(order);
  saveOrdersHistory(orders);

  return order;
}

// ==== ЗАГЛУШКА ДЛЯ СЕРВЕРНОГО CHECKOUT (если потом добавим cart в БД) ====
async function checkoutServer() {
  if (!currentUser || !currentUser.id) {
    throw new Error('User not logged in.');
  }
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
   СТРАНЫ И ГОРОДА
-------------------------------------- */

let countriesData = [];

async function setupCountryCitySelectors() {
  const countrySelect = document.getElementById('checkout-country');
  const citySelect = document.getElementById('checkout-city');

  if (!countrySelect || !citySelect) return;

  countrySelect.innerHTML = '<option value="">Select country</option>';
  citySelect.innerHTML = '<option value="">Select city</option>';
  citySelect.disabled = true;

  try {
    const resp = await fetch('https://countriesnow.space/api/v0.1/countries');
    if (!resp.ok) {
      throw new Error('HTTP status ' + resp.status);
    }

    const data = await resp.json();

    if (!data || !Array.isArray(data.data)) {
      throw new Error('Invalid API response format');
    }

    countriesData = data.data;

    const frag = document.createDocumentFragment();

    countriesData.forEach((item) => {
      const name = item.country || item.name;
      if (!name) return;

      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = name;
      frag.appendChild(opt);
    });

    countrySelect.appendChild(frag);

    countrySelect.addEventListener('change', () => {
      const selectedCountry = countrySelect.value;

      citySelect.innerHTML = '<option value="">Select city</option>';

      if (!selectedCountry) {
        citySelect.disabled = true;
        return;
      }

      const item = countriesData.find(
        (c) => c.country === selectedCountry || c.name === selectedCountry
      );

      if (!item || !Array.isArray(item.cities) || !item.cities.length) {
        citySelect.disabled = true;
        return;
      }

      const fragCities = document.createDocumentFragment();
      item.cities.forEach((cityName) => {
        const opt = document.createElement('option');
        opt.value = cityName;
        opt.textContent = cityName;
        fragCities.appendChild(opt);
      });

      citySelect.appendChild(fragCities);
      citySelect.disabled = false;
    });
  } catch (err) {
    console.error('Countries load error:', err);
    countrySelect.innerHTML =
      '<option value="">Countries not loaded</option>';
    citySelect.innerHTML =
      '<option value="">Cities not available</option>';
    citySelect.disabled = true;
  }
}

/* --------------------------------------
   РЕНДЕР SUMMARY СПРАВА
-------------------------------------- */

/**
 * Пытается вытащить id товара из объекта корзины в разных вариантах.
 */
function resolveProductId(item) {
  return (
    item.productId ||
    item.product_id ||
    item.id ||
    item.productID || // на всякий случай
    null
  );
}

/**
 * Пытается вытащить количество.
 */
function resolveQuantity(item) {
  if ('quantity' in item) return Number(item.quantity) || 0;
  if ('qty' in item) return Number(item.qty) || 0;
  if ('count' in item) return Number(item.count) || 0;
  return 1;
}

/**
 * Пытается вытащить цену за единицу и название прямо из объекта корзины.
 * Возвращает {name, unitPrice, fromCart: boolean}
 */
function resolveNameAndPriceFromCartItem(item) {
  let name =
    item.name ||
    item.productName ||
    item.title ||
    null;

  // СНАЧАЛА пробуем unitPrice (мы его сами кладём и для cart, и для Buy now)
  let unitPrice = null;

  if (item.unitPrice != null && !isNaN(Number(item.unitPrice))) {
    unitPrice = Number(item.unitPrice);
  } else {
    const discount =
      item.discountPrice ??
      item.discount_price ??
      item.finalPrice ??
      item.final_price;

    const price = item.price ?? item.basePrice ?? null;

    if (discount != null && !isNaN(Number(discount))) {
      unitPrice = Number(discount);
    } else if (price != null && !isNaN(Number(price))) {
      unitPrice = Number(price);
    }
  }

  if (name && unitPrice != null) {
    return { name, unitPrice, fromCart: true };
  }

  return { name: null, unitPrice: null, fromCart: false };
}

function resolveUnitPriceForOrder(item) {
  // уже сохранённая unitPrice
  if (item.unitPrice != null && !isNaN(Number(item.unitPrice))) {
    return Number(item.unitPrice);
  }
  if (item.unit_price != null && !isNaN(Number(item.unit_price))) {
    return Number(item.unit_price);
  }

  // fallback: как в summary
  const discount =
    item.discountPrice ??
    item.discount_price ??
    item.finalPrice ??
    item.final_price;

  const price = item.price ?? item.basePrice ?? null;

  if (discount != null && !isNaN(Number(discount))) {
    return Number(discount);
  }
  if (price != null && !isNaN(Number(price))) {
    return Number(price);
  }

  return 0;
}

// <<< NEW: теперь функция принимает contactEmail и contactPhone
async function createOrderOnServer(orderItems, contactInfo = {}) {
  if (!orderItems || !orderItems.length) return;

  const payloadItems = [];

  orderItems.forEach((raw) => {
    const productId = resolveProductId(raw);
    const quantity = resolveQuantity(raw) || 1;
    const unitPrice = resolveUnitPriceForOrder(raw);
    const lineTotal = unitPrice * quantity;

    if (!productId) return;

    payloadItems.push({
      productId,
      quantity,
      unitPrice,
      lineTotal
    });
  });

  if (!payloadItems.length) {
    throw new Error('No valid items to create order.');
  }

  const user = currentUser;

  const body = {
    user_id: user && user.id ? user.id : null,
    items: payloadItems,
    // здесь уже именно те поля, которые ждёт сервер
    contact_email: contactInfo.contact_email || null,
    contact_phone: contactInfo.contact_phone || null,
    contact_name: contactInfo.contact_name || null
  };

  const resp = await fetch('/api/orders/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  const data = await resp.json();

  if (!resp.ok || !data.success) {
    throw new Error(data.error || 'Failed to create order.');
  }

  return data;
}

async function renderCheckoutSummary() {
  const listEl = document.getElementById('checkout-items-list');
  const totalEl = document.getElementById('checkout-total-price');

  if (!listEl || !totalEl) return;

  // Берём ИМЕННО заказ (quick или cart), а не только корзину
  const orderItems = loadOrderItems();
  console.log('[checkout] orderItems from storage:', orderItems, 'source =', currentOrderSource);

  if (!orderItems.length) {
    listEl.innerHTML = '<p>Your cart is empty.</p>';
    totalEl.textContent = '0.00$';
    return;
  }

  let needProductsFetch = false;

  const normalized = orderItems.map((item) => {
    const productId = resolveProductId(item);
    const quantity = resolveQuantity(item);

    const { name, unitPrice, fromCart } = resolveNameAndPriceFromCartItem(item);

    if (!fromCart) {
      needProductsFetch = true;
    }

    return {
      raw: item,
      productId,
      quantity,
      nameFromCart: name,
      unitPriceFromCart: unitPrice
    };
  });

  let productMap = {};

  if (needProductsFetch) {
    try {
      const resp = await fetch('/api/products');
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Failed to load products.');
      }
      const products = Array.isArray(data) ? data : [];

      products.forEach((p) => {
        productMap[p.id] = p;
      });

      console.log('[checkout] products loaded for summary:', products);
    } catch (err) {
      console.error('Checkout products load error:', err);
      if (!Object.keys(productMap).length) {
        listEl.innerHTML =
          '<p>Failed to load products for summary.</p>';
        totalEl.textContent = '0.00$';
        return;
      }
    }
  }

  listEl.innerHTML = '';
  let total = 0;

  normalized.forEach((itemNorm) => {
    const { productId, quantity, nameFromCart, unitPriceFromCart } = itemNorm;

    if (!quantity || quantity <= 0) return;

    let name = nameFromCart;
    let unitPrice = unitPriceFromCart;

    if (name == null || unitPrice == null) {
      const product = productId ? productMap[productId] : null;
      if (!product) return;

      name = name || product.name;

      const price = Number(product.price) || 0;
      const discountPrice = Number(product.discount_price) || 0;
      unitPrice =
        discountPrice > 0 && discountPrice < price
          ? discountPrice
          : price;
    }

    if (unitPrice == null) return;

    const linePrice = unitPrice * quantity;
    total += linePrice;

    const row = document.createElement('div');
    row.classList.add('checkout-item-row');

    const nameEl = document.createElement('div');
    nameEl.classList.add('checkout-item-name');
    nameEl.textContent = name;

    const qtyEl = document.createElement('div');
    qtyEl.classList.add('checkout-item-qty');
    qtyEl.textContent = `x${quantity}`;

    const priceEl = document.createElement('div');
    priceEl.classList.add('checkout-item-price');
    priceEl.textContent = `${linePrice.toFixed(2)}$`;

    row.appendChild(nameEl);
    row.appendChild(qtyEl);
    row.appendChild(priceEl);

    listEl.appendChild(row);
  });

  totalEl.textContent = `${total.toFixed(2)}$`;
}

/* --------------------------------------
   ФОРМА CHECKOUT + ВАЛИДАЦИЯ
-------------------------------------- */

function setupCheckoutForm() {
  const form = document.getElementById('checkout-form');
  if (!form) return;

  const firstNameInput = document.getElementById('checkout-first-name');
  const lastNameInput = document.getElementById('checkout-last-name');
  const phoneInput = document.getElementById('checkout-phone');
  const emailInput = document.getElementById('checkout-email');
  const countrySelect = document.getElementById('checkout-country');
  const citySelect = document.getElementById('checkout-city');
  const postIndexInput = document.getElementById('checkout-post-index');

  const errorEl = document.getElementById('checkout-error');
  const successEl = document.getElementById('checkout-success');
  const countdownEl = document.getElementById('checkout-countdown');
  const cancelBtn = document.getElementById('checkout-cancel-btn');

  if (cancelBtn) {
    cancelBtn.addEventListener('click', (e) => {
      e.preventDefault();

      if (currentOrderSource === 'quick') {
        localStorage.removeItem(CHECKOUT_STORAGE_KEY);

        const ref = document.referrer || '';
        if (ref && ref.startsWith(window.location.origin)) {
          window.location.href = ref;
        } else {
          window.location.href = '/';
        }
      } else {
        window.location.href = '/src/cart.html';
      }
    });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (errorEl) errorEl.textContent = '';

    const firstName = firstNameInput.value.trim();
    const lastName = lastNameInput.value.trim();
    const phone = phoneInput.value.trim();
    const email = emailInput.value.trim();
    const country = (countrySelect.value || '').trim();
    const city = (citySelect.value || '').trim();
    const postIndex = postIndexInput.value.trim();

    const nameRegex = /^[A-Za-zА-Яа-яЁёІіЇїЄє' -]*$/;

    if (firstName && !nameRegex.test(firstName)) {
      errorEl.textContent =
        'Name may contain only letters, spaces, hyphen and apostrophe.';
      return;
    }
    if (lastName && !nameRegex.test(lastName)) {
      errorEl.textContent =
        'Surname may contain only letters, spaces, hyphen and apostrophe.';
      return;
    }

    if (phone && !/^[0-9+]+$/.test(phone)) {
      errorEl.textContent = 'Phone may contain only digits and "+".';
      return;
    }

    if (email && !emailInput.checkValidity()) {
      errorEl.textContent = 'Please enter a valid e-mail address.';
      return;
    }

    if (!phone && !email) {
      errorEl.textContent =
        'Please fill phone or e-mail (at least one of them).';
      return;
    }

    try {
      const items = loadOrderItems();
      if (!items.length) {
        errorEl.textContent = 'Your cart is empty.';
        return;
      }

      // формируем contactInfo в твоём стиле
      const contactInfo = {
        contact_email: email || null,
        contact_phone: phone || null,
        contact_name: `${firstName} ${lastName}`.trim() || null
      };

      // создаём заказ на сервере
      await createOrderOnServer(items, contactInfo);

      // очищаем ТОЛЬКО источник, из которого был заказ
      if (currentOrderSource === 'cart') {
        localStorage.removeItem(CART_STORAGE_KEY);
      } else if (currentOrderSource === 'quick') {
        localStorage.removeItem(CHECKOUT_STORAGE_KEY);
      }
    } catch (err) {
      console.error('Checkout error:', err);
      errorEl.textContent = err.message || 'Checkout failed.';
      return;
    }

    // Успех: скрываем форму, показываем сообщение + обратный отсчёт
    const layoutEl = document.querySelector('.checkout-layout');
    if (layoutEl) {
      layoutEl.style.display = 'none';
    }

    if (successEl) {
      successEl.style.display = 'block';
    }

    let seconds = 5;
    if (countdownEl) countdownEl.textContent = String(seconds);

    const timerId = setInterval(() => {
      seconds -= 1;
      if (countdownEl) countdownEl.textContent = String(seconds);
      if (seconds <= 0) {
        clearInterval(timerId);
        window.location.href = '/';
      }
    }, 1000);
  });
}

/* --------------------------------------
   INIT
-------------------------------------- */

document.addEventListener('DOMContentLoaded', () => {
  loadOrderItems();
  setupCheckoutForm();
  setupCountryCitySelectors();
  renderCheckoutSummary();

  const logo = document.getElementById('checkout-logo-link');
  if (logo) {
    logo.addEventListener('click', (e) => {
      e.preventDefault();
      window.location.href = '/';
    });
  }
});
