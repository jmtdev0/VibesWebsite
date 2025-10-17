"""
Test con Playwright para Vibes Website
Test: Verificar seek en barra de progreso de música
Objetivo: Click en minuto 1:00 de la canción y verificar que reproduce desde ahí
"""

import asyncio
import os
from datetime import datetime
from playwright.async_api import async_playwright

# Configuración de carpetas - logs específicos para test_seek
TEST_LOGS_DIR = os.path.join("logs", "test_seek")
os.makedirs(TEST_LOGS_DIR, exist_ok=True)

# Crear nombre de archivo con timestamp
TIMESTAMP = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
LOG_FILE = os.path.join(TEST_LOGS_DIR, f"test_seek_{TIMESTAMP}.log")
SCREENSHOT_FILE = os.path.join(TEST_LOGS_DIR, f"screenshot_seek_{TIMESTAMP}.png")

def log(message, also_print=True):
    """Guarda mensaje en archivo de log y opcionalmente lo imprime"""
    with open(LOG_FILE, 'a', encoding='utf-8') as f:
        f.write(message + '\n')
    if also_print:
        print(message)

async def test_music_seek():
    """
    Test que:
    1. Se conecta a la app Electron en ejecución
    2. Busca y selecciona la canción "Deadmau5 - Bleed"
    3. Hace click en la barra de progreso en el minuto 1:00
    4. Verifica que la reproducción continúa desde ese punto
    """
    
    log("🎯 PLAYWRIGHT TEST - Seek en Barra de Progreso")
    log("=" * 70)
    log(f"\n📁 Archivos de test:")
    log(f"   Log: {LOG_FILE}")
    log(f"   Screenshot: {SCREENSHOT_FILE}")
    log("")
    
    async with async_playwright() as p:
        try:
            log("\n1️⃣ Conectando a Electron (puerto 9222)...")
            log("   ⏳ Intentando conectar...")
            
            # Conectar al Chromium DevTools Protocol de Electron
            try:
                browser = await p.chromium.connect_over_cdp("http://localhost:9222")
            except Exception as conn_error:
                log(f"\n❌ ERROR DE CONEXIÓN:")
                log(f"   No se pudo conectar al puerto 9222")
                log(f"\n⚠️  ASEGÚRATE DE QUE:")
                log(f"   1. Electron está corriendo con: npm run start:debug")
                log(f"   2. La aplicación está completamente cargada")
                log(f"   3. NO has cerrado la ventana de Electron")
                log(f"\nError técnico: {str(conn_error)}")
                return
            
            # Obtener el contexto y la página
            contexts = browser.contexts
            if not contexts:
                log("❌ No se encontró ningún contexto")
                return
            
            context = contexts[0]
            pages = context.pages
            
            if not pages:
                log("❌ No se encontró ninguna página abierta")
                return
            
            page = pages[0]
            page_title = await page.title()
            log(f"✅ Conectado a: {page_title}")
            log(f"   URL: {page.url}")
            
            # Esperar a que la página esté cargada
            log("\n2️⃣ Esperando a que la página cargue...")
            await page.wait_for_load_state('networkidle')
            log("✅ Página cargada")
            
            # Verificar y expandir el panel de música
            log("\n3️⃣ Verificando estado del panel de música...")
            panel_collapsed = await page.evaluate("""
                () => {
                    const header = document.getElementById('music-selector-header');
                    return header ? header.classList.contains('collapsed') : true;
                }
            """)
            
            if panel_collapsed:
                log("   ⚠️  Panel de música está COLAPSADO")
                log("   📂 Expandiendo panel de música...")
                await page.click('#music-selector-header')
                log("   ✅ Click en el header realizado")
                await asyncio.sleep(0.3)
            else:
                log("   ✅ Panel de música ya está expandido")
            
            # Buscar la canción "Deadmau5 - Bleed"
            log("\n4️⃣ Buscando canción 'Deadmau5 - Bleed'...")
            await page.wait_for_selector('#music-list', state='visible', timeout=10000)
            
            # Buscar la canción en la lista
            song_found = await page.evaluate("""
                () => {
                    const list = document.getElementById('music-list');
                    const items = Array.from(list.querySelectorAll('li'));
                    
                    for (let i = 0; i < items.length; i++) {
                        const text = items[i].textContent.toLowerCase();
                        if (text.includes('deadmau5') && text.includes('bleed')) {
                            return {
                                found: true,
                                index: i,
                                text: items[i].textContent.trim()
                            };
                        }
                    }
                    
                    return { found: false };
                }
            """)
            
            if not song_found['found']:
                log("❌ No se encontró la canción 'Deadmau5 - Bleed'")
                log("   Canciones disponibles:")
                
                songs = await page.query_selector_all('#music-list li')
                for i, song in enumerate(songs[:10]):
                    text = await song.inner_text()
                    log(f"   {i+1}. {text.strip()}")
                
                log("\n⚠️  Test abortado: canción no encontrada")
                return
            
            log(f"✅ Canción encontrada: {song_found['text']}")
            log(f"   Índice: {song_found['index']}")
            
            # Hacer click en la canción
            log("\n5️⃣ Seleccionando la canción...")
            songs = await page.query_selector_all('#music-list li')
            target_song = songs[song_found['index']]
            await target_song.click()
            log("✅ Click en la canción realizado")
            
            # Esperar a que la canción empiece a reproducirse
            log("\n6️⃣ Esperando a que la canción empiece a reproducirse...")
            await asyncio.sleep(2)
            
            # Verificar que la canción se está reproduciendo
            log("   🔍 Obteniendo estado del reproductor de audio...")
            audio_info = await page.evaluate("""
                () => {
                    const audio = document.getElementById('audio-player');
                    const currentSong = document.getElementById('current-song');
                    return {
                        src: audio ? audio.src : 'N/A',
                        paused: audio ? audio.paused : true,
                        currentTime: audio ? audio.currentTime : 0,
                        duration: audio ? audio.duration : 0,
                        readyState: audio ? audio.readyState : 0,
                        networkState: audio ? audio.networkState : 0,
                        currentSongText: currentSong ? currentSong.textContent : 'N/A'
                    };
                }
            """)
            
            log(f"   📊 Estado del Audio Player:")
            log(f"      Fuente: {audio_info['src']}")
            log(f"      Canción indicada: {audio_info['currentSongText']}")
            log(f"      Pausado: {audio_info['paused']}")
            log(f"      Tiempo actual: {audio_info['currentTime']:.2f}s")
            log(f"      Duración: {audio_info['duration']:.2f}s")
            log(f"      ReadyState: {audio_info['readyState']} (4=suficiente buffer)")
            log(f"      NetworkState: {audio_info['networkState']} (2=cargando, 3=sin src)")
            
            # Verificar si la canción seleccionada coincide con la que está sonando
            expected_song_name = song_found['text'].lower()
            actual_song_src = audio_info['src'].lower()
            
            log(f"\n   🔍 Verificación de coincidencia:")
            log(f"      Canción seleccionada: {song_found['text']}")
            log(f"      Fuente del audio: {audio_info['src']}")
            
            if 'bleed' not in actual_song_src and 'deadmau5' not in actual_song_src:
                log(f"\n   ⚠️  ADVERTENCIA: La canción en el reproductor NO es la seleccionada!")
                log(f"      Se esperaba: Deadmau5 - Bleed")
                log(f"      Se obtuvo: {audio_info['src']}")
                log(f"\n   💡 Posibles causas:")
                log(f"      1. El click no cambió la canción")
                log(f"      2. Otra canción se reprodujo automáticamente")
                log(f"      3. La canción seleccionada no se pudo cargar")
                log(f"\n   ⏳ Esperando 3 segundos adicionales...")
                await asyncio.sleep(3)
                
                # Verificar de nuevo
                audio_info_retry = await page.evaluate("""
                    () => {
                        const audio = document.getElementById('audio-player');
                        return {
                            src: audio ? audio.src : 'N/A',
                            paused: audio ? audio.paused : true,
                            currentTime: audio ? audio.currentTime : 0,
                            duration: audio ? audio.duration : 0,
                            readyState: audio ? audio.readyState : 0
                        };
                    }
                """)
                log(f"\n   📊 Estado después de esperar:")
                log(f"      Fuente: {audio_info_retry['src']}")
                log(f"      Pausado: {audio_info_retry['paused']}")
                log(f"      Tiempo: {audio_info_retry['currentTime']:.2f}s")
                log(f"      Duración: {audio_info_retry['duration']:.2f}s")
                
                # Actualizar audio_info con los nuevos datos
                audio_info = audio_info_retry
            
            # Verificar si tenemos la duración (puede no estar disponible si el audio no cargó)
            if 'duration' not in audio_info or audio_info['duration'] == 0:
                log(f"\n❌ ERROR: No se pudo obtener la duración del audio")
                log(f"   Esto indica que el audio NO se cargó correctamente")
                log(f"   ReadyState: {audio_info.get('readyState', 0)}")
                log(f"\n   🔍 Posibles causas:")
                log(f"      1. El archivo no existe o no se puede acceder")
                log(f"      2. El formato no es compatible")
                log(f"      3. El servidor no está respondiendo")
                log(f"\n   ⚠️  Test abortado: no se puede hacer seek sin duración")
                return
            
            if audio_info['duration'] < 60:
                log(f"\n⚠️  ADVERTENCIA: La canción dura menos de 1 minuto ({audio_info['duration']:.2f}s)")
                log("   No se puede hacer seek al minuto 1:00")
                return
            
            if audio_info['paused']:
                log(f"\n⚠️  ADVERTENCIA: El audio está PAUSADO")
                log(f"   ReadyState: {audio_info.get('readyState', 0)}")
                log(f"   Intentando reproducir el audio...")
                
                # Intentar reproducir el audio
                play_result = await page.evaluate("""
                    async () => {
                        const audio = document.getElementById('audio-player');
                        if (!audio) return { error: 'Audio element no encontrado' };
                        
                        try {
                            await audio.play();
                            return { 
                                success: true, 
                                paused: audio.paused 
                            };
                        } catch (error) {
                            return { 
                                error: error.message,
                                paused: audio.paused
                            };
                        }
                    }
                """)
                
                if 'error' in play_result:
                    log(f"   ❌ No se pudo reproducir: {play_result['error']}")
                    log(f"   Continuando con el test (seek puede funcionar igualmente)...")
                else:
                    log(f"   ✅ Reproducción iniciada")
                    log(f"      Pausado: {play_result['paused']}")
                    await asyncio.sleep(1)
            else:
                log("✅ Canción reproduciéndose correctamente")
            
            # Obtener información de la barra de progreso
            log("\n7️⃣ Analizando barra de progreso...")
            progress_bar_info = await page.evaluate("""
                () => {
                    const progressBar = document.getElementById('audio-progress');
                    if (!progressBar) return { error: 'Barra de progreso no encontrada' };
                    
                    const rect = progressBar.getBoundingClientRect();
                    
                    return {
                        min: parseFloat(progressBar.min),
                        max: parseFloat(progressBar.max),
                        value: parseFloat(progressBar.value),
                        position: {
                            x: rect.x,
                            y: rect.y,
                            width: rect.width,
                            height: rect.height,
                            left: rect.left,
                            top: rect.top,
                            right: rect.right,
                            bottom: rect.bottom
                        }
                    };
                }
            """)
            
            if 'error' in progress_bar_info:
                log(f"❌ {progress_bar_info['error']}")
                return
            
            log(f"   Rango: {progress_bar_info['min']} - {progress_bar_info['max']}")
            log(f"   Valor actual: {progress_bar_info['value']:.2f}")
            log(f"   Posición: x={progress_bar_info['position']['x']:.0f}, y={progress_bar_info['position']['y']:.0f}")
            log(f"   Tamaño: {progress_bar_info['position']['width']:.0f}x{progress_bar_info['position']['height']:.0f}")
            
            # Calcular la posición para el minuto 1:00 (60 segundos)
            log("\n8️⃣ Calculando posición para 1:00 (60 segundos)...")
            
            # La barra de progreso suele estar en rango 0-100 (porcentaje)
            duration = audio_info['duration']
            target_time = 60.0  # 1 minuto
            target_percentage = (target_time / duration) * 100
            
            # Calcular posición X en la barra
            bar_width = progress_bar_info['position']['width']
            bar_left = progress_bar_info['position']['x']
            bar_top = progress_bar_info['position']['y']
            bar_height = progress_bar_info['position']['height']
            
            # Posición relativa en la barra (de 0 a 1)
            relative_position = target_percentage / 100
            click_x = bar_left + (bar_width * relative_position)
            click_y = bar_top + (bar_height / 2)  # Centro vertical
            
            log(f"   Duración total: {duration:.2f}s")
            log(f"   Tiempo objetivo: {target_time}s (1:00)")
            log(f"   Porcentaje: {target_percentage:.2f}%")
            log(f"   Posición de click: ({click_x:.0f}, {click_y:.0f})")
            
            # Hacer click en la barra de progreso
            log("\n9️⃣ Haciendo click en la barra de progreso (minuto 1:00)...")
            log(f"   🖱️ Click en coordenadas: ({click_x:.0f}, {click_y:.0f})")
            
            # Obtener el estado ANTES del click
            before_click = await page.evaluate("""
                () => {
                    const audio = document.getElementById('audio-player');
                    return {
                        currentTime: audio ? audio.currentTime : 0,
                        paused: audio ? audio.paused : true
                    };
                }
            """)
            log(f"   ⏱️ Tiempo ANTES del click: {before_click['currentTime']:.2f}s")
            
            await page.mouse.click(click_x, click_y)
            log("✅ Click realizado")
            
            # Esperar un momento corto para que se aplique el seek
            log("   ⏳ Esperando 0.5s para que se aplique el seek...")
            await asyncio.sleep(0.5)
            
            # Verificar el tiempo INMEDIATAMENTE después del click
            immediately_after = await page.evaluate("""
                () => {
                    const audio = document.getElementById('audio-player');
                    return {
                        currentTime: audio ? audio.currentTime : 0,
                        paused: audio ? audio.paused : true
                    };
                }
            """)
            log(f"   ⏱️ Tiempo INMEDIATAMENTE después: {immediately_after['currentTime']:.2f}s")
            log(f"   🎵 ¿Cambió el tiempo? {abs(immediately_after['currentTime'] - before_click['currentTime']) > 0.1}")
            
            # Esperar un poco más
            await asyncio.sleep(0.5)
            
            # Verificar el tiempo actual después del seek
            log("\n🔟 Verificando tiempo después del seek...")
            audio_after_seek = await page.evaluate("""
                () => {
                    const audio = document.getElementById('audio-player');
                    return {
                        currentTime: audio ? audio.currentTime : 0,
                        paused: audio ? audio.paused : true,
                        readyState: audio ? audio.readyState : 0,
                        src: audio ? audio.src : 'N/A'
                    };
                }
            """)
            
            current_time = audio_after_seek['currentTime']
            log(f"   ⏱️ Tiempo actual: {current_time:.2f}s ({current_time/60:.2f} min)")
            log(f"   🎵 Pausado: {audio_after_seek['paused']}")
            log(f"   📊 ReadyState: {audio_after_seek['readyState']} (4=suficiente buffer)")
            log(f"   📁 Fuente: {audio_after_seek['src']}")
            
            # Verificar si el tiempo cambió respecto al inicio
            time_change = abs(current_time - before_click['currentTime'])
            log(f"\n   📈 Cambio de tiempo: {time_change:.2f}s")
            if time_change < 0.5:
                log(f"   ⚠️  El tiempo casi no cambió (cambio: {time_change:.2f}s)")
                log(f"   🔍 Esto sugiere que el seek NO funcionó")
            
            # Verificar que el seek funcionó (tolerancia de ±3 segundos)
            log("")
            log("=" * 70)
            log("📊 RESULTADO DEL TEST")
            log("=" * 70)
            
            time_difference = abs(current_time - target_time)
            tolerance = 3.0  # 3 segundos de tolerancia
            
            log(f"Tiempo objetivo: {target_time:.2f}s (1:00)")
            log(f"Tiempo obtenido: {current_time:.2f}s")
            log(f"Diferencia: {time_difference:.2f}s")
            log(f"Tolerancia: ±{tolerance}s")
            
            if time_difference <= tolerance:
                log(f"\n✅ SEEK EXITOSO!")
                log(f"   La música se desplazó correctamente al minuto 1:00")
                log(f"   Diferencia: {time_difference:.2f}s (dentro de tolerancia)")
            else:
                log(f"\n❌ SEEK FALLIDO!")
                log(f"   La música NO se desplazó al punto correcto")
                log(f"   Diferencia: {time_difference:.2f}s (fuera de tolerancia)")
                log(f"   Esperado: ~{target_time:.2f}s")
                log(f"   Obtenido: {current_time:.2f}s")
            
            # Esperar 3 segundos más para verificar que sigue reproduciendo
            log("\n⏱️  Esperando 3 segundos para verificar reproducción...")
            await asyncio.sleep(3)
            
            audio_final = await page.evaluate("""
                () => {
                    const audio = document.getElementById('audio-player');
                    return {
                        currentTime: audio ? audio.currentTime : 0,
                        paused: audio ? audio.paused : true
                    };
                }
            """)
            
            log(f"   Tiempo final: {audio_final['currentTime']:.2f}s")
            log(f"   Pausado: {audio_final['paused']}")
            
            if not audio_final['paused'] and audio_final['currentTime'] > current_time:
                log(f"\n✅ La música continúa reproduciéndose correctamente")
                log(f"   Progreso: {audio_final['currentTime'] - current_time:.2f}s en 3 segundos")
            else:
                log(f"\n⚠️  La música NO está reproduciéndose")
            
            # Tomar screenshot final
            log(f"\n📸 Tomando screenshot final...")
            await page.screenshot(path=SCREENSHOT_FILE)
            log(f"✅ Screenshot guardado: {SCREENSHOT_FILE}")
            
            # Cerrar conexión
            log("\n🔌 Cerrando conexión...")
            await browser.close()
            
        except Exception as e:
            log(f"\n❌ ERROR: {e}")
            import traceback
            error_trace = traceback.format_exc()
            log(error_trace)

def main():
    """Función principal"""
    header = """
╔═══════════════════════════════════════════════════════╗
║   PLAYWRIGHT TEST - SEEK BARRA DE PROGRESO           ║
╚═══════════════════════════════════════════════════════╝

Test: Seek en barra de progreso de música

OBJETIVO:
1. Seleccionar la canción "Deadmau5 - Bleed"
2. Hacer click en la barra de progreso en el minuto 1:00
3. Verificar que la reproducción continúa desde ese punto

REQUISITOS:
1. Ejecutar Vibes con: npm run start:debug
2. Esperar a que la app esté completamente cargada
3. La canción "Deadmau5 - Bleed" debe estar disponible

Iniciando test...
"""
    print(header)
    log(header, also_print=False)
    
    asyncio.run(test_music_seek())
    
    print(f"\n📁 Archivos generados:")
    print(f"   📄 Log: {LOG_FILE}")
    print(f"   📸 Screenshot: {SCREENSHOT_FILE}")
    print(f"\n✅ Todos los logs y capturas están en: logs/test_playwright/")

if __name__ == "__main__":
    main()
