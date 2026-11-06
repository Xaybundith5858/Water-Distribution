<template>
  <div class="login-page">
    <div class="login-top">
      <LanguageSwitcher />
    </div>

    <main class="login-main">
      <div class="brand">
        <div class="brand-mark"><v-icon icon="mdi-water" size="26" /></div>
        <div>
          <div class="brand-name">{{ t('app.name') }}</div>
          <div class="brand-sub">{{ t('app.subtitle') }}</div>
        </div>
      </div>

      <v-card class="login-card" :disabled="loading">
        <h1 class="login-title">{{ t('login.title') }}</h1>
        <p class="text-muted login-hint">{{ t('login.hint') }}</p>

        <v-alert v-if="error" type="error" class="mb-4" density="compact">{{ error }}</v-alert>

        <v-form ref="form" @submit.prevent="submit">
          <label class="field-label" for="username">{{ t('login.username') }}</label>
          <v-text-field
            id="username"
            v-model="username"
            autocomplete="username"
            autofocus
            :rules="[required]"
            prepend-inner-icon="mdi-account-outline"
          />
          <label class="field-label" for="password">{{ t('login.password') }}</label>
          <v-text-field
            id="password"
            v-model="password"
            :type="showPassword ? 'text' : 'password'"
            autocomplete="current-password"
            :rules="[required]"
            prepend-inner-icon="mdi-lock-outline"
            :append-inner-icon="showPassword ? 'mdi-eye-off-outline' : 'mdi-eye-outline'"
            @click:append-inner="showPassword = !showPassword"
          />
          <v-btn type="submit" color="primary" size="large" block :loading="loading" class="mt-2">
            {{ t('login.submit') }}
          </v-btn>
        </v-form>
      </v-card>
    </main>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import LanguageSwitcher from '@/components/LanguageSwitcher.vue';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();

const form = ref(null);
const username = ref('');
const password = ref('');
const showPassword = ref(false);
const loading = ref(false);
const error = ref('');

const required = (v) => !!v || t('login.required');

async function submit() {
  const { valid } = await form.value.validate();
  if (!valid) return;
  loading.value = true;
  error.value = '';
  try {
    await auth.login(username.value, password.value);
    const redirect = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/') ? route.query.redirect : '/';
    router.replace(redirect);
  } catch (err) {
    error.value = err.status === 401 ? t('login.invalid') : err.status === 429 ? t('login.locked') : err.status === 0 ? t('login.network') : err.message;
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.login-page {
  min-height: 100vh;
  background: var(--c-bg);
  display: flex;
  flex-direction: column;
}
.login-top {
  display: flex;
  justify-content: flex-end;
  padding: var(--sp-4) var(--sp-6);
}
.login-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: var(--sp-4) var(--sp-4) 12vh;
}
.brand {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  margin-bottom: var(--sp-6);
}
.brand-mark {
  width: 44px;
  height: 44px;
  border-radius: var(--r-md);
  background: var(--c-primary);
  color: #fff;
  display: grid;
  place-items: center;
}
.brand-name {
  font-size: var(--fs-lg);
  font-weight: 600;
  color: var(--c-navy);
  line-height: 1.3;
}
.brand-sub {
  font-size: var(--fs-sm);
  color: var(--c-text-muted);
  line-height: 1.4;
}
.login-card {
  width: 100%;
  max-width: 400px;
  padding: var(--sp-8);
  border-color: var(--c-border) !important;
}
.login-title {
  font-size: var(--fs-xl);
  font-weight: 600;
  color: var(--c-navy);
  margin: 0;
  line-height: 1.4;
}
.login-hint {
  font-size: var(--fs-sm);
  margin: var(--sp-1) 0 var(--sp-6);
}
.field-label {
  display: block;
  font-size: var(--fs-sm);
  font-weight: 500;
  margin-bottom: var(--sp-1);
}
@media (max-width: 600px) {
  .login-card {
    padding: var(--sp-6);
  }
}
</style>
