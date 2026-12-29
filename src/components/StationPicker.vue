<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Search, X, ArrowUpDown, Clock3, MapPin, Check } from 'lucide-vue-next';
import LineChip from './LineChip.vue';
import { rankStations, normalizeQuery } from '../lib/search.js';

const props = defineProps({
  open: { type: Boolean, default: false },
  mode: { type: String, default: 'origin' }, // origin | destination
  network: { type: Object, required: true },
  recents: { type: Array, default: () => [] },
  current: { type: String, default: null },
  popular: { type: Array, default: () => [] },
  pinyinExample: { type: String, default: 'xzm' },
  pinyinExampleName: { type: String, default: '西直门' },
});
const emit = defineEmits(['close', 'select']);
const inputEl = ref(null);
const query = ref('');
const activeIndex = ref(0);
const dropdownEl = ref(null);
const lineById = computed(() => new Map(props.network.lines.map(l => [l.id, l])));
const stationById = computed(() => new Map(props.network.stations.map(s => [s.id, s])));
const title = computed(() => props.mode === 'origin' ? '选择起点' : '选择终点');
const popularStations = computed(() => props.popular.map(n => stationById.value.get(n)).filter(Boolean));
const recentStations = computed(() => props.recents.map(n => stationById.value.get(n)).filter(Boolean).slice(0, 5));
const results = computed(() => rankStations(props.network.stations, query.value, 30));
const showHint = computed(() => !normalizeQuery(query.value));

watch(() => props.open, async open => {
  if (!open) return;
  query.value = '';
  activeIndex.value = 0;
  await nextTick();
  inputEl.value?.focus();
});
watch(query, () => { activeIndex.value = 0; });

function choose(station) {
  emit('select', station.id);
}
function onKeydown(ev) {
  if (ev.key === 'Escape') { ev.preventDefault(); emit('close'); return; }
  if (ev.key === 'ArrowDown' && results.value.length) {
    ev.preventDefault();
    activeIndex.value = (activeIndex.value + 1) % results.value.length;
    nextTick(() => document.getElementById(`picker-opt-${activeIndex.value}`)?.scrollIntoView({ block: 'nearest' }));
  } else if (ev.key === 'ArrowUp' && results.value.length) {
    ev.preventDefault();
    activeIndex.value = (activeIndex.value - 1 + results.value.length) % results.value.length;
    nextTick(() => document.getElementById(`picker-opt-${activeIndex.value}`)?.scrollIntoView({ block: 'nearest' }));
  } else if (ev.key === 'Enter' && results.value.length) {
    ev.preventDefault();
    const s = results.value[Math.min(activeIndex.value, results.value.length - 1)];
    if (s) choose(s);
  }
}
function onWindowKey(ev) { if (props.open && ev.key === 'Escape') emit('close'); }
onMounted(() => window.addEventListener('keydown', onWindowKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onWindowKey));
</script>

<template>
  <Teleport to="body">
    <Transition name="modal-fade">
      <div v-if="open" class="picker-backdrop" @mousedown.self="$emit('close')">
        <section class="station-picker" role="dialog" aria-modal="true" :aria-label="title">
          <header class="picker-head">
            <div>
              <span class="eyebrow">{{ mode === 'origin' ? 'FROM' : 'TO' }}</span>
              <h2>{{ title }}</h2>
            </div>
            <button type="button" class="icon-btn" aria-label="关闭" @click="$emit('close')"><X :size="19" /></button>
          </header>
          <div class="picker-search">
            <Search :size="18" aria-hidden="true" />
            <input
              ref="inputEl"
              v-model="query"
              type="search"
              autocomplete="off"
              spellcheck="false"
              :placeholder="mode === 'origin' ? '输入起点站名、拼音或首字母…' : '输入终点站名、拼音或首字母…'"
              aria-label="搜索站点"
              aria-controls="picker-results"
              role="combobox"
              aria-expanded="true"
              @keydown="onKeydown"
            />
            <button v-if="query" type="button" class="clear-query" aria-label="清空搜索" @click="query = ''"><X :size="14" /></button>
          </div>

          <div id="picker-results" class="picker-content" role="listbox">
            <template v-if="showHint">
              <div v-if="recentStations.length" class="picker-block">
                <h3 class="picker-caption"><Clock3 :size="13" /> 最近使用</h3>
                <div class="quick-station-grid">
                  <button v-for="s in recentStations" :key="s.id" type="button" class="quick-station" @click="choose(s)">
                    <span class="quick-dot">{{ s.name.slice(0, 1) }}</span>
                    <span>{{ s.name }}</span>
                  </button>
                </div>
              </div>
              <div class="picker-block">
                <h3 class="picker-caption"><MapPin :size="13" /> 热门站点</h3>
                <div class="quick-station-grid">
                  <button v-for="s in popularStations" :key="s.id" type="button" class="quick-station" @click="choose(s)">
                    <span class="quick-dot">{{ s.name.slice(0, 1) }}</span>
                    <span>{{ s.name }}</span>
                  </button>
                </div>
              </div>
              <div class="picker-tip">
                <span>小提示</span> 支持拼音搜索，例如输入 <kbd>{{ pinyinExample }}</kbd> 找到{{ pinyinExampleName }}。也可以用 <kbd>↑</kbd> <kbd>↓</kbd> 选择，<kbd>Enter</kbd> 确认。
              </div>
            </template>

            <template v-else>
              <div class="picker-result-meta">
                {{ results.length ? `找到 ${results.length} 个站点` : '没有匹配的站点' }}
              </div>
              <button
                v-for="(s, i) in results"
                :id="`picker-opt-${i}`"
                :key="s.id"
                type="button"
                class="picker-result"
                :class="{ 'is-active': i === activeIndex, 'is-current': current === s.id }"
                role="option"
                :aria-selected="i === activeIndex"
                @mouseenter="activeIndex = i"
                @click="choose(s)"
              >
                <span class="picker-result-mark" :class="{ 'is-transfer': s.lines.length > 1 }">
                  <span v-if="s.lines.length > 1" class="picker-transfer-glyph"></span>
                  <span v-else class="picker-dot" :style="{ background: lineById.get(s.lines[0])?.color }"></span>
                </span>
                <span class="picker-result-main">
                  <span class="picker-result-name">{{ s.name }}<span v-if="s.notice" class="notice-inline">{{ s.notice }}</span></span>
                  <span class="picker-result-en">{{ s.en }}</span>
                </span>
                <span class="picker-result-lines">
                  <LineChip v-for="id in s.lines.slice(0, 3)" :key="id" :line="lineById.get(id)" small />
                  <span v-if="s.lines.length > 3" class="more-lines">+{{ s.lines.length - 3 }}</span>
                </span>
                <Check v-if="current === s.id" :size="16" class="picker-current-check" />
              </button>
              <div v-if="!results.length" class="picker-empty">
                <div class="picker-empty-icon"><Search :size="23" /></div>
                <h3>未找到「{{ query.trim() }}」</h3>
                <p>请检查站名是否正确，或试试拼音、英文名称。</p>
              </div>
            </template>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>
