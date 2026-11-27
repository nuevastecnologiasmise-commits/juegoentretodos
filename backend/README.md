# Backend WebSocket

Servidor Node.js sin dependencias externas.

Variables de entorno:
- `PORT`: puerto proporcionado por Render.
- `HOST_PIN`: clave privada que debe ingresar el docente al crear la sala.

Ejecutar localmente desde esta carpeta:

```bash
HOST_PIN=mi-clave node server.js
```

Windows PowerShell:

```powershell
$env:HOST_PIN="mi-clave"
node server.js
```

Health check: `http://localhost:3000/health`
WebSocket: `ws://localhost:3000`
