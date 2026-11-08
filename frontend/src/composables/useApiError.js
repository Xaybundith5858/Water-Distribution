import { useI18n } from 'vue-i18n';

// Business error codes from the API get a translated message; anything else shows the server text
export function useApiError() {
  const { t, te } = useI18n();
  return (err) => {
    if (!err) return '';
    if (err.code === 'NETWORK') return t('errors.NETWORK');
    if (te(`errors.${err.code}`)) {
      const d = err.details || {};
      return t(`errors.${err.code}`, { owed: d.owed?.toLocaleString('en-US'), balance: d.balance?.toLocaleString('en-US'), stock: d.stock, left: d.left, run_no: d.run_no, name: d.name });
    }
    if (err.status === 403) return t('errors.FORBIDDEN');
    return err.message || t('errors.UNKNOWN');
  };
}
