"""
Test con Playwright para Vibes Website
Test: Cambiar de la primera canción a la segunda y verificar
"""

import asyncio
import time
import os
from datetime import datetime
from playwright.async_api import async_playwright

# Configuración de carpetas - logs específicos para test_playwright
TEST_LOGS_DIR = os.path.join("logs", "test_song_change")
os.makedirs(TEST_LOGS_DIR, exist_ok=True)

# Crear nombre de archivo con timestamp
TIMESTAMP = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
LOG_FILE = os.path.join(TEST_LOGS_DIR, f"test_{TIMESTAMP}.log")
SCREENSHOT_FILE = os.path.join(TEST_LOGS_DIR, f"screenshot_{TIMESTAMP}.png")

def log(message, also_print=True):
    """Guarda mensaje en archivo de log y opcionalmente lo imprime"""
    with open(LOG_FILE, 'a', encoding='utf-8') as f:
        f.write(message + '\n')
    if also_print:
        print(message)

async def test_song_change():
    """
    Test que:
    1. Se conecta a la app Electron en ejecución
    2. Hace click en la segunda canción de la lista
    3. Espera 3 segundos
    4. Verifica que la canción actual sea la segunda
    """
    
    log("🎭 PLAYWRIGHT TEST - Cambio de Canción")
    log("="*60)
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
                log(f"\n💡 PASOS CORRECTOS:")
                log(f"   TERMINAL 1:")
                log(f"      > npm run start:debug")
                log(f"      (déjala corriendo, NO la cierres)")
                log(f"\n   TERMINAL 2 (después de que Vibes esté abierta):")
                log(f"      > C:/Python313/python.exe test_playwright.py")
                log(f"\nError técnico: {str(conn_error)}")
                return
            
            # Si llegamos aquí, la conexión fue exitosa
            browser = browser
            
            # Obtener el contexto y la página
            contexts = browser.contexts
            if not contexts:
                log("❌ No se encontró ningún contexto. ¿Está Electron ejecutándose con --remote-debugging-port=9222?")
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
            
            # Verificar si el panel de música está colapsado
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
                
                # Esperar un poco para la animación
                await asyncio.sleep(0.3)
            else:
                log("   ✅ Panel de música ya está expandido")
            
            # Esperar a que la lista de música esté visible
            log("\n4️⃣ Esperando a que la lista de música esté disponible...")
            await page.wait_for_selector('#music-list', state='visible', timeout=10000)
            log("✅ Lista de música encontrada")
            
            # Obtener todas las canciones
            songs = await page.query_selector_all('#music-list li')
            log(f"\n📊 Canciones encontradas: {len(songs)}")
            
            if len(songs) < 2:
                log("❌ Se necesitan al menos 2 canciones para el test")
                return
            
            # Obtener el texto de las canciones
            for i, song in enumerate(songs[:5]):  # Mostrar las primeras 5
                text = await song.inner_text()
                log(f"   {i+1}. {text.strip()}")
            
            # Obtener la canción actual ANTES del click
            log("\n5️⃣ Obteniendo canción actual (antes del cambio)...")
            current_song_before = await page.evaluate("""
                () => {
                    const span = document.getElementById('current-song');
                    return span ? span.textContent : 'N/A';
                }
            """)
            log(f"   Canción actual: {current_song_before}")
            
            # Hacer click en la SEGUNDA canción
            log("\n6️⃣ Haciendo click en la segunda canción...")
            second_song = songs[1]
            second_song_text = await second_song.inner_text()
            log(f"   Canción objetivo: {second_song_text.strip()}")
            
            await second_song.click()
            log("✅ Click realizado")
            
            # Esperar 3 segundos
            log("\n7️⃣ Esperando 3 segundos...")
            await asyncio.sleep(3)
            
            # Verificar la canción actual DESPUÉS del click
            log("\n8️⃣ Verificando canción actual (después del cambio)...")
            current_song_after = await page.evaluate("""
                () => {
                    const span = document.getElementById('current-song');
                    return span ? span.textContent : 'N/A';
                }
            """)
            log(f"   Canción actual: {current_song_after}")
            
            # Obtener información adicional del reproductor
            player_info = await page.evaluate("""
                () => {
                    const audio = document.getElementById('audio-player');
                    return {
                        src: audio ? audio.src : 'N/A',
                        paused: audio ? audio.paused : true,
                        currentTime: audio ? audio.currentTime.toFixed(2) : '0',
                        duration: audio ? audio.duration.toFixed(2) : '0',
                        volume: audio ? audio.volume : 0
                    };
                }
            """)
            
            log(f"\n📊 Estado del reproductor:")
            log(f"   Fuente: {player_info['src']}")
            log(f"   Pausado: {player_info['paused']}")
            log(f"   Tiempo actual: {player_info['currentTime']}s")
            log(f"   Duración: {player_info['duration']}s")
            log(f"   Volumen: {player_info['volume']}")
            
            # Verificar el resultado
            log("\n" + "="*60)
            log("📊 RESULTADO DEL TEST:")
            log("="*60)
            
            # Extraer solo el nombre del archivo sin la ruta
            song_name_before = current_song_before.split(': ')[-1] if ': ' in current_song_before else current_song_before
            song_name_after = current_song_after.split(': ')[-1] if ': ' in current_song_after else current_song_after
            target_song_name = second_song_text.strip()
            
            log(f"Canción antes:    {song_name_before}")
            log(f"Canción después:  {song_name_after}")
            log(f"Canción objetivo: {target_song_name}")
            
            # Verificar que cambió
            if song_name_before != song_name_after:
                log("\n✅ La canción SÍ cambió")
            else:
                log("\n⚠️ La canción NO cambió")
            
            # Verificar que sea la correcta
            if target_song_name in song_name_after or song_name_after in target_song_name:
                log("✅ La canción actual es la CORRECTA (segunda canción)")
                log("\n🎉 TEST EXITOSO!")
            else:
                log("❌ La canción actual NO coincide con la segunda")
                log("\n❌ TEST FALLIDO")
            
            # Tomar screenshot
            log("\n📸 Tomando screenshot final...")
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
╔═══════════════════════════════════════════╗
║   PLAYWRIGHT TEST - VIBES WEBSITE         ║
╚═══════════════════════════════════════════╝

Test: Cambiar de canción y verificar

REQUISITOS:
1. Ejecutar Vibes con: npm run start:debug
2. Esperar a que la app esté completamente cargada
3. Ejecutar este script

Iniciando test...
"""
    print(header)
    log(header, also_print=False)
    
    asyncio.run(test_song_change())
    
    print(f"\n📁 Archivos generados:")
    print(f"   📄 Log: {LOG_FILE}")
    print(f"   📸 Screenshot: {SCREENSHOT_FILE}")
    print(f"\n✅ Todos los logs y capturas están en: logs/test_playwright/")

if __name__ == "__main__":
    main()
