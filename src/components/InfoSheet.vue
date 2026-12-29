<script setup>
import { computed } from 'vue';
import { X, Database, Clock3, ExternalLink, Route } from 'lucide-vue-next';

const props = defineProps({
  open: { type: Boolean, default: false },
  network: { type: Object, required: true },
  cityName: { type: String, default: '北京' },
});
defineEmits(['close']);

const city = computed(() => props.network.meta?.city || props.cityName || '北京');
const isTianjin = computed(() => city.value === '天津');
const datasetLabel = computed(() => props.network.meta?.version || (isTianjin.value ? '2026.12' : '2026.08'));

const sources = computed(() => isTianjin.value ? [
  {
    key: '线路与站点',
    body: '高德地图天津地铁线路图（2026-12 获取），线路名称、颜色与运营状态参考维基百科「天津地铁」条目及车站列表核对。',
    href: 'https://www.amap.com/subway',
    hrefLabel: '高德地图地铁线路图',
  },
  {
    key: '纯线路示意图',
    body: '仅展示轨道交通线路、站点与换乘关系，不包含道路、水系、公园或行政区等地理底图。',
  },
] : [
  {
    key: '线路与站点',
    body: 'HappyCode-HC / Beijing-Subway-Map（RailMapGen 导入源，数据版本 2026.08，CC BY 4.0）。',
    href: 'https://github.com/HappyCode-HC/Beijing-Subway-Map',
    hrefLabel: 'Beijing-Subway-Map',
  },
  {
    key: '纯线路示意图',
    body: '仅展示轨道交通线路、站点与换乘关系，不包含道路、水系、公园或行政区等地理底图。',
  },
]);

const fareNote = computed(() => isTianjin.value
  ? '票价按乘坐站数估算（1–4 站 2 元、5–9 站 3 元、10–15 站 4 元、16 站及以上 5 元），9 号线中山门以东按里程另计。'
  : '票价按北京地铁里程规则估算，机场线及特殊线路除外。');

const noticeNote = computed(() => isTianjin.value
  ? '4 号线中段在建，北段（小街—西站）与南段（东南角—新兴村）目前分段运营。'
  : '');
</script>

<template>
  <Teleport to="body">
    <Transition name="modal-fade">
      <div v-if="open" class="info-backdrop" @mousedown.self="$emit('close')">
        <section class="info-sheet" role="dialog" aria-modal="true" :aria-label="`关于${city}地铁图`">
          <header class="info-head">
            <div><span class="eyebrow">ABOUT THIS MAP</span><h2>关于这张地铁图</h2></div>
            <button type="button" class="icon-btn" aria-label="关闭说明" @click="$emit('close')"><X :size="19" /></button>
          </header>
          <div class="info-content">
            <div class="info-hero">
              <div class="info-logo" aria-hidden="true"><svg viewBox="0 0 46 46" width="42" height="42"><rect width="46" height="46" rx="12" fill="#1d6a57"/><path d="M11 31c7-2 7-15 14-16s9 10 14 8" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/><circle cx="11" cy="31" r="3" fill="#f5d06c"/><circle cx="25" cy="15" r="3" fill="#f5d06c"/><circle cx="39" cy="23" r="3" fill="#f5d06c"/></svg></div>
              <div><h3>{{ city }}轨道交通线网</h3><p>数据版本 {{ datasetLabel }} · 纯线路示意图</p></div>
            </div>
            <div class="info-stats">
              <div><strong>{{ network.stats.lines }}</strong><span>线路</span></div>
              <div><strong>{{ network.stats.stations }}</strong><span>车站</span></div>
              <div><strong>{{ network.stats.interchanges }}</strong><span>换乘站</span></div>
              <div><strong>{{ network.stats.rides }}</strong><span>区间</span></div>
            </div>
            <h3 class="info-section-title"><Route :size="15" /> 功能</h3>
            <ul class="info-list">
              <li><b>拖动与缩放</b><span>鼠标拖动、滚轮或双指手势；点击右上角按钮回到全图。</span></li>
              <li><b>线路与站点</b><span>点击车站查看详情；打开「线路」可按编号筛选、隐藏或聚焦线路。</span></li>
              <li><b>路线规划</b><span>选择起点终点，比较耗时、换乘次数与步行，地图同步高亮方案。</span></li>
              <li><b>城市切换</b><span>顶部可切换北京 / 天津线网，各城市的线路筛选与路线状态相互独立。</span></li>
            </ul>
            <h3 class="info-section-title"><Database :size="15" /> 数据与说明</h3>
            <ul class="info-list info-list--compact">
              <li v-for="src in sources" :key="src.key"><b>{{ src.key }}</b><span>{{ src.body }}<template v-if="src.href"> <a :href="src.href" target="_blank" rel="noopener noreferrer">{{ src.hrefLabel }}</a></template></span></li>
              <li v-if="noticeNote"><b>运营提示</b><span>{{ noticeNote }}</span></li>
            </ul>
            <div class="info-disclaimer">
              <b><Clock3 :size="14" /> 关于估算</b>
              <p>站间用时按区间里程和线路类型估算，换乘按站内通道估算，均不含候车时间。{{ fareNote }}</p>
              <p>线网按相对比例绘制，不是导航轨迹，最新运营信息请以官方为准。</p>
            </div>
            <a v-if="!isTianjin" class="info-link" href="https://github.com/HappyCode-HC/Beijing-Subway-Map" target="_blank" rel="noopener noreferrer">查看原始线路图数据 <ExternalLink :size="13" /></a>
            <a v-else class="info-link" href="https://www.amap.com/subway" target="_blank" rel="noopener noreferrer">查看高德地铁线路图 <ExternalLink :size="13" /></a>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>
