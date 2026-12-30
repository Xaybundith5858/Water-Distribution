<template>
  <SimpleHome v-if="simple.on" />
  <DashboardView v-else />
</template>

<script setup>
// "/" is the big-button home in the simple view, the full dashboard otherwise (always at /overview too)
import { defineAsyncComponent } from 'vue';
import { useSimpleStore } from '@/stores/simple';
import DashboardView from './DashboardView.vue';

const SimpleHome = defineAsyncComponent(() => import('./SimpleHome.vue'));
const simple = useSimpleStore();
</script>
