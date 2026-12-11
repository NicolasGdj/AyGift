import { id, invalidDraft } from './schema.js';

export default {
  type: 'renew_interest',
  properties: { id },

  preview(action, draft) {
    const before = draft.snapshotItem(action.id);
    if (before.owned) throw invalidDraft('Seule une envie du catalogue peut être renouvelée.');
    return { before, enabled: draft.settings.recentEnabled };
  },

  async apply(action, _preview, { catalog, options, renewedAt }) {
    await catalog.Item.update({ last_interest_date: renewedAt }, { ...options, where: { id: action.id } });
  }
};
