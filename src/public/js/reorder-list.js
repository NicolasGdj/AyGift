export function moveEntry(entries, from, to) {
  if (from < 0 || from >= entries.length || to < 0 || to >= entries.length || from === to) return;
  const [entry] = entries.splice(from, 1);
  entries.splice(to, 0, entry);
}

export const reorderList = {
  props: {
    items: { type: Array, required: true },
    itemKey: { type: Function, required: true },
    itemLabel: { type: Function, required: true }
  },
  emits: ['move', 'drag-start'],
  data() { return { drag: null }; },
  computed: {
    dragIndex() { return this.items.findIndex(item => this.key(item) === this.drag?.key); }
  },
  beforeUnmount() { cancelAnimationFrame(this.drag?.frame); },
  methods: {
    key(item) { return String(this.itemKey(item)); },
    rowAt(x, y) {
      const hit = document.elementFromPoint(x, y);
      return [...this.$refs.list.$el.children].find(row => row.contains(hit))?.dataset.sortKey;
    },
    start(event, key) {
      if (event.button !== 0 || !event.isPrimary || this.items.length < 2) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      this.drag = { key, pointer: event.pointerId, x: event.clientX, y: event.clientY, over: key, moved: false };
    },
    move(event) {
      const drag = this.drag;
      if (drag?.pointer !== event.pointerId) return;
      if (!drag.moved) {
        if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
        drag.moved = true;
        this.$emit('drag-start');
      }
      drag.x = event.clientX;
      drag.y = event.clientY;
      drag.over = this.rowAt(drag.x, drag.y) ?? drag.over;
      if (!drag.frame) this.autoScroll();
    },
    autoScroll() {
      const drag = this.drag;
      if (!drag?.moved) return;
      const bounds = this.$refs.list.$el.closest('dialog[open]')?.getBoundingClientRect();
      const top = bounds?.top ?? 0;
      const bottom = bounds?.bottom ?? innerHeight;
      const speed = drag.y < top + 60 ? -10 : drag.y > bottom - 80 ? 10 : 0;
      if (!speed) {
        drag.frame = 0;
        return;
      }
      const scrollable = this.$refs.list.$el.closest('dialog[open]') || window;
      scrollable.scrollBy(0, speed);
      drag.over = this.rowAt(drag.x, drag.y) ?? drag.over;
      drag.frame = requestAnimationFrame(() => this.autoScroll());
    },
    end(event, drop = false) {
      const drag = this.drag;
      if (drag?.pointer !== event.pointerId) return;
      cancelAnimationFrame(drag.frame);
      this.drag = null;
      if (!drop || !drag.moved) return;
      const keys = this.items.map(this.key);
      this.reorder(keys.indexOf(drag.key), keys.indexOf(drag.over));
    },
    reorder(from, to) {
      if (from >= 0 && to >= 0 && to < this.items.length && from !== to) this.$emit('move', from, to);
    }
  },
  template: `<transition-group ref="list" tag="ol" name="category-order" class="settings-list reorder-list">
    <li v-for="(item, index) in items" :key="key(item)" :data-sort-key="key(item)" class="reorder-row"
      :class="{
        'drag-source': drag?.moved && drag.key === key(item),
        'drag-target': drag?.moved && drag.over === key(item) && drag.key !== key(item),
        'drag-before': drag?.moved && index < dragIndex
      }">
      <button type="button" class="btn icon-button drag-handle" :disabled="items.length < 2"
        :aria-label="'Déplacer ' + itemLabel(item) + ', position ' + (index + 1)" title="Glisser ou utiliser les flèches"
        @pointerdown="start($event, key(item))" @pointermove="move" @pointerup="end($event, true)"
        @pointercancel="end" @lostpointercapture="end"
        @keydown.up.prevent.stop="reorder(index, index - 1)" @keydown.down.prevent.stop="reorder(index, index + 1)"><ui-icon name="grip"></ui-icon></button>
      <slot :item="item" :index="index" :move-to="position => reorder(index, position)"></slot>
    </li>
  </transition-group>`
};
