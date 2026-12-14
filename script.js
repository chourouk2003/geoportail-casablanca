// ================= CONFIGURATION =================
const CENTRE = [33.5919, -7.6240];
const ZOOM = 12;
const wmsURL = "http://localhost:8080/geoserver/geoportail/wms";

// L'ordre = l'ordre d'affichage (le dernier est au-dessus)
const layerNames = [
  "casablanca",
  "z_indistrielles",
  "park",
  "chemins_fer",
  "routes",
  "restaurants"
];

// Légende du PDF : [nom, couleur]
const legendePDF = [
  ["Casablanca", "#aaaaaa"],
  ["Routes et fer", "#0000ff"],
  ["Restaurants", "#ff0000"],
  ["Parcs", "#36b66b"],
  ["Industrie", "#f97316"]
];

const $ = id => document.getElementById(id);

// ================= 1. CARTE ET FONDS =================
const map = L.map("map", { preferCanvas: true }).setView(CENTRE, ZOOM);

const osm = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  attribution: "&copy; OpenStreetMap",
  crossOrigin: true
}).addTo(map);

const satellite = L.tileLayer(
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  { attribution: "Tiles &copy; Esri", crossOrigin: true }
);

L.control.scale({ imperial: false }).addTo(map);

document.querySelectorAll('input[name="basemap"]').forEach(input => {
  input.addEventListener("change", () => {
    map.removeLayer(osm);
    map.removeLayer(satellite);
    (input.value === "osm" ? osm : satellite).addTo(map);
  });
});

// ================= 2. COUCHES GEOSERVER =================
const wmsLayers = {};

layerNames.forEach((name, i) => {
  wmsLayers[name] = L.tileLayer.wms(wmsURL, {
    layers: "geoportail:" + name,
    format: "image/png",
    transparent: true,
    version: "1.1.1",
    crossOrigin: true,
    zIndex: i + 2
  }).addTo(map);
});

document.querySelectorAll("[data-layer]").forEach(input => {
  input.addEventListener("change", () => {
    const layer = wmsLayers[input.dataset.layer];
    if (input.checked) map.addLayer(layer);
    else map.removeLayer(layer);
  });
});

// ================= 3. GEOJSON LOCAL =================
const parksLayer = L.geoJSON(null, {
  style: { color: "#16834a", weight: 2, fillColor: "#36b66b", fillOpacity: 0.5 },
  onEachFeature: (feature, layer) => {
    layer.bindPopup(tableau("Parc", feature.properties));
  }
});

fetch("./data/parks.geojson")
  .then(response => {
    if (!response.ok) throw new Error("Erreur de chargement : " + response.status);
    return response.json();
  })
  .then(data => {
    parksLayer.addData(data);
    if ($("parksToggle").checked) parksLayer.addTo(map);
  })
  .catch(error => console.error("Erreur GeoJSON :", error));

$("parksToggle").addEventListener("change", function () {
  if (this.checked) parksLayer.addTo(map);
  else map.removeLayer(parksLayer);
});

// Contenu d'un popup : titre + attributs
function tableau(titre, proprietes) {
  let html = "<b>" + titre + "</b>";
  Object.entries(proprietes || {}).forEach(([cle, valeur]) => {
    if (valeur !== null && valeur !== "") html += "<br><b>" + cle + " :</b> " + valeur;
  });
  return html;
}

// ================= 4. DESSIN ET MESURES =================
const drawnItems = new L.FeatureGroup().addTo(map);
let drawer = null;
let enDessin = false;

map.on("draw:drawstart", () => enDessin = true);
map.on("draw:drawstop", () => setTimeout(() => enDessin = false, 100));

function startDrawing(type) {
  if (drawer) drawer.disable();
  const options = { shapeOptions: { color: "#e67e22", weight: 3 } };

  if (type === "point") drawer = new L.Draw.Marker(map);
  else if (type === "line") drawer = new L.Draw.Polyline(map, options);
  else drawer = new L.Draw.Polygon(map, options);

  drawer.enable();
}

$("drawPoint").onclick = () => startDrawing("point");
$("drawLine").onclick = () => startDrawing("line");
$("drawPolygon").onclick = () => startDrawing("polygon");
$("clearDrawings").onclick = () => drawnItems.clearLayers();

map.on(L.Draw.Event.CREATED, ({ layer, layerType }) => {
  drawnItems.addLayer(layer);
  let texte;

  if (layerType === "marker") {
    const p = layer.getLatLng();
    texte = "Point : " + p.lat.toFixed(5) + ", " + p.lng.toFixed(5);
  } else if (layerType === "polyline") {
    texte = "Distance : " + turf.length(layer.toGeoJSON(), { units: "kilometers" }).toFixed(3) + " km";
  } else {
    texte = "Surface : " + (turf.area(layer.toGeoJSON()) / 10000).toFixed(2) + " hectares";
  }

  layer.bindPopup(texte).openPopup();
});

// ================= 5. REINITIALISER =================
$("resetMap").onclick = () => map.setView(CENTRE, ZOOM);

// ================= 6. EXPORT PDF =================
$("exportPDF").onclick = async () => {
  try {
    const canvas = await html2canvas($("map"), {
      useCORS: true,
      scale: 1.5,
      ignoreElements: el => el.classList.contains("leaflet-control-zoom")
    });

    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF("landscape", "mm", "a4");

    pdf.setFontSize(18);
    pdf.text("Géoportail de Casablanca", 10, 15);
    pdf.setFontSize(10);
    pdf.text("Date : " + new Date().toLocaleDateString("fr-FR"), 10, 22);

    const r = Math.min(220 / canvas.width, 170 / canvas.height);
    pdf.addImage(canvas.toDataURL("image/png"), "PNG", 10, 28, canvas.width * r, canvas.height * r);

    pdf.text("Légende", 237, 32);
    legendePDF.forEach(([nom, couleur], i) => {
      pdf.setFillColor(couleur);
      pdf.rect(237, 37 + i * 8, 5, 5, "F");
      pdf.text(nom, 245, 41 + i * 8);
    });

    pdf.save("Geoportail_Casablanca.pdf");
  } catch (error) {
    console.error("Erreur export PDF :", error);
    alert("Impossible d'exporter le PDF.");
  }
};

// ================= 7. POPUP GEOSERVER =================
map.on("click", async e => {
  const visibles = layerNames.filter(name => map.hasLayer(wmsLayers[name]));
  if (enDessin || visibles.length === 0) return;

  const point = map.latLngToContainerPoint(e.latlng);
  const size = map.getSize();
  const bounds = map.getBounds();
  const sw = map.options.crs.project(bounds.getSouthWest());
  const ne = map.options.crs.project(bounds.getNorthEast());
  // couches du dessus en premier dans la réponse
  const dessinees = visibles.map(name => "geoportail:" + name);

  const params = {
    service: "WMS",
    version: "1.1.1",
    request: "GetFeatureInfo",
    layers: dessinees.join(","),
    query_layers: [...dessinees].reverse().join(","),
    styles: "",
    bbox: [sw.x, sw.y, ne.x, ne.y].join(","),
    width: size.x,
    height: size.y,
    srs: "EPSG:3857",
    info_format: "application/json",
    feature_count: 3,
    buffer: 8,
    x: Math.round(point.x),
    y: Math.round(point.y)
  };

  try {
    const response = await fetch(wmsURL + L.Util.getParamString(params, wmsURL));
    if (!response.ok) throw new Error("Erreur serveur : " + response.status);

    const result = await response.json();
    if (!result.features || result.features.length === 0) return;

    const html = result.features
      .map((f, i) => tableau("Élément " + (i + 1), f.properties))
      .join("<hr>");

    L.popup({ maxHeight: 250 }).setLatLng(e.latlng).setContent(html).openOn(map);
  } catch (error) {
    console.error("Erreur GetFeatureInfo :", error);
  }
});

console.log("Géoportail de Casablanca initialisé.");