export {
  createDrawingEngine,
  createPlayer,
  decodeDocument,
  encodeDocument,
} from '../drawing/index.js';

import * as draftStore from '../drawing/drafts.js';

export const drafts = {
  save: draftStore.save,
  load: draftStore.load,
  remove: draftStore.remove,
  clearUser: draftStore.clearUser,
  flush: draftStore.flush,
};
