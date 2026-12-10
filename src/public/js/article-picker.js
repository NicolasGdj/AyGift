export const articlePicker = {
  props: {
    page: Object, modelValue: String, selected: Array, categories: Object, limit: Number
  },
  emits: ['update:modelValue', 'pick', 'more'],
  template: `<div class="profile-picker">
    <label class="input-group">
      Rechercher un article
      <input type="search" :value="modelValue" placeholder="Nom ou catégorie"
        @input="$emit('update:modelValue', $event.target.value)">
    </label>
    <ul v-if="page.items.length" class="picker-list">
      <li v-for="item in page.items" :key="item.id">
        <button type="button" class="picker-choice" :aria-pressed="selected.includes(item.id)"
          :disabled="selected.length >= limit && !selected.includes(item.id)" @click="$emit('pick', item)">
          <span class="admin-thumb"><product-photo :src="item.image"></product-photo></span>
          <span class="row-label"><strong>{{ item.name }}</strong>
            <span class="hint">{{ categories[item.category_id] }}{{ item.owned ? ' · Possédé' : '' }}</span>
          </span>
          <ui-icon :name="selected.includes(item.id) ? 'check' : 'plus'"></ui-icon>
        </button>
      </li>
    </ul>
    <p v-else-if="!page.error" class="hint" role="status">{{ page.pending ? 'Chargement…' : 'Aucun article trouvé.' }}</p>
    <p v-if="page.error" class="error-text" role="alert">Impossible de charger les articles.</p>
    <button v-if="page.error || page.hasMore" type="button" class="btn back-btn btn-small" :disabled="page.pending"
      @click="$emit('more')">{{ page.error ? 'Réessayer' : 'Afficher plus' }}</button>
  </div>`
};
