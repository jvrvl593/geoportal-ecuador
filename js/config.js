/* =====================================================================
   CONFIGURACIÓN DEL GEOPORTAL
   - SUPABASE_URL vacío  => MODO DEMO: lee data/*.geojson, visitas y login locales.
   - SUPABASE_KEY = clave PUBLICABLE (sb_publishable_... o anon). Es segura en el
     navegador SOLO porque las tablas tienen RLS (sql/03_seguridad_rls.sql).
     NUNCA pongas aquí la clave sb_secret_..., service_role ni la contraseña de la base.
   ===================================================================== */
window.GEOPORTAL_CONFIG = {
  titulo: "Geoportal Ecuador",
  subtitulo: "Territorio y Red Vial Estatal",
  institucion: "Proyecto integrador · Curso Geoportales con IA",
  autor: "Javier Revelo",

  SUPABASE_URL: "https://jcxzvscadmfvbttbdqpw.supabase.co",
  SUPABASE_KEY: "sb_publishable_uMUGdArTtJfgwaPelKn_0g_d6SOvL7L",   // clave PUBLICABLE (segura en el navegador con RLS)

  // Los usuarios escriben solo su nombre de usuario; se completa con este dominio
  // para Supabase Auth (crea los usuarios como usuario@geoportal.local).
  DOMINIO_USUARIOS: "@geoportal.local",

  // SOLO MODO DEMO: usuario local para probar el login sin Supabase.
  // La contraseña se guarda como hash SHA-256 (usuario: admin · contraseña: Geoportal2026!).
  // Un login en el navegador NO protege nada: en producción usa Supabase Auth.
  DEMO_USUARIOS: [
    { usuario: "admin", nombre: "Administrador demo", rol: "admin",
      sha256: "14e628d3e132b0ce2c16b6aca45f74279742a9283f0fcaceb20cdaac914411d3" }
  ],

  // ---------- Capa ráster de Ellipsis Drive (requisito de la evaluación) ----------
  // 1. En Ellipsis Drive sube tu ráster (ortofoto, DEM…), y en Share pon la capa en PUBLIC / VIEW.
  // 2. En la capa: menú Integrate > WMS > copia el enlace (termina en request=getCapabilities…).
  // 3. Pégalo aquí. Si la capa es pública puedes BORRAR el parámetro token=… del enlace:
  //    todo lo que esté en este archivo lo puede ver cualquier visitante.
  // El visor lee el GetCapabilities y agrega cada fecha (timestamp) como una capa con su opacidad.
  ELLIPSIS: [
    { nombre: "Cobertura y uso de la tierra 2024 (MapBiomas)", wms: "https://api.ellipsis-drive.com/v3/ogc/wms/fc9b0363-5499-4966-9b19-7ff651486b47?request=getCapabilities" },
    // { nombre: "Ortofoto 2025", wms: "https://api.ellipsis-drive.com/v3/ogc/wms/<pathId>?request=getCapabilities" }
    // Si el navegador no puede leer el GetCapabilities, indica la capa a mano (nombre <Name> y extensión):
    // { nombre: "Ortofoto 2025", wms: "https://api.ellipsis-drive.com/v3/ogc/wms/<pathId>",
    //   capas: ["<timestampId>_<styleId>"], bbox: [[latSur, lonOeste], [latNorte, lonEste]] }
  ],
  // Alternativa: una URL XYZ ({z}/{x}/{y}) de Ellipsis u otro servicio
  RASTER_XYZ_URL: "",
  RASTER_NOMBRE: "Ráster (Ellipsis Drive)",

  // Fuentes que aparecen en el mapa y en los documentos exportados
  fuentes: "Límites: CONALI / CNE 2022 · Red vial estatal: MTOP 2019 · Eventos adversos: SNGR 2026 · Siniestros: ANT 2026 · Cobertura: MapBiomas · Salud: MSP, BUPA · Turismo: MINTUR · SNAP: MAATE · Amenazas: IG-EPN, IIGE, GEM · Mapa base: Esri, OpenStreetMap",

  centro: [-1.45, -78.4],
  zoom: 7
};
