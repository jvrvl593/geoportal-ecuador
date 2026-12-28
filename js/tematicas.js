/* =====================================================================
   CAPAS TEMÁTICAS · salud, turismo, ambiente, amenazas y planificación
   Cada capa se descarga de Supabase solo cuando el visitante la enciende.
   Para agregar una capa: cárgala en capas_tematicas y descríbela en GRUPOS.
   ===================================================================== */
window.GeoTematicas = function (app) {
  "use strict";
  var map = app.map, esc = app.esc, tabla = app.tabla, IconoCanvas = app.IconoCanvas, GLIFOS = app.GLIFOS;
  var fmt0 = new Intl.NumberFormat("es-EC", { maximumFractionDigits: 0 }), fmt1 = new Intl.NumberFormat("es-EC", { maximumFractionDigits: 1 });

  // Iconografía de las capas nuevas (mismos trazos de línea de 24×24)
  var G = {
    hospital: { et: "Hospital", d: "M4 21V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16M2 21h20M12 6v7M8.5 9.5h7M10 21v-4h4v4" },
    cruz: { et: "Salud", d: "M9 3h6v6h6v6h-6v6H9v-6H3V9h6z" },
    escudo: { et: "Red BUPA", d: "M12 2l8 3.5v6c0 5-3.4 8.7-8 10.5-4.6-1.8-8-5.5-8-10.5v-6zM12 8v8M8 12h8" },
    cama: { et: "Alojamiento", d: "M3 19V6M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6M5.5 11a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0" },
    volcan: { et: "Volcán", d: "M2 20L9 9h6l7 11zM9 9l1.5 3L12 10l1.5 2L15 9M12 6V3M8.5 6L7 4M15.5 6L17 4" }
  };
  Object.keys(G).forEach(function (k) { GLIFOS[k] = G[k]; });

  // [texto, color] para cada clase
  var SALUD = { "Hospital": "#e03131", "Centro de salud": "#2f9e44", "Puesto de salud": "#7bd88f", "Otro servicio": "#adb5bd" };
  var ESTRELLAS = function (c) { var m = /^(\d)/.exec(c || ""); return m ? +m[1] : 0; };
  var ESTADO_VOLCAN = { "En erupción": "#e03131", "Activo": "#f76707", "Potencialmente activo": "#fcc419", "Extinto o dormido": "#868e96" };
  var CENIZA = [[0.1, "#e9ecef"], [0.3, "#ced4da"], [1, "#adb5bd"], [3, "#c9a227"], [10, "#d9730d"], [30, "#b5380f"], [100, "#7d1a1a"], [300, "#3d0c11"]];
  var PGA = ["#ffffb2", "#fee187", "#fec965", "#fdaa48", "#fc8d3c", "#f84f2b", "#d7191f"];
  var PELIGRO = { "Flujos piroclásticos, lava y proyectiles": "#e8590c", "Avalancha de escombros": "#9c36b5", "Caída de rocas": "#c2255c" };
  var SNAP = function (p) { return /marin/i.test(p.ambito) && !/terrestre/i.test(p.ambito) ? "#22b8cf" : /parque/i.test(p.cat) ? "#2b8a3e" : /refugio/i.test(p.cat) ? "#94d82d" : /ecol|biol|geobot|fauna/i.test(p.cat) ? "#37b24d" : "#b2f2bb"; };
  var PROF = function (km) { return km == null ? "#ced4da" : km < 70 ? "#ff6b6b" : km < 300 ? "#ffd43b" : "#4dabf7"; };
  function pga(p) { return Math.min(6, Math.max(0, Math.round(parseFloat(p.pga) * 10 - 0.1))); }
  function mm(v) { var c = CENIZA[0][1]; CENIZA.forEach(function (x) { if (v >= x[0]) c = x[1]; }); return c; }
  function relleno(color, op, borde, ancho) { return { fillColor: color, fillOpacity: op, color: borde || color, weight: ancho || 1, opacity: 0.9 }; }
  function borde(color, ancho) { return { color: color, weight: ancho, opacity: 0.95, fillColor: color, fillOpacity: 0.05 }; }
  function lin(c, w, d) { return { color: c, weight: w, opacity: 0.95, dashArray: d || null, fill: false }; }

  /* tipo: "punto" | "zona" | "linea" · est: estilo · ficha: [etiqueta, título, filas] · ley: leyenda [color, texto, forma] */
  var GRUPOS = [
    { id: "salud", nombre: "Salud", capas: [
      { k: "salud", nombre: "Establecimientos de salud (MSP y red pública)", tipo: "punto", glifo: function (p) { return p.clase === "Hospital" ? "hospital" : "cruz"; },
        color: function (p) { return SALUD[p.clase]; }, radio: function (p) { return p.clase === "Hospital" ? 8 : p.clase === "Centro de salud" ? 5.5 : 4.5; }, simple: function (p) { return p.clase !== "Hospital"; },
        ficha: function (p) { return [p.clase, p.nombre, [["Tipología", p.tipo], ["Nivel de atención", p.nivel], ["Institución", p.inst], ["Horario", p.horario], ["Dirección", p.dir], ["Parroquia", app.lugarDe(p.cod)],
          ["Distrito", p.distrito ? p.distrito + " · " + p.cz : ""], ["Unicódigo", p.uni], ["Fuente", "MSP · GeoSalud, abril 2026"]]]; },
        ley: Object.keys(SALUD).map(function (k) { return [SALUD[k], k, "pt"]; }) },
      { k: "bupa", nombre: "Red de emergencias BUPA", tipo: "punto", glifo: function () { return "escudo"; }, color: function () { return "#1c7ed6"; }, radio: function () { return 8.5; },
        ficha: function (p) { return ["Proveedor BUPA", p.nombre, [["Servicio", p.servicio], ["Dirección", p.dir], ["Teléfono", p.tel], ["Parroquia", app.lugarDe(p.cod)], ["Nota", "Los convenios cambian: confírmalo con BUPA."], ["Fuente", "BUPA · proveedores para emergencias"]]]; },
        ley: [["#1c7ed6", "Clínica u hospital de la red BUPA", "pt"]] }
    ] },
    { id: "turismo", nombre: "Turismo", capas: [
      { k: "alojamiento", nombre: "Alojamiento turístico (MINTUR)", tipo: "punto", glifo: function () { return "cama"; }, simple: function (p) { return ESTRELLAS(p.cat) < 4; },
        color: function (p) { var e = ESTRELLAS(p.cat); return e >= 4 ? "#ffd43b" : e >= 1 ? "#da77f2" : "#9775fa"; }, radio: function (p) { return ESTRELLAS(p.cat) >= 4 ? 7.5 : 4.5; },
        ficha: function (p) { return [p.clase, p.nombre, [["Categoría", p.cat], ["Dirección", p.dir], ["Parroquia", app.lugarDe(p.cod)], ["Fuente", "MINTUR · catastro, noviembre 2025"]]]; },
        ley: [["#ffd43b", "4 y 5 estrellas", "pt"], ["#da77f2", "1 a 3 estrellas", "pt"], ["#9775fa", "Categoría única", "pt"]] }
    ] },
    { id: "ambiente", nombre: "Ambiente", capas: [
      { k: "areas_protegidas", nombre: "Áreas protegidas (SNAP)", tipo: "zona", est: function (p) { return relleno(SNAP(p), 0.38, SNAP(p), 1.4); },
        ficha: function (p) { return ["Área protegida", p.nombre, [["Categoría", p.cat], ["Ámbito", p.ambito], ["Subsistema", p.sub], ["Superficie", fmt0.format(p.ha) + " ha"], ["Registro", p.reg], ["Fuente", "MAATE · SNAP, junio 2026"]]]; },
        ley: [["#2b8a3e", "Parque nacional"], ["#37b24d", "Reserva"], ["#94d82d", "Refugio de vida silvestre"], ["#b2f2bb", "Recreación y otras"], ["#22b8cf", "Área marina"]] }
    ] },
    { id: "volcanica", nombre: "Amenaza volcánica", capas: [
      { k: "volcanes", nombre: "Volcanes", tipo: "zona", est: function (p) { return relleno(ESTADO_VOLCAN[p.estado], 0.25, ESTADO_VOLCAN[p.estado], 1); }, marca: true,
        ficha: function (p) { return [p.estado, "Volcán " + p.nombre, [["Altura", p.alt ? fmt0.format(p.alt) + " m s. n. m." : ""], ["Alerta de la SNGR", p.alerta], ["Último informe", p.fecha], ["Última erupción", p.ult], ["Actividad", p.act], ["Fuente", "IG-EPN"]]]; },
        ley: Object.keys(ESTADO_VOLCAN).map(function (k) { return [ESTADO_VOLCAN[k], k, "pt"]; }) },
      { k: "ceniza", nombre: "Caída de ceniza", tipo: "zona", est: function (p) { return relleno(mm(p.mm), 0.4, mm(p.mm), 1); },
        opciones: { et: "Escenario eruptivo", v: "mayor", lista: [["mayor", "El mayor de cada volcán"], ["4", "Escenario 4"], ["3", "Escenario 3"], ["2", "Escenario 2"], ["1", "Escenario 1"]] },
        filtro: function (p, v) { return v === "mayor" ? p.mayor === 1 : String(p.esc) === v; },
        ficha: function (p) { return ["Caída de ceniza", "Volcán " + p.volcan, [["Espesor mínimo", fmt1.format(p.mm) + " mm"], ["Escenario", p.esc], ["IEV", p.iev], ["Fuente", "IG-EPN · mapa de peligros"]]]; },
        ley: CENIZA.map(function (c) { return [c[1], "≥ " + fmt1.format(c[0]) + " mm"]; }), nota: "Mapas publicados para Cotopaxi y Sumaco." },
      { k: "lahares", nombre: "Lahares (flujos de lodo)", tipo: "zona", est: function () { return relleno("#a0522d", 0.6, "#d08a5b", 1); },
        ficha: function (p) { return [p.peligro, "Volcán " + p.volcan, [["Escenario", p.esc], ["Probabilidad", p.prob], ["IEV", p.iev], ["Fuente", "IG-EPN · mapa de peligros"]]]; },
        ley: [["#a0522d", "Zona de posible lahar · 14 volcanes"]] },
      { k: "peligro_volcanico", nombre: "Peligros proximales y avalanchas", tipo: "zona", est: function (p) { return relleno(PELIGRO[p.peligro], 0.28, PELIGRO[p.peligro], 1.2); },
        ficha: function (p) { return ["Peligro volcánico", "Volcán " + p.volcan, [["Peligro", p.peligro], ["Escenario", p.esc], ["Probabilidad", p.prob], ["IEV", p.iev], ["Fuente", "IG-EPN · mapa de peligros"]]]; },
        ley: Object.keys(PELIGRO).map(function (k) { return [PELIGRO[k], k]; }) }
    ] },
    { id: "sismica", nombre: "Amenaza sísmica y geológica", capas: [
      { k: "sismos", nombre: "Sismos (1901–2026)", tipo: "punto", color: function (p) { return PROF(p.prof); }, radio: function (p) { return Math.max(1.6, Math.pow(1.62, p.mag - 3) * 1.5); }, simple: function () { return true; }, op: 0.6,
        opciones: { et: "Magnitud mínima", v: "4", lista: [["3", "M 3 o más"], ["4", "M 4 o más"], ["5", "M 5 o más"], ["6", "M 6 o más"], ["7", "M 7 o más"]] },
        filtro: function (p, v) { return p.mag >= +v; },
        ficha: function (p) { return ["Sismo", "Magnitud " + fmt1.format(p.mag), [["Fecha y hora", p.f], ["Profundidad", p.prof != null ? fmt0.format(p.prof) + " km" : ""], ["Parroquia", p.cod ? app.lugarDe(p.cod) : "Mar o fuera del país"], ["Fuente", "IG-EPN · catálogo sísmico"]]]; },
        ley: [["#ff6b6b", "Superficial (< 70 km)", "pt"], ["#ffd43b", "Intermedio (70–300 km)", "pt"], ["#4dabf7", "Profundo (> 300 km)", "pt"]], nota: "El tamaño del círculo indica la magnitud." },
      { k: "peligro_sismico", nombre: "Peligro sísmico (aceleración)", tipo: "zona", est: function (p) { var c = PGA[pga(p)]; return relleno(c, 0.58, c, 0.6); },
        ficha: function (p) { return ["Peligro sísmico", "Aceleración " + String(p.pga).replace(/\./g, ",") + " g", [["Período de retorno", "475 años (10 % en 50 años)"], ["Fuente", "IG-EPN"]]]; },
        ley: [[PGA[0], "0,05–0,10 g"], [PGA[1], "0,11–0,20 g"], [PGA[2], "0,21–0,30 g"], [PGA[3], "0,31–0,40 g"], [PGA[4], "0,41–0,50 g"], [PGA[5], "0,51–0,60 g"], [PGA[6], "0,60–0,70 g"]] },
      { k: "fallas_tectonicas", nombre: "Fallas tectónicas activas", tipo: "linea", est: function (p) { return p.mov === "Subducción" ? lin("#ff2e63", 3.4) : p.mod ? lin("#ff922b", 3) : lin("#ff2e63", 1.8); },
        ficha: function (p) { return ["Falla activa", p.nombre || "Falla sin nombre", [["Movimiento", p.mov], ["Magnitud máxima", p.mmax ? fmt1.format(p.mmax) : ""], ["Fuente", p.fte]]]; },
        ley: [["#ff2e63", "Falla activa (trazo grueso: subducción)", "ln"], ["#ff922b", "Modelo del IG-EPN", "ln"]] },
      { k: "fallas_geologicas", nombre: "Fallas geológicas", tipo: "linea", est: function (p) { return p.reg ? lin("#e599f7", 2) : lin("#b197fc", 1, "5 3"); },
        ficha: function (p) { return ["Falla geológica", p.nombre || p.desc || "Sin nombre", [["Descripción", p.nombre ? p.desc : ""], ["Fuente", p.fte]]]; },
        ley: [["#e599f7", "Falla regional (todo el país)", "ln"], ["#b197fc", "Falla de detalle 1:100 000 (sur del país)", "ln"]] }
    ] },
    { id: "planificacion", nombre: "Planificación y desconcentración", capas: [
      { k: "zonas", nombre: "Coordinaciones zonales", tipo: "zona", est: function () { return borde("#ffa94d", 3.2); },
        ficha: function (p) { return ["Zona " + p.z, p.nombre, [["Ámbito", p.ambito], ["Distritos", p.ndis], ["Circuitos", p.ncir], ["Subcircuitos", p.nsub], ["Superficie", fmt0.format(p.km2) + " km²"]]]; }, ley: [["#ffa94d", "Coordinación zonal (9)", "ln"]] },
      { k: "distritos", nombre: "Distritos", tipo: "zona", est: function () { return borde("#63e6be", 2); },
        ficha: function (p) { return ["Distrito " + p.codigo, p.nombre, [["Coordinación", p.cz], ["Jurisdicción", p.prov], ["Circuitos", p.ncir], ["Subcircuitos", p.nsub], ["Superficie", fmt1.format(p.km2) + " km²"]]]; }, ley: [["#63e6be", "Distrito (140)", "ln"]] },
      { k: "circuitos", nombre: "Circuitos", tipo: "zona", est: function () { return borde("#74c0fc", 1.2); },
        ficha: function (p) { return ["Circuito " + p.codigo, p.nombre, [["Distrito", p.distrito], ["Coordinación", p.cz], ["Cantón", p.canton + " · " + p.prov], ["Subcircuitos", p.nsub], ["Superficie", fmt1.format(p.km2) + " km²"]]]; }, ley: [["#74c0fc", "Circuito (1.134)", "ln"]] },
      { k: "subcircuitos", nombre: "Subcircuitos", tipo: "zona", est: function () { return borde("#faa2c1", 0.8); },
        ficha: function (p) { return ["Subcircuito " + p.codigo, p.nombre, [["Circuito", p.circuito], ["Distrito", p.distrito], ["Coordinación", p.cz], ["Cantón", p.canton + " · " + p.prov], ["Superficie", fmt1.format(p.km2) + " km²"]]]; }, ley: [["#faa2c1", "Subcircuito (1.871)", "ln"]] }
    ] }
  ];
  var DEF = {}, estado = {};
  GRUPOS.forEach(function (g) { g.capas.forEach(function (c) { DEF[c.k] = c; estado[c.k] = { on: false, fc: null, capa: null, op: c.opciones ? c.opciones.v : null }; }); });

  // Orden de dibujo: peligros abajo, límites, líneas y puntos arriba
  var PANES = { peligro_sismico: 413, areas_protegidas: 413, ceniza: 414, peligro_volcanico: 414, lahares: 416, volcanes: 423, subcircuitos: 417, circuitos: 418, distritos: 419, zonas: 421,
    fallas_geologicas: 424, fallas_tectonicas: 425, sismos: 431, alojamiento: 432, salud: 434, bupa: 435 };
  var lienzo = {};
  function pane(k) {
    if (!lienzo[k]) { map.createPane("t-" + k).style.zIndex = PANES[k]; lienzo[k] = L.canvas({ pane: "t-" + k, padding: 0.3 }); }
    return "t-" + k;
  }

  function simbolo(l) {
    var c = l[0];
    return l[2] === "pt" ? '<i class="pt" style="background:' + c + '"></i>' : l[2] === "ln" ? '<i class="ln" style="background:' + c + '"></i>' : '<i style="background:' + c + '"></i>';
  }

  /* ---------- Panel: grupos plegables ---------- */
  var cont = document.getElementById("grupos-tematicos");
  cont.innerHTML = GRUPOS.map(function (g) {
    return '<details class="grupo" data-g="' + g.id + '"><summary><span>' + esc(g.nombre) + '</span><em></em></summary><div class="capas">' + g.capas.map(function (c) {
      return '<label class="capa"><input type="checkbox" data-tem="' + c.k + '"><span class="sw"></span><span class="nom">' + esc(c.nombre) + '</span><b class="cuenta" data-n="' + c.k + '"></b></label>' +
        '<div class="detalle-capa" data-d="' + c.k + '" hidden>' +
        (c.opciones ? '<label class="campo">' + esc(c.opciones.et) + '<select data-o="' + c.k + '">' + c.opciones.lista.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === c.opciones.v ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") + "</select></label>" : "") +
        '<div class="leyenda-tema ley-tem">' + c.ley.map(function (l) { return '<div class="ley-item">' + simbolo(l) + esc(l[1]) + "</div>"; }).join("") + "</div>" +
        (c.nota ? '<p class="pista">' + esc(c.nota) + "</p>" : "") + "</div>";
    }).join("") + "</div></details>";
  }).join("");
  function q(s) { return cont.querySelector(s); }

  function visible(c, p) { return (!c.filtro || c.filtro(p, estado[c.k].op)) && (c.tipo !== "punto" || app.enSel(p.cod)); }

  function construir(c) {
    var pn = pane(c.k), r = lienzo[c.k], grupo = L.layerGroup();
    var popup = function (f, l) {
      l.bindPopup(function () {
        var p = f.properties, d = c.ficha(p), col = c.color ? c.color(p) : c.est(p).fillColor || c.est(p).color;
        return '<div class="ficha"><span class="estado-tag" style="background:' + col + ';color:' + tinta(col) + '">' + esc(d[0]) + "</span><h4>" + esc(d[1]) + "</h4>" + tabla(d[2]) + "</div>";
      }, app.POPUP);
      l.on("click", function (e) { if (!app.modoClic()) L.DomEvent.stopPropagation(e); });
    };
    grupo.pintar = function () {
      grupo.clearLayers();
      var fs = estado[c.k].fc.features.filter(function (f) { return visible(c, f.properties); });
      L.geoJSON({ type: "FeatureCollection", features: fs }, {
        pane: pn, onEachFeature: popup,
        style: c.est ? function (f) { var s = c.est(f.properties); s.renderer = r; return s; } : undefined,
        pointToLayer: function (f, ll) {
          var p = f.properties, col = c.color(p);
          if (c.simple && c.simple(p)) return L.circleMarker(ll, { renderer: r, radius: c.radio(p), color: "rgba(10,12,18,.7)", weight: 0.8, fillColor: col, fillOpacity: c.op || 0.95 });
          return new IconoCanvas(ll, { renderer: r, radius: c.radio(p), color: "rgba(10,12,18,.85)", fillColor: col, tinta: tinta(col), glifo: c.glifo(p) });
        }
      }).addTo(grupo);
      if (c.marca) fs.forEach(function (f) {        // volcanes: ícono en la cumbre
        var xy = f.properties.pto.split(","), col = ESTADO_VOLCAN[f.properties.estado], act = f.properties.estado !== "Extinto o dormido";
        var m = act ? new IconoCanvas([+xy[1], +xy[0]], { renderer: r, radius: 9, color: "rgba(10,12,18,.85)", fillColor: col, tinta: tinta(col), glifo: "volcan" })
          : L.circleMarker([+xy[1], +xy[0]], { renderer: r, radius: 3.5, color: "rgba(10,12,18,.7)", weight: 0.8, fillColor: col, fillOpacity: 1 });
        popup(f, m); m.addTo(grupo);
      });
    };
    return grupo;
  }
  function tinta(hex) {
    var n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) > 140 ? "#14100a" : "#ffffff";
  }

  function contar(c) {
    var e = estado[c.k], el = q('[data-n="' + c.k + '"]');
    el.textContent = e.on && e.fc ? fmt0.format(e.fc.features.filter(function (f) { return visible(c, f.properties); }).length) : "";
  }
  function resumen() {
    GRUPOS.forEach(function (g) {
      var n = g.capas.filter(function (c) { return estado[c.k].on; }).length;
      q('[data-g="' + g.id + '"] summary em').textContent = n ? n + (n > 1 ? " activas" : " activa") : "";
    });
  }

  function encender(k, si) {
    var c = DEF[k], e = estado[k], chk = q('[data-tem="' + k + '"]'), fila = chk.closest(".capa");
    e.on = si; chk.checked = si; q('[data-d="' + k + '"]').hidden = !si;
    resumen(); app.guardar();
    if (!si) { if (e.capa) map.removeLayer(e.capa); contar(c); return Promise.resolve(); }
    var listo = e.fc ? Promise.resolve(e.fc) : (e.carga || (fila.classList.add("cargando"), e.carga = app.cargarCapa(k)));
    return listo.then(function (fc) {
      e.fc = fc; fila.classList.remove("cargando", "fallo");
      if (!e.on) return;
      if (!e.capa) e.capa = construir(c);
      e.clave = app.codSel(); e.capa.pintar(); e.capa.addTo(map); contar(c);
    }).catch(function (err) {
      console.warn("Capa " + k + ":", err);
      e.carga = null; e.on = false; chk.checked = false; q('[data-d="' + k + '"]').hidden = true;
      fila.classList.remove("cargando"); fila.classList.add("fallo");
      q('[data-n="' + k + '"]').textContent = "sin conexión"; resumen(); app.guardar();
    });
  }
  cont.addEventListener("change", function (ev) {
    var t = ev.target;
    if (t.dataset.tem) encender(t.dataset.tem, t.checked);
    if (t.dataset.o) { var e = estado[t.dataset.o]; e.op = t.value; if (e.capa && e.on) e.capa.pintar(); contar(DEF[t.dataset.o]); }
  });

  return {
    // vuelve a dibujar los puntos cuando cambia el filtro territorial
    aplicar: function () {
      Object.keys(DEF).forEach(function (k) {
        var e = estado[k], c = DEF[k];
        if (!e.on || !e.capa || c.tipo !== "punto" || e.clave === app.codSel()) return;
        e.clave = app.codSel(); e.capa.pintar(); contar(c);
      });
    },
    activas: function () { return Object.keys(DEF).filter(function (k) { return estado[k].on; }); },
    restaurar: function (lista) {
      return Promise.all(lista.filter(function (k) { return DEF[k]; }).map(function (k) { q('[data-tem="' + k + '"]').closest("details").open = true; return encender(k, true); }));
    },
    apagar: function () { Object.keys(DEF).forEach(function (k) { if (estado[k].on) encender(k, false); }); },
    // para la lámina exportada: [color, texto, forma]
    leyenda: function () {
      var r = [];
      Object.keys(DEF).forEach(function (k) { if (estado[k].on && estado[k].capa) DEF[k].ley.forEach(function (l) { r.push({ capa: DEF[k].nombre, color: l[0], et: l[1], forma: l[2] || "area" }); }); });
      return r;
    }
  };
};
