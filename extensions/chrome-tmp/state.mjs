// FileSystemDirectoryHandle can be stored in IndexedDB, unlike JSON storage.
let openPromise;

function database() {
  if (!openPromise) {
    openPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open('chrome-tmp', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('state');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return openPromise;
}

export async function getState(key) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = db.transaction('state').objectStore('state').get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function putState(key, value) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('state', 'readwrite');
    const store = tx.objectStore('state');
    if (value == null) store.delete(key);
    else store.put(value, key);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

export function describe(error) {
  if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
    return 'Chrome needs file access. Reconnect the folder and allow read and write access.';
  }
  if (error.name === 'NotFoundError') {
    return 'Check that the folder and both sync files are available on this computer.';
  }
  return String(error.message || error).slice(0, 210);
}
