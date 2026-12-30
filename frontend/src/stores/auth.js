import { defineStore } from 'pinia';
import { api, getToken, setToken } from '@/api/http';
import { clearLookups } from '@/composables/useLookups';
import { clearListMemory } from '@/composables/useList';

export const useAuthStore = defineStore('auth', {
  state: () => ({ user: null, loaded: false, startError: null }),
  getters: {
    isLoggedIn: (s) => !!s.user,
    can: (s) => (code) => !!s.user?.permissions?.includes(code),
    displayName: (s) => s.user?.employee?.nickname || s.user?.username || '',
  },
  actions: {
    async login(username, password) {
      const { token, user } = await api('/auth/login', { method: 'POST', body: { username, password } });
      setToken(token);
      this.user = user;
      this.loaded = true;
    },
    // Called once before the first route; a stale token just means "not logged in". When the server cannot answer,
    // the token is kept and startError makes App.vue say so (a throw here left a blank page)
    async restore() {
      if (this.loaded) return;
      this.startError = null;
      if (getToken()) {
        try {
          this.user = (await api('/auth/me')).user;
        } catch (err) {
          if (err.status !== 401) {
            this.startError = err;
            return;
          }
          setToken(null);
        }
      }
      this.loaded = true;
    },
    logout() {
      setToken(null);
      clearLookups();
      clearListMemory();
      this.user = null;
    },
  },
});
