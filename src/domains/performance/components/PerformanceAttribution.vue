<script setup>
import { PERFORMANCE_ATTRIBUTION } from '../labels'
</script>

<template>
  <p class="performance-attribution">{{ PERFORMANCE_ATTRIBUTION }}</p>
</template>

<style scoped>
.performance-attribution {
  font-size: 11px;
  line-height: 1.4;
  color: var(--color-text-faint);
}
</style>
