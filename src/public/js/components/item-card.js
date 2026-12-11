import { render as itemCardRender } from '/render/item-card.js';
import { formatPrice } from '../methods/items.js';

export const itemCard = {
  props: ['item', 'category', 'preview', 'interested', 'count', 'pending', 'priority', 'podium', 'examplesOnly', 'readOnly'],
  emits: ['details', 'interest'],
  methods: { formatPrice },
  render: itemCardRender
};
