const iconPaths = {
  gift: 'M3 8h18v4H3z M5 12v8h14v-8 M12 8v12 M12 8H8a2.5 2.5 0 1 1 2.5-2.5L12 8Zm0 0h4a2.5 2.5 0 1 0-2.5-2.5L12 8Z',
  send: 'M12 19V5m-6 6 6-6 6 6',
  sparkles: 'M10 4l1.8 5.2L17 11l-5.2 1.8L10 18l-1.8-5.2L3 11l5.2-1.8L10 4Zm8 11v6m-3-3h6m-2-15v5m-2.5-2.5h5',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
  plus: 'M12 5v14M5 12h14',
  edit: 'm14 6 4 4M4 20l4-.8L20 7l-4-4L4.8 15 4 20Z',
  close: 'm6 6 12 12M18 6 6 18',
  left: 'm15 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
  sliders: 'M4 7h8m4 0h4M4 17h3m4 0h9M12 4v6M7 14v6',
  grip: 'M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12Zm13 0a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z',
  logout: 'M10 4H4v16h6m4-4 4-4-4-4m-5 4h9',
  rotate: 'M3 11a9 9 0 1 1 2.6 7M3 5v6h6',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  check: 'm5 12 4 4L19 6',
  home: 'm3 10 9-7 9 7v10H3z M9 20v-6h6v6',
  text: 'M5 5h14M5 10h14M5 15h14M5 20h8',
  table: 'M3 5h18v14H3zM3 10h18M3 15h18M12 5v14',
  palette: 'M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.5-3.3 1 1 0 0 1 .8-1.7H17a4 4 0 0 0 4-4c0-5-4-9-9-9Zm-4 6h.01M7 14h.01M12 7h.01M17 10h.01',
  minus: 'M5 12h14',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  shuffle: 'M3 6h3c4 0 6 12 10 12h5m-4-4 4 4-4 4M3 18h3c4 0 6-12 10-12h5m-4-4 4 4-4 4'
};

export const uiIcon = {
  props: { name: String },
  computed: { path() { return iconPaths[this.name]; } },
  template: `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    :stroke-width="['grip', 'more'].includes(name) ? 3 : 1.8" stroke-linecap="round"
    stroke-linejoin="round" aria-hidden="true" focusable="false"><path :d="path"></path></svg>`
};

export const quickNavigation = {
  props: { links: Array },
  data() {
    return { current: '', hovered: '', frame: 0, indicator: {} };
  },
  computed: {
    highlighted() { return this.hovered || this.current || this.links[0]?.id; }
  },
  watch: {
    highlighted: { handler() { this.updateIndicator(); }, flush: 'post' },
    current: { handler() { this.revealCurrent(); }, flush: 'post' },
    links: { handler() { this.queueUpdate(); }, flush: 'post' }
  },
  mounted() {
    this.observer = new ResizeObserver(this.queueUpdate);
    this.observer.observe(this.$refs.list);
    this.observer.observe(document.body);
    window.addEventListener('scroll', this.queueUpdate, { passive: true });
    this.queueUpdate();
  },
  beforeUnmount() {
    this.observer.disconnect();
    window.removeEventListener('scroll', this.queueUpdate);
    cancelAnimationFrame(this.frame);
  },
  methods: {
    queueUpdate() {
      if (this.frame) return;
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        const sections = this.links.filter(link => document.getElementById(link.id)?.getBoundingClientRect().top <= 148);
        const atEnd = window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
        this.current = (atEnd ? this.links.at(-1) : sections.at(-1) || this.links[0])?.id || '';
        this.updateIndicator();
      });
    },
    updateIndicator() {
      const link = [...this.$refs.list.querySelectorAll('a')].find(anchor => anchor.hash === '#' + this.highlighted);
      if (!link || !link.offsetHeight) return;
      const { offsetTop, offsetLeft, offsetWidth, offsetHeight } = link;
      this.indicator = {
        '--marker-y': offsetTop + 'px', '--marker-x': offsetLeft + 'px',
        '--marker-width': offsetWidth + 'px', '--marker-height': offsetHeight + 'px'
      };
    },
    revealCurrent() {
      const list = this.$refs.list;
      const link = list.querySelector('[aria-current]');
      if (!link || getComputedStyle(list).display !== 'flex') return;
      const start = link.offsetLeft;
      const end = start + link.offsetWidth - list.clientWidth;
      if (start < list.scrollLeft || end > list.scrollLeft) list.scrollLeft = Math.max(end, Math.min(start, list.scrollLeft));
    },
    jump(id) {
      const section = document.getElementById(id);
      section?.focus({ preventScroll: true });
      section?.scrollIntoView({
        block: 'start',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
      });
    }
  },
  template: `<nav class="quick-nav" aria-label="Navigation rapide">
    <strong class="quick-title">Navigation rapide</strong>
    <div ref="list" class="quick-list" :style="indicator" @pointerleave="hovered = ''">
      <a v-for="link in links" :key="link.id" :href="'#' + link.id" :aria-current="current === link.id ? 'location' : null"
        @click.prevent="jump(link.id)" @pointerenter="hovered = $event.pointerType === 'mouse' ? link.id : ''">{{ link.label }}</a>
    </div>
  </nav>`
};

const menuListeners = new WeakMap();

export const menuDirective = {
  mounted(menu) {
    const dismissOutside = event => {
      if (menu.open && !menu.contains(event.target)) menu.open = false;
    };
    const dismissWithEscape = event => {
      if (!menu.open || event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      menu.open = false;
      menu.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', dismissOutside);
    menu.addEventListener('keydown', dismissWithEscape);
    menuListeners.set(menu, { dismissOutside, dismissWithEscape });
  },
  beforeUnmount(menu) {
    const { dismissOutside, dismissWithEscape } = menuListeners.get(menu);
    document.removeEventListener('pointerdown', dismissOutside);
    menu.removeEventListener('keydown', dismissWithEscape);
    menuListeners.delete(menu);
  }
};
