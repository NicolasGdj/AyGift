import { render as priceRangeRender } from '/render/price-range.js';
import { apiFetch } from './catalog-api.js';
import { formatPrice } from './methods/items.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const roundPrice = value => Number(value.toFixed(2));

export const priceRange = {
  props: {
    query: { type: String, required: true },
    headers: Object,
    lower: { type: [Number, String], required: true },
    upper: { type: [Number, String], required: true }
  },
  emits: ['update:lower', 'update:upper'],
  data() {
    return { prices: [], loading: false, error: false, timer: null, request: null };
  },
  computed: {
    minimum() {
      return this.prices.length === 1 ? 0 : (this.prices[0]?.price ?? 0);
    },
    maximum() {
      const last = this.prices.at(-1)?.price ?? 0;
      return this.prices.length === 1 ? Math.max(1, last) : last;
    },
    lowerHandle() {
      return this.lower === '' ? this.minimum : clamp(this.lower, this.minimum, this.maximum);
    },
    upperHandle() {
      return this.upper === '' ? this.maximum : clamp(this.upper, this.minimum, this.maximum);
    },
    markers() {
      const dots = new Map();
      for (const { price, count } of this.prices) {
        const position = this.percent(price);
        const bucket = Math.round(position / 2.5);
        const dot = dots.get(bucket) || { weightedPosition: 0, count: 0, selected: false };
        dot.weightedPosition += position * count;
        dot.count += count;
        dot.selected ||= (this.lower === '' || price >= this.lower) && (this.upper === '' || price <= this.upper);
        dots.set(bucket, dot);
      }
      return [...dots.values()].map(({ weightedPosition, count, selected }) => ({
        count, selected, position: weightedPosition / count
      }));
    }
  },
  watch: {
    query: { handler() { this.queuePrices(); }, immediate: true }
  },
  beforeUnmount() { this.cancelRequest(); },
  methods: {
    formatPrice,
    cancelRequest() {
      clearTimeout(this.timer);
      this.request?.abort();
    },
    queuePrices() {
      this.cancelRequest();
      this.prices = [];
      this.loading = true;
      this.error = false;
      this.timer = setTimeout(() => this.loadPrices(), 180);
    },
    async loadPrices() {
      const controller = new AbortController();
      this.request = controller;
      try {
        const response = await apiFetch('/api/items/price-range?' + this.query, { signal: controller.signal, headers: this.headers });
        if (!response.ok) throw new Error('Prix indisponibles');
        const prices = await response.json();
        if (!controller.signal.aborted) this.prices = prices;
      } catch {
        if (!controller.signal.aborted) this.error = true;
      } finally {
        if (!controller.signal.aborted) this.loading = false;
      }
    },
    percent(price) {
      return (price - this.minimum) / (this.maximum - this.minimum) * 100;
    },
    setHandle(bound, price) {
      const lower = bound === 'lower';
      const limit = lower ? this.upperHandle : this.lowerHandle;
      const value = roundPrice(lower ? Math.min(price, limit) : Math.max(price, limit));
      const endpoint = lower ? this.minimum : this.maximum;
      this.$emit('update:' + bound, value === endpoint ? '' : value);
      return value;
    },
    updateHandle(bound, event) {
      event.target.value = this.setHandle(bound, event.target.valueAsNumber);
    },
    updateField(bound, event) {
      const field = event.target;
      const value = field.valueAsNumber;
      if (field.validity.badInput || (field.value !== '' && !Number.isFinite(value))) {
        field.value = this[bound];
        return;
      }
      if (field.value === '') {
        this.$emit('update:' + bound, '');
        return;
      }
      const other = bound === 'lower' ? this.upper : this.lower;
      const amount = roundPrice(Math.max(0, value));
      const next = other === '' ? amount : bound === 'lower' ? Math.min(amount, other) : Math.max(amount, other);
      this.$emit('update:' + bound, next);
      field.value = next;
    },
    jumpToPrice(event) {
      if (event.button !== 0) return;
      const track = this.$refs.track.getBoundingClientRect();
      const fraction = clamp((event.clientX - track.left) / track.width, 0, 1);
      const price = roundPrice(this.minimum + (this.maximum - this.minimum) * fraction);
      const distanceFromLower = Math.abs(price - this.lowerHandle);
      const distanceFromUpper = Math.abs(price - this.upperHandle);
      const moveLower = distanceFromLower < distanceFromUpper ||
        (distanceFromLower === distanceFromUpper && price <= this.lowerHandle);
      this.setHandle(moveLower ? 'lower' : 'upper', price);
      this.$refs[moveLower ? 'lowerSlider' : 'upperSlider'].focus({ preventScroll: true });
    }
  },
  render: priceRangeRender
};
