<script setup>
import { computed } from 'vue';

const props = defineProps({
  line: { type: Object, required: true },
  small: { type: Boolean, default: false },
  active: { type: Boolean, default: false },
});
const code = computed(() => {
  const map = { CP: '昌平', FS: '房山', YF: '燕房', YZ: '亦庄', T1: 'T1', XJ: '西郊', CA: '机场', DA: '大兴机场', S1: 'S1' };
  return map[props.line.id] || props.line.id;
});
</script>

<template>
  <span
    class="line-chip"
    :class="{ 'is-small': small, 'is-active': active, 'is-long': code.length > 2 }"
    :style="{ background: line.color, color: line.fg }"
    :title="line.name"
  >
    {{ small ? code : line.shortName }}
  </span>
</template>
