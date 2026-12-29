<script setup>
import { computed } from 'vue';
import { X, ArrowRight, MapPin, Repeat2, Info } from 'lucide-vue-next';
import LineChip from './LineChip.vue';
import { lineCode } from '../lib/search.js';

const props = defineProps({
  station: { type: Object, required: true },
  network: { type: Object, required: true },
  origin: { type: String, default: null },
  destination: { type: String, default: null },
});
const emit = defineEmits(['close', 'set-origin', 'set-destination', 'focus-line']);
const lineById = computed(() => new Map(props.network.lines.map(l => [l.id, l])));
const lines = computed(() => props.station.lines.map(id => lineById.value.get(id)).filter(Boolean));
const adjacent = computed(() => {
  const out = [];
  for (const lid of props.station.lines) {
    const line = lineById.value.get(lid);
    for (const other of props.station.neighbors?.[lid] || []) {
      out.push({ line, station: props.network.stations.find(s => s.id === other) });
    }
  }
  return out.filter(a => a.station);
});
const isOrigin = computed(() => props.origin === props.station.id);
const isDestination = computed(() => props.destination === props.station.id);
</script>

<template>
  <aside class="station-detail-panel" aria-label="车站详情">
    <div class="station-detail-scroll">
      <header class="station-detail-head">
        <div class="station-detail-eyebrow"><MapPin :size="12" /> 车站信息</div>
        <button type="button" class="icon-btn station-detail-close" aria-label="关闭车站详情" @click="$emit('close')"><X :size="18" /></button>
      </header>

      <div class="station-detail-title">
        <div class="station-detail-title-text">
          <h2>{{ station.name }}</h2>
          <p class="station-detail-en">{{ station.en }}</p>
        </div>
        <span class="station-badge" :class="{ 'is-transfer': station.lines.length > 1 }">
          <Repeat2 v-if="station.lines.length > 1" :size="13" />
          {{ station.lines.length > 1 ? `${station.lines.length}线换乘` : '普通站' }}
        </span>
      </div>

      <div v-if="station.notice" class="station-notice">
        <Info :size="15" />
        <span><strong>{{ station.notice }}</strong>　该站当前不在正常运营状态，出行前请确认官方公告。</span>
      </div>

      <section class="station-section">
        <h3 class="section-title">途经线路 <span>{{ lines.length }}</span></h3>
        <div class="station-line-list">
          <button
            v-for="line in lines"
            :key="line.id"
            type="button"
            class="station-line-row"
            @click="$emit('focus-line', line.id)"
          >
            <span class="station-line-swatch" :style="{ background: line.color }"></span>
            <span class="station-line-copy">
              <strong>{{ line.name }}</strong>
              <small>{{ line.enName }}</small>
            </span>
            <span class="station-line-end" v-if="station.terminals.includes(line.id)">终点站</span>
            <ArrowRight :size="15" class="station-line-arrow" />
          </button>
        </div>
      </section>

      <section class="station-section">
        <h3 class="section-title">相邻车站</h3>
        <div class="station-adjacent">
          <template v-for="(adj, i) in adjacent" :key="i">
            <button type="button" class="station-adjacent-row" @click="$emit('set-origin', adj.station.id)">
              <span class="station-adjacent-line" :style="{ background: adj.line.color }"></span>
              <span class="station-adjacent-name">{{ adj.station.name }}</span>
              <span class="station-adjacent-line-name">{{ adj.line.shortName }}</span>
            </button>
          </template>
        </div>
        <p class="station-adjacent-note">点击相邻车站，快速设为路线起点。</p>
      </section>
    </div>

    <footer class="station-detail-foot">
      <button type="button" class="primary-action" :disabled="isOrigin" @click="$emit('set-origin', station.id)">
        <span class="action-dot dot-origin"></span>{{ isOrigin ? '已是起点' : '设为起点' }}
      </button>
      <button type="button" class="secondary-action" :class="{ 'is-chosen': isDestination }" :disabled="isDestination" @click="$emit('set-destination', station.id)">
        <span class="action-dot dot-dest"></span>{{ isDestination ? '已是终点' : '设为终点' }}
      </button>
    </footer>
  </aside>
</template>
