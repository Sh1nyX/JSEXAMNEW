// ===== КЛАСС ТОВАРА (ООП) =====
class Product {
  constructor({
                id,
                name,
                category,
                price,
                discount_price,
                image_url,
                description,
                characteristics
              }) {
    this.id = id;
    this.name = name;
    this.category = category;
    this.price = Number(price);
    this.discountPrice = Number(discount_price);
    this.imageUrl = image_url || 'src/images/placeholder.svg';

    this.description = description || '';

    // характеристики могут прийти как JSON-строка или объект
    if (typeof characteristics === 'string') {
      try {
        this.characteristics = JSON.parse(characteristics);
      } catch {
        this.characteristics = {};
      }
    } else {
      this.characteristics = characteristics || {};
    }
  }

  get hasDiscount() {
    return this.discountPrice > 0 && this.discountPrice < this.price;
  }

  createCardElement() {
    const card = document.createElement('article');
    card.classList.add('product-card');
    if (this.hasDiscount) {
      card.classList.add('product-card--discounted');
    }

    // рамка под картинку
    const imgWrapper = document.createElement('div');
    imgWrapper.classList.add('product-image-wrapper');

    const img = document.createElement('img');
    img.classList.add('product-image');
    img.src = this.imageUrl;
    img.alt = this.name;

    imgWrapper.appendChild(img);
    card.appendChild(imgWrapper);

    // название
    const title = document.createElement('h3');
    title.classList.add('product-title');
    title.textContent = this.name;
    card.appendChild(title);

    // блок цен (без учёта купонов — купон учитываем в большом оверлее)
    const priceBlock = document.createElement('div');
    priceBlock.classList.add('product-price-block');

    if (this.hasDiscount) {
      const oldPrice = document.createElement('span');
      oldPrice.classList.add('product-price-old');
      oldPrice.textContent = `${this.price.toFixed(2)}$`;

      const newPrice = document.createElement('span');
      newPrice.classList.add('product-price-new');
      newPrice.textContent = `${this.discountPrice.toFixed(2)}$`;

      priceBlock.appendChild(oldPrice);
      priceBlock.appendChild(newPrice);
    } else {
      const currentPrice = document.createElement('span');
      currentPrice.classList.add('product-price-current');
      currentPrice.textContent = `${this.price.toFixed(2)}$`;
      priceBlock.appendChild(currentPrice);
    }

    card.appendChild(priceBlock);

    // === ПРИ НАВЕДЕНИИ ОТКРЫВАЕМ OVERLAY-МЕНЮ ===
    card.addEventListener('mouseenter', () => {
      showProductOverlay(this, card);
    });

    return card;
  }
}

// ===== КОНСТАНТЫ =====
const PAGE_SIZE = 12; // 6 в первом ряду + 6 во втором
const DEFAULT_PRODUCTS_TITLE = 'Top rated products';

const USERNAME_REGEX = /^[A-Za-z0-9._]+$/;
const CART_STORAGE_KEY = 'cartItems';
let currentUser = null; // { id, username, role, is_blocked } или null
let profileFormMode = 'login'; // 'login' | 'signup'

// ===== ГЛОБАЛЬНЫЕ ДАННЫЕ =====
let allProducts = []; // все товары из БД
let filteredProducts = null; // null = нет фильтра, показываем allProducts
let currentPage = 1;
let currentCategoryLabel = null;

// купоны пользователя
let userCoupons = []; // [{ id, product_id, product_name, discount_percent, ... }]
let userCouponsMap = {}; // product_id -> discount_percent
let sessionCouponsMap = {};

// ===== WORK WITH LOCAL STORAGE =====
function saveCurrentUser() {
  if (currentUser) {
    localStorage.setItem('currentUser', JSON.stringify(currentUser));
  } else {
    localStorage.removeItem('currentUser');
  }
}

function loadCurrentUserFromStorage() {
  const raw = localStorage.getItem('currentUser');
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function syncCartItemToServer(product, unitPrice, quantity = 1) {
  const stored = loadCurrentUserFromStorage();
  if (!stored || !stored.id) return;

  try {
    await fetch(`/api/users/${stored.id}/cart`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        product_id: product.id,
        quantity,
        unit_price: unitPrice
      })
    });
  } catch (err)
  {
    console.error('Sync cart to server error:', err);
  }
}

function loadCartItems()
{
  const raw = localStorage.getItem(CART_STORAGE_KEY);
  if (!raw) return [];
  try
  {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch
  {
    return [];
  }
}

function saveCartItems(items)
{
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
}

function addProductToCart(product, unitPrice) {
  const items = loadCartItems();

  const existing = items.find((it) => it.id === product.id);
  if (existing) {
    existing.quantity += 1;
    // на всякий случай обновим цену, если изменилась (купоны)
    existing.unitPrice = unitPrice;
  } else {
    items.push({
      id: product.id,
      name: product.name,
      imageUrl: product.imageUrl,
      unitPrice: unitPrice,
      quantity: 1
    });
  }

  saveCartItems(items);

  syncCartItemToServer(product, unitPrice, 1);
}

// ===== COUPONS HELPERS =====
function rebuildCouponsMap() {
  userCouponsMap = {};

  userCoupons.forEach((c) => {
    // используем только купоны, помеченные как применённые и ещё не использованные
    if (!c.is_applied || c.is_used) return;

    const pid = Number(c.product_id);
    const percent = Number(c.discount_percent);
    if (!pid || !percent) return;

    // если на один товар несколько купонов — берём максимальный %
    if (!userCouponsMap[pid] || userCouponsMap[pid] < percent) {
      userCouponsMap[pid] = percent;
    }
  });
}

async function loadCouponsForCurrentUser() {
  if (!currentUser || !currentUser.id) {
    userCoupons = [];
    userCouponsMap = {};
    return;
  }

  try {
    const resp = await fetch(`/api/users/${currentUser.id}/coupons`);

    if (!resp.ok) {
      console.error('Failed to load coupons:', resp.status);
      userCoupons = [];
      userCouponsMap = {};
      return;
    }

    const data = await resp.json();

    // просто сохраняем, сервер уже отдаёт is_applied / is_used
    userCoupons = Array.isArray(data) ? data : [];

    // пересобираем карту скидок из применённых купонов
    rebuildCouponsMap();
  } catch (err) {
    console.error('Coupons load error:', err);
    userCoupons = [];
    userCouponsMap = {};
  }
}

// текущий список (с фильтром или без)
function getCurrentList() {
  return filteredProducts ?? allProducts;
}

// ===== РЕНДЕР ОДНОЙ СТРАНИЦЫ ТОВАРОВ =====
function renderProductsPage() {
  const grid = document.getElementById('products-grid');
  const pagination = document.getElementById('pagination');
  if (!grid || !pagination) return;

  grid.innerHTML = '';

  const list = getCurrentList();
  const totalPages = Math.ceil(list.length / PAGE_SIZE) || 1;

  if (currentPage > totalPages) currentPage = totalPages;
  if (currentPage < 1) currentPage = 1;

  const startIndex = (currentPage - 1) * PAGE_SIZE;
  const pageItems = list.slice(startIndex, startIndex + PAGE_SIZE);

  if (pageItems.length === 0) {
    grid.innerHTML = '<p>No products found for this category.</p>';
    pagination.innerHTML = '';
    return;
  }

  pageItems.forEach((product) => {
    const cardEl = product.createCardElement();
    grid.appendChild(cardEl);
  });

  renderPaginationControls(totalPages);
}

// ===== РЕНДЕР КНОПОК ПАГИНАЦИИ =====
function renderPaginationControls(totalPages) {
  const pagination = document.getElementById('pagination');
  pagination.innerHTML = '';

  if (totalPages <= 1) return;

  // Prev
  const prevBtn = document.createElement('button');
  prevBtn.textContent = 'Prev';
  prevBtn.classList.add('page-btn');
  prevBtn.disabled = currentPage === 1;
  prevBtn.addEventListener('click', () => {
    if (currentPage > 1) {
      currentPage--;
      renderProductsPage();
    }
  });
  pagination.appendChild(prevBtn);

  // Номера страниц
  for (let i = 1; i <= totalPages; i++) {
    const btn = document.createElement('button');
    btn.textContent = i.toString();
    btn.classList.add('page-btn');
    if (i === currentPage) {
      btn.classList.add('page-btn--active');
    }
    btn.addEventListener('click', () => {
      currentPage = i;
      renderProductsPage();
    });
    pagination.appendChild(btn);
  }

  // Next
  const nextBtn = document.createElement('button');
  nextBtn.textContent = 'Next';
  nextBtn.classList.add('page-btn');
  nextBtn.disabled = currentPage === totalPages;
  nextBtn.addEventListener('click', () => {
    if (currentPage < totalPages) {
      currentPage++;
      renderProductsPage();
    }
  });
  pagination.appendChild(nextBtn);
}

// ===== ПРИМЕНЕНИЕ ФИЛЬТРА КАТЕГОРИИ =====
function applyCategoryFilter(categoryLabel) {
  const productsTitle = document.getElementById('products-title');

  currentCategoryLabel = categoryLabel || null;

  if (!categoryLabel) {
    filteredProducts = null;
    if (productsTitle) productsTitle.textContent = DEFAULT_PRODUCTS_TITLE;
  } else {
    filteredProducts = allProducts.filter((p) => p.category === categoryLabel);
    if (productsTitle) productsTitle.textContent = categoryLabel;
  }

  currentPage = 1;
  renderProductsPage();
}

// ===== ЗАГРУЗКА ВСЕХ ТОВАРОВ ИЗ API =====
async function loadProducts() {
  try {
    const response = await fetch('/api/products');
    if (!response.ok) {
      throw new Error(`HTTP error: ${response.status}`);
    }

    const data = await response.json();
    allProducts = data.map((raw) => new Product(raw));
    filteredProducts = null;
    currentCategoryLabel = null;
    currentPage = 1;

    renderProductsPage();
  } catch (err) {
    console.error('Failed to load products:', err);
    const grid = document.getElementById('products-grid');
    if (grid) {
      grid.innerHTML = '<p>Failed to load products.</p>';
    }
  }
}

// ===== ЗАГРУЗКА FEATURED =====
async function loadFeatured() {
  const grid = document.getElementById('featured-grid');
  if (!grid) return;

  try {
    const response = await fetch('/api/featured');
    if (!response.ok) {
      throw new Error(`HTTP error: ${response.status}`);
    }

    const data = await response.json();
    grid.innerHTML = '';

    data.forEach((raw) => {
      const product = new Product(raw);
      const cardEl = product.createCardElement(); // hover → overlay
      grid.appendChild(cardEl);
    });
  } catch (err) {
    console.error('Failed to load featured:', err);
    grid.innerHTML = '<p>Failed to load featured products.</p>';
  }
}

// ===== КАТЕГОРИИ + ЛОГО =====
function setupCategoriesOverlay() {
  const categoriesBtn = document.getElementById('nav-categories-btn');
  const categoriesOverlay = document.getElementById('categories-overlay');
  const logoLink = document.querySelector('.logo-link');

  if (categoriesBtn && categoriesOverlay) {
    categoriesBtn.addEventListener('mouseenter', () => {
      categoriesOverlay.classList.add('categories-overlay--visible');
    });

    categoriesOverlay.addEventListener('mouseleave', () => {
      categoriesOverlay.classList.remove('categories-overlay--visible');
    });

    // клик по конкретной категории
    const categoryItems = categoriesOverlay.querySelectorAll('.category-item');
    categoryItems.forEach((item) => {
      item.addEventListener('click', () => {
        const label = item.textContent.trim();
        applyCategoryFilter(label);
        categoriesOverlay.classList.remove('categories-overlay--visible');
      });
    });
  }

  // клик по логотипу — сброс фильтра к Top rated products
  if (logoLink) {
    logoLink.addEventListener('click', (e) => {
      const path = window.location.pathname;
      const isMainPage =
        path === '/' || path === '/index.html';

      if (isMainPage) {
        // На главной — сбрасываем фильтр и не перезагружаем страницу
        e.preventDefault();
        applyCategoryFilter(null);
      }
      // На других страницах ничего не делаем:
      // ссылка сама перейдёт по href (например, href="/")
    });
  }

  // закрытие overlay при выходе курсора за пределы меню
  const overlayInner = document.getElementById('product-overlay-inner');
  if (overlayInner) {
    overlayInner.addEventListener('mouseleave', () => {
      hideProductOverlay();
    });
  }
}

function setupSupportNav() {
  const btn = document.getElementById('nav-support-btn');
  if (!btn) return;

  btn.addEventListener('click', (e) => {
    e.preventDefault();
    window.location.href = '/src/support.html';
  });
}

function buildOverlayFeatures(product) {
  const features = [];
  const data = product.characteristics || {};

  for (const key in data) {
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      features.push(`${key}: ${data[key]}`);
    }
  }

  return features;
}

function buyNowProduct(product, finalPrice) {
  const checkoutItems = [
    {
      productId: product.id,
      name: product.name,
      quantity: 1,
      unitPrice: finalPrice,
      imageUrl: product.imageUrl
    }
  ];

  // сохраняем ОТДЕЛЬНО от обычной корзины
  localStorage.setItem('checkoutItems', JSON.stringify(checkoutItems));

  // и сразу идём на страницу оформления заказа
  window.location.href = '/src/checkout.html';
}

function showProductOverlay(product, cardEl) {
  const overlay = document.getElementById('product-overlay');
  const overlayInner = document.getElementById('product-overlay-inner');
  const overlayImg = document.getElementById('overlay-image');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayDesc = document.getElementById('overlay-description');
  const overlayFeatures = document.getElementById('overlay-features');
  const oldPriceEl = document.getElementById('overlay-old-price');
  const newPriceEl = document.getElementById('overlay-new-price');
  const currentPriceEl = document.getElementById('overlay-current-price');
  const overlayStatus = document.getElementById('overlay-status');
  const addToCartBtn = document.getElementById('overlay-add-to-cart');
  const buyNowBtn = document.getElementById('overlay-buy-now');

  if (
    !overlay ||
    !overlayInner ||
    !overlayImg ||
    !overlayTitle ||
    !overlayFeatures
  ) {
    return;
  }

  overlayImg.src = product.imageUrl;
  overlayImg.alt = product.name;
  overlayTitle.textContent = product.name;

  if (product.description && product.description.trim() !== '') {
    overlayDesc.textContent = product.description;
  } else {
    overlayDesc.textContent = `Short description for ${product.name} in category ${product.category}.`;
  }

  // характеристики
  overlayFeatures.innerHTML = '';
  const features = buildOverlayFeatures(product);
  features.forEach((text) => {
    const li = document.createElement('li');
    li.textContent = text;
    overlayFeatures.appendChild(li);
  });

  // очистка цен и статуса
  oldPriceEl.textContent = '';
  newPriceEl.textContent = '';
  currentPriceEl.textContent = '';
  if (overlayStatus) overlayStatus.textContent = '';

  // ===== ЦЕНЫ С УЧЁТОМ КУПОНА =====
  const basePrice = product.hasDiscount ? product.discountPrice : product.price;

  let couponPercent = 0;

  if (sessionCouponsMap[product.id]) {
    couponPercent = sessionCouponsMap[product.id];
  } else if (userCouponsMap[product.id]) {
    couponPercent = userCouponsMap[product.id];
  }

  const hasCoupon = couponPercent > 0;
  const finalPrice = hasCoupon
    ? basePrice * (1 - couponPercent / 100)
    : basePrice;

  console.log('Overlay price debug:', {
    productId: product.id,
    productName: product.name,
    basePrice,
    couponPercent,
    hasCoupon,
    finalPrice
  });

  if (product.hasDiscount) {
    oldPriceEl.textContent = `${product.price.toFixed(2)}$`;
    newPriceEl.textContent = `${product.discountPrice.toFixed(2)}$`;

    if (hasCoupon) {
      currentPriceEl.textContent =
        `${finalPrice.toFixed(2)}$ (with coupon -${couponPercent}%)`;
    } else {
      currentPriceEl.textContent = '';
    }
  } else {
    if (hasCoupon) {
      oldPriceEl.textContent = `${product.price.toFixed(2)}$`;
      currentPriceEl.textContent =
        `${finalPrice.toFixed(2)}$ (with coupon -${couponPercent}%)`;
    } else {
      currentPriceEl.textContent = `${product.price.toFixed(2)}$`;
    }
  }

  // === КНОПКИ КУПИТЬ / ДОБАВИТЬ В КОРЗИНУ ===
  if (addToCartBtn) {
    addToCartBtn.onclick = () => {
      addProductToCart(product, finalPrice);

      if (overlayStatus) {
        overlayStatus.textContent = 'Product was added to the cart.';
        setTimeout(() => {
          if (overlayStatus.textContent === 'Product was added to the cart.') {
            overlayStatus.textContent = '';
          }
        }, 2000);
      }
    };
  }

  if (buyNowBtn) {
    buyNowBtn.onclick = () => {
      // !!! больше не трогаем обычную корзину, работаем через отдельный ключ
      if (overlayStatus) {
        overlayStatus.textContent = 'Redirecting to checkout...';
      }

      // формируем "быстрый" заказ только из этого товара
      buyNowProduct(product, finalPrice);
    };
  }

  // === позиционируем меню относительно карточки ===
  if (cardEl) {
    overlayInner.style.transform = 'none';

    const cardRect = cardEl.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    const overlayWidth = overlayInner.offsetWidth;
    const overlayHeight = overlayInner.offsetHeight;

    const cardCenterX = cardRect.left + cardRect.width / 2;
    const cardCenterY = cardRect.top + cardRect.height / 2;

    let left;
    const margin = 20;

    if (cardCenterX < viewportWidth / 2) {
      left = Math.max(margin, cardRect.left);
    } else {
      left = Math.min(
        cardRect.right - overlayWidth,
        viewportWidth - overlayWidth - margin
      );
    }

    let top = cardCenterY - overlayHeight / 2;
    const minTop = 40;
    const maxTop = viewportHeight - overlayHeight - margin;
    if (top < minTop) top = minTop;
    if (top > maxTop) top = maxTop;

    overlayInner.style.left = `${left}px`;
    overlayInner.style.top = `${top}px`;
  }

  overlay.classList.add('product-overlay--visible');
  document.querySelector('.site-frame')?.classList.add('blurred');
}


function hideProductOverlay() {
  const overlay = document.getElementById('product-overlay');
  if (!overlay) return;

  overlay.classList.remove('product-overlay--visible');
  document.querySelector('.site-frame')?.classList.remove('blurred');
}

// ===== ПОИСК =====
function setupSearchFilter() {
  const input = document.getElementById('search-input');
  if (!input) return;

  input.addEventListener('input', () => {
    const query = input.value.trim().toLowerCase();

    if (query === '') {
      filteredProducts = null;
      currentCategoryLabel = null;

      const productsTitle = document.getElementById('products-title');
      productsTitle.textContent = DEFAULT_PRODUCTS_TITLE;

      currentPage = 1;
      renderProductsPage();
      return;
    }

    filteredProducts = allProducts.filter((p) =>
      p.name.toLowerCase().includes(query)
    );

    const productsTitle = document.getElementById('products-title');
    productsTitle.textContent = 'Search results';

    currentPage = 1;
    renderProductsPage();
  });
}

function positionProfilePanel(profileBtn, panel) {
  const header = document.querySelector('.site-header');
  if (!header || !profileBtn || !panel) return;

  const btnRect = profileBtn.getBoundingClientRect();
  const headerRect = header.getBoundingClientRect();

  // сначала сбрасываем, чтобы не накапливать старые значения
  panel.style.left = '0px';
  panel.style.top = '0px';

  const panelRect = panel.getBoundingClientRect();

  // отступы
  const offsetY = 4; // чуть ниже кнопки
  const offsetX = 0; // можно подогнать, если нужно

  const top = btnRect.bottom - headerRect.top + offsetY;
  const left = btnRect.right - headerRect.left - panelRect.width + offsetX;

  panel.style.top = `${top}px`;
  panel.style.left = `${left}px`;
}

// ===== ПРОФИЛЬ / АВТОРИЗАЦИЯ =====
function setupProfilePanel() {
  const profileBtn = document.querySelector('.profile-btn');
  const panel = document.getElementById('profile-panel');

  const mainView = document.getElementById('profile-main-view');
  const formView = document.getElementById('profile-form-view');
  const couponsView = document.getElementById('profile-coupons-view');

  const profileSettingsBtn = document.getElementById('profile-settings-btn');
  const profileSettingsView = document.getElementById('profile-settings-view');
  const profileSettingsBackBtn = document.getElementById('profile-settings-back-btn');
  const changeLoginForm = document.getElementById('profile-change-login-form');

  const settingsCurrentLoginInput = document.getElementById('settings-current-login');
  const settingsNewLoginInput = document.getElementById('settings-new-login');
  const settingsPasswordInput = document.getElementById('settings-password');

  const settingsErrorEl = document.getElementById('settings-error');
  const settingsSuccessEl = document.getElementById('settings-success');

  const loginBtn = document.getElementById('profile-login-btn');
  const signupBtn = document.getElementById('profile-signup-btn');
  const logoutBtn = document.getElementById('profile-logout-btn');
  const backBtn = document.getElementById('profile-form-back-btn');

  const couponsBtn = document.getElementById('profile-coupons-btn');
  const couponsBackBtn = document.getElementById('profile-coupons-back-btn');

  const cartBtn = document.getElementById('profile-cart-btn');

  const ordersBtn = document.getElementById('profile-orders-btn');

  const authForm = document.getElementById('profile-auth-form');
  const moderatorBtn = document.getElementById('profile-moderator-btn');

  if (!profileBtn || !panel) return;

  updateProfileHeader();

  // ОТКРЫТИЕ ПАНЕЛИ
  profileBtn.addEventListener('click', (e) => {
    e.stopPropagation();

    const willShow = !panel.classList.contains('profile-panel--visible');

    if (willShow) {
      panel.classList.add('profile-panel--visible');
      switchToProfileMainView();
      document.body.classList.add('profile-open');

      requestAnimationFrame(() => {
        positionProfilePanel(profileBtn, panel);
      });
    } else {
      panel.classList.remove('profile-panel--visible');
      document.body.classList.remove('profile-open');
    }
  });

  // КЛИК ВНЕ ПАНЕЛИ
  document.addEventListener('click', (e) => {
    if (!panel.contains(e.target) && !profileBtn.contains(e.target)) {
      panel.classList.remove('profile-panel--visible');
      document.body.classList.remove('profile-open');
    }
  });

  // Log in
  loginBtn?.addEventListener('click', () => {
    switchToProfileForm('login');
  });

  // Sign up
  signupBtn?.addEventListener('click', () => {
    switchToProfileForm('signup');
  });

  // Log out
  logoutBtn?.addEventListener('click', () => {
    currentUser = null;
    saveCurrentUser();
    userCoupons = [];
    userCouponsMap = {};
    updateProfileHeader();
    panel.classList.remove('profile-panel--visible');
    document.body.classList.remove('profile-open');

    // Новое
    window.location.href = '/';
  });

  // Back из формы логина/регистрации
  backBtn?.addEventListener('click', () => {
    switchToProfileMainView();
  });

  if (cartBtn) {
    cartBtn.addEventListener('click', () => {
      window.location.href = '/src/cart.html';
    });
  }

  if (ordersBtn) {
    ordersBtn.addEventListener('click', () => {
      window.location.href = '/src/orders.html';
    });
  }

  // Кнопка купонов — открываем экран купонов
  if (couponsBtn) {
    couponsBtn.addEventListener('click', () => {
      if (!currentUser || !currentUser.id) {
        alert('Coupons are available only for logged-in users.');
        return;
      }
      switchToCouponsView();
    });
  }

  // Кнопка Back на экране купонов
  if (couponsBackBtn) {
    couponsBackBtn.addEventListener('click', () => {
      switchToProfileMainView();
    });
  }

  if (profileSettingsBtn && profileSettingsView && mainView) {
    profileSettingsBtn.addEventListener('click', () => {
      // показываем окно настроек, прячем главное меню
      mainView.style.display = 'none';
      if (couponsView) couponsView.style.display = 'none';
      if (formView) formView.style.display = 'none';
      profileSettingsView.style.display = 'flex';

      // заполняем текущее значение логина для удобства
      if (currentUser && currentUser.username && settingsCurrentLoginInput) {
        settingsCurrentLoginInput.value = currentUser.username;
      }

      if (settingsNewLoginInput) settingsNewLoginInput.value = '';
      if (settingsPasswordInput) settingsPasswordInput.value = '';
      if (settingsErrorEl) settingsErrorEl.textContent = '';
      if (settingsSuccessEl) settingsSuccessEl.textContent = '';
    });
  }

  if (profileSettingsBackBtn) {
    profileSettingsBackBtn.addEventListener('click', () => {
      if (profileSettingsView) profileSettingsView.style.display = 'none';
      if (couponsView) couponsView.style.display = 'none';
      if (formView) formView.style.display = 'none';

      if (mainView) mainView.style.display = 'flex';
    });
  }

  if (changeLoginForm) {
    changeLoginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (settingsErrorEl) settingsErrorEl.textContent = '';
      if (settingsSuccessEl) settingsSuccessEl.textContent = '';

      if (!currentUser || !currentUser.id) {
        if (settingsErrorEl) settingsErrorEl.textContent =
          'You must be logged in to change login.';
        return;
      }

      const currentLogin = settingsCurrentLoginInput.value.trim();
      const newLogin = settingsNewLoginInput.value.trim();
      const password = settingsPasswordInput.value.trim();

      if (!currentLogin || !newLogin || !password) {
        if (settingsErrorEl) settingsErrorEl.textContent = 'Please fill all fields.';
        return;
      }

      // Локальная проверка: текущий логин должен совпадать с тем, что знаем
      if (currentUser.username && currentUser.username !== currentLogin) {
        if (settingsErrorEl) settingsErrorEl.textContent =
          'Current login does not match your account.';
        return;
      }

      try {
        const resp = await fetch('/api/auth/change-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            user_id: currentUser.id,
            current_username: currentLogin,
            new_username: newLogin,
            password
          })
        });

        const data = await resp.json().catch(() => ({}));

        if (!resp.ok) {
          throw new Error(data.error || 'Failed to change login.');
        }

        // Успех: обновляем currentUser и localStorage
        if (data.user && data.user.username) {
          currentUser.username = data.user.username;
          localStorage.setItem('currentUser', JSON.stringify(currentUser));

          // если у тебя есть отдельная функция обновления UI, лучше её вызвать
          // например: updateProfilePanelUser(currentUser);
          const profileLoginNameEls = document.querySelectorAll('#profile-login-name');
          profileLoginNameEls.forEach((el) => {
            el.textContent = currentUser.username;
          });
        }

        if (settingsSuccessEl) {
          settingsSuccessEl.textContent = 'Login changed successfully.';
        }

        // очищаем пароль
        settingsPasswordInput.value = '';

      } catch (err) {
        console.error('Change login error:', err);
        if (settingsErrorEl) {
          settingsErrorEl.textContent = err.message || 'Failed to change login.';
        }
      }
    });
  }

  // Moderator panel (только для admin)
  if (moderatorBtn) {
    moderatorBtn.addEventListener('click', () => {
      panel.classList.remove('profile-panel--visible');
      document.body.classList.remove('profile-open');
      window.location.href = '/src/admin.html';
    });
  }

  // ОТПРАВКА ФОРМЫ ЛОГИН/РЕГИСТРАЦИЯ
  authForm?.addEventListener('submit', async (e) => {
    e.preventDefault();

    const usernameInput = document.getElementById('auth-username');
    const passwordInput = document.getElementById('auth-password');
    const passwordRepeatInput = document.getElementById('auth-password-repeat');
    const errorEl = document.getElementById('profile-form-error');

    const username = usernameInput.value.trim();
    const password = passwordInput.value;
    const passwordRepeat = passwordRepeatInput.value;

    errorEl.textContent = '';

    if (!USERNAME_REGEX.test(username)) {
      errorEl.textContent =
        'Username: only English letters, digits, dot and underscore allowed.';
      return;
    }

    if (password.length < 6) {
      errorEl.textContent = 'Password must be at least 6 characters.';
      return;
    }

    if (profileFormMode === 'signup' && password !== passwordRepeat) {
      errorEl.textContent = 'Passwords do not match.';
      return;
    }

    try {
      const url =
        profileFormMode === 'login' ? '/api/auth/login' : '/api/auth/register';

      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ username, password })
      });

      const data = await resp.json();

      if (!resp.ok) {
        errorEl.textContent = data.error || 'Request failed.';
        return;
      }

      if (profileFormMode === 'login') {
        currentUser = data.user;
      } else {
        currentUser = {
          id: null,
          username,
          role: 'user',
          is_blocked: false
        };
      }

      saveCurrentUser();
      await loadCouponsForCurrentUser();

      switchToProfileMainView();
      panel.classList.add('profile-panel--visible');
      document.body.classList.add('profile-open');

      requestAnimationFrame(() => {
        positionProfilePanel(profileBtn, panel);
      });
    } catch (err) {
      console.error('Auth error:', err);
      errorEl.textContent = 'Network or server error.';
    }
  });
}

// обновляет имя и кнопки в нижней части панели
function updateProfileHeader()
{
  const nameEl = document.getElementById('profile-login-name');
  const loginBtn = document.getElementById('profile-login-btn');
  const signupBtn = document.getElementById('profile-signup-btn');
  const logoutBtn = document.getElementById('profile-logout-btn');
  const moderatorBtn = document.getElementById('profile-moderator-btn');
  const couponsBackBtn = document.getElementById('profile-coupons-back-btn');

  if (!nameEl || !loginBtn || !signupBtn || !logoutBtn) return;

  if (currentUser)
  {
    nameEl.textContent = currentUser.username;
    loginBtn.style.display = 'none';
    signupBtn.style.display = 'none';
    logoutBtn.style.display = 'block';

    if (couponsBackBtn) {
      couponsBackBtn.addEventListener('click', () => {
        switchToProfileMainView();
      });
    }

    if (moderatorBtn) {
      moderatorBtn.style.display =
        currentUser.role === 'admin' ? 'block' : 'none';
    }
  } else {
    nameEl.textContent = 'Guest';
    loginBtn.style.display = 'block';
    signupBtn.style.display = 'block';
    logoutBtn.style.display = 'none';

    if (moderatorBtn) {
      moderatorBtn.style.display = 'none';
    }
  }
}

function switchToCouponsView() {
  const mainView = document.getElementById('profile-main-view');
  const formView = document.getElementById('profile-form-view');
  const couponsView = document.getElementById('profile-coupons-view');

  if (!couponsView || !mainView || !formView) return;

  mainView.style.display = 'none';
  formView.style.display = 'none';
  couponsView.style.display = 'flex';

  renderCouponsInProfilePanel();
}

async function renderCouponsInProfilePanel() {
  const listEl = document.getElementById('profile-coupons-list');
  if (!listEl) return;

  if (!currentUser || !currentUser.id) {
    listEl.innerHTML = '<p>You must be logged in to see coupons.</p>';
    return;
  }

  // Обновим список купонов с сервера
  await loadCouponsForCurrentUser();

  if (!userCoupons.length) {
    listEl.innerHTML = '<p>You have no coupons yet.</p>';
    return;
  }

  listEl.innerHTML = '';

  userCoupons.forEach((c) => {
    // Если купон окончательно использован — можно его не показывать
    if (c.is_used) return;

    const row = document.createElement('div');
    row.classList.add('profile-coupon-row');

    const title = document.createElement('div');
    title.classList.add('profile-coupon-row-header');
    title.textContent = `${c.product_name} - -${c.discount_percent}%`;

    const meta = document.createElement('div');
    meta.classList.add('profile-coupon-row-meta');
    const appliedText = c.is_applied ? 'Active for next order' : 'Not used yet';
    const expiresText = c.expires_at ? `, expires: ${c.expires_at}` : '';
    meta.textContent = appliedText + expiresText;

    const actions = document.createElement('div');
    actions.classList.add('profile-coupon-row-actions');

    const useBtn = document.createElement('button');
    useBtn.classList.add('profile-coupon-use-btn');

    if (c.is_applied) {
      useBtn.textContent = 'Activated';
      useBtn.disabled = true;
    } else {
      useBtn.textContent = 'Use';
      useBtn.addEventListener('click', () => {
        handleUseCoupon(c);
      });
    }

    actions.appendChild(useBtn);
    row.appendChild(title);
    row.appendChild(meta);
    row.appendChild(actions);

    listEl.appendChild(row);
  });

  if (!listEl.innerHTML.trim()) {
    listEl.innerHTML = '<p>You have no coupons available.</p>';
  }
}

async function handleUseCoupon(coupon) {
  if (!currentUser || !currentUser.id) {
    alert('You must be logged in.');
    return;
  }

  if (!confirm('Use this coupon for your next order?')) {
    return;
  }

  try {
    const resp = await fetch(`/api/coupons/${coupon.id}/apply`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_applied: true })
    });

    const data = await resp.json();

    if (!resp.ok) {
      alert(data.error || 'Failed to apply coupon.');
      return;
    }

    // ✨ ВАЖНО: помечаем скидку в этой сессии для overlay
    sessionCouponsMap[coupon.product_id] =
      Number(coupon.discount_percent) || 0;

    // перезагружаем список купонов и карту скидок
    await loadCouponsForCurrentUser();
    rebuildCouponsMap();
    renderCouponsInProfilePanel();

    alert(
      'Coupon activated. Discount will be applied to this product before checkout.'
    );
  } catch (err) {
    console.error('Use coupon error:', err);
    alert('Network or server error.');
  }
}

// переключиться обратно на главное меню панели
function switchToProfileMainView() {
  const mainView = document.getElementById('profile-main-view');
  const formView = document.getElementById('profile-form-view');
  const couponsView = document.getElementById('profile-coupons-view');
  const errorEl = document.getElementById('profile-form-error');

  if (!mainView || !formView || !couponsView || !errorEl) return;

  mainView.style.display = 'flex';
  formView.style.display = 'none';
  couponsView.style.display = 'none';
  errorEl.textContent = '';

  updateProfileHeader();
}

// переключение на форму логина или регистрации
function switchToProfileForm(mode) {
  profileFormMode = mode;

  const mainView = document.getElementById('profile-main-view');
  const formView = document.getElementById('profile-form-view');
  const couponsView = document.getElementById('profile-coupons-view');
  const titleEl = document.getElementById('profile-form-title');
  const repeatWrapper = document.getElementById('auth-password-repeat-wrapper');
  const submitBtn = document.getElementById('profile-form-submit-btn');
  const errorEl = document.getElementById('profile-form-error');

  if (!mainView || !formView || !couponsView) return;

  mainView.style.display = 'none';
  formView.style.display = 'flex';
  couponsView.style.display = 'none';

  document.getElementById('auth-username').value = '';
  document.getElementById('auth-password').value = '';
  document.getElementById('auth-password-repeat').value = '';
  errorEl.textContent = '';

  if (mode === 'login') {
    titleEl.textContent = 'Log in';
    repeatWrapper.style.display = 'none';
    submitBtn.textContent = 'Log in';
  } else {
    titleEl.textContent = 'Sign up';
    repeatWrapper.style.display = 'block';
    submitBtn.textContent = 'Sign up';
  }
}



// ===== СТАРТ =====
document.addEventListener('DOMContentLoaded', () => {
  const stored = loadCurrentUserFromStorage();
  if (stored) {
    currentUser = stored;
  }

  // купоны грузим асинхронно, чтобы не блокировать остальное
  loadCouponsForCurrentUser();

  setupCategoriesOverlay();
  loadFeatured();
  loadProducts();
  setupSearchFilter();
  setupProfilePanel();
  setupSupportNav();
});
