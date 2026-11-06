<template>
  <v-navigation-drawer v-model="drawer" :permanent="mdAndUp" width="248" class="sidebar">
    <div class="sidebar-brand">
      <div class="brand-mark"><v-icon icon="mdi-water" size="20" /></div>
      <div>
        <div class="brand-name">{{ t('app.name') }}</div>
        <div class="brand-sub">{{ t('app.subtitle') }}</div>
      </div>
    </div>

    <nav class="sidebar-nav">
      <template v-for="group in visibleGroups" :key="group.key">
        <div class="nav-group">{{ t(`nav.${group.key}`) }}</div>
        <router-link
          v-for="item in group.items"
          :key="item.name"
          :to="item.path"
          class="nav-item"
          :class="{ active: isActive(item) }"
          @click="!mdAndUp && (drawer = false)"
        >
          <v-icon :icon="item.icon" size="20" />
          <span>{{ t(item.titleKey) }}</span>
        </router-link>
      </template>
    </nav>
  </v-navigation-drawer>

  <v-app-bar flat height="60" class="topbar">
    <v-app-bar-nav-icon v-if="!mdAndUp" @click="drawer = !drawer" />
    <div class="topbar-title">{{ pageTitle }}</div>
    <v-spacer />
    <LanguageSwitcher class="mr-3 d-none d-sm-flex" />
    <v-menu location="bottom end">
      <template #activator="{ props }">
        <v-btn v-bind="props" variant="text" class="user-btn">
          <v-avatar size="30" color="primary" variant="tonal" class="mr-2">{{ initial }}</v-avatar>
          <span class="d-none d-sm-inline">{{ auth.displayName }}</span>
          <v-icon icon="mdi-chevron-down" size="18" class="ml-1" />
        </v-btn>
      </template>
      <v-list density="compact" min-width="200">
        <v-list-item :subtitle="auth.user?.roleName" :title="auth.user?.username" />
        <v-divider />
        <v-list-item class="d-sm-none">
          <LanguageSwitcher />
        </v-list-item>
        <v-list-item prepend-icon="mdi-logout" :title="t('common.logout')" @click="logout" />
      </v-list>
    </v-menu>
  </v-app-bar>

  <v-main class="main">
    <div class="page">
      <router-view />
    </div>
  </v-main>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useDisplay } from 'vuetify';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { NAV_GROUPS, NAV_ITEMS } from '@/router/nav';
import LanguageSwitcher from '@/components/LanguageSwitcher.vue';

const { t } = useI18n();
const { mdAndUp } = useDisplay();
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const drawer = ref(mdAndUp.value);

const visibleGroups = computed(() =>
  NAV_GROUPS.map((g) => ({
    key: g.key,
    items: g.items.map((name) => NAV_ITEMS.find((n) => n.name === name)).filter((n) => auth.can(n.permission)),
  })).filter((g) => g.items.length),
);

const pageTitle = computed(() => (route.meta.titleKey ? t(route.meta.titleKey) : ''));
const initial = computed(() => (auth.displayName || '?').slice(0, 1).toUpperCase());

function isActive(item) {
  return item.path === '/' ? route.path === '/' : route.path.startsWith(item.path);
}

function logout() {
  auth.logout();
  router.replace({ name: 'login' });
}
</script>

<style scoped>
.sidebar {
  background: var(--c-surface);
  border-right: 1px solid var(--c-border) !important;
}
.sidebar-brand {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  height: 60px;
  padding: 0 var(--sp-4);
  border-bottom: 1px solid var(--c-border);
}
.brand-mark {
  width: 32px;
  height: 32px;
  border-radius: var(--r-sm);
  background: var(--c-primary);
  color: #fff;
  display: grid;
  place-items: center;
}
.brand-name {
  font-weight: 600;
  color: var(--c-navy);
  line-height: 1.3;
}
.brand-sub {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
  line-height: 1.3;
}
.sidebar-nav {
  padding: var(--sp-2) var(--sp-3) var(--sp-6);
}
.nav-group {
  font-size: var(--fs-xs);
  font-weight: 500;
  color: var(--c-text-muted);
  padding: var(--sp-4) var(--sp-3) var(--sp-1);
}
.nav-item {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  padding: var(--sp-2) var(--sp-3);
  border-radius: var(--r-sm);
  color: var(--c-text);
  text-decoration: none;
  font-size: var(--fs-sm);
  line-height: 1.6;
}
.nav-item .v-icon {
  color: var(--c-text-muted);
}
.nav-item:hover {
  background: var(--c-bg);
}
.nav-item:focus-visible {
  outline: 2px solid var(--c-primary);
  outline-offset: -2px;
}
.nav-item.active {
  background: var(--c-primary-soft);
  color: var(--c-primary);
  font-weight: 500;
}
.nav-item.active .v-icon {
  color: var(--c-primary);
}
.topbar {
  background: var(--c-surface) !important;
  border-bottom: 1px solid var(--c-border);
}
.topbar-title {
  font-size: var(--fs-lg);
  font-weight: 600;
  color: var(--c-navy);
  padding-left: var(--sp-4);
}
.user-btn {
  font-size: var(--fs-sm);
}
.main {
  background: var(--c-bg);
}
.page {
  padding: var(--sp-6);
}
@media (max-width: 600px) {
  .page {
    padding: var(--sp-4);
  }
}
</style>
