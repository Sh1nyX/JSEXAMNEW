import dotenv from 'dotenv';
dotenv.config();
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcrypt';
import pool from './db.js';
import nodemailer from 'nodemailer';
import { sendSms } from './sms.js';


// ====== ESM пути ======
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

console.log('[server] server.js loaded');

const app = express();
const PORT = 3000;

const mailTransporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: 'g8046636@gmail.com',
    pass: 'dzjtvgophtlbmghv'   // без пробелов!
  },
  tls: {
    // важное: отключаем проверку сертификата,
    // чтобы обойти self-signed certificate в локальной среде
    rejectUnauthorized: false
  }
});

// чтобы парсить JSON из body
app.use(express.json());

// раздаём фронтенд (index.html и т.д. из корня проекта)
app.use(express.static(path.join(__dirname, '..')));

// ====== Валидация логина ======
const USERNAME_REGEX = /^[A-Za-z0-9._]+$/;

// ====== Тестовый маршрут, чтобы проверить, жив ли сервер ======
app.get('/api/ping', (req, res) => {
  res.json({ ok: true, message: 'pong' });
});

// =======================
//   API: ТОВАРЫ
// =======================

app.get('/api/products', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT
        p.id,
        p.name,
        p.category,
        p.price,
        p.discount_price,
        COALESCE(i.image_url, 'src/images/placeholder.svg') AS image_url,
        d.description,
        d.characteristics
      FROM products p
             LEFT JOIN product_images i
                       ON p.id = i.product_id AND i.sort_order = 1
             LEFT JOIN product_details d
                       ON d.product_id = p.id
    `);

    res.json(rows);
  } catch (err) {
    console.error('DB error (/api/products):', err);
    res.status(500).json({ error: 'Database error' });
  }
});

app.get('/api/featured', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT
        p.id,
        p.name,
        p.category,
        p.price,
        p.discount_price,
        COALESCE(i.image_url, 'src/images/placeholder.svg') AS image_url,
        (p.price - p.discount_price) AS discount_value,
        d.description,
        d.characteristics
      FROM products p
             LEFT JOIN product_images i
                       ON p.id = i.product_id AND i.sort_order = 1
             LEFT JOIN product_details d
                       ON d.product_id = p.id
      WHERE p.discount_price > 0
      ORDER BY discount_value DESC
        LIMIT 4;
    `);

    res.json(rows);
  } catch (err) {
    console.error('DB error (/api/featured):', err);
    res.status(500).json({ error: 'Database error' });
  }
});

app.get('/api/admin/products', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT
        p.id,
        p.name,
        p.category,
        p.price,
        p.discount_price,
        COALESCE(i.image_url, 'src/images/placeholder.svg') AS image_url,
        d.description,
        d.characteristics
      FROM products p
      LEFT JOIN product_images i
        ON p.id = i.product_id AND i.sort_order = 1
      LEFT JOIN product_details d
        ON d.product_id = p.id
      ORDER BY p.id ASC
    `);

    res.json(rows);
  } catch (err) {
    console.error('Admin products list error:', err);
    res.status(500).json({ error: 'Database error (admin products).' });
  }
});

// Добавить новый товар
app.post('/api/admin/products', async (req, res) => {
  try {
    const {
      name,
      category,
      price,
      discount_price,
      description,
      characteristics,
      image_url
    } = req.body;

    if (!name || !category || price == null) {
      return res.status(400).json({ error: 'Name, category and price are required.' });
    }

    // вставляем в products
    const [result] = await pool.query(
      `INSERT INTO products (name, category, price, discount_price)
       VALUES (?, ?, ?, ?)`,
      [
        name,
        category,
        Number(price),
        discount_price != null ? Number(discount_price) : 0
      ]
    );

    const newProductId = result.insertId;

    // product_details
    await pool.query(
      `INSERT INTO product_details (product_id, category, description, characteristics)
       VALUES (?, ?, ?, ?)`,
      [
        newProductId,
        category,
        description || '',
        characteristics ? JSON.stringify(characteristics) : JSON.stringify({})
      ]
    );

    // product_images (если указали картинку)
    if (image_url) {
      await pool.query(
        `INSERT INTO product_images (product_id, image_url, sort_order)
         VALUES (?, ?, 1)`,
        [newProductId, image_url]
      );
    }

    res.status(201).json({
      message: 'Product created.',
      id: newProductId
    });
  } catch (err) {
    console.error('Admin add product error:', err);
    res.status(500).json({ error: 'Database error (add product).' });
  }
});

app.put('/api/admin/products/:id', async (req, res) => {
  try {
    const productId = Number(req.params.id);
    if (!productId) {
      return res.status(400).json({ error: 'Invalid product id.' });
    }

    const {
      name,
      category,
      price,
      discount_price,
      description,
      characteristics,
      image_url
    } = req.body;

    if (!name || !category || price == null) {
      return res
        .status(400)
        .json({ error: 'Name, category and price are required.' });
    }

    // обновляем основную таблицу
    await pool.query(
      `UPDATE products
       SET name = ?, category = ?, price = ?, discount_price = ?
       WHERE id = ?`,
      [
        name,
        category,
        Number(price),
        discount_price != null ? Number(discount_price) : 0,
        productId
      ]
    );

    // product_details: upsert
    const [detailsRows] = await pool.query(
      `SELECT id FROM product_details WHERE product_id = ? LIMIT 1`,
      [productId]
    );

    const detailsJson =
      characteristics != null ? JSON.stringify(characteristics) : JSON.stringify({});

    if (detailsRows.length > 0) {
      await pool.query(
        `UPDATE product_details
         SET category = ?, description = ?, characteristics = ?
         WHERE product_id = ?`,
        [category, description || '', detailsJson, productId]
      );
    } else {
      await pool.query(
        `INSERT INTO product_details (product_id, category, description, characteristics)
         VALUES (?, ?, ?, ?)`,
        [productId, category, description || '', detailsJson]
      );
    }

    // product_images: sort_order = 1
    const [imgRows] = await pool.query(
      `SELECT id FROM product_images WHERE product_id = ? AND sort_order = 1 LIMIT 1`,
      [productId]
    );

    if (image_url && image_url.trim() !== '') {
      if (imgRows.length > 0) {
        await pool.query(
          `UPDATE product_images
           SET image_url = ?
           WHERE id = ?`,
          [image_url, imgRows[0].id]
        );
      } else {
        await pool.query(
          `INSERT INTO product_images (product_id, image_url, sort_order)
           VALUES (?, ?, 1)`,
          [productId, image_url]
        );
      }
    } else {
      // если урла нет — можно удалить главную картинку
      if (imgRows.length > 0) {
        await pool.query(
          `DELETE FROM product_images WHERE id = ?`,
          [imgRows[0].id]
        );
      }
    }

    res.json({ message: 'Product updated.' });
  } catch (err) {
    console.error('Admin update product error:', err);
    res.status(500).json({ error: 'Database error (update product).' });
  }
});

app.delete('/api/admin/products/:id', async (req, res) => {
  try {
    const productId = Number(req.params.id);
    if (!productId) {
      return res.status(400).json({ error: 'Invalid product id.' });
    }

    await pool.query(`DELETE FROM products WHERE id = ?`, [productId]);
    // product_details и product_images удалятся по ON DELETE CASCADE (если FK настроен)

    res.json({ message: 'Product deleted.' });
  } catch (err) {
    console.error('Admin delete product error:', err);
    res.status(500).json({ error: 'Database error (delete product).' });
  }
});

app.get('/api/admin/users', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, username, role, is_blocked FROM users ORDER BY id ASC`
    );

    res.json(rows);
  } catch (err) {
    console.error('Admin users list error:', err);
    res.status(500).json({ error: 'Database error (admin users).' });
  }
});

app.patch('/api/admin/users/:id/block', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    if (!userId) {
      return res.status(400).json({ error: 'Invalid user id.' });
    }

    const { is_blocked } = req.body;
    const flag = is_blocked ? 1 : 0;

    await pool.query(
      `UPDATE users
       SET is_blocked = ?
       WHERE id = ?`,
      [flag, userId]
    );

    res.json({ message: 'User block status updated.' });
  } catch (err) {
    console.error('Admin block user error:', err);
    res.status(500).json({ error: 'Database error (block user).' });
  }
});

app.get('/api/admin/coupons', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT c.*, u.username, p.name AS product_name
      FROM coupons c
      JOIN users u ON u.id = c.user_id
      JOIN products p ON p.id = c.product_id
      ORDER BY c.id DESC
    `);

    res.json(rows);
  } catch (err) {
    console.error('Admin coupons list error:', err);
    res.status(500).json({ error: 'Database error (admin coupons).' });
  }
});

app.post('/api/admin/coupons', async (req, res) => {
  try {
    const { user_id, product_id, discount_percent } = req.body;

    if (!user_id || !product_id || !discount_percent) {
      return res.status(400).json({ error: 'Missing required fields.' });
    }

    await pool.query(
      `INSERT INTO coupons (user_id, product_id, discount_percent)
       VALUES (?, ?, ?)`,
      [user_id, product_id, discount_percent]
    );

    res.status(201).json({ message: 'Coupon created.' });
  } catch (err) {
    console.error('Admin add coupon error:', err);
    res.status(500).json({ error: 'Database error (add coupon).' });
  }
});

app.delete('/api/admin/coupons/:id', async (req, res) => {
  try {
    const couponId = Number(req.params.id);

    await pool.query(`DELETE FROM coupons WHERE id = ?`, [couponId]);

    res.json({ message: 'Coupon deleted.' });
  } catch (err) {
    console.error('Admin delete coupon error:', err);
    res.status(500).json({ error: 'Database error (delete coupon).' });
  }
});

app.get('/api/users/:id/coupons', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    if (!userId) {
      return res.status(400).json({ error: 'Invalid user id.' });
    }

    const [rows] = await pool.query(
      `
        SELECT
          c.id,
          c.product_id,
          c.discount_percent,
          c.is_applied,
          c.is_used,
          p.name AS product_name
        FROM coupons c
               JOIN products p ON p.id = c.product_id
        WHERE c.user_id = ?
          AND c.is_used = 0
        ORDER BY c.id ASC
      `,
      [userId]
    );

    res.json(rows);
  } catch (err) {
    console.error('Get coupons error:', err);
    res.status(500).json({ error: 'Database error (get coupons).' });
  }
});

app.patch('/api/coupons/:id/apply', async (req, res) => {
  try {
    const couponId = Number(req.params.id);
    const { is_applied } = req.body;

    const flag = is_applied ? 1 : 0;

    await pool.query(
      `UPDATE coupons SET is_applied = ? WHERE id = ?`,
      [flag, couponId]
    );

    res.json({ message: 'Coupon apply status updated.' });
  } catch (err) {
    console.error('Apply coupon error:', err);
    res.status(500).json({ error: 'Database error (apply coupon).' });
  }
});

app.post('/api/users/:id/coupons/use', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    const { coupon_id } = req.body;
    const couponId = Number(coupon_id);

    if (!userId || !couponId) {
      return res.status(400).json({ error: 'Invalid user or coupon id.' });
    }

    const [rows] = await pool.query(
      `
        SELECT id, user_id, is_applied, is_used
        FROM coupons
        WHERE id = ? AND user_id = ?
          LIMIT 1
      `,
      [couponId, userId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Coupon not found.' });
    }

    const coupon = rows[0];

    if (coupon.is_applied) {
      return res.status(400).json({ error: 'Coupon already applied.' });
    }

    // На будущее is_used можно будет ставить после успешной оплаты заказа.
    await pool.query(
      `UPDATE coupons SET is_applied = 1 WHERE id = ?`,
      [couponId]
    );

    res.json({ message: 'Coupon marked as applied.' });
  } catch (err) {
    console.error('Use coupon error:', err);
    res.status(500).json({ error: 'Database error (use coupon).' });
  }
});

// =======================
//   API: КОРЗИНА
// =======================

app.get('/api/users/:id/cart', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    if (!userId) {
      return res.status(400).json({ error: 'Invalid user id.' });
    }

    const [rows] = await pool.query(
      `
        SELECT
          ci.product_id,
          ci.quantity,
          ci.unit_price,
          p.name,
          COALESCE(i.image_url, 'src/images/placeholder.svg') AS image_url
        FROM cart_items ci
          JOIN products p ON p.id = ci.product_id
          LEFT JOIN product_images i
             ON i.product_id = p.id AND i.sort_order = 1
        WHERE ci.user_id = ?
        ORDER BY ci.id ASC
      `,
      [userId]
    );

    res.json(rows);
  } catch (err) {
    console.error('Get cart error:', err);
    res.status(500).json({ error: 'Database error (get cart).' });
  }
});

app.post('/api/users/:id/cart', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    const { product_id, quantity, unit_price } = req.body;

    const productId = Number(product_id);
    const qty = Number(quantity) || 1;
    const price = Number(unit_price);

    if (!userId || !productId || !price) {
      return res.status(400).json({ error: 'Invalid cart data.' });
    }

    // upsert по (user_id, product_id)
    await pool.query(
      `
        INSERT INTO cart_items (user_id, product_id, quantity, unit_price)
        VALUES (?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          quantity = quantity + VALUES(quantity),
          unit_price = VALUES(unit_price)
      `,
      [userId, productId, qty, price]
    );

    res.status(201).json({ message: 'Cart item added/updated.' });
  } catch (err) {
    console.error('Add to cart error:', err);
    res.status(500).json({ error: 'Database error (add to cart).' });
  }
});

app.patch('/api/users/:id/cart', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    const { product_id, quantity } = req.body;

    const productId = Number(product_id);
    const qty = Number(quantity);

    if (!userId || !productId) {
      return res.status(400).json({ error: 'Invalid cart data.' });
    }

    if (!qty || qty <= 0) {
      // если количество 0 или меньше — просто удаляем
      await pool.query(
        `DELETE FROM cart_items WHERE user_id = ? AND product_id = ?`,
        [userId, productId]
      );
      return res.json({ message: 'Cart item removed.' });
    }

    await pool.query(
      `UPDATE cart_items SET quantity = ? WHERE user_id = ? AND product_id = ?`,
      [qty, userId, productId]
    );

    res.json({ message: 'Cart item quantity updated.' });
  } catch (err) {
    console.error('Update cart item error:', err);
    res.status(500).json({ error: 'Database error (update cart item).' });
  }
});

app.delete('/api/users/:id/cart', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    const { product_id } = req.body;

    const productId = Number(product_id);

    if (!userId || !productId) {
      return res.status(400).json({ error: 'Invalid cart data.' });
    }

    await pool.query(
      `DELETE FROM cart_items WHERE user_id = ? AND product_id = ?`,
      [userId, productId]
    );

    res.json({ message: 'Cart item deleted.' });
  } catch (err) {
    console.error('Delete cart item error:', err);
    res.status(500).json({ error: 'Database error (delete cart item).' });
  }
});

app.post('/api/users/:id/cart/checkout', async (req, res) => {
  const userId = Number(req.params.id);

  if (!userId) {
    return res.status(400).json({ error: 'Invalid user id.' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [items] = await conn.query(
      `SELECT product_id, quantity, unit_price
       FROM cart_items
       WHERE user_id = ?`,
      [userId]
    );

    if (!items.length) {
      await conn.rollback();
      return res.status(400).json({ error: 'Cart is empty.' });
    }

    let total = 0;
    for (const it of items) {
      total += Number(it.unit_price) * Number(it.quantity);
    }

    const [orderResult] = await conn.query(
      `INSERT INTO orders (user_id, total_amount)
       VALUES (?, ?)`,
      [userId, total]
    );

    const orderId = orderResult.insertId;

    // вставляем позиции заказа
    for (const it of items) {
      await conn.query(
        `INSERT INTO order_items (order_id, product_id, quantity, unit_price)
         VALUES (?, ?, ?, ?)`,
        [orderId, it.product_id, it.quantity, it.unit_price]
      );
    }

    // очищаем корзину
    await conn.query(
      `DELETE FROM cart_items WHERE user_id = ?`,
      [userId]
    );

    await conn.commit();

    res.json({
      message: 'Order created successfully.',
      order_id: orderId,
      total_amount: total
    });
  } catch (err) {
    await conn.rollback();
    console.error('Checkout error:', err);
    res.status(500).json({ error: 'Database error (checkout).' });
  } finally {
    conn.release();
  }
});

const ORDER_STATUS_LABELS = {
  packaging: 'Packaging',
  in_transit_1: 'On the way',
  customs: 'Customs clearance',
  in_transit_2: 'On the way',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  error_packaging: 'Error during packaging',
  error_delivery: 'Error during delivery',
  error_customs: 'Failed customs'
};

const ORDER_FINAL_STATUSES = [
  'delivered',
  'cancelled',
  'error_packaging',
  'error_delivery',
  'error_customs'
];

async function sendOrderFinalNotification(orderId, finalStatus, errorReason) {
  try {
    // 1. Берём все нужные контакты из order_history
    const [rows] = await pool.query(
      `
        SELECT order_uid, contact_email, contact_phone, contact_name
        FROM order_history
        WHERE id = ?
          LIMIT 1
      `,
      [orderId]
    );

    if (!rows.length) {
      console.warn('[notify] No order found to send notification');
      return;
    }

    const { order_uid, contact_email, contact_phone, contact_name } = rows[0];

    if (!contact_email && !contact_phone) {
      console.warn('[notify] No email/phone for this order - skipping notifications');
      return;
    }

    // 2. Читаемый статус
    const readableStatus =
      {
        delivered: 'Delivered',
        cancelled: 'Cancelled by user',
        error_packaging: 'Packaging error',
        error_delivery: 'Delivery damage',
        error_customs: 'Customs rejection'
      }[finalStatus] || finalStatus;

    const greeting = contact_name
      ? `Hello, ${contact_name}!`
      : 'Hello!';

    let subject = '';
    let messageBody = '';
    let smsText = '';

    if (finalStatus === 'delivered') {
      subject = `Your order ${order_uid} has been delivered`;
      messageBody = `
     ${greeting}

     Your order **${order_uid}** has been successfully delivered!
     Thank you for choosing our store. We are happy to serve you.

     If you have any questions, feel free to contact our support team.

     Best regards,
     Online Store Team
   `;
      smsText = `Your order ${order_uid} has been delivered. Thank you for choosing us!`;
    } else if (finalStatus === 'cancelled') {
      subject = `Order ${order_uid} has been cancelled`;
      messageBody = `
     ${greeting}

     Your order **${order_uid}** has been cancelled upon your request.

     If this was a mistake, you can always place a new order anytime.

     Best regards,
     Online Store Team
   `;
      smsText = `Your order ${order_uid} has been cancelled.`;
    } else {
      subject = `Order ${order_uid} could not be delivered`;
      messageBody = `
     ${greeting}

     Unfortunately, your order **${order_uid}** could not be completed.
     
     **Reason:** ${readableStatus}${errorReason ? ` - ${errorReason}` : ''}

     We apologize for the inconvenience.
     You will not be charged for this failed delivery.

     Best regards,
     Online Store Team
   `;
      smsText = `Your order ${order_uid} failed: ${readableStatus}.`;
    }

    // 3. Отправляем email, если есть
    if (contact_email) {
      await mailTransporter.sendMail({
        from: '"Online Store" <g8046636@gmail.com>',
        to: contact_email,
        subject: subject,
        text: messageBody.replace(/\*\*/g, ''), // plain text
        html: messageBody
          .replace(/\n/g, '<br>')
          .replace(/\*\*(.*?)\*\*/g, '<b>$1</b>')
      });

      console.log(`[mail] Order notification sent to ${contact_email}`);
    } else {
      console.log('[mail] No email for this order - skipping mail sending');
    }

    // 4. Отправляем SMS, если есть телефон
    if (contact_phone) {
      await sendSms(contact_phone, smsText);
      console.log(`[sms] SMS sent to ${contact_phone}`);
    } else {
      console.log('[sms] No phone for this order - skipping SMS sending');
    }
  } catch (err) {
    console.error('[notify] sendOrderFinalNotification error:', err);
  }
}


function simulateOrderLifecycle(orderId) {
  const steps = [
    {
      status: 'packaging',
      errorStatus: 'error_packaging',
      errorMessage: 'Damaged during packaging'
    },
    {
      status: 'in_transit_1',
      errorStatus: 'error_delivery',
      errorMessage: 'Damaged during delivery'
    },
    {
      status: 'customs',
      errorStatus: 'error_customs',
      errorMessage: 'Failed customs check'
    },
    {
      status: 'in_transit_2',
      errorStatus: 'error_delivery',
      errorMessage: 'Damaged during delivery'
    },
    {
      status: 'delivered',
      errorStatus: null,
      errorMessage: null
    }
  ];

  const stepDelayMs = 5000; // 5 секунд между этапами
  let index = 1; // packaging уже стоит при создании заказа

  function nextStep() {
    if (index >= steps.length) return;

    const step = steps[index];

    (async () => {
      try {
        const [rows] = await pool.query(
          'SELECT status FROM order_history WHERE id = ?',
          [orderId]
        );

        if (!rows.length) return;

        const currentStatus = rows[0].status;

        // если заказ уже в финальном статусе — выходим
        if (ORDER_FINAL_STATUSES.includes(currentStatus)) {
          return;
        }

        const errorChance = 0.2; // 20% шанс ошибки на этапе
        const shouldFail = step.errorStatus && Math.random() < errorChance;

        if (shouldFail) {
          const newStatus = step.errorStatus;
          const reason = step.errorMessage;

          await pool.query(
            `
              UPDATE order_history
              SET status = ?, error_reason = ?, final_status_at = NOW()
              WHERE id = ?
            `,
            [newStatus, reason, orderId]
          );

          // финальное уведомление
          await sendOrderFinalNotification(orderId, newStatus, reason);
          return;
        }

        if (!step.errorStatus && index === steps.length - 1) {
          // финальный шаг: delivered
          const newStatus = step.status;

          await pool.query(
            `
              UPDATE order_history
              SET status = ?, error_reason = NULL, final_status_at = NOW()
              WHERE id = ?
            `,
            [newStatus, orderId]
          );

          await sendOrderFinalNotification(orderId, newStatus, null);
        } else {
          // промежуточный статус
          await pool.query(
            `
              UPDATE order_history
              SET status = ?, error_reason = NULL
              WHERE id = ?
            `,
            [step.status, orderId]
          );

          index++;
          setTimeout(nextStep, stepDelayMs);
        }
      } catch (err) {
        console.error('simulateOrderLifecycle error:', err);
      }
    })();
  }

  setTimeout(nextStep, stepDelayMs);
}

// GET /api/orders?user_id=1
app.get('/api/orders', async (req, res) => {
  try {
    const userId = Number(req.query.user_id);
    if (!userId) {
      return res.status(400).json({ error: 'user_id is required' });
    }

    // 1) Загружаем все заказы пользователя
    const [orders] = await pool.query(
      `
        SELECT
          id,
          order_uid,
          status,
          error_reason,
          total,
          created_at,
          final_status_at
        FROM order_history
        WHERE user_id = ?
        ORDER BY created_at DESC
      `,
      [userId]
    );

    if (!orders.length) {
      return res.json([]);
    }

    // 2) Все id заказов
    const orderIds = orders.map((o) => o.id);

    // 3) Загружаем все позиции этих заказов + данные о товарах
    const [items] = await pool.query(
      `
        SELECT
          i.id,
          i.order_id,
          i.product_id,
          i.quantity,
          i.unit_price,
          i.line_total,
          p.name AS product_name,
          COALESCE(img.image_url, 'src/images/placeholder.svg') AS image_url
        FROM order_history_items i
               JOIN products p ON p.id = i.product_id
               LEFT JOIN product_images img
                         ON img.product_id = p.id AND img.sort_order = 1
        WHERE i.order_id IN (?)
        ORDER BY i.order_id, i.id
      `,
      [orderIds]
    );

    // 4) Группируем позиции по заказам
    const itemsByOrder = {};
    for (const row of items) {
      if (!itemsByOrder[row.order_id]) {
        itemsByOrder[row.order_id] = [];
      }
      itemsByOrder[row.order_id].push({
        id: row.id,
        productId: row.product_id,
        productName: row.product_name,
        imageUrl: row.image_url || '/src/images/placeholder.svg',
        quantity: Number(row.quantity) || 0,
        unitPrice: Number(row.unit_price) || 0,
        lineTotal: Number(row.line_total) || 0
      });
    }

    // 5) Собираем финальный объект
    const result = orders.map((o) => {
      const status = o.status;
      const statusLabel = ORDER_STATUS_LABELS[status] || status;
      const isFinal = ORDER_FINAL_STATUSES.includes(status);

      return {
        id: o.id,
        orderUid: o.order_uid,
        status,
        statusLabel,
        isFinal,
        errorReason: o.error_reason,
        total: Number(o.total) || 0,
        createdAt: o.created_at,       // строка даты/времени
        finalStatusAt: o.final_status_at,
        items: itemsByOrder[o.id] || []
      };
    });

    res.json(result);
  } catch (err) {
    console.error('GET /api/orders error:', err);
    res.status(500).json({ error: 'Failed to load orders' });
  }
});

app.post('/api/orders/create', async (req, res) => {
  const {
    user_id,
    items,
    contact_email,
    contact_phone,
    contact_name
  } = req.body || {};

  if (!Array.isArray(items) || !items.length) {
    return res.status(400).json({ error: 'items array is required' });
  }

  // нормализация
  const normalizedItems = items
    .map((it) => {
      const productId = Number(it.productId || it.product_id);
      const quantity = Number(it.quantity) || 1;
      const unitPrice = Number(it.unitPrice || it.unit_price || 0);
      const lineTotal =
        !isNaN(Number(it.lineTotal))
          ? Number(it.lineTotal)
          : unitPrice * quantity;

      if (!productId || unitPrice < 0 || quantity <= 0) return null;

      return { productId, quantity, unitPrice, lineTotal };
    })
    .filter(Boolean);

  if (!normalizedItems.length) {
    return res.status(400).json({ error: 'No valid items in request.' });
  }

  // считаем общую сумму
  const total = normalizedItems.reduce(
    (sum, it) => sum + it.lineTotal,
    0
  );

  // простой order_uid
  const orderUid = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // 1) создаём запись в order_history + сохраняем email/phone
    const [orderResult] = await conn.query(
      `
        INSERT INTO order_history
        (user_id, order_uid, status, error_reason, total, created_at, final_status_at,
         contact_email, contact_phone, contact_name)
        VALUES (?, ?, 'packaging', NULL, ?, NOW(), NULL, ?, ?, ?)
      `,
      [
        user_id || null,
        orderUid,
        total,
        contact_email || null,
        contact_phone || null,
        contact_name || null
      ]
    );

    const orderId = orderResult.insertId;

    // 2) bulk insert для order_history_items
    const values = normalizedItems.map((it) => [
      orderId,
      it.productId,
      it.quantity,
      it.unitPrice,
      it.lineTotal
    ]);

    await conn.query(
      `
        INSERT INTO order_history_items
          (order_id, product_id, quantity, unit_price, line_total)
        VALUES ?
      `,
      [values]
    );

    await conn.commit();

    // запускаем симуляцию жизненного цикла
    simulateOrderLifecycle(orderId);

    res.json({
      success: true,
      orderId,
      orderUid,
      total
    });
  } catch (err) {
    await conn.rollback();
    console.error('POST /api/orders/create error:', err);
    res.status(500).json({ error: 'Failed to create order.' });
  } finally {
    conn.release();
  }
});

app.post('/api/orders/:id/cancel', async (req, res) => {
  try {
    const orderId = Number(req.params.id);
    if (!orderId) {
      return res.status(400).json({ error: 'Invalid order id' });
    }

    // не даём отменять, если уже финальный статус
    const [rows] = await pool.query(
      'SELECT status FROM order_history WHERE id = ?',
      [orderId]
    );

    if (!rows.length) {
      return res.status(404).json({ error: 'Order not found' });
    }

    if (ORDER_FINAL_STATUSES.includes(rows[0].status)) {
      return res
        .status(400)
        .json({ error: 'Order already finished and cannot be cancelled.' });
    }

    await pool.query(
      `
        UPDATE order_history
        SET status = 'cancelled',
            error_reason = NULL,
            final_status_at = NOW()
        WHERE id = ?
      `,
      [orderId]
    );

    await sendOrderFinalNotification(orderId, 'cancelled', null);

    res.json({ success: true });
  } catch (err) {
    console.error('POST /api/orders/:id/cancel error:', err);
    res.status(500).json({ error: 'Failed to cancel order.' });
  }
});

// =======================
//   API: РЕГИСТРАЦИЯ
//   POST /api/auth/register
// =======================

app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    if (!USERNAME_REGEX.test(username)) {
      return res.status(400).json({
        error: 'Username may contain only letters, digits, dot and underscore.'
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        error: 'Password must be at least 6 characters long.'
      });
    }

    const [existing] = await pool.query(
      'SELECT id FROM users WHERE username = ? LIMIT 1',
      [username]
    );

    if (existing.length > 0) {
      return res.status(409).json({ error: 'User with this username already exists.' });
    }

    const hash = await bcrypt.hash(password, 10);

    await pool.query(
      'INSERT INTO users (username, password_hash, role, is_blocked) VALUES (?, ?, "user", 0)',
      [username, hash]
    );

    res.status(201).json({ message: 'User registered successfully.' });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Server error during registration.' });
  }
});

// =======================
//   API: ЛОГИН
//   POST /api/auth/login
// =======================

app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    let [rows] = await pool.query(
      'SELECT id, username, password_hash, role, is_blocked FROM users WHERE username = ? LIMIT 1',
      [username]
    );

    // (опционально) авто-создание админа, если хочешь:
    // if (rows.length === 0 && username === 'admin') { ... }

    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    const user = rows[0];

    if (user.is_blocked) {
      return res.status(403).json({ error: 'This user is blocked.' });
    }

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    res.json({
      message: 'Login successful.',
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        is_blocked: !!user.is_blocked
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Server error during login.' });
  }
});

app.post('/api/auth/change-login', async (req, res) => {
  try {
    const { user_id, current_username, new_username, password } = req.body || {};

    if (!user_id || !current_username || !new_username || !password) {
      return res.status(400).json({ error: 'All fields are required.' });
    }

    if (!USERNAME_REGEX.test(new_username)) {
      return res.status(400).json({
        error: 'New login may contain only letters, digits, dot and underscore.'
      });
    }

    if (new_username === current_username) {
      return res.status(400).json({
        error: 'New login must be different from current login.'
      });
    }

    // 1. Находим пользователя по id
    const [rows] = await pool.query(
      'SELECT id, username, password_hash, role, is_blocked FROM users WHERE id = ? LIMIT 1',
      [user_id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const user = rows[0];

    // 2. Проверка текущего логина
    if (user.username !== current_username) {
      return res.status(400).json({ error: 'Current login is incorrect.' });
    }

    // 3. Проверка блокировки
    if (user.is_blocked) {
      return res.status(403).json({ error: 'This user is blocked.' });
    }

    // 4. Проверка уникальности нового логина
    const [exists] = await pool.query(
      'SELECT id FROM users WHERE username = ? AND id <> ? LIMIT 1',
      [new_username, user_id]
    );

    if (exists.length > 0) {
      return res.status(409).json({ error: 'User with this login already exists.' });
    }

    // 5. Проверка пароля
    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.status(401).json({ error: 'Password is incorrect.' });
    }

    // 6. Обновляем логин
    await pool.query(
      'UPDATE users SET username = ? WHERE id = ?',
      [new_username, user_id]
    );

    res.json({
      message: 'Login changed successfully.',
      user: {
        id: user.id,
        username: new_username,
        role: user.role,
        is_blocked: !!user.is_blocked
      }
    });
  } catch (err) {
    console.error('Change login error:', err);
    res.status(500).json({ error: 'Server error during login change.' });
  }
});

app.post('/api/support', async (req, res) => {
  try {
    const { topic, message, user_id, username } = req.body || {};

    if (!topic || !message || !message.trim()) {
      return res.status(400).json({ error: 'Topic and message are required.' });
    }

    const safeTopic = String(topic).slice(0, 100);
    const safeMessage = String(message).slice(0, 2000);

    const subject = `Support report: ${safeTopic}`;
    const textBody =
      `New support report from site:\n\n` +
      `Topic: ${safeTopic}\n\n` +
      `Message:\n${safeMessage}\n\n` +
      `User: ${username || 'Guest'} (ID: ${user_id || 'N/A'})\n` +
      `Time: ${new Date().toISOString()}`;

    await mailTransporter.sendMail({
      from: '"Online Store Support" <g8046636@gmail.com>',
      to: 'g8046636@gmail.com',   // ← сюда придет репорт
      subject,
      text: textBody
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Support mail error:', err);
    res.status(500).json({ error: 'Failed to send support message.' });
  }
});

app.post('/api/support/report', async (req, res) => {
  try {
    const {
      topic,
      message,
      user_id,
      username
    } = req.body || {};

    // 1) Нельзя без логина
    if (!user_id || !username) {
      return res.status(401).json({
        error: 'You must be logged in to send a support report.'
      });
    }

    // 2) Простая валидация полей
    if (!topic || !message || !message.trim()) {
      return res.status(400).json({
        error: 'Topic and message are required.'
      });
    }

    // 3) Формируем письмо
    const subject = `Support report: ${topic}`;
    const textBody = `
New support report

User:
  - ID: ${user_id}
  - Username: ${username}

Topic:
  ${topic}

Message:
${message}
`.trim();

    // 4) Отправляем письмо себе же
    await mailTransporter.sendMail({
      from: '"Shop Support" <g8046636@gmail.com>',
      to: 'g8046636@gmail.com',       // тот же ящик, что и для заказов
      subject: subject,
      text: textBody
    });

    return res.json({ success: true });
  } catch (err) {
    console.error('Support report error:', err);
    return res.status(500).json({ error: 'Failed to send support report.' });
  }
});

// =======================
//   СТАРТ СЕРВЕРА
// =======================

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'src', 'admin.html'));
});

app.listen(PORT, () => {
  console.log(`API server is running at http://localhost:${PORT}`);
});
