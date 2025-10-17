const { app } = require('electron');
const path = require('path');

// Habilitar debugging remoto en puerto 9222
app.commandLine.appendSwitch('remote-debugging-port', '9222');

// Cargar la aplicación principal
require('./main.js');
