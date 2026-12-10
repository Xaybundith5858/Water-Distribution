import { useI18n } from 'vue-i18n';

// Business error codes from the API get a translated message; other 400/409s get a general Lao one
export function useApiError() {
  const { t, te } = useI18n();
  return (err) => {
    if (!err) return '';
    if (err.code === 'NETWORK') return t('errors.NETWORK');
    if (te(`errors.${err.code}`)) {
      const d = err.details || {};
      // Tank counts below zero read as 0 ("only 0 empties"); the guard's numbers come with the error
      const tanks = (x) => (x == null ? x : Math.max(0, x).toLocaleString('en-US'));
      return t(`errors.${err.code}`, {
        max: d.max, owed: d.owed?.toLocaleString('en-US'), balance: d.balance?.toLocaleString('en-US'), stock: d.stock, left: d.left, run_no: d.run_no, name: d.name,
        qty: tanks(d.qty), empty: tanks(d.empty), full: tanks(d.full), at_plant: tanks(d.at_plant), stored: tanks(d.stored), ready: tanks(d.ready), unwashed: tanks(d.unwashed),
      });
    }
    if (err.status === 403) return t('errors.FORBIDDEN');
    // A server fault never shows its raw English text
    if (err.status >= 500) return t('errors.SERVER_ERROR');
    // Checks without their own code: a plain Lao message; the server's English text stays in the console for support
    if (err.status === 409 || err.status === 400) {
      console.warn('[api]', err.status, err.code, err.message);
      return t(err.status === 409 ? 'errors.CONFLICT' : 'errors.BAD_REQUEST');
    }
    return err.message || t('errors.UNKNOWN');
  };
}
