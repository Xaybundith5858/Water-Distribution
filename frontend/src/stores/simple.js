import { defineStore } from 'pinia';
import { useAuthStore } from './auth';

// Simple view: a home page with a few big buttons, a short menu and a three-step sale. It only hides things;
// rights and rules are the same. Remembered per account on this device (localStorage).
const keyOf = (id) => `simple:${id}`;

export const useSimpleStore = defineStore('simple', {
  state: () => ({ saved: {} }),
  getters: {
    on(s) {
      const id = useAuthStore().user?.id;
      if (!id) return false;
      if (id in s.saved) return s.saved[id];
      try {
        return localStorage.getItem(keyOf(id)) === '1';
      } catch {
        return false;
      }
    },
  },
  actions: {
    set(on) {
      const id = useAuthStore().user?.id;
      if (!id) return;
      this.saved[id] = on;
      try {
        localStorage.setItem(keyOf(id), on ? '1' : '0');
      } catch {
        /* storage blocked: kept until reload */
      }
    },
  },
});
