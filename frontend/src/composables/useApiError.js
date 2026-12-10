import { useI18n } from 'vue-i18n';

// Business error codes from the API get a translated message; anything else shows the server text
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
        owed: d.owed?.toLocaleString('en-US'), balance: d.balance?.toLocaleString('en-US'), stock: d.stock, left: d.left, run_no: d.run_no, name: d.name,
        qty: tanks(d.qty), empty: tanks(d.empty), full: tanks(d.full), at_plant: tanks(d.at_plant), stored: tanks(d.stored), ready: tanks(d.ready), unwashed: tanks(d.unwashed),
      });
    }
    if (err.status === 403) return t('errors.FORBIDDEN');
    // A server fault never shows its raw English text
    if (err.status >= 500) return t('errors.SERVER_ERROR');
    return err.message || t('errors.UNKNOWN');
  };
}
