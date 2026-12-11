import { render as articlePickerRender } from '/render/article-picker.js';
export const articlePicker = {
  props: {
    page: Object, modelValue: String, selected: Array, categories: Object, limit: Number
  },
  emits: ['update:modelValue', 'pick', 'more'],
  render: articlePickerRender
};
