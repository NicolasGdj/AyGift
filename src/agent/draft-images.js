import { randomUUID } from 'node:crypto';
import { readCroppedImage } from '../routes/itemImages.js';
import { invalidDraft } from './actions/schema.js';

const maxDraftImageBytes = 6 * 1024 * 1024;
const supportsDraftPhoto = action => ['create_item', 'edit_item'].includes(action?.type);
export function stageDraftImage(actions, images, index, imageData) {
  if (!Array.isArray(actions) || !Number.isInteger(index) || !supportsDraftPhoto(actions[index])) {
    throw invalidDraft('Choisissez un article proposé pour cette photo.');
  }
  let photo;
  try {
    photo = readCroppedImage(imageData);
  } catch (error) {
    throw invalidDraft(error.message);
  }
  const ref = 'draft-image:' + randomUUID();
  const updated = actions.map((action, position) => position === index ? { ...action, image: ref } : action);
  const staged = usedDraftImages(updated, new Map(images).set(ref, photo));
  const bytes = [...staged.values()].reduce((total, image) => total + image.bytes.length, 0);
  if (bytes > maxDraftImageBytes) throw invalidDraft('Les photos de ce brouillon dépassent 6 Mo.');
  return { actions: updated, images: staged };
}

export function usedDraftImages(actions, images) {
  const result = new Map();
  for (const action of actions) {
    if (supportsDraftPhoto(action) && images.has(action.image)) result.set(action.image, images.get(action.image));
  }
  return result;
}
