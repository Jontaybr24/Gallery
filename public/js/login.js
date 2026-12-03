// The sign-in page: sends the password, then goes to the gallery.
import { api } from './lib/api.js';

const form = document.getElementById('login-form');
const password = document.getElementById('password');
const error = document.getElementById('login-error');
const submit = form.querySelector('button[type="submit"]');

// Already signed in? Skip the form.
api.get('/api/session').then((session) => {
  if (session.admin) location.replace('/');
}).catch(() => {});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  error.hidden = true;
  submit.disabled = true;
  try {
    await api.post('/api/login', { password: password.value });
    location.assign('/');
  } catch (err) {
    error.textContent = err.status === 401 ? 'That password is not right.' : err.message;
    error.hidden = false;
    password.select();
    submit.disabled = false;
  }
});
