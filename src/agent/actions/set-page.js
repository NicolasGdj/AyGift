export default {
  type: 'set_page',
  properties: {
    key: { enum: ['rouletteEnabled', 'avoidEnabled', 'featuredEnabled', 'recentEnabled'] },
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
