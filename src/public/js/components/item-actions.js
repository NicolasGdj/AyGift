import { render } from '/render/item-actions.js';

export const itemActions = {
  props: { item: Object, includeReactivation: Boolean, reactivating: Boolean },
  emits: ['duplicate', 'renew', 'mark-owned', 'reactivate', 'clear-reservations', 'delete'],
  methods: {
    choose(action) {
      this.$refs.menu.open = false;
      this.$refs.trigger.focus();
      this.$emit(action, this.item);
    }
  },
  render
};
