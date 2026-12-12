// The last measured card shares the height of its row, including wrapped labels,
// zoomed text and expanded details. Keep later rows reachable by scrolling.
export function limitStockList(list: HTMLUListElement, count: number) {
  function measure() {
    const last = list.children[count - 1];
    if (!last) return;
    const height = last.getBoundingClientRect().bottom - list.getBoundingClientRect().top + list.scrollTop;
    list.style.setProperty('--stock-rows', Math.ceil(height) + 'px');
  }
  const sizes = new ResizeObserver(measure);
  function observe() {
    sizes.disconnect();
    if (list.children.length <= count) {
      list.style.removeProperty('--stock-rows');
      return;
    }
    for (let i = 0; i < count; i++) sizes.observe(list.children[i]);
    measure();
  }
  const changes = new MutationObserver(observe);
  changes.observe(list, {childList:true});
  observe();
  return {destroy() {sizes.disconnect(); changes.disconnect()}};
}
