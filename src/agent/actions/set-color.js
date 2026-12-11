export default {
  type: 'set_color',
  properties: {
    key: { enum: ['accent', 'background', 'surface', 'text', 'reservation'] },
    color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' }
  },

  preview({ key, color }, { settings }) {
    const before = settings.colors[key];
    const after = color.toLowerCase();
    settings.colors[key] = after;
    return { key, before, after };
  },

  async apply({ key }, { after }, { editSettings }) {
    const settings = await editSettings();
    settings.colors[key] = after;
  }
};
