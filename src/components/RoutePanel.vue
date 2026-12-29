<script setup>
import { computed } from 'vue';
import { ArrowUpDown, X, Dot, ArrowRight, MapPin, TrainFront, Search, MoveRight, Route, Repeat2 } from 'lucide-vue-next';
import PlanResult from './PlanResult.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  cityName: { type: String, default: '北京' },
  stats: { type: Object, default: () => ({ lines: 0, stations: 0 }) },
  emptyTitle: { type: String, default: '规划你的出行' },
  origin: { type: String, default: null },
  destination: { type: String, default: null },
  originStation: { type: Object, default: null },
  destinationStation: { type: Object, default: null },
  plans: { type: Array, default: () => [] },
  activeIndex: { type: Number, default: 0 },
  error: { type: String, default: '' },
});
const emit = defineEmits(['close', 'pick', 'swap', 'clear', 'select-plan']);

const canPlan = computed(() => !!props.origin && !!props.destination);
const inputs = [
  { key: 'origin', label: '起点', text: '选择出发站', station: null },
];
</script>

<template>
  <aside v-if="open" class="route-panel" aria-label="路线规划">
    <header class="route-panel-head">
      <div>
        <span class="eyebrow">TRIP PLANNER</span>
        <h1>路线查询</h1>
      </div>
      <button type="button" class="icon-btn" aria-label="关闭路线查询" @click="$emit('close')"><X :size="19" /></button>
    </header>

    <div class="route-form">
      <div class="route-fields">
        <div class="route-rail" aria-hidden="true">
          <span class="route-rail-dot origin-dot"></span>
          <span class="route-rail-line"></span>
          <span class="route-rail-dot dest-dot"></span>
        </div>
        <button type="button" class="route-field" :class="{ 'is-empty': !origin, 'is-filled': origin }" @click="$emit('pick', 'origin')">
          <span class="route-field-label">起点</span>
          <span class="route-field-value">
            <template v-if="originStation">
              <strong>{{ originStation.name }}</strong>
              <small>{{ originStation.en }}</small>
            </template>
            <template v-else>请选择出发站</template>
          </span>
          <span class="route-field-edit">更换</span>
        </button>
        <button type="button" class="route-field" :class="{ 'is-empty': !destination, 'is-filled': destination }" @click="$emit('pick', 'destination')">
          <span class="route-field-label">终点</span>
          <span class="route-field-value">
            <template v-if="destinationStation">
              <strong>{{ destinationStation.name }}</strong>
              <small>{{ destinationStation.en }}</small>
            </template>
            <template v-else>请选择到达站</template>
          </span>
          <span class="route-field-edit">更换</span>
        </button>
      </div>
      <button
        type="button"
        class="swap-button"
        :disabled="!origin && !destination"
        aria-label="交换起点和终点"
        title="交换起点与终点"
        @click="$emit('swap')"
      >
        <ArrowUpDown :size="15" />
      </button>
    </div>

    <div class="route-panel-scroll">
      <template v-if="error">
        <div class="route-error">
          <span class="route-error-icon"><X :size="16" /></span>
          <div><strong>无法规划这条路线</strong><p>{{ error }}</p></div>
        </div>
      </template>

      <template v-else-if="plans.length">
        <div class="route-plan-toolbar">
          <span class="route-plan-count"><Dot :size="18" /> 为你找到 <b>{{ plans.length }}</b> 个方案</span>
          <button type="button" class="text-btn" @click="$emit('clear')">清空<X :size="12" /></button>
        </div>
        <PlanResult :plans="plans" :active-index="activeIndex" @select-plan="$emit('select-plan', $event)" />
      </template>

      <template v-else-if="canPlan">
        <div class="route-loading">
          <div class="route-loading-ring"></div>
          <p>正在规划路线…</p>
        </div>
      </template>

      <template v-else>
        <div class="route-empty">
          <div class="route-empty-art" aria-hidden="true">
            <svg viewBox="0 0 190 118" width="190" height="118">
              <path d="M28 84H161" stroke="#d7ddd7" stroke-width="2" stroke-dasharray="4 6" />
              <path d="M39 84V47H98V84" fill="none" stroke="#94b6a3" stroke-width="5" stroke-linecap="round" />
              <circle cx="39" cy="47" r="5.5" fill="#3c8d70" />
              <circle cx="98" cy="47" r="5.5" fill="#e2a22c" />
              <path d="M98 47L134 22" stroke="#e2a22c" stroke-width="4" stroke-linecap="round" />
              <circle cx="134" cy="22" r="4.5" fill="#e2a22c" />
              <circle cx="39" cy="84" r="3" fill="#708576" />
              <circle cx="98" cy="84" r="3" fill="#708576" />
              <rect x="64" y="65" width="25" height="15" rx="3.5" fill="#fff" stroke="#8da795" stroke-width="1.5" />
              <circle cx="70" cy="80" r="2.5" fill="#4d6658" />
              <circle cx="84" cy="80" r="2.5" fill="#4d6658" />
              <path d="M67 73H86" stroke="#8da795" stroke-width="1.5" />
            </svg>
          </div>
          <h2>{{ emptyTitle }}</h2>
          <p>选择起点和终点，快速找到耗时更短、换乘更少的地铁方案。</p>
          <button type="button" class="route-start-btn" @click="$emit('pick', 'origin')">
            <Search :size="15" /> 选择起点开始规划
          </button>
          <ul class="route-empty-tips">
            <li><span><TrainFront :size="14" /></span>覆盖 {{ stats.lines }} 条线路、{{ stats.stations }} 座车站</li>
            <li><span><Repeat2 :size="14" /></span>优先推荐换乘更少的方案</li>
            <li><span><MoveRight :size="14" /></span>选中方案后同步高亮线路</li>
          </ul>
        </div>
      </template>
    </div>
  </aside>
</template>
