import { defineStore } from 'pinia';

// One snackbar for the whole app: success after a save, or an error that is not tied to a form
export const useNotifyStore = defineStore('notify', {
  state: () => ({ show: false, text: '', color: 'success' }),
  actions: {
    success(text) {
      Object.assign(this, { show: true, text, color: 'success' });
    },
    error(text) {
      Object.assign(this, { show: true, text, color: 'error' });
    },
  },
});
