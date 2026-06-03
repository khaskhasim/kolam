const loginForm = document.getElementById('loginForm');
const loginButton = document.getElementById('loginButton');
const loginMessage = document.getElementById('loginMessage');
const usernameInput = document.getElementById('usernameInput');
const passwordInput = document.getElementById('passwordInput');
const themeToggle = document.getElementById('themeToggle');
const themeToggleIcon = document.getElementById('themeToggleIcon');
const themeToggleLabel = document.getElementById('themeToggleLabel');

if (window.IotPondTheme && themeToggle) {
  window.IotPondTheme.initializeThemeToggle(themeToggle, {
    iconElement: themeToggleIcon,
    labelElement: themeToggleLabel
  });
}

function setMessage(type, text) {
  loginMessage.className = `message ${type}`.trim();
  loginMessage.textContent = text;
}

async function validateExistingSession() {
  const response = await fetch('/api/admin/session', {
    credentials: 'same-origin'
  });

  return response.ok;
}

async function redirectIfAlreadyLoggedIn() {
  try {
    const isValid = await validateExistingSession();
    if (isValid) {
      window.location.href = '/admin';
    }
  } catch (error) {
    // abaikan, user tetap di halaman login
  }
}

loginForm.addEventListener('submit', async event => {
  event.preventDefault();

  loginButton.disabled = true;
  setMessage('', 'Memproses login...');

  try {
    const response = await fetch('/api/admin/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        username: usernameInput.value.trim(),
        password: passwordInput.value
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Login gagal');
    }

    setMessage('success', 'Login berhasil. Mengarahkan ke panel admin...');
    window.setTimeout(() => {
      window.location.href = '/admin';
    }, 600);
  } catch (error) {
    setMessage('error', error.message || 'Terjadi kesalahan saat login');
  } finally {
    loginButton.disabled = false;
  }
});

redirectIfAlreadyLoggedIn();
