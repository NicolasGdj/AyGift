import { markRaw } from '/vendor/vue.js';
const maxLocalBytes = 25 * 1024 * 1024;
const maxCroppedBytes = 2 * 1024 * 1024;
const cropRatios = { square: 1, landscape: 4 / 3, portrait: 3 / 4 };
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function cropGeometry(image, { imageRotate, imageRatio, imageX, imageY }, zoom) {
  const turned = imageRotate % 180 !== 0;
  const width = turned ? image.naturalHeight : image.naturalWidth;
  const height = turned ? image.naturalWidth : image.naturalHeight;
  const ratio = cropRatios[imageRatio] || width / height;
  const cropWidth = Math.min(width, height * ratio) / zoom;
  const cropHeight = Math.min(height, cropWidth / ratio);
  return {
    ratio, width, height, cropWidth, cropHeight,
    left: (width - cropWidth) * imageX / 100,
    top: (height - cropHeight) * imageY / 100
  };
}

function renderCrop(canvas, image, { width, height, cropWidth, cropHeight, left, top }, rotation, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(cropWidth, cropHeight));
  const targetWidth = Math.max(1, Math.round(cropWidth * scale));
  const targetHeight = Math.max(1, Math.round(cropHeight * scale));
  if (canvas.width !== targetWidth) canvas.width = targetWidth;
  if (canvas.height !== targetHeight) canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  ctx.resetTransform();
  ctx.clearRect(0, 0, targetWidth, targetHeight);
  ctx.scale(targetWidth / cropWidth, targetHeight / cropHeight);
  ctx.translate(width / 2 - left, height / 2 - top);
  ctx.rotate(rotation * Math.PI / 180);
  ctx.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
}

function pointerCenter(points) {
  const [first, second] = points;
  return second ? { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 } : first;
}

function pointerDistance([first, second]) {
  return second ? Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)) : 1;
}

function positionPercent(offset, available) {
  return available > 0 ? clamp(100 * offset / available, 0, 100) : 50;
}

export const imageMethods = {
  async openItemImage() {
    this.imageEditor = {
      url: this.itemForm.image,
      crop: {
        imageSource: this.imageSource,
        imageRatio: this.imageRatio,
        imageZoom: this.imageZoom,
        imageX: this.imageX,
        imageY: this.imageY,
        imageRotate: this.imageRotate
      }
    };
    await this.$nextTick();
    this.drawImageCrop();
  },
  applyItemImage() {
    if (this.imageLoading) return;
    this.imageError = '';
    this.imageDragging = false;
    this.imageEditor = null;
  },
  cancelItemImage() {
    const { url, crop } = this.imageEditor;
    this.resetImage();
    Object.assign(this, crop);
    this.itemForm.image = url;
    this.imageEditor = null;
  },
  resetImage() {
    this.imageRequest++;
    this.imageSource = null;
    this.imageLoading = false;
    this.imageError = '';
    this.imageDragging = false;
    this.imagePointers.clear();
    this.imageCropActive = false;
    cancelAnimationFrame(this.imageCropFrame);
    this.imageCropFrame = 0;
    this.imageRatio = 'original';
    this.resetImageCrop();
  },
  resetImageCrop() {
    this.imageZoom = 1;
    this.imageX = 50;
    this.imageY = 50;
    this.imageRotate = 0;
    this.queueImageCrop();
  },
  async pickImage(file) {
    if (!file) return;
    if (file.size > maxLocalBytes || (file.type && !file.type.startsWith('image/'))) {
      this.imageError = 'Choisissez une image de moins de 25 Mo.';
      return;
    }
    const url = URL.createObjectURL(file);
    try {
      await this.loadImageSource(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  },
  async loadImageSource(url) {
    const request = ++this.imageRequest;
    this.imageError = '';
    this.imageLoading = true;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = url;
    try {
      await image.decode();
      if (request !== this.imageRequest) return;
      this.resetImage();
      this.imageSource = markRaw(image);
      await this.$nextTick();
      this.drawImageCrop();
      this.$refs.imageCanvas?.scrollIntoView({ block: 'nearest' });
    } catch {
      if (request === this.imageRequest) this.imageError = 'Cette image ne peut pas être recadrée. Essayez un fichier JPEG, PNG ou WebP depuis votre appareil.';
    } finally {
      if (request === this.imageRequest) this.imageLoading = false;
    }
  },
  dropImage(event) {
    this.imageDragging = false;
    this.pickImage(event.dataTransfer.files[0]);
  },
  removeItemImage() {
    this.resetImage();
    this.itemForm.image = '';
  },
  rotateImage() {
    [this.imageX, this.imageY] = [100 - this.imageY, this.imageX];
    this.imageRotate = (this.imageRotate + 90) % 360;
    this.queueImageCrop();
  },
  queueImageCrop() {
    if (!this.imageSource || this.imageCropFrame) return;
    this.imageCropFrame = requestAnimationFrame(() => {
      this.imageCropFrame = 0;
      this.drawImageCrop();
    });
  },
  drawImageCrop() {
    const canvas = this.$refs.imageCanvas;
    if (canvas && this.imageSource) {
      renderCrop(canvas, this.imageSource, cropGeometry(this.imageSource, this, this.imageZoom), this.imageRotate, 650);
    }
  },
  transformImageCrop(zoom, fromX = .5, fromY = .5, toX = fromX, toY = fromY) {
    const previous = cropGeometry(this.imageSource, this, this.imageZoom);
    this.imageZoom = clamp(zoom, 1, 4);
    const next = cropGeometry(this.imageSource, this, this.imageZoom);
    this.imageX = positionPercent(previous.left + previous.cropWidth * fromX - next.cropWidth * toX, next.width - next.cropWidth);
    this.imageY = positionPercent(previous.top + previous.cropHeight * fromY - next.cropHeight * toY, next.height - next.cropHeight);
    this.queueImageCrop();
  },
  startImageGesture(event) {
    if (this.itemSaving || event.button !== 0 || this.imagePointers.size >= 2) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    this.imagePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    this.imageCropActive = true;
  },
  moveImageGesture(event) {
    if (!this.imagePointers.has(event.pointerId)) return;
    const before = [...this.imagePointers.values()];
    this.imagePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const after = [...this.imagePointers.values()];
    const from = pointerCenter(before);
    const to = pointerCenter(after);
    const frame = event.currentTarget.getBoundingClientRect();
    if (!frame.width || !frame.height) return;
    this.transformImageCrop(
      this.imageZoom * pointerDistance(after) / pointerDistance(before),
      (from.x - frame.left) / frame.width, (from.y - frame.top) / frame.height,
      (to.x - frame.left) / frame.width, (to.y - frame.top) / frame.height
    );
  },
  endImageGesture(event) {
    this.imagePointers.delete(event.pointerId);
    this.imageCropActive = this.imagePointers.size > 0;
  },
  useImageCropKeys(event) {
    if (this.itemSaving) return;
    const offsets = { ArrowLeft: [-.05, 0], ArrowRight: [.05, 0], ArrowUp: [0, -.05], ArrowDown: [0, .05] };
    const offset = offsets[event.key];
    if (offset) {
      event.preventDefault();
      this.transformImageCrop(this.imageZoom, .5, .5, .5 + offset[0], .5 + offset[1]);
    } else if (['+', '=', '-'].includes(event.key)) {
      event.preventDefault();
      this.transformImageCrop(this.imageZoom + (event.key === '-' ? -.15 : .15));
    }
  },
  croppedImageData() {
    if (!this.imageSource) return undefined;
    const canvas = document.createElement('canvas');
    const crop = cropGeometry(this.imageSource, this, this.imageZoom);
    for (const maxSide of [1200, 960, 720, 600]) {
      renderCrop(canvas, this.imageSource, crop, this.imageRotate, maxSide);
      const encoded = canvas.toDataURL('image/webp', .9).split(',')[1];
      if (encoded && encoded.length <= Math.floor(maxCroppedBytes / 3) * 4) return encoded;
    }
    throw new Error('L’image recadrée est trop volumineuse.');
  }
};
