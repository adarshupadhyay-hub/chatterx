/* Sign-in card: one field at a time, a Sign in / Join switch, show password.
   It only changes what is shown. app.js still does the signing in. */
(function () {
  const stepsFor = signup => (signup ? ['name', 'email', 'password'] : ['email', 'password']);
  // Why the current step cannot be left yet, or '' when it can.
  function stepProblem(step, value, signup = false) {
    const text = String(value || '').trim();
    if (step === 'name') return text ? '' : 'Enter your name to create an account.';
    if (step === 'email') return /^\S+@\S+\.\S+$/.test(text) ? '' : 'Enter a valid email address.';
    if (step === 'password' && signup) {
      const password = String(value || '');
      if (password.length < 8) return 'Choose a password with at least 8 characters.';
      if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return 'Use at least one letter and one number in your password.';
    }
    return '';
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { stepsFor, stepProblem };
  if (typeof document === 'undefined') return;

  const find = selector => document.querySelector(selector);
  const themeKey = 'chatterx-theme-choice';
  let at = 0;
  const signup = () => !find('#nameField').classList.contains('hidden');
  const input = step => find({ name: '#authName', email: '#authEmail', password: '#authPassword' }[step]);

  function show(index, focus) {
    const steps = stepsFor(signup());
    at = Math.max(0, Math.min(index, steps.length - 1));
    ['name', 'email', 'password'].forEach(step => input(step).closest('.auth-label').classList.toggle('off', step !== steps[at]));
    find('#authDots').replaceChildren(...steps.map((step, i) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = i === at ? 'on' : '';
      dot.setAttribute('aria-label', 'Go to ' + step);
      dot.disabled = i > at;
      dot.addEventListener('click', () => show(i, true));
      return dot;
    }));
    find('#authForm').style.setProperty('--step', (at + 1) / steps.length);
    find('.auth-card').style.setProperty('--step', (at + 1) / steps.length);
    if (focus) input(steps[at]).focus();
  }
  document.addEventListener('DOMContentLoaded', () => {
    try { if (localStorage.getItem(themeKey) === 'dark') document.documentElement.dataset.theme = 'dark'; } catch {}
    // Runs before app.js sees the form, so an early step only moves on to the next field.
    document.addEventListener('submit', event => {
      if (event.target.id !== 'authForm') return;
      const steps = stepsFor(signup());
      if (at === steps.length - 1) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const problem = stepProblem(steps[at], input(steps[at]).value, signup());
      find('#authError').textContent = problem;
      if (!problem) show(at + 1, true);
    }, true);
    const sync = () => {
      find('#authTabs').dataset.mode = signup() ? 'join' : 'signin';
      find('#tabSignin').setAttribute('aria-pressed', String(!signup()));
      find('#tabJoin').setAttribute('aria-pressed', String(signup()));
      show(0);
    };
    let was = signup();
    new MutationObserver(() => { if (was !== signup()) { was = signup(); sync(); } })
      .observe(find('#nameField'), { attributes: true, attributeFilter: ['class'] });
    find('#tabSignin').addEventListener('click', () => { if (signup()) find('#authModeToggle').click(); });
    find('#tabJoin').addEventListener('click', () => { if (!signup()) find('#authModeToggle').click(); });
    find('#peek').addEventListener('click', () => {
      const field = find('#authPassword'), hidden = field.type === 'password';
      field.type = hidden ? 'text' : 'password';
      find('#peek').textContent = hidden ? 'Hide' : 'Show';
    });
    // After signing out the card starts again from the first field.
    new MutationObserver(() => {
      find('#authPassword').type = 'password';
      find('#peek').textContent = 'Show';
      show(0);
    }).observe(find('#authScreen'), { attributes: true, attributeFilter: ['class'] });
    sync();
  });
})();
