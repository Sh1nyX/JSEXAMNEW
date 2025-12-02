// support.js

const MAX_SUPPORT_LENGTH = 1000;

function loadCurrentUserFromStorage() {
  const raw = localStorage.getItem('currentUser');
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const currentUser = loadCurrentUserFromStorage();

  const topicSelect = document.getElementById('support-topic');
  const messageEl = document.getElementById('support-message');
  const counterEl = document.getElementById('support-counter');
  const errorEl = document.getElementById('support-error');
  const form = document.getElementById('support-form');
  const cancelBtn = document.getElementById('support-cancel-btn');
  const wrapper = document.getElementById('support-form-wrapper');
  const successBox = document.getElementById('support-success');
  const countdownEl = document.getElementById('support-countdown');
  const submitBtn = document.getElementById('support-submit-btn');
  const loginWarningEl = document.getElementById('support-login-warning');
  const loginUserEl = document.getElementById('support-login-user');

  if (!form || !topicSelect || !messageEl) return;

  // Кнопка "Cancel" работает всегда
  cancelBtn?.addEventListener('click', () => {
    window.location.href = '/';
  });

  // Если НЕ залогинен — блокируем форму
  if (!currentUser || !currentUser.id) {
    if (loginWarningEl) {
      loginWarningEl.textContent =
        'You must be logged in to send a support report.';
    }
    if (submitBtn) submitBtn.disabled = true;
    topicSelect.disabled = true;
    messageEl.disabled = true;

    // Счётчик всё равно можно показать как 0/макс
    if (counterEl) {
      counterEl.textContent = `0 / ${MAX_SUPPORT_LENGTH}`;
    }

    // Дальше логику отправки не вешаем
    return;
  } else {
    // Если залогинен — показываем, от какого юзера уйдёт репорт
    if (loginWarningEl) loginWarningEl.textContent = '';
    if (loginUserEl) {
      loginUserEl.textContent = `You are logged in as ${currentUser.username}.`;
    }
  }

  // Счётчик символов
  function updateCounter() {
    const len = messageEl.value.length;
    if (counterEl) {
      counterEl.textContent = `${len} / ${MAX_SUPPORT_LENGTH}`;
    }
  }

  messageEl.addEventListener('input', () => {
    if (messageEl.value.length > MAX_SUPPORT_LENGTH) {
      messageEl.value = messageEl.value.slice(0, MAX_SUPPORT_LENGTH);
    }
    updateCounter();
  });
  updateCounter();

  // Отправка формы
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (errorEl) errorEl.textContent = '';

    const topic = topicSelect.value.trim();
    const message = messageEl.value.trim();

    if (!topic) {
      if (errorEl) errorEl.textContent = 'Please select report topic.';
      return;
    }

    if (!message) {
      if (errorEl) errorEl.textContent = 'Please describe your issue.';
      return;
    }

    if (message.length > MAX_SUPPORT_LENGTH) {
      if (errorEl) errorEl.textContent = 'Message is too long.';
      return;
    }

    try {
      const resp = await fetch('/api/support', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic,
          message,
          user_id: currentUser.id,
          username: currentUser.username
        })
      });

      const data = await resp.json().catch(() => ({}));

      if (!resp.ok) {
        throw new Error(data.error || 'Failed to send report.');
      }

      // Успех: прячем форму, показываем сообщение и запускаем таймер
      if (wrapper) wrapper.style.display = 'none';
      if (successBox) successBox.style.display = 'block';

      let seconds = 5;
      if (countdownEl) {
        countdownEl.textContent = `Redirecting to main page in ${seconds} seconds...`;
      }

      const timer = setInterval(() => {
        seconds -= 1;
        if (seconds <= 0) {
          clearInterval(timer);
          window.location.href = '/';
        } else if (countdownEl) {
          countdownEl.textContent = `Redirecting to main page in ${seconds} seconds...`;
        }
      }, 1000);
    } catch (err) {
      console.error('Support send error:', err);
      if (errorEl) {
        errorEl.textContent = err.message || 'Failed to send report.';
      }
    }
  });

  // Лого на support-странице должно вести на главную
  const logoLink = document.querySelector('.logo-link');
  if (logoLink) {
    logoLink.addEventListener('click', (e) => {
      e.preventDefault();
      window.location.href = '/';
    });
  }
});
