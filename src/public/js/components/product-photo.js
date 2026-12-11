import { render as productPhotoRender } from '/render/product-photo.js';

export const productPhoto = {
  props: { src: String, eager: Boolean },
  emits: ['unavailable'],
  data() { return { failedSource: null }; },
  computed: {
    placeholder() { return !this.src || this.src === this.failedSource; }
  },
  watch: {
    src() { this.failedSource = null; }
  },
  methods: {
    showPlaceholder() {
      if (this.placeholder) return;
      this.failedSource = this.src;
      this.$emit('unavailable');
    }
  },
  render: productPhotoRender
};
