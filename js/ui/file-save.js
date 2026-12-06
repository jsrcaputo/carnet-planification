// File-first JSON save/open helper with optional File System Access API (Chrome/Edge)
// and transparent fallback to standard browser download / file input everywhere else.
import { download, pickFile } from './dom.js';

let activeHandle = null;

export function supportsFileSystemAccess() {
  return typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function';
}

export function hasLinkedFile() {
  return Boolean(activeHandle);
}

export function linkedFileName() {
  return activeHandle?.name || '';
}

export function clearLinkedFile() {
  activeHandle = null;
}

/**
 * Prompts the user to pick a .json file.
 * Uses showOpenFilePicker when available so subsequent Ctrl+S saves back to the same file.
 */
export async function openJsonFile() {
  if (typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function') {
    try {
      const [handle] = await window.showOpenFilePicker({
        multiple: false,
        types: [{ description: 'Sauvegarde Ma planif (.json)', accept: { 'application/json': ['.json'] } }],
      });
      if (!handle) return null;
      const file = await handle.getFile();
      return { file, handle };
    } catch (err) {
      if (err?.name === 'AbortError') return null;
      // Fallback below if blocked by iframe/permissions
    }
  }
  const file = await pickFile();
  return file ? { file, handle: null } : null;
}

export function attachFileHandle(handle) {
  activeHandle = handle || null;
}

/**
 * Saves JSON text either directly to the linked file handle (when saveAs is false),
 * via showSaveFilePicker (when supported and saveAs is true or no handle yet),
 * or via standard download() fallback.
 */
export async function saveJsonFile(filename, text, { saveAs = false } = {}) {
  const canFSA = supportsFileSystemAccess();
  if (canFSA) {
    try {
      let handle = saveAs ? null : activeHandle;
      if (!handle) {
        handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: 'Sauvegarde Ma planif (.json)', accept: { 'application/json': ['.json'] } }],
        });
      }
      if (!handle) return { ok: false, cancelled: true };
      const writable = await handle.createWritable();
      await writable.write(text);
      await writable.close();
      activeHandle = handle;
      return { ok: true, mode: 'file', name: handle.name || filename };
    } catch (err) {
      if (err?.name === 'AbortError') return { ok: false, cancelled: true };
      // If permission failed or FSA is restricted, fall back seamlessly to download()
      activeHandle = null;
    }
  }
  download(filename, text);
  return { ok: true, mode: 'download', name: filename };
}
