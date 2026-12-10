import { apiFetch } from '../catalog-api.js';
import { rouletteSpeeds } from '../settings.js';

const previewItems = ['Tasse en grès', 'Lampe de lecture', 'Carnet de voyage', 'Atelier de poterie', 'Puzzle illustré']
  .map((name, index) => ({ id: index + 1, name, booking_count: index === 1 ? 1 : 0 }));
function pick(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function drawTiles(items, count, previous) {
  return Array.from({ length: count }, () => {
    let index = Math.floor(Math.random() * items.length);
    if (items.length > 1 && items[index].id === previous?.id) {
      index = (index + 1 + Math.floor(Math.random() * (items.length - 1))) % items.length;
    }
    previous = items[index];
    return previous;
  });
}

function offset(index) {
  return `translate3d(calc(-0.5 * var(--roulette-tile) - ${index} * (var(--roulette-tile) + var(--roulette-gap))), 0, 0)`;
}

function preparePhotos(track) {
  return Promise.race([
    Promise.all([...track.querySelectorAll('img')].map(image => image.decode().catch(() => {}))),
    new Promise(resolve => setTimeout(resolve, 280))
  ]);
}

export const rouletteMethods = {
  resetRoulette() {
    this.rouletteVersion++;
    this.rouletteAnimation?.cancel();
    this.rouletteAnimation = null;
    this.rouletteItems = [];
    this.rouletteTiles = [];
    this.roulettePosition = 0;
    this.rouletteResult = null;
    this.rouletteLoading = false;
    this.rouletteError = false;
    this.rouletteSpinning = false;
    this.rouletteOpening = false;
  },
  showRouletteDemo() {
    this.resetRoulette();
    this.setRoulettePool(this.rouletteConfig.unreservedOnly ? previewItems.filter(item => !item.booking_count) : previewItems);
  },
  setRoulettePool(items) {
    this.rouletteItems = items;
    this.rouletteTiles = items.length > 1 ? drawTiles(items, 7) : items;
    this.roulettePosition = Math.floor(this.rouletteTiles.length / 2);
  },
  setRoulettePreviewParams(params) {
    if (this.isDraftPreview) {
      params.set('preview', 'true');
      params.set('unreservedOnly', String(this.rouletteConfig.unreservedOnly));
    }
  },
  rouletteHeaders() {
    return this.isDraftPreview ? { Authorization: `Bearer ${this.token}` } : this.guestHeaders();
  },
  async fetchRouletteItems() {
    const params = this.catalogParams();
    this.setRoulettePreviewParams(params);
    const response = await apiFetch(`/api/items/roulette?${params}`, { headers: this.rouletteHeaders(), cache: 'no-store' });
    if (!response.ok) throw new Error('Roulette indisponible');
    return response.json();
  },
  async loadRoulette() {
    this.resetRoulette();
    const version = this.rouletteVersion;
    this.rouletteLoading = true;
    try {
      const items = await this.fetchRouletteItems();
      if (version !== this.rouletteVersion) return;
      this.setRoulettePool(items);
    } catch {
      if (version === this.rouletteVersion) this.rouletteError = true;
    } finally {
      if (version === this.rouletteVersion) this.rouletteLoading = false;
    }
  },
  async spinRoulette() {
    if (this.rouletteLoading || this.rouletteSpinning || this.rouletteOpening || !this.rouletteItems.length) return;
    const version = this.rouletteVersion;
    this.rouletteResult = null;
    this.rouletteSpinning = true;
    if (!this.isRouletteDemo && this.rouletteConfig.unreservedOnly) {
      try {
        const freshItems = await this.fetchRouletteItems();
        if (version !== this.rouletteVersion) return;
        const eligible = new Set(freshItems.map(item => item.id));
        if (this.rouletteTiles.some(item => !eligible.has(item.id))) this.setRoulettePool(freshItems);
        else this.rouletteItems = freshItems;
      } catch {
        if (version !== this.rouletteVersion) return;
        this.rouletteError = true;
        this.rouletteSpinning = false;
        return;
      }
    }
    const items = this.rouletteItems;
    if (!items.length) {
      this.rouletteSpinning = false;
      return;
    }
    const winner = pick(items);
    const { tiles, duration } = rouletteSpeeds[this.rouletteConfig.speed];
    const finish = (position) => {
      this.roulettePosition = position;
      this.rouletteResult = winner;
      this.rouletteSpinning = false;
    };

    const start = Math.max(0, this.roulettePosition - 3);
    const visibleTiles = this.rouletteTiles.slice(start, this.roulettePosition + 4);
    const center = this.roulettePosition - start;
    if (items.length === 1 || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      visibleTiles[center] = winner;
      this.rouletteTiles = visibleTiles;
      finish(center);
      return;
    }

    const passingTiles = drawTiles(items, tiles, visibleTiles.at(-1));
    const winningIndex = visibleTiles.length + passingTiles.length;
    this.rouletteTiles = [...visibleTiles, ...passingTiles, winner, ...drawTiles(items, 3, winner)];
    this.roulettePosition = center;
    await this.$nextTick();
    const track = this.$refs.rouletteDisplay?.$refs.track;
    if (!track || version !== this.rouletteVersion) return;
    await preparePhotos(track);
    if (version !== this.rouletteVersion) return;

    const animation = track.animate(
      [{ transform: offset(center) }, { transform: offset(winningIndex) }],
      { duration, easing: 'cubic-bezier(.12,.81,.20,1)', fill: 'both' }
    );
    this.rouletteAnimation = Vue.markRaw(animation);
    try {
      await animation.finished;
      if (version === this.rouletteVersion) {
        finish(winningIndex);
        await this.$nextTick();
      }
    } catch {
      // A change of filters or view cancels the current draw.
    } finally {
      animation.cancel();
      if (this.rouletteAnimation === animation) this.rouletteAnimation = null;
    }
  },
  async openRouletteResult() {
    if (!this.rouletteResult || this.rouletteOpening) return;
    const result = this.rouletteResult;
    const version = this.rouletteVersion;
    this.rouletteOpening = true;
    try {
      const response = await apiFetch(`/api/items/${result.id}`, { headers: this.guestHeaders(), cache: 'no-store' });
      if (!response.ok) throw new Error('Article indisponible');
      const item = await response.json();
      if (item.owned || (this.rouletteConfig.unreservedOnly && item.booking_count)) throw new Error('Article indisponible');
      if (version === this.rouletteVersion && this.rouletteResult?.id === result.id) {
        Object.assign(result, { booking_count: item.booking_count, user_interested: item.user_interested });
        this.showItemDetail(item);
      }
    } catch {
      if (version === this.rouletteVersion && this.rouletteResult?.id === result.id) {
        this.showNotification('Cet article n’est plus disponible. La liste a été actualisée.', 'error');
        await this.loadRoulette();
      }
    } finally {
      if (version === this.rouletteVersion) this.rouletteOpening = false;
    }
  }
};

export const rouletteDisplay = {
  props: { tiles: Array, position: Number, winner: Boolean, styleName: String },
  template: `<div v-if="tiles.length" class="roulette-window" :data-roulette-style="styleName" aria-hidden="true">
    <div ref="track" class="roulette-track" :style="{ '--roulette-index': position }">
      <div v-for="(tile, index) in tiles" :key="index + '-' + tile.id" class="roulette-tile"
        :class="{ 'roulette-tile-winner': winner && index === position }">
        <product-photo :src="tile.image" eager></product-photo>
        <span class="roulette-tile-name">{{ tile.name }}</span>
      </div>
    </div>
    <div class="roulette-marker"></div>
  </div>`
};
