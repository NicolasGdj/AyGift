import { maxFeaturedIds } from '../../public/js/settings.js';
import { id, invalidDraft } from './schema.js';

const topSize = 3;
const card = ({ id, name, image, price, category_id }) => ({ id, name, image, price, category_id });

export default {
  type: 'set_top_picks',
  properties: { item_ids: { type: 'array', maxItems: topSize, items: id } },

  preview({ item_ids }, draft) {
    if (new Set(item_ids).size !== item_ids.length) throw invalidDraft('Chaque article ne peut apparaître qu’une fois dans le Top 3.');
    const selection = item_ids.map(itemId => draft.snapshotItem(itemId));
    if (selection.some(item => item.owned)) throw invalidDraft('Le Top 3 est réservé aux idées cadeaux.');
    const { featuredIds, featuredLimit, featuredEnabled } = draft.settings;
    const top = ids => ids.map(itemId => draft.items.get(itemId)).filter(item => item && !item.owned).slice(0, topSize);
    const before = top(featuredIds);
    const replaced = new Set([...item_ids, ...before.map(item => item.id)]);
    const afterIds = [...item_ids, ...featuredIds.filter(itemId => !replaced.has(itemId))].slice(0, maxFeaturedIds);
    draft.settings.featuredIds = afterIds;
    return {
      before: before.map(card), after: top(afterIds).map(card), selection: selection.map(card),
      originalIds: featuredIds, featuredIds: afterIds,
      visibleCount: Math.min(topSize, featuredLimit), enabled: featuredEnabled
    };
  },

  async apply(_action, { featuredIds }, { editSettings }) {
    const settings = await editSettings();
    settings.featuredIds = featuredIds;
  }
};
