// Configuración de la aplicación
let filesData = null;
let musicList_data = [];
let extraAudioList_data = [];
let videosList_data = [];
let enabledVideos = new Set(); // IDs de vídeos habilitados
let folderSelectionCache = {}; // map folderPath -> Set of indices previously selected
let currentSongIndex = 0;
let currentExtraAudioIndex = -1; // -1 means no extra audio playing
let availableVideos = [];
let isPlaying = false;
let isExtraAudioPlaying = false;
let lastPlayedVideoPath = null; // relative path of last played video to avoid immediate repeats
let activeVideoElement = null;
let inactiveVideoElement = null;
let activeAudioElement = null;
let inactiveAudioElement = null;
let isCrossfading = false;
let videoTimeoutId = null; // timeout for fixed duration video playback
let searchHandlersAttached = false;

// Dragging state for progress bars
let isAudioSeeking = false;
let isExtraAudioSeeking = false;
let isVideoSeeking = false;

// Settings
let settings = {
    videoDurationMode: 'full', // 'full' or 'fixed'
    fixedDuration: 30 // seconds
};

// Elementos del DOM
const video1 = document.getElementById('video1');
const video2 = document.getElementById('video2');
const audioPlayer = document.getElementById('audio-player');
const audioPlayer2 = document.getElementById('audio-player-2');
const playBtn = document.getElementById('play-btn');
const muteBtn = document.getElementById('mute-btn');
const leftPanelActivator = document.getElementById('left-panel-activator');
const rightPanelActivator = document.getElementById('right-panel-activator');
const currentSongSpan = document.getElementById('current-song');
const currentVideoSpan = document.getElementById('current-video');
const currentVideoName = document.getElementById('current-video-name');

// Audio controls
const audioControl = document.getElementById('audio-control');
const audioVolumeSlider = document.getElementById('audio-volume-slider');
const audioVolumePercentage = document.getElementById('audio-volume-percentage');
const audioVolumeIcon = document.getElementById('audio-volume-icon');
const audioProgress = document.getElementById('audio-progress');
const audioCurrentTime = document.getElementById('audio-current-time');
const audioDuration = document.getElementById('audio-duration');

// Extra audio controls
const extraAudioPlayer = document.getElementById('extra-audio-player');
const extraAudioControl = document.getElementById('extra-audio-control');
const extraAudioVolumeSlider = document.getElementById('extra-audio-volume-slider');
const extraAudioVolumePercentage = document.getElementById('extra-audio-volume-percentage');
const extraAudioVolumeIcon = document.getElementById('extra-audio-volume-icon');
const extraAudioProgress = document.getElementById('extra-audio-progress');
const extraAudioCurrentTime = document.getElementById('extra-audio-current-time');
const extraAudioDuration = document.getElementById('extra-audio-duration');

// Video controls
const videoControl = document.getElementById('video-control');
const videoVolumeSlider = document.getElementById('video-volume-slider');
const videoVolumePercentage = document.getElementById('video-volume-percentage');
const videoVolumeIcon = document.getElementById('video-volume-icon');
const videoProgress = document.getElementById('video-progress');
const videoCurrentTime = document.getElementById('video-current-time');
const videoDuration = document.getElementById('video-duration');

const musicSelector = document.getElementById('music-selector');
const musicList = document.getElementById('music-list');
const extraAudioSelector = document.getElementById('extra-audio-selector');
const extraAudioList = document.getElementById('extra-audio-list');
const stopExtraAudioBtn = document.getElementById('stop-extra-audio');
const videoSelector = document.getElementById('video-selector');
const videoList = document.getElementById('video-list');
const toggleAllVideosBtn = document.getElementById('toggle-all-videos');
const videoLoader = document.getElementById('video-loader');

// Variables para debounce del video seek
let videoSeekTimeout = null;
let pendingVideoSeekTime = null;

// Inicialmente video1 y audioPlayer son los activos
activeVideoElement = video1;
inactiveVideoElement = video2;
activeAudioElement = audioPlayer;
inactiveAudioElement = audioPlayer2;

// DEBUG: Interceptar cambios en currentTime para detectar resets no deseados
const originalCurrentTimeDescriptor = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
const originalCurrentTimeSetter = originalCurrentTimeDescriptor.set;
const originalCurrentTimeGetter = originalCurrentTimeDescriptor.get;

Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
    set: function(value) {
        if (this === activeAudioElement || this === audioPlayer || this === audioPlayer2) {
            const stack = new Error().stack;
            const stackLines = stack.split('\n').slice(2, 5).join(' | ');
            if (window.electronAPI && window.electronAPI.log) {
                window.electronAPI.log.debug(`⏱️ currentTime cambiado a: ${value}s`);
                if (value === 0) {
                    window.electronAPI.log.warn(`⚠️ currentTime RESETEADO A 0! Stack: ${stackLines}`);
                }
            }
        }
        originalCurrentTimeSetter.call(this, value);
    },
    get: function() {
        return originalCurrentTimeGetter.call(this);
    }
});

// ============================================
// SISTEMA DE LOGGING
// ============================================

// Helper para logging que funciona en Electron y browser
const log = {
    info: (message, data) => {
        console.log(`[INFO] ${message}`, data || '');
        if (window.electronAPI && window.electronAPI.log) {
            window.electronAPI.log.info(message, data);
        }
    },
    warn: (message, data) => {
        console.warn(`[WARN] ${message}`, data || '');
        if (window.electronAPI && window.electronAPI.log) {
            window.electronAPI.log.warn(message, data);
        }
    },
    error: (message, data) => {
        console.error(`[ERROR] ${message}`, data || '');
        if (window.electronAPI && window.electronAPI.log) {
            window.electronAPI.log.error(message, data);
        }
    },
    debug: (message, data) => {
        console.log(`[DEBUG] ${message}`, data || '');
        if (window.electronAPI && window.electronAPI.log) {
            window.electronAPI.log.debug(message, data);
        }
    }
};

// Base de la API HTTP para Electron (usa puerto del servidor Python)
const API_BASE_URL = (window.electronAPI && window.electronAPI.isElectron)
    ? 'http://localhost:8000'
    : '';

function applyFilesData(data, { preserveVideoSelection = false } = {}) {
    const previousSongPath = musicList_data[currentSongIndex]?.path || null;
    const previousExtraPath = currentExtraAudioIndex >= 0 ? (extraAudioList_data[currentExtraAudioIndex]?.path || null) : null;
    const previousVideosSet = new Set((videosList_data || []).map(video => video?.path).filter(Boolean));
    const previousEnabledVideoPaths = preserveVideoSelection
        ? new Set(Array.from(enabledVideos).map(index => videosList_data[index]?.path).filter(Boolean))
        : null;

    filesData = data || { music: [], extra: [], videos: [], videoFolders: [] };

    musicList_data = filesData.music || [];
    extraAudioList_data = filesData.extra || [];
    videosList_data = filesData.videos || [];
    availableVideos = [];

    if (musicList_data.length === 0) {
        currentSongIndex = 0;
    } else if (previousSongPath) {
        const matchingSongIndex = musicList_data.findIndex(item => item.path === previousSongPath);
        currentSongIndex = matchingSongIndex !== -1 ? matchingSongIndex : Math.min(currentSongIndex, musicList_data.length - 1);
    } else {
        currentSongIndex = Math.min(currentSongIndex, musicList_data.length - 1);
    }

    if (extraAudioList_data.length === 0) {
        currentExtraAudioIndex = -1;
    } else if (previousExtraPath) {
        const extraIndex = extraAudioList_data.findIndex(item => item.path === previousExtraPath);
        currentExtraAudioIndex = extraIndex !== -1 ? extraIndex : -1;
    } else if (currentExtraAudioIndex >= extraAudioList_data.length) {
        currentExtraAudioIndex = extraAudioList_data.length > 0 ? 0 : -1;
    }

    const updatedEnabledVideos = new Set();
    if (videosList_data.length > 0) {
        if (previousEnabledVideoPaths) {
            videosList_data.forEach((video, index) => {
                if (previousEnabledVideoPaths.has(video.path) || !previousVideosSet.has(video.path)) {
                    updatedEnabledVideos.add(index);
                }
            });

            if (updatedEnabledVideos.size === 0) {
                videosList_data.forEach((_, index) => updatedEnabledVideos.add(index));
            }
        } else {
            videosList_data.forEach((_, index) => updatedEnabledVideos.add(index));
        }
    }

    enabledVideos = updatedEnabledVideos;

    populateMusicSelector();
    populateExtraAudioSelector();
    populateVideoSelector();

    if (!searchHandlersAttached) {
        attachSearchHandlers();
    }
}

// Cargar archivos desde la API (escaneo dinámico)
async function loadFiles(options = {}) {
    const { preserveVideoSelection = false } = options;
    try {
        log.info('Iniciando carga de archivos...');
        
        if (window.electronAPI && window.electronAPI.isElectron) {
            const scannedData = await window.electronAPI.scanFiles();
            log.info('Archivos cargados desde Electron');
            applyFilesData(scannedData, { preserveVideoSelection });
        } else {
            const response = await fetch(`${API_BASE_URL}/api/files`);
            const scannedData = await response.json();
            log.info('Archivos cargados desde HTTP API');
            applyFilesData(scannedData, { preserveVideoSelection });
        }
        
        log.info('Archivos cargados exitosamente', {
            canciones: musicList_data.length,
            audiosExtra: extraAudioList_data.length,
            videos: videosList_data.length
        });
    } catch (error) {
        log.error('Error al cargar archivos', { 
            error: error.message, 
            stack: error.stack 
        });
        alert('No se pudieron cargar los archivos. Asegúrate de que el servidor esté ejecutándose correctamente.');
    }
}

function attachSearchHandlers() {
    if (searchHandlersAttached) {
        return;
    }

    const musicSearch = document.getElementById('music-search');
    const extraAudioSearch = document.getElementById('extra-audio-search');
    const videoSearch = document.getElementById('video-search');

    if (musicSearch) {
        musicSearch.addEventListener('input', () => {
            const q = musicSearch.value.trim().toLowerCase();
            filterTree(document.getElementById('music-list'), q);
        });
    }

    if (extraAudioSearch) {
        extraAudioSearch.addEventListener('input', () => {
            const q = extraAudioSearch.value.trim().toLowerCase();
            filterTree(document.getElementById('extra-audio-list'), q);
        });
    }

    if (videoSearch) {
        videoSearch.addEventListener('input', () => {
            const q = videoSearch.value.trim().toLowerCase();
            filterTree(document.getElementById('video-list'), q);
        });
    }

    searchHandlersAttached = true;
}

if (window.electronAPI && window.electronAPI.onFilesUpdated) {
    window.electronAPI.onFilesUpdated((updatedData) => {
        log.info('♻️ Actualización automática de archivos detectada', {
            canciones: updatedData?.music?.length || 0,
            audiosExtra: updatedData?.extra?.length || 0,
            videos: updatedData?.videos?.length || 0
        });
        applyFilesData(updatedData, { preserveVideoSelection: true });
    });
}

function filterTree(container, query) {
    if (!container) return;

    const folderNodes = container.querySelectorAll('.folder-node');
    const fileNodes = container.querySelectorAll('.file-node');

    // Quick path: if query is empty, show all and collapse children
    if (!query) {
        folderNodes.forEach(fn => fn.style.display = 'flex');
        fileNodes.forEach(fn => fn.style.display = 'flex');
        // hide children containers
        const children = container.querySelectorAll('.folder-children');
        children.forEach(c => c.classList.remove('show'));
        // reset toggles
        const toggles = container.querySelectorAll('.folder-toggle');
        toggles.forEach(t => { if (t.textContent === '▾') t.textContent = '▸'; });
        return;
    }

    // Show/hide file nodes based on contains match
    fileNodes.forEach(fn => {
        const nameEl = fn.querySelector('.file-name');
        const name = nameEl ? nameEl.textContent.toLowerCase() : '';
        if (name.includes(query)) {
            fn.style.display = 'flex';
            // ensure parent folders are visible and expanded
            let parent = fn.parentElement; // li
            while (parent && parent !== container) {
                if (parent.classList && parent.classList.contains('folder-children')) {
                    parent.classList.add('show');
                    // update toggle arrow
                    const toggle = parent.previousSibling ? parent.previousSibling.querySelector('.folder-toggle') : null;
                    if (toggle) toggle.textContent = '▾';
                }
                parent = parent.parentElement;
            }
        } else {
            fn.style.display = 'none';
        }
    });

    // Hide folders that have no visible children
    const folderLis = container.querySelectorAll('li');
    folderLis.forEach(li => {
        const folderRow = li.querySelector('.folder-node');
        const children = li.querySelector('.folder-children');
        if (folderRow && children) {
            const anyVisible = children.querySelector('.file-node[style*="display: flex"]') || children.querySelector('.folder-node[style*="display: flex"]');
            if (anyVisible) {
                folderRow.style.display = 'flex';
            } else {
                folderRow.style.display = 'none';
            }
        }
    });
}

// Construir estructura de árbol a partir de rutas con / separators
function buildTreeFromPaths(items) {
    // items: [{ name, path, ... }]
    const root = {};

    items.forEach(item => {
        // Clean path: remove http://localhost:8000/ prefix if present
        let cleanPath = item.path;
        if (cleanPath.startsWith('http://')) {
            // Extract path after domain: http://localhost:8000/music/file.mp3 -> music/file.mp3
            const urlParts = cleanPath.split('/');
            cleanPath = urlParts.slice(3).join('/'); // Skip http:, empty, localhost:8000
        }
        
        let parts = cleanPath.split('/').filter(Boolean);
        // remove leading 'music', 'extra', or 'videos' if present to show inner folder structure
        if (parts[0] === 'music' || parts[0] === 'extra' || parts[0] === 'videos') {
            parts = parts.slice(1);
        }
        let node = root;
        for (let i = 0; i < parts.length; i++) {
            const part = parts[i];
            if (i === parts.length - 1) {
                // file
                node[part] = node[part] || { __meta: item, __children: null };
            } else {
                node[part] = node[part] || { __children: {} };
                node = node[part].__children;
            }
        }
    });

    return root;
}

function renderTree(container, tree, options = {}) {
    // container: DOM element where to render
    container.innerHTML = '';

    const ul = document.createElement('ul');
    ul.className = 'folder-tree';

    function walk(node, parentUl, currentPath = '') {
        // Sort keys: folders (nodes with __children) first, then files; both alphabetically case-insensitive
        const keys = Object.keys(node).sort((a, b) => {
            const aVal = node[a];
            const bVal = node[b];
            const aIsFolder = aVal && aVal.__children;
            const bIsFolder = bVal && bVal.__children;

            if (aIsFolder && !bIsFolder) return -1;
            if (!aIsFolder && bIsFolder) return 1;
            // Both same type -> alphabetical (case-insensitive)
            return a.localeCompare(b, undefined, { sensitivity: 'base' });
        });

        keys.forEach(key => {
            const value = node[key];
            const folderPath = currentPath ? (currentPath + '/' + key) : key;

            const li = document.createElement('li');

            if (value && value.__children) {
                // folder
                const folderRow = document.createElement('div');
                folderRow.className = 'folder-node';

                const toggle = document.createElement('span');
                toggle.className = 'folder-toggle';
                toggle.textContent = '▸';

                const icon = document.createElement('span');
                icon.className = 'folder-icon';
                icon.textContent = '📁';

                const name = document.createElement('span');
                name.textContent = key;
                name.title = key;
                name.setAttribute('aria-label', key);

                // add folder checkbox if handler provided
                if (options.onFolderToggle) {
                    const folderCheckbox = document.createElement('input');
                    folderCheckbox.type = 'checkbox';
                    folderCheckbox.className = 'folder-select-checkbox';
                    // determine initial state: all/none/indeterminate
                    let totalFiles = 0;
                    let enabledCount = 0;
                    function scanNodeCount(n) {
                        Object.keys(n).forEach(k => {
                            const v = n[k];
                            if (v && v.__children) {
                                scanNodeCount(v.__children);
                            } else if (v && v.__meta) {
                                totalFiles += 1;
                                if (options.isEnabled && options.isEnabled(v.__meta)) enabledCount += 1;
                            }
                        });
                    }
                    scanNodeCount(value.__children);
                    if (enabledCount === 0) {
                        folderCheckbox.checked = false;
                        folderCheckbox.indeterminate = false;
                    } else if (enabledCount === totalFiles) {
                        folderCheckbox.checked = true;
                        folderCheckbox.indeterminate = false;
                    } else {
                        folderCheckbox.checked = false;
                        folderCheckbox.indeterminate = true;
                    }
                    folderCheckbox.addEventListener('change', (e) => {
                        e.stopPropagation();
                        const checked = !!folderCheckbox.checked;
                        options.onFolderToggle(folderPath, checked);
                    });
                    folderRow.appendChild(folderCheckbox);
                }

                folderRow.appendChild(toggle);
                folderRow.appendChild(icon);
                folderRow.appendChild(name);

                li.appendChild(folderRow);

                const childrenContainer = document.createElement('div');
                childrenContainer.className = 'folder-children';

                li.appendChild(childrenContainer);
                parentUl.appendChild(li);

                toggle.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const showing = childrenContainer.classList.toggle('show');
                    toggle.textContent = showing ? '▾' : '▸';
                });

                // click on folder row toggles too
                folderRow.addEventListener('click', (e) => {
                    e.stopPropagation();
                    toggle.click();
                });

                // recurse
                const innerUl = document.createElement('ul');
                innerUl.className = 'folder-tree';
                childrenContainer.appendChild(innerUl);
                walk(value.__children, innerUl, folderPath);

            } else if (value && value.__meta) {
                // file
                const fileRow = document.createElement('div');
                fileRow.className = 'file-node';

                const spacer = document.createElement('span');
                spacer.className = 'folder-toggle';
                spacer.textContent = '';

                // optional checkbox for toggle-able files (e.g., videos)
                let checkbox = null;
                if (options.isEnabled) {
                    checkbox = document.createElement('input');
                    checkbox.type = 'checkbox';
                    checkbox.checked = !!options.isEnabled(value.__meta);
                    checkbox.addEventListener('change', (ev) => {
                        ev.stopPropagation();
                        if (options.onToggle) options.onToggle(value.__meta, checkbox.checked);
                    });
                    fileRow.appendChild(checkbox);
                }

                const fileIcon = document.createElement('span');
                fileIcon.textContent = options.fileIcon || '🎵';

                const fileName = document.createElement('span');
                fileName.className = 'file-name';
                fileName.textContent = value.__meta.name;
                // tooltip: mostrar solo el nombre del archivo (no la ruta completa)
                fileName.title = value.__meta.name;
                fileName.setAttribute('aria-label', value.__meta.name);

                fileRow.appendChild(spacer);
                fileRow.appendChild(fileIcon);
                fileRow.appendChild(fileName);
                // expose path for later UI updates
                if (value.__meta && value.__meta.path) {
                    fileRow.dataset.path = value.__meta.path;
                }

                // highlight current index for music
                if (typeof options.currentIndex !== 'undefined') {
                    const idx = musicList_data.findIndex(m => m.path === value.__meta.path);
                    if (idx === options.currentIndex) {
                        fileRow.classList.add('active');
                        // replace icon
                        fileIcon.textContent = '▶';
                    }
                }

                // attach click handler to select/play
                fileRow.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (options.onFileClick) options.onFileClick(value.__meta);
                });

                li.appendChild(fileRow);
                parentUl.appendChild(li);
            }
        });
    }

    walk(tree, ul);
    container.appendChild(ul);
}


// Poblar el selector de música dinámicamente
function populateMusicSelector() {
    if (!musicList_data || musicList_data.length === 0 || !musicList) return;
    // Renderizar como árbol de carpetas
    const tree = buildTreeFromPaths(musicList_data.map(item => ({...item, path: item.path})));
    renderTree(musicList, tree, {
        currentIndex: currentSongIndex,
        fileIcon: '♫',
        onFileClick: (meta) => {
            // Encontrar índice del fichero en musicList_data
            const idx = musicList_data.findIndex(m => m.path === meta.path);
            log.debug(`🎵 Click en canción! path=${meta.path} idx=${idx} isCrossfading=${isCrossfading}`);
            // FIX: Permitir cambio de canción siempre, cancelando crossfade si es necesario
            if (idx !== -1) {
                if (isCrossfading) {
                    log.debug('⚠️ Cancelando crossfade en progreso');
                    // Cancelar crossfade en progreso para permitir el cambio inmediato
                    isCrossfading = false;
                }
                log.debug(`✅ Llamando changeSongTo(${idx})`);
                changeSongTo(idx);
            }
        }
    });
}

// Poblar el selector de audios extra dinámicamente
function populateExtraAudioSelector() {
    if (!extraAudioList_data || extraAudioList_data.length === 0 || !extraAudioList) return;
    // Renderizar como árbol de carpetas
    const tree = buildTreeFromPaths(extraAudioList_data.map(item => ({...item, path: item.path})));
    renderTree(extraAudioList, tree, {
        currentIndex: currentExtraAudioIndex,
        fileIcon: '🔊',
        onFileClick: (meta) => {
            // Encontrar índice del fichero en extraAudioList_data
            const idx = extraAudioList_data.findIndex(m => m.path === meta.path);
            if (idx !== -1) playExtraAudio(idx);
        }
    });
}

// Poblar el selector de vídeos dinámicamente
function populateVideoSelector() {
    if (!videosList_data || videosList_data.length === 0 || !videoList) return;
    // Renderizar como árbol de carpetas
    const tree = buildTreeFromPaths(videosList_data.map(item => ({...item, path: item.path})));
    renderTree(videoList, tree, {
        fileIcon: '🎬',
        isEnabled: (meta) => {
            const idx = videosList_data.findIndex(v => v.path === meta.path);
            return idx !== -1 && enabledVideos.has(idx);
        },
        onFolderToggle: (folderPath, checked) => {
            // folderPath is like 'Carpetilla 1/Subfolder'
            // If unchecking: cache which indices were enabled inside this folder, then clear them
            // If checking: restore cached selection if exists, otherwise enable all
            const matchedIndices = [];
            videosList_data.forEach((v, idx) => {
                // ensure match by segment: check '/folderPath/' or start or exact match
                // normalize path
                const rel = v.path.replace(/^\/*/, '');
                if (rel.startsWith(folderPath + '/') || rel === folderPath || rel.includes('/' + folderPath + '/')) {
                    matchedIndices.push(idx);
                }
            });

            if (!checked) {
                // cache current enabled indices for this folder
                folderSelectionCache[folderPath] = new Set();
                matchedIndices.forEach(i => {
                    if (enabledVideos.has(i)) folderSelectionCache[folderPath].add(i);
                    enabledVideos.delete(i);
                });
            } else {
                // restore previous selection if exists
                const cached = folderSelectionCache[folderPath];
                if (cached && cached.size > 0) {
                    cached.forEach(i => enabledVideos.add(i));
                } else {
                    // default: enable all
                    matchedIndices.forEach(i => enabledVideos.add(i));
                }
            }

            availableVideos = [];
            populateVideoSelector();
        },
        onToggle: (meta, checked) => {
            const idx = videosList_data.findIndex(v => v.path === meta.path);
            if (idx !== -1) {
                if (checked) enabledVideos.add(idx); else enabledVideos.delete(idx);
                availableVideos = [];
                populateVideoSelector();
            }
        },
        onFileClick: (meta) => {
            // clicking also toggles
            const idx = videosList_data.findIndex(v => v.path === meta.path);
            if (idx !== -1) {
                if (enabledVideos.has(idx)) enabledVideos.delete(idx); else enabledVideos.add(idx);
                availableVideos = [];
                populateVideoSelector();
            }
        }
    });
}

// Toggle todos los vídeos
if (toggleAllVideosBtn) {
    toggleAllVideosBtn.addEventListener('click', () => {
        const allEnabled = enabledVideos.size === videosList_data.length;
        
        if (allEnabled) {
            // Deseleccionar todos
            enabledVideos.clear();
        } else {
            // Seleccionar todos
            enabledVideos.clear();
            videosList_data.forEach((_, index) => enabledVideos.add(index));
        }
        
        // Actualizar UI
        populateVideoSelector();
        availableVideos = [];
        
        toggleAllVideosBtn.textContent = allEnabled ? '☑' : '⊡';
    });
}

// Actualizar UI del selector de música
function updateMusicSelectorUI() {
    if (!musicList) return;
    // Update legacy .music-item UI if present
    const items = musicList.querySelectorAll('.music-item');
    items.forEach((item, index) => {
        const icon = item.querySelector('.music-item-icon');
        if (index === currentSongIndex) {
            item.classList.add('active');
            if (icon) icon.textContent = '▶';
        } else {
            item.classList.remove('active');
            if (icon) icon.textContent = '♫';
        }
    });

    // Update file-node-based tree UI (if using tree renderer)
    const fileNodes = musicList.querySelectorAll('.file-node');
    fileNodes.forEach(fn => {
        const path = fn.dataset.path;
        const icon = fn.querySelector('span'); // first span may be checkbox or spacer; better select .file-node > span:nth-child(2)
        // find the file-icon element (we appended spacer, icon, filename)
        const spans = fn.querySelectorAll('span');
        let fileIcon = null;
        if (spans && spans.length >= 2) fileIcon = spans[1];

        if (path && musicList_data[currentSongIndex] && path === musicList_data[currentSongIndex].path) {
            fn.classList.add('active');
            if (fileIcon) fileIcon.textContent = '▶';
        } else {
            fn.classList.remove('active');
            if (fileIcon) fileIcon.textContent = '♫';
        }
    });
}

// Actualizar UI del selector de audios extra
function updateExtraAudioSelectorUI() {
    if (!extraAudioList) return;

    // Update file-node-based tree UI
    const fileNodes = extraAudioList.querySelectorAll('.file-node');
    fileNodes.forEach(fn => {
        const path = fn.dataset.path;
        const spans = fn.querySelectorAll('span');
        let fileIcon = null;
        if (spans && spans.length >= 2) fileIcon = spans[1];

        if (currentExtraAudioIndex !== -1 && path && extraAudioList_data[currentExtraAudioIndex] && path === extraAudioList_data[currentExtraAudioIndex].path) {
            fn.classList.add('active');
            if (fileIcon) fileIcon.textContent = '▶';
        } else {
            fn.classList.remove('active');
            if (fileIcon) fileIcon.textContent = '🔊';
        }
    });
}

// Cambiar a una canción específica con crossfade
async function changeSongTo(newIndex) {
    log.debug(`🎵 changeSongTo() inicio: newIndex=${newIndex} currentSongIndex=${currentSongIndex} isCrossfading=${isCrossfading}`);
    
    if (newIndex === currentSongIndex) {
        log.debug('⚠️ Ya estamos en esa canción, ignorando');
        return;
    }
    
    // Si hay un crossfade en progreso, lo interrumpimos (el usuario tiene prioridad)
    if (isCrossfading) {
        log.debug('⚠️ Crossfade en progreso detectado al inicio de changeSongTo - IGNORANDO (usuario tiene prioridad)');
    }
    
    if (!musicList_data[newIndex]) {
        console.error('Índice de canción inválido:', newIndex);
        return;
    }
    
    isCrossfading = true;
    const newSong = musicList_data[newIndex];
    
    log.debug(`Cambiando de canción ${currentSongIndex} a ${newIndex}`);
    
    // Actualizar índice y UI INMEDIATAMENTE (antes del crossfade)
    const previousIndex = currentSongIndex;
    currentSongIndex = newIndex;
    currentSongSpan.textContent = 'Canción: ' + newSong.name;
    updateMusicSelectorUI();
    
    // Configurar el audio inactivo con la nueva canción
    inactiveAudioElement.src = newSong.path;
    inactiveAudioElement.loop = true;
    
    // Sincronizar volumen
    const currentVolume = audioVolumeSlider.value / 100;
    inactiveAudioElement.volume = 0; // Empezar en 0 para el fade in
    
    try {
        await inactiveAudioElement.play();
        
        // Hacer crossfade: fade out del actual, fade in del nuevo
        const fadeDuration = 1500; // 1.5 segundos
        const steps = 50;
        const stepTime = fadeDuration / steps;
        
        for (let i = 0; i <= steps; i++) {
            const progress = i / steps;
            
            // Fade out del audio actual
            activeAudioElement.volume = currentVolume * (1 - progress);
            
            // Fade in del nuevo audio
            inactiveAudioElement.volume = currentVolume * progress;
            
            await new Promise(resolve => setTimeout(resolve, stepTime));
        }
        
        // Detener y resetear el audio anterior
        log.debug('🔄 Reseteando audio anterior a currentTime = 0');
        activeAudioElement.pause();
        activeAudioElement.currentTime = 0;
        activeAudioElement.volume = currentVolume;
        
        // Intercambiar referencias
        [activeAudioElement, inactiveAudioElement] = [inactiveAudioElement, activeAudioElement];
        
        // Resetear vídeos disponibles and clear timeout
        availableVideos = [];
        if (videoTimeoutId) {
            clearTimeout(videoTimeoutId);
            videoTimeoutId = null;
        }
        
        // Precargar el siguiente vídeo
        preloadNextVideo();
        
    } catch (error) {
        console.error('Error al cambiar canción:', error);
        // Si hay error, revertir la UI
        currentSongIndex = previousIndex;
        currentSongSpan.textContent = 'Canción: ' + musicList_data[previousIndex].name;
        updateMusicSelectorUI();
    }
    
    isCrossfading = false;
}

// Cambiar canción (al terminar la actual)
function changeSong() {
    // No cambiar de canción si el usuario está arrastrando la barra
    if (isAudioSeeking) return;
    
    const nextIndex = (currentSongIndex + 1) % musicList_data.length;
    changeSongTo(nextIndex);
}

// Obtener vídeos habilitados
function getEnabledVideos() {
    if (!videosList_data || videosList_data.length === 0) {
        return [];
    }
    
    const enabled = [];
    enabledVideos.forEach(index => {
        if (videosList_data[index]) {
            enabled.push(videosList_data[index].path);
        }
    });
    
    return enabled;
}

// Seleccionar un vídeo aleatorio de los habilitados
function getRandomVideo() {
    if (availableVideos.length === 0) {
        availableVideos = [...getEnabledVideos()];
    }
    
    if (availableVideos.length === 0) {
        console.error('No hay vídeos habilitados');
        return null;
    }
    
    // Seleccionar aleatoriamente y eliminar de la lista
    // If more than one option, avoid selecting the same as lastPlayedVideoPath
    let attempts = 0;
    let randomIndex;
    let video;
    do {
        randomIndex = Math.floor(Math.random() * availableVideos.length);
        video = availableVideos[randomIndex];
        attempts += 1;
        // if only one available, break immediately
        if (availableVideos.length === 1) break;
    } while (video === lastPlayedVideoPath && attempts < 20);

    // remove chosen
    availableVideos.splice(randomIndex, 1);

    // remember last played (relative path)
    lastPlayedVideoPath = video;

    return video;
}

// Precargar el siguiente vídeo en el elemento inactivo
function preloadNextVideo() {
    const nextVideo = getRandomVideo();
    
    if (!nextVideo) {
        console.error('No se pudo obtener el siguiente vídeo');
        return;
    }
    
    inactiveVideoElement.src = nextVideo;
    inactiveVideoElement.load();
    
    console.log('Vídeo precargado:', nextVideo);
}

// Realizar transición suave entre vídeos
function transitionToNextVideo() {
    // Clear any existing timeout
    if (videoTimeoutId) {
        clearTimeout(videoTimeoutId);
        videoTimeoutId = null;
    }
    
    // Iniciar reproducción del vídeo precargado
    inactiveVideoElement.play().catch(e => console.error('Error al reproducir vídeo:', e));
    
    // Hacer fade in del nuevo vídeo
    inactiveVideoElement.classList.add('active', 'fading');
    
    // Hacer fade out del vídeo actual
    activeVideoElement.classList.remove('active');
    
    // Actualizar información
    const videoFileName = inactiveVideoElement.src.split('/').pop();
    const videoDisplayName = decodeURIComponent(videoFileName.replace(/\.[^/.]+$/, '')); // Quitar extensión y decodificar
    currentVideoSpan.textContent = 'Vídeo: ' + videoFileName;
    if (currentVideoName) {
        currentVideoName.textContent = videoDisplayName;
    }
    
    // Después de la transición, intercambiar referencias
    setTimeout(() => {
        activeVideoElement.classList.remove('fading');
        inactiveVideoElement.classList.remove('fading');
        
        // Intercambiar elementos activos/inactivos
        [activeVideoElement, inactiveVideoElement] = [inactiveVideoElement, activeVideoElement];
        
        // Precargar el siguiente vídeo en el elemento que ahora está inactivo
        preloadNextVideo();
        
        // Schedule next transition if in fixed duration mode
        scheduleVideoTransition();
    }, 2000); // Duración de la transición (debe coincidir con CSS)
}

// Manejar el fin de un vídeo
function handleVideoEnd() {
    // No cambiar de video si el usuario está arrastrando la barra
    if (isVideoSeeking) return;
    
    console.log('Vídeo terminado, iniciando transición...');
    transitionToNextVideo();
}

// Iniciar reproducción
async function startPlayback() {
    if (!filesData || musicList_data.length === 0) {
        console.error('No hay archivos cargados');
        return;
    }
    
    if (isPlaying) return;
    
    isPlaying = true;
    playBtn.style.display = 'none';
    muteBtn.style.display = 'block';
    
    // Iniciar primera canción
    const currentSong = musicList_data[currentSongIndex];
    activeAudioElement.src = currentSong.path;
    activeAudioElement.loop = true;
    activeAudioElement.volume = audioVolumeSlider.value / 100;
    
    try {
        await activeAudioElement.play();
        currentSongSpan.textContent = 'Canción: ' + currentSong.name;
        updateMusicSelectorUI();
    } catch (error) {
        console.log('Reproducción automática de audio bloqueada:', error);
    }
    
    // Cargar y reproducir primer vídeo
    const firstVideo = getRandomVideo();
    if (firstVideo) {
        activeVideoElement.src = firstVideo;
        activeVideoElement.load();
        
        // Intentar reproducir
        try {
            await activeVideoElement.play();
            // Schedule transition if in fixed duration mode
            scheduleVideoTransition();
        } catch (error) {
            console.log('Reproducción automática de vídeo bloqueada:', error);
        }
        
        currentVideoSpan.textContent = 'Vídeo: ' + firstVideo.split('/').pop();
        if (currentVideoName) {
            const videoFileName = firstVideo.split('/').pop();
            const videoDisplayName = decodeURIComponent(videoFileName.replace(/\.[^/.]+$/, ''));
            currentVideoName.textContent = videoDisplayName;
        }
        lastPlayedVideoPath = firstVideo;
    }
    
    // Precargar el siguiente vídeo
    preloadNextVideo();
}

// Alternar silencio del audio
function toggleMute() {
    activeAudioElement.muted = !activeAudioElement.muted;
    muteBtn.textContent = activeAudioElement.muted ? '🔇 Activar sonido' : '🔊 Silenciar';
    updateAudioVolumeIcon();
}

// ============================================
// CONTROLES DE AUDIO
// ============================================

// Actualizar volumen del audio
function updateAudioVolume() {
    const volume = audioVolumeSlider.value / 100;
    activeAudioElement.volume = volume;
    if (inactiveAudioElement && !isCrossfading) {
        inactiveAudioElement.volume = volume;
    }
    audioVolumePercentage.textContent = audioVolumeSlider.value + '%';
    updateAudioVolumeIcon();
}

// Actualizar icono de volumen del audio
function updateAudioVolumeIcon() {
    const volume = audioVolumeSlider.value;
    if (activeAudioElement.muted || volume == 0) {
        audioVolumeIcon.textContent = '🔇';
    } else if (volume < 30) {
        audioVolumeIcon.textContent = '�';
    } else if (volume < 70) {
        audioVolumeIcon.textContent = '🔉';
    } else {
        audioVolumeIcon.textContent = '🔊';
    }
}

// Actualizar progreso del audio
function updateAudioProgress() {
    if (!activeAudioElement || !activeAudioElement.duration) return;
    
    const currentTime = activeAudioElement.currentTime;
    const duration = activeAudioElement.duration;
    const progress = (currentTime / duration) * 100;
    
    // Don't update slider if user is seeking
    if (!isAudioSeeking) {
        audioProgress.value = progress;
    }
    audioCurrentTime.textContent = formatTime(currentTime);
    audioDuration.textContent = formatTime(duration);
}

// Buscar en el audio (seek)
function seekAudio() {
    log.debug('🎯 seekAudio() llamado!');
    log.debug(`   - audioProgress.value: ${audioProgress.value}`);
    log.debug(`   - isCrossfading: ${isCrossfading}`);
    
    // Durante crossfade, el audio que queremos controlar es el inactivo (que será el próximo activo)
    const targetAudio = isCrossfading ? inactiveAudioElement : activeAudioElement;
    log.debug(`   - targetAudio: ${targetAudio === activeAudioElement ? 'activeAudioElement' : 'inactiveAudioElement'}`);
    log.debug(`   - duration: ${targetAudio?.duration}`);
    log.debug(`   - readyState: ${targetAudio?.readyState}`);
    
    if (!targetAudio || !targetAudio.duration) {
        log.debug('❌ No se puede hacer seek: no hay audio activo o sin duration');
        return;
    }
    
    // Verificar que el audio esté listo para seeks
    // readyState: 0=HAVE_NOTHING, 1=HAVE_METADATA, 2=HAVE_CURRENT_DATA, 3=HAVE_FUTURE_DATA, 4=HAVE_ENOUGH_DATA
    if (targetAudio.readyState < 2) {
        log.warn(`⚠️ Audio no está listo para seek (readyState=${targetAudio.readyState}). Esperando...`);
        // Intentar de nuevo después de que esté listo
        const waitForReady = () => {
            if (targetAudio.readyState >= 2) {
                log.debug('✅ Audio listo, reintentando seek');
                seekAudio();
            }
        };
        targetAudio.addEventListener('canplay', waitForReady, { once: true });
        return;
    }
    
    const seekTime = (audioProgress.value / 100) * targetAudio.duration;
    log.debug('⏩ Calculando seek:');
    log.debug(`   - Valor del slider: ${audioProgress.value}%`);
    log.debug(`   - Duración total: ${targetAudio.duration}s`);
    log.debug(`   - Tiempo calculado: ${seekTime}s`);
    log.debug(`   - Tiempo ANTES: ${targetAudio.currentTime}s`);
    
    // Verificar el estado del buffer
    if (targetAudio.buffered.length > 0) {
        const bufferedEnd = targetAudio.buffered.end(targetAudio.buffered.length - 1);
        log.debug(`   - Buffer disponible: 0s - ${bufferedEnd}s`);
        
        // Si el seek está más allá del buffer, ajustarlo al final del buffer
        if (seekTime > bufferedEnd) {
            log.warn(`⚠️ Seek fuera del buffer! Ajustando de ${seekTime}s a ${bufferedEnd}s`);
            targetAudio.currentTime = Math.max(0, bufferedEnd - 1); // 1 segundo antes del final del buffer
        } else {
            targetAudio.currentTime = seekTime;
        }
    } else {
        log.warn('⚠️ No hay buffer disponible todavía, intentando seek normal');
        targetAudio.currentTime = seekTime;
    }
    
    // Esperar un frame para que se aplique
    setTimeout(() => {
        log.debug(`   - Tiempo DESPUÉS: ${targetAudio.currentTime}s`);
        log.debug('✅ Seek completado');
    }, 10);
}

// Toggle mute del audio con click en el icono
function toggleAudioMute() {
    if (audioVolumeSlider.value == 0) {
        audioVolumeSlider.value = 100;
    } else {
        audioVolumeSlider.value = 0;
    }
    updateAudioVolume();
}

// ============================================
// CONTROLES DE VÍDEO
// ============================================

// Actualizar volumen del vídeo
function updateVideoVolume() {
    const volume = videoVolumeSlider.value / 100;
    video1.volume = volume;
    video2.volume = volume;
    video1.muted = false;
    video2.muted = false;
    videoVolumePercentage.textContent = videoVolumeSlider.value + '%';
    updateVideoVolumeIcon();
}

// Actualizar icono de volumen del vídeo
function updateVideoVolumeIcon() {
    const volume = videoVolumeSlider.value;
    if (volume == 0) {
        videoVolumeIcon.textContent = '�🔇';
    } else if (volume < 30) {
        videoVolumeIcon.textContent = '🔈';
    } else if (volume < 70) {
        videoVolumeIcon.textContent = '🔉';
    } else {
        videoVolumeIcon.textContent = '🔊';
    }
}

// Actualizar progreso del vídeo
function updateVideoProgress() {
    if (!activeVideoElement || !activeVideoElement.duration) return;
    
    const currentTime = activeVideoElement.currentTime;
    const duration = activeVideoElement.duration;
    const progress = (currentTime / duration) * 100;
    
    // Don't update slider if user is seeking
    if (!isVideoSeeking) {
        videoProgress.value = progress;
    }
    videoCurrentTime.textContent = formatTime(currentTime);
    videoDuration.textContent = formatTime(duration);
}

// Función auxiliar para verificar si hay buffer suficiente en una posición
function hasVideoBufferAtPosition(videoElement, time) {
    if (!videoElement || !videoElement.buffered) return false;
    
    const buffered = videoElement.buffered;
    for (let i = 0; i < buffered.length; i++) {
        const start = buffered.start(i);
        const end = buffered.end(i);
        // Verificar si la posición está dentro del buffer con un margen de seguridad de 2 segundos
        if (time >= start && time <= (end - 2.0)) {
            return true;
        }
    }
    return false;
}

// Buscar en el vídeo (seek) con buffering inteligente y loader
function seekVideo() {
    if (!activeVideoElement || !activeVideoElement.duration) return;
    
    const progressValue = parseFloat(videoProgress.value);
    const duration = activeVideoElement.duration;
    const seekTime = (progressValue / 100) * duration;
    
    // Guardar el tiempo pendiente para el seek real
    pendingVideoSeekTime = seekTime;
    
    // Actualizar visualmente el tiempo mostrado mientras arrastra
    if (videoCurrentTime) {
        videoCurrentTime.textContent = formatTime(seekTime);
    }
    
    // Si hay un timeout pendiente, cancelarlo
    if (videoSeekTimeout) {
        clearTimeout(videoSeekTimeout);
        log.debug('VIDEO SEEK - Arrastrando...', {
            seekTime: seekTime.toFixed(2),
            isDebouncing: true
        });
    }
    
    // Solo hacer el seek real después de 150ms sin cambios (cuando suelta o para de arrastrar)
    videoSeekTimeout = setTimeout(() => {
        log.debug('VIDEO SEEK - Debounce completado, ejecutando seek real');
        performVideoSeek(pendingVideoSeekTime);
    }, 150);
}

// Realizar el seek real del vídeo
function performVideoSeek(seekTime) {
    if (!activeVideoElement || !activeVideoElement.duration || seekTime === null) return;
    
    // Limpiar el timeout de debounce
    if (videoSeekTimeout) {
        clearTimeout(videoSeekTimeout);
        videoSeekTimeout = null;
    }
    
    const duration = activeVideoElement.duration;
    const wasPlaying = !activeVideoElement.paused;
    const currentTimeBefore = activeVideoElement.currentTime;
    
    log.debug('VIDEO SEEK - INICIO', {
        seekTime: seekTime.toFixed(2),
        currentTimeBefore: currentTimeBefore.toFixed(2),
        duration: duration.toFixed(2),
        progress: ((seekTime / duration) * 100).toFixed(1),
        wasPlaying: wasPlaying,
        readyState: activeVideoElement.readyState,
        videoSrc: activeVideoElement.src.split('/').pop(),
        paused: activeVideoElement.paused,
        networkState: activeVideoElement.networkState
    });
    
    // Verificar buffer disponible
    const hasBuffer = hasVideoBufferAtPosition(activeVideoElement, seekTime);
    
    if (hasBuffer) {
        log.debug('VIDEO SEEK - BUFFER ENCONTRADO', {
            seekTime: seekTime.toFixed(2)
        });
    } else {
        log.debug('VIDEO SEEK - SIN BUFFER SUFICIENTE', {
            seekTime: seekTime.toFixed(2),
            bufferedRanges: Array.from({length: activeVideoElement.buffered.length}, (_, i) => 
                `${activeVideoElement.buffered.start(i).toFixed(2)} - ${activeVideoElement.buffered.end(i).toFixed(2)}`
            )
        });
    }
    
    // Pausar video
    if (wasPlaying) {
        activeVideoElement.pause();
    }
    
    // Si no hay buffer suficiente, esperar a que se cargue
    if (!hasBuffer) {
        log.debug('VIDEO SEEK - ESPERANDO CARGA DE BUFFER...');
        showVideoLoader();
        
        let cleanedUp = false;
        const cleanup = () => {
            if (cleanedUp) return;
            cleanedUp = true;
            activeVideoElement.removeEventListener('progress', onProgress);
            clearTimeout(waitTimeout);
        };
        
        const onProgress = () => {
            if (hasVideoBufferAtPosition(activeVideoElement, seekTime)) {
                log.debug('VIDEO SEEK - BUFFER CARGADO, ejecutando seek');
                cleanup();
                performActualVideoSeek(seekTime, wasPlaying);
            }
        };
        
        activeVideoElement.addEventListener('progress', onProgress);
        
        // Timeout de seguridad: si no se carga en 8 segundos, intentar de todos modos
        const waitTimeout = setTimeout(() => {
            log.warn('VIDEO SEEK - TIMEOUT esperando buffer, intentando de todos modos');
            cleanup();
            performActualVideoSeek(seekTime, wasPlaying);
        }, 8000);
        
        return;
    }
    
    // Si hay buffer, hacer el seek inmediatamente
    performActualVideoSeek(seekTime, wasPlaying);
}

// Función auxiliar para realizar el seek real cuando hay buffer
function performActualVideoSeek(seekTime, wasPlaying) {
    if (!activeVideoElement || !activeVideoElement.duration) return;
    
    // Log del estado ANTES de hacer el seek
    log.debug('VIDEO SEEK - PRE-SEEK STATE', {
        currentTime: activeVideoElement.currentTime.toFixed(2),
        duration: activeVideoElement.duration.toFixed(2),
        readyState: activeVideoElement.readyState,
        paused: activeVideoElement.paused,
        ended: activeVideoElement.ended,
        seeking: activeVideoElement.seeking,
        videoSrc: activeVideoElement.src.split('/').pop()
    });
    
    // Hacer el seek
    activeVideoElement.currentTime = seekTime;
    
    // Log inmediatamente después del seek
    log.debug('VIDEO SEEK - APLICADO', {
        targetTime: seekTime.toFixed(2),
        actualCurrentTime: activeVideoElement.currentTime.toFixed(2),
        delta: Math.abs(seekTime - activeVideoElement.currentTime).toFixed(2)
    });
    
    // Intentar reproducir
    hideVideoLoader();
    if (wasPlaying) {
        activeVideoElement.play()
            .then(() => {
                log.info('VIDEO SEEK - REPRODUCCIÓN INICIADA', {
                    currentTime: activeVideoElement.currentTime.toFixed(2),
                    targetTime: seekTime.toFixed(2),
                    success: Math.abs(activeVideoElement.currentTime - seekTime) < 1
                });
            })
            .catch(e => {
                log.error('VIDEO SEEK - ERROR AL REPRODUCIR', {
                    error: e.message,
                    currentTime: activeVideoElement.currentTime.toFixed(2),
                    targetTime: seekTime.toFixed(2)
                });
            });
    }
}

// Mostrar loader de buffering
function showVideoLoader() {
    if (videoLoader) {
        videoLoader.style.display = 'block';
    }
}

// Ocultar loader de buffering
function hideVideoLoader() {
    if (videoLoader) {
        videoLoader.style.display = 'none';
    }
}

// Toggle mute del vídeo con click en el icono
function toggleVideoMute() {
    if (videoVolumeSlider.value == 0) {
        videoVolumeSlider.value = 50;
    } else {
        videoVolumeSlider.value = 0;
    }
    updateVideoVolume();
}

// Formatear tiempo en MM:SS
function formatTime(seconds) {
    if (isNaN(seconds) || !isFinite(seconds)) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
}

// ============================================
// CONTROLES DE AUDIO EXTRA
// ============================================

// Reproducir audio extra
function playExtraAudio(index) {
    if (!extraAudioList_data[index]) return;
    
    currentExtraAudioIndex = index;
    const audio = extraAudioList_data[index];
    extraAudioPlayer.src = audio.path;
    extraAudioPlayer.loop = true;
    extraAudioPlayer.volume = extraAudioVolumeSlider.value / 100;
    
    extraAudioPlayer.play().then(() => {
        isExtraAudioPlaying = true;
        if (stopExtraAudioBtn) stopExtraAudioBtn.style.display = 'block';
        updateExtraAudioSelectorUI(); // Update UI
    }).catch(e => console.error('Error reproduciendo audio extra:', e));
}

// Detener audio extra
function stopExtraAudio() {
    extraAudioPlayer.pause();
    extraAudioPlayer.currentTime = 0;
    currentExtraAudioIndex = -1;
    isExtraAudioPlaying = false;
    if (stopExtraAudioBtn) stopExtraAudioBtn.style.display = 'none';
    updateExtraAudioSelectorUI(); // Update UI
}

// Actualizar volumen del audio extra
function updateExtraAudioVolume() {
    const volume = extraAudioVolumeSlider.value / 100;
    extraAudioPlayer.volume = volume;
    extraAudioVolumePercentage.textContent = extraAudioVolumeSlider.value + '%';
    updateExtraAudioVolumeIcon();
}

// Actualizar icono de volumen del audio extra
function updateExtraAudioVolumeIcon() {
    const volume = extraAudioVolumeSlider.value;
    if (volume == 0) {
        extraAudioVolumeIcon.textContent = '🔇';
    } else if (volume < 30) {
        extraAudioVolumeIcon.textContent = '🔈';
    } else if (volume < 70) {
        extraAudioVolumeIcon.textContent = '🔉';
    } else {
        extraAudioVolumeIcon.textContent = '🔊';
    }
}

// Actualizar progreso del audio extra
function updateExtraAudioProgress() {
    if (!extraAudioPlayer || !extraAudioPlayer.duration) return;
    
    const currentTime = extraAudioPlayer.currentTime;
    const duration = extraAudioPlayer.duration;
    const progress = (currentTime / duration) * 100;
    
    // Don't update slider if user is seeking
    if (!isExtraAudioSeeking) {
        extraAudioProgress.value = progress;
    }
    extraAudioCurrentTime.textContent = formatTime(currentTime);
    extraAudioDuration.textContent = formatTime(duration);
}

// Buscar en el audio extra (seek)
function seekExtraAudio() {
    if (!extraAudioPlayer || !extraAudioPlayer.duration) return;
    
    const seekTime = (extraAudioProgress.value / 100) * extraAudioPlayer.duration;
    extraAudioPlayer.currentTime = seekTime;
}

// Toggle mute del audio extra con click en el icono
function toggleExtraAudioMute() {
    if (extraAudioVolumeSlider.value == 0) {
        extraAudioVolumeSlider.value = 70;
    } else {
        extraAudioVolumeSlider.value = 0;
    }
    updateExtraAudioVolume();
}

// Inicializar controles
function initVolume() {
    try {
        // Audio
        if (audioVolumeSlider && audioVolumePercentage && activeAudioElement) {
            const initialAudio = parseInt(audioVolumeSlider.value, 10) || 100;
            activeAudioElement.volume = initialAudio / 100;
            audioVolumePercentage.textContent = initialAudio + '%';
            updateAudioVolumeIcon();
        }
        
        // Extra Audio
        if (extraAudioVolumeSlider && extraAudioVolumePercentage && extraAudioPlayer) {
            const initialExtraAudio = parseInt(extraAudioVolumeSlider.value, 10) || 70;
            extraAudioPlayer.volume = initialExtraAudio / 100;
            extraAudioVolumePercentage.textContent = initialExtraAudio + '%';
            updateExtraAudioVolumeIcon();
        }
        
        // Video
        if (videoVolumeSlider && videoVolumePercentage) {
            const initialVideo = parseInt(videoVolumeSlider.value, 10) || 50;
            video1.volume = initialVideo / 100;
            video2.volume = initialVideo / 100;
            videoVolumePercentage.textContent = initialVideo + '%';
            updateVideoVolumeIcon();
        }
    } catch (e) {
        console.warn('No se pudo inicializar los controles:', e);
    }
}

// Mostrar/ocultar panel izquierdo (selectores de música y audio extra)
let panelTimeout;
if (leftPanelActivator) {
    leftPanelActivator.addEventListener('mouseenter', () => {
        if (musicSelector) musicSelector.classList.add('show');
        if (extraAudioSelector) extraAudioSelector.classList.add('show');
        clearTimeout(panelTimeout);
    });

    leftPanelActivator.addEventListener('mouseleave', () => {
        panelTimeout = setTimeout(() => {
            if (musicSelector) musicSelector.classList.remove('show');
            if (extraAudioSelector) extraAudioSelector.classList.remove('show');
        }, 800);
    });

    // Touch support
    leftPanelActivator.addEventListener('touchstart', (ev) => {
        if (musicSelector) musicSelector.classList.add('show');
        if (extraAudioSelector) extraAudioSelector.classList.add('show');
        clearTimeout(panelTimeout);
        ev.stopPropagation();
    });
}

// Mostrar/ocultar panel derecho (selector de vídeos)
let rightPanelTimeout;
if (rightPanelActivator) {
    rightPanelActivator.addEventListener('mouseenter', () => {
        if (videoSelector) videoSelector.classList.add('show');
        if (videoControl) videoControl.classList.add('show');
        clearTimeout(rightPanelTimeout);
    });

    rightPanelActivator.addEventListener('mouseleave', () => {
        rightPanelTimeout = setTimeout(() => {
            if (videoSelector) videoSelector.classList.remove('show');
            if (videoControl) videoControl.classList.remove('show');
        }, 800);
    });

    // Touch support
    rightPanelActivator.addEventListener('touchstart', (ev) => {
        if (videoSelector) videoSelector.classList.add('show');
        if (videoControl) videoControl.classList.add('show');
        clearTimeout(rightPanelTimeout);
        ev.stopPropagation();
    });
}

// Mantener visible el panel de vídeos mientras el ratón esté sobre él
if (videoSelector) {
    videoSelector.addEventListener('mouseenter', () => {
        clearTimeout(rightPanelTimeout);
        videoSelector.classList.add('show');
        if (videoControl) videoControl.classList.add('show');
    });

    videoSelector.addEventListener('mouseleave', () => {
        rightPanelTimeout = setTimeout(() => {
            videoSelector.classList.remove('show');
            if (videoControl) videoControl.classList.remove('show');
        }, 800);
    });
}

if (videoControl) {
    videoControl.addEventListener('mouseenter', () => {
        clearTimeout(rightPanelTimeout);
        videoControl.classList.add('show');
        if (videoSelector) videoSelector.classList.add('show');
    });

    videoControl.addEventListener('mouseleave', () => {
        rightPanelTimeout = setTimeout(() => {
            videoControl.classList.remove('show');
            if (videoSelector) videoSelector.classList.remove('show');
        }, 800);
    });
}

// Mantener visible mientras el ratón esté sobre los selectores
if (musicSelector) {
    musicSelector.addEventListener('mouseenter', () => {
        clearTimeout(panelTimeout);
        musicSelector.classList.add('show');
        if (extraAudioSelector) extraAudioSelector.classList.add('show');
    });

    musicSelector.addEventListener('mouseleave', () => {
        panelTimeout = setTimeout(() => {
            musicSelector.classList.remove('show');
            if (extraAudioSelector) extraAudioSelector.classList.remove('show');
        }, 800);
    });
}

if (extraAudioSelector) {
    extraAudioSelector.addEventListener('mouseenter', () => {
        clearTimeout(panelTimeout);
        extraAudioSelector.classList.add('show');
        if (musicSelector) musicSelector.classList.add('show');
    });

    extraAudioSelector.addEventListener('mouseleave', () => {
        panelTimeout = setTimeout(() => {
            extraAudioSelector.classList.remove('show');
            if (musicSelector) musicSelector.classList.remove('show');
        }, 800);
    });
}

// Event Listeners
if (playBtn) playBtn.addEventListener('click', startPlayback);
if (muteBtn) muteBtn.addEventListener('click', toggleMute);

// Audio controls
if (audioVolumeSlider) audioVolumeSlider.addEventListener('input', updateAudioVolume);
if (audioVolumeIcon) audioVolumeIcon.addEventListener('click', toggleAudioMute);
if (audioProgress) {
    audioProgress.addEventListener('mousedown', () => { 
        log.debug('🖱️ audioProgress: mousedown');
        isAudioSeeking = true; 
    });
    audioProgress.addEventListener('mouseup', () => { 
        log.debug('🖱️ audioProgress: mouseup');
        isAudioSeeking = false; 
    });
    audioProgress.addEventListener('touchstart', () => { 
        log.debug('👆 audioProgress: touchstart');
        isAudioSeeking = true; 
    });
    audioProgress.addEventListener('touchend', () => { 
        log.debug('👆 audioProgress: touchend');
        isAudioSeeking = false; 
    });
    audioProgress.addEventListener('input', (e) => {
        log.debug(`📊 audioProgress: input event (value=${audioProgress.value})`);
        seekAudio();
    });
    audioProgress.addEventListener('change', (e) => {
        log.debug(`📊 audioProgress: change event (value=${audioProgress.value})`);
        seekAudio();
    });
    audioProgress.addEventListener('click', (e) => {
        log.debug(`🎯 audioProgress: click event (value=${audioProgress.value})`);
    });
    log.debug('✅ Event listeners de audioProgress registrados (mousedown, mouseup, input, change, click)');
}

// Extra audio controls
if (extraAudioVolumeSlider) extraAudioVolumeSlider.addEventListener('input', updateExtraAudioVolume);
if (extraAudioVolumeIcon) extraAudioVolumeIcon.addEventListener('click', toggleExtraAudioMute);
if (extraAudioProgress) {
    extraAudioProgress.addEventListener('mousedown', () => { isExtraAudioSeeking = true; });
    extraAudioProgress.addEventListener('mouseup', () => { isExtraAudioSeeking = false; });
    extraAudioProgress.addEventListener('touchstart', () => { isExtraAudioSeeking = true; });
    extraAudioProgress.addEventListener('touchend', () => { isExtraAudioSeeking = false; });
    extraAudioProgress.addEventListener('input', seekExtraAudio);
    extraAudioProgress.addEventListener('change', seekExtraAudio);  // FIX: Detectar clicks directos en la barra
}
if (stopExtraAudioBtn) stopExtraAudioBtn.addEventListener('click', stopExtraAudio);

// Video controls
if (videoVolumeSlider) videoVolumeSlider.addEventListener('input', updateVideoVolume);
if (videoVolumeIcon) videoVolumeIcon.addEventListener('click', toggleVideoMute);
if (videoProgress) {
    videoProgress.addEventListener('mousedown', () => { 
        isVideoSeeking = true;
        log.debug('VIDEO SEEK - Usuario comenzó a arrastrar (mousedown)');
    });
    videoProgress.addEventListener('mouseup', () => { 
        isVideoSeeking = false;
        log.debug('VIDEO SEEK - Usuario soltó el mouse (mouseup), ejecutando seek inmediato');
        // Forzar el seek inmediatamente al soltar
        if (videoSeekTimeout) {
            clearTimeout(videoSeekTimeout);
            performVideoSeek(pendingVideoSeekTime);
        }
    });
    videoProgress.addEventListener('touchstart', () => { 
        isVideoSeeking = true;
        log.debug('VIDEO SEEK - Usuario comenzó a arrastrar (touchstart)');
    });
    videoProgress.addEventListener('touchend', () => { 
        isVideoSeeking = false;
        log.debug('VIDEO SEEK - Usuario soltó el touch (touchend), ejecutando seek inmediato');
        // Forzar el seek inmediatamente al soltar
        if (videoSeekTimeout) {
            clearTimeout(videoSeekTimeout);
            performVideoSeek(pendingVideoSeekTime);
        }
    });
    videoProgress.addEventListener('input', seekVideo);
}

// Update progress bars periodically
setInterval(() => {
    updateAudioProgress();
    updateExtraAudioProgress();
    updateVideoProgress();
}, 100); // Update every 100ms for smooth progress

// Collapsible headers
function setupCollapsibleHeaders() {
    const headers = [
        { selector: '#music-selector-header', content: '#music-selector-content' },
        { selector: '#extra-audio-selector-header', content: '#extra-audio-selector-content' },
        { selector: '#video-selector-header', content: '#video-selector-content' }
    ];
    
    headers.forEach(({ selector, content }) => {
        const header = document.querySelector(selector);
        const contentEl = document.querySelector(content);
        if (header && contentEl) {
            header.addEventListener('click', (e) => {
                // Don't collapse if clicking on buttons inside the header
                if (e.target.tagName === 'BUTTON' || e.target.closest('button')) return;
                
                header.classList.toggle('collapsed');
                contentEl.classList.toggle('collapsed');
                
                // audio panel handles stacking; no dynamic position adjustment needed
            });
        }
    });
}

setupCollapsibleHeaders();

// Settings modal
const settingsBtn = document.getElementById('settings-btn');
const settingsModal = document.getElementById('settings-modal');
const closeSettings = document.getElementById('close-settings');
const durationRadios = document.querySelectorAll('input[name="video-duration"]');
const fixedDurationInput = document.getElementById('fixed-duration');

// Load settings from localStorage
function loadSettings() {
    const saved = localStorage.getItem('vibesWebsiteSettings');
    if (saved) {
        try {
            const parsed = JSON.parse(saved);
            settings.videoDurationMode = parsed.videoDurationMode || 'full';
            settings.fixedDuration = parsed.fixedDuration || 30;
        } catch (e) {
            console.error('Error loading settings:', e);
        }
    }
    
    // Update UI
    durationRadios.forEach(r => {
        if (r.value === settings.videoDurationMode) {
            r.checked = true;
        }
    });
    if (fixedDurationInput) {
        fixedDurationInput.value = settings.fixedDuration;
        fixedDurationInput.disabled = settings.videoDurationMode !== 'fixed';
    }
}

// Save settings to localStorage
function saveSettings() {
    // Get values from UI
    const selectedMode = document.querySelector('input[name="video-duration"]:checked')?.value || 'full';
    const duration = parseInt(fixedDurationInput?.value) || 30;
    
    settings.videoDurationMode = selectedMode;
    settings.fixedDuration = duration;
    
    // Update input enabled state
    if (fixedDurationInput) {
        fixedDurationInput.disabled = selectedMode !== 'fixed';
    }
    
    // Save to localStorage
    localStorage.setItem('vibesWebsiteSettings', JSON.stringify(settings));
    
    // If we're currently playing and mode changed to fixed, schedule next transition
    if (selectedMode === 'fixed' && !videoTimeoutId && activeVideoElement && !activeVideoElement.paused) {
        scheduleVideoTransition();
    }
    // If mode changed to full, clear any pending timeout
    if (selectedMode === 'full' && videoTimeoutId) {
        clearTimeout(videoTimeoutId);
        videoTimeoutId = null;
    }
}

// Schedule video transition after fixed duration
function scheduleVideoTransition() {
    // Clear any existing timeout
    if (videoTimeoutId) {
        clearTimeout(videoTimeoutId);
        videoTimeoutId = null;
    }
    
    // Only schedule if in fixed mode
    if (settings.videoDurationMode === 'fixed') {
        const duration = settings.fixedDuration * 1000; // Convert to milliseconds
        videoTimeoutId = setTimeout(() => {
            videoTimeoutId = null;
            handleVideoEnd();
        }, duration);
    }
}

// Open settings modal
settingsBtn?.addEventListener('click', () => {
    settingsModal?.classList.add('active');
});

// Close settings modal
closeSettings?.addEventListener('click', () => {
    settingsModal?.classList.remove('active');
});

// Close on backdrop click
settingsModal?.addEventListener('click', (e) => {
    if (e.target === settingsModal) {
        settingsModal.classList.remove('active');
    }
});

// Save settings on change
durationRadios.forEach(r => r.addEventListener('change', saveSettings));
fixedDurationInput?.addEventListener('input', saveSettings);

// Load settings on page load
loadSettings();

// Cuando termina la canción, cambiar a la siguiente
if (activeAudioElement) activeAudioElement.addEventListener('ended', changeSong);

// Cuando termina un vídeo, hacer transición al siguiente
video1.addEventListener('ended', function() {
    if (this === activeVideoElement) {
        handleVideoEnd();
    }
});

video2.addEventListener('ended', function() {
    if (this === activeVideoElement) {
        handleVideoEnd();
    }
});

// Eventos de buffering para mostrar/ocultar loader
const handleWaiting = () => {
    console.log('⏳ Video buffering (waiting)...');
    showVideoLoader();
};

const handlePlaying = () => {
    console.log('▶️ Video reproduciendo');
    hideVideoLoader();
};

const handleStalled = () => {
    console.log('⚠️ Video stalled');
    showVideoLoader();
};

// Agregar listeners de buffering a ambos videos
[video1, video2].forEach(video => {
    video.addEventListener('waiting', handleWaiting);
    video.addEventListener('playing', handlePlaying);
    video.addEventListener('stalled', handleStalled);
    video.addEventListener('loadstart', () => console.log('🔄 Video loadstart'));
    video.addEventListener('progress', () => {
        // Log del progreso de carga (opcional, comentar si es muy verbose)
        const buffered = video.buffered;
        if (buffered.length > 0) {
            const bufferedEnd = buffered.end(buffered.length - 1);
            const duration = video.duration;
            if (duration > 0) {
                const percentBuffered = (bufferedEnd / duration * 100).toFixed(1);
                // console.log(`📦 Buffer: ${percentBuffered}% (${bufferedEnd.toFixed(1)}s/${duration.toFixed(1)}s)`);
            }
        }
    });
});

// Cargar archivos e iniciar reproducción automática
loadFiles().then(() => {
    initVolume();
    
    // Inicializar nombre del vídeo
    if (currentVideoName) {
        currentVideoName.textContent = '-';
    }
    
    // Esperar un momento para asegurar que todo está cargado
    setTimeout(() => {
        startPlayback();
    }, 500);
});

// ============================================
// FUNCIONALIDAD YOUTUBE
// ============================================

let currentDownloadType = null; // 'music' o 'video'
let currentVideoData = null;
let currentDownloadId = null;
let progressInterval = null;
let youtubeModal = null;

// Referencias a elementos del modal (se crearán dinámicamente)
let modalElements = {};

const addMusicYoutubeBtn = document.getElementById('add-music-youtube');
const addVideoYoutubeBtn = document.getElementById('add-video-youtube');

// Abrir modal para música
if (addMusicYoutubeBtn) {
    addMusicYoutubeBtn.addEventListener('click', () => {
        log.debug('🎵 Botón música YouTube clicado');
        currentDownloadType = 'music';
        createAndOpenModal();
    });
}

// Abrir modal para vídeo
if (addVideoYoutubeBtn) {
    addVideoYoutubeBtn.addEventListener('click', () => {
        log.debug('🎬 Botón vídeo YouTube clicado');
        currentDownloadType = 'video';
        createAndOpenModal();
    });
}

// Función para crear el modal dinámicamente
function createAndOpenModal() {
    // Si ya existe el modal, eliminarlo
    if (youtubeModal) {
        document.body.removeChild(youtubeModal);
    }
    
    // Crear estructura del modal
    youtubeModal = document.createElement('div');
    youtubeModal.id = 'youtube-modal';
    youtubeModal.className = 'modal active';
    
    youtubeModal.innerHTML = `
        <div class="modal-content">
            <div class="modal-header">
                <h2>📥 Descargar desde YouTube - ${currentDownloadType === 'music' ? 'Música' : 'Vídeo'}</h2>
                <button class="close-modal">&times;</button>
            </div>
            
            <div class="modal-body">
                <div class="input-group">
                    <label for="youtube-url">URL de YouTube:</label>
                    <input type="text" id="youtube-url" placeholder="https://www.youtube.com/watch?v=...">
                    <button id="load-video-btn">Cargar</button>
                </div>
                
                <div id="video-preview" style="display: none;">
                    <iframe id="youtube-iframe" width="100%" height="315" frameborder="0" allowfullscreen></iframe>
                    
                    <div class="video-info">
                        <h3 id="video-title">Título del vídeo</h3>
                        <p id="video-duration">Duración: 0:00</p>
                    </div>
                    
                    <div class="timeline-section">
                        <h4>Seleccionar segmento:</h4>
                        
                        <div class="time-inputs">
                            <div class="time-input-group">
                                <label>Inicio:</label>
                                <input type="text" id="start-time" placeholder="00:00" pattern="\\d{1,2}:\\d{2}">
                                <span class="time-hint">(mm:ss)</span>
                            </div>
                            <div class="time-input-group">
                                <label>Fin:</label>
                                <input type="text" id="end-time" placeholder="00:00" pattern="\\d{1,2}:\\d{2}">
                                <span class="time-hint">(mm:ss)</span>
                            </div>
                        </div>
                        
                        <div class="timeline-visual">
                            <div class="timeline-track">
                                <div class="timeline-selected-range"></div>
                                <input type="range" id="start-slider" class="timeline-slider" min="0" max="100" value="0">
                                <input type="range" id="end-slider" class="timeline-slider" min="0" max="100" value="100">
                            </div>
                            <div class="timeline-labels">
                                <span id="timeline-start">0:00</span>
                                <span id="timeline-end">0:00</span>
                            </div>
                        </div>
                    </div>
                    
                    <div class="download-buttons">
                        <button id="download-full-btn" class="btn-primary">Descargar completo</button>
                        <button id="download-segment-btn" class="btn-secondary">Descargar segmento</button>
                    </div>
                    
                    <div id="download-progress" class="progress-container" style="display: none;">
                        <div class="progress-bar">
                            <div class="progress-fill"></div>
                        </div>
                        <p class="progress-text">Descargando: <span id="progress-percentage">0%</span></p>
                    </div>
                </div>
            </div>
        </div>
    `;
    
    document.body.appendChild(youtubeModal);
    
    // Obtener referencias a los elementos
    modalElements = {
        closeBtn: youtubeModal.querySelector('.close-modal'),
        loadVideoBtn: youtubeModal.querySelector('#load-video-btn'),
        youtubeUrlInput: youtubeModal.querySelector('#youtube-url'),
        videoPreview: youtubeModal.querySelector('#video-preview'),
        youtubeIframe: youtubeModal.querySelector('#youtube-iframe'),
        videoTitle: youtubeModal.querySelector('#video-title'),
        videoDuration: youtubeModal.querySelector('#video-duration'),
        startTimeInput: youtubeModal.querySelector('#start-time'),
        endTimeInput: youtubeModal.querySelector('#end-time'),
        startSlider: youtubeModal.querySelector('#start-slider'),
        endSlider: youtubeModal.querySelector('#end-slider'),
        timelineSelectedRange: youtubeModal.querySelector('.timeline-selected-range'),
        timelineStart: youtubeModal.querySelector('#timeline-start'),
        timelineEnd: youtubeModal.querySelector('#timeline-end'),
        downloadFullBtn: youtubeModal.querySelector('#download-full-btn'),
        downloadSegmentBtn: youtubeModal.querySelector('#download-segment-btn'),
        downloadProgress: youtubeModal.querySelector('#download-progress'),
        progressFill: youtubeModal.querySelector('.progress-fill'),
        progressPercentage: youtubeModal.querySelector('#progress-percentage')
    };
    
    // Event listeners
    setupModalEventListeners();
}

function setupModalEventListeners() {
    // Cerrar modal
    modalElements.closeBtn.addEventListener('click', closeYoutubeModal);
    
    youtubeModal.addEventListener('click', (e) => {
        if (e.target === youtubeModal) {
            closeYoutubeModal();
        }
    });
    
    // Cargar vídeo
    modalElements.loadVideoBtn.addEventListener('click', loadYoutubeVideo);
    
    // Sliders
    modalElements.startSlider.addEventListener('input', () => {
        const startValue = parseFloat(modalElements.startSlider.value);
        const endValue = parseFloat(modalElements.endSlider.value);
        
        if (startValue >= endValue) {
            modalElements.startSlider.value = endValue - 1;
        }
        
        modalElements.startTimeInput.value = formatTime(parseFloat(modalElements.startSlider.value));
        updateTimelineRange();
    });
    
    modalElements.endSlider.addEventListener('input', () => {
        const startValue = parseFloat(modalElements.startSlider.value);
        const endValue = parseFloat(modalElements.endSlider.value);
        
        if (endValue <= startValue) {
            modalElements.endSlider.value = startValue + 1;
        }
        
        modalElements.endTimeInput.value = formatTime(parseFloat(modalElements.endSlider.value));
        updateTimelineRange();
    });
    
    // Inputs de texto
    modalElements.startTimeInput.addEventListener('change', () => {
        const seconds = parseTime(modalElements.startTimeInput.value);
        if (seconds !== null && seconds >= 0 && seconds < currentVideoData.duration) {
            modalElements.startSlider.value = seconds;
            updateTimelineRange();
        } else {
            modalElements.startTimeInput.value = formatTime(parseFloat(modalElements.startSlider.value));
        }
    });
    
    modalElements.endTimeInput.addEventListener('change', () => {
        const seconds = parseTime(modalElements.endTimeInput.value);
        if (seconds !== null && seconds > 0 && seconds <= currentVideoData.duration) {
            modalElements.endSlider.value = seconds;
            updateTimelineRange();
        } else {
            modalElements.endTimeInput.value = formatTime(parseFloat(modalElements.endSlider.value));
        }
    });
    
    // Botones de descarga
    modalElements.downloadFullBtn.addEventListener('click', () => {
        startDownload(null, null);
    });
    
    modalElements.downloadSegmentBtn.addEventListener('click', () => {
        const startTime = parseFloat(modalElements.startSlider.value);
        const endTime = parseFloat(modalElements.endSlider.value);
        startDownload(startTime, endTime);
    });
}

function closeYoutubeModal() {
    if (progressInterval) {
        clearInterval(progressInterval);
        progressInterval = null;
    }
    
    if (youtubeModal && youtubeModal.parentNode) {
        youtubeModal.classList.remove('active');
        setTimeout(() => {
            if (youtubeModal && youtubeModal.parentNode) {
                document.body.removeChild(youtubeModal);
                youtubeModal = null;
            }
        }, 300); // Esperar animación de fade out
    }
}

async function loadYoutubeVideo() {
    const url = modalElements.youtubeUrlInput.value.trim();
    log.debug('📥 loadYoutubeVideo invocada', { url });
    
    if (!url) {
        log.warn('⚠️ URL de YouTube vacía en modal');
        alert('Por favor ingresa una URL de YouTube');
        return;
    }
    
    const youtubeRegex = /^(https?:\/\/)?(www\.)?(youtube\.com|youtu\.be)\/.+/;
    if (!youtubeRegex.test(url)) {
        log.warn('⚠️ URL de YouTube inválida', { url });
        alert('URL de YouTube inválida');
        return;
    }
    
    modalElements.loadVideoBtn.disabled = true;
    modalElements.loadVideoBtn.textContent = 'Cargando...';
    
    try {
        log.debug('🔌 Solicitando metadata de YouTube', { endpoint: '/api/youtube/info', type: currentDownloadType });
    const response = await fetch(`${API_BASE_URL}/api/youtube/info`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url })
        });
        
        if (!response.ok) {
            log.error('❌ Error HTTP al obtener info de YouTube', { status: response.status, statusText: response.statusText });
            throw new Error('Error al obtener información del vídeo');
        }
        
        const data = await response.json();
        currentVideoData = data;
        log.debug('✅ Metadata recibida', data);
        
        const videoId = extractYoutubeVideoId(url);
        log.debug('🔎 Video ID extraído', { videoId });
        
        modalElements.youtubeIframe.src = `https://www.youtube.com/embed/${videoId}`;
        modalElements.videoTitle.textContent = data.title;
        modalElements.videoDuration.textContent = `Duración: ${formatTime(data.duration)}`;
        
        modalElements.startSlider.max = data.duration;
        modalElements.endSlider.max = data.duration;
        modalElements.startSlider.value = 0;
        modalElements.endSlider.value = data.duration;
        
        modalElements.startTimeInput.value = '00:00';
        modalElements.endTimeInput.value = formatTime(data.duration);
        
        modalElements.timelineStart.textContent = '0:00';
        modalElements.timelineEnd.textContent = formatTime(data.duration);
        
        updateTimelineRange();
        
        modalElements.videoPreview.style.display = 'block';
        
    } catch (error) {
        log.error('❌ Excepción en loadYoutubeVideo', { message: error?.message, stack: error?.stack });
        alert('Error al cargar el vídeo. Verifica la URL e intenta de nuevo.');
    } finally {
        modalElements.loadVideoBtn.disabled = false;
        modalElements.loadVideoBtn.textContent = 'Cargar';
    }
}

function extractYoutubeVideoId(url) {
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
    const match = url.match(regExp);
    return (match && match[2].length === 11) ? match[2] : null;
}

function formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function parseTime(timeStr) {
    const parts = timeStr.split(':');
    if (parts.length !== 2) return null;
    const mins = parseInt(parts[0]);
    const secs = parseInt(parts[1]);
    if (isNaN(mins) || isNaN(secs)) return null;
    return mins * 60 + secs;
}

function updateTimelineRange() {
    const startValue = parseFloat(modalElements.startSlider.value);
    const endValue = parseFloat(modalElements.endSlider.value);
    const max = parseFloat(modalElements.startSlider.max);
    
    const startPercent = (startValue / max) * 100;
    const endPercent = (endValue / max) * 100;
    
    modalElements.timelineSelectedRange.style.left = startPercent + '%';
    modalElements.timelineSelectedRange.style.width = (endPercent - startPercent) + '%';
    
    modalElements.timelineStart.textContent = formatTime(startValue);
    modalElements.timelineEnd.textContent = formatTime(endValue);
}

async function startDownload(startTime, endTime) {
    if (!currentVideoData) return;
    log.debug('⬇️ startDownload invocada', { type: currentDownloadType, startTime, endTime });
    
    modalElements.downloadFullBtn.disabled = true;
    modalElements.downloadSegmentBtn.disabled = true;
    modalElements.downloadProgress.style.display = 'block';
    modalElements.progressFill.style.width = '0%';
    modalElements.progressPercentage.textContent = '0%';
    
    try {
        const payload = {
            url: modalElements.youtubeUrlInput.value.trim(),
            type: currentDownloadType,
            start: startTime,
            end: endTime
        };
        log.debug('📦 Payload descarga YouTube', payload);
        
    const response = await fetch(`${API_BASE_URL}/api/youtube/download`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        
        if (!response.ok) {
            log.error('❌ Error HTTP al iniciar descarga', { status: response.status, statusText: response.statusText });
            throw new Error('Error al iniciar descarga');
        }
        
        const data = await response.json();
        currentDownloadId = data.download_id;
        log.debug('🆔 ID de descarga recibido', { downloadId: currentDownloadId });
        
        progressInterval = setInterval(checkDownloadProgress, 1000);
        
    } catch (error) {
        log.error('❌ Excepción en startDownload', { message: error?.message, stack: error?.stack });
        alert('Error al iniciar la descarga');
        modalElements.downloadFullBtn.disabled = false;
        modalElements.downloadSegmentBtn.disabled = false;
        modalElements.downloadProgress.style.display = 'none';
    }
}

async function checkDownloadProgress() {
    if (!currentDownloadId) return;
    log.debug('🔄 checkDownloadProgress', { downloadId: currentDownloadId });
    
    try {
    const response = await fetch(`${API_BASE_URL}/api/youtube/progress?id=${currentDownloadId}`);
        
        if (!response.ok) {
            log.error('❌ Error HTTP obteniendo progreso', { status: response.status, statusText: response.statusText });
            throw new Error('Error al obtener progreso');
        }
        
        const data = await response.json();
        log.debug('📈 Progreso recibido', data);
        
        modalElements.progressFill.style.width = data.progress + '%';
        modalElements.progressPercentage.textContent = Math.floor(data.progress) + '%';
        
        if (data.status === 'completed') {
            clearInterval(progressInterval);
            progressInterval = null;
            log.info('✅ Descarga completada', { downloadId: currentDownloadId, filename: data.filename });
            
            setTimeout(async () => {
                alert('¡Descarga completada! La encontrarás en tu playlist.');
                closeYoutubeModal();
                if (window.electronAPI && window.electronAPI.scanFiles) {
                    await loadFiles({ preserveVideoSelection: true });
                } else {
                    await loadFiles();
                }
            }, 500);
        }
        
        if (data.status === 'error') {
            clearInterval(progressInterval);
            progressInterval = null;
            log.error('❌ Error reportado durante descarga', data);
            alert('Error durante la descarga: ' + (data.error || 'Error desconocido'));
            modalElements.downloadFullBtn.disabled = false;
            modalElements.downloadSegmentBtn.disabled = false;
        }
        
    } catch (error) {
        log.error('❌ Excepción en checkDownloadProgress', { message: error?.message, stack: error?.stack });
        clearInterval(progressInterval);
        progressInterval = null;
        alert('Error al verificar el progreso de la descarga');
        modalElements.downloadFullBtn.disabled = false;
        modalElements.downloadSegmentBtn.disabled = false;
    }
}
