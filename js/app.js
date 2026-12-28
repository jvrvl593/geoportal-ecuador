(function () {
  "use strict";

  /* =====================================================================
     0. CONFIGURACIÓN Y UTILIDADES
     ===================================================================== */
  var cfg = window.GEOPORTAL_CONFIG || {};
  var VIVO = !!(cfg.SUPABASE_URL && cfg.SUPABASE_KEY);       // false = modo demo
  var URL_SB = (cfg.SUPABASE_URL || "").replace(/\/$/, "");
  var $ = function (id) { return document.getElementById(id); };
  var $$ = function (sel, raiz) { return Array.prototype.slice.call((raiz || document).querySelectorAll(sel)); };
  var fmt0 = new Intl.NumberFormat("es-EC", { maximumFractionDigits: 0 });
  var fmt1 = new Intl.NumberFormat("es-EC", { maximumFractionDigits: 1 });
  var fmt2 = new Intl.NumberFormat("es-EC", { maximumFractionDigits: 2 });
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function css(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
  var esMovil = function () { return window.matchMedia("(max-width: 860px)").matches; };

  document.title = cfg.titulo || document.title;
  $("titulo").textContent = cfg.titulo || "Geoportal";
  $("subtitulo").textContent = (cfg.subtitulo || "") + (VIVO ? "" : " · modo demo");

  function fallo(titulo, texto) {
    $("tarjeta-estado").classList.add("error");
    $("estado-titulo").textContent = titulo;
    $("estado-texto").textContent = texto;
    $("capa-estado").classList.remove("oculto");
  }
  if (typeof L === "undefined") { fallo("No se pudo cargar Leaflet", "El visor necesita internet para cargar la librería de mapas."); return; }

  var ESTADOS = [
    { k: "muy_bueno", et: "Muy Bueno", color: css("--e-muybueno") },
    { k: "bueno", et: "Bueno", color: css("--e-bueno") },
    { k: "regular", et: "Regular", color: css("--e-regular") },
    { k: "malo", et: "Malo", color: css("--e-malo") }
  ];
  var COLOR_ESTADO = {}; ESTADOS.forEach(function (e) { COLOR_ESTADO[e.et] = e.color; });
  var RAMPA = ["#0f4a96", "#1b64be", "#338ced", "#6aabf1", "#b6d5f8"];   // secuencial azul (oscuro → claro = más)
  var NIVELES = ["Ecuador", "Provincia", "Cantón", "Parroquia"];

  /* =====================================================================
     1. SESIÓN Y API DE SUPABASE (REST, sin librerías)
     ===================================================================== */
  var sesion = null;
  try { sesion = JSON.parse(sessionStorage.getItem("gp_sesion")); } catch (e) { sesion = null; }
  if (sesion && sesion.exp && sesion.exp < Date.now() && !sesion.refresh) sesion = null;

  function cabeceras(json) {
    var h = { apikey: cfg.SUPABASE_KEY, Authorization: "Bearer " + (sesion && sesion.token ? sesion.token : cfg.SUPABASE_KEY) };
    if (json) h["Content-Type"] = "application/json";
    return h;
  }
  function leerRespuesta(r) {
    return r.text().then(function (t) {
      var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { j = t; }
      if (!r.ok) throw new Error((j && (j.message || j.error_description || j.msg)) || ("HTTP " + r.status));
      return j;
    });
  }
  function rpc(fn, params) {
    return fetch(URL_SB + "/rest/v1/rpc/" + fn, { method: "POST", headers: cabeceras(true), body: JSON.stringify(params || {}) })
      .then(leerRespuesta);
  }

  /* =====================================================================
     2. MAPA, MAPAS BASE Y PANELES (panes = orden de dibujo)
     ===================================================================== */
  var map = L.map("map", { zoomControl: false, minZoom: 4, maxZoom: 18, zoomSnap: 0.25, attributionControl: true })
    .setView(cfg.centro || [-1.45, -78.4], cfg.zoom || 7);
  L.control.zoom({ position: "topright" }).addTo(map);
  L.control.scale({ imperial: false, position: "bottomright" }).addTo(map);
  map.attributionControl.setPrefix((cfg.autor ? "Realizado por " + esc(cfg.autor) + " · " : "") + '<a href="https://leafletjs.com">Leaflet</a>');

  [["parr", 405], ["mascara", 410], ["raster", 412], ["cant", 415], ["prov", 420], ["vias", 430], ["sini", 433], ["even", 436], ["aportes", 440], ["etq", 450]]
    .forEach(function (p) { map.createPane(p[0]).style.zIndex = p[1]; });
  map.getPane("etq").style.pointerEvents = "none";
  map.getPane("mascara").style.pointerEvents = "none";
  // Hay un lienzo (canvas) por panel y el navegador solo entrega el ratón al de más arriba.
  // Este repartidor busca, de arriba hacia abajo, qué lienzo tiene un elemento bajo el cursor.
  (function () {
    var P = L.Canvas.prototype, clic = P._onClick, mover = P._onMouseMove, ultimoMov = 0;
    function lienzosOrdenados(m) {
      var r = [];
      m.eachLayer(function (l) { if (l instanceof L.Canvas && l._ctx) r.push(l); });
      return r.sort(function (a, b) { return (+b._container.parentNode.style.zIndex || 400) - (+a._container.parentNode.style.zIndex || 400); });
    }
    function toca(r, pt) {
      for (var o = r._drawFirst; o; o = o.next) if (o.layer.options.interactive && o.layer._containsPoint(pt)) return true;
      return false;
    }
    function destino(yo, e, lista) {
      var pt = yo._map.mouseEventToLayerPoint(e);
      return lista.filter(function (r) { return toca(r, pt); })[0] || null;
    }
    P._onClick = function (e) {
      if (!this._map) return;
      return clic.call(destino(this, e, lienzosOrdenados(this._map)) || this, e);
    };
    P._onMouseMove = function (e) {
      if (!this._map || this._map.dragging.moving() || this._map._animatingZoom) return;
      var t = Date.now(); if (t - ultimoMov < 40) return; ultimoMov = t;
      var lista = lienzosOrdenados(this._map), d = destino(this, e, lista);
      lista.forEach(function (r) { if (r !== d) r._handleMouseOut(e); });
      if (d) mover.call(d, e);
      this._container.style.cursor = d && d !== lienzo.parr ? "pointer" : "";
    };
  })();
  var lienzo = {};
  ["parr", "mascara", "cant", "prov", "vias", "sini", "even", "aportes"].forEach(function (p) { lienzo[p] = L.canvas({ pane: p, padding: 0.3 }); });

  var BASES = [
    { id: "oscuro", nombre: "Oscuro", url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", attr: "Tiles &copy; Esri", nativo: 16 },
    { id: "claro", nombre: "Claro", url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", attr: "Tiles &copy; Esri", nativo: 16 },
    { id: "satelite", nombre: "Satélite", url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", attr: "Esri, Maxar, Earthstar Geographics" },
    { id: "topo", nombre: "Calles", url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", attr: "&copy; OpenStreetMap" }
  ];
  var capaBase = null, baseActual = "oscuro";
  function ponerBase(id) {
    var b = BASES.filter(function (x) { return x.id === id; })[0] || BASES[0];
    if (capaBase) map.removeLayer(capaBase);
    capaBase = L.tileLayer(b.url, { attribution: b.attr, maxZoom: 19, maxNativeZoom: b.nativo || 19, crossOrigin: "anonymous" }).addTo(map);
    baseActual = b.id;
    $$(".base").forEach(function (el) { el.classList.toggle("activo", el.dataset.id === b.id); });
    document.body.dataset.base = b.id;
    guardarHash();
  }
  BASES.forEach(function (b) {
    var btn = document.createElement("button");
    btn.className = "base"; btn.dataset.id = b.id; btn.type = "button";
    var mini = b.url.replace("{z}", "6").replace("{x}", "18").replace("{y}", "32");
    btn.innerHTML = '<img alt="" loading="lazy" src="' + mini + '"><span>' + esc(b.nombre) + "</span>";
    btn.addEventListener("click", function () { ponerBase(b.id); });
    $("bases").appendChild(btn);
  });

  map.on("mousemove", function (e) {
    $("coords").textContent = "Lat " + e.latlng.lat.toFixed(5) + " · Lon " + e.latlng.lng.toFixed(5) + " · WGS84";
  });

  /* =====================================================================
     3. ESTADO DE LA APLICACIÓN (filtros) + URL compartible
     ===================================================================== */
  var sel = { p: "", c: "", q: "" };               // códigos DPA: provincia (2), cantón (4), parroquia (6)
  var estadosOn = { "Muy Bueno": true, "Bueno": true, "Regular": true, "Malo": true };
  var jerarquia = "";
  var tema = "densidad";
  // Riesgos 2026: etapas de alerta (SNGR) y filtros de siniestros (ANT)
  var FASES = [
    { k: "Amarilla", et: "Alerta amarilla", fecha: "18 may 2026", res: "SNGR-117-2026", alcance: "17 provincias · 143 cantones", color: "#f5c400" },
    { k: "Naranja", et: "Alerta naranja", fecha: "20 jul 2026", res: "SNGR-193-2026", alcance: "17 provincias · 143 cantones · 491 parroquias bajo 1.500 m", color: "#f08c00" },
    { k: "Roja", et: "Alerta roja nacional", fecha: "29 ago 2026", res: "SNGR-238-2026", alcance: "Todo el país, según el informe técnico ERFEN", color: "#e03131" },
    { k: "Emergencia", et: "Declaratoria de emergencia", fecha: "13 dic 2026", res: "SNGR-447-2026", alcance: "Emergencia nacional por 90 días · 24 provincias", color: "#b04ae0" }
  ];
  var COLOR_FASE = {}; FASES.forEach(function (f) { COLOR_FASE[f.k] = f.color; });
  var MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  var COLOR_SINI = "#29c5f6";

  // Iconografía: glifos de línea en una caja de 24×24. El mismo trazo se usa en el mapa
  // (dibujado en canvas, así sale también en el PDF) y en las leyendas (SVG).
  var GLIFOS = {
    inundacion: { et: "Inundación", d: "M3 9c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 14c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 19c2-2 4-2 6 0s4 2 6 0 4-2 6 0" },
    deslizamiento: { et: "Deslizamiento / colapso", d: "M2 20h20M2 20L10 6l4 5M14 14a2 2 0 1 0 4 0a2 2 0 1 0-4 0M17 18.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0" },
    lluvia: { et: "Lluvias intensas", d: "M7 14a4 4 0 0 1 0-8 5 5 0 0 1 9.5 1.5A3.5 3.5 0 0 1 17 14H7zM8 17l-1 3M12 17l-1 3M16 17l-1 3" },
    granizo: { et: "Granizada", d: "M7 13a4 4 0 0 1 0-8 5 5 0 0 1 9.5 1.5A3.5 3.5 0 0 1 17 13H7zM8 17v.5M12 16v.5M16 17v.5M10 20v.5M14 20v.5" },
    erosion: { et: "Erosión hídrica", d: "M12 3c3 4 5 6.5 5 9a5 5 0 0 1-10 0c0-2.5 2-5 5-9zM3 21h6l2-2 2 2h8" },
    humedad: { et: "Exceso de humedad", d: "M12 3c3.5 4.5 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 2.5-6.5 6-11zM9.5 15a2.5 2.5 0 0 0 2.5 2.5" },
    vendaval: { et: "Vendaval / torbellino", d: "M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8" },
    aluvion: { et: "Aluvión (flujos)", d: "M2 7c3 0 4 3 7 3s4-3 7-3 4 2 6 2M2 13c3 0 4 3 7 3s4-3 7-3 4 2 6 2M6 20a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M14 20a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0" },
    hundimiento: { et: "Hundimiento", d: "M2 8h7l3 5 3-5h7M12 13v8M9 18l3 3 3-3" },
    tormenta: { et: "Tormenta eléctrica", d: "M13 2L5 14h6l-1 8 9-12h-6l1-8z" },
    otro: { et: "Otro evento", d: "M12 3L2 20h20L12 3zM12 9v5M12 17v.5" },
    auto: { et: "Siniestro de tránsito", d: "M5 16v-5l2-5h10l2 5v5M3 16h18M5 11h14M6 19a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M15 19a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0" }
  };
  // Íconos de las tarjetas de indicadores (mismo estilo de línea)
  var ICONOS_KPI = {
    area: "M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3V6zM9 3v15M15 6v15",
    parr: "M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
    cant: "M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z",
    km: "M8 3L4 21M16 3l4 18M12 4v3M12 10.5v3M12 17v3",
    dens: "M4 18a8 8 0 1 1 16 0M12 18l4-6M8 14h.5M12 10v.5M16 14h.5",
    buen: "M12 2l8 3.5v6c0 5-3.4 8.7-8 10.5-4.6-1.8-8-5.5-8-10.5v-6L12 2zM8.5 12l2.5 2.5 4.5-5",
    malo: "M12 3l8 17H4L12 3zM9 14h6M7.5 18h9M12 7v3",
    apo: "M4 5h16v11H9l-5 4V5zM8 9h8M8 12.5h5",
    ev: GLIFOS.otro.d,
    pers: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14a6 6 0 0 1 3.5 6",
    viv: "M3 11l9-7 9 7M5 9.5V20h14V9.5M10 20v-6h4v6",
    sin: GLIFOS.auto.d,
    fall: "M12 3v18M7 8h10",
    les: "M9 3h6v6h6v6h-6v6H9v-6H3V9h6V3z"
  };
  function icoKpi(k) {
    return ICONOS_KPI[k] ? '<i class="kpi-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + ICONOS_KPI[k] +
      '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></i>' : "";
  }
  var path2D = {};
  function glifoDe(evento) {
    var t = String(evento || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (/inund/.test(t)) return "inundacion";
    if (/desliz|colapso|caida|reptac|derrumb/.test(t)) return "deslizamiento";
    if (/graniz/.test(t)) return "granizo";
    if (/lluvia/.test(t)) return "lluvia";
    if (/erosi/.test(t)) return "erosion";
    if (/humedad/.test(t)) return "humedad";
    if (/vendav|torbell|viento/.test(t)) return "vendaval";
    if (/aluvi|flujo/.test(t)) return "aluvion";
    if (/hundim|socav/.test(t)) return "hundimiento";
    if (/torment|electr/.test(t)) return "tormenta";
    return "otro";
  }
  function svgGlifo(k, color, tam) {
    return '<svg class="glifo" viewBox="0 0 24 24" width="' + (tam || 16) + '" height="' + (tam || 16) + '" aria-hidden="true"><path d="' + GLIFOS[k].d +
      '" fill="none" stroke="' + (color || "currentColor") + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  // Marcador circular con ícono, dibujado en el canvas (rápido y exportable)
  var IconoCanvas = L.CircleMarker.extend({
    _updatePath: function () {
      var r = this._renderer, ctx = r._ctx;
      if (!r._drawing || this._empty()) return;
      var p = this._point, s = this._radius, o = this.options;
      ctx.beginPath(); ctx.arc(p.x, p.y, s, 0, Math.PI * 2);
      ctx.globalAlpha = 1; ctx.fillStyle = o.fillColor; ctx.fill();
      ctx.lineWidth = 1.4; ctx.strokeStyle = o.color; ctx.stroke();
      var g = path2D[o.glifo] || (path2D[o.glifo] = new Path2D(GLIFOS[o.glifo].d)), k = s * 1.25 / 24;
      ctx.save(); ctx.translate(p.x - 12 * k, p.y - 12 * k); ctx.scale(k, k);
      ctx.lineWidth = 2.4; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = o.tinta; ctx.stroke(g);
      ctx.restore();
    }
  });
  var fasesOn = { Amarilla: true, Naranja: true, Roja: true, Emergencia: true };
  var mesSin = 0, gravedad = "";

  var rasterOff = false;
  var tematicas = null, temInicial = [];           // capas temáticas (js/tematicas.js), se guardan en #k=

  function codSel() { return sel.q || sel.c || sel.p || ""; }
  function nivel() { return sel.q ? 3 : sel.c ? 2 : sel.p ? 1 : 0; }
  function enSel(cod) { var s = codSel(); return !s || (cod || "").indexOf(s) === 0; }

  function leerHash() {
    var h = new URLSearchParams(location.hash.replace(/^#/, ""));
    sel.p = h.get("p") || ""; sel.c = h.get("c") || ""; sel.q = h.get("q") || "";
    if (h.get("e")) {
      var off = h.get("e").split(",");
      Object.keys(estadosOn).forEach(function (k) { estadosOn[k] = off.indexOf(k) < 0; });
    }
    jerarquia = h.get("j") || "";
    tema = h.has("t") ? h.get("t") : "densidad";
    if (h.get("f")) { var foff = h.get("f").split(","); Object.keys(fasesOn).forEach(function (k) { fasesOn[k] = foff.indexOf(k) < 0; }); }
    mesSin = Math.min(12, Math.max(0, +h.get("m") || 0));
    gravedad = /^(fatal|heridos)$/.test(h.get("g") || "") ? h.get("g") : "";
    (h.get("o") || "").split(",").filter(Boolean).forEach(function (k) {
      if (k === "raster") rasterOff = true;
      $$('input[data-capa="' + k.replace(/[^a-z_]/g, "") + '"]').forEach(function (c) { c.checked = false; });
    });
    temInicial = (h.get("k") || "").split(",").filter(Boolean);
    return h.get("b") || "oscuro";
  }
  function guardarHash() {
    var h = new URLSearchParams();
    if (sel.p) h.set("p", sel.p); if (sel.c) h.set("c", sel.c); if (sel.q) h.set("q", sel.q);
    var off = Object.keys(estadosOn).filter(function (k) { return !estadosOn[k]; });
    if (off.length) h.set("e", off.join(","));
    if (jerarquia) h.set("j", jerarquia);
    if (tema !== "densidad") h.set("t", tema);
    if (baseActual !== "oscuro") h.set("b", baseActual);
    var foff = Object.keys(fasesOn).filter(function (k) { return !fasesOn[k]; });
    if (foff.length) h.set("f", foff.join(","));
    if (mesSin) h.set("m", mesSin);
    if (gravedad) h.set("g", gravedad);
    if (tematicas && tematicas.activas().length) h.set("k", tematicas.activas().join(","));
    else if (!tematicas && temInicial.length) h.set("k", temInicial.join(","));
    var apag = $$(".capas input[data-capa]").filter(function (c) { return c.closest("#tab-explorar") && !c.checked; }).map(function (c) { return c.dataset.capa; });
    if (rasterOff) apag.push("raster");
    if (apag.length) h.set("o", apag.join(","));
    var s = h.toString();
    history.replaceState(null, "", location.pathname + location.search.replace(/[?&]ref=qr/, "") + (s ? "#" + s : ""));
  }
  function urlCompartir() {
    return location.origin + location.pathname + "?ref=qr" + location.hash;
  }

  /* =====================================================================
     4. CARGA DE DATOS
     ===================================================================== */
  var datos = {}, idx = { prov: {}, cant: {}, parr: {} }, agg = {}, nacional = null;
  var CAPAS = ["provincias", "cantones", "parroquias", "red_vial", "aportes"];

  function aportesLocales() { try { return JSON.parse(localStorage.getItem("gp_aportes_demo")) || []; } catch (e) { return []; } }

  function cargarCapa(nombre) {
    if (VIVO) return rpc("capa_geojson", { p_capa: nombre });
    return archivoCapa(nombre);
  }
  // Capa temática: desde PostGIS y, si Supabase no responde, desde la copia publicada en data/
  function cargarTematica(nombre) {
    return cargarCapa(nombre).then(function (fc) {
      if (!fc || !fc.features) throw new Error("respuesta vacía");
      return fc;
    }).catch(function (e) {
      if (!VIVO) throw e;
      console.warn("Supabase no entregó " + nombre + " (" + e.message + "); se usa la copia local.");
      return archivoCapa(nombre);
    });
  }
  function archivoCapa(nombre) {
    return fetch("data/" + nombre + ".geojson").then(function (r) {
      if (!r.ok) throw new Error("No se encontró data/" + nombre + ".geojson");
      return r.json();
    });
  }

  function cargar() {
    var hechas = 0;
    return Promise.all(CAPAS.map(function (n) {
      return cargarCapa(n).then(function (fc) {
        datos[n] = fc;
        hechas++;
        $("estado-texto").textContent = (VIVO ? "PostGIS · " : "Modo demo · ") + "capas cargadas: " + hechas + " de " + CAPAS.length;
      });
    })).then(function () {
      if (!VIVO) datos.aportes.features = aportesLocales().concat(datos.aportes.features);
      indexar();
    });
  }

  function bboxDe(geom) {
    var b = [180, 90, -180, -90];
    (function rec(c) {
      if (typeof c[0] === "number") { if (c[0] < b[0]) b[0] = c[0]; if (c[1] < b[1]) b[1] = c[1]; if (c[0] > b[2]) b[2] = c[0]; if (c[1] > b[3]) b[3] = c[1]; }
      else c.forEach(rec);
    })(geom.coordinates);
    return b;
  }
  function vacio() { return { area: 0, n: 0, cab: 0, cant: {}, vias: { muy_bueno: 0, bueno: 0, regular: 0, malo: 0 } }; }

  function indexar() {
    datos.provincias.features.forEach(function (f) { idx.prov[f.properties.cod] = f; });
    datos.cantones.features.forEach(function (f) { idx.cant[f.properties.cod] = f; });
    datos.parroquias.features.forEach(function (f) {
      var p = f.properties;
      idx.parr[p.cod] = f;
      f.bbox = bboxDe(f.geometry);
      var v = p.vias_km || {};
      p.km = (v.muy_bueno || 0) + (v.bueno || 0) + (v.regular || 0) + (v.malo || 0);
      p.densidad = p.area_km2 ? p.km / p.area_km2 * 100 : 0;
      p.buen = p.km ? ((v.muy_bueno || 0) + (v.bueno || 0)) / p.km * 100 : null;
      // agregados para "" (país), provincia (2), cantón (4) y parroquia (6)
      ["", p.cod.slice(0, 2), p.cod.slice(0, 4), p.cod].forEach(function (k) {
        var a = agg[k] || (agg[k] = vacio());
        a.area += p.area_km2 || 0; a.n++;
        if (/cabecera/i.test(p.tipo)) a.cab++;
        a.cant[p.cod.slice(0, 4)] = 1;
        ESTADOS.forEach(function (e) { a.vias[e.k] += v[e.k] || 0; });
      });
    });
    Object.keys(agg).forEach(function (k) {
      var a = agg[k];
      a.km = ESTADOS.reduce(function (s, e) { return s + a.vias[e.k]; }, 0);
      a.densidad = a.area ? a.km / a.area * 100 : 0;
      a.buen = a.km ? (a.vias.muy_bueno + a.vias.bueno) / a.km * 100 : 0;
    });
    nacional = agg[""];
    datos.aportes.features.forEach(ubicarAporte);
    calcularCortes();
  }

  // Asigna a cada aporte el código de la parroquia que lo contiene
  function ubicarAporte(f) {
    var c = f.geometry.coordinates, par = parroquiaEn(c[0], c[1]);
    f.properties._cod = par ? par.properties.cod : "";
  }

  /* ---------- Punto en polígono (para clics y aportes) ---------- */
  function puntoEnAnillo(x, y, anillo) {
    var dentro = false;
    for (var i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
      var xi = anillo[i][0], yi = anillo[i][1], xj = anillo[j][0], yj = anillo[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) dentro = !dentro;
    }
    return dentro;
  }
  function puntoEnGeom(x, y, g) {
    var polis = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    return polis.some(function (pol) { return puntoEnAnillo(x, y, pol[0]) && !pol.slice(1).some(function (h) { return puntoEnAnillo(x, y, h); }); });
  }
  function parroquiaEn(lon, lat) {
    var fs = datos.parroquias.features;
    for (var i = 0; i < fs.length; i++) {
      var b = fs[i].bbox;
      if (lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3] && puntoEnGeom(lon, lat, fs[i].geometry)) return fs[i];
    }
    return null;
  }

  /* =====================================================================
     5. SIMBOLOGÍA TEMÁTICA DE PARROQUIAS
     ===================================================================== */
  var cortes = { densidad: [], buen_estado: [0, 20, 40, 60, 80] };
  function calcularCortes() {
    var vals = datos.parroquias.features.map(function (f) { return f.properties.densidad; })
      .filter(function (v) { return v > 0; }).sort(function (a, b) { return a - b; });
    cortes.densidad = [0, 0.2, 0.4, 0.6, 0.8].map(function (q) { return vals[Math.floor(q * (vals.length - 1))] || 0; });
  }
  function claseDe(v, c) { var k = 0; for (var i = 0; i < c.length; i++) if (v >= c[i]) k = i; return k; }
  function colorTema(p) {
    if (tema === "densidad") return p.densidad > 0 ? RAMPA[claseDe(p.densidad, cortes.densidad)] : null;
    if (tema === "buen_estado") return p.buen == null ? null : RAMPA[claseDe(p.buen, cortes.buen_estado)];
    if (tema === "tipo") return /cabecera/i.test(p.tipo) ? "#338ced" : /rural/i.test(p.tipo) ? "#e76624" : "#8a8f99";
    return null;
  }
  function leyendaTema() {
    var el = $("leyenda-tema");
    if (tema === "densidad" || tema === "buen_estado") {
      var c = cortes[tema], suf = tema === "densidad" ? "" : "%";
      el.innerHTML = '<div class="rampa">' + RAMPA.map(function (r) { return '<span style="background:' + r + '"></span>'; }).join("") +
        '</div><div class="rampa-et"><span>' + fmt1.format(c[0]) + suf + "</span><span>" + fmt1.format(c[2]) + suf + "</span><span>≥ " + fmt1.format(c[4]) + suf + "</span></div>" +
        '<p class="pista">' + (tema === "densidad" ? "km de vía estatal por cada 100 km² (quintiles). Sin color: sin vía estatal."
          : "Porcentaje de km en estado muy bueno o bueno. Sin color: sin vía estatal.") + "</p>";
    } else if (tema === "tipo") {
      el.innerHTML = '<div class="ley-item"><i style="background:#338ced"></i>Cabecera cantonal</div><div class="ley-item"><i style="background:#e76624"></i>Parroquia rural</div>';
    } else el.innerHTML = "";
  }

  /* =====================================================================
     6. CAPAS VECTORIALES
     ===================================================================== */
  var capas = {}, capaMascara = null, capaEtq = L.layerGroup().addTo(map), capaSel = null;

  function estiloParr(f) {
    var p = f.properties, dentro = enSel(p.cod), col = colorTema(p);
    return {
      renderer: lienzo.parr, color: dentro ? "rgba(255,255,255,.35)" : "rgba(255,255,255,.08)",
      weight: nivel() >= 2 && dentro ? 0.9 : 0.4,
      fillColor: col || "#ffffff", fillOpacity: !dentro ? 0.03 : col ? 0.62 : 0.03
    };
  }

  function crearCapas() {
    capas.parroquias = L.geoJSON(datos.parroquias, {
      pane: "parr", style: estiloParr,
      onEachFeature: function (f, l) {
        l.on("mouseover", function (e) { mostrarHover(f.properties, e.originalEvent); });
        l.on("mousemove", function (e) { moverHover(e.originalEvent); });
        l.on("mouseout", ocultarHover);
      }
    });
    capas.cantones = L.geoJSON(datos.cantones, { pane: "cant", interactive: false, style: { renderer: lienzo.cant, color: "rgba(255,255,255,.45)", weight: 0.9, fill: false } });
    capas.provincias = L.geoJSON(datos.provincias, { pane: "prov", interactive: false, style: { renderer: lienzo.prov, color: "#ffffff", weight: 1.8, opacity: 0.8, fill: false } });
    capas.red_vial = L.layerGroup();
    capas.aportes = L.geoJSON(null, {
      pane: "aportes",
      pointToLayer: function (f, ll) {
        return L.circleMarker(ll, { renderer: lienzo.aportes, radius: 6.5, color: "#fff", weight: 2, fillColor: "#ee7fac", fillOpacity: 1 });
      },
      onEachFeature: function (f, l) {
        var p = f.properties;
        l.bindPopup('<div class="ficha"><h4>' + esc(p.categoria) + "</h4><p>" + esc(p.descripcion) + "</p>" +
          tabla([["Registrado por", p.responsable || "—"], ["Fecha", p.creado ? new Date(p.creado).toLocaleString("es-EC") : ""]]) + "</div>");
        l.on("click", L.DomEvent.stopPropagation);
      }
    });
    capas.aportes.addData(datos.aportes);
    cargarRasters();
    ["parroquias", "cantones", "provincias", "red_vial", "aportes"].forEach(function (k) {
      var chk = document.querySelector('input[data-capa="' + k + '"]');
      if (!chk || chk.checked) capas[k].addTo(map);
    });
    dibujarVias();
  }

  function tabla(pares) {
    return "<table>" + pares.filter(function (p) { return p[1] !== null && p[1] !== undefined && p[1] !== ""; })
      .map(function (p) { return "<tr><td>" + esc(p[0]) + "</td><td>" + esc(p[1]) + "</td></tr>"; }).join("") + "</table>";
  }

  function viaVisible(p) { return estadosOn[p.estado] !== false && (!jerarquia || p.jerarquia === jerarquia); }
  function viaEnSel(p) {
    var s = codSel();
    return !s || (p.parr || []).some(function (c) { return c.indexOf(s) === 0; });
  }

  // La red vial se redibuja en cada filtro: halo luminoso + línea de color por estado
  function dibujarVias() {
    capas.red_vial.clearLayers();
    var fs = datos.red_vial.features.filter(function (f) { return viaVisible(f.properties); });
    var estilo = function (halo) {
      return function (f) {
        var p = f.properties, dentro = viaEnSel(p), arterial = p.jerarquia === "Arterial";
        var col = COLOR_ESTADO[p.estado] || css("--e-sindato");
        return halo
          ? { renderer: lienzo.vias, color: col, weight: (arterial ? 9 : 6), opacity: dentro ? 0.18 : 0, lineCap: "round", interactive: false }
          : { renderer: lienzo.vias, color: col, weight: arterial ? 2.8 : 1.8, opacity: dentro ? 0.95 : 0.22, lineCap: "round" };
      };
    };
    L.geoJSON({ type: "FeatureCollection", features: fs }, { pane: "vias", style: estilo(true), interactive: false }).addTo(capas.red_vial);
    L.geoJSON({ type: "FeatureCollection", features: fs }, {
      pane: "vias", style: estilo(false),
      onEachFeature: function (f, l) {
        var p = f.properties;
        l.bindPopup('<div class="ficha"><span class="estado-tag" style="background:' + (COLOR_ESTADO[p.estado] || "#8a8f99") + '">' + esc(p.estado) + "</span>" +
          "<h4>" + esc(p.nombre) + "</h4>" + tabla([["Vía", p.codigo], ["Jerarquía", p.jerarquia], ["Provincia", p.provincia],
            ["Rodadura", p.rodadura], ["Carriles", p.carriles], ["Ancho de calzada", p.ancho_m ? p.ancho_m + " m" : ""],
            ["Longitud", fmt1.format(p.km) + " km"]]) + "</div>");
        l.on("click", L.DomEvent.stopPropagation);
        l.on("mouseover", function () { l.setStyle({ weight: (p.jerarquia === "Arterial" ? 5 : 4) }); });
        l.on("mouseout", function () { l.setStyle({ weight: p.jerarquia === "Arterial" ? 2.8 : 1.8 }); });
      }
    }).addTo(capas.red_vial);
  }

  /* ---------- Ráster de Ellipsis Drive (WMS público) ---------- */
  // Se lee el GetCapabilities del enlace copiado en Ellipsis (Integrate > WMS). Cada capa
  // publicada (una por fecha/timestamp) se agrega con su interruptor, opacidad y su extensión.
  // Leaflet pide una capa por petición GetMap (como se vio en clase: pedir varias juntas da error 400).
  function cargarRasters() {
    var cont = $("rasters"), lista = (cfg.ELLIPSIS || []).filter(function (r) { return r && r.wms; });
    if (cfg.RASTER_XYZ_URL) lista.push({ nombre: cfg.RASTER_NOMBRE || "Ráster", xyz: cfg.RASTER_XYZ_URL });
    if (!lista.length) return;
    cont.innerHTML = "";
    var primera = true;
    lista.forEach(function (r) {
      if (r.xyz) { agregarRaster(L.tileLayer(r.xyz, { pane: "raster", maxZoom: 22, crossOrigin: "anonymous", attribution: "Ellipsis Drive" }), r.nombre, r.bbox, primera); primera = false; return; }
      var u = new URL(r.wms), base = u.origin + u.pathname, token = u.searchParams.get("token");
      if (r.capas && r.capas.length) {   // sin leer GetCapabilities: nombres de capa escritos en config.js
        r.capas.forEach(function (nombreCapa, i) {
          var op = { layers: nombreCapa, format: "image/png", transparent: true, version: "1.3.0", pane: "raster", maxZoom: 22, crossOrigin: "anonymous", attribution: "Ellipsis Drive" };
          if (token) op.token = token;
          if (r.bbox) op.bounds = L.latLngBounds(r.bbox).pad(0.05);
          agregarRaster(L.tileLayer.wms(base, op), (r.nombre || "Ellipsis") + (r.capas.length > 1 ? " · " + (i + 1) : ""), r.bbox, primera);
          primera = false;
        });
        return;
      }
      var cap = base + "?service=WMS&version=1.3.0&request=GetCapabilities" + (token ? "&token=" + encodeURIComponent(token) : "");
      fetch(cap).then(function (res) { if (!res.ok) throw new Error("HTTP " + res.status); return res.text(); }).then(function (xml) {
        var doc = new DOMParser().parseFromString(xml, "text/xml");
        var capasWms = Array.prototype.filter.call(doc.getElementsByTagName("Layer"), function (l) {
          return Array.prototype.some.call(l.children, function (c) { return c.localName === "Name"; });
        }).slice(0, 8);
        if (!capasWms.length) throw new Error("el servicio no publica capas");
        capasWms.forEach(function (l) {
          var hijo = function (n) { var e = Array.prototype.filter.call(l.children, function (c) { return c.localName === n; })[0]; return e ? e.textContent.trim() : ""; };
          var bb = l.getElementsByTagName("EX_GeographicBoundingBox")[0], bbox = null;
          if (bb) {
            var v = function (n) { return parseFloat(bb.getElementsByTagName(n)[0].textContent); };
            bbox = [[v("southBoundLatitude"), v("westBoundLongitude")], [v("northBoundLatitude"), v("eastBoundLongitude")]];
          }
          var opciones = { layers: hijo("Name"), format: "image/png", transparent: true, version: "1.3.0", pane: "raster",
            maxZoom: 22, crossOrigin: "anonymous", attribution: "Ellipsis Drive" };
          if (token) opciones.token = token;
          if (bbox) opciones.bounds = L.latLngBounds(bbox).pad(0.05);   // solo pide teselas dentro del ráster
          var titulo = capasWms.length > 1 ? (r.nombre ? r.nombre + " · " : "") + (hijo("Title") || hijo("Name")) : (r.nombre || hijo("Title"));
          agregarRaster(L.tileLayer.wms(base, opciones), titulo, bbox, primera);
          primera = false;
        });
      }).catch(function (e) {
        var p = document.createElement("p"); p.className = "pista";
        p.textContent = "No se pudo leer «" + (r.nombre || "Ellipsis") + "» (" + e.message + "). Revisa que la capa sea pública y el enlace WMS.";
        cont.appendChild(p);
      });
    });
  }
  var rasterNum = 0, marcosRaster = {};
  function agregarRaster(capa, titulo, bbox, encender) {
    if (rasterOff) encender = false;
    var id = "raster" + (rasterNum++), fila = document.createElement("div");
    fila.className = "raster";
    fila.innerHTML = '<label class="capa"><input type="checkbox"' + (encender ? " checked" : "") + '><span class="sw"></span><span class="et">' + esc(titulo) + "</span></label>" +
      '<div class="fila-op"><input type="range" min="0" max="100" value="90" aria-label="Opacidad"><span class="op">90%</span>' +
      (bbox ? '<button class="enlace" type="button">Ir a la capa</button>' : "") + "</div>";
    $("rasters").appendChild(fila);
    capas[id] = capa;
    capa.setOpacity(0.9);
    var chk = fila.querySelector("input[type=checkbox]"), rango = fila.querySelector("input[type=range]");
    if (encender) capa.addTo(map);
    chk.addEventListener("change", function () {
      if (chk.checked) capa.addTo(map); else map.removeLayer(capa);
      rasterOff = !$$("#rasters input[type=checkbox]").some(function (c) { return c.checked; }); guardarHash();
    });
    rango.addEventListener("input", function () { capa.setOpacity(rango.value / 100); fila.querySelector(".op").textContent = rango.value + "%"; });
    if (bbox) {
      var b = L.latLngBounds(bbox), todoPais = b.getEast() - b.getWest() > 5;
      var ir = function () { chk.checked = true; capa.addTo(map); volar(todoPais ? null : b, 18); };
      fila.querySelector(".enlace").addEventListener("click", ir);
      if (todoPais) return;   // un ráster de todo el país no necesita marco ni etiqueta
      // Marco y etiqueta visibles a cualquier escala para que el visitante encuentre el ráster
      var clave = b.toBBoxString();
      if (marcosRaster[clave]) return;
      marcosRaster[clave] = true;
      titulo = titulo.split(" · ")[0];
      L.rectangle(b, { pane: "aportes", color: "#ee7fac", weight: 2, dashArray: "5 5", fill: false, interactive: false }).addTo(map);
      L.marker(b.getCenter(), { pane: "aportes", icon: L.divIcon({ className: "pin-raster", html: "<span>🛰 " + esc(titulo) + "</span>", iconSize: null }) })
        .on("click", ir).addTo(map);
    }
  }

  /* ---------- Máscara "foco": oscurece todo lo que está fuera de la selección ---------- */
  function featureSel() {
    return sel.q ? idx.parr[sel.q] : sel.c ? idx.cant[sel.c] : sel.p ? idx.prov[sel.p] : null;
  }
  function dibujarMascara() {
    if (capaMascara) { map.removeLayer(capaMascara); capaMascara = null; }
    if (capaSel) { map.removeLayer(capaSel); capaSel = null; }
    var f = featureSel();
    if (!f) return;
    var g = f.geometry, polis = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    var anillos = [[[90, -360], [90, 360], [-90, 360], [-90, -360]]];
    polis.forEach(function (pol) { anillos.push(pol[0].map(function (c) { return [c[1], c[0]]; })); });
    var claro = baseActual === "claro" || baseActual === "topo";
    capaMascara = L.polygon(anillos, { pane: "mascara", renderer: lienzo.mascara, stroke: false, fillColor: claro ? "#1d2430" : "#05070c", fillOpacity: claro ? 0.38 : 0.55, interactive: false }).addTo(map);
    capaSel = L.geoJSON(f, { pane: "prov", interactive: false, style: { renderer: lienzo.prov, color: "#6aabf1", weight: 3, opacity: 1, fill: false } }).addTo(map);
  }

  /* ---------- Etiquetas de las unidades hijas ---------- */
  function dibujarEtiquetas() {
    capaEtq.clearLayers();
    var lista = hijos();
    if (lista.length > (esMovil() ? 30 : 90)) return;
    lista.forEach(function (h) {
      if (!h.f) return;
      var c = L.geoJSON(h.f).getBounds().getCenter();
      L.marker(c, { pane: "etq", interactive: false, keyboard: false,
        icon: L.divIcon({ className: "etq-unidad", html: esc(h.nombre), iconSize: null }) }).addTo(capaEtq);
    });
  }

  /* =====================================================================
     7. APLICAR FILTROS
     ===================================================================== */
  function aplicar(opciones) {
    opciones = opciones || {};
    capas.parroquias.setStyle(estiloParr);
    dibujarVias();
    dibujarMascara();
    dibujarEtiquetas();
    llenarSelects();
    migas();
    indicadores();
    leyendaTema();
    riesgos();
    if (tematicas) tematicas.aplicar();
    guardarHash();
    if (opciones.volar !== false) volar();
  }

  function volar(destino, zoomMax) {
    var f = featureSel();
    var b = destino || (f ? L.geoJSON(f).getBounds() : L.latLngBounds([[-5.0, -81.1], [1.45, -75.2]]));
    var movil = esMovil(), der = $("panel-der").classList.contains("plegado") ? 60 : $("panel-der").offsetWidth + 30;
    map.flyToBounds(b, {
      paddingTopLeft: movil ? [16, 70] : [$("panel-izq").offsetWidth + 30, 90],
      paddingBottomRight: movil ? [16, 70] : [der, 24], duration: 0.9, maxZoom: zoomMax || 13
    });
  }

  function elegir(nivelNuevo, cod) {
    if (nivelNuevo === 0) sel = { p: "", c: "", q: "" };
    if (nivelNuevo === 1) sel = { p: cod.slice(0, 2), c: "", q: "" };
    if (nivelNuevo === 2) sel = { p: cod.slice(0, 2), c: cod.slice(0, 4), q: "" };
    if (nivelNuevo === 3) sel = { p: cod.slice(0, 2), c: cod.slice(0, 4), q: cod.slice(0, 6) };
    aplicar();
  }

  // Clic en el mapa: baja un nivel dentro de la selección (país → provincia → cantón → parroquia)
  var modoClic = null;
  map.on("click", function (e) {
    if (modoClic === "aporte") { fijarUbicacion(e.latlng.lat, e.latlng.lng, null); ponerModoClic(null); return; }
    var par = parroquiaEn(e.latlng.lng, e.latlng.lat);
    if (!par || par.properties.cod === "000000") return;
    var cod = par.properties.cod, n = nivel();
    var nuevo = enSel(cod) ? Math.min(n + 1, 3) : Math.max(n, 1);
    if (nuevo === 3 && sel.q === cod) return;
    elegir(nuevo, cod);
  });

  /* ---------- Selects encadenados ---------- */
  function opciones(el, items, vacioTxt, valor) {
    el.innerHTML = '<option value="">' + vacioTxt + "</option>" + items.map(function (i) {
      return '<option value="' + esc(i.cod) + '"' + (i.cod === valor ? " selected" : "") + ">" + esc(i.nombre) + "</option>";
    }).join("");
  }
  var porNombre = function (a, b) { return a.nombre.localeCompare(b.nombre, "es"); };
  function llenarSelects() {
    var provs = datos.provincias.features.map(function (f) { return f.properties; })
      .filter(function (p) { return /^(0[1-9]|1\d|2[0-4])$/.test(p.cod); }).sort(porNombre);
    opciones($("f-prov"), provs, "Todo el país", sel.p);
    var cants = sel.p ? datos.cantones.features.map(function (f) { return f.properties; })
      .filter(function (p) { return p.cod.indexOf(sel.p) === 0; }).sort(porNombre) : [];
    opciones($("f-can"), cants, "Todos los cantones", sel.c);
    $("f-can").disabled = !sel.p;
    var parrs = sel.c ? datos.parroquias.features.map(function (f) { return f.properties; })
      .filter(function (p) { return p.cod.indexOf(sel.c) === 0; }).sort(porNombre) : [];
    opciones($("f-par"), parrs, "Todas las parroquias", sel.q);
    $("f-par").disabled = !sel.c;
  }
  $("f-prov").addEventListener("change", function () { this.value ? elegir(1, this.value) : elegir(0); });
  $("f-can").addEventListener("change", function () { this.value ? elegir(2, this.value) : elegir(1, sel.p); });
  $("f-par").addEventListener("change", function () { this.value ? elegir(3, this.value) : elegir(2, sel.c); });

  $$("#f-estado input").forEach(function (chk) {
    chk.addEventListener("change", function () { estadosOn[chk.value] = chk.checked; aplicar({ volar: false }); });
  });
  $$("#f-jer button").forEach(function (b) {
    b.addEventListener("click", function () {
      jerarquia = b.dataset.v;
      $$("#f-jer button").forEach(function (x) { x.classList.toggle("activo", x === b); });
      aplicar({ volar: false });
    });
  });
  $("f-tema").addEventListener("change", function () { tema = this.value; aplicar({ volar: false }); });
  $("btn-limpiar").addEventListener("click", function () {
    Object.keys(estadosOn).forEach(function (k) { estadosOn[k] = true; });
    $$("#f-estado input").forEach(function (c) { c.checked = true; });
    jerarquia = ""; $$("#f-jer button").forEach(function (x) { x.classList.toggle("activo", x.dataset.v === ""); });
    if (tematicas) tematicas.apagar();
    elegir(0);
  });
  $$("input[data-capa]").forEach(function (chk) {
    chk.addEventListener("change", function () {
      // el mismo interruptor puede estar en "Capas" y en "Riesgos 2026": se mantienen sincronizados
      $$('input[data-capa="' + chk.dataset.capa + '"]').forEach(function (o) { o.checked = chk.checked; });
      guardarHash();
      var c = capas[chk.dataset.capa]; if (!c) return;
      if (chk.checked) c.addTo(map); else map.removeLayer(c);
    });
  });
  // Despejar: oculta lo que tapa a las capas temáticas; el segundo toque lo devuelve
  var despejado = null;
  $("btn-despejar").addEventListener("click", function () {
    var poner = function (c, v) { if (c.checked !== v) { c.checked = v; c.dispatchEvent(new Event("change")); } };
    if (despejado) {
      despejado.chk.forEach(function (c) { poner(c, true); });
      tema = despejado.tema; despejado = null;
    } else {
      var lista = $$("#rasters input[type=checkbox]").concat(["eventos", "siniestros", "red_vial"].map(function (k) { return document.querySelector('#tab-explorar input[data-capa="' + k + '"]'); }))
        .filter(function (c) { return c.checked; });
      despejado = { chk: lista, tema: tema };
      lista.forEach(function (c) { poner(c, false); });
      tema = "";
    }
    $("f-tema").value = tema;
    this.textContent = despejado ? "Mostrar de nuevo las capas base" : "Despejar el mapa";
    aplicar({ volar: false });
  });

  function nombreSel(n) {
    if (n === 1) return idx.prov[sel.p] ? idx.prov[sel.p].properties.nombre : sel.p;
    if (n === 2) return idx.cant[sel.c] ? idx.cant[sel.c].properties.nombre : sel.c;
    if (n === 3) return idx.parr[sel.q] ? idx.parr[sel.q].properties.nombre : sel.q;
    return "Ecuador";
  }
  function migas() {
    var nav = $("migas"), n = nivel(), html = [];
    for (var i = 0; i <= n; i++) {
      html.push('<button data-n="' + i + '" class="' + (i === n ? "actual" : "") + '">' + esc(nombreSel(i)) + "</button>");
    }
    nav.innerHTML = html.join('<span class="sep">›</span>');
    $$("button", nav).forEach(function (b) {
      b.addEventListener("click", function () { var k = +b.dataset.n; elegir(k, codSel()); });
    });
  }

  /* =====================================================================
     8. INDICADORES
     ===================================================================== */
  function animar(el, valor, dec, sufijo) {
    var f = dec ? fmt1 : fmt0, desde = +el.dataset.v || 0, t0 = performance.now(), dur = 700;
    el.dataset.v = valor;
    function paso(t) {
      var k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.innerHTML = f.format(desde + (valor - desde) * e) + (sufijo ? "<small>" + sufijo + "</small>" : "");
      if (k < 1) requestAnimationFrame(paso);
    }
    requestAnimationFrame(paso);
  }

  function hijos() {
    var n = nivel(), s = codSel(), lista = [];
    if (n === 0) {
      lista = Object.keys(idx.prov).filter(function (c) { return agg[c] && /^(0[1-9]|1\d|2[0-4])$/.test(c); }).map(function (c) { return { cod: c, nombre: idx.prov[c].properties.nombre, f: idx.prov[c] }; });
    } else if (n === 1) {
      lista = Object.keys(idx.cant).filter(function (c) { return c.indexOf(s) === 0 && agg[c]; }).map(function (c) { return { cod: c, nombre: idx.cant[c].properties.nombre, f: idx.cant[c] }; });
    } else {
      var base = sel.c;
      lista = Object.keys(idx.parr).filter(function (c) { return c.indexOf(base) === 0; }).map(function (c) { return { cod: c, nombre: idx.parr[c].properties.nombre, f: idx.parr[c] }; });
    }
    return lista.map(function (h) { h.a = agg[h.cod]; return h; }).filter(function (h) { return h.a; });
  }

  var ultimo = {};
  function indicadores() {
    var s = codSel(), a = agg[s] || vacio(), n = nivel();
    a.km = a.km || 0;
    $("ind-nivel").textContent = n === 0 ? "República del Ecuador" : NIVELES[n] + (n > 1 ? " · " + nombreSel(n - 1) : "");
    $("ind-titulo").textContent = n === 0 ? "Todo el país" : nombreSel(n);

    var nAportes = datos.aportes.features.filter(function (f) { return enSel(f.properties._cod); }).length;
    var rel = nacional.densidad ? a.densidad / nacional.densidad : 0;
    var kpis = [
      { id: "area", v: a.area, et: "Superficie", suf: " km²", k: "#338ced" },
      { id: "parr", v: a.n, et: "Parroquias", extra: fmt0.format(a.cab) + " cabeceras · " + fmt0.format(a.n - a.cab) + " rurales", k: "#00a888" },
      { id: "cant", v: Object.keys(a.cant).length, et: "Cantones", k: "#9887ef" },
      { id: "km", v: a.km, et: "Red vial estatal", suf: " km", extra: "dentro del área", k: "#e76624" },
      { id: "dens", v: a.densidad, dec: 1, et: "Densidad vial", suf: " km/100 km²", extra: n ? (rel >= 1 ? fmt1.format(rel) + "× el promedio nacional" : fmt0.format(rel * 100) + "% del promedio nacional") : "promedio nacional", k: "#338ced" },
      { id: "buen", v: a.buen, dec: 1, et: "Vías en buen estado", suf: " %", extra: "muy bueno + bueno", k: css("--e-muybueno") },
      { id: "malo", v: a.vias.malo, dec: 1, et: "Vías en mal estado", suf: " km", extra: a.km ? fmt1.format(a.vias.malo / a.km * 100) + "% de la red del área" : "", k: css("--e-malo") },
      { id: "apo", v: nAportes, et: "Aportes ciudadanos", extra: "registrados en el área", k: "#ee7fac" }
    ];
    var cont = $("kpis");
    if (!cont.children.length) {
      cont.innerHTML = kpis.map(function (k) {
        return '<div class="kpi" style="--k:' + k.k + '"><b id="k-' + k.id + '">0</b><span class="kpi-et">' + icoKpi(k.id) + esc(k.et) + '</span><em id="ke-' + k.id + '"></em></div>';
      }).join("");
    }
    kpis.forEach(function (k) {
      animar($("k-" + k.id), k.v || 0, k.dec, k.suf);
      $("ke-" + k.id).textContent = k.extra || "";
    });
    ultimo = { a: a, kpis: kpis, nAportes: nAportes };
    dona(a);
    rodadura();
    graficoAportes();
    ranking();
  }

  function dona(a) {
    var svg = $("dona"), tot = a.km, R = 54, r = 36, cx = 60, cy = 60, ang = -Math.PI / 2, html = "";
    if (!tot) {
      svg.innerHTML = '<circle cx="60" cy="60" r="45" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="18"/><text x="60" y="64" text-anchor="middle" fill="#9aa3b2" font-size="10">Sin vías</text>';
    } else {
      ESTADOS.forEach(function (e) {
        var v = a.vias[e.k]; if (!v) return;
        var frac = v / tot, a2 = ang + frac * Math.PI * 2 - (frac < 1 ? 0.03 : 0);
        if (frac >= 0.999) {
          html += '<circle cx="60" cy="60" r="45" fill="none" stroke="' + e.color + '" stroke-width="18"><title>' + e.et + ": " + fmt1.format(v) + ' km</title></circle>';
        } else {
          var large = a2 - ang > Math.PI ? 1 : 0;
          var p = function (rad, t) { return (cx + rad * Math.cos(t)).toFixed(2) + " " + (cy + rad * Math.sin(t)).toFixed(2); };
          html += '<path d="M' + p(R, ang) + " A" + R + " " + R + " 0 " + large + " 1 " + p(R, a2) + " L" + p(r, a2) + " A" + r + " " + r + " 0 " + large + " 0 " + p(r, ang) +
            'Z" fill="' + e.color + '" opacity="' + (estadosOn[e.et] ? 1 : 0.25) + '"><title>' + e.et + ": " + fmt1.format(v) + " km (" + fmt1.format(frac * 100) + "%)</title></path>";
        }
        ang += frac * Math.PI * 2;
      });
      html += '<text x="60" y="58" text-anchor="middle" fill="#eef1f6" font-size="15" font-weight="700">' + fmt0.format(tot) + '</text><text x="60" y="72" text-anchor="middle" fill="#9aa3b2" font-size="9">km</text>';
      svg.innerHTML = html;
    }
    $("dona-leyenda").innerHTML = ESTADOS.map(function (e) {
      var v = a.vias[e.k] || 0;
      return '<li><i style="background:' + e.color + '"></i><span>' + e.et + '</span><b>' + fmt1.format(v) + "<small>" + (tot ? fmt0.format(v / tot * 100) + "%" : "") + "</small></b></li>";
    }).join("");
  }

  function barras(el, filas, opciones) {
    opciones = opciones || {};
    var tope = Math.max.apply(null, filas.map(function (f) { return f.v; }).concat([0.0001]));
    el.innerHTML = filas.length ? "" : '<p class="pista">Sin datos para esta selección.</p>';
    filas.forEach(function (f) {
      var d = document.createElement("div");
      d.className = "barra-fila";
      d.title = f.k + ": " + fmt1.format(f.v) + (opciones.suf || "");
      d.innerHTML = '<span class="et">' + (f.ico || "") + esc(f.k) + '</span><span class="pista-b"><div class="valor-b" style="width:0"></div></span><span class="v">' + (opciones.dec ? fmt1 : fmt0).format(f.v) + "</span>";
      if (f.activo) d.style.background = "rgba(51,140,237,.16)";
      if (opciones.clic) d.addEventListener("click", function () { opciones.clic(f); });
      el.appendChild(d);
      requestAnimationFrame(function () { d.querySelector(".valor-b").style.width = (100 * f.v / tope).toFixed(1) + "%"; });
    });
  }

  function rodadura() {
    var c = {};
    datos.red_vial.features.forEach(function (f) {
      var p = f.properties;
      if (!viaVisible(p) || !viaEnSel(p)) return;
      c[p.rodadura || "Sin dato"] = (c[p.rodadura || "Sin dato"] || 0) + (p.km || 0);
    });
    barras($("graf-rodadura"), Object.keys(c).map(function (k) { return { k: k, v: c[k] }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 7), { suf: " km" });
  }

  function graficoAportes() {
    var c = {};
    datos.aportes.features.forEach(function (f) {
      if (!enSel(f.properties._cod)) return;
      c[f.properties.categoria] = (c[f.properties.categoria] || 0) + 1;
    });
    barras($("graf-aportes"), Object.keys(c).map(function (k) { return { k: k, v: c[k] }; }).sort(function (a, b) { return b.v - a.v; }), { suf: " aportes" });
  }

  function ranking() {
    var n = nivel(), lista = hijos();
    $("rank-titulo").textContent = ["Provincias", "Cantones", "Parroquias del cantón", "Parroquias del cantón"][n] + " por densidad vial";
    var filas = lista.map(function (h) { return { k: h.nombre, v: h.a.densidad, cod: h.cod, activo: h.cod === sel.q }; })
      .sort(function (a, b) { return b.v - a.v; }).slice(0, 12);
    barras($("graf-ranking"), filas, { dec: true, suf: " km/100 km²", clic: function (f) { elegir(f.cod.length === 2 ? 1 : f.cod.length === 4 ? 2 : 3, f.cod); } });
  }

  /* =====================================================================
     8b. RIESGOS 2026 · eventos adversos (SNGR) y siniestros de tránsito (ANT)
     Se cargan después de las capas base para no demorar la primera vista.
     ===================================================================== */
  var riesgoListo = false, claveRiesgo = null;
  var POPUP_RIESGO = { maxWidth: 300, autoPanPaddingTopLeft: L.point(20, 90), autoPanPaddingBottomRight: L.point(20, 40) };

  function cargarRiesgos() {
    $("msg-riesgos").textContent = "Cargando eventos y siniestros…";
    return Promise.all([cargarCapa("eventos"), cargarCapa("siniestros")]).then(function (r) {
      datos.eventos = r[0]; datos.siniestros = r[1];
      // los siniestros con fallecidos se dibujan al final para que queden encima
      datos.siniestros.features.sort(function (a, b) { return (a.properties.fallecidos > 0) - (b.properties.fallecidos > 0); });
      crearCapasRiesgo();
      llenarMeses();
      riesgoListo = true;
      $("msg-riesgos").textContent = "";
      riesgos();
    }).catch(function (e) {
      console.warn("Riesgos:", e);
      $("msg-riesgos").textContent = "No se pudieron cargar los eventos y siniestros (" + e.message + ").";
      $("riesgo-nota").textContent = "Sin datos de riesgos";
    });
  }

  function evVisible(p) { return fasesOn[p.fase] !== false && enSel(p.cod); }
  function siVisible(p, ignorarMes) {
    return (ignorarMes || !mesSin || p.mes === mesSin) && enSel(p.cod) &&
      (gravedad === "fatal" ? p.fallecidos > 0 : gravedad === "heridos" ? p.lesionados > 0 : true);
  }
  function fechaLarga(f) { return f ? new Date(String(f).slice(0, 10) + "T12:00:00").toLocaleDateString("es-EC", { day: "numeric", month: "long", year: "numeric" }) : ""; }
  function lugarDe(cod) {
    var par = idx.parr[cod];
    return par ? par.properties.nombre + " · " + par.properties.canton + " · " + par.properties.provincia : cod;
  }
  function etiquetaFase(k) { return k === "Emergencia" ? "Emergencia nacional" : "Alerta " + String(k).toLowerCase(); }

  function crearCapasRiesgo() {
    capas.eventos = L.geoJSON(null, {
      pane: "even", filter: function (f) { return evVisible(f.properties); },
      pointToLayer: function (f, ll) {
        var p = f.properties, claro = p.fase === "Amarilla" || p.fase === "Naranja";
        return new IconoCanvas(ll, { renderer: lienzo.even, radius: 8 + Math.min(5, Math.sqrt(p.afectadas || 0) / 6),
          color: "rgba(10,12,18,.85)", fillColor: COLOR_FASE[p.fase] || "#8a8f99", tinta: claro ? "#1a1205" : "#ffffff", glifo: glifoDe(p.evento) });
      },
      onEachFeature: function (f, l) {
        l.bindPopup(function () {
          var p = f.properties, claro = p.fase === "Amarilla" || p.fase === "Naranja";
          return '<div class="ficha"><span class="estado-tag" style="background:' + COLOR_FASE[p.fase] + ";color:" + (claro ? "#0b0b0b" : "#fff") + '">' +
            esc(etiquetaFase(p.fase)) + '</span><h4 class="con-ico">' + svgGlifo(glifoDe(p.evento), null, 18) + esc(p.evento) + "</h4>" + tabla([
              ["Fecha", fechaLarga(p.fecha)], ["Categoría", p.categoria], ["Causa", p.causa], ["Sector", p.lugar], ["Parroquia", lugarDe(p.cod)],
              ["Personas afectadas", fmt0.format(p.afectadas || 0)], ["Damnificadas", p.damnificadas ? fmt0.format(p.damnificadas) : ""],
              ["Fallecidas", p.fallecidas ? fmt0.format(p.fallecidas) : ""], ["Viviendas afectadas", p.viviendas ? fmt0.format(p.viviendas) : ""],
              ["Fuente", "SNGR · eventos adversos 2026"]]) + "</div>";
        }, POPUP_RIESGO);
        l.on("click", L.DomEvent.stopPropagation);
      }
    });
    capas.siniestros = L.geoJSON(null, {
      pane: "sini", filter: function (f) { return siVisible(f.properties); },
      pointToLayer: function (f, ll) {
        return f.properties.fallecidos > 0
          ? new IconoCanvas(ll, { renderer: lienzo.sini, radius: 7, color: COLOR_SINI, fillColor: "#ffffff", tinta: "#0b4f6c", glifo: "auto" })
          : L.circleMarker(ll, { renderer: lienzo.sini, radius: 2.4, stroke: false, fillColor: COLOR_SINI, fillOpacity: 0.55 });
      },
      onEachFeature: function (f, l) {
        l.bindPopup(function () {
          var p = f.properties;
          return '<div class="ficha"><span class="estado-tag" style="background:' + (p.fallecidos ? "#ffffff" : COLOR_SINI) + '">Siniestro de tránsito</span>' +
            '<h4 class="con-ico">' + svgGlifo("auto", null, 18) + esc(p.tipo) + "</h4>" + tabla([["Fecha", fechaLarga(p.fecha)], ["Causa probable", p.causa], ["Fallecidos", fmt0.format(p.fallecidos || 0)],
              ["Lesionados", fmt0.format(p.lesionados || 0)], ["Parroquia", lugarDe(p.cod)], ["Fuente", "ANT · siniestros 2026"]]) + "</div>";
        }, POPUP_RIESGO);
        l.on("click", L.DomEvent.stopPropagation);
      }
    });
    ["eventos", "siniestros"].forEach(function (k) {
      var chk = document.querySelector('input[data-capa="' + k + '"]');
      if (!chk || chk.checked) capas[k].addTo(map);
    });
  }

  function llenarMeses() {
    var max = 0;
    datos.siniestros.features.forEach(function (f) { if (f.properties.mes > max) max = f.properties.mes; });
    var el = $("f-mes");
    el.options[0].textContent = max ? "Enero a " + MESES[max - 1].toLowerCase() : "Todos los meses";
    for (var m = 1; m <= max; m++) el.add(new Option(MESES[m - 1], m));
    if (mesSin > max) mesSin = 0;
    el.value = mesSin;
  }

  function riesgos() {
    lineaAlertas();
    if (!riesgoListo) return;
    var clave = [codSel(), JSON.stringify(fasesOn), mesSin, gravedad].join("|");
    if (clave !== claveRiesgo) {         // redibuja los puntos solo si cambió un filtro que los afecta
      claveRiesgo = clave;
      capas.eventos.clearLayers(); capas.eventos.addData(datos.eventos);
      capas.siniestros.clearLayers(); capas.siniestros.addData(datos.siniestros);
    }
    indicadoresRiesgo();
  }

  function lineaAlertas() {
    var n = {};
    if (riesgoListo) datos.eventos.features.forEach(function (f) { var p = f.properties; if (enSel(p.cod)) n[p.fase] = (n[p.fase] || 0) + 1; });
    $("linea-alertas").innerHTML = FASES.map(function (f) {
      return '<li><button type="button" class="etapa" data-k="' + f.k + '" aria-pressed="' + (fasesOn[f.k] !== false) + '" style="--c:' + f.color + '">' +
        '<span class="punto"></span><span><b>' + esc(f.et) + "</b><small>" + esc(f.fecha) + " · Res. " + esc(f.res) + "</small><small>" + esc(f.alcance) + "</small></span>" +
        '<span class="n">' + (riesgoListo ? fmt0.format(n[f.k] || 0) : "…") + "<small>eventos</small></span></button></li>";
    }).join("");
  }
  $("linea-alertas").addEventListener("click", function (e) {
    var b = e.target.closest(".etapa"); if (!b) return;
    fasesOn[b.dataset.k] = !fasesOn[b.dataset.k];
    riesgos(); guardarHash();
  });
  $("f-mes").addEventListener("change", function () { mesSin = +this.value || 0; riesgos(); guardarHash(); });
  $$("#f-grav button").forEach(function (b) {
    b.addEventListener("click", function () {
      gravedad = b.dataset.v;
      $$("#f-grav button").forEach(function (x) { x.classList.toggle("activo", x === b); });
      riesgos(); guardarHash();
    });
  });

  function indicadoresRiesgo() {
    var prop = function (f) { return f.properties; };
    var ev = datos.eventos.features.map(prop).filter(evVisible);
    var siTodos = datos.siniestros.features.map(prop).filter(function (p) { return siVisible(p, true); });
    var si = mesSin ? siTodos.filter(function (p) { return p.mes === mesSin; }) : siTodos;
    var suma = function (l, k) { return l.reduce(function (s, p) { return s + (p[k] || 0); }, 0); };
    var fatales = si.filter(function (p) { return p.fallecidos > 0; }).length;
    var kp = [
      { v: ev.length, et: "Eventos adversos", extra: fmt0.format(suma(ev, "fallecidas")) + " personas fallecidas", k: "#f08c00" },
      { v: suma(ev, "afectadas") + suma(ev, "damnificadas"), et: "Personas impactadas", extra: fmt0.format(suma(ev, "afectadas")) + " afectadas · " + fmt0.format(suma(ev, "damnificadas")) + " damnificadas", k: "#e03131" },
      { v: suma(ev, "viviendas"), et: "Viviendas afectadas", extra: "afectadas o destruidas", k: "#b04ae0" },
      { v: si.length, et: "Siniestros de tránsito", extra: mesSin ? MESES[mesSin - 1] + " 2026" : $("f-mes").options[0].textContent.toLowerCase() + " 2026", k: COLOR_SINI },
      { v: suma(si, "fallecidos"), et: "Fallecidos en siniestros", extra: "en " + fmt0.format(fatales) + " siniestros", k: "#ffffff" },
      { v: suma(si, "lesionados"), et: "Lesionados en siniestros", extra: si.length ? fmt1.format(suma(si, "lesionados") / si.length) + " por siniestro" : "", k: COLOR_SINI }
    ];
    var cont = $("kpis-riesgo");
    if (!cont.children.length) {
      cont.innerHTML = kp.map(function (k, i) {
        return '<div class="kpi" style="--k:' + k.k + '"><b id="kr-' + i + '">0</b><span class="kpi-et">' + icoKpi(["ev", "pers", "viv", "sin", "fall", "les"][i]) + esc(k.et) + '</span><em id="kre-' + i + '"></em></div>';
      }).join("");
    }
    kp.forEach(function (k, i) { animar($("kr-" + i), k.v || 0); $("kre-" + i).textContent = k.extra || ""; });
    ultimo.riesgo = kp;

    var visibles = FASES.filter(function (f) { return fasesOn[f.k]; }).map(function (f) { return f.k.toLowerCase(); });
    $("riesgo-nota").textContent = (visibles.length < FASES.length ? "Etapas visibles: " + (visibles.join(", ") || "ninguna") : "Eventos desde la alerta amarilla (18 may)") +
      " · siniestros " + (gravedad === "fatal" ? "con fallecidos" : gravedad === "heridos" ? "con lesionados" : "de enero a octubre");

    var porTipo = {};
    ev.forEach(function (p) { porTipo[p.evento || "Otro"] = (porTipo[p.evento || "Otro"] || 0) + 1; });
    barras($("graf-eventos"), Object.keys(porTipo).map(function (k) { return { k: k, v: porTipo[k], ico: svgGlifo(glifoDe(k), null, 14) }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 8), { suf: " eventos" });
    leyendaIconos(ev);

    var porMes = {}, max = $("f-mes").options.length - 1;
    siTodos.forEach(function (p) { porMes[p.mes] = (porMes[p.mes] || 0) + 1; });
    var filas = [];
    for (var m = 1; m <= max; m++) filas.push({ k: MESES[m - 1], v: porMes[m] || 0, mes: m, activo: m === mesSin });
    barras($("graf-meses"), filas, { suf: " siniestros", clic: function (f) {
      mesSin = mesSin === f.mes ? 0 : f.mes; $("f-mes").value = mesSin; riesgos(); guardarHash();
    } });
  }

  // Leyenda de íconos: cada tipo de evento con su símbolo y cuántos hay en el área
  function leyendaIconos(ev) {
    var n = {};
    ev.forEach(function (p) { var g = glifoDe(p.evento); n[g] = (n[g] || 0) + 1; });
    var ks = Object.keys(GLIFOS).filter(function (k) { return k !== "auto"; });
    $("leyenda-iconos").innerHTML = ks.map(function (k) {
      return '<div class="ico-item' + (n[k] ? "" : " vacio") + '"><span class="ico-disco">' + svgGlifo(k, "#1a1205", 15) + "</span><span>" +
        esc(GLIFOS[k].et) + "</span><b>" + fmt0.format(n[k] || 0) + "</b></div>";
    }).join("");
  }

  /* ---------- Tarjeta flotante al pasar el cursor ---------- */
  var hover = $("tarjeta-hover");
  function mostrarHover(p, ev) {
    hover.innerHTML = "<b>" + esc(p.nombre) + "</b><span>" + esc(p.canton) + " · " + esc(p.provincia) + "</span>" +
      "<span>" + fmt1.format(p.area_km2) + " km² · " + (p.km ? fmt1.format(p.km) + " km de vía estatal" : "sin vía estatal") + "</span>" +
      (p.km ? "<span>Densidad " + fmt1.format(p.densidad) + " km/100 km² · " + fmt0.format(p.buen) + "% en buen estado</span>" : "");
    hover.hidden = false; moverHover(ev);
  }
  function moverHover(ev) {
    if (!ev) return;
    var x = ev.clientX + 16, y = ev.clientY + 16, w = hover.offsetWidth, h = hover.offsetHeight;
    if (x + w > innerWidth - 8) x = ev.clientX - w - 16;
    if (y + h > innerHeight - 8) y = ev.clientY - h - 16;
    hover.style.left = x + "px"; hover.style.top = y + "px";
  }
  function ocultarHover() { hover.hidden = true; }

  /* =====================================================================
     9. VISITAS
     ===================================================================== */
  var visitas = null;
  function visitasLocales() { try { return JSON.parse(localStorage.getItem("gp_visitas_demo")) || []; } catch (e) { return []; } }
  function resumenLocal(lista) {
    var hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    var mes = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
    return {
      total: lista.length,
      hoy: lista.filter(function (v) { return v.t >= +hoy; }).length,
      mes: lista.filter(function (v) { return v.t >= +mes; }).length,
      movil: lista.filter(function (v) { return v.m; }).length,
      qr: lista.filter(function (v) { return v.r === "qr"; }).length
    };
  }
  function registrarVisita() {
    var params = new URLSearchParams(location.search);
    var ref = params.get("ref") === "qr" ? "qr" : document.referrer ? "enlace" : "directo";
    var movil = window.matchMedia("(pointer: coarse)").matches;
    var yaContada = sessionStorage.getItem("gp_visita");
    sessionStorage.setItem("gp_visita", "1");
    var p;
    if (VIVO) {
      p = yaContada ? rpc("contar_visitas") : rpc("registrar_visita", { p_pagina: location.pathname, p_movil: movil, p_ref: ref });
    } else {
      var lista = visitasLocales();
      if (!yaContada) { lista.push({ t: Date.now(), m: movil, r: ref }); localStorage.setItem("gp_visitas_demo", JSON.stringify(lista.slice(-5000))); }
      p = Promise.resolve(resumenLocal(lista));
    }
    return p.then(function (r) { visitas = r; pintarVisitas(); }).catch(function (e) { console.warn("Visitas:", e); });
  }
  function pintarVisitas() {
    if (!visitas) return;
    animar($("visitas-total"), visitas.total || 0);
    $("visitas").title = VIVO ? "Visitas al geoportal" : "Visitas (modo demo: solo este navegador)";
    $("kpis-visitas").innerHTML = [
      [visitas.total, "Visitas totales"], [visitas.hoy, "Hoy"], [visitas.mes, "Este mes"],
      [visitas.movil, "Desde celular"], [visitas.qr, "Llegaron por QR"],
      [visitas.total ? Math.round(visitas.movil / visitas.total * 100) : 0, "% en celular"]
    ].map(function (k) { return '<div class="kpi"><b>' + fmt0.format(k[0] || 0) + "</b><span>" + k[1] + "</span></div>"; }).join("");
  }
  function cargarAdmin() {
    if (!sesion) return;
    var p = VIVO ? rpc("estadisticas_visitas", { p_dias: 30 }) : Promise.resolve((function () {
      var lista = visitasLocales(), dias = [];
      for (var i = 29; i >= 0; i--) {
        var d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i);
        var fin = +d + 864e5;
        dias.push({ dia: d.toISOString().slice(0, 10), n: lista.filter(function (v) { return v.t >= +d && v.t < fin; }).length });
      }
      return dias;
    })());
    p.then(function (dias) {
      var tope = Math.max.apply(null, dias.map(function (d) { return d.n; }).concat([1]));
      $("graf-visitas").innerHTML = dias.map(function (d) {
        return '<div style="height:' + Math.max(1, d.n / tope * 100) + '%" title="' + esc(d.dia) + ": " + d.n + ' visitas"></div>';
      }).join("");
    }).catch(function (e) { $("graf-visitas").innerHTML = '<p class="pista">' + esc(e.message) + "</p>"; });
    listaAportes();
  }
  function listaAportes() {
    var ul = $("lista-aportes"), admin = sesion && sesion.rol === "admin";
    var fs = datos.aportes.features.slice(0, 40);
    ul.innerHTML = fs.length ? "" : '<li class="pista">Todavía no hay aportes.</li>';
    fs.forEach(function (f) {
      var p = f.properties, li = document.createElement("li");
      li.innerHTML = "<div><b>" + esc(p.categoria) + "</b> — " + esc(p.descripcion) + "<small>" + esc(p.responsable || "—") + " · " +
        (p.creado ? new Date(p.creado).toLocaleDateString("es-EC") : "") + "</small></div>";
      var ir = document.createElement("button"); ir.className = "enlace"; ir.textContent = "Ver";
      ir.addEventListener("click", function () { map.flyTo([f.geometry.coordinates[1], f.geometry.coordinates[0]], 15); });
      li.appendChild(ir);
      if (admin) {
        var del = document.createElement("button"); del.className = "enlace"; del.textContent = "Eliminar"; del.style.color = "#ff7b7c";
        del.addEventListener("click", function () { eliminarAporte(f); });
        li.appendChild(del);
      }
      ul.appendChild(li);
    });
  }
  function eliminarAporte(f) {
    if (!confirm("¿Eliminar este aporte? No se puede deshacer.")) return;
    var id = f.properties.id;
    var p = VIVO
      ? fetch(URL_SB + "/rest/v1/aportes?id=eq." + encodeURIComponent(id), { method: "DELETE", headers: cabeceras(false) }).then(leerRespuesta)
      : Promise.resolve(localStorage.setItem("gp_aportes_demo", JSON.stringify(aportesLocales().filter(function (a) { return a.properties.id !== id; }))));
    p.then(function () {
      datos.aportes.features = datos.aportes.features.filter(function (x) { return x !== f; });
      capas.aportes.clearLayers(); capas.aportes.addData(datos.aportes);
      listaAportes(); indicadores();
    }).catch(function (e) { alert("No se pudo eliminar: " + e.message); });
  }

  /* =====================================================================
     10. LOGIN (usuario + contraseña)
     ===================================================================== */
  var dlgLogin = $("dlg-login"), intentos = 0, bloqueoHasta = 0;
  $("nota-login").textContent = VIVO ? "Las cuentas las crea el administrador en Supabase Auth."
    : "Modo demo: usuario «admin», contraseña «Geoportal2026!». En producción el login lo valida Supabase Auth.";
  $("btn-login").addEventListener("click", abrirLogin);
  $$("[data-abrir-login]").forEach(function (b) { b.addEventListener("click", abrirLogin); });
  function abrirLogin() { $("msg-login").textContent = ""; dlgLogin.showModal(); dlgLogin.querySelector("input[name=usuario]").focus(); }
  $("ver-clave").addEventListener("click", function () {
    var i = dlgLogin.querySelector("input[name=clave]");
    i.type = i.type === "password" ? "text" : "password";
    this.textContent = i.type === "password" ? "Mostrar" : "Ocultar";
  });

  function sha256(txt) {
    if (!window.crypto || !crypto.subtle) return Promise.reject(new Error("El login demo necesita https o localhost."));
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(txt)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return b.toString(16).padStart(2, "0"); }).join("");
    });
  }

  $("form-login").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var f = ev.target, usuario = f.usuario.value.trim().toLowerCase(), clave = f.clave.value, msg = $("msg-login"), btn = $("btn-entrar");
    msg.className = "mensaje error";
    if (Date.now() < bloqueoHasta) { msg.textContent = "Demasiados intentos. Espera unos segundos."; return; }
    if (!usuario || !clave) { msg.textContent = "Escribe tu usuario y contraseña."; return; }
    btn.disabled = true; msg.className = "mensaje"; msg.textContent = "Verificando…";

    var p;
    if (VIVO) {
      var email = usuario.indexOf("@") >= 0 ? usuario : usuario + (cfg.DOMINIO_USUARIOS || "@geoportal.local");
      p = fetch(URL_SB + "/auth/v1/token?grant_type=password", {
        method: "POST", headers: { apikey: cfg.SUPABASE_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ email: email, password: clave })
      }).then(function (r) {
        if (r.status === 400) throw new Error("Usuario o contraseña incorrectos.");
        return leerRespuesta(r);
      }).then(function (t) {
        sesion = { token: t.access_token, refresh: t.refresh_token, exp: Date.now() + t.expires_in * 1000, usuario: usuario, nombre: usuario, rol: "editor" };
        return rpc("mi_perfil").then(function (perfil) {
          if (perfil) { sesion.nombre = perfil.nombre || perfil.usuario || usuario; sesion.rol = perfil.rol || "editor"; }
        }).catch(function () { /* sin perfil: queda como editor */ });
      });
    } else {
      var u = (cfg.DEMO_USUARIOS || []).filter(function (x) { return x.usuario === usuario; })[0];
      p = sha256(clave).then(function (h) {
        if (!u || u.sha256 !== h) throw new Error("Usuario o contraseña incorrectos.");
        sesion = { usuario: u.usuario, nombre: u.nombre, rol: u.rol, exp: Date.now() + 8 * 3600e3, demo: true };
      });
    }
    p.then(function () {
      intentos = 0;
      sessionStorage.setItem("gp_sesion", JSON.stringify(sesion));
      f.reset(); dlgLogin.close();
      programarRefresco(); pintarSesion();
    }).catch(function (e) {
      intentos++;
      if (intentos >= 5) { bloqueoHasta = Date.now() + 30000; intentos = 0; }
      msg.className = "mensaje error"; msg.textContent = e.message;
    }).finally(function () { btn.disabled = false; });
  });

  var temporizador = null;
  function programarRefresco() {
    clearTimeout(temporizador);
    if (!VIVO || !sesion || !sesion.refresh) return;
    var espera = Math.max(5000, sesion.exp - Date.now() - 60000);
    temporizador = setTimeout(function () {
      fetch(URL_SB + "/auth/v1/token?grant_type=refresh_token", {
        method: "POST", headers: { apikey: cfg.SUPABASE_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: sesion.refresh })
      }).then(leerRespuesta).then(function (t) {
        sesion.token = t.access_token; sesion.refresh = t.refresh_token; sesion.exp = Date.now() + t.expires_in * 1000;
        sessionStorage.setItem("gp_sesion", JSON.stringify(sesion)); programarRefresco();
      }).catch(function () { cerrarSesion(); });
    }, espera);
  }
  function cerrarSesion() {
    if (VIVO && sesion && sesion.token) fetch(URL_SB + "/auth/v1/logout", { method: "POST", headers: cabeceras(false) }).catch(function () {});
    sesion = null; sessionStorage.removeItem("gp_sesion"); clearTimeout(temporizador); pintarSesion();
  }
  $("btn-logout").addEventListener("click", cerrarSesion);

  function pintarSesion() {
    var on = !!sesion;
    $("btn-login").hidden = on;
    $("usuario-chip").hidden = !on;
    $("admin-bloqueado").hidden = on;
    $("admin-contenido").hidden = !on;
    if (on) {
      $("usuario-nombre").textContent = sesion.nombre + (sesion.rol === "admin" ? " · admin" : "");
      $("usuario-avatar").textContent = (sesion.nombre || "?").charAt(0).toUpperCase();
      if (datos.aportes) cargarAdmin();
      var campoNombre = $("form-aporte").nombre;
      if (!campoNombre.value) campoNombre.value = sesion.nombre || "";
    }
  }

  /* =====================================================================
     11. FORMULARIO DE RECOLECCIÓN (público: no requiere sesión)
     ===================================================================== */
  var ubic = null, marcaUbic = null;
  function ponerModoClic(m) {
    modoClic = m;
    map.getContainer().classList.toggle("seleccion", !!m);
    $("btn-clic").classList.toggle("activo", m === "aporte");
  }
  function fijarUbicacion(lat, lon, precision) {
    ubic = { lat: lat, lon: lon, precision: precision || null };
    if (marcaUbic) map.removeLayer(marcaUbic);
    marcaUbic = L.marker([lat, lon], { draggable: true }).addTo(map).bindTooltip("Arrastra para ajustar").openTooltip();
    marcaUbic.on("dragend", function () { var p = marcaUbic.getLatLng(); fijarUbicacion(p.lat, p.lng, null); });
    var par = parroquiaEn(lon, lat);
    $("coords-aporte").textContent = "📍 " + lat.toFixed(5) + ", " + lon.toFixed(5) + (precision ? " (± " + Math.round(precision) + " m)" : "") +
      (par ? " · " + par.properties.nombre + ", " + par.properties.canton : " · fuera del Ecuador continental/insular");
  }
  $("btn-gps").addEventListener("click", function () {
    if (!navigator.geolocation) { $("coords-aporte").textContent = "Tu navegador no permite geolocalización."; return; }
    $("coords-aporte").textContent = "Obteniendo ubicación…";
    navigator.geolocation.getCurrentPosition(function (pos) {
      fijarUbicacion(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
      map.flyTo([pos.coords.latitude, pos.coords.longitude], 15);
    }, function (err) { $("coords-aporte").textContent = "No se pudo obtener la ubicación (" + err.message + ")."; },
    { enableHighAccuracy: true, timeout: 15000 });
  });
  $("btn-clic").addEventListener("click", function () {
    ponerModoClic(modoClic === "aporte" ? null : "aporte");
    if (esMovil()) $("panel-izq").classList.remove("abierto");
  });
  $("form-aporte").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var f = ev.target, msg = $("msg-aporte"), btn = f.querySelector("button[type=submit]");
    var d = { categoria: f.categoria.value, descripcion: f.descripcion.value.trim(), nombre: f.nombre.value.trim() };
    msg.className = "mensaje error";
    if (d.descripcion.length < 3) { msg.textContent = "Escribe una descripción (mínimo 3 caracteres)."; return; }
    if (!ubic) { msg.textContent = "Elige la ubicación con el GPS o con un clic en el mapa."; return; }
    btn.disabled = true; msg.className = "mensaje"; msg.textContent = "Guardando…";
    var feat = { type: "Feature", geometry: { type: "Point", coordinates: [ubic.lon, ubic.lat] },
      properties: { categoria: d.categoria, descripcion: d.descripcion, responsable: d.nombre || (sesion && sesion.nombre) || "Anónimo", creado: new Date().toISOString() } };
    var p = VIVO
      ? rpc("registrar_aporte", { p_categoria: d.categoria, p_descripcion: d.descripcion, p_nombre: d.nombre, p_lat: ubic.lat, p_lon: ubic.lon, p_precision: ubic.precision })
          .then(function (id) { feat.properties.id = id; })
      : new Promise(function (ok) {
          feat.properties.id = "local-" + Date.now();
          var arr = aportesLocales(); arr.unshift(feat); localStorage.setItem("gp_aportes_demo", JSON.stringify(arr)); ok();
        });
    p.then(function () {
      ubicarAporte(feat);
      datos.aportes.features.unshift(feat); capas.aportes.addData(feat);
      msg.className = "mensaje ok"; msg.textContent = VIVO ? "✓ Aporte guardado en PostGIS." : "✓ Aporte guardado (modo demo, en este navegador).";
      f.reset(); f.nombre.value = d.nombre; ubic = null;
      if (marcaUbic) { map.removeLayer(marcaUbic); marcaUbic = null; }
      $("coords-aporte").textContent = "Sin ubicación seleccionada.";
      indicadores(); listaAportes();
    }).catch(function (e) { msg.className = "mensaje error"; msg.textContent = "No se pudo guardar: " + e.message; })
      .finally(function () { btn.disabled = false; });
  });

  /* =====================================================================
     12. CÓDIGO QR
     ===================================================================== */
  function qrMatriz(texto) {
    if (typeof qrcode === "undefined") throw new Error("No se cargó la librería de QR.");
    var q = qrcode(0, "M"); q.addData(texto); q.make(); return q;
  }
  function qrCanvas(texto, px) {
    var q = qrMatriz(texto), n = q.getModuleCount(), margen = 4, celda = Math.floor(px / (n + margen * 2));
    var c = document.createElement("canvas"); c.width = c.height = celda * (n + margen * 2);
    var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.fillStyle = "#0b0f17";
    for (var r = 0; r < n; r++) for (var k = 0; k < n; k++) if (q.isDark(r, k)) g.fillRect((k + margen) * celda, (r + margen) * celda, celda, celda);
    return c;
  }
  var dlgQR = $("dlg-qr");
  $("btn-qr").addEventListener("click", function () {
    var url = urlCompartir();
    $("qr-url").value = url;
    try {
      var img = new Image(); img.alt = "Código QR del geoportal"; img.src = qrCanvas(url, 660).toDataURL("image/png");
      $("qr-img").innerHTML = ""; $("qr-img").appendChild(img);
    } catch (e) { $("qr-img").textContent = e.message; }
    dlgQR.showModal();
  });
  $("btn-copiar").addEventListener("click", function () {
    var b = this;
    navigator.clipboard.writeText($("qr-url").value).then(function () { b.textContent = "¡Copiado!"; setTimeout(function () { b.textContent = "Copiar enlace"; }, 1500); });
  });
  $("btn-qr-png").addEventListener("click", function () {
    descargar(qrCanvas(urlCompartir(), 1200).toDataURL("image/png"), "geoportal-qr.png");
  });
  function descargar(href, nombre) {
    var a = document.createElement("a"); a.href = href; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
  }

  /* =====================================================================
     13. EXPORTAR LÁMINA (PDF A4 o PNG) CON LOS FILTROS ACTUALES
     ===================================================================== */
  var dlgExp = $("dlg-exportar"), expFormato = "pdf", expDpi = 300;
  $$("#exp-formato button").forEach(function (b) { b.addEventListener("click", function () { expFormato = b.dataset.v; $$("#exp-formato button").forEach(function (x) { x.classList.toggle("activo", x === b); }); }); });
  $$("#exp-res button").forEach(function (b) { b.addEventListener("click", function () { expDpi = +b.dataset.v; $$("#exp-res button").forEach(function (x) { x.classList.toggle("activo", x === b); }); }); });
  $("btn-exportar").addEventListener("click", function () {
    $("exp-titulo").value = "Red vial estatal — " + (nivel() ? nombreSel(nivel()) + (nivel() > 1 ? ", " + nombreSel(1) : "") : "Ecuador");
    $("msg-exportar").textContent = "";
    dlgExp.showModal();
  });

  function cargarScript(src, global) {
    if (window[global]) return Promise.resolve();
    return new Promise(function (ok, mal) {
      var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = function () { mal(new Error("No se pudo cargar " + src)); };
      document.head.appendChild(s);
    });
  }
  function esperarTeselas(timeout) {
    return new Promise(function (ok) {
      var listo = false, fin = function () { if (!listo) { listo = true; setTimeout(ok, 350); } };
      if (capaBase && !capaBase.isLoading()) fin(); else if (capaBase) capaBase.once("load", fin);
      setTimeout(fin, timeout || 9000);
    });
  }

  $("btn-generar").addEventListener("click", function () {
    var btn = this, msg = $("msg-exportar");
    btn.disabled = true; msg.className = "mensaje"; msg.textContent = "Preparando librerías…";
    Promise.all([
      cargarScript("https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js", "html2canvas"),
      expFormato === "pdf" ? cargarScript("https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js", "jspdf") : null
    ]).then(function () {
      msg.textContent = "Dibujando el mapa en alta resolución…";
      return generarLamina($("exp-titulo").value.trim() || "Geoportal Ecuador", expDpi);
    }).then(function (lienzoFinal) {
      var nombre = "geoportal-" + (codSel() || "ecuador") + "-" + new Date().toISOString().slice(0, 10);
      if (expFormato === "pdf") {
        var pdf = new window.jspdf.jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
        pdf.addImage(lienzoFinal.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 297, 210);
        pdf.setProperties({ title: $("exp-titulo").value, creator: cfg.titulo });
        pdf.save(nombre + ".pdf");
      } else {
        descargar(lienzoFinal.toDataURL("image/png"), nombre + ".png");
      }
      msg.className = "mensaje ok"; msg.textContent = "✓ Lámina generada (" + lienzoFinal.width + " × " + lienzoFinal.height + " px).";
    }).catch(function (e) {
      console.error(e);
      msg.className = "mensaje error"; msg.textContent = "No se pudo generar: " + e.message;
    }).finally(function () { btn.disabled = false; });
  });

  function generarLamina(titulo, dpi) {
    var W = Math.round(297 / 25.4 * dpi), H = Math.round(210 / 25.4 * dpi), u = W / 297;   // u = px por mm
    var m = 10 * u, cab = 24 * u, pie = 12 * u, colDer = 78 * u;
    var marco = { x: m, y: cab + 4 * u, w: W - 2 * m - colDer - 6 * u, h: H - cab - pie - 8 * u };

    // 1) Redimensiona temporalmente el mapa al tamaño del marco y lo dibuja a 2× para nitidez
    var el = map.getContainer(), guardado = { c: map.getCenter(), z: map.getZoom(), css: el.getAttribute("style") || "", retina: L.Browser.retina };
    var escala = 2, cssW = Math.round(marco.w / escala), cssH = Math.round(marco.h / escala);
    var overlay = $("capa-estado");
    $("tarjeta-estado").classList.remove("error");
    $("estado-titulo").textContent = "Generando la lámina…"; $("estado-texto").textContent = "Descargando teselas en alta resolución.";
    overlay.classList.remove("oculto");
    L.Browser.retina = true;
    el.style.cssText = "position:fixed;left:0;top:0;width:" + cssW + "px;height:" + cssH + "px;";
    document.body.classList.add("exportando");
    map.invalidateSize({ pan: false });
    var f = featureSel();
    var b = f ? L.geoJSON(f).getBounds() : L.latLngBounds([[-5.0, -81.1], [1.45, -75.2]]);
    map.fitBounds(b, { padding: [14, 14], animate: false });   // moveend redibuja los lienzos a 2×

    var restaurar = function () {
      L.Browser.retina = guardado.retina;
      el.setAttribute("style", guardado.css);
      document.body.classList.remove("exportando");
      map.invalidateSize({ pan: false });
      map.setView(guardado.c, guardado.z, { animate: false });
      overlay.classList.add("oculto");
    };

    return esperarTeselas(10000).then(function () {
      var zoom = map.getZoom(), centro = map.getCenter();
      return window.html2canvas(el, {
        useCORS: true, scale: escala, backgroundColor: "#0e1420", logging: false,
        ignoreElements: function (n) { return n.classList && n.classList.contains("leaflet-control-container"); }
      }).then(function (imgMapa) { return { img: imgMapa, zoom: zoom, centro: centro }; });
    }).then(function (r) {
      restaurar();
      return componer(r, titulo, W, H, u, m, cab, pie, colDer, marco, escala);
    }, function (e) { restaurar(); throw e; });
  }

  function componer(r, titulo, W, H, u, m, cab, pie, colDer, marco, escala) {
    var c = document.createElement("canvas"); c.width = W; c.height = H;
    var g = c.getContext("2d"), fuente = 'system-ui, -apple-system, "Segoe UI", sans-serif';
    var txt = function (t, x, y, tam, color, peso, alin) {
      g.font = (peso || 400) + " " + tam + "px " + fuente; g.fillStyle = color || "#191919"; g.textAlign = alin || "left"; g.fillText(t, x, y);
    };
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, W, H);

    // Encabezado
    g.fillStyle = "#0b0f17"; g.fillRect(0, 0, W, cab);
    g.fillStyle = "#338ced"; g.fillRect(0, cab - 1.2 * u, W, 1.2 * u);
    txt(titulo, m, 11 * u, 6.2 * u, "#ffffff", 700);
    var filtros = ["Ámbito: " + (nivel() ? [1, 2, 3].slice(0, nivel()).map(nombreSel).join(" › ") : "Ecuador")];
    var off = Object.keys(estadosOn).filter(function (k) { return !estadosOn[k]; });
    filtros.push("Estado vial: " + (off.length ? Object.keys(estadosOn).filter(function (k) { return estadosOn[k]; }).join(", ") : "todos"));
    filtros.push("Jerarquía: " + (jerarquia || "todas"));
    filtros.push("Coropleta: " + ($("f-tema").selectedOptions[0] || {}).text);
    var fOff = FASES.filter(function (f) { return !fasesOn[f.k]; });
    if (riesgoListo && map.hasLayer(capas.eventos) && fOff.length) filtros.push("Alertas: " + FASES.filter(function (f) { return fasesOn[f.k]; }).map(function (f) { return f.k.toLowerCase(); }).join(", "));
    if (riesgoListo && map.hasLayer(capas.siniestros) && (mesSin || gravedad)) filtros.push("Siniestros: " + (mesSin ? MESES[mesSin - 1] : "ene–oct") + (gravedad === "fatal" ? ", con fallecidos" : gravedad === "heridos" ? ", con lesionados" : ""));
    txt(filtros.join("   ·   "), m, 18.5 * u, 3.1 * u, "#9aa3b2");
    txt(cfg.titulo + " · " + new Date().toLocaleDateString("es-EC", { day: "2-digit", month: "long", year: "numeric" }), W - m, 11 * u, 3.3 * u, "#ffffff", 600, "right");
    txt(cfg.institucion || "", W - m, 18.5 * u, 2.9 * u, "#9aa3b2", 400, "right");

    // Mapa (recorte centrado para llenar el marco)
    var img = r.img, k = Math.max(marco.w / img.width, marco.h / img.height);
    var sw = marco.w / k, sh = marco.h / k, sx = (img.width - sw) / 2, sy = (img.height - sh) / 2;
    g.drawImage(img, sx, sy, sw, sh, marco.x, marco.y, marco.w, marco.h);
    g.strokeStyle = "#191919"; g.lineWidth = 0.35 * u; g.strokeRect(marco.x, marco.y, marco.w, marco.h);

    // Norte
    var nx = marco.x + marco.w - 12 * u, ny = marco.y + 8 * u;
    g.fillStyle = "rgba(255,255,255,.92)"; g.beginPath(); g.arc(nx, ny + 3 * u, 7 * u, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#191919"; g.beginPath(); g.moveTo(nx, ny - 2 * u); g.lineTo(nx + 3 * u, ny + 6 * u); g.lineTo(nx, ny + 4 * u); g.lineTo(nx - 3 * u, ny + 6 * u); g.closePath(); g.fill();
    txt("N", nx, ny + 9.3 * u, 2.6 * u, "#191919", 700, "center");

    // Escala gráfica (metros por píxel del mapa capturado)
    var mpp = 40075016.686 * Math.cos(r.centro.lat * Math.PI / 180) / (256 * Math.pow(2, r.zoom)) / escala * (1 / k) * 1;
    var maxM = mpp * 50 * u, pasos = [1, 2, 5], dist = 1;
    for (var e = 0; e < 8; e++) pasos.forEach(function (p) { var d = p * Math.pow(10, e); if (d <= maxM) dist = d; });
    var largo = dist / mpp, bx = marco.x + 6 * u, by = marco.y + marco.h - 8 * u;
    g.fillStyle = "rgba(255,255,255,.92)"; g.fillRect(bx - 3 * u, by - 6 * u, largo + 6 * u + 14 * u, 10 * u);
    g.fillStyle = "#191919"; g.fillRect(bx, by, largo / 2, 1.4 * u); g.strokeStyle = "#191919"; g.lineWidth = 0.3 * u; g.strokeRect(bx, by, largo, 1.4 * u);
    txt("0", bx, by - 1.2 * u, 2.4 * u, "#191919", 500, "center");
    txt(dist >= 1000 ? fmt0.format(dist / 1000) + " km" : fmt0.format(dist) + " m", bx + largo, by - 1.2 * u, 2.4 * u, "#191919", 500, "center");

    // Columna derecha: indicadores
    var x0 = W - m - colDer, y = cab + 8 * u;
    txt("INDICADORES", x0, y, 2.6 * u, "#666666", 700); y += 3 * u;
    var kp = ultimo.kpis || [], anchoK = (colDer - 3 * u) / 2, altoK = 14 * u;
    kp.forEach(function (kk, i) {
      var cx = x0 + (i % 2) * (anchoK + 3 * u), cy = y + Math.floor(i / 2) * (altoK + 2.4 * u);
      g.fillStyle = "#f4f6f9"; g.fillRect(cx, cy, anchoK, altoK);
      g.fillStyle = kk.k; g.fillRect(cx, cy, 0.9 * u, altoK);
      var val = (kk.dec ? fmt1 : fmt0).format(kk.v || 0) + (kk.suf ? kk.suf : "");
      txt(val, cx + 3 * u, cy + 6.3 * u, (val.length > 14 ? 3.4 : 4.2) * u, "#191919", 700);
      txt(kk.et, cx + 3 * u, cy + 10.2 * u, 2.4 * u, "#666666", 500);
      if (kk.extra) txt(kk.extra.length > 34 ? kk.extra.slice(0, 33) + "…" : kk.extra, cx + 3 * u, cy + 12.8 * u, 1.9 * u, "#8a8f99");
    });
    y += Math.ceil(kp.length / 2) * (altoK + 2.4 * u) + 4 * u;

    // Leyenda
    txt("LEYENDA", x0, y, 2.6 * u, "#666666", 700); y += 4.5 * u;
    ESTADOS.forEach(function (es, i) {
      var lx = x0 + (i % 2) * (colDer / 2), ly = y + Math.floor(i / 2) * 5 * u;
      g.strokeStyle = es.color; g.lineWidth = 1.1 * u; g.lineCap = "round";
      g.beginPath(); g.moveTo(lx, ly - 0.8 * u); g.lineTo(lx + 7 * u, ly - 0.8 * u); g.stroke();
      txt("Vía en estado " + es.et.toLowerCase(), lx + 9 * u, ly, 2.4 * u, "#191919");
    });
    y += 10.5 * u;
    if (tema === "densidad" || tema === "buen_estado") {
      var cw = colDer / RAMPA.length;
      RAMPA.forEach(function (col, i) { g.fillStyle = col; g.fillRect(x0 + i * cw, y - 2.5 * u, cw, 3 * u); });
      var cc = cortes[tema], suf = tema === "densidad" ? "" : "%";
      txt(fmt1.format(cc[0]) + suf, x0, y + 3.6 * u, 2.1 * u, "#666666");
      txt("≥ " + fmt1.format(cc[4]) + suf, x0 + colDer, y + 3.6 * u, 2.1 * u, "#666666", 400, "right");
      txt(tema === "densidad" ? "Densidad vial (km/100 km²)" : "% de vías en buen estado", x0 + colDer / 2, y + 3.6 * u, 2.1 * u, "#666666", 600, "center");
      y += 8 * u;
    } else if (tema === "tipo") {
      [["#338ced", "Cabecera cantonal"], ["#e76624", "Parroquia rural"]].forEach(function (t, i) {
        g.fillStyle = t[0]; g.fillRect(x0 + i * colDer / 2, y - 2.5 * u, 3 * u, 3 * u); txt(t[1], x0 + i * colDer / 2 + 4.5 * u, y, 2.4 * u, "#191919");
      });
      y += 6 * u;
    }
    g.strokeStyle = "#6aabf1"; g.lineWidth = 0.6 * u; g.strokeRect(x0, y - 2.6 * u, 7 * u, 3 * u);
    txt("Límite seleccionado", x0 + 9 * u, y, 2.4 * u, "#191919");
    g.fillStyle = "#ee7fac"; g.beginPath(); g.arc(x0 + colDer / 2 + 2 * u, y - 1 * u, 1.3 * u, 0, Math.PI * 2); g.fill();
    txt("Aporte ciudadano", x0 + colDer / 2 + 5 * u, y, 2.4 * u, "#191919");
    var punto = function (px, py, relleno, borde) {
      g.beginPath(); g.arc(px, py, 1.3 * u, 0, Math.PI * 2); g.fillStyle = relleno; g.fill();
      if (borde) { g.strokeStyle = borde; g.lineWidth = 0.45 * u; g.stroke(); }
    };
    var icono = function (k, cx, cy, tinta) {
      var kk = 1.9 * u / 24; g.save(); g.translate(cx - 12 * kk, cy - 12 * kk); g.scale(kk, kk);
      g.lineWidth = 2.6; g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = tinta; g.stroke(new Path2D(GLIFOS[k].d)); g.restore();
    };
    if (riesgoListo && map.hasLayer(capas.eventos)) {
      y += 5.5 * u;
      txt("Tipo de evento (ícono):", x0, y, 2.3 * u, "#191919", 600); y += 4.6 * u;
      ["inundacion", "deslizamiento", "lluvia", "erosion", "vendaval", "aluvion", "hundimiento", "tormenta"].forEach(function (k, i) {
        var lx = x0 + (i % 4) * colDer / 4, ly = y + Math.floor(i / 4) * 4.6 * u;
        g.beginPath(); g.arc(lx + 1.6 * u, ly - 1 * u, 1.6 * u, 0, Math.PI * 2); g.fillStyle = "#f0f0f0"; g.fill(); g.strokeStyle = "#999"; g.lineWidth = 0.15 * u; g.stroke();
        icono(k, lx + 1.6 * u, ly - 1 * u, "#191919");
        txt(GLIFOS[k].et.split(" ")[0], lx + 4 * u, ly, 2.1 * u, "#191919");
      });
      y += 10 * u;
      txt("Eventos 2026 según alerta vigente:", x0, y, 2.3 * u, "#191919", 600); y += 4.2 * u;
      FASES.forEach(function (f, i) {
        var lx = x0 + i * colDer / 4;
        punto(lx + 1.3 * u, y - 1 * u, f.color, "#333333");
        txt(f.k, lx + 4 * u, y, 2.3 * u, "#191919");
      });
    }
    if (riesgoListo && map.hasLayer(capas.siniestros)) {
      y += 5.5 * u;
      punto(x0 + 1.3 * u, y - 1 * u, COLOR_SINI);
      txt("Siniestro de tránsito", x0 + 4 * u, y, 2.4 * u, "#191919");
      punto(x0 + colDer / 2 + 2 * u, y - 1 * u, "#ffffff", COLOR_SINI); icono("auto", x0 + colDer / 2 + 2 * u, y - 1 * u, "#0b4f6c");
      txt("Con fallecidos", x0 + colDer / 2 + 5 * u, y, 2.4 * u, "#191919");
    }

    // QR al geoportal con los mismos filtros
    var qrTam = 26 * u, qx = W - m - qrTam, qy = H - pie - qrTam - 2 * u;
    // Leyenda de las capas temáticas encendidas: dentro del mapa, abajo a la derecha
    var lt = tematicas ? tematicas.leyenda() : [];
    if (lt.length) {
      var filasT = [], previa = "";
      lt.forEach(function (l) { if (l.capa !== previa) { filasT.push({ t: l.capa }); previa = l.capa; } filasT.push(l); });
      var porCol = Math.max(8, Math.min(26, Math.ceil(filasT.length / Math.ceil(filasT.length / 26)))), nCol = Math.min(3, Math.ceil(filasT.length / porCol));
      var af = 3.7 * u, ac = 56 * u, bw = nCol * ac + 4 * u, bh = Math.min(porCol, filasT.length) * af + 5 * u;
      var lx0 = marco.x + marco.w - bw - 3 * u, ly0 = marco.y + marco.h - bh - 3 * u;
      g.fillStyle = "rgba(255,255,255,.93)"; g.fillRect(lx0, ly0, bw, bh);
      filasT.slice(0, porCol * nCol).forEach(function (l, i) {
        var fx = lx0 + 3 * u + Math.floor(i / porCol) * ac, fy = ly0 + 5 * u + (i % porCol) * af;
        if (l.t) { txt(l.t.length > 42 ? l.t.slice(0, 41) + "…" : l.t, fx, fy, 2.2 * u, "#191919", 700); return; }
        g.fillStyle = l.color; g.strokeStyle = "#666666"; g.lineWidth = 0.12 * u;
        if (l.forma === "pt") { g.beginPath(); g.arc(fx + 1.5 * u, fy - 0.8 * u, 1.1 * u, 0, Math.PI * 2); g.fill(); g.stroke(); }
        else if (l.forma === "ln") g.fillRect(fx, fy - 1.2 * u, 3.2 * u, 0.8 * u);
        else { g.fillRect(fx, fy - 1.9 * u, 3 * u, 2.2 * u); g.strokeRect(fx, fy - 1.9 * u, 3 * u, 2.2 * u); }
        txt(l.et, fx + 4.4 * u, fy, 2.1 * u, "#333333");
      });
    }
    try { g.drawImage(qrCanvas(urlCompartir(), Math.round(qrTam)), qx, qy, qrTam, qrTam); } catch (e) { /* sin QR */ }
    txt("Abre este mapa", qx - 3 * u, qy + 9 * u, 2.8 * u, "#191919", 700, "right");
    txt("en tu celular con", qx - 3 * u, qy + 13 * u, 2.4 * u, "#666666", 400, "right");
    txt("los mismos filtros", qx - 3 * u, qy + 16.5 * u, 2.4 * u, "#666666", 400, "right");

    // Pie
    g.fillStyle = "#e7e7e7"; g.fillRect(m, H - pie, W - 2 * m, 0.25 * u);
    txt("Fuentes: " + (cfg.fuentes || ""), m, H - pie + 5 * u, 2.3 * u, "#666666");
    txt("Sistema de referencia: WGS84 (EPSG:4326) · Realizado por: " + (cfg.autor || (sesion ? sesion.nombre : "usuario público")) + " · " + location.host, m, H - pie + 8.6 * u, 2.3 * u, "#666666");
    return c;
  }

  /* =====================================================================
     14. PESTAÑAS, PANELES Y ARRANQUE
     ===================================================================== */
  $$(".pestanas button").forEach(function (b) {
    b.addEventListener("click", function () {
      $$(".pestanas button").forEach(function (x) { x.classList.toggle("activa", x === b); });
      $$("#panel-izq .tab").forEach(function (t) { t.classList.toggle("activa", t.id === "tab-" + b.dataset.tab); });
      if (b.dataset.tab === "admin") { pintarVisitas(); cargarAdmin(); }
    });
  });
  $("btn-plegar").addEventListener("click", function () {
    var p = $("panel-der"); p.classList.toggle("plegado");
    document.body.classList.toggle("der-plegado", p.classList.contains("plegado"));
  });
  $("btn-movil-panel").addEventListener("click", function () { $("panel-der").classList.remove("abierto"); $("panel-izq").classList.toggle("abierto"); });
  $("btn-movil-ind").addEventListener("click", function () { $("panel-izq").classList.remove("abierto"); $("panel-der").classList.remove("plegado"); $("panel-der").classList.toggle("abierto"); });
  $$("[data-cerrar]").forEach(function (b) { b.addEventListener("click", function () { b.closest("dialog").close(); }); });
  $$("dialog").forEach(function (d) { d.addEventListener("click", function (e) { if (e.target === d) d.close(); }); });

  var baseInicial = leerHash();
  $$("#f-estado input").forEach(function (c) { c.checked = estadosOn[c.value] !== false; });
  $$("#f-jer button").forEach(function (x) { x.classList.toggle("activo", x.dataset.v === jerarquia); });
  $("f-tema").value = tema;
  $$("#f-grav button").forEach(function (x) { x.classList.toggle("activo", x.dataset.v === gravedad); });
  ponerBase(baseInicial);
  if (esMovil()) { $("panel-der").classList.add("plegado"); }

  // Resumen "Acerca del geoportal": botón ⓘ y apertura automática en la primera visita
  var dlgAcerca = $("dlg-acerca");
  $("btn-acerca").addEventListener("click", function () { dlgAcerca.showModal(); });
  function primeraVisita() {
    var vista = false;
    try { vista = !!localStorage.getItem("gp_acerca"); localStorage.setItem("gp_acerca", "1"); } catch (e) { vista = true; }
    if (!vista && !document.querySelector("dialog[open]")) dlgAcerca.showModal();
  }

  cargar().then(function () {
    crearCapas();
    aplicar();
    pintarSesion();
    programarRefresco();
    $("capa-estado").classList.add("oculto");
    registrarVisita();
    cargarRiesgos();
    if (window.GeoTematicas) {
      tematicas = window.GeoTematicas({ map: map, esc: esc, tabla: tabla, IconoCanvas: IconoCanvas, GLIFOS: GLIFOS, POPUP: POPUP_RIESGO, lugarDe: lugarDe,
        enSel: enSel, codSel: codSel, cargarCapa: cargarTematica, guardar: guardarHash, modoClic: function () { return modoClic; } });
      tematicas.restaurar(temInicial);
    }
    setTimeout(primeraVisita, 700);
  }).catch(function (err) {
    console.error(err);
    fallo("No se pudieron cargar las capas", VIVO
      ? "Revisa SUPABASE_URL, la clave publicable y que exista la función capa_geojson (" + err.message + ")."
      : "Abre el geoportal desde un servidor (no como archivo). " + err.message);
  });
})();
