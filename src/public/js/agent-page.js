import { render as renderContent } from '/render/agent-page-content.js';
import { render as renderBlock } from '/render/agent-page-block.js';
import { render as renderEditor } from '/render/agent-page-editor.js';
import { agentItemSelection } from './agent-item-selection.js';
import { editorKey, profileBlockTypes } from './methods/pages.js';
import { defaultSettings, maxPreferenceRows } from './settings.js';

const agentPageBlock = {
  render: renderBlock,
  props: { block: Object, items: Array, categories: Object, edit: Boolean },
  components: { AgentItemSelection: agentItemSelection },
  data: () => ({ blockTypes: profileBlockTypes, preferenceLimit: maxPreferenceRows,
    accent: defaultSettings.colors.accent, showPicker: false }),
  computed: {
    itemNames() { return Object.fromEntries(this.items.map(({ id, name }) => [id, name])); }
  }
};

export const agentPageContent = {
  render: renderContent,
  props: { value: [Object, String], items: Array },
  components: { AgentPageBlock: agentPageBlock }
};

export const agentPageEditor = {
  render: renderEditor,
  props: { action: Object, preview: Object, categories: Object },
  components: { AgentPageBlock: agentPageBlock },
  data: () => ({ blockTypes: profileBlockTypes, preferenceLimit: maxPreferenceRows, newBlockType: '' }),
  methods: {
    editorKey,
    addBlock() {
      if (!this.newBlockType) return;
      (this.action.blocks ??= []).push(structuredClone(profileBlockTypes[this.newBlockType].value));
      this.newBlockType = '';
    }
  }
};
