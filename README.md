# Geoportal Ecuador · Territorio y Red Vial Estatal

Este geoportal sigue la ruta del curso **Geoportales con IA**: QGIS → PostGIS/Supabase → Leaflet → Ellipsis Drive → Vercel.

**Capas:** provincias, cantones y parroquias (CONALI/CNE 2022) y estado de la red vial estatal (MTOP 2019).

---

## ✅ Checklist de la evaluación final
El profesor pide una URL pública que se abra en cualquier navegador **sin iniciar sesión** y que tenga:

| Requisito | Dónde está en el geoportal | Cómo comprobarlo |
|---|---|---|
| Mapa con **tus capas de Supabase** | Provincias, cantones, parroquias y red vial se leen de PostGIS con `rpc/capa_geojson`. | La etiqueta junto al título ya no dice «modo demo». |
| **Formulario de recolección** | Pestaña **Aportar**: es público, toma el GPS o un clic en el mapa y guarda en PostGIS. | Envía un punto desde el celular **sin iniciar sesión** y revisa la tabla `aportes` en Supabase o en QGIS. |
| **Capa ráster de Ellipsis Drive** | Sección **Ráster · Ellipsis Drive** del panel, con su marco 🛰 en el mapa. | Abre la URL en una ventana de incógnito y comprueba que la imagen carga. |
| **Dashboard** | Panel derecho: indicadores, dona por estado, rodadura, aportes por categoría y ranking. Responde a los filtros. | Elige una provincia y mira cómo cambian los indicadores. |
| Abre sin login | El login es **opcional** y solo sirve para administrar (estadísticas diarias y borrar aportes). | Abre la URL en incógnito. |

Además incluye un contador de visitas, un QR para el celular, exportación de láminas a PDF o PNG y filtros encadenados.

---

## 1. Probar en local (modo demo)
Si `js/config.js` no tiene `SUPABASE_URL`, el visor lee `data/*.geojson`.

```powershell
python -m http.server 8080 --bind 127.0.0.1
```
Abre http://127.0.0.1:8080. El usuario demo es `admin` con la contraseña `Geoportal2026!` (solo funciona en modo demo).

## 2. Supabase (las capas en PostGIS)
1. Crea el proyecto en supabase.com.
2. Activa la extensión **postgis** en Database › Extensions.
3. Carga las capas con **una** de estas dos opciones:
   - **QGIS, como en clase.** Conecta QGIS a Supabase y usa *Administrador de BBDD › Importar capa* con EPSG:4326 y nombres de campo en minúscula. Destinos:
     - provincias → `provincia`
     - cantones → `canton`
     - parroquias → `parroquia`
     - red vial MTOP → `red_vial_estatal`

     Después ejecuta en el SQL Editor, en este orden: `sql/01_tablas.sql`, `sql/02_vistas_funciones.sql` y `sql/03_seguridad_rls.sql`.
   - **Script automático.** Crea `geoportal/.env.local` con `DATABASE_URL=...`, la cadena *Session pooler* de Supabase › Connect. Ese archivo **no** se sube a GitHub. Luego ejecuta:
     ```powershell
     pip install "psycopg[binary]" pyshp shapely pyproj
     python tools/cargar_supabase.py
     ```
     El script carga las 4 capas y ejecuta los 3 SQL.
4. En **Project Settings › API Keys** copia la URL del proyecto y la clave **publicable** (`sb_publishable_…`). Pégalas en `js/config.js`, en `SUPABASE_URL` y `SUPABASE_KEY`.
5. **Login de administrador (opcional):**
   - En Authentication › Users › Add user crea el correo `tuusuario@geoportal.local`, ponle contraseña y marca *Auto Confirm*.
   - Ejecuta el `insert` de perfiles que está al final de `03_seguridad_rls.sql`.
   - Desactiva el registro público (*Allow new users to sign up*).

> **Seguridad:** en el navegador solo va la clave publicable. La clave `sb_secret_…`, la `service_role` y la contraseña de la base **nunca** van en el código ni en GitHub.
>
> El público solo puede **leer** las capas y **registrar aportes** mediante la función `registrar_aporte`, que valida la ubicación dentro del Ecuador y limita a 20 envíos por minuto. No puede editar ni borrar nada.

## 3. Ellipsis Drive (capa ráster)
1. En app.ellipsis-drive.com crea la capa con *New › Raster* y sube tu GeoTIFF (ortofoto, DEM, imagen satelital).
2. Espera a que termine de procesarse.
3. Ve a **Share** y pon *Sharing status* en **Public**, con acceso **View**.
4. En la capa abre **Integrate**. En la fila **WMS** pulsa *Quick token* y copia el enlace (contiene `request=getCapabilities`).
5. En `js/config.js` agrégalo así:
   ```js
   ELLIPSIS: [ { nombre: "Ortofoto 2025", wms: "https://api.ellipsis-drive.com/v3/ogc/wms/<pathId>?request=getCapabilities" } ],
   ```
   Como la capa es pública, **borra el `&token=…`**: todo lo que está en `config.js` es visible para cualquiera. Si un token se compartió por chat, revócalo en Ellipsis, como recomendó el profesor.
6. El visor lee el servicio y agrega **cada fecha** (timestamp) como capa, con interruptor, opacidad y un botón «Ir a la capa». En el mapa aparece un marco 🛰 para encontrarla desde cualquier escala.

## 4. Publicar en Vercel (sin instalar nada)
1. En **github.com** crea un repositorio público, por ejemplo `geoportal-ecuador`, con *New repository*.
2. Entra a *Add file › Upload files* y arrastra **todo el contenido** de la carpeta `geoportal`: `index.html`, `css`, `js`, `data`, `sql`, `tools`, `vercel.json`, `README.md` y `.gitignore`.
   - **No** subas `.env.local`.
   - Pulsa *Commit changes*.
3. En **vercel.com** elige *Add New › Project*, importa el repositorio y pulsa **Deploy**. No hace falta build porque el sitio es estático.
4. Vercel te da la URL, del tipo `https://geoportal-ecuador.vercel.app`. **Esa es la URL que se entrega.**
5. Cada vez que cambies un archivo en GitHub, Vercel vuelve a publicar solo.

## 5. Antes de entregar
- [ ] Abre la URL en una **ventana de incógnito** y también en el celular con datos móviles, no con el wifi de casa.
- [ ] El subtítulo **no** dice «modo demo» y las capas cargan desde Supabase.
- [ ] Envía un aporte de prueba sin iniciar sesión y comprueba que aparece en Supabase (Table Editor › aportes).
- [ ] La capa de Ellipsis Drive se ve. Si no, revisa que siga en *Public*.
- [ ] El dashboard cambia al elegir una provincia.
- [ ] En el plan gratuito, Supabase **pausa** el proyecto tras 7 días sin actividad. Ábrelo el día de la entrega y, si aparece pausado, pulsa *Restore* en el panel de Supabase.

## Regenerar los GeoJSON desde los shapefiles
```powershell
pip install pyshp shapely pyproj
python tools/preparar_capas.py
```

## Estructura
```
index.html  css/styles.css  js/config.js  js/app.js  vercel.json
data/   provincias, cantones, parroquias, red_vial, aportes (.geojson)
sql/    01_tablas · 02_vistas_funciones · 03_seguridad_rls
tools/  preparar_capas.py · cargar_supabase.py
```
