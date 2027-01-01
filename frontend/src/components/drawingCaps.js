import * as drawingModule from '../drawing/index.js';

// Stage 3 modules from Astra may not exist yet in this branch; import.meta.glob avoids build errors
// when absent and automatically picks them up with their contract exports once added.
const draftModules = import.meta.glob('../drawing/drafts.js', { eager: true });
const draftModule = Object.values(draftModules)[0] ?? null;

export const createDrawingEngine = drawingModule.createDrawingEngine;
export const createPlayer = drawingModule.createPlayer ?? null;
export const encodeDocument = drawingModule.encodeDocument ?? null;
export const decodeDocument = drawingModule.decodeDocument ?? null;

export const drafts = draftModule
  ? {
      save: draftModule.save,
      load: draftModule.load,
      remove: draftModule.remove,
      clearUser: draftModule.clearUser,
      flush: draftModule.flush,
    }
  : null;
