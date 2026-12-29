<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  Search, X, Route, ListFilter, Info, MapPin, ArrowRight, ChevronRight,
  Clock3,
} from 'lucide-vue-next';
import beijingData from './data/network.json';
import tianjinData from './data/tianjin.json';
import { createRouter } from './lib/routing.js';
import { normalizeQuery, rankStations, searchLines, formatDuration } from './lib/search.js';
import MetroMap from './components/MetroMap.vue';
import RoutePanel from './components/RoutePanel.vue';
import LinesPanel from './components/LinesPanel.vue';
import StationDetail from './components/StationDetail.vue';
import StationPicker from './components/StationPicker.vue';
import InfoSheet from './components/InfoSheet.vue';

// ---------- Cities -----------------------------------------------------------
// One app instance can show either network. Every derivation below reads these
// computeds, so switching a city resets and re-frames the whole workspace.
const CITIES = [
  {
    id: 'beijing', name: '北京', subtitle: 'Beijing', road: '北京地铁',
    network: beijingData,
    suggestions: ['西直门', '天安门东', '国贸', '北京南站', '10号线', '机场'],
    popular: ['天安门东', '西直门', '北京南站', '国贸', '北京西站', '奥林匹克公园', '环球度假区', '大兴机场'],
    pinyinExample: 'xzm',
    pinyinExampleName: '西直门',
    emptyTitle: '规划你的北京出行',
    mapLabel: '北京地铁交互式线路图，可拖动、缩放和点击车站',
  },
  {
    id: 'tianjin', name: '天津', subtitle: 'Tianjin', road: '天津地铁',
    network: tianjinData,
    suggestions: ['天津站', '营口道', '文化中心', '滨海国际机场', '1号线', '鼓楼'],
    popular: ['天津站', '营口道', '鼓楼', '文化中心', '滨海国际机场', '西站', '南开大学八里台', '东海路'],
    pinyinExample: 'tjz',
    pinyinExampleName: '天津站',
    emptyTitle: '规划你的天津出行',
    mapLabel: '天津地铁交互式线路图，可拖动、缩放和点击车站',
  },
];
const CITY_KEY = 'metro-map.city.v1';
const cityId = ref('beijing');
try {
  const saved = localStorage.getItem(CITY_KEY);
  if (CITIES.some(c => c.id === saved)) cityId.value = saved;
} catch { /* private mode */ }
const city = computed(() => CITIES.find(c => c.id === cityId.value) || CITIES[0]);
const network = computed(() => city.value.network);
const router = computed(() => createRouter(network.value));
const allLineIds = computed(() => network.value.lines.map(l => l.id));
const stationById = computed(() => new Map(network.value.stations.map(s => [s.id, s])));
const lineById = computed(() => new Map(network.value.lines.map(l => [l.id, l])));
const cityName = computed(() => city.value.name);
const citySuggestions = computed(() => city.value.suggestions);

// ---------- Responsive ------------------------------------------------------
const isCompact = ref(typeof window !== 'undefined' ? window.innerWidth <= 820 : false);
const windowWidth = ref(typeof window !== 'undefined' ? window.innerWidth : 1440);
let compactMql;
function onCompactChange(e) {
  isCompact.value = e.matches;
  windowWidth.value = window.innerWidth;
  // First switch to the narrow layout: don't leave a desktop panel covering
  // the newly-small map. Switching back to desktop opens the planner again.
  if (e.matches) panel.value = null;
  else if (!panel.value) panel.value = 'route';
}
function onWindowResize() { windowWidth.value = window.innerWidth; }

// ---------- Panel state -----------------------------------------------------
const panel = ref(isCompact.value ? null : 'route');
const previousPanel = ref(null);
const selectedStationId = ref(null);
const linesInitialLine = ref(null);
const infoOpen = ref(false);

// ---------- Route state ------------------------------------------------------
const origin = ref(null);
const destination = ref(null);
const plans = ref([]);
const activePlanIndex = ref(0);
const routeError = ref('');
const originStation = computed(() => stationById.value.get(origin.value) || null);
const destinationStation = computed(() => stationById.value.get(destination.value) || null);
const activePlan = computed(() => plans.value[activePlanIndex.value] || null);

// ---------- Map view state ---------------------------------------------------
const visibleLineIds = ref(null); // null => all lines
const focusLineId = ref(null);
const hoverStationId = ref(null);
const mapRef = ref(null);
const fitToken = ref(0);
const focusRequest = ref(null);
const focusLineRequest = ref(null);
const zoomRequest = ref(null);
const resizeToken = ref(0);
const mapZoom = ref(0.12);
const pickerHasOpened = ref(false);
const visibleLineCount = computed(() => visibleLineIds.value ? visibleLineIds.value.size : network.value.lines.length);
const hasFilter = computed(() => !!visibleLineIds.value && visibleLineIds.value.size < network.value.lines.length);
const filterLabel = computed(() => {
  if (!hasFilter.value) return '';
  if (visibleLineIds.value.size === 0) return '已隐藏全部线路';
  if (visibleLineIds.value.size === 1) {
    const l = lineById.value.get([...visibleLineIds.value][0]);
    return `仅显示 ${l?.shortName || ''}`;
  }
  return `已显示 ${visibleLineIds.value.size} 条线路`;
});
const routeRibbonVisible = computed(() => !!activePlan.value && panel.value !== 'route');

// ---------- Global search ----------------------------------------------------
const searchWrap = ref(null);
const searchInput = ref(null);
const searchQuery = ref('');
const searchOpen = ref(false);
const searchIndex = ref(0);
const stationMatches = computed(() => rankStations(network.value.stations, searchQuery.value, 7));
const lineMatches = computed(() => searchLines(network.value.lines, searchQuery.value, 3).filter(l => l));
const flatResults = computed(() => [
  ...stationMatches.value.map(s => ({ type: 'station', id: s.id, station: s })),
  ...lineMatches.value.map(l => ({ type: 'line', id: l.id, line: l })),
]);
const searchHasQuery = computed(() => !!normalizeQuery(searchQuery.value));
watch(searchQuery, () => {
  searchIndex.value = 0;
  // Typing opens the suggestions; clearing the field (e.g. after choosing a
  // result) must not re-open the empty dropdown over the side panel.
  if (searchQuery.value) searchOpen.value = true;
});
watch(searchOpen, open => { if (!open) searchIndex.value = 0; });

function onSearchKeydown(ev) {
  if (ev.key === 'Escape') { searchOpen.value = false; searchInput.value?.blur(); return; }
  const n = flatResults.value.length;
  if (!n) return;
  if (ev.key === 'ArrowDown') {
    ev.preventDefault(); searchIndex.value = (searchIndex.value + 1) % n; searchOpen.value = true;
  } else if (ev.key === 'ArrowUp') {
    ev.preventDefault(); searchIndex.value = (searchIndex.value - 1 + n) % n; searchOpen.value = true;
  } else if (ev.key === 'Enter') {
    ev.preventDefault();
    const item = flatResults.value[Math.min(searchIndex.value, n - 1)];
    if (item) chooseSearchItem(item);
  }
}
function searchSubmit() {
  const item = flatResults.value[0];
  if (item) chooseSearchItem(item);
}
function chooseSearchItem(item) {
  searchOpen.value = false;
  searchQuery.value = '';
  searchInput.value?.blur();
  if (item.type === 'station') openStation(item.id);
  else openLineDetail(item.id);
}
function setSuggestion(text) {
  searchQuery.value = text;
  searchOpen.value = true;
  searchInput.value?.focus();
}
function clearSearch() {
  searchQuery.value = '';
  searchInput.value?.focus();
}
function onDocumentPointerDown(ev) {
  if (!searchWrap.value?.contains(ev.target)) searchOpen.value = false;
}

// ---------- Recents ---------------------------------------------------------
const recentIds = ref([]);
const recentKey = cid => `metro-map.recent.${cid}.v1`;
function loadRecents() {
  try {
    const stored = JSON.parse(localStorage.getItem(recentKey(cityId.value)) || '[]');
    recentIds.value = Array.isArray(stored) ? stored.filter(id => stationById.value.has(id)).slice(0, 6) : [];
  } catch { recentIds.value = []; }
}
loadRecents();
function rememberStation(id) {
  const next = [id, ...recentIds.value.filter(x => x !== id)].slice(0, 6);
  recentIds.value = next;
  try { localStorage.setItem(recentKey(cityId.value), JSON.stringify(next)); } catch { /* noop */ }
}

// ---------- City switch ------------------------------------------------------
function switchCity(nextId) {
  if (nextId === cityId.value || !CITIES.some(c => c.id === nextId)) return;
  // Cancel pending picker chaining, close overlays and clear city-bound state.
  if (pickerChainFrame) { cancelAnimationFrame(pickerChainFrame); pickerChainFrame = 0; }
  pickerOpen.value = false;
  searchOpen.value = false;
  searchQuery.value = '';
  selectedStationId.value = null;
  linesInitialLine.value = null;
  previousPanel.value = null;
  origin.value = null;
  destination.value = null;
  plans.value = [];
  activePlanIndex.value = 0;
  routeError.value = '';
  visibleLineIds.value = null;
  focusLineId.value = null;
  hoverStationId.value = null;
  // A station detail belongs to the previous city: fall back to the planner
  // instead of leaving an empty side sheet behind.
  if (panel.value === 'station') panel.value = 'route';
  cityId.value = nextId;
  try { localStorage.setItem(CITY_KEY, nextId); } catch { /* noop */ }
  loadRecents();
  nextTick(() => { resizeToken.value++; });
}

// ---------- Station picker --------------------------------------------------
const pickerOpen = ref(false);
const pickerMode = ref('origin');
let pickerChainFrame = 0;
function openPicker(mode) {
  if (pickerChainFrame) { cancelAnimationFrame(pickerChainFrame); pickerChainFrame = 0; }
  pickerMode.value = mode;
  pickerOpen.value = true;
  searchOpen.value = false;
}
function onPickerSelect(id) {
  const mode = pickerMode.value;
  pickerOpen.value = false;
  rememberStation(id);
  if (mode === 'origin') origin.value = id;
  else destination.value = id;
  panel.value = 'route';
  // When planning from scratch, continue straight to choosing the endpoint.
  // Defer two paints so the picker's mount watcher resets its query cleanly.
  if (mode === 'origin' && !destination.value) {
    pickerChainFrame = requestAnimationFrame(() => requestAnimationFrame(() => {
      pickerChainFrame = 0;
      openPicker('destination');
    }));
  }
}
function swapEndpoints() {
  [origin.value, destination.value] = [destination.value, origin.value];
}
function clearRoute() {
  origin.value = null;
  destination.value = null;
  plans.value = [];
  activePlanIndex.value = 0;
  routeError.value = '';
}

/** Recompute and highlight a route. Auto-opening the destination picker after
 * the first endpoint is chosen is useful when planning from scratch, but
 * must not fight the user when they choose a start for a destination that is
 * already set (e.g. via an adjacent-station shortcut). */
let autoPickDestination = false;
watch([origin, destination], () => {
  routeError.value = '';
  const openingPicker = autoPickDestination && origin.value && !destination.value;
  autoPickDestination = false;
  if (origin.value && destination.value) {
    if (origin.value === destination.value) {
      plans.value = [];
      routeError.value = '起点与终点是同一座车站，请更换其中一个站点。';
      return;
    }
    const found = router.value.alternatives(origin.value, destination.value);
    plans.value = found;
    activePlanIndex.value = 0;
    if (!found.length) routeError.value = '没有找到这两个站点之间的可行地铁线路。';
    else {
      // A route takes priority over any line-spotlight state.
      focusLineId.value = null;
      linesInitialLine.value = null;
      nextTick(() => {
        requestAnimationFrame(() => requestMapFitRoute());
      });
    }
  } else {
    plans.value = [];
    activePlanIndex.value = 0;
  }
  if (openingPicker) {
    // Wait for the first dialog to unmount and the route panel to settle,
    // then open the next picker with a fresh query state.
    pickerChainFrame = requestAnimationFrame(() => requestAnimationFrame(() => {
      pickerChainFrame = 0;
      openPicker('destination');
    }));
  }
});
function requestMapFitRoute(plan = activePlan.value) {
  if (plan) mapRef.value?.fitRideIds(plan.rideIds);
}
function selectPlan(index) {
  activePlanIndex.value = index;
  nextTick(() => requestMapFitRoute());
}

// ---------- Stations / panels ------------------------------------------------
function openStation(id) {
  if (!stationById.value.has(id)) return;
  rememberStation(id);
  if (panel.value !== 'station') previousPanel.value = panel.value;
  selectedStationId.value = id;
  panel.value = 'station';
  focusLineId.value = null;
  linesInitialLine.value = null;
  searchOpen.value = false;
}
function openRoutePanel() {
  if (panel.value === 'route') { closePanel(); return; }
  if (panel.value === 'station') selectedStationId.value = null;
  panel.value = 'route';
  previousPanel.value = null;
}
function openLinesPanel() {
  if (panel.value === 'lines') { closePanel(); return; }
  selectedStationId.value = null;
  previousPanel.value = null;
  panel.value = 'lines';
}
function closePanel() {
  if (panel.value === 'station') { closeStationDetail(); return; }
  if (panel.value === 'lines') { focusLineId.value = null; linesInitialLine.value = null; }
  panel.value = null;
  previousPanel.value = null;
}
function closeStationDetail() {
  selectedStationId.value = null;
  const back = previousPanel.value;
  previousPanel.value = null;
  panel.value = back === 'station' ? null : back;
}
function openLineDetail(id) {
  selectedStationId.value = null;
  previousPanel.value = null;
  linesInitialLine.value = id;
  panel.value = 'lines';
  searchOpen.value = false;
}
function onDetailFocus(lineId) {
  if (!lineId) { focusLineId.value = null; return; }
  focusLineId.value = lineId;
  ensureLineVisible(lineId);
  nextTick(() => { requestAnimationFrame(() => mapRef.value?.focusLineBounds(lineId)); });
}
function onSetOriginFromDetail(id) {
  rememberStation(id);
  origin.value = id;
  selectedStationId.value = null;
  panel.value = 'route';
  previousPanel.value = null;
  if (destination.value === id) destination.value = null;
  if (!destination.value) autoPickDestination = true;
}
function onSetDestinationFromDetail(id) {
  rememberStation(id);
  destination.value = id;
  selectedStationId.value = null;
  panel.value = 'route';
  previousPanel.value = null;
  if (origin.value === id) origin.value = null;
  if (!origin.value) nextTick(() => openPicker('origin'));
}
function onPickAdjacent(id) {
  rememberStation(id);
  origin.value = id;
  if (destination.value === id) destination.value = null;
  selectedStationId.value = null;
  panel.value = 'route';
  previousPanel.value = null;
  if (!destination.value) autoPickDestination = true;
}

// ---------- Line visibility -------------------------------------------------
function ensureLineVisible(id) {
  if (!visibleLineIds.value || visibleLineIds.value.has(id)) return;
  const next = new Set(visibleLineIds.value);
  next.add(id);
  visibleLineIds.value = next.size === allLineIds.value.length ? null : next;
}
function toggleLine(id) {
  const next = new Set(visibleLineIds.value || allLineIds.value);
  if (next.has(id)) next.delete(id); else next.add(id);
  visibleLineIds.value = next.size === allLineIds.value.length ? null : next;
  if (focusLineId.value === id && !next.has(id)) focusLineId.value = null;
}
function showAllLines() {
  visibleLineIds.value = null;
  focusLineId.value = null;
  linesInitialLine.value = null;
  if (panel.value === 'lines') panel.value = 'lines';
}
function pickOnlyLine(id) {
  visibleLineIds.value = new Set([id]);
  focusLineId.value = id;
  ensureLineVisible(id);
  nextTick(() => { requestAnimationFrame(() => mapRef.value?.focusLineBounds(id)); });
}

// ---------- Map events ------------------------------------------------------
function onMapSelectStation(id) { openStation(id); }
function onMapBackgroundClick() {
  if (panel.value === 'station') { closeStationDetail(); return; }
  selectedStationId.value = null;
}
function onMapViewChange(v) { mapZoom.value = v.k; }

// ---------- Keyboard & lifecycle --------------------------------------------
function onKeydown(ev) {
  const tag = (ev.target?.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'textarea' || ev.target?.isContentEditable;
  if (ev.key === '/' && !typing && !pickerOpen.value && !infoOpen.value) {
    ev.preventDefault();
    searchInput.value?.focus();
    searchOpen.value = true;
  } else if (ev.key === 'Escape') {
    if (pickerOpen.value) { pickerOpen.value = false; return; }
    if (infoOpen.value) { infoOpen.value = false; return; }
    if (searchOpen.value) { searchOpen.value = false; searchInput.value?.blur(); return; }
    if (isCompact.value && panel.value) { closePanel(); return; }
  }
}
onMounted(() => {
  compactMql = window.matchMedia('(max-width: 820px)');
  isCompact.value = compactMql.matches;
  if (!isCompact.value && !panel.value) panel.value = 'route';
  compactMql.addEventListener('change', onCompactChange);
  window.addEventListener('resize', onWindowResize, { passive: true });
  document.addEventListener('pointerdown', onDocumentPointerDown, true);
  window.addEventListener('keydown', onKeydown);
  nextTick(() => resizeToken.value++);
});
onBeforeUnmount(() => {
  compactMql?.removeEventListener('change', onCompactChange);
  window.removeEventListener('resize', onWindowResize);
  document.removeEventListener('pointerdown', onDocumentPointerDown, true);
  window.removeEventListener('keydown', onKeydown);
});

const isRouteActive = computed(() => panel.value === 'route');
const isLinesActive = computed(() => panel.value === 'lines');
const sheetBackdropVisible = computed(() => isCompact.value && !!panel.value);
const gestureHint = computed(() => isCompact.value ? '双指缩放 · 点按车站' : '拖动平移 · 滚轮缩放 · 点击站点');
const mapLeftInset = computed(() => (!isCompact.value && panel.value ? (windowWidth.value < 1120 ? 374 : 416) : 0));
</script>

<template>
  <div class="app-shell" :class="{ 'is-compact': isCompact, 'has-panel': !!panel }">
    <header class="app-header">
      <button type="button" class="brand" :aria-label="`${cityName}地铁线路图首页`" @click="fitToken++; panel = isCompact ? null : 'route'">
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 40 40" width="34" height="34" fill="none">
            <rect width="40" height="40" rx="11" fill="#176b58" />
            <path d="M8.5 27.5c5.8-2.2 5.2-13 11.4-14.7 5.1-1.4 6.9 8.6 11.7 7" stroke="#fff" stroke-width="3.2" stroke-linecap="round" />
            <circle cx="8.5" cy="27.5" r="2.7" fill="#f2cf71" stroke="#176b58" stroke-width="1.4" />
            <circle cx="20" cy="12.8" r="2.7" fill="#f2cf71" stroke="#176b58" stroke-width="1.4" />
            <circle cx="31.6" cy="19.8" r="2.7" fill="#f2cf71" stroke="#176b58" stroke-width="1.4" />
          </svg>
        </span>
        <span class="brand-copy">
          <strong>{{ cityName }}地铁</strong>
          <small>城市轨道交通图</small>
        </span>
      </button>

      <div class="city-switch" role="group" aria-label="切换城市">
        <button
          v-for="c in CITIES"
          :key="c.id"
          type="button"
          class="city-switch-btn"
          :class="{ 'is-active': cityId === c.id }"
          :aria-pressed="cityId === c.id"
          @click="switchCity(c.id)"
        >
          {{ c.name }}<small>{{ c.subtitle }}</small>
        </button>
      </div>

      <div ref="searchWrap" class="global-search" :class="{ 'is-open': searchOpen, 'has-query': searchHasQuery }">
        <Search :size="17" class="search-icon" aria-hidden="true" />
        <input
          ref="searchInput"
          v-model="searchQuery"
          type="search"
          class="search-input"
          :placeholder="`搜索${cityName}地铁站或线路，例如 ${citySuggestions[0]}、${citySuggestions[4]}`"
          aria-label="搜索地铁站或线路"
          aria-autocomplete="list"
          autocomplete="off"
          spellcheck="false"
          role="combobox"
          :aria-expanded="searchOpen && searchHasQuery"
          @focus="searchOpen = true"
          @keydown="onSearchKeydown"
        />
        <kbd v-if="!searchHasQuery && !isCompact" class="search-kbd">/</kbd>
        <button v-if="searchHasQuery" type="button" class="search-clear" aria-label="清空搜索" @click="clearSearch"><X :size="14" /></button>

        <Transition name="search-pop">
          <div v-if="searchOpen" class="search-dropdown" role="listbox" aria-label="搜索建议">
            <template v-if="searchHasQuery">
              <template v-if="stationMatches.length">
                <div class="search-group-title"><span>站点</span><em>{{ stationMatches.length }}</em></div>
                <button
                  v-for="(s, i) in stationMatches"
                  :key="'ds' + s.id"
                  type="button"
                  class="search-result"
                  :class="{ 'is-active': searchIndex === i }"
                  role="option"
                  :aria-selected="searchIndex === i"
                  @mouseenter="searchIndex = i"
                  @click="chooseSearchItem({ type: 'station', id: s.id, station: s })"
                >
                  <span class="search-result-mark"><span v-if="s.lines.length > 1" class="search-transfer-glyph"></span><i v-else :style="{ background: lineById.get(s.lines[0])?.color }"></i></span>
                  <span class="search-result-main"><strong>{{ s.name }}</strong><small>{{ s.en }}</small></span>
                  <span class="search-result-lines">
                    <span v-for="id in s.lines.slice(0, 3)" :key="id" class="search-line-dot" :style="{ background: lineById.get(id)?.color }" :title="lineById.get(id)?.name"></span>
                    <small v-if="s.lines.length > 1">{{ s.lines.length }}线</small>
                  </span>
                  <ArrowRight :size="14" class="search-result-arrow" />
                </button>
              </template>
              <template v-if="lineMatches.length">
                <div class="search-group-title"><span>线路</span><em>{{ lineMatches.length }}</em></div>
                <button
                  v-for="(l, i) in lineMatches"
                  :key="'dl' + l.id"
                  type="button"
                  class="search-result search-result--line"
                  :class="{ 'is-active': searchIndex === stationMatches.length + i }"
                  role="option"
                  :aria-selected="searchIndex === stationMatches.length + i"
                  @mouseenter="searchIndex = stationMatches.length + i"
                  @click="chooseSearchItem({ type: 'line', id: l.id, line: l })"
                >
                  <span class="search-line-swatch" :style="{ background: l.color, color: l.fg }">{{ l.id }}</span>
                  <span class="search-result-main"><strong>{{ l.name }}</strong><small>{{ l.stationCount }} 座车站 · {{ l.enName }}</small></span>
                  <span class="search-result-action">查看线路 <ChevronRight :size="13" /></span>
                </button>
              </template>
              <div v-if="!flatResults.length" class="search-no-result">
                <div class="search-no-icon"><Search :size="20" /></div>
                <div><strong>没有找到「{{ searchQuery.trim() }}」</strong><p>可以试试站名或线路号，例如「{{ citySuggestions[0] }}」「{{ citySuggestions[4] }}」。</p></div>
              </div>
              <div v-else class="search-footer-hint"><span><kbd>↑</kbd><kbd>↓</kbd> 选择</span><span><kbd>Enter</kbd> 打开</span><span><kbd>Esc</kbd> 关闭</span></div>
            </template>
            <template v-else>
              <div class="search-group-title search-group-title--first"><span>搜点什么</span></div>
              <div class="search-suggestions">
                <button v-for="s in citySuggestions" :key="s" type="button" class="search-suggestion" @click="setSuggestion(s)">{{ s }}</button>
              </div>
              <p class="search-hint">支持站名、英文名、拼音，以及线路编号。</p>
            </template>
          </div>
        </Transition>
      </div>

      <nav class="header-actions" aria-label="主要功能">
        <button type="button" class="header-btn" :class="{ 'is-active': isLinesActive }" :aria-pressed="isLinesActive" @click="openLinesPanel">
          <ListFilter :size="17" /><span>线路</span>
        </button>
        <button type="button" class="header-btn header-btn--route" :class="{ 'is-active': isRouteActive }" :aria-pressed="isRouteActive" @click="openRoutePanel">
          <Route :size="17" /><span>路线</span>
        </button>
        <button type="button" class="header-icon-btn" aria-label="关于这张地铁图" title="关于与数据来源" @click="infoOpen = true">
          <Info :size="19" />
        </button>
      </nav>
    </header>

    <main class="workspace">
      <aside v-if="panel" :key="`${cityId}-${panel}`" class="side-panel" :class="`side-panel--${panel}`">
        <div class="sheet-grip" aria-hidden="true"><span></span></div>
        <RoutePanel
          v-if="panel === 'route'"
          :open="true"
          :city-name="cityName"
          :stats="network.stats"
          :empty-title="city.emptyTitle"
          :origin="origin"
          :destination="destination"
          :origin-station="originStation"
          :destination-station="destinationStation"
          :plans="plans"
          :active-index="activePlanIndex"
          :error="routeError"
          @close="closePanel"
          @pick="openPicker"
          @swap="swapEndpoints"
          @clear="clearRoute"
          @select-plan="selectPlan"
        />
        <LinesPanel
          v-else-if="panel === 'lines'"
          :open="true"
          :network="network"
          :visible-lines="visibleLineIds"
          :focus-line="focusLineId"
          :initial-line="linesInitialLine"
          @close="closePanel"
          @toggle-line="toggleLine"
          @show-all="showAllLines"
          @focus-line="onDetailFocus"
          @pick-line="pickOnlyLine"
        />
        <StationDetail
          v-else-if="panel === 'station' && stationById.get(selectedStationId)"
          :station="stationById.get(selectedStationId)"
          :network="network"
          :origin="origin"
          :destination="destination"
          @close="closeStationDetail"
          @set-origin="onSetOriginFromDetail"
          @set-destination="onSetDestinationFromDetail"
          @focus-line="openLineDetail"
        />
      </aside>

      <div v-if="sheetBackdropVisible" class="sheet-backdrop" aria-hidden="true" @click="closePanel"></div>

      <section class="map-region" :style="{ '--map-inset': `${mapLeftInset}px` }" aria-label="地铁图">
        <MetroMap
          ref="mapRef"
          :network="network"
          :visible-lines="visibleLineIds"
          :focus-line="focusLineId"
          :selected-station="selectedStationId"
          :origin="origin"
          :destination="destination"
          :active-plan="activePlan"
          :hover-station="hoverStationId"
          :fit-token="fitToken"
          :focus-request="focusRequest"
          :focus-line-request="focusLineRequest"
          :zoom-request="zoomRequest"
          :resize-token="resizeToken"
          :left-inset="mapLeftInset"
          @select-station="onMapSelectStation"
          @hover-station="hoverStationId = $event"
          @background-click="onMapBackgroundClick"
          @view-change="onMapViewChange"
        />

        <div class="map-context" :style="isCompact ? null : { left: `${mapLeftInset + 22}px` }">
          <span class="context-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11Z"/><circle cx="12" cy="10" r="2.3" /></svg>
          </span>
          <div class="context-copy">
            <strong>{{ cityName }}市</strong>
            <span>轨道交通线网 · {{ network.meta.version }}</span>
          </div>
          <span class="context-divider"></span>
          <span class="context-stat"><b>{{ network.stats.lines }}</b> 条线路 · <b>{{ network.stats.stations }}</b> 座车站</span>
          <button v-if="hasFilter" type="button" class="context-clear" :title="`清除筛选（${filterLabel}）`" @click="showAllLines">
            {{ filterLabel }} <X :size="11" />
          </button>
        </div>

        <Transition name="map-pop">
          <div v-if="routeRibbonVisible" class="map-route-ribbon">
            <span class="ribbon-pulse"></span>
            <span class="ribbon-endpoints">{{ activePlan.start }}<ArrowRight :size="12" />{{ activePlan.end }}</span>
            <span class="ribbon-time"><Clock3 :size="12" />{{ formatDuration(activePlan.minutes) }}</span>
            <button type="button" class="ribbon-btn" @click="panel = 'route'">查看方案</button>
            <button type="button" class="ribbon-close" aria-label="清除当前路线" @click="clearRoute"><X :size="13" /></button>
          </div>
        </Transition>

        <div class="map-gesture-hint" aria-hidden="true">
          <span class="gesture-mouse">
            <svg viewBox="0 0 16 20" width="11" height="14" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="1" y="1" width="14" height="18" rx="7"/><path d="M8 4v4"/></svg>
          </span>
          {{ gestureHint }}
        </div>

        <nav v-if="isCompact && !panel" class="mobile-dock" aria-label="地图功能">
          <button type="button" class="dock-btn dock-btn--route" @click="openRoutePanel"><Route :size="17" />路线规划</button>
          <button type="button" class="dock-btn" @click="openLinesPanel"><ListFilter :size="17" />全部线路</button>
        </nav>
      </section>
    </main>

    <StationPicker
      :open="pickerOpen"
      :mode="pickerMode"
      :network="network"
      :recents="recentIds"
      :current="pickerMode === 'origin' ? origin : destination"
      :popular="city.popular"
      :pinyin-example="city.pinyinExample"
      :pinyin-example-name="city.pinyinExampleName"
      @close="pickerOpen = false"
      @select="onPickerSelect"
    />
    <InfoSheet :open="infoOpen" :network="network" :city-name="cityName" @close="infoOpen = false" />
  </div>
</template>
