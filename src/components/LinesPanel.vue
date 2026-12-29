<script setup>
import { computed, ref, watch } from 'vue';
import { X, Search, RotateCcw, Eye, EyeOff, ListFilter, Grid2X2, ArrowLeft } from 'lucide-vue-next';
import LineChip from './LineChip.vue';
import { searchLines } from '../lib/search.js';

const props = defineProps({
  open: { type: Boolean, default: false },
  network: { type: Object, required: true },
  visibleLines: { type: Object, default: null }, // Set or null (all)
  focusLine: { type: String, default: null },
  initialLine: { type: String, default: null },
});
const emit = defineEmits(['close', 'toggle-line', 'show-all', 'focus-line', 'pick-line']);
const query = ref('');
const detailLineId = ref(null);
const lineById = computed(() => new Map(props.network.lines.map(l => [l.id, l])));
const stationById = computed(() => new Map(props.network.stations.map(s => [s.id, s])));
const detailLine = computed(() => detailLineId.value ? lineById.value.get(detailLineId.value) : null);
const detailStations = computed(() => detailLine.value ? detailLine.value.stationIds.map(id => stationById.value.get(id)).filter(Boolean) : []);
/** Lines with separately operated sections (Tianjin Line 4 N/S) are listed as
 * two continuous runs, never as one misleading end-to-end list. */
const detailGroups = computed(() => {
  const line = detailLine.value;
  if (!line) return [];
  const segs = line.segments;
  if (!segs?.length) return [{ label: '', stations: detailStations.value }];
  return segs.map((seg, i) => ({
    label: seg[0] === '小街' ? '北段（小街 — 西站）' : '南段（东南角 — 新兴村）',
    stations: seg.map(id => stationById.value.get(id)).filter(Boolean),
  }));
});

const filteredLines = computed(() => {
  if (query.value.trim()) return searchLines(props.network.lines, query.value, 30);
  return [...props.network.lines].sort((a, b) => a.order - b.order);
});
const activeLineSet = computed(() => props.visibleLines || new Set(props.network.lines.map(l => l.id)));
const hiddenCount = computed(() => props.network.lines.length - activeLineSet.value.size);
const allVisible = computed(() => hiddenCount.value === 0);
const metroLines = computed(() => filteredLines.value.filter(l => l.type === 'metro'));
const otherLines = computed(() => filteredLines.value.filter(l => l.type !== 'metro'));
const isVisible = id => activeLineSet.value.has(id);

watch([() => props.open, () => props.initialLine], ([open, line]) => {
  if (!open) return;
  query.value = '';
  // Opening from a search result jumps straight to that line's detail view;
  // opening from the header resets to the full list.
  detailLineId.value = line || null;
}, { immediate: true });
function toggle(id) { emit('toggle-line', id); }
function openDetail(line) {
  if (props.focusLine === line.id && detailLineId.value === line.id) { emit('focus-line', null); return; }
  detailLineId.value = line.id;
  emit('focus-line', line.id);
}
function goBack() {
  detailLineId.value = null;
  emit('focus-line', null);
}
function focusOnly(line) {
  emit('pick-line', line.id);
}
function selectStationLine(lineId) {
  emit('pick-line', lineId);
}
</script>

<template>
  <aside v-if="open" class="lines-panel" aria-label="线路列表">
    <template v-if="detailLine">
      <header class="lines-detail-head">
        <button type="button" class="icon-btn" aria-label="返回所有线路" @click="goBack"><ArrowLeft :size="19" /></button>
        <span class="eyebrow">LINE DETAIL</span>
        <button type="button" class="icon-btn" aria-label="关闭线路面板" @click="$emit('close')"><X :size="19" /></button>
      </header>
      <div class="lines-panel-scroll">
        <div class="line-detail-hero" :style="{ '--line-color': detailLine.color, '--line-fg': detailLine.fg }">
          <span class="line-detail-code">{{ detailLine.shortName }}</span>
          <h2>{{ detailLine.name }}</h2>
          <p>{{ detailLine.enName }}</p>
          <div class="line-detail-stats">
            <span><b>{{ detailLine.stationCount }}</b> 座车站</span>
            <span><b>{{ detailLine.isLoop ? '环线' : detailLine.terminals.length + ' 个终点' }}</b></span>
            <span><b>{{ detailLine.type === 'metro' ? '地铁' : detailLine.type === 'tram' ? '有轨电车' : '轻轨' }}</b></span>
          </div>
          <button type="button" class="line-detail-focus-btn" @click="focusOnly(detailLine)">
            <Eye :size="14" /> 只看这条线路
          </button>
        </div>
        <div class="line-detail-terminal">
          <span>运行区间</span>
          <strong v-if="detailLine.isLoop">环线运行 · 双向</strong>
          <template v-else-if="detailLine.segments">
            <span class="line-segment-lines">
              <strong v-for="(seg, i) in detailLine.segments" :key="i">{{ seg[0] }} ↔ {{ seg[seg.length - 1] }}</strong>
            </span>
          </template>
          <strong v-else>{{ detailLine.terminals.join(' ↔ ') }}</strong>
        </div>
        <p v-if="detailLine.note" class="line-detail-note">{{ detailLine.note }}</p>
        <section class="line-detail-stations">
          <h3 class="section-title">站点顺序 <span>{{ detailStations.length }}</span></h3>
          <template v-for="(group, gi) in detailGroups" :key="gi">
            <h4 v-if="group.label" class="line-segment-title">{{ group.label }}</h4>
            <ol class="line-station-list">
              <li v-for="(st, i) in group.stations" :key="st.id" :class="{ 'is-interchange': st.lines.length > 1 }">
                <span class="line-station-index">{{ String(i + 1).padStart(2, '0') }}</span>
                <span class="line-station-dot" :style="{ background: detailLine.color }"></span>
                <span class="line-station-name">{{ st.name }}<em v-if="st.lines.length > 1">{{ st.lines.length }}线换乘</em><em v-if="st.notice" class="notice-inline">{{ st.notice }}</em></span>
                <span v-if="st.terminals.includes(detailLine.id)" class="line-station-end">终点</span>
              </li>
            </ol>
          </template>
        </section>
        <p class="lines-panel-footnote">{{ network.meta?.attribution || '线路与站点数据来源：RailMapGen · CC BY 4.0' }}。站点顺序按图形拓扑生成。</p>
      </div>
    </template>

    <template v-else>
      <header class="lines-panel-head">
        <div>
          <span class="eyebrow">LINES &amp; STATIONS</span>
          <h1>线路列表</h1>
        </div>
        <button type="button" class="icon-btn" aria-label="关闭线路面板" @click="$emit('close')"><X :size="19" /></button>
      </header>

      <div class="lines-search">
        <Search :size="16" aria-hidden="true" />
        <input v-model="query" type="search" placeholder="搜索线路，例如 1、昌平、机场" aria-label="搜索线路" autocomplete="off" />
        <button v-if="query" type="button" class="clear-query" aria-label="清空线路搜索" @click="query = ''"><X :size="13" /></button>
      </div>

      <div class="lines-visibility-bar">
        <span class="lines-visible-count">{{ allVisible ? '正在显示全部线路' : `已显示 ${activeLineSet.size} / ${network.lines.length} 条` }}</span>
        <button type="button" class="lines-show-all" :disabled="allVisible" @click="$emit('show-all')"><RotateCcw :size="12" /> 显示全部</button>
      </div>

      <div class="lines-panel-scroll">
        <template v-if="filteredLines.length">
          <h3 class="section-title lines-section-title">地铁线路 <span>{{ metroLines.length }}</span></h3>
          <ul class="line-list">
            <li v-for="line in metroLines" :key="line.id" class="line-list-item" :class="{ 'is-hidden': !isVisible(line.id), 'is-focused': focusLine === line.id }">
              <button type="button" class="line-visibility-toggle" :aria-label="`${isVisible(line.id) ? '隐藏' : '显示'}${line.name}`" :aria-pressed="isVisible(line.id)" @click="toggle(line.id)">
                <Eye v-if="isVisible(line.id)" :size="16" />
                <EyeOff v-else :size="16" />
              </button>
              <button type="button" class="line-list-main" @click="openDetail(line)">
                <LineChip :line="line" small />
                <span class="line-list-copy"><strong>{{ line.name }}</strong><small>{{ line.stationCount }} 座车站 · {{ line.enName }}</small></span>
                <span class="line-list-state">{{ line.isLoop ? '环线' : line.segments ? '分段运营' : line.terminals.join(' — ') }}</span>
              </button>
            </li>
          </ul>

          <template v-if="otherLines.length">
            <h3 class="section-title lines-section-title">有轨电车 · 轻轨 <span>{{ otherLines.length }}</span></h3>
            <ul class="line-list">
              <li v-for="line in otherLines" :key="line.id" class="line-list-item" :class="{ 'is-hidden': !isVisible(line.id), 'is-focused': focusLine === line.id }">
                <button type="button" class="line-visibility-toggle" :aria-label="`${isVisible(line.id) ? '隐藏' : '显示'}${line.name}`" :aria-pressed="isVisible(line.id)" @click="toggle(line.id)">
                  <Eye v-if="isVisible(line.id)" :size="16" />
                  <EyeOff v-else :size="16" />
                </button>
                <button type="button" class="line-list-main" @click="openDetail(line)">
                  <LineChip :line="line" small />
                  <span class="line-list-copy"><strong>{{ line.name }}</strong><small>{{ line.stationCount }} 座车站 · {{ line.enName }}</small></span>
                  <span class="line-list-state">{{ line.segments ? '分段运营' : line.terminals.join(' — ') }}</span>
                </button>
              </li>
            </ul>
          </template>
        </template>
        <div v-else class="lines-empty">
          <div class="picker-empty-icon"><Search :size="22" /></div>
          <h3>没有找到「{{ query.trim() }}」</h3>
          <p>可输入线路编号或名称，如「10」「昌平」「机场」。</p>
          <button type="button" class="route-start-btn" @click="query = ''">清除搜索</button>
        </div>
        <p class="lines-panel-footnote">打开眼睛开关可隐藏线路；点击任一行查看站点顺序并单独聚焦线路。</p>
      </div>
    </template>
  </aside>
</template>
