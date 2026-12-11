import { apiFetch } from './catalog-api.js';
import { emptyPage } from './methods/data.js';
import { moveEntry } from './reorder-list.js';

const pageSize = 12;

export const agentTopEditor = {
  props: { modelValue: Array, items: Array, categories: Object },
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
      const query = new URLSearchParams({ owned: 'false', search: this.query.trim(), offset: this.page.items.length, limit: pageSize + 1 });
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
      } else if (this.modelValue.length < 3) {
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
  template: `<div class="agent-top-editor">
    <reorder-list v-if="modelValue.length" :items="modelValue" :item-key="id => id" :item-label="id => choices.get(id)?.name" @move="reorder">
      <template #default="{ item: id, index }">
        <span class="order-position">{{ index + 1 }}</span>
        <strong class="row-label">{{ choices.get(id)?.name }}</strong>
        <button type="button" class="btn back-btn icon-button" :aria-label="'Retirer ' + choices.get(id)?.name" @click="toggle({ id })">
          <ui-icon name="close"></ui-icon>
        </button>
      </template>
    </reorder-list>
    <article-picker v-model="query" :page="page" :selected="modelValue" :categories="categories" :limit="3"
      @pick="toggle" @more="loadMore"></article-picker>
  </div>`
};
