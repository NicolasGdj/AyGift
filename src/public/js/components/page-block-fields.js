import { render } from '/render/page-block-fields.js';
import { editorKey } from '../methods/pages.js';
import { maxPreferenceRows } from '../settings.js';

export const pageBlockFields = {
  render,
  props: {
    block: { type: Object, required: true },
    accent: String,
    tableRowsOnly: Boolean,
    tableRowLimit: { type: Number, default: maxPreferenceRows }
  },
  data: () => ({ preferenceLimit: maxPreferenceRows }),
  methods: { editorKey }
};
