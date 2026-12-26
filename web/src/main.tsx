import '@fontsource-variable/fredoka'
import '@fontsource-variable/nunito'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import './styles.css'

// Copia de la web en el móvil: abre al momento y también sin cobertura.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', async () => {
    try {
      await navigator.serviceWorker.register('/sw.js')
      const urls = performance
        .getEntriesByType('resource')
        .map((r) => r.name)
        .filter((u) => u.startsWith(location.origin) && !u.endsWith('/sw.js'))
      await (await caches.open('web')).addAll(['/', ...new Set(urls)])
    } catch {
      // Sin espacio o en privado: la web funciona igual, solo que con conexión.
    }
  })
}

createRoot(document.getElementById('root')!).render(<App />)
