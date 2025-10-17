const { app, BrowserWindow, ipcMain, protocol } = require('electron');
const path = require('path');
const fs = require('fs').promises;
const fsSync = require('fs');
const { spawn } = require('child_process');
const chokidar = require('chokidar');

// Fix GPU process errors on some systems
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu-sandbox');

let mainWindow;
let pythonProcess;
let fileWatcher;
let watchDebounceTimer;

const WATCH_DEBOUNCE_MS = 750;

// ============================================
// SISTEMA DE LOGGING
// ============================================

// Crear directorio de logs en la carpeta de la aplicación
const logsDir = path.join(__dirname, 'logs');
if (!fsSync.existsSync(logsDir)) {
  fsSync.mkdirSync(logsDir, { recursive: true });
}

// Nombre del archivo de log con timestamp único por ejecución
const getLogFileName = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  
  // Formato: vibes-YYYY-MM-DD_HH-MM-SS.log
  return `vibes-${year}-${month}-${day}_${hours}-${minutes}-${seconds}.log`;
};

const logFilePath = path.join(logsDir, getLogFileName());

// Función para escribir logs
const writeLog = (level, message, data = null) => {
  const timestamp = new Date().toISOString();
  let logEntry = `[${timestamp}] [${level}] ${message}`;
  
  if (data) {
    logEntry += `\n${JSON.stringify(data, null, 2)}`;
  }
  
  logEntry += '\n';
  
  // Escribir en archivo
  fsSync.appendFileSync(logFilePath, logEntry, 'utf8');
  
  // También mostrar en consola
  console.log(logEntry.trim());
};

// Funciones de logging por nivel
const logger = {
  info: (message, data) => writeLog('INFO', message, data),
  warn: (message, data) => writeLog('WARN', message, data),
  error: (message, data) => writeLog('ERROR', message, data),
  debug: (message, data) => writeLog('DEBUG', message, data)
};

// Log inicial
logger.info('=== Vibes Website Iniciada ===');
logger.info(`Directorio de logs: ${logsDir}`);
logger.info(`Archivo de log: ${logFilePath}`);

// Create the browser window
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    autoHideMenuBar: true, // Oculta la barra de menú (se puede mostrar con Alt)
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // Habilitar debugging remoto para Playwright
      webSecurity: true
    },
    icon: path.join(__dirname, 'icon.png')
  });

  // Opción alternativa: eliminar completamente el menú
  // mainWindow.setMenu(null);

  mainWindow.loadFile('index.html');
  
  // Open DevTools temporarily to debug (uncomment if needed)
  mainWindow.webContents.openDevTools();

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Initialize app
app.whenReady().then(() => {
  // Register file protocol to serve music and videos
  protocol.registerFileProtocol('local-file', (request, callback) => {
    const url = request.url.replace('local-file://', '');
    const filePath = path.join(__dirname, url);
    callback({ path: filePath });
  });
  
  createWindow();
  startPythonServer();
  setupFileWatchers();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// Quit when all windows are closed
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  teardownFileWatchers();
  stopPythonServer();
});

// Start Python server as subprocess
function startPythonServer() {
  const pythonPath = process.platform === 'win32' ? 'python' : 'python3';
  const serverPath = path.join(__dirname, 'server.py');
  
  pythonProcess = spawn(pythonPath, [serverPath], {
    cwd: __dirname
  });

  pythonProcess.stdout.on('data', (data) => {
    logger.info(`Python stdout: ${data.toString().trim()}`);
  });

  pythonProcess.stderr.on('data', (data) => {
    logger.warn(`Python stderr: ${data.toString().trim()}`);
  });

  pythonProcess.on('close', (code) => {
    logger.info(`Python process exited with code ${code}`);
  });
  
  pythonProcess.on('error', (error) => {
    logger.error('Python process error', { error: error.message });
  });
}

function stopPythonServer() {
  if (pythonProcess) {
    logger.info('Deteniendo servidor Python...');
    pythonProcess.kill();
    pythonProcess = null;
  }
}

// IPC Handlers
// Handle logging from renderer process
ipcMain.on('log', (event, level, message, data) => {
  writeLog(level, message, data);
});

// Handle file scanning request
async function performFilesScan(trigger = 'manual') {
  const logFn = trigger === 'watcher' ? logger.debug : logger.info;
  const musicPath = path.join(__dirname, 'music');
  const extraPath = path.join(__dirname, 'extra');
  const videosPath = path.join(__dirname, 'videos');

  logFn('Iniciando escaneo de archivos...', { trigger });

  [musicPath, extraPath, videosPath].forEach((dirPath) => {
    if (!fsSync.existsSync(dirPath)) {
      fsSync.mkdirSync(dirPath, { recursive: true });
    }
  });

  try {
    await fs.access(musicPath);
    await fs.access(videosPath);
  } catch (err) {
    logger.error('Music or videos directory not found', { error: err.message, trigger });
    return { music: [], extra: [], videos: [], videoFolders: [] };
  }

  const musicFiles = await scanDirectory(musicPath, __dirname);
  const extraFiles = await scanDirectory(extraPath, __dirname);
  const videoData = await scanVideoDirectory(videosPath, __dirname);

  logFn('Escaneo completado', {
    trigger,
    musicFiles: musicFiles.length,
    extraFiles: extraFiles.length,
    videoFiles: videoData.files.length
  });

  return {
    music: musicFiles,
    extra: extraFiles,
    videos: videoData.files,
    videoFolders: videoData.folders
  };
}

ipcMain.handle('scan-files', async () => {
  try {
    return await performFilesScan('ipc');
  } catch (error) {
    logger.error('Error scanning files', { error: error.message, stack: error.stack });
    return { music: [], extra: [], videos: [], videoFolders: [] };
  }
});

function scheduleFilesBroadcast() {
  if (watchDebounceTimer) {
    clearTimeout(watchDebounceTimer);
  }

  watchDebounceTimer = setTimeout(async () => {
    try {
      const data = await performFilesScan('watcher');
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('files-updated', data);
      }
    } catch (error) {
      logger.error('Error broadcasting file change', { error: error.message, stack: error.stack });
    }
  }, WATCH_DEBOUNCE_MS);
}

function setupFileWatchers() {
  if (fileWatcher) {
    return;
  }

  const directoriesToWatch = ['music', 'extra', 'videos'].map((folder) => path.join(__dirname, folder));

  directoriesToWatch.forEach((dirPath) => {
    if (!fsSync.existsSync(dirPath)) {
      fsSync.mkdirSync(dirPath, { recursive: true });
    }
  });

  fileWatcher = chokidar.watch(directoriesToWatch, {
    persistent: true,
    ignoreInitial: true,
    depth: 5,
    awaitWriteFinish: {
      stabilityThreshold: 750,
      pollInterval: 100
    }
  });

  const handleWatcherEvent = (event, changedPath) => {
    const relativePath = path.relative(__dirname, changedPath || '');
    logger.debug('Cambio en sistema de archivos detectado', { event, path: relativePath });
    scheduleFilesBroadcast();
  };

  fileWatcher.on('add', (pathChanged) => handleWatcherEvent('add', pathChanged));
  fileWatcher.on('change', (pathChanged) => handleWatcherEvent('change', pathChanged));
  fileWatcher.on('unlink', (pathChanged) => handleWatcherEvent('unlink', pathChanged));
  fileWatcher.on('addDir', (pathChanged) => handleWatcherEvent('addDir', pathChanged));
  fileWatcher.on('unlinkDir', (pathChanged) => handleWatcherEvent('unlinkDir', pathChanged));
  fileWatcher.on('error', (error) => {
    logger.error('File watcher error', { error: error.message });
  });
}

function teardownFileWatchers() {
  if (watchDebounceTimer) {
    clearTimeout(watchDebounceTimer);
    watchDebounceTimer = null;
  }

  if (fileWatcher) {
    fileWatcher.close();
    fileWatcher = null;
  }
}

// Recursive directory scanner
async function scanDirectory(dirPath, basePath) {
  const files = [];
  
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      const relativePath = path.relative(basePath, fullPath).replace(/\\/g, '/');
      
      if (entry.isDirectory()) {
        const subFiles = await scanDirectory(fullPath, basePath);
        files.push(...subFiles);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        const audioExts = ['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac', '.mp4'];
        
        if (audioExts.includes(ext)) {
          files.push({
            name: entry.name,
            path: relativePath
          });
        }
      }
    }
  } catch (error) {
    console.error(`Error scanning directory ${dirPath}:`, error);
  }
  
  return files;
}

// Scan video directory with folder structure
async function scanVideoDirectory(dirPath, basePath) {
  const files = [];
  const folders = new Set();
  
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      const relativePath = path.relative(basePath, fullPath).replace(/\\/g, '/');
      
      if (entry.isDirectory()) {
        folders.add(entry.name);
        const subData = await scanVideoDirectoryRecursive(fullPath, basePath);
        files.push(...subData);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        const videoExts = ['.mp4', '.webm', '.mkv', '.avi', '.mov', '.flv'];
        
        if (videoExts.includes(ext)) {
          files.push({
            name: entry.name,
            path: relativePath
          });
        }
      }
    }
  } catch (error) {
    console.error(`Error scanning video directory ${dirPath}:`, error);
  }
  
  return { files, folders: Array.from(folders) };
}

async function scanVideoDirectoryRecursive(dirPath, basePath) {
  const files = [];
  
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      const relativePath = path.relative(basePath, fullPath).replace(/\\/g, '/');
      
      if (entry.isDirectory()) {
        const subFiles = await scanVideoDirectoryRecursive(fullPath, basePath);
        files.push(...subFiles);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        const videoExts = ['.mp4', '.webm', '.mkv', '.avi', '.mov', '.flv'];
        
        if (videoExts.includes(ext)) {
          files.push({
            name: entry.name,
            path: relativePath
          });
        }
      }
    }
  } catch (error) {
    console.error(`Error scanning directory ${dirPath}:`, error);
  }
  
  return files;
}

// Handle YouTube download requests (delegated to Python server)
ipcMain.handle('download-youtube', async (event, { url, type }) => {
  try {
    const response = await fetch(`http://localhost:5000/api/download/${type}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url })
    });
    
    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Error downloading from YouTube:', error);
    return { success: false, error: error.message };
  }
});

// Get app path for resources
ipcMain.handle('get-app-path', () => {
  return app.getAppPath();
});

// Get user data path
ipcMain.handle('get-user-data-path', () => {
  return app.getPath('userData');
});
