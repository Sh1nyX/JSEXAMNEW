// src/orders.js

// простой helper – читаем currentUser из localStorage,
// чтобы знать user_id для /api/orders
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

// ------------- API -------------

async function fetchOrdersFromServer() {
  if (!currentUser || !currentUser.id) {
    return [];
  }

  const resp = await fetch(`/api/orders?user_id=${currentUser.id}`);
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  return await resp.json();
}

async function cancelOrderOnServer(orderId) {
  const resp = await fetch(`/api/orders/${orderId}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  });

  const data = await resp.json().catch(() => ({}));

  if (!resp.ok) {
    throw new Error(data.error || 'Failed to cancel order');
  }

  return data;
}

// ------------- RENDER -------------

const ordersListEl = document.getElementById('orders-list');
const emptyMessageEl = document.getElementById('orders-empty-message');
const dateFilterInput = document.getElementById('orders-date-filter');
const clearFilterBtn = document.getElementById('orders-clear-filter-btn');

let allOrders = []; // то, что пришло с сервера
let filteredOrders = []; // после фильтра по дате

function formatDateHeader(date) {
  // date: объект Date
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

function getDateKey(isoString) {
  // группируем по дате YYYY-MM-DD
  const d = new Date(isoString);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function renderOrders() {
  const orders = filteredOrders;

  if (!ordersListEl || !emptyMessageEl) return;

  ordersListEl.innerHTML = '';

  if (!orders.length) {
    emptyMessageEl.style.display = 'block';
    return;
  }

  emptyMessageEl.style.display = 'none';

  // группируем по дате
  const groups = {};
  for (const order of orders) {
    const key = getDateKey(order.createdAt);
    if (!groups[key]) groups[key] = [];
    groups[key].push(order);
  }

  // сортируем по дате (сначала свежие)
  const sortedKeys = Object.keys(groups).sort((a, b) =>
    a < b ? 1 : -1
  );

  for (const key of sortedKeys) {
    const dateObj = new Date(key);
    const headerText = formatDateHeader(dateObj);

    const header = document.createElement('div');
    header.className = 'orders-date-header';
    header.textContent = headerText;
    ordersListEl.appendChild(header);

    groups[key].forEach((order) => {
      const card = createOrderCard(order);
      ordersListEl.appendChild(card);
    });
  }
}

function createOrderCard(order) {
  const card = document.createElement('div');
  card.className = 'order-card';

  const left = document.createElement('div');
  left.className = 'order-card-left';

  const imgWrapper = document.createElement('div');
  imgWrapper.className = 'order-card-image-wrapper';

  const firstItem = order.items[0];
  const img = document.createElement('img');
  img.className = 'order-card-image';
  img.src = firstItem?.imageUrl || '/src/images/placeholder.svg';
  img.alt = firstItem?.productName || 'Order item';
  imgWrapper.appendChild(img);

  left.appendChild(imgWrapper);

  const info = document.createElement('div');
  info.className = 'order-card-info';

  const title = document.createElement('div');
  title.className = 'order-card-title';
  title.textContent =
    firstItem?.productName || `Order #${order.orderUid}`;
  info.appendChild(title);

  const qtySpan = document.createElement('div');
  const totalQty = order.items.reduce((sum, it) => sum + it.quantity, 0);
  qtySpan.className = 'order-card-qty';
  qtySpan.textContent = `x${totalQty}`;
  info.appendChild(qtySpan);

  const priceSpan = document.createElement('div');
  priceSpan.className = 'order-card-total';
  priceSpan.textContent = `${order.total.toFixed(2)}$`;
  info.appendChild(priceSpan);

  left.appendChild(info);

  // правая колонка: статус, время, кнопки
  const right = document.createElement('div');
  right.className = 'order-card-right';

  const statusLine = document.createElement('div');
  statusLine.className = 'order-card-status';
  statusLine.textContent = order.statusLabel;
  right.appendChild(statusLine);

  if (order.errorReason) {
    const errorLine = document.createElement('div');
    errorLine.className = 'order-card-error';
    errorLine.textContent = order.errorReason;
    right.appendChild(errorLine);
  }

  const timeLine = document.createElement('div');
  timeLine.className = 'order-card-time';

  if (order.isFinal) {
    const finalTime = order.finalStatusAt
      ? new Date(order.finalStatusAt)
      : new Date(order.createdAt);

    const hh = String(finalTime.getHours()).padStart(2, '0');
    const mm = String(finalTime.getMinutes()).padStart(2, '0');

    if (order.status === 'delivered') {
      timeLine.textContent = `Finished at: ${hh}:${mm}`;
    } else {
      timeLine.textContent = `Finished at: ${hh}:${mm}`;
    }
  } else {
    const created = new Date(order.createdAt);
    const hh = String(created.getHours()).padStart(2, '0');
    const mm = String(created.getMinutes()).padStart(2, '0');
    timeLine.textContent = `Created at: ${hh}:${mm}`;
  }

  right.appendChild(timeLine);

  // Блок кнопки отмены / подтверждения
  if (!order.isFinal) {
    const actionsWrapper = document.createElement('div');
    actionsWrapper.className = 'order-card-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'order-cancel-btn';
    cancelBtn.textContent = 'Cancel order';

    const confirmWrapper = document.createElement('div');
    confirmWrapper.className = 'order-cancel-confirm hidden';

    const confirmText = document.createElement('span');
    confirmText.textContent = 'Cancel this order?';
    confirmWrapper.appendChild(confirmText);

    const yesBtn = document.createElement('button');
    yesBtn.className = 'order-cancel-yes';
    yesBtn.textContent = 'Yes';

    const noBtn = document.createElement('button');
    noBtn.className = 'order-cancel-no';
    noBtn.textContent = 'No';

    confirmWrapper.appendChild(yesBtn);
    confirmWrapper.appendChild(noBtn);

    actionsWrapper.appendChild(cancelBtn);
    actionsWrapper.appendChild(confirmWrapper);
    right.appendChild(actionsWrapper);

    // логика кнопок
    cancelBtn.addEventListener('click', () => {
      cancelBtn.classList.add('hidden');
      confirmWrapper.classList.remove('hidden');
    });

    noBtn.addEventListener('click', () => {
      confirmWrapper.classList.add('hidden');
      cancelBtn.classList.remove('hidden');
    });

    yesBtn.addEventListener('click', async () => {
      yesBtn.disabled = true;
      noBtn.disabled = true;
      confirmText.textContent = 'Cancelling...';

      try {
        await cancelOrderOnServer(order.id);
        await reloadOrders(); // перерисуем список
      } catch (err) {
        alert(err.message || 'Network or server error.');
      } finally {
        yesBtn.disabled = false;
        noBtn.disabled = false;
      }
    });
  }

  card.appendChild(left);
  card.appendChild(right);

  // подсветка цвета в зависимости от статуса
  card.classList.toggle('order-card--delivered', order.status === 'delivered');
  card.classList.toggle(
    'order-card--error',
    order.status.startsWith('error_')
  );
  card.classList.toggle(
    'order-card--cancelled',
    order.status === 'cancelled'
  );

  return card;
}

// ------------- FILTER -------------

function applyDateFilter() {
  if (!dateFilterInput || !dateFilterInput.value) {
    filteredOrders = [...allOrders];
    renderOrders();
    return;
  }

  const selected = dateFilterInput.value; // 'YYYY-MM-DD'
  filteredOrders = allOrders.filter((o) => getDateKey(o.createdAt) === selected);
  renderOrders();
}

// ------------- MAIN -------------

async function reloadOrders() {
  try {
    const orders = await fetchOrdersFromServer();
    allOrders = orders;
    filteredOrders = [...allOrders];
    applyDateFilter();
  } catch (err) {
    console.error('Failed to load orders:', err);
    if (emptyMessageEl) {
      emptyMessageEl.textContent = `Failed to load orders (${err.message})`;
      emptyMessageEl.style.display = 'block';
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  if (!currentUser || !currentUser.id) {
    if (emptyMessageEl) {
      emptyMessageEl.textContent = 'You must be logged in to see orders.';
      emptyMessageEl.style.display = 'block';
    }
    return;
  }

  if (dateFilterInput) {
    dateFilterInput.addEventListener('change', applyDateFilter);
  }
  if (clearFilterBtn) {
    clearFilterBtn.addEventListener('click', () => {
      if (dateFilterInput) dateFilterInput.value = '';
      filteredOrders = [...allOrders];
      renderOrders();
    });
  }

  const ordersLogo = document.getElementById('orders-logo-link');
  if (ordersLogo) {
    ordersLogo.addEventListener('click', (e) => {
      e.preventDefault();              // игнорируем поведение <a>
      window.location.href = '/';      // явный переход на главную
    });
  }

  reloadOrders();

  // автообновление списка каждые 5 секунд,
  // чтобы видеть, как меняется статус
  setInterval(reloadOrders, 5000);
});
