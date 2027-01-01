import * as drawingModule from '../drawing/index.js';

// Stage 3 modules from Astra may not exist yet in this branch; import.meta.glob avoids build errors
// when absent and automatically picks them up with their contract exports once added.
const draftModules = import.meta.glob('../drawing/drafts.js', { eager: true });
const draftModule = Object.values(draftModules)[0] ?? null;

function optionalFn(mod, name) {
  return mod && typeof mod[name] === 'function' ? mod[name] : null;
}

export const createDrawingEngine = drawingModule.createDrawingEngine;
export const createPlayer = optionalFn(drawingModule, 'createPlayer');
export const encodeDocument = optionalFn(drawingModule, 'encodeDocument');
export const decodeDocument = optionalFn(drawingModule, 'decodeDocument');

export const drafts = draftModule
  ? {
      save: optionalFn(draftModule, 'save'),
      load: optionalFn(draftModule, 'load'),
      remove: optionalFn(draftModule, 'remove'),
      clearUser: optionalFn(draftModule, 'clearUser'),
      flush: optionalFn(draftModule, 'flush'),
    }
  : null;
