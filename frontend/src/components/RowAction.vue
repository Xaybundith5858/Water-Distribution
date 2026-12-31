<template>
  <!-- a labelled gap keeps the width of the button it stands for (an invisible copy), so word buttons line up row to row -->
  <v-btn v-if="ghost && labelled && tip && !xs" :prepend-icon="icon" variant="text" size="small" class="row-act-label row-act-hidden" aria-hidden="true" tabindex="-1">{{ tip }}</v-btn>
  <span v-else-if="ghost" class="row-act-ghost" :class="{ 'on-phone': labelOnPhone }" aria-hidden="true" />
  <!-- On a phone an icon alone is a guess, so the button says what it does -->
  <!-- `labelled`: a quiet text button on every screen, for columns where words read better than a row of icons -->
  <v-btn v-else-if="labelled && !xs" :prepend-icon="icon" :to="to" :href="href" :target="href ? '_blank' : undefined" :disabled="disabled" variant="text" size="small" class="row-act-label" :class="{ danger }" :color="danger ? undefined : 'primary'" @click.stop="$emit('click', $event)">{{ tip }}</v-btn>
  <v-btn v-else-if="(labelOnPhone || labelled) && xs" :prepend-icon="icon" :to="to" :href="href" :target="href ? '_blank' : undefined" :disabled="disabled" variant="tonal" size="small" class="row-act-text" :class="{ danger }" @click.stop="$emit('click', $event)">{{ tip }}</v-btn>
  <v-tooltip v-else :text="tip" location="top" open-delay="250">
    <template #activator="{ props: tipProps }">
      <v-btn v-bind="tipProps" :icon="icon" :to="to" :href="href" :target="href ? '_blank' : undefined" :disabled="disabled" :aria-label="tip"
        variant="text" size="small" class="row-act" :class="{ danger, link: href }" @click.stop="$emit('click', $event)" />
    </template>
  </v-tooltip>
</template>

<script setup>
// One icon-only button in a table row, named by a tooltip. `ghost` keeps the slot empty so the
// buttons of every row line up even when a row has fewer actions.
import { useDisplay } from 'vuetify';

const { xs } = useDisplay();
defineProps({
  icon: { type: String, default: '' },
  tip: { type: String, default: '' },
  to: { type: [String, Object], default: undefined },
  href: { type: String, default: undefined },
  disabled: { type: Boolean, default: false },
  danger: { type: Boolean, default: false },
  ghost: { type: Boolean, default: false },
  labelOnPhone: { type: Boolean, default: false },
  labelled: { type: Boolean, default: false },
});
defineEmits(['click']);
</script>
