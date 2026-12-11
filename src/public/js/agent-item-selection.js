import { render } from '/render/agent-item-selection.js';
import { apiFetch } from './catalog-api.js';
import { emptyPage } from './methods/data.js';
import { moveEntry } from './reorder-list.js';

const pageSize = 12;

export const agentItemSelection = {
  props: {
    modelValue: Array, items: Array, categories: Object,
    limit: { type: Number, default: 3 },
    unownedOnly: { type: Boolean, default: true }
  },
  emits: ['update:modelValue'],
  data() {
    return {
      choices: new Map(this.items.map(item => [item.id, item])),
      page: emptyPage(), query: '', searchTimer: null, request: null
    };
  },
  mounted() { this.loadMore(); },
  beforeUnmount() { this.cancelSearch(); },
  watch: {
    query() {
      this.cancelSearch();
      this.page = { ...emptyPage(), pending: true };
      this.searchTimer = setTimeout(() => this.loadMore(), 220);
    }
  },
  methods: {
    cancelSearch() {
      clearTimeout(this.searchTimer);
      this.request?.abort();
      this.request = null;
    },
    async loadMore() {
      if (this.request) return;
      const request = new AbortController();
      this.request = request;
      this.page.pending = true;
      this.page.error = false;
      const query = new URLSearchParams({ search: this.query.trim(), offset: this.page.items.length, limit: pageSize + 1 });
      if (this.unownedOnly) query.set('owned', 'false');
      try {
        const response = await apiFetch('/api/items?' + query, { signal: request.signal });
        if (!response.ok) throw new Error('Articles indisponibles');
        const items = await response.json();
        if (this.request !== request) return;
        this.page.items.push(...items.slice(0, pageSize));
        this.page.hasMore = items.length > pageSize;
      } catch {
        if (this.request === request) this.page.error = true;
      } finally {
        if (this.request === request) {
          this.request = null;
          this.page.pending = false;
        }
      }
    },
    toggle(item) {
      if (this.modelValue.includes(item.id)) {
        this.$emit('update:modelValue', this.modelValue.filter(id => id !== item.id));
      } else if (this.modelValue.length < this.limit) {
        this.choices.set(item.id, item);
        this.$emit('update:modelValue', [...this.modelValue, item.id]);
      }
    },
    reorder(from, to) {
      const order = [...this.modelValue];
      moveEntry(order, from, to);
      this.$emit('update:modelValue', order);
    }
  },
  render
};
