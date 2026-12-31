/* Error reports only (Sentry). No screen recording, no message contents, no emails or tokens. */
window.sentryOnLoad = function () {
  const clean = value => typeof value === 'string'
    ? value
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
      .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[key]')
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [token]')
      .replace(/\beyJ[A-Za-z0-9._-]{20,}\b/g, '[token]')
    : value;
  Sentry.init({
    sendDefaultPii: false,
    attachStacktrace: false,
    tracesSampleRate: 0,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    // Click and console trails can contain friends' names or message text.
    beforeBreadcrumb: crumb => /^(ui\.|console)/.test(crumb.category || '') ? null : crumb,
    // Drop request data (URLs, headers, cookies) and scrub anything that looks like an email or key.
    beforeSend(event) {
      delete event.request;
      delete event.user;
      delete event.extra;
      if (event.contexts) delete event.contexts.trace;
      if (Array.isArray(event.breadcrumbs)) {
        event.breadcrumbs = event.breadcrumbs.map(crumb => ({
          category: crumb.category, level: crumb.level, message: clean(crumb.message)
        }));
      }
      if (event.message) event.message = clean(event.message);
      for (const item of event.exception?.values || []) {
        if (item.value) item.value = clean(item.value);
      }
      return event;
    }
  });
  // The app catches most errors and shows a toast, so report those too.
  const print = console.error;
  console.error = (...args) => {
    const error = args.find(a => a instanceof Error);
    if (error) Sentry.captureException(error);
    print.apply(console, args);
  };
};
