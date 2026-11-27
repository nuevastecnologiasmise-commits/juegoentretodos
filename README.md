# DEFENSORES DEL NÚCLEO — versión web pública

Juego arcade 2D cooperativo para que toda la clase juegue desde navegadores, incluso desde redes o casas diferentes.

## Arquitectura

- **GitHub:** guarda el proyecto y permite actualizarlo.
- **Netlify:** publica la web estática que abren docente y alumnos.
- **Render:** ejecuta el servidor WebSocket que comparte jugadores, disparos, enemigos, puntaje y estado de la misión.

Netlify por sí solo no mantiene una conexión WebSocket persistente para este servidor de juego. Por eso el frontend está separado del backend.

## Antes de publicar

El docente necesita una cuenta de GitHub, Netlify y Render. Los planes gratuitos pueden servir para una demostración de aula, pero tienen límites y el servicio de Render puede dormirse cuando no recibe mensajes durante 15 minutos.

## Paso 1 — Subir el proyecto a GitHub

1. Descomprimí la carpeta `defensores-del-nucleo-web`.
2. En GitHub, creá un repositorio nuevo, por ejemplo `defensores-del-nucleo`.
3. Subí **todo el contenido** de esta carpeta, manteniendo las carpetas `site` y `backend` en la raíz del repositorio.
4. Confirmá que en la raíz se vean `netlify.toml` y `render.yaml`.

## Paso 2 — Publicar el servidor de partidas en Render

1. Entrá a <https://render.com/> e iniciá sesión.
2. Elegí **New → Blueprint**.
3. Conectá GitHub y seleccioná el repositorio `defensores-del-nucleo`.
4. Render detectará el archivo `render.yaml`.
5. Cuando solicite `HOST_PIN`, escribí una clave docente propia. Guardala: la vas a ingresar al crear cada sala. No la compartas con los alumnos.
6. Confirmá el despliegue.
7. Al finalizar, Render mostrará una dirección parecida a `https://defensores-del-nucleo-backend.onrender.com`.
8. Abrí esa dirección agregando `/health`. Debe aparecer un pequeño JSON con `"ok":true`.
9. Copiá la dirección base del servicio, sin `/health`.

**Importante:** el backend está configurado como una sola instancia y una sola sala activa. No aumentes la cantidad de instancias para esta versión.

## Paso 3 — Conectar la web con Render

1. En el repositorio de GitHub, abrí `site/config.js`.
2. Reemplazá `wss://REEMPLAZAR-POR-TU-SERVICIO.onrender.com` por la dirección de Render, cambiando `https://` por `wss://`.

   Ejemplo: si Render te dio `https://defensores-del-nucleo-backend.onrender.com`, escribí:

   ```js
   window.GAME_CONFIG = {
     websocketUrl: "wss://defensores-del-nucleo-backend.onrender.com"
   };
   ```

3. Guardá el cambio con **Commit changes**.

## Paso 4 — Publicar el sitio en Netlify

1. Entrá a <https://app.netlify.com/>.
2. Elegí **Add new project → Import an existing project**.
3. Seleccioná GitHub y autorizá el repositorio.
4. Netlify leerá `netlify.toml`. La carpeta de publicación es `site`; no hace falta comando de build.
5. Elegí **Deploy**.
6. Netlify te dará una dirección pública `https://...netlify.app`.
7. Abrí esa dirección: es la que vas a compartir con los alumnos.

Cada cambio que subas a GitHub en la rama conectada puede disparar un nuevo deploy de Netlify y Render.

## Paso 5 — Cómo usarlo en clase

1. Antes de la clase, abrí la dirección del backend de Render terminada en `/health`. Si el plan gratuito estaba dormido, puede tardar un rato en despertar.
2. Abrí la web de Netlify desde la computadora del docente.
3. En **Panel del docente**, ingresá la clave `HOST_PIN` que configuraste en Render.
4. Pulsá **Crear sala** y compartí el código que aparece.
5. Los alumnos abren la misma dirección de Netlify desde sus dispositivos, escriben un apodo y el código de sala.
6. Cuando estén todos conectados, el docente pulsa **Comenzar misión**.
7. El docente puede pausar, continuar o reiniciar la partida.

## Controles del juego

- PC: `W`, `A`, `S`, `D` o flechas para moverse; mouse o espacio para disparar.
- Celular/tablet: controles táctiles en pantalla.
- Todos defienden el mismo núcleo y comparten los puntos.

## Modo demostración

El botón **Iniciar demo** funciona sin crear una sala y sin conectar al backend. Sirve para mostrar el juego en una sola computadora si Internet falla.

## Prueba previa obligatoria

Antes de usarlo con toda la clase, probá con la computadora del docente y dos celulares conectados desde redes distintas (por ejemplo, Wi-Fi y datos móviles): crear sala, ingresar, iniciar, moverse, disparar, pausar y reiniciar.

## Límites y notas importantes

- Esta versión admite hasta 24 jugadores conectados a una sala.
- El servidor conserva una única sala activa en memoria. Si Render reinicia o despliega una actualización, la partida en curso se pierde y hay que crear otra.
- En el plan gratuito de Render, los servicios se suspenden tras 15 minutos sin tráfico entrante; el cliente envía una señal de mantenimiento cada 20 segundos mientras está conectado. Antes de clase, abrí `/health` para despertar el servidor.
- Una instancia gratuita puede tener un arranque inicial lento. No abras la sala por primera vez en el momento exacto de empezar la clase.
- La conexión del juego usa WebSocket seguro (`wss://`).
- No solicita correo, cuentas, contraseñas personales ni datos sensibles de los alumnos. Usá apodos.
- La clave docente debe mantenerse privada. No la incluyas en `config.js` ni en el repositorio.
- Los planes, cuotas y límites de los proveedores pueden cambiar. Revisá sus paneles antes de un uso importante.
