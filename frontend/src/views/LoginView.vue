<template>
  <div class="login-page">
    <aside class="login-brand">
      <div class="brand">
        <div class="brand-mark"><v-icon icon="mdi-water" size="24" /></div>
        <div>
          <div class="brand-name">{{ t('app.name') }}</div>
          <div class="brand-sub">{{ t('app.subtitle') }}</div>
        </div>
      </div>
      <div class="brand-copy">
        <p class="tagline">{{ t('login.tagline') }}</p>
        <ul>
          <li v-for="k in ['sales', 'payments', 'production', 'money']" :key="k">
            <v-icon icon="mdi-check-circle-outline" size="18" />{{ t(`nav.${k}`) }}
          </li>
        </ul>
      </div>
    </aside>

    <main class="login-main">
      <div class="login-top"><LanguageSwitcher /></div>
      <div class="login-form">
        <div class="brand mobile-brand">
          <div class="brand-mark"><v-icon icon="mdi-water" size="22" /></div>
          <div>
            <div class="brand-name">{{ t('app.name') }}</div>
            <div class="brand-sub">{{ t('app.subtitle') }}</div>
          </div>
        </div>
        <h1 class="login-title">{{ t('login.title') }}</h1>
        <p class="text-muted login-hint">{{ t('login.hint') }}</p>

        <v-alert v-if="error" type="error" class="mb-4" density="compact">{{ error }}</v-alert>

        <v-form ref="form" :disabled="loading" @submit.prevent="submit">
          <label class="field-label" for="username">{{ t('login.username') }}</label>
          <v-text-field
            id="username"
            v-model="username"
            density="comfortable"
            autocomplete="username"
            autofocus
            :rules="[required]"
            prepend-inner-icon="mdi-account-outline"
          />
          <label class="field-label" for="password">{{ t('login.password') }}</label>
          <v-text-field
            id="password"
            v-model="password"
            density="comfortable"
            :type="showPassword ? 'text' : 'password'"
            autocomplete="current-password"
            :rules="[required]"
            prepend-inner-icon="mdi-lock-outline"
          >
            <!-- a real button: 40px to tap, named for screen readers -->
            <template #append-inner>
              <v-btn :icon="showPassword ? 'mdi-eye-off-outline' : 'mdi-eye-outline'" variant="text" size="small" class="pw-eye" :aria-label="t(showPassword ? 'ux.hidePassword' : 'ux.showPassword')" :aria-pressed="showPassword" @click="showPassword = !showPassword" />
            </template>
          </v-text-field>
          <v-btn type="submit" color="primary" variant="flat" size="large" block :loading="loading" class="mt-2">
            {{ t('login.submit') }}
          </v-btn>
        </v-form>
      </div>
    </main>
  </div>
</template>

<script setup>
import { nextTick, ref } from 'vue';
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
  if (!valid) {
    // on to the first empty box, so typing can go on at once
    document.getElementById(username.value ? 'password' : 'username')?.focus();
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    await auth.login(username.value, password.value);
    const redirect = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/') ? route.query.redirect : '/';
    router.replace(redirect);
  } catch (err) {
    error.value = err.status === 401 ? t('login.invalid') : err.status === 429 ? t('login.locked') : err.status === 0 ? t('login.network') : err.message;
    // a wrong password is the usual case: back on the password, selected, so it is typed again at once
    if (err.status === 401) nextTick(() => { const pw = document.getElementById('password'); pw?.focus(); pw?.select(); });
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.login-page {
  min-height: 100vh;
  display: grid;
  grid-template-columns: minmax(360px, 44%) 1fr;
  background: var(--c-surface);
}
.login-brand {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: var(--sp-8) 48px 48px;
  color: #e3f4f7;
  background:
    radial-gradient(120% 80% at 0% 0%, rgba(26, 163, 184, 0.2), transparent 60%),
    linear-gradient(165deg, #0b6e85 0%, #084f60 55%, #063a47 100%);
}
.brand {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
}
.brand-mark {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  color: #fff;
  background: rgba(255, 255, 255, 0.14);
  border: 1px solid rgba(255, 255, 255, 0.22);
}
.brand-name {
  font-size: var(--fs-lg);
  font-weight: 600;
  color: #fff;
  line-height: 1.3;
}
.brand-sub {
  font-size: var(--fs-sm);
  color: #fff;
  line-height: 1.4;
}
.brand-copy .tagline {
  text-wrap: pretty;
  font-size: 26px;
  font-weight: 600;
  line-height: 1.45;
  color: #fff;
  margin: 0 0 var(--sp-5);
  max-width: 420px;
}
.brand-copy ul {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  gap: var(--sp-2);
}
.brand-copy li {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  font-size: var(--fs-md);
  color: rgba(227, 244, 247, 0.9);
}
.login-main {
  display: flex;
  flex-direction: column;
  padding: var(--sp-5) var(--sp-6);
}
.login-top {
  display: flex;
  justify-content: flex-end;
}
.login-form {
  width: 100%;
  max-width: 380px;
  margin: auto;
  padding-bottom: 8vh;
}
.mobile-brand {
  display: none;
  margin-bottom: var(--sp-6);
}
.mobile-brand .brand-mark {
  background: linear-gradient(160deg, #1aa3b8, var(--c-primary));
  border: none;
}
.mobile-brand .brand-name {
  color: var(--c-navy);
}
.mobile-brand .brand-sub {
  color: var(--c-text-muted);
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
  font-weight: 500;
  color: var(--c-text);
}
@media (max-width: 900px) {
  .login-page {
    grid-template-columns: 1fr;
    background: var(--c-bg);
  }
  .login-brand {
    display: none;
  }
  .mobile-brand {
    display: flex;
  }
  .login-form {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--r-md);
    padding: var(--sp-6);
    margin-top: var(--sp-8);
  }
}
</style>
