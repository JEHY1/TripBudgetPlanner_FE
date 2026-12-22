<script setup lang="ts">
/**
 * 데스크톱(≥768px)에서는 시안과 같은 360×800 휴대폰 프레임 안에,
 * 모바일에서는 프레임 없이 전체 화면으로 앱을 보여준다.
 */
/** `blocked`면 화면과 시트를 누르거나 초점을 옮길 수 없다. */
withDefaults(defineProps<{ blocked?: boolean }>(), { blocked: false })
</script>

<template>
  <div class="stage">
    <div class="device">
      <div class="status-bar" aria-hidden="true">
        <span>9:41</span>
        <span class="status-icons">
          <span class="signal" />
          <span class="battery"><span /></span>
        </span>
      </div>
      <div class="screen" :inert="blocked || undefined">
        <slot />
        <!-- 바텀시트·토스트가 Teleport 되는 레이어 -->
        <div id="overlay-root" class="overlay-root" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.stage {
  min-height: 100vh;
  min-height: 100dvh;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding: 40px 16px;
}

.device {
  --status-height: 28px;
  position: relative;
  flex: none;
  width: 360px;
  height: 800px;
  border-radius: 36px;
  overflow: hidden;
  background: var(--color-bg);
  box-shadow:
    0 0 0 8px #17201d,
    0 30px 60px rgba(0, 0, 0, 0.18);
}

.status-bar {
  position: absolute;
  inset: 0 0 auto;
  height: var(--status-height);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 22px;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text);
  background: var(--color-bg);
  z-index: 60;
}
.status-icons {
  display: flex;
  gap: 5px;
  align-items: center;
}
.signal {
  width: 16px;
  height: 10px;
  border-radius: 2px;
  background: var(--color-text);
  opacity: 0.85;
}
.battery {
  width: 22px;
  height: 11px;
  border-radius: 3px;
  border: 1.5px solid var(--color-text);
  padding: 1px;
  display: flex;
}
.battery > span {
  flex: 1;
  background: var(--color-text);
  border-radius: 1px;
}

.screen {
  position: absolute;
  inset: var(--status-height) 0 0;
  overflow: hidden;
}
.overlay-root {
  position: absolute;
  inset: 0;
  z-index: 80;
  pointer-events: none;
}
.overlay-root > :deep(*) {
  pointer-events: auto;
}

/* 모바일: 프레임 없이 전체 화면 */
@media (max-width: 767px) {
  :global(body) {
    background: var(--color-bg);
  }
  .stage {
    padding: 0;
  }
  .device {
    --status-height: 0px;
    width: 100%;
    height: 100vh;
    height: 100dvh;
    border-radius: 0;
    box-shadow: none;
  }
  .status-bar {
    display: none;
  }
}
</style>
