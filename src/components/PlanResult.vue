<script setup>
import { computed, ref, watch } from 'vue';
import { ArrowRight, Clock3, ChevronDown, ChevronUp, Repeat2, Navigation, Footprints, Info, Route } from 'lucide-vue-next';
import LineChip from './LineChip.vue';
import { formatDuration } from '../lib/search.js';

const props = defineProps({
  plans: { type: Array, required: true },
  activeIndex: { type: Number, default: 0 },
  compact: { type: Boolean, default: false },
});
const emit = defineEmits(['select-plan']);
const expanded = ref(new Set());
const plan = computed(() => props.plans[props.activeIndex] || props.plans[0]);
const lineById = computed(() => new Map());
const stopKey = (planIndex, tourIndex) => `${planIndex}:${tourIndex}`;
function toggleStops(i) {
  const key = stopKey(props.activeIndex, i);
  const next = new Set(expanded.value);
  next.has(key) ? next.delete(key) : next.add(key);
  expanded.value = next;
}
watch(() => props.activeIndex, () => { expanded.value = new Set(); });
watch(() => props.plans, () => { expanded.value = new Set(); });

function modeLabel(p, i) {
  if (p.label) return p.label;
  return i === 0 ? '推荐' : '备选';
}
</script>

<template>
  <div v-if="plan" class="plan-result">
    <div class="plan-tabs" role="tablist" aria-label="路线方案">
      <button
        v-for="(p, i) in plans"
        :key="p.signature"
        type="button"
        role="tab"
        class="plan-tab"
        :class="{ 'is-active': i === activeIndex, 'is-fastest': p.isFastest }"
        :aria-selected="i === activeIndex"
        @click="$emit('select-plan', i)"
      >
        <span class="plan-tab-label">{{ modeLabel(p, i) }}</span>
        <span class="plan-tab-time">{{ p.minutes }}<small>分</small></span>
      </button>
    </div>

    <div class="plan-summary">
      <div class="plan-summary-main">
        <Clock3 :size="15" />
        <strong>{{ formatDuration(plan.minutes) }}</strong>
        <span v-if="plan.transfers === 0" class="plan-summary-dot">·</span>
        <span v-if="plan.transfers === 0">直达</span>
        <span v-else class="plan-summary-dot">·</span>
        <span v-if="plan.transfers > 0">换乘 {{ plan.transfers }} 次</span>
      </div>
      <div class="plan-fare">
        <template v-if="plan.fare != null">
          <span class="plan-fare-amount"><i>¥</i>{{ plan.fare }}</span>
          <span class="plan-fare-note">{{ plan.fareNote }}</span>
        </template>
        <span v-else class="plan-fare-note">{{ plan.fareNote }}</span>
      </div>
    </div>
    <div class="plan-meta-row">
      <span><Route :size="12" /> 约 {{ plan.km }} 公里</span>
      <span>途经 {{ plan.tour.filter(t => t.type === 'ride').reduce((s, t) => s + t.stops.length - 2, 0) }} 站</span>
      <span>{{ plan.linesUsed.length }} 条线路</span>
    </div>

    <ol class="plan-steps">
      <li v-for="(part, i) in plan.tour" :key="i" class="plan-step" :class="`plan-step--${part.type}`">
        <template v-if="part.type === 'ride'">
          <div class="plan-step-marker">
            <LineChip :line="part.line" />
            <span v-if="i < plan.tour.length - 1" class="plan-step-connector" :style="{ background: part.line.color }"></span>
          </div>
          <div class="plan-step-body">
            <div class="plan-step-head">
              <strong>乘坐{{ part.line.shortName }}</strong>
              <span class="plan-step-time">{{ formatDuration(part.minutes) }}</span>
            </div>
            <div class="plan-step-sub">
              开往 <b>{{ part.stops[part.stops.length - 1] }}</b> 方向 · 乘坐 {{ part.stationsCount }} 站
            </div>
            <div class="plan-step-terminal">
              <span>{{ part.from }}</span>
              <ArrowRight :size="12" />
              <span>{{ part.to }}</span>
              <button
                type="button"
                class="stops-toggle"
                :aria-expanded="expanded.has(stopKey(activeIndex, i))"
                @click="toggleStops(i)"
              >
                途经站点
                <ChevronUp v-if="expanded.has(stopKey(activeIndex, i))" :size="13" />
                <ChevronDown v-else :size="13" />
              </button>
            </div>
            <div v-if="expanded.has(stopKey(activeIndex, i))" class="stops-chain">
              <template v-for="(stop, si) in part.stops" :key="si">
                <span class="stop-node" :class="{ 'is-end': si === 0 || si === part.stops.length - 1 }">{{ stop }}</span>
                <ArrowRight v-if="si < part.stops.length - 1" :size="10" />
              </template>
            </div>
          </div>
        </template>
        <template v-else>
          <div class="plan-step-marker">
            <span class="transfer-marker" :class="`transfer-marker--${part.type}`">
              <Footprints v-if="part.type === 'walk'" :size="13" />
              <Repeat2 v-else :size="13" />
            </span>
          </div>
          <div class="plan-step-body plan-step-body--transfer">
            <div class="plan-step-head">
              <strong>{{ part.title }}</strong>
              <span class="plan-step-time">{{ formatDuration(part.minutes) }}</span>
            </div>
            <div class="plan-step-sub">{{ part.detail }}</div>
          </div>
        </template>
      </li>
    </ol>
    <div class="plan-footnote">
      <Info :size="12" />
      时间为线路图估算，不含候车；票价为规则估算，请以现场为准。
    </div>
  </div>
</template>
