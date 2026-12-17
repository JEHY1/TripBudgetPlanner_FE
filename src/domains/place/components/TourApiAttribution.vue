<script setup lang="ts">
import { TOURAPI_ATTRIBUTION } from '../attribution'
</script>

<template>
  <p class="tourapi-attribution">{{ TOURAPI_ATTRIBUTION }}</p>
</template>

<style scoped>
.tourapi-attribution {
  font-size: 11px;
  line-height: 1.4;
  color: var(--color-text-faint);
}
</style>
