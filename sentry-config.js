/* Error reports only (Sentry). No screen recording and no message contents. */
window.sentryOnLoad = function () {
  Sentry.init({
    sendDefaultPii: false,
    tracesSampleRate: 0,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    // Click and console trails can contain friends' names or message text.
    beforeBreadcrumb: crumb => /^(ui\.|console)/.test(crumb.category || '') ? null : crumb
  });
  // The app catches most errors and shows a toast, so report those too.
  const print = console.error;
  console.error = (...args) => {
    const error = args.find(a => a instanceof Error);
    if (error) Sentry.captureException(error);
    print.apply(console, args);
  };
};
