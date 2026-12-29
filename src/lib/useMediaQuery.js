import { onBeforeUnmount, onMounted, ref } from 'vue';

export function useMediaQuery(query) {
  const matches = ref(false);
  let mql = null;
  const update = () => { matches.value = mql?.matches ?? false; };
  onMounted(() => {
    mql = window.matchMedia(query);
    update();
    mql.addEventListener('change', update);
  });
  onBeforeUnmount(() => mql?.removeEventListener('change', update));
  return matches;
}

export function useWindowHeight() {
  const height = ref(typeof window === 'undefined' ? 900 : window.innerHeight);
  const update = () => { height.value = window.innerHeight; };
  onMounted(() => window.addEventListener('resize', update, { passive: true }));
  onBeforeUnmount(() => window.removeEventListener('resize', update));
  return height;
}
