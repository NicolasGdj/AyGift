import { guestPageVisibility } from '../../public/js/settings.js';

export default {
  type: 'set_page',
  properties: {
    key: { type: 'string', enum: [...Object.values(guestPageVisibility), 'featuredEnabled', 'recentEnabled'] },
    enabled: { type: 'boolean' }
  },

  preview({ key, enabled }, { settings }) {
    const before = settings[key];
    settings[key] = enabled;
    return { key, before, after: enabled };
  },

  async apply({ key }, { after }, { editSettings }) {
    const settings = await editSettings();
    settings[key] = after;
  }
};
