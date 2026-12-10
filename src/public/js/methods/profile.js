import { maxFeaturedIds } from '../settings.js';

export const profileMethods = {
  toggleProfilePicker(block) {
    this.profilePicker = this.profilePicker === block ? null : block;
    this.clearFilters();
    this.queueCatalog(0);
  },
  toggleProfileItem(block, item) {
    const index = block.itemIds.indexOf(item.id);
    if (index >= 0) {
      block.itemIds.splice(index, 1);
    } else if (block.itemIds.length < this.preferenceLimit) {
      this.profileItems[item.id] = item;
      block.itemIds.push(item.id);
    }
  },
  profileCarouselItems(block) {
    return block.itemIds.map(id => this.profileItems[id]).filter(Boolean);
  },
  async loadProfileItems(categories) {
    const request = ++this.profileRequest;
    const ids = [...new Set(categories.flatMap(category =>
      (category.blocks || []).filter(block => block.type === 'carousel').flatMap(block => block.itemIds)
    ))];
    this.profileLoading = ids.length > 0;
    this.profileError = false;
    if (!ids.length) return;
    try {
      const batches = [];
      for (let start = 0; start < ids.length; start += maxFeaturedIds) {
        batches.push(ids.slice(start, start + maxFeaturedIds));
      }
      const items = await Promise.all(batches.map(batch => this.fetchItemsByIds(batch)));
      if (request !== this.profileRequest) return;
      for (const id of ids) delete this.profileItems[id];
      for (const item of items.flat()) this.profileItems[item.id] = item;
    } catch {
      if (request === this.profileRequest) this.profileError = true;
    } finally {
      if (request === this.profileRequest) this.profileLoading = false;
    }
  }
};
