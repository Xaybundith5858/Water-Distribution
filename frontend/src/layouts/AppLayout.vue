<template>
  <!-- keyboard users jump past the menu straight to the page -->
  <a href="#main-content" class="skip-link">{{ t('ux.skipToContent') }}</a>
  <v-navigation-drawer v-model="drawer" :permanent="mdAndUp" width="244" class="sidebar">
    <div class="sidebar-brand">
      <div class="brand-mark"><v-icon icon="mdi-water" size="20" /></div>
      <div>
        <div class="brand-name">{{ t('app.name') }}</div>
        <div class="brand-sub">{{ t('app.subtitle') }}</div>
      </div>
      <!-- phones and tablets: a visible way out of the menu besides tapping outside it -->
      <v-btn v-if="!mdAndUp" icon="mdi-close" variant="text" size="small" class="drawer-close" :aria-label="t('common.close')" @click="drawer = false" />
    </div>

    <nav class="sidebar-nav">
      <template v-for="group in shownGroups" :key="group.key">
        <!-- simple view: the daily pages, then everything else behind one button -->
        <button v-if="group.key === 'more'" type="button" class="nav-item nav-more" :aria-expanded="moreOpen" @click="moreOpen = !moreOpen">
          <v-icon icon="mdi-dots-horizontal" size="20" />
          <span>{{ t('simple.otherMenus') }}</span>
          <v-icon :icon="moreOpen ? 'mdi-chevron-up' : 'mdi-chevron-down'" size="18" class="ml-auto" />
        </button>
        <div v-else-if="group.key !== 'simple'" class="nav-group">{{ t(`nav.${group.key}`) }}</div>
        <router-link
          v-for="item in group.key === 'more' && !moreOpen ? [] : group.items"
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
    <!-- language at the foot of the phone menu, where people look for settings -->
    <div v-if="!mdAndUp" class="drawer-lang"><LanguageSwitcher /></div>
  </v-navigation-drawer>

  <v-app-bar flat height="64" class="topbar">
    <v-app-bar-nav-icon v-if="!mdAndUp" :aria-label="t('ux.menu')" :aria-expanded="drawer" @click="drawer = !drawer" />
    <nav class="crumb" :aria-label="t('app.name')">
      <span class="d-none d-sm-inline">{{ groupTitle }}</span>
      <v-icon v-if="pageTitle" icon="mdi-chevron-right" size="16" class="d-none d-sm-inline" />
      <b>{{ pageTitle }}</b>
    </nav>
    <v-spacer />
    <LanguageSwitcher class="mr-3 d-none d-sm-flex" />
    <v-menu location="bottom end">
      <template #activator="{ props }">
        <v-btn v-bind="props" variant="text" class="user-btn">
          <v-avatar size="32" color="primary" variant="tonal" class="mr-2 user-avatar">{{ initial }}</v-avatar>
          <span class="d-none d-sm-flex user-text">
            <span>{{ auth.displayName }}</span>
            <small>{{ auth.user?.roleName }}</small>
          </span>
          <v-icon icon="mdi-chevron-down" size="18" class="ml-1" />
        </v-btn>
      </template>
      <v-list density="compact" min-width="200">
        <v-list-item :subtitle="auth.user?.roleName" :title="auth.user?.username" />
        <v-divider />
        <v-list-item class="d-sm-none">
          <LanguageSwitcher />
        </v-list-item>
        <v-list-item :prepend-icon="simple.on ? 'mdi-view-dashboard-outline' : 'mdi-gesture-tap-button'" :title="simple.on ? t('simple.turnOff') : t('simple.turnOn')" @click="toggleSimple" />
        <v-list-item prepend-icon="mdi-book-open-variant-outline" :title="t('common.manual')" href="/api/manual.pdf" target="_blank" rel="noopener" />
        <v-list-item prepend-icon="mdi-logout" :title="t('common.logout')" @click="logout" />
      </v-list>
    </v-menu>
  </v-app-bar>

  <v-main class="main">
    <div id="main-content" class="page" tabindex="-1">
      <router-view />
    </div>
  </v-main>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { useSimpleStore } from '@/stores/simple';
import { NAV_GROUPS, NAV_ITEMS } from '@/router/nav';
import LanguageSwitcher from '@/components/LanguageSwitcher.vue';

const { t } = useI18n();
const { mdAndUp } = useDisplay();
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
// N opens a new sale from any page (the most frequent job), unless the user is typing or a dialog is open
function onShortcut(e) {
  if (e.key !== 'n' && e.key !== 'N') return;
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
  if (document.querySelector('.v-overlay--active .v-card')) return;
  if (!auth.can('sales.create')) return;
  e.preventDefault();
  router.push({ name: 'sales', query: { new: '1' } });
}
onMounted(() => window.addEventListener('keydown', onShortcut));
onBeforeUnmount(() => window.removeEventListener('keydown', onShortcut));
const drawer = ref(mdAndUp.value);

const visibleGroups = computed(() =>
  NAV_GROUPS.map((g) => ({
    key: g.key,
    items: g.items.map((name) => NAV_ITEMS.find((n) => n.name === name)).filter((n) => auth.can(n.permission)),
  })).filter((g) => g.items.length),
);

// Simple view: home and the four daily pages stay in sight, the rest opens under "other menus"
const simple = useSimpleStore();
const DAILY = ['sales', 'delivery', 'payments', 'customers'];
const shownGroups = computed(() => {
  if (!simple.on) return visibleGroups.value;
  const items = visibleGroups.value.flatMap((g) => g.items);
  const home = items.filter((n) => n.name === 'dashboard');
  return [
    { key: 'simple', items: [...home.map((n) => ({ ...n, icon: 'mdi-home-outline', titleKey: 'simple.home' })), ...items.filter((n) => DAILY.includes(n.name))] },
    { key: 'more', items: [...home.map((n) => ({ ...n, name: 'overview', path: '/overview' })), ...items.filter((n) => n.name !== 'dashboard' && !DAILY.includes(n.name))] },
  ].filter((g) => g.items.length);
});
// open by itself on a page that lives there, so the current page is always marked in the menu
const moreOpen = ref(false);
watch([() => route.path, () => simple.on], () => {
  moreOpen.value = !!shownGroups.value.find((g) => g.key === 'more')?.items.some(isActive);
}, { immediate: true });
function toggleSimple() {
  simple.set(!simple.on);
  router.push('/');
}

// the 404 and forbidden pages have no menu title: they name themselves, so the trail never ends in a bare ›
const ERROR_TITLE = { 'not-found': 'error.notFound', forbidden: 'error.forbidden' };
const pageTitle = computed(() => (simple.on && route.name === 'dashboard' ? t('simple.home') : route.meta.titleKey ? t(route.meta.titleKey) : ERROR_TITLE[route.name] ? t(ERROR_TITLE[route.name]) : ''));
const groupTitle = computed(() => {
  const group = NAV_GROUPS.find((g) => g.items.includes(route.meta.navName || route.name));
  return group ? t(`nav.${group.key}`) : t('app.name');
});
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
  background: var(--c-sidebar) !important;
  border-right: 1px solid var(--c-border) !important;
}
.sidebar-brand {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  height: var(--topbar-h);
  padding: 0 var(--sp-5);
}
.drawer-close {
  margin-left: auto;
  margin-right: calc(var(--sp-2) * -1);
}
.drawer-lang {
  padding: var(--sp-3) var(--sp-5) calc(var(--sp-6) + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--c-border);
}
.brand-mark {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: linear-gradient(160deg, #1aa3b8, var(--c-primary));
  color: #fff;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.brand-name {
  font-weight: 600;
  color: var(--c-navy);
  line-height: 1.25;
}
.brand-sub {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
  line-height: 1.3;
}
.sidebar-nav {
  padding: 0 var(--sp-3) var(--sp-6);
}
.nav-group {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
  padding: var(--sp-4) var(--sp-3) var(--sp-1);
}
.nav-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  padding: 7px var(--sp-3);
  margin-bottom: 2px;
  border-radius: var(--r-sm);
  color: #33415a;
  text-decoration: none;
  font-size: var(--fs-md);
  line-height: 1.6;
}
@media (max-width: 959px) {
  .nav-item {
    min-height: 44px; /* touch drawer on phones and tablets */
  }
}
.nav-more {
  width: 100%;
  border: 0;
  background: none;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}
.nav-item .v-icon {
  color: var(--c-text-faint);
}
.nav-item:hover {
  background: var(--c-hover);
}
.nav-item:focus-visible {
  outline: 2px solid var(--c-primary);
  outline-offset: -2px;
}
.nav-item.active {
  background: var(--c-primary-soft);
  color: var(--c-primary-hover);
  font-weight: 500;
}
.nav-item.active .v-icon {
  color: var(--c-primary);
}
.nav-item.active::before {
  content: '';
  position: absolute;
  left: calc(-1 * var(--sp-3));
  top: 8px;
  bottom: 8px;
  width: 3px;
  border-radius: 0 3px 3px 0;
  background: var(--c-primary);
}
.topbar {
  background: var(--c-surface) !important;
  border-bottom: 1px solid var(--c-border);
}
.topbar :deep(.v-toolbar__content) {
  padding-right: var(--sp-5);
}
.crumb {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-left: var(--sp-7);
  font-size: var(--fs-sm);
  color: var(--c-text-muted);
  min-width: 0;
}
.crumb b {
  color: var(--c-text);
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.user-btn {
  height: 44px !important;
  padding: 0 var(--sp-2) !important;
}
.user-avatar {
  font-weight: 600;
}
.user-text {
  flex-direction: column;
  align-items: flex-start;
  font-size: var(--fs-sm);
  line-height: 1.25;
}
.user-text small {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
}
.main {
  background: var(--c-bg);
}
/* paper is white: the grey page colour stays on screen */
@media print {
  .main {
    background: #fff;
  }
}
.page {
  padding: var(--sp-6) var(--sp-7) var(--sp-8);
}
@media (max-width: 960px) {
  .crumb {
    padding-left: var(--sp-1);
  }
}
@media (max-width: 600px) {
  .page {
    padding: var(--sp-4);
  }
}
</style>
