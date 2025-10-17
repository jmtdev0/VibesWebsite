const { contextBridge, ipcRenderer } = require('electron');

const MEDIA_BASE_URL = 'http://localhost:8000/';

function convertPathToHttp(pathValue) {
  if (!pathValue) {
    return pathValue;
  }

  if (pathValue.startsWith('http://') || pathValue.startsWith('https://')) {
    return pathValue;
  }

  const normalized = pathValue.replace(/\\/g, '/').replace(/^\//, '');
  return `${MEDIA_BASE_URL}${normalized}`;
}

function transformFilePayload(data) {
  if (!data) {
    return data;
  }

  const transformCollection = (collection) => {
    if (!Array.isArray(collection)) {
      return [];
    }

    return collection.map((item) => ({
      ...item,
      path: convertPathToHttp(item.path)
    }));
  };

  return {
    ...data,
    music: transformCollection(data.music),
    extra: transformCollection(data.extra),
    videos: transformCollection(data.videos)
  };
}

// Expose protected methods that allow the renderer process to use
// ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electronAPI', {
  // Scan files from music and videos folders
  scanFiles: async () => {
    const data = await ipcRenderer.invoke('scan-files');
    return transformFilePayload(data);
  },

  onFilesUpdated: (callback) => {
    if (typeof callback !== 'function') {
      return () => {};
    }

    const listener = (_event, payload) => {
      callback(transformFilePayload(payload));
    };

    ipcRenderer.on('files-updated', listener);
    return () => ipcRenderer.removeListener('files-updated', listener);
  },
  
  // Download from YouTube (audio or video)
  downloadYouTube: (url, type) => ipcRenderer.invoke('download-youtube', { url, type }),
  
  // Get application paths
  getAppPath: () => ipcRenderer.invoke('get-app-path'),
  getUserDataPath: () => ipcRenderer.invoke('get-user-data-path'),
  
  // Platform detection
  platform: process.platform,
  
  // Check if running in Electron
  isElectron: true,
  
  // Logging functions
  log: {
    info: (message, data) => ipcRenderer.send('log', 'INFO', message, data),
    warn: (message, data) => ipcRenderer.send('log', 'WARN', message, data),
    error: (message, data) => ipcRenderer.send('log', 'ERROR', message, data),
    debug: (message, data) => ipcRenderer.send('log', 'DEBUG', message, data)
  }
});
