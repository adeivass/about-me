(() => {
  "use strict";

  const $ = (selector) => document.querySelector(selector);
  const input = $("#file-input");
  const welcome = $("#welcome");
  const workspace = $("#workspace");
  const calendar = $("#calendar");
  const eventsList = $("#events-list");
  const colors = { green: "#245b47", terra: "#c77954" };
  const regionalPlaybackZoom = 6.5;
  const photonCacheKey = "adwaypoint-photon-cache-v1";
  const maxCityLookups = 30;
  const photonCache = new Map();
  const mapAspectPresets = {
    phone: { ratio: 9 / 16, width: 1080, height: 1920 },
    square: { ratio: 1, width: 1080, height: 1080 },
    laptop: { ratio: 16 / 9, width: 1920, height: 1080 },
  };
  const exportThemes = {
    minimal: {
      filter: "none", card: "rgba(255,255,255,.96)", ink: "#243129", muted: "#89938b",
      accent: "#245b47", route: "#245b47", watermark: "rgba(255,255,255,.76)",
      font: "Georgia, serif", border: "rgba(41,67,48,.08)",
    },
    midnight: {
      filter: "brightness(.48) saturate(1.25) hue-rotate(15deg)", card: "rgba(11,25,34,.95)", ink: "#e9fbff", muted: "#9bc5ce",
      accent: "#49e6e2", route: "#52f4ee", watermark: "rgba(11,25,34,.76)",
      font: "Georgia, serif", border: "rgba(91,231,236,.36)",
    },
    vintage: {
      filter: "sepia(.52) saturate(.82) brightness(1.04)", card: "rgba(247,237,211,.96)", ink: "#463727", muted: "#877456",
      accent: "#9a623b", route: "#a85d36", watermark: "rgba(247,237,211,.82)",
      font: "Georgia, serif", border: "rgba(111,82,45,.28)",
    },
    editorial: {
      filter: "grayscale(.82) contrast(1.16)", card: "rgba(255,255,255,.97)", ink: "#171717", muted: "#646464",
      accent: "#1d1d1d", route: "#c77954", watermark: "rgba(255,255,255,.8)",
      font: "Arial, sans-serif", border: "rgba(20,20,20,.48)",
    },
  };
  const isMobileBrowser =
    navigator.userAgentData?.mobile ||
    /Android|iPhone|iPad|iPod|Mobile|IEMobile|Windows Phone/i.test(navigator.userAgent) ||
    window.matchMedia("(max-width: 767px)").matches;
  $("#map-aspect").value = isMobileBrowser ? "phone" : "laptop";
  const videoMimeTypes = {
    webm: ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"],
    mp4: ["video/mp4;codecs=avc1.42E01E", "video/mp4"],
  };
  const videoFormatLabels = { webm: "WebM", mp4: "MP4" };
  const videoFormats = ["webm", "mp4"];
  const state = {
    events: [],
    days: new Map(),
    selectedDay: null,
    viewMode: "day",
    rangeStart: null,
    rangeEnd: null,
    visibleMonth: null,
    map: null,
    mapLoaded: false,
    baseStyleLayers: [],
    routeFeatures: [],
    routeUpdateAt: 0,
    markerUpdateAt: 0,
    markers: [],
    rangeClickHandler: null,
    rangeMouseEnterHandler: null,
    rangeMouseLeaveHandler: null,
    playback: {
      track: [],
      marker: null,
      frame: 0,
      startedAt: 0,
      startedProgress: 0,
      durationMs: 10000,
      progress: 0,
      playing: false,
      followCamera: false,
      cameraZoom: null,
      lastCameraAt: null,
      lastCameraPosition: null,
      summaryEvents: [],
      summaryCursor: 0,
      summaryDayKeys: new Set(),
      summaryCounts: { days: 0, places: 0, movements: 0, points: 0 },
      summaryTime: Number.NEGATIVE_INFINITY,
    },
    geocoding: false,
    geocodeMode: null,
    geocodeController: null,
    geocodeProgress: null,
    videoRecorder: null,
    videoFormat: null,
    videoFrame: 0,
    discardVideo: false,
    carExportImagePromise: null,
    carAvatarImage: null,
    carAvatarDataUrl: null,
    isDemo: false,
    recapActive: false,
    lastExport: null,
    toastTimer: null,
  };

  const dateKey = (date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  };

  function parseDate(value) {
    if (value == null || value === "") return null;
    if (typeof value === "number") {
      const millis = value > 1e12 ? value : value * 1000;
      const date = new Date(millis);
      return Number.isNaN(date.getTime()) ? null : date;
    }
    if (typeof value !== "string") return null;
    const numeric = /^-?\d+(?:\.\d+)?$/.test(value) ? Number(value) : null;
    if (numeric !== null) return parseDate(numeric);
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function numberCoordinate(value, divisor = 1) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed / divisor : null;
  }

  function geoString(value) {
    if (typeof value !== "string") return null;
    const match = value.trim().match(/^(?:geo:\s*)?([-+]?(?:\d+(?:\.\d*)?|\.\d+))\s*°?\s*,\s*([-+]?(?:\d+(?:\.\d*)?|\.\d+))\s*°?$/i);
    if (!match) return null;
    const lat = Number(match[1]);
    const lng = Number(match[2]);
    return validCoordinates(lat, lng) ? { lat, lng } : null;
  }

  function validCoordinates(lat, lng) {
    return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  }

  function coordinates(value) {
    if (typeof value === "string") return geoString(value);
    if (!value || typeof value !== "object") return null;
    const pairs = [
      ["latitudeE7", "longitudeE7", 1e7],
      ["latE7", "lngE7", 1e7],
      ["latitude", "longitude", 1],
      ["lat", "lng", 1],
      ["lat", "lon", 1],
    ];
    for (const [latKey, lngKey, divisor] of pairs) {
      if (value[latKey] == null || value[lngKey] == null) continue;
      const lat = numberCoordinate(value[latKey], divisor);
      const lng = numberCoordinate(value[lngKey], divisor);
      if (validCoordinates(lat, lng)) return { lat, lng };
    }
    for (const key of ["geo", "placeLocation", "location", "latLng", "coordinates", "point", "start", "end", "startLocation", "endLocation", "center"]) {
      const nested = value[key];
      if (key === "coordinates" && Array.isArray(nested) && nested.length >= 2) {
        const lng = Number(nested[0]);
        const lat = Number(nested[1]);
        if (validCoordinates(lat, lng)) return { lat, lng };
      }
      const parsed = coordinates(nested);
      if (parsed) return parsed;
    }
    return null;
  }

  function timelinePathPoints(value) {
    const path = Array.isArray(value) ? value : Array.isArray(value?.points) ? value.points : [];
    return path.flatMap((point) => {
      const latlng = coordinates(point);
      return latlng ? [{ latlng, date: parseDate(point.time || point.timestamp) }] : [];
    });
  }

  function centerOf(points) {
    if (!points.length) return null;
    return {
      lat: points.reduce((sum, point) => sum + point.lat, 0) / points.length,
      lng: points.reduce((sum, point) => sum + point.lng, 0) / points.length,
    };
  }

  function formatPlaceType(value) {
    if (/^unknown(?:_.*)?$/i.test(String(value || ""))) return "Place visit";
    return formatActivity(value || "Place visit");
  }

  function locationFromSegment(segment, side) {
    const raw = side === "start" ? segment.startLocation : segment.endLocation;
    return coordinates(raw) || geoString(raw);
  }

  function toEvent({ kind, date, end, latlng, title, subtitle = "", accuracy = null, source = "", needsGeocoding = false }) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
    return {
      kind,
      date,
      end: end instanceof Date && end > date ? end : null,
      latlng: latlng && validCoordinates(latlng.lat, latlng.lng) ? latlng : null,
      title: String(title || (kind === "place" ? "Place visit" : "Location point")).trim(),
      subtitle: String(subtitle || "").trim(),
      accuracy: accuracy != null && accuracy !== "" && Number.isFinite(Number(accuracy)) ? Number(accuracy) : null,
      source,
      needsGeocoding,
    };
  }

  function parseRecords(data) {
    const records = Array.isArray(data) ? data : data.locations;
    if (!Array.isArray(records)) return [];
    return records.flatMap((record) => {
      const latlng = coordinates(record);
      const date = parseDate(record.timestamp || record.timestampMs || record.time);
      if (!latlng || !date) return [];
      const event = toEvent({
        kind: "record",
        date,
        latlng,
        title: "Location recorded",
        accuracy: Number(record.accuracy),
        source: "record",
      });
      return event ? [event] : [];
    });
  }

  function parseSemanticObjects(data) {
    const objects = Array.isArray(data) ? data : data.timelineObjects || data.timeline;
    if (!Array.isArray(objects)) return [];
    const events = [];
    for (const object of objects) {
      if (!object || typeof object !== "object") continue;
      const visit = object.placeVisit;
      if (visit) {
        const loc = visit.location || {};
        const date = parseDate(visit.duration?.startTimestamp || visit.duration?.startTimestampMs);
        const end = parseDate(visit.duration?.endTimestamp || visit.duration?.endTimestampMs);
        const event = toEvent({
          kind: "place",
          date,
          end,
          latlng: coordinates(loc),
          title: loc.name || loc.address || "Place visit",
          subtitle: [loc.name && loc.address, visit.location?.placeId && `Place ID ${visit.location.placeId}`].filter(Boolean).join(" · "),
          source: "visit",
          needsGeocoding: !loc.name && !loc.address,
        });
        if (event) events.push(event);
      }
      const activity = object.activitySegment;
      if (activity) {
        const start = parseDate(activity.duration?.startTimestamp || activity.duration?.startTimestampMs);
        const end = parseDate(activity.duration?.endTimestamp || activity.duration?.endTimestampMs);
        const type = activity.activityType || activity.activities?.[0]?.activityType || "Movement";
        const startLoc = locationFromSegment(activity, "start");
        const endLoc = locationFromSegment(activity, "end");
        const path = activity.simplifiedRawPath?.points || activity.waypointPath?.waypoints || [];
        const points = path.map((point) => coordinates(point)).filter(Boolean);
        const main = startLoc || points[0] || endLoc;
        if (start) {
          const event = toEvent({
            kind: "activity",
            date: start,
            end,
            latlng: main,
            title: formatActivity(type),
            subtitle: startLoc && endLoc ? "Movement between recorded locations" : "",
            source: "activity",
          });
          if (event) {
            event.path = points.length > 1 ? points : [startLoc, endLoc].filter(Boolean);
            events.push(event);
          }
        }
      }
    }
    return events;
  }

  function parseSemanticSegments(data) {
    const segments = Array.isArray(data) ? data : data.semanticSegments;
    if (!Array.isArray(segments)) return [];
    const events = [];
    for (const segment of segments) {
      if (!segment || typeof segment !== "object") continue;
      const pathPoints = timelinePathPoints(segment.timelinePath || segment.visit?.timelinePath || segment.activity?.timelinePath);
      const path = pathPoints.map((point) => point.latlng);
      const visit = segment.visit;
      if (visit) {
        const candidate = visit.topCandidate || visit.candidate || {};
        const place = candidate.placeLocation || visit.placeLocation;
        const latlng = coordinates(place) || coordinates(candidate) || coordinates(visit) || centerOf(path);
        const date = parseDate(segment.startTime || visit.startTime);
        const end = parseDate(segment.endTime || visit.endTime);
        const event = toEvent({
          kind: "place",
          date,
          end,
          latlng,
          title: candidate.placeName || visit.placeName || formatPlaceType(candidate.semanticType),
          subtitle: candidate.semanticType && !/^unknown(?:_.*)?$/i.test(candidate.semanticType)
            ? formatPlaceType(candidate.semanticType)
            : "",
          source: "visit",
          needsGeocoding: !(candidate.placeName || visit.placeName),
        });
        if (event) events.push(event);
      }
      const activity = segment.activity;
      if (activity) {
        const candidate = activity.topCandidate || {};
        const start = parseDate(segment.startTime || activity.startTime);
        const end = parseDate(segment.endTime || activity.endTime);
        const startLoc = coordinates(activity.start) || coordinates(activity.startLocation);
        const endLoc = coordinates(activity.end) || coordinates(activity.endLocation);
        const points = path.length ? path : [startLoc, endLoc].filter(Boolean);
        const event = toEvent({
          kind: "activity",
          date: start,
          end,
          latlng: startLoc || points[0] || endLoc,
          title: formatActivity(candidate.type || activity.activityType || "Movement"),
          subtitle: candidate.type ? `Activity · ${candidate.type}` : "",
          source: "activity",
        });
        if (event) {
          event.path = points.length > 1 ? points : [startLoc, endLoc].filter(Boolean);
          events.push(event);
        }
      }
      if (pathPoints.length && !visit && !activity) {
        const points = pathPoints.map(({ latlng, date }) => {
          if (!date) return null;
          return toEvent({ kind: "record", date, latlng, title: "Location recorded", source: "record" });
        }).filter(Boolean);
        for (const point of points) events.push(point);
      }
    }
    return events;
  }

  function formatActivity(value) {
    const label = String(value || "Movement").replace(/_/g, " ").toLowerCase();
    return label.charAt(0).toUpperCase() + label.slice(1);
  }

  function parseData(data) {
    if (Array.isArray(data)) {
      return parseSemanticObjects(data).concat(parseSemanticSegments(data), parseRecords(data));
    }
    if (!data || typeof data !== "object") return [];
    let parsed = [];
    if (Array.isArray(data.locations)) parsed = parsed.concat(parseRecords(data));
    if (Array.isArray(data.timelineObjects) || Array.isArray(data.timeline)) parsed = parsed.concat(parseSemanticObjects(data));
    if (Array.isArray(data.semanticSegments)) parsed = parsed.concat(parseSemanticSegments(data));
    if (parsed.length) return parsed;
    return parseRecords(data);
  }

  const demoTimeline = {
    semanticSegments: [
      { startTime: "2026-05-16T08:30:00-07:00", endTime: "2026-05-16T09:15:00-07:00", visit: { topCandidate: { placeName: "San Francisco", semanticType: "HOME", placeLocation: { lat: 37.7749, lng: -122.4194 } } } },
      { startTime: "2026-05-16T09:20:00-07:00", endTime: "2026-05-16T11:00:00-07:00", activity: { start: { lat: 37.7749, lng: -122.4194 }, end: { lat: 37.4636, lng: -122.4286 }, topCandidate: { type: "IN_VEHICLE" }, timelinePath: [{ point: "37.7749,-122.4194", time: "2026-05-16T09:20:00-07:00" }, { point: "37.65,-122.42", time: "2026-05-16T10:00:00-07:00" }, { point: "37.4636,-122.4286", time: "2026-05-16T11:00:00-07:00" }] } },
      { startTime: "2026-05-16T11:00:00-07:00", endTime: "2026-05-16T12:15:00-07:00", visit: { topCandidate: { placeName: "Half Moon Bay", semanticType: "VISIT", placeLocation: { lat: 37.4636, lng: -122.4286 } } } },
      { startTime: "2026-05-16T12:20:00-07:00", endTime: "2026-05-16T15:00:00-07:00", activity: { start: { lat: 37.4636, lng: -122.4286 }, end: { lat: 36.9741, lng: -122.0308 }, topCandidate: { type: "IN_VEHICLE" }, timelinePath: [{ point: "37.4636,-122.4286", time: "2026-05-16T12:20:00-07:00" }, { point: "37.18,-122.37", time: "2026-05-16T13:40:00-07:00" }, { point: "36.9741,-122.0308", time: "2026-05-16T15:00:00-07:00" }] } },
      { startTime: "2026-05-16T15:00:00-07:00", endTime: "2026-05-16T18:00:00-07:00", visit: { topCandidate: { placeName: "Santa Cruz", semanticType: "VISIT", placeLocation: { lat: 36.9741, lng: -122.0308 } } } },
      { startTime: "2026-05-17T08:45:00-07:00", endTime: "2026-05-17T10:30:00-07:00", activity: { start: { lat: 36.9741, lng: -122.0308 }, end: { lat: 36.6002, lng: -121.8947 }, topCandidate: { type: "IN_VEHICLE" }, timelinePath: [{ point: "36.9741,-122.0308", time: "2026-05-17T08:45:00-07:00" }, { point: "36.8,-121.95", time: "2026-05-17T09:35:00-07:00" }, { point: "36.6002,-121.8947", time: "2026-05-17T10:30:00-07:00" }] } },
      { startTime: "2026-05-17T10:30:00-07:00", endTime: "2026-05-17T13:00:00-07:00", visit: { topCandidate: { placeName: "Monterey", semanticType: "VISIT", placeLocation: { lat: 36.6002, lng: -121.8947 } } } },
      { startTime: "2026-05-17T13:15:00-07:00", endTime: "2026-05-17T16:30:00-07:00", activity: { start: { lat: 36.6002, lng: -121.8947 }, end: { lat: 36.2704, lng: -121.8081 }, topCandidate: { type: "IN_VEHICLE" }, timelinePath: [{ point: "36.6002,-121.8947", time: "2026-05-17T13:15:00-07:00" }, { point: "36.45,-121.91", time: "2026-05-17T14:50:00-07:00" }, { point: "36.2704,-121.8081", time: "2026-05-17T16:30:00-07:00" }] } },
      { startTime: "2026-05-17T16:30:00-07:00", endTime: "2026-05-17T18:00:00-07:00", visit: { topCandidate: { placeName: "Big Sur", semanticType: "VISIT", placeLocation: { lat: 36.2704, lng: -121.8081 } } } },
      { startTime: "2026-05-18T09:00:00-07:00", endTime: "2026-05-18T12:00:00-07:00", activity: { start: { lat: 36.2704, lng: -121.8081 }, end: { lat: 34.4208, lng: -119.6982 }, topCandidate: { type: "IN_VEHICLE" }, timelinePath: [{ point: "36.2704,-121.8081", time: "2026-05-18T09:00:00-07:00" }, { point: "35.5,-120.7", time: "2026-05-18T10:30:00-07:00" }, { point: "34.4208,-119.6982", time: "2026-05-18T12:00:00-07:00" }] } },
      { startTime: "2026-05-18T12:00:00-07:00", endTime: "2026-05-18T16:00:00-07:00", visit: { topCandidate: { placeName: "Santa Barbara", semanticType: "VISIT", placeLocation: { lat: 34.4208, lng: -119.6982 } } } },
    ],
  };

  function deduplicate(events) {
    const seen = new Set();
    return events.filter((event) => {
      const point = event.latlng ? `${event.latlng.lat.toFixed(5)},${event.latlng.lng.toFixed(5)}` : "";
      const key = `${event.kind}|${event.date.toISOString()}|${point}|${event.title}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort((a, b) => a.date - b.date);
  }

  async function readFiles(files) {
    let added = [];
    const errors = [];
    for (const file of files) {
      if (!file.name.toLowerCase().endsWith(".json") && file.type !== "application/json") {
        errors.push(`${file.name}: not a JSON file`);
        continue;
      }
      try {
        const parsed = parseData(JSON.parse(await file.text()));
        if (!parsed.length) errors.push(`${file.name}: no supported timeline data found`);
        else added = added.concat(parsed);
      } catch (error) {
        errors.push(`${file.name}: could not read valid JSON (${error.message})`);
      }
    }
    if (added.length) {
      state.events = deduplicate((state.isDemo ? [] : state.events).concat(added));
      state.isDemo = false;
      state.recapActive = false;
      clearShareActions();
      $("#demo-banner").classList.add("hidden");
      $("#recap-stats").classList.add("hidden");
      applyPhotonCacheToEvents(state.events);
      buildDays();
      showWorkspace();
      if (!state.selectedDay || !state.days.has(state.selectedDay)) {
        const latest = [...state.days.keys()].sort().at(-1);
        if (latest) selectDay(latest);
      } else {
        stopPlayback();
        renderCalendar();
        renderCurrentView();
        drawMap();
        startPlayback(currentViewEvents());
      }
      const message = `${added.length.toLocaleString()} timeline items loaded${errors.length ? `; ${errors.length} file${errors.length === 1 ? "" : "s"} skipped` : ""}.`;
      showToast(message);
    }
    if (errors.length) showToast(errors.join(" · "));
  }

  function buildDays() {
    state.days.clear();
    for (const event of state.events) {
      const key = dateKey(event.date);
      if (!state.days.has(key)) state.days.set(key, []);
      state.days.get(key).push(event);
    }
    for (const events of state.days.values()) events.sort((a, b) => a.date - b.date);
    const years = [...new Set([...state.days.keys()].map((key) => key.slice(0, 4)))].sort();
    const select = $("#year-select");
    const previous = select.value;
    select.replaceChildren(...years.map((year) => {
      const option = document.createElement("option");
      option.value = year;
      option.textContent = year;
      return option;
    }));
    select.value = years.includes(previous) ? previous : years.at(-1);
    $("#year-recap").textContent = years.length ? `My ${years.at(-1)} Recap` : "My year on the map";
    $("#year-recap").disabled = !years.length;
    $("#total-days").textContent = state.days.size.toLocaleString();
    $("#total-places").textContent = state.events.filter((event) => event.kind === "place").length.toLocaleString();
    const selected = state.selectedDay && state.days.has(state.selectedDay) ? state.selectedDay : [...state.days.keys()].sort().at(-1);
    state.visibleMonth = selected ? new Date(`${selected}T12:00:00`) : new Date();
    const dates = [...state.days.keys()].sort();
    if (dates.length) {
      $("#range-start").min = dates[0];
      $("#range-start").max = dates.at(-1);
      $("#range-end").min = dates[0];
      $("#range-end").max = dates.at(-1);
      if (!$("#range-start").value) $("#range-start").value = selected;
      if (!$("#range-end").value) $("#range-end").value = selected;
    }
  }

  function resizeMapFrame() {
    const wrapper = $("#map-wrap");
    const frame = $("#map-frame");
    const preset = mapAspectPresets[$("#map-aspect").value];
    const availableWidth = wrapper.clientWidth;
    const availableHeight = wrapper.clientHeight;
    if (!preset || !availableWidth || !availableHeight) return;
    const width = Math.min(availableWidth, availableHeight * preset.ratio);
    const height = width / preset.ratio;
    frame.dataset.aspect = $("#map-aspect").value;
    frame.style.width = `${width}px`;
    frame.style.height = `${height}px`;
    state.map?.resize();
    updateCityLabelControl();
  }

  function initializeMap() {
    if (!window.maplibregl) {
      $("#map-fallback").classList.remove("hidden");
      return;
    }
    if (state.map) state.map.remove();
    state.mapLoaded = false;
    state.baseStyleLayers = [];
    state.map = new maplibregl.Map({
      container: "map",
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [0, 20],
      zoom: 2,
      attributionControl: false,
      canvasContextAttributes: { preserveDrawingBuffer: true },
    });
    state.map.addControl(new maplibregl.NavigationControl(), "bottom-right");
    state.map.once("load", () => {
      state.mapLoaded = true;
      $("#map-fallback").classList.add("hidden");
      installSatelliteLayer();
      drawMap();
    });
    state.map.on("error", () => {
      $("#map-fallback").classList.remove("hidden");
    });
  }

  function installSatelliteLayer() {
    const baseLayers = state.map.getStyle().layers || [];
    state.baseStyleLayers = baseLayers.map((layer) => ({
      id: layer.id,
      type: layer.type,
      visibility: layer.layout?.visibility ?? "visible",
    }));
    const firstOverlayId = baseLayers.find((layer) => layer.type === "line" || layer.type === "symbol")?.id;
    state.map.addSource("satellite-imagery", {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      attribution: "Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community",
    });
    state.map.addLayer({
      id: "satellite-imagery",
      type: "raster",
      source: "satellite-imagery",
      layout: { visibility: "none" },
    }, firstOverlayId);
    updateMapView();
  }

  function updateMapView() {
    if (!state.mapLoaded || !state.map?.getLayer("satellite-imagery")) return;
    const satellite = $("#map-view").value === "satellite";
    state.map.setLayoutProperty("satellite-imagery", "visibility", satellite ? "visible" : "none");
    for (const layer of state.baseStyleLayers) {
      if (!state.map.getLayer(layer.id)) continue;
      const visible = layer.visibility === "visible" && (!satellite || layer.type === "line" || layer.type === "symbol");
      state.map.setLayoutProperty(layer.id, "visibility", visible ? "visible" : "none");
    }
    $("#satellite-attribution").hidden = !satellite;
  }

  function showWorkspace() {
    welcome.classList.add("hidden");
    workspace.classList.remove("hidden");
    resizeMapFrame();
    if (!state.map) initializeMap();
    if (state.map) setTimeout(() => state.map.resize(), 50);
  }

  function loadDemoTrip() {
    const events = deduplicate(parseData(demoTimeline));
    if (!events.length) {
      showToast("The sample trip could not be loaded.");
      return;
    }
    stopPlayback(true);
    clearShareActions();
    state.events = events;
    state.isDemo = true;
    state.recapActive = false;
    applyPhotonCacheToEvents(state.events);
    buildDays();
    const dates = [...state.days.keys()].sort();
    state.viewMode = "range";
    state.rangeStart = dates[0];
    state.rangeEnd = dates.at(-1);
    state.selectedDay = dates[0];
    $("#range-start").value = state.rangeStart;
    $("#range-end").value = state.rangeEnd;
    $("#back-to-day").classList.remove("hidden");
    $("#recap-stats").classList.add("hidden");
    $("#demo-banner").classList.remove("hidden");
    showWorkspace();
    renderCalendar();
    renderCurrentView();
    drawMap();
    if (state.map) startPlayback(getRangeEvents());
  }

  function retryMap() {
    if (!window.maplibregl) {
      showToast("The map library is unavailable. Check your connection, then retry.");
      return;
    }
    const events = currentViewEvents();
    stopPlayback();
    state.markers.forEach((marker) => marker.remove());
    state.markers = [];
    removePlaybackMarker();
    initializeMap();
    startPlayback(events);
  }

  function renderCalendar() {
    if (!state.visibleMonth) return;
    const year = state.visibleMonth.getFullYear();
    const month = state.visibleMonth.getMonth();
    const first = new Date(year, month, 1);
    const offset = (first.getDay() + 6) % 7;
    const count = new Date(year, month + 1, 0).getDate();
    $("#month-label").textContent = first.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    calendar.replaceChildren();
    for (let index = 0; index < 42; index += 1) {
      const dayNumber = index - offset + 1;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "calendar-day";
      if (dayNumber < 1 || dayNumber > count) {
        button.classList.add("outside");
        button.setAttribute("aria-hidden", "true");
      } else {
        const key = dateKey(new Date(year, month, dayNumber));
        button.textContent = String(dayNumber);
        button.setAttribute("role", "gridcell");
        button.setAttribute("aria-label", new Date(year, month, dayNumber).toLocaleDateString(undefined, { dateStyle: "full" }));
        if (state.days.has(key)) {
          button.classList.add("has-data");
          button.addEventListener("click", () => selectDay(key));
        } else {
          button.disabled = true;
          button.tabIndex = -1;
        }
        if (key === state.selectedDay) {
          button.classList.add("selected");
          button.setAttribute("aria-selected", "true");
        }
      }
      calendar.append(button);
    }
  }

  function renderDay() {
    $("#recap-stats").classList.add("hidden");
    const key = state.selectedDay;
    const events = state.days.get(key) || [];
    const date = key ? new Date(`${key}T12:00:00`) : null;
    const formatted = date ? date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }) : "Select a day";
    $("#date-mode-label").textContent = "YOUR DAY";
    $("#selected-date").textContent = date ? date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : "Select a day";
    $("#details-mode-label").textContent = "THE DETAILS";
    $("#day-title").textContent = formatted;
    const places = events.filter((event) => event.kind === "place").length;
    const movements = events.filter((event) => event.kind === "activity").length;
    const records = events.filter((event) => event.kind === "record").length;
    $("#selected-day-summary").textContent = `${places} place${places === 1 ? "" : "s"} · ${movements} movement${movements === 1 ? "" : "s"} · ${records} location point${records === 1 ? "" : "s"}`;
    $("#day-count").textContent = events.length ? `${events.length.toLocaleString()} items` : "";
    updateGeocodeControl(events);
    renderEventRows(events);
  }

  function renderCurrentView() {
    if (state.viewMode === "range") renderRangeDetails();
    else renderDay();
  }

  function renderRangeDetails() {
    const events = getRangeEvents();
    const startDate = new Date(`${state.rangeStart}T12:00:00`);
    const endDate = new Date(`${state.rangeEnd}T12:00:00`);
    const dateOptions = { month: "short", day: "numeric", year: "numeric" };
    const dateRange = `${startDate.toLocaleDateString(undefined, dateOptions)} – ${endDate.toLocaleDateString(undefined, dateOptions)}`;
    const days = new Set(events.map((event) => dateKey(event.date))).size;
    const places = events.filter((event) => event.kind === "place").length;
    const movements = events.filter((event) => event.kind === "activity").length;
    const records = events.filter((event) => event.kind === "record").length;
    $("#date-mode-label").textContent = "DATE RANGE";
    $("#selected-date").textContent = dateRange;
    $("#selected-day-summary").textContent = `${days.toLocaleString()} days · ${places.toLocaleString()} places · ${movements.toLocaleString()} movements · ${records.toLocaleString()} points`;
    $("#details-mode-label").textContent = "DATE RANGE DETAILS";
    $("#day-title").textContent = dateRange;
    $("#day-count").textContent = `${events.length.toLocaleString()} items`;
    updateGeocodeControl(events);
    if (state.recapActive) {
      $("#recap-stats").classList.remove("hidden");
      renderRecapStats(events);
    } else {
      $("#recap-stats").classList.add("hidden");
    }
    renderEventRows(events, true);
  }

  function renderEventRows(events, includeDate = false) {
    eventsList.replaceChildren();
    if (!events.length) {
      const empty = document.createElement("div");
      empty.className = "empty-day";
      empty.textContent = includeDate
        ? "No timeline items were found in this date range."
        : "Choose a highlighted day in the calendar to see its places and movement.";
      eventsList.append(empty);
      return;
    }
    const displayEvents = aggregateRecords(events, includeDate);
    const maxDisplayedEvents = includeDate ? 200 : displayEvents.length;
    const visibleEvents = displayEvents.slice(0, maxDisplayedEvents);
    for (const event of visibleEvents) {
      const row = document.createElement("article");
      row.className = `timeline-event ${event.kind}${includeDate ? " range-event" : ""}`;
      const time = document.createElement("time");
      time.className = "event-time";
      time.dateTime = event.date.toISOString();
      if (includeDate) {
        const day = document.createElement("span");
        day.className = "event-date";
        day.textContent = event.date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "2-digit" });
        time.append(day, document.createTextNode(event.date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })));
      } else {
        time.textContent = event.date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
      }
      const track = document.createElement("span");
      track.className = "event-track";
      const marker = document.createElement("span");
      marker.className = "event-marker";
      track.append(marker);
      const copy = document.createElement("div");
      copy.className = "event-copy";
      const title = document.createElement("div");
      title.className = "event-title";
      title.textContent = event.title;
      copy.append(title);
      if (event.subtitle) {
        const subtitle = document.createElement("div");
        subtitle.className = "event-subtitle";
        subtitle.textContent = event.subtitle;
        copy.append(subtitle);
      }
      const meta = document.createElement("div");
      meta.className = "event-meta";
      meta.textContent = event.end ? duration(event.date, event.end) : event.accuracy ? `±${Math.round(event.accuracy)} m` : "";
      row.append(time, track, copy, meta);
      eventsList.append(row);
    }
    if (displayEvents.length > maxDisplayedEvents) {
      const note = document.createElement("div");
      note.className = "range-limit-note";
      note.textContent = `Showing the first ${maxDisplayedEvents} events. The map includes the full selected range.`;
      eventsList.append(note);
    }
  }

  function aggregateRecords(events, includeDate = false) {
    const result = [];
    let cluster = [];
    const flush = () => {
      if (!cluster.length) return;
      if (cluster.length > 2) {
        const startTime = cluster[0].date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
        const endTime = cluster.at(-1).date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
        const startDate = includeDate
          ? `${cluster[0].date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "2-digit" })} · `
          : "";
        const endDate = includeDate
          ? `${cluster.at(-1).date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "2-digit" })} · `
          : "";
        result.push({
          ...cluster[0],
          title: `${cluster.length} location records`,
          subtitle: `From ${startDate}${startTime} to ${endDate}${endTime}`,
          accuracy: null,
          clusterCount: cluster.length,
        });
      } else {
        for (const event of cluster) result.push(event);
      }
      cluster = [];
    };
    for (const event of events) {
      if (event.kind === "record") cluster.push(event);
      else {
        flush();
        result.push(event);
      }
    }
    flush();
    return result;
  }

  function getRangeEvents() {
    if (!state.rangeStart || !state.rangeEnd) return [];
    return state.events.filter((event) => {
      const key = dateKey(event.date);
      return key >= state.rangeStart && key <= state.rangeEnd;
    });
  }

  function recapStats(events) {
    const days = new Set(events.map((event) => dateKey(event.date)));
    const places = new Set(events
      .filter((event) => event.kind === "place")
      .map((event) => event.title.trim().toLocaleLowerCase())
      .filter(Boolean));
    const cities = new Set(events.flatMap((event) => {
      if (!event.latlng) return [];
      const city = photonCache.get(photonKey(event.latlng))?.city;
      return city ? [city.trim().toLocaleLowerCase()] : [];
    }));
    const daysWithActivityPaths = new Set();
    let distance = 0;
    for (const event of events) {
      if (event.kind !== "activity" || !event.path || event.path.length < 2) continue;
      daysWithActivityPaths.add(dateKey(event.date));
      for (let index = 1; index < event.path.length; index += 1) {
        distance += distanceMeters(event.path[index - 1], event.path[index]) / 1000;
      }
    }
    const recordsByDay = new Map();
    for (const event of events) {
      const key = dateKey(event.date);
      if (event.kind !== "record" || !event.latlng || daysWithActivityPaths.has(key)) continue;
      if (!recordsByDay.has(key)) recordsByDay.set(key, []);
      recordsByDay.get(key).push(event);
    }
    for (const records of recordsByDay.values()) {
      records.sort((a, b) => a.date - b.date);
      for (let index = 1; index < records.length; index += 1) {
        const previous = records[index - 1];
        const current = records[index];
        if (current.date - previous.date <= 2 * 60 * 60 * 1000) {
          distance += distanceMeters(previous.latlng, current.latlng) / 1000;
        }
      }
    }
    const monthCounts = new Map();
    for (const event of events) {
      const key = dateKey(event.date).slice(0, 7);
      monthCounts.set(key, (monthCounts.get(key) || 0) + 1);
    }
    const activeMonth = [...monthCounts.entries()].sort((a, b) => b[1] - a[1])[0] || null;
    return { days: days.size, places: places.size, cities: cities.size, distance, activeMonth };
  }

  function renderRecapStats(events) {
    const stats = recapStats(events);
    const year = state.rangeStart?.slice(0, 4) || "";
    const unit = $("#distance-unit").value;
    const distance = unit === "mi" ? stats.distance / 1.609344 : stats.distance;
    $("#recap-title").textContent = `${year} Year in Review`;
    $("#recap-distance").textContent = `${Math.round(distance).toLocaleString()} ${unit}`;
    $("#recap-days").textContent = stats.days.toLocaleString();
    $("#recap-places").textContent = stats.places.toLocaleString();
    $("#recap-cities").textContent = stats.cities.toLocaleString();
    const month = stats.activeMonth
      ? new Date(`${stats.activeMonth[0]}-01T12:00:00`).toLocaleDateString(undefined, { month: "long" })
      : "—";
    $("#recap-active-month").textContent = stats.activeMonth
      ? `Most active month: ${month} · ${stats.activeMonth[1].toLocaleString()} timeline events`
      : "No activity details were found for this year.";
  }

  function recapCaption() {
    const stats = recapStats(getRangeEvents());
    const unit = $("#distance-unit").value;
    const distance = Math.round(unit === "mi" ? stats.distance / 1.609344 : stats.distance);
    const year = state.rangeStart?.slice(0, 4) || new Date().getFullYear();
    return `Every road I took in ${year}: ${distance} ${unit}, ${stats.days} days explored, ${stats.places} places found. 🗺️ #ADWaypoint #YearInReview`;
  }

  function drawDateRange(isRecap = false, startOverride = null, endOverride = null) {
    const start = startOverride || $("#range-start").value;
    const end = endOverride || $("#range-end").value;
    if (!start || !end) {
      showToast("Choose both a start and end date.");
      return;
    }
    if (start > end) {
      showToast("The start date must be on or before the end date.");
      return;
    }
    const rangeEvents = state.events.filter((event) => {
      const key = dateKey(event.date);
      return key >= start && key <= end;
    });
    if (!rangeEvents.length) {
      showToast("There are no timeline items in that date range.");
      return;
    }
    state.viewMode = "range";
    state.recapActive = isRecap;
    state.rangeStart = start;
    state.rangeEnd = end;
    $("#range-start").value = start;
    $("#range-end").value = end;
    $("#back-to-day").classList.remove("hidden");
    renderCurrentView();
    drawMap();
    startPlayback(getRangeEvents());
  }

  function returnToSelectedDay() {
    stopPlayback();
    state.viewMode = "day";
    state.recapActive = false;
    $("#back-to-day").classList.add("hidden");
    renderCurrentView();
    drawMap();
    startPlayback(state.days.get(state.selectedDay) || []);
  }

  /*
   * Build the map range from GeoJSON so long date ranges don't create thousands
   * of individual DOM markers. Cap sampled raw points, while keeping all places
   * and activity routes in the selected period.
   */
  function drawRangeMap(events) {
    clearTimelineMapLayers();
    const placeFeatures = [];
    const recordFeatures = [];
    const routeFeatures = [];
    const records = events.filter((event) => event.kind === "record" && event.latlng);
    const sampleStride = Math.max(1, Math.ceil(records.length / 5000));
    let recordIndex = 0;
    let recordRoute = [];
    let recordRouteStart = null;
    let previousRecordDate = null;
    const bounds = new maplibregl.LngLatBounds();

    const addRoute = (coordinates, title, date, endDate = date) => {
      if (coordinates.length < 2) return;
      routeFeatures.push({
        type: "Feature",
        properties: {
          title,
          time: date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }),
          startTime: date.getTime(),
          endTime: endDate.getTime(),
        },
        geometry: { type: "LineString", coordinates },
      });
      for (const coordinate of coordinates) bounds.extend(coordinate);
    };
    const flushRecordRoute = () => {
      if (recordRoute.length > 1) addRoute(recordRoute, "Recorded locations", recordRouteStart, previousRecordDate);
      recordRoute = [];
      recordRouteStart = null;
    };

    for (const event of events) {
      if (event.kind === "place" && event.latlng) {
        placeFeatures.push({
          type: "Feature",
          properties: {
            title: event.title,
            time: event.date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }),
            timestamp: event.date.getTime(),
          },
          geometry: { type: "Point", coordinates: [event.latlng.lng, event.latlng.lat] },
        });
        bounds.extend([event.latlng.lng, event.latlng.lat]);
      } else if (event.kind === "activity") {
        const path = (event.path || []).filter(Boolean);
        if (path.length > 1) {
          addRoute(path.map((point) => [point.lng, point.lat]), event.title, event.date, event.end || event.date);
        } else if (event.latlng) {
          bounds.extend([event.latlng.lng, event.latlng.lat]);
        }
      }

      if (event.kind !== "record" || !event.latlng) continue;
      const coordinate = [event.latlng.lng, event.latlng.lat];
      if (recordIndex % sampleStride === 0 || recordIndex === records.length - 1) {
        recordFeatures.push({
          type: "Feature",
          properties: {
            title: "Location recorded",
            time: event.date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }),
            timestamp: event.date.getTime(),
          },
          geometry: { type: "Point", coordinates: coordinate },
        });
        bounds.extend(coordinate);
      }
      recordIndex += 1;
      if (previousRecordDate && event.date - previousRecordDate > 30 * 60 * 1000) flushRecordRoute();
      if (!recordRouteStart) recordRouteStart = event.date;
      recordRoute.push(coordinate);
      previousRecordDate = event.date;
    }
    flushRecordRoute();

    const featureCollection = (features) => ({ type: "FeatureCollection", features });
    state.map.addSource("range-places", { type: "geojson", data: featureCollection(placeFeatures) });
    state.map.addLayer({
      id: "range-places",
      type: "circle",
      source: "range-places",
      filter: ["<=", ["get", "timestamp"], 0],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 2, 3, 12, 6],
        "circle-color": colors.terra,
        "circle-stroke-color": "#fff",
        "circle-stroke-width": 1.5,
      },
    });
    state.map.addSource("range-records", { type: "geojson", data: featureCollection(recordFeatures) });
    state.map.addLayer({
      id: "range-records",
      type: "circle",
      source: "range-records",
      filter: ["<=", ["get", "timestamp"], 0],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 2, 1.5, 12, 3],
        "circle-color": colors.green,
        "circle-opacity": 0.6,
        "circle-stroke-color": "#fff",
        "circle-stroke-width": 0.5,
      },
    });
    state.routeFeatures = routeFeatures;
    state.routeUpdateAt = 0;
    state.map.addSource("range-routes", { type: "geojson", data: featureCollection([]) });
    state.map.addLayer({
      id: "range-routes",
      type: "line",
      source: "range-routes",
      paint: {
        "line-color": colors.green,
        "line-width": ["interpolate", ["linear"], ["zoom"], 2, 1.5, 12, 3],
        "line-opacity": 0.7,
        "line-dasharray": [2, 2],
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    bindRangeMapPopups();
    if (!bounds.isEmpty()) state.map.fitBounds(bounds, { padding: 48, maxZoom: 15 });
  }

  function bindRangeMapPopups() {
    const showPopup = (event) => {
      const feature = event.features?.[0];
      if (!feature) return;
      const popup = new maplibregl.Popup({ closeButton: true })
        .setLngLat(event.lngLat)
        .setHTML(`<strong>${escapeHtml(feature.properties.title)}</strong><br>${escapeHtml(feature.properties.time)}`)
        .addTo(state.map);
      return popup;
    };
    state.rangeClickHandler = showPopup;
    state.rangeMouseEnterHandler = () => { state.map.getCanvas().style.cursor = "pointer"; };
    state.rangeMouseLeaveHandler = () => { state.map.getCanvas().style.cursor = ""; };
    for (const layer of ["range-places", "range-records", "range-routes"]) {
      state.map.on("click", layer, showPopup);
      state.map.on("mouseenter", layer, state.rangeMouseEnterHandler);
      state.map.on("mouseleave", layer, state.rangeMouseLeaveHandler);
    }
  }

  function clearTimelineMapLayers() {
    if (!state.map) return;
    for (const marker of state.markers) marker.remove();
    state.markers = [];
    for (const layer of ["range-places", "range-records", "range-routes"]) {
      if (state.rangeClickHandler) state.map.off("click", layer, state.rangeClickHandler);
      if (state.rangeMouseEnterHandler) state.map.off("mouseenter", layer, state.rangeMouseEnterHandler);
      if (state.rangeMouseLeaveHandler) state.map.off("mouseleave", layer, state.rangeMouseLeaveHandler);
      if (state.map.getLayer(layer)) state.map.removeLayer(layer);
      if (state.map.getSource(layer)) state.map.removeSource(layer);
    }
    state.rangeClickHandler = null;
    state.rangeMouseEnterHandler = null;
    state.rangeMouseLeaveHandler = null;
    state.routeFeatures = [];
    state.routeUpdateAt = 0;
    if (state.map.getLayer("timeline-city-labels")) state.map.removeLayer("timeline-city-labels");
    if (state.map.getSource("timeline-city-labels")) state.map.removeSource("timeline-city-labels");
    if (state.map.getLayer("timeline-path")) state.map.removeLayer("timeline-path");
    if (state.map.getSource("timeline-path")) state.map.removeSource("timeline-path");
  }

  function duration(start, end) {
    const minutes = Math.max(1, Math.round((end - start) / 60000));
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
  }

  function drawMap() {
    if (!state.map || !state.mapLoaded) return;
    if (state.viewMode === "range") {
      drawRangeMap(getRangeEvents());
      if (state.playback.track.length) updatePlaybackPosition(state.playback.progress);
      drawCityLabelLayer();
      updateCityLabelControl();
      return;
    }
    clearTimelineMapLayers();
    const events = state.days.get(state.selectedDay) || [];
    const points = [];
    const records = events.filter((event) => event.kind === "record" && event.latlng);
    const places = events.filter((event) => event.kind === "place" && event.latlng);
    const activities = events.filter((event) => event.kind === "activity");
    const paths = [];

    for (const event of activities) {
      const path = (event.path || []).filter(Boolean);
      if (path.length > 1) {
        paths.push({
          type: "Feature",
          properties: {
            startTime: event.date.getTime(),
            endTime: (event.end || event.date).getTime(),
          },
          geometry: { type: "LineString", coordinates: path.map((point) => [point.lng, point.lat]) },
        });
        points.push(...path);
      } else if (event.latlng) {
        points.push(event.latlng);
      }
    }
    if (paths.length) {
      state.routeFeatures = paths;
      state.routeUpdateAt = 0;
      state.map.addSource("timeline-path", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      state.map.addLayer({
        id: "timeline-path",
        type: "line",
        source: "timeline-path",
        paint: {
          "line-color": colors.green,
          "line-width": 3,
          "line-opacity": .8,
          "line-dasharray": [2, 2],
        },
        layout: { "line-cap": "round", "line-join": "round" },
      });
    }
    for (const event of places) {
      const element = document.createElement("div");
      element.className = "place-marker";
      element.dataset.timelineTimestamp = String(event.date.getTime());
      element.style.visibility = "hidden";
      const marker = new maplibregl.Marker({ element, anchor: "center" })
        .setLngLat([event.latlng.lng, event.latlng.lat])
        .setPopup(new maplibregl.Popup({ offset: 9 }).setHTML(`<strong>${escapeHtml(event.title)}</strong><br>${escapeHtml(event.date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }))}`))
        .addTo(state.map);
      state.markers.push(marker);
      points.push(event.latlng);
    }
    const sampledRecords = records.length > 500
      ? records.filter((_, index) => index % Math.ceil(records.length / 500) === 0)
      : records;
    for (const event of sampledRecords) {
      const element = document.createElement("div");
      element.className = "record-marker";
      element.dataset.timelineTimestamp = String(event.date.getTime());
      element.style.visibility = "hidden";
      const marker = new maplibregl.Marker({ element, anchor: "center" })
        .setLngLat([event.latlng.lng, event.latlng.lat])
        .setPopup(new maplibregl.Popup({ offset: 6 }).setText(`${event.date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}${event.accuracy ? ` · ±${Math.round(event.accuracy)} m` : ""}`))
        .addTo(state.map);
      state.markers.push(marker);
      points.push(event.latlng);
    }
    if (points.length) {
      if (points.length === 1) {
        state.map.flyTo({ center: [points[0].lng, points[0].lat], zoom: 15 });
      } else {
        const bounds = new maplibregl.LngLatBounds();
        for (const point of points) bounds.extend([point.lng, point.lat]);
        state.map.fitBounds(bounds, { padding: 48, maxZoom: 15 });
      }
    } else {
      state.map.flyTo({ center: [0, 20], zoom: 2 });
    }
    if (state.playback.track.length) updatePlaybackPosition(state.playback.progress);
    drawCityLabelLayer();
    updateCityLabelControl();
  }

  function updateTimelineMarkers(currentTime, force = false) {
    const now = performance.now();
    if (!force && state.playback.playing && now - state.markerUpdateAt < 60) return;
    state.markerUpdateAt = now;
    if (state.viewMode === "range") {
      for (const layer of ["range-places", "range-records"]) {
        if (state.map?.getLayer(layer)) {
          state.map.setFilter(layer, ["<=", ["get", "timestamp"], currentTime]);
        }
      }
      return;
    }
    for (const marker of state.markers) {
      const element = marker.getElement();
      element.style.visibility = Number(element.dataset.timelineTimestamp) <= currentTime ? "" : "hidden";
    }
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[char]);
  }

  function selectDay(key) {
    if (!state.days.has(key)) return;
    stopPlayback();
    state.recapActive = false;
    state.selectedDay = key;
    state.viewMode = "day";
    $("#back-to-day").classList.add("hidden");
    state.visibleMonth = new Date(`${key}T12:00:00`);
    $("#year-select").value = key.slice(0, 4);
    renderCalendar();
    renderCurrentView();
    drawMap();
    startPlayback(state.days.get(key));
  }

  function showToast(message) {
    const toast = $("#toast");
    toast.textContent = message;
    toast.classList.remove("hidden");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => toast.classList.add("hidden"), 5000);
  }

  function createExportCanvas() {
    if (!state.map || !state.mapLoaded) throw new Error("The map is not ready yet.");
    const preset = mapAspectPresets[$("#map-aspect").value];
    if (!preset) throw new Error("Choose a supported map format.");
    const canvas = document.createElement("canvas");
    canvas.width = preset.width;
    canvas.height = preset.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not create an export canvas.");
    const bounds = state.map.getContainer().getBoundingClientRect();
    if (!bounds.width || !bounds.height) throw new Error("The map has no visible size.");
    return {
      canvas,
      context,
      preset,
      scaleX: canvas.width / bounds.width,
      scaleY: canvas.height / bounds.height,
    };
  }

  function getPlaybackCarImage() {
    const svg = state.playback.marker?.getElement().querySelector("svg");
    if (!svg) return Promise.resolve(null);
    if (state.carExportImagePromise) return state.carExportImagePromise;

    const clone = svg.cloneNode(true);
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", "64");
    clone.setAttribute("height", "64");
    const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
    style.textContent = `
      .vehicle-shadow{fill:#18372b;opacity:.24}
      .vehicle-wheel{fill:#243129;stroke:#111b15;stroke-width:.8}
      .vehicle-body{fill:url(#vehicle-paint);stroke:#f7fbf8;stroke-width:1.5;stroke-linejoin:round}
      .vehicle-side{fill:url(#vehicle-side)}
      .vehicle-hood{fill:#91bda5;stroke:#dcebe1;stroke-width:.8;stroke-linejoin:round}
      .vehicle-glass{fill:url(#vehicle-glass);stroke:#e9f3ed;stroke-width:1;stroke-linejoin:round}
      .vehicle-roof{fill:#37745a;stroke:#bfd6c9;stroke-width:1;stroke-linejoin:round}
      .vehicle-rear-glass{fill:url(#vehicle-glass);stroke:#e9f3ed;stroke-width:1;stroke-linejoin:round}
      .vehicle-light{fill:#ffe49a;stroke:#fff8de;stroke-width:.7}
      .vehicle-highlight{fill:none;stroke:rgba(255,255,255,.6);stroke-width:.8;stroke-linecap:round}
    `;
    clone.insertBefore(style, clone.firstChild);
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], {
      type: "image/svg+xml;charset=utf-8",
    }));
    const image = new Image();
    state.carExportImagePromise = new Promise((resolve, reject) => {
      image.onload = () => {
        URL.revokeObjectURL(url);
        resolve(image);
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("The car icon could not be prepared for export."));
      };
      image.src = url;
    });
    return state.carExportImagePromise;
  }

  async function createCarAvatar(file) {
    const sourceUrl = URL.createObjectURL(file);
    const sourceImage = new Image();
    try {
      await new Promise((resolve, reject) => {
        sourceImage.onload = resolve;
        sourceImage.onerror = () => reject(new Error("Choose a supported image file."));
        sourceImage.src = sourceUrl;
      });
    } finally {
      URL.revokeObjectURL(sourceUrl);
    }

    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not prepare the avatar image.");

    const cropSize = Math.min(sourceImage.naturalWidth, sourceImage.naturalHeight);
    if (!cropSize) throw new Error("The selected image has no usable dimensions.");
    context.beginPath();
    context.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    context.clip();
    context.drawImage(
      sourceImage,
      (sourceImage.naturalWidth - cropSize) / 2,
      (sourceImage.naturalHeight - cropSize) / 2,
      cropSize,
      cropSize,
      0,
      0,
      size,
      size,
    );

    let dataUrl;
    try {
      dataUrl = canvas.toDataURL("image/png");
    } catch (error) {
      throw new Error(`The avatar image could not be processed: ${error.message}`);
    }
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error("The cropped avatar could not be loaded."));
      image.src = dataUrl;
    });
    return { image, dataUrl };
  }

  function updatePlaybackCarAvatar() {
    const element = state.playback.marker?.getElement();
    if (!element) return;
    let avatar = element.querySelector(".playback-car-avatar");
    if (!state.carAvatarDataUrl) {
      avatar?.remove();
      return;
    }
    if (!avatar) {
      avatar = document.createElement("img");
      avatar.className = "playback-car-avatar";
      avatar.alt = "";
      avatar.draggable = false;
      element.append(avatar);
    }
    avatar.src = state.carAvatarDataUrl;
  }

  function clearCarAvatar() {
    state.carAvatarImage = null;
    state.carAvatarDataUrl = null;
    updatePlaybackCarAvatar();
    $("#upload-car-avatar").textContent = "Add driver avatar";
    $("#clear-car-avatar").hidden = true;
  }

  function wrapCanvasText(context, text, maxWidth) {
    const lines = [];
    let line = "";
    for (const word of text.split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && context.measureText(candidate).width > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  function drawRecordingStatsOverlay(exportCanvas) {
    const { context, preset, scaleX, scaleY } = exportCanvas;
    const isPhone = $("#map-aspect").value === "phone";
    const theme = exportThemes[$("#export-theme").value] || exportThemes.minimal;
    const marginX = isPhone ? preset.width * 0.07 : 20 * scaleX;
    const marginY = isPhone ? preset.height * 0.19 : 20 * scaleY;
    const paddingX = (isPhone ? 17 : 17) * scaleX;
    const paddingY = (isPhone ? 12 : 13) * scaleY;
    const kickerSize = 8 * scaleX;
    const titleSize = (isPhone ? 14 : 17) * scaleX;
    const summarySize = 9 * scaleX;
    const safeRight = isPhone ? preset.width * 0.22 : marginX;
    const maxCardWidth = preset.width - marginX - safeRight;
    const maxTextWidth = maxCardWidth - paddingX * 2;
    const kicker = state.recapActive
      ? "YEAR IN REVIEW"
      : $("#export-theme").value === "editorial"
        ? `FIELD NOTES / ${$("#selected-date").textContent.trim()}`
        : $("#date-mode-label").textContent.trim();
    const title = state.recapActive ? `${state.rangeStart.slice(0, 4)} · Every road you took` : $("#selected-date").textContent.trim();
    const summaryLinesText = [$("#selected-day-summary").textContent.trim()];
    if (state.recapActive) {
      const stats = recapStats(getRangeEvents());
      const unit = $("#distance-unit").value;
      const distance = Math.round(unit === "mi" ? stats.distance / 1.609344 : stats.distance);
      const activeMonth = stats.activeMonth
        ? new Date(`${stats.activeMonth[0]}-01T12:00:00`).toLocaleDateString(undefined, { month: "long" })
        : "—";
      summaryLinesText.push(
        `${distance} ${unit} traveled · ${stats.days} days explored`,
        `${stats.places} unique places · ${stats.cities} cities found`,
        `Most active month: ${activeMonth}`,
      );
    }
    const summary = summaryLinesText.join(" · ");

    context.save();
    context.font = `700 ${kickerSize}px sans-serif`;
    const kickerWidth = context.measureText(kicker).width;
    context.font = `500 ${titleSize}px ${theme.font}`;
    const titleLines = wrapCanvasText(context, title, maxTextWidth);
    context.font = `400 ${summarySize}px sans-serif`;
    const summaryLines = wrapCanvasText(context, summary, maxTextWidth);
    const contentWidth = Math.max(
      kickerWidth,
      ...titleLines.map((line) => context.measureText(line).width),
      ...summaryLines.map((line) => context.measureText(line).width),
    );
    const cardWidth = Math.min(maxCardWidth, Math.max(205 * scaleX, contentWidth + paddingX * 2));
    const kickerLineHeight = kickerSize * 1.4;
    const titleLineHeight = titleSize * 1.2;
    const summaryLineHeight = summarySize * 1.5;
    const cardHeight = paddingY * 2 + kickerLineHeight + 5 * scaleY
      + titleLines.length * titleLineHeight + 5 * scaleY
      + summaryLines.length * summaryLineHeight;

    context.beginPath();
    context.moveTo(marginX + 3 * scaleX, marginY);
    context.lineTo(marginX + cardWidth - 3 * scaleX, marginY);
    context.quadraticCurveTo(marginX + cardWidth, marginY, marginX + cardWidth, marginY + 3 * scaleY);
    context.lineTo(marginX + cardWidth, marginY + cardHeight - 3 * scaleY);
    context.quadraticCurveTo(marginX + cardWidth, marginY + cardHeight, marginX + cardWidth - 3 * scaleX, marginY + cardHeight);
    context.lineTo(marginX + 3 * scaleX, marginY + cardHeight);
    context.quadraticCurveTo(marginX, marginY + cardHeight, marginX, marginY + cardHeight - 3 * scaleY);
    context.lineTo(marginX, marginY + 3 * scaleY);
    context.quadraticCurveTo(marginX, marginY, marginX + 3 * scaleX, marginY);
    context.closePath();
    context.shadowColor = "rgba(39,59,47,.12)";
    context.shadowBlur = 18 * scaleX;
    context.shadowOffsetY = 4 * scaleY;
    context.fillStyle = theme.card;
    context.fill();
    context.shadowColor = "transparent";
    context.shadowBlur = 0;
    context.shadowOffsetY = 0;
    context.strokeStyle = theme.border;
    context.lineWidth = Math.max(1, scaleX);
    context.stroke();
    if ($("#export-theme").value === "editorial") {
      context.save();
      context.strokeStyle = theme.ink;
      context.lineWidth = Math.max(1, 1.5 * scaleX);
      context.strokeRect(marginX + 4 * scaleX, marginY + 4 * scaleY, cardWidth - 8 * scaleX, cardHeight - 8 * scaleY);
      context.fillStyle = theme.ink;
      for (let perforationY = marginY + 10 * scaleY; perforationY < marginY + cardHeight - 8 * scaleY; perforationY += 12 * scaleY) {
        context.fillRect(marginX + 7 * scaleX, perforationY, 2 * scaleX, 4 * scaleY);
        context.fillRect(marginX + cardWidth - 9 * scaleX, perforationY, 2 * scaleX, 4 * scaleY);
      }
      context.restore();
    }

    let textY = marginY + paddingY;
    context.textBaseline = "top";
    context.fillStyle = theme.muted;
    context.font = `700 ${kickerSize}px sans-serif`;
    context.fillText(kicker, marginX + paddingX, textY);
    textY += kickerLineHeight + 5 * scaleY;
    context.fillStyle = theme.ink;
    context.font = `500 ${titleSize}px ${theme.font}`;
    for (const line of titleLines) {
      context.fillText(line, marginX + paddingX, textY);
      textY += titleLineHeight;
    }
    textY += 5 * scaleY;
    context.fillStyle = theme.muted;
    context.font = `400 ${summarySize}px sans-serif`;
    for (const line of summaryLines) {
      context.fillText(line, marginX + paddingX, textY);
      textY += summaryLineHeight;
    }
    context.restore();
  }

  function drawExportRoute(context, scaleX, scaleY, theme) {
    const track = state.playback.track;
    if (track.length < 2) return;
    const steps = Math.max(1, Math.ceil(track.length / 2000));
    const end = Math.min(track.length - 1, Math.floor(state.playback.progress * (track.length - 1)));
    if (end < 1) return;
    context.save();
    context.beginPath();
    for (let index = 0; index <= end; index += steps) {
      const point = state.map.project([track[index].lng, track[index].lat]);
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      if (index === 0) context.moveTo(point.x * scaleX, point.y * scaleY);
      else context.lineTo(point.x * scaleX, point.y * scaleY);
    }
    const finalPoint = state.map.project([track[end].lng, track[end].lat]);
    context.lineTo(finalPoint.x * scaleX, finalPoint.y * scaleY);
    context.strokeStyle = theme.route;
    context.lineWidth = 3.2 * Math.min(scaleX, scaleY);
    context.lineCap = "round";
    context.lineJoin = "round";
    if ($("#export-theme").value === "midnight") {
      context.shadowColor = "#52f4ee";
      context.shadowBlur = 12 * scaleX;
    }
    context.stroke();
    context.restore();
  }

  function drawExportWatermark({ context, preset, scaleX, scaleY }) {
    const isPhone = $("#map-aspect").value === "phone";
    const theme = exportThemes[$("#export-theme").value] || exportThemes.minimal;
    const fontSize = Math.max(10, 10 * scaleX);
    const paddingX = 8 * scaleX;
    const paddingY = 5 * scaleY;
    context.save();
    context.font = `600 ${fontSize}px sans-serif`;
    const text = "Made with ADWaypoint";
    const textWidth = context.measureText(text).width;
    const width = textWidth + paddingX * 2;
    const height = fontSize + paddingY * 2;
    const x = isPhone ? preset.width * 0.07 : preset.width - width - 20 * scaleX;
    const y = isPhone ? preset.height * 0.72 : preset.height - height - 19 * scaleY;
    context.fillStyle = theme.watermark;
    context.fillRect(x, y, width, height);
    context.fillStyle = theme.muted;
    context.textBaseline = "top";
    context.fillText(text, x + paddingX, y + paddingY);
    context.restore();
  }

  function paintExportFrame(exportCanvas, carImage, includeStatsOverlay = false) {
    const { canvas, context, preset, scaleX, scaleY } = exportCanvas;
    const mapCanvas = state.map.getCanvas();
    const theme = exportThemes[$("#export-theme").value] || exportThemes.minimal;
    context.fillStyle = "#e9eee7";
    context.fillRect(0, 0, canvas.width, canvas.height);
    if ("filter" in context) context.filter = theme.filter;
    context.drawImage(mapCanvas, 0, 0, canvas.width, canvas.height);
    if ("filter" in context) context.filter = "none";
    drawExportRoute(context, scaleX, scaleY, theme);

    for (const marker of state.markers) {
      const element = marker.getElement();
      if (element.style.visibility === "hidden") continue;
      const position = state.map.project(marker.getLngLat());
      const x = position.x * scaleX;
      const y = position.y * scaleY;
      context.beginPath();
      if (element.classList.contains("place-marker")) {
        context.arc(x, y, 6.5 * scaleX, 0, Math.PI * 2);
        context.fillStyle = colors.terra;
        context.fill();
        context.lineWidth = 2 * scaleX;
        context.strokeStyle = "#fff";
        context.stroke();
      } else {
        context.arc(x, y, 3.5 * scaleX, 0, Math.PI * 2);
        context.fillStyle = "rgba(36,91,71,.72)";
        context.fill();
        context.lineWidth = scaleX;
        context.strokeStyle = "#fff";
        context.stroke();
      }
    }

    if (carImage && state.playback.marker) {
      const marker = state.playback.marker;
      const position = state.map.project(marker.getLngLat());
      const transform = getComputedStyle(marker.getElement()).transform;
      const matrix = transform === "none" ? new DOMMatrixReadOnly() : new DOMMatrixReadOnly(transform);
      const rotation = Math.atan2(matrix.b, matrix.a);
      const size = 46 * Math.min(scaleX, scaleY);
      context.save();
      context.translate(position.x * scaleX, position.y * scaleY);
      context.rotate(rotation);
      context.drawImage(carImage, -size / 2, -size / 2, size, size);
      if (state.carAvatarImage) {
        const avatarSize = size * 0.34;
        const avatarRadius = avatarSize / 2;
        context.beginPath();
        context.arc(0, 0, avatarRadius, 0, Math.PI * 2);
        context.save();
        context.clip();
        context.drawImage(state.carAvatarImage, -avatarRadius, -avatarRadius, avatarSize, avatarSize);
        context.restore();
        context.beginPath();
        context.arc(0, 0, avatarRadius, 0, Math.PI * 2);
        context.lineWidth = Math.max(1, 1.5 * scaleX);
        context.strokeStyle = "#fff";
        context.stroke();
      }
      context.restore();
    }
    if (includeStatsOverlay) drawRecordingStatsOverlay(exportCanvas);
    drawExportWatermark(exportCanvas);
    return preset;
  }

  function canvasToBlob(canvas, type) {
    return new Promise((resolve, reject) => {
      try {
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error("The browser could not create the image."));
        }, type);
      } catch (error) {
        reject(error);
      }
    });
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function updateShareActions(blob, filename) {
    state.lastExport = { blob, filename };
    const format = filename.split(".").at(-1)?.toUpperCase() || "export";
    $("#share-export").textContent = `Share latest ${format} export`;
    $("#share-export").classList.remove("hidden");
    $("#share-composer").open = true;
  }

  function clearShareActions() {
    state.lastExport = null;
    $("#share-export").classList.add("hidden");
    $("#share-export").textContent = "Share latest export";
  }

  function socialCaption() {
    if (state.recapActive) return recapCaption();
    const title = $("#selected-date").textContent.trim();
    return `A little further: ${title}. Replaying my places and paths with ADWaypoint. #ADWaypoint #GoogleTimeline`;
  }

  function shareCaption() {
    return $("#share-caption").value.trim() || socialCaption();
  }

  async function shareLastExport() {
    if (!state.lastExport) return;
    const { blob, filename } = state.lastExport;
    if (typeof navigator.share === "function" && typeof File === "function") {
      const file = new File([blob], filename, { type: blob.type });
      try {
        if (!navigator.canShare || navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: "My trip with ADWaypoint", text: shareCaption() });
          return;
        }
      } catch (error) {
        if (error.name === "AbortError") return;
        downloadBlob(blob, filename);
        showToast(`Could not share the export, so it was downloaded again: ${error.message}`);
        return;
      }
    }
    downloadBlob(blob, filename);
    showToast("File sharing is not available here, so the export was downloaded again.");
  }

  async function copySocialCaption(event) {
    const caption = event?.currentTarget?.id === "copy-recap-caption" ? recapCaption() : shareCaption();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(caption);
      } else {
        const field = document.createElement("textarea");
        field.value = caption;
        field.setAttribute("readonly", "");
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.append(field);
        field.select();
        const copied = document.execCommand("copy");
        field.remove();
        if (!copied) throw new Error("clipboard access was denied");
      }
      showToast("Caption copied. Paste it into your post.");
    } catch (error) {
      showToast(`Could not copy the caption: ${error.message}`);
    }
  }

  async function exportMapPng() {
    const exportCanvas = createExportCanvas();
    const carImage = await getPlaybackCarImage();
    const preset = paintExportFrame(exportCanvas, carImage, $("#recording-stats-overlay").checked);
    const blob = await canvasToBlob(exportCanvas.canvas, "image/png");
    const aspect = $("#map-aspect").value;
    const filename = `adwaypoint-${aspect}-${preset.width}x${preset.height}.png`;
    downloadBlob(blob, filename);
    updateShareActions(blob, filename);
    showToast("Map image downloaded. Export was created on this device.");
  }

  function stopMapVideoRecording({ discard = false, pausePlayback: pause = false } = {}) {
    const recorder = state.videoRecorder;
    if (!recorder) return;
    if (discard) state.discardVideo = true;
    if (pause && state.playback.playing) pausePlayback();
    if (state.videoFrame) cancelAnimationFrame(state.videoFrame);
    state.videoFrame = 0;
    if (recorder.state === "recording") recorder.stop();
  }

  function getVideoMimeType(format) {
    if (!window.MediaRecorder || typeof HTMLCanvasElement.prototype.captureStream !== "function") return null;
    return videoMimeTypes[format].find((type) => window.MediaRecorder.isTypeSupported(type)) || null;
  }

  function updateVideoButtons(activeFormat = null) {
    for (const format of videoFormats) {
      const button = $(`#record-map-${format}`);
      const active = format === activeFormat;
      const label = videoFormatLabels[format];
      button.disabled = activeFormat !== null && !active;
      button.textContent = active ? "Stop recording" : `Record ${label}`;
      button.setAttribute("aria-label", active ? `Stop ${label} recording` : `Record ${label} video`);
    }
    $("#recording-stats-overlay").disabled = activeFormat !== null;
    $("#upload-car-avatar").disabled = activeFormat !== null;
    $("#clear-car-avatar").disabled = activeFormat !== null;
  }

  async function startMapVideoRecording(format) {
    if (!state.playback.track.length) throw new Error("Load a timeline with mapped locations before recording.");
    if (!state.map || !state.mapLoaded) throw new Error("The map is not ready yet.");
    const mimeType = getVideoMimeType(format);
    if (!mimeType) throw new Error(`${videoFormatLabels[format]} recording is not supported by this browser.`);
    const includeStatsOverlay = $("#recording-stats-overlay").checked;
    const exportCanvas = createExportCanvas();
    const carImage = await getPlaybackCarImage();
    paintExportFrame(exportCanvas, carImage, includeStatsOverlay);
    const stream = exportCanvas.canvas.captureStream(30);
    let recorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType });
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop());
      throw error;
    }

    const chunks = [];
    state.videoRecorder = recorder;
    state.videoFormat = format;
    state.discardVideo = false;
    updateVideoButtons(format);
    $("#map-aspect").disabled = true;
    $("#export-map-png").disabled = true;
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onerror = (event) => {
      showToast(`Video recording failed: ${event.error?.message || "the browser could not capture the map."}`);
      stopMapVideoRecording({ discard: true });
    };
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      state.videoRecorder = null;
      state.videoFormat = null;
      updateVideoButtons();
      $("#map-aspect").disabled = false;
      $("#export-map-png").disabled = false;
      if (!state.discardVideo && chunks.length) {
        const blob = new Blob(chunks, { type: recorder.mimeType || mimeType });
        const aspect = $("#map-aspect").value;
        const filename = `adwaypoint-${aspect}-timeline.${format}`;
        downloadBlob(blob, filename);
        updateShareActions(blob, filename);
        showToast(`${videoFormatLabels[format]} video downloaded. Export was created on this device.`);
      } else if (!state.discardVideo) {
        showToast("The browser did not produce any video data.");
      }
      state.discardVideo = false;
    };
    try {
      recorder.start(250);
    } catch (error) {
      state.videoRecorder = null;
      state.videoFormat = null;
      stream.getTracks().forEach((track) => track.stop());
      updateVideoButtons();
      $("#map-aspect").disabled = false;
      $("#export-map-png").disabled = false;
      throw error;
    }

    pausePlayback();
    resetPlaybackCamera();
    state.playback.followCamera = $("#playback-animation").value !== "full-route";
    if (!state.playback.followCamera) fitPlaybackOverview(0);
    updatePlaybackPosition(0);
    paintExportFrame(exportCanvas, carImage, includeStatsOverlay);
    resumePlayback();
    let playbackFinishedAt = null;
    let lastFrameAt = 0;
    const drawFrame = (now) => {
      if (state.videoRecorder !== recorder) return;
      if (now - lastFrameAt >= 1000 / 30) {
        lastFrameAt = now;
        try {
          paintExportFrame(exportCanvas, carImage, includeStatsOverlay);
        } catch (error) {
          showToast(`Video recording failed: ${error.message}`);
          stopMapVideoRecording({ discard: true });
          return;
        }
      }
      if (state.playback.progress >= 1 && !state.playback.playing) {
        playbackFinishedAt ??= performance.now();
        if (performance.now() - playbackFinishedAt >= 2000) {
          stopMapVideoRecording();
          return;
        }
      } else {
        playbackFinishedAt = null;
      }
      state.videoFrame = requestAnimationFrame(drawFrame);
    };
    state.videoFrame = requestAnimationFrame(drawFrame);
  }

  function photonKey(latlng) {
    return `${latlng.lat.toFixed(5)},${latlng.lng.toFixed(5)}`;
  }

  function applyPhotonResult(event, result) {
    event.needsGeocoding = false;
    if (!result) return;
    event.title = result.title;
    event.subtitle = result.subtitle;
  }

  function applyPhotonCacheToEvents(events) {
    for (const event of events) {
      if (event.kind !== "place" || !event.needsGeocoding || !event.latlng) continue;
      const key = photonKey(event.latlng);
      if (photonCache.has(key)) applyPhotonResult(event, photonCache.get(key));
    }
  }

  function updateGeocodeControl(events) {
    const button = $("#resolve-places");
    const note = $("#geocode-note");
    const keys = new Set();
    for (const event of events) {
      if (event.kind === "place" && event.needsGeocoding && event.latlng) {
        const key = photonKey(event.latlng);
        if (!photonCache.has(key)) keys.add(key);
      }
    }
    button.classList.toggle("hidden", !keys.size);
    note.classList.toggle("hidden", !keys.size);
    button.disabled = state.geocoding;
    if (state.geocoding && state.geocodeProgress) {
      button.textContent = `Looking up ${state.geocodeProgress.completed}/${state.geocodeProgress.total}…`;
    } else {
      const count = Math.min(keys.size, 50);
      button.textContent = `Find missing place names (${count}${keys.size > count ? "+" : ""})`;
    }
  }

  function sampleCityLookupPoints(track = state.playback.track) {
    if (!track.length) return [];
    if (track.length === 1) return [track[0]];
    let totalDistance = 0;
    for (let index = 1; index < track.length; index += 1) {
      totalDistance += distanceMeters(track[index - 1], track[index]);
    }
    if (!totalDistance) return [track[0]];
    const spacing = Math.max(30000, totalDistance / (maxCityLookups - 1));
    const sampled = [track[0]];
    let distance = 0;
    let nextSample = spacing;
    for (let index = 1; index < track.length && sampled.length < maxCityLookups - 1; index += 1) {
      distance += distanceMeters(track[index - 1], track[index]);
      if (distance >= nextSample) {
        sampled.push(track[index]);
        nextSample += spacing;
      }
    }
    sampled.push(track.at(-1));
    return [...new Map(sampled.map((point) => [photonKey(point), point])).values()];
  }

  function cityLabelFeatures(track = state.playback.track) {
    const labels = new Map();
    for (const point of sampleCityLookupPoints(track)) {
      const result = photonCache.get(photonKey(point));
      if (!result?.city) continue;
      const name = result.city.trim();
      if (!name) continue;
      const key = `${(result.country || "").toLocaleLowerCase()}|${name.toLocaleLowerCase()}`;
      if (labels.has(key)) continue;
      labels.set(key, {
        type: "Feature",
        properties: { name },
        geometry: { type: "Point", coordinates: [point.lng, point.lat] },
      });
    }
    return [...labels.values()];
  }

  function drawCityLabelLayer() {
    if (!state.map || !state.mapLoaded) return;
    const id = "timeline-city-labels";
    const features = cityLabelFeatures();
    const source = state.map.getSource(id);
    if (!features.length) {
      if (state.map.getLayer(id)) state.map.removeLayer(id);
      if (source) state.map.removeSource(id);
      return;
    }
    const data = { type: "FeatureCollection", features };
    if (source) {
      source.setData(data);
      return;
    }
    state.map.addSource(id, { type: "geojson", data });
    state.map.addLayer({
      id,
      type: "symbol",
      source: id,
      minzoom: 0,
      maxzoom: 3,
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Bold"],
        "text-max-width": 8,
        "text-offset": [0, 0.2],
        "text-size": 12,
      },
      maxzoom: 16,
      paint: {
        "text-color": "#245b47",
        "text-halo-color": "#fff",
        "text-halo-width": 2,
      },
    });
  }

  function updateCityLabelControl() {
    const button = $("#resolve-city-labels");
    if (!button) return;
    const isRelevant = state.playback.track.length > 0;
    const points = sampleCityLookupPoints();
    const needsLookup = points.some((point) => {
      const key = photonKey(point);
      if (!photonCache.has(key)) return true;
      const result = photonCache.get(key);
      return result !== null && !Object.prototype.hasOwnProperty.call(result, "city");
    });
    const labels = cityLabelFeatures().length;
    button.classList.toggle("hidden", !isRelevant);
    $("#city-label-note").classList.toggle("hidden", !isRelevant);
    button.disabled = !isRelevant || state.geocoding || (!needsLookup && !labels);
    button.textContent = state.geocodeMode === "cities" && state.geocodeProgress
      ? `Finding cities ${state.geocodeProgress.completed}/${state.geocodeProgress.total}…`
      : needsLookup ? "Find city names" : labels ? "Show city names" : "No city names found";
    button.setAttribute("aria-label", needsLookup
      ? "Find city names using Photon; sends up to 30 sampled route coordinates"
      : "Show city names from Photon results cached in this browser");
  }

  function loadPhotonCache() {
    try {
      const saved = localStorage.getItem(photonCacheKey);
      if (!saved) return;
      const entries = JSON.parse(saved);
      if (!Array.isArray(entries)) throw new Error("saved data has an invalid format");
      for (const entry of entries) {
        if (!Array.isArray(entry) || entry.length !== 2) continue;
        const [key, value] = entry;
        if (typeof key !== "string" || (value !== null && (
          !value
          || typeof value.title !== "string"
          || (value.city != null && typeof value.city !== "string")
          || (value.country != null && typeof value.country !== "string")
        ))) continue;
        photonCache.set(key, value);
      }
    } catch (error) {
      showToast(`Could not load saved Photon place names: ${error.message}`);
    }
  }

  function savePhotonCache() {
    try {
      localStorage.setItem(photonCacheKey, JSON.stringify([...photonCache]));
      return null;
    } catch (error) {
      return error;
    }
  }

  function formatPhotonResult(feature) {
    const properties = feature?.properties;
    if (!properties) return null;
    const street = [properties.housenumber || properties.house_number, properties.street].filter(Boolean).join(" ");
    const choices = [
      properties.name,
      street,
      properties.neighbourhood,
      properties.suburb,
      properties.district,
      properties.city,
      properties.town,
      properties.village,
      properties.municipality,
      properties.county,
      properties.state,
      properties.country,
    ].map((value) => typeof value === "string" ? value.trim() : "").filter(Boolean);
    const title = choices[0];
    if (!title) return null;
    const subtitle = [...new Set(choices.slice(1).filter((value) => value.toLowerCase() !== title.toLowerCase()))]
      .slice(0, 3)
      .join(" · ");
    const cityName = [properties.city, properties.town, properties.village, properties.municipality]
      .find((value) => typeof value === "string" && value.trim())?.trim();
    const placeName = ["city", "town", "village"].includes(String(properties.osm_value || "").toLowerCase())
      ? (typeof properties.name === "string" ? properties.name.trim() : "")
      : null;
    return {
      title,
      subtitle,
      city: cityName || placeName || null,
      country: typeof properties.country === "string" ? properties.country.trim() : null,
    };
  }

  async function lookupPhoton(latlng, signal) {
    const params = new URLSearchParams({
      lat: String(latlng.lat),
      lon: String(latlng.lng),
      limit: "1",
      lang: navigator.language.split("-")[0] || "en",
    });
    const response = await fetch(`https://photon.komoot.io/reverse?${params}`, {
      headers: { Accept: "application/geo+json" },
      signal,
    });
    if (!response.ok) throw new Error(`Photon returned HTTP ${response.status}`);
    const data = await response.json();
    return formatPhotonResult(data.features?.[0]);
  }

  async function lookupPhotonBatch(batch, mode) {
    const controller = new AbortController();
    state.geocoding = true;
    state.geocodeMode = mode;
    state.geocodeController = controller;
    state.geocodeProgress = { completed: 0, total: batch.length };
    updateGeocodeControl(currentViewEvents());
    updateCityLabelControl();
    let resolved = 0;
    let notFound = 0;
    let failed = 0;
    let firstError = "";
    let lastRequestAt = 0;
    try {
      for (const [key, latlng] of batch) {
        if (controller.signal.aborted) break;
        const wait = Math.max(0, 1000 - (Date.now() - lastRequestAt));
        if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
        if (controller.signal.aborted) break;
        lastRequestAt = Date.now();
        try {
          const result = await lookupPhoton(latlng, controller.signal);
          const cached = photonCache.get(key);
          if (result) photonCache.set(key, { ...cached, ...result });
          else if (!photonCache.has(key)) photonCache.set(key, null);
          else if (cached && !Object.prototype.hasOwnProperty.call(cached, "city")) {
            photonCache.set(key, { ...cached, city: null });
          }
          if (mode === "cities" ? Boolean(result?.city) : Boolean(result)) resolved += 1;
          else notFound += 1;
        } catch (error) {
          if (controller.signal.aborted) break;
          failed += 1;
          if (!firstError) firstError = error.message;
        }
        state.geocodeProgress.completed += 1;
        updateGeocodeControl(currentViewEvents());
        updateCityLabelControl();
      }
    } finally {
      state.geocoding = false;
      state.geocodeMode = null;
      state.geocodeController = null;
      state.geocodeProgress = null;
      updateGeocodeControl(currentViewEvents());
      updateCityLabelControl();
    }
    return { aborted: controller.signal.aborted, resolved, notFound, failed, firstError };
  }

  async function resolvePlaceNames() {
    if (state.geocoding) return;
    const candidates = new Map();
    for (const event of currentViewEvents()) {
      if (event.kind !== "place" || !event.needsGeocoding || !event.latlng) continue;
      const key = photonKey(event.latlng);
      if (!photonCache.has(key) && !candidates.has(key)) candidates.set(key, event.latlng);
    }
    const batch = [...candidates.entries()].slice(0, 50);
    if (!batch.length) {
      updateGeocodeControl(currentViewEvents());
      return;
    }
    const result = await lookupPhotonBatch(batch, "places");
    if (result.aborted) return;
    applyPhotonCacheToEvents(state.events);
    buildDays();
    renderCurrentView();
    drawMap();
    const cacheError = savePhotonCache();
    const summary = `${result.resolved} place names found${result.notFound ? `, ${result.notFound} not found` : ""}${result.failed ? `, ${result.failed} lookup${result.failed === 1 ? "" : "s"} failed (${result.firstError})` : ""}.`;
    showToast(cacheError
      ? `${summary} Names are available for this session, but the browser could not save its local cache: ${cacheError.message}`
      : `${summary} Place names are cached in this browser.`);
  }

  async function resolveCityLabels() {
    if (state.geocoding) return;
    const candidates = sampleCityLookupPoints().filter((point) => {
      const key = photonKey(point);
      if (!photonCache.has(key)) return true;
      const result = photonCache.get(key);
      return result !== null && !Object.prototype.hasOwnProperty.call(result, "city");
    });
    const batch = candidates.map((point) => [photonKey(point), point]);
    if (!batch.length) {
      drawCityLabelLayer();
      showToast(cityLabelFeatures().length
        ? "City names added from Photon results cached in this browser."
        : "No city names were available in the cached Photon results; no coordinates were sent.");
      return;
    }
    const result = await lookupPhotonBatch(batch, "cities");
    if (result.aborted) return;
    drawCityLabelLayer();
    const cacheError = savePhotonCache();
    const count = cityLabelFeatures().length;
    const summary = `${count} city label${count === 1 ? "" : "s"} found${result.notFound ? `, ${result.notFound} route points had no city name` : ""}${result.failed ? `, ${result.failed} lookup${result.failed === 1 ? "" : "s"} failed (${result.firstError})` : ""}.`;
    showToast(cacheError
      ? `${summary} Names are available for this session, but the browser could not save its local cache: ${cacheError.message}`
      : `${summary} City names are cached in this browser.`);
  }

  function currentViewEvents() {
    return state.viewMode === "range" ? getRangeEvents() : state.days.get(state.selectedDay) || [];
  }

  function resetPlaybackSummary(events) {
    const playback = state.playback;
    playback.summaryEvents = events;
    playback.summaryCursor = 0;
    playback.summaryDayKeys.clear();
    playback.summaryCounts = { days: 0, places: 0, movements: 0, points: 0 };
    playback.summaryTime = Number.NEGATIVE_INFINITY;
  }

  function updatePlaybackSummary(currentTime, complete = false) {
    const playback = state.playback;
    if (currentTime < playback.summaryTime) resetPlaybackSummary(playback.summaryEvents);
    while (
      playback.summaryCursor < playback.summaryEvents.length
      && (complete || playback.summaryEvents[playback.summaryCursor].date.getTime() <= currentTime)
    ) {
      const event = playback.summaryEvents[playback.summaryCursor];
      const day = dateKey(event.date);
      if (!playback.summaryDayKeys.has(day)) {
        playback.summaryDayKeys.add(day);
        playback.summaryCounts.days += 1;
      }
      if (event.kind === "place") playback.summaryCounts.places += 1;
      else if (event.kind === "activity") playback.summaryCounts.movements += 1;
      else if (event.kind === "record") playback.summaryCounts.points += 1;
      playback.summaryCursor += 1;
    }
    playback.summaryTime = currentTime;
    const { days, places, movements, points } = playback.summaryCounts;
    if (state.viewMode === "range") {
      $("#selected-day-summary").textContent = `${days.toLocaleString()} day${days === 1 ? "" : "s"} · ${places.toLocaleString()} place${places === 1 ? "" : "s"} · ${movements.toLocaleString()} movement${movements === 1 ? "" : "s"} · ${points.toLocaleString()} point${points === 1 ? "" : "s"}`;
    } else {
      $("#selected-day-summary").textContent = `${places.toLocaleString()} place${places === 1 ? "" : "s"} · ${movements.toLocaleString()} movement${movements === 1 ? "" : "s"} · ${points.toLocaleString()} location point${points === 1 ? "" : "s"}`;
    }
  }

  function createPlaybackTrack(events) {
    const track = [];
    for (const event of events) {
      const path = event.kind === "activity" ? (event.path || []).filter(Boolean) : [];
      if (path.length > 1) {
        const start = event.date.getTime();
        const end = event.end?.getTime() || start;
        path.forEach((point, index) => {
          const fraction = index / (path.length - 1);
          track.push({
            date: new Date(start + (end - start) * fraction),
            lat: point.lat,
            lng: point.lng,
          });
        });
      } else if (event.latlng) {
        track.push({ date: event.date, lat: event.latlng.lat, lng: event.latlng.lng });
        if (event.kind === "place" && event.end) {
          track.push({ date: event.end, lat: event.latlng.lat, lng: event.latlng.lng });
        }
      }
    }
    track.sort((a, b) => a.date - b.date);
    const maxPoints = 20000;
    if (track.length > maxPoints) {
      const stride = Math.ceil((track.length - 1) / (maxPoints - 1));
      const sampled = track.filter((_, index) => index % stride === 0);
      if (sampled.at(-1) !== track.at(-1)) sampled.push(track.at(-1));
      return sampled;
    }
    return track;
  }

  function setPlaybackButton(playing) {
    const button = $("#playback-toggle");
    button.textContent = playing ? "Pause" : "Play";
    button.setAttribute("aria-label", playing ? "Pause timeline" : "Play timeline");
    button.title = playing ? "Pause timeline" : "Play timeline";
  }

  function removePlaybackMarker() {
    if (state.playback.marker) {
      state.playback.marker.remove();
      state.playback.marker = null;
    }
  }

  function ensurePlaybackMarker(lng, lat, bearing) {
    if (!state.map || !state.mapLoaded || state.playback.marker || !state.playback.track.length) return;
    const element = document.createElement("div");
    element.className = "playback-marker";
    element.setAttribute("aria-label", "Animated timeline vehicle");
    element.innerHTML = `
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <linearGradient id="vehicle-paint" x1="12" y1="8" x2="51" y2="55" gradientUnits="userSpaceOnUse">
            <stop stop-color="#70A789"/>
            <stop offset=".42" stop-color="#34745A"/>
            <stop offset="1" stop-color="#173F32"/>
          </linearGradient>
          <linearGradient id="vehicle-glass" x1="20" y1="14" x2="44" y2="48" gradientUnits="userSpaceOnUse">
            <stop stop-color="#F3FAF6"/>
            <stop offset=".5" stop-color="#B8D3C6"/>
            <stop offset="1" stop-color="#789D8B"/>
          </linearGradient>
          <linearGradient id="vehicle-side" x1="13" y1="0" x2="30" y2="0" gradientUnits="userSpaceOnUse">
            <stop stop-color="#173F32"/>
            <stop offset="1" stop-color="#498467"/>
          </linearGradient>
        </defs>
        <ellipse cx="33" cy="35" rx="19" ry="25" class="vehicle-shadow"/>
        <path d="m16 17-4-1-2 9 5 2m35-10 4 1 1 9-5 1M14 38l-4 1v9l6 1m34-11 5 1v9l-6 1" class="vehicle-wheel"/>
        <path d="M21 7c-3 0-5 2-6 5l-4 12 3 22c0 2 2 4 4 5l10 7c2 2 5 2 7 0l10-7c2-1 4-3 4-5l3-22-4-12c-1-3-3-5-6-5H21Z" class="vehicle-body"/>
        <path d="m16 15-4 10 3 20c0 2 2 4 4 5l8 6-2-16-1-24-3-10c-2 1-4 4-5 9Z" class="vehicle-side"/>
        <path d="M17 14c1-4 3-5 6-5h2l2 5-3 7H14l3-7Z" class="vehicle-hood"/>
        <path d="M19 22h26l-3 7H20l-1-7Z" class="vehicle-glass"/>
        <path d="m20 31 2-1h20l2 2-1 7H21l-1-8Z" class="vehicle-roof"/>
        <path d="M21 41h23l3 4-9 7H28l-9-7 2-4Z" class="vehicle-rear-glass"/>
        <path d="m15 13 3-4 4-1-2 6h-6l1-1Zm31 0-3-4-4-1 2 6h6l-1-1Z" class="vehicle-light"/>
        <path d="M22 12h2m17 0h2M21 45l7 6m14-6-7 6" class="vehicle-highlight"/>
      </svg>`;
    if (state.carAvatarDataUrl) {
      const avatar = document.createElement("img");
      avatar.className = "playback-car-avatar";
      avatar.alt = "";
      avatar.draggable = false;
      avatar.src = state.carAvatarDataUrl;
      element.append(avatar);
    }
    state.playback.marker = new maplibregl.Marker({ element, anchor: "center" })
      .setLngLat([lng, lat])
      .setRotationAlignment("map")
      .setRotation(bearing)
      .addTo(state.map);
  }

  function bearingBetween(start, end) {
    const radians = (degrees) => degrees * Math.PI / 180;
    const latitude1 = radians(start.lat);
    const latitude2 = radians(end.lat);
    const longitudeDelta = radians(end.lng - start.lng);
    const y = Math.sin(longitudeDelta) * Math.cos(latitude2);
    const x = Math.cos(latitude1) * Math.sin(latitude2)
      - Math.sin(latitude1) * Math.cos(latitude2) * Math.cos(longitudeDelta);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }

  function distanceMeters(start, end) {
    const radians = (degrees) => degrees * Math.PI / 180;
    const latitudeDelta = radians(end.lat - start.lat);
    const longitudeDelta = radians(end.lng - start.lng);
    const latitude1 = radians(start.lat);
    const latitude2 = radians(end.lat);
    const haversine = Math.sin(latitudeDelta / 2) ** 2
      + Math.cos(latitude1) * Math.cos(latitude2) * Math.sin(longitudeDelta / 2) ** 2;
    const boundedHaversine = Math.min(1, Math.max(0, haversine));
    return 6371000 * 2 * Math.atan2(Math.sqrt(boundedHaversine), Math.sqrt(1 - boundedHaversine));
  }

  function playbackBounds() {
    const bounds = new maplibregl.LngLatBounds();
    for (const point of state.playback.track) bounds.extend([point.lng, point.lat]);
    return bounds;
  }

  function playbackOverviewZoom() {
    if (!state.map || !state.mapLoaded || !state.playback.track.length) return null;
    const bounds = playbackBounds();
    const southwest = bounds.getSouthWest();
    const northeast = bounds.getNorthEast();
    const isSingleLocation = Math.abs(southwest.lng - northeast.lng) < 1e-6
      && Math.abs(southwest.lat - northeast.lat) < 1e-6;
    if (isSingleLocation) return 13;
    return state.map.cameraForBounds(bounds, {
      padding: 64,
      maxZoom: 14,
      pitch: 0,
      bearing: 0,
    })?.zoom ?? null;
  }

  function resetPlaybackCamera() {
    const playback = state.playback;
    playback.cameraZoom = null;
    playback.lastCameraAt = null;
    playback.lastCameraPosition = null;
  }

  function followPlaybackCamera(lat, lng, bearing) {
    const playback = state.playback;
    if (!state.map || !playback.followCamera) return;
    const now = performance.now();
    let targetZoom = 15.5;
    if (playback.lastCameraPosition && playback.lastCameraAt !== null) {
      const elapsed = Math.max(0.05, (now - playback.lastCameraAt) / 1000);
      const speedKmh = distanceMeters(playback.lastCameraPosition, { lat, lng }) / elapsed * 3.6;
      targetZoom = Math.max(11.5, 15.5 - Math.log2(1 + speedKmh / 10000) * 1.3);
    }
    playback.cameraZoom = playback.cameraZoom == null
      ? targetZoom
      : playback.cameraZoom + (targetZoom - playback.cameraZoom) * 0.12;
    playback.lastCameraAt = now;
    playback.lastCameraPosition = { lat, lng };
    state.map.jumpTo({
      center: [lng, lat],
      zoom: playback.cameraZoom,
      pitch: 55,
      bearing: bearing ?? state.map.getBearing(),
    });
  }

  function followRegionalPlaybackCamera(lat, lng, bearing) {
    const playback = state.playback;
    if (!state.map || !playback.followCamera) return;
    state.map.jumpTo({
      center: [lng, lat],
      zoom: regionalPlaybackZoom,
      pitch: 55,
      bearing: bearing ?? state.map.getBearing(),
    });
  }

  function fitPlaybackOverview(duration = 1800) {
    const playback = state.playback;
    if (!state.map || !state.mapLoaded || !playback.track.length) return;
    playback.followCamera = false;
    const bounds = playbackBounds();
    const southwest = bounds.getSouthWest();
    const northeast = bounds.getNorthEast();
    const isSingleLocation = Math.abs(southwest.lng - northeast.lng) < 1e-6
      && Math.abs(southwest.lat - northeast.lat) < 1e-6;
    if (isSingleLocation) {
      state.map.easeTo({
        center: [southwest.lng, southwest.lat],
        zoom: 13,
        pitch: 0,
        bearing: 0,
        duration,
      });
      return;
    }
    state.map.fitBounds(bounds, {
      padding: 64,
      maxZoom: 14,
      pitch: 0,
      bearing: 0,
      duration,
    });
  }

  function updateAnimatedRoutes(currentTime, force = false) {
    const source = state.map?.getSource(state.viewMode === "range" ? "range-routes" : "timeline-path");
    if (!source) return;
    const playback = state.playback;
    const now = performance.now();
    if (playback.playing && !force && now - state.routeUpdateAt < 60) return;
    state.routeUpdateAt = now;

    const features = [];
    for (const feature of state.routeFeatures) {
      const coordinates = feature.geometry.coordinates;
      const startTime = feature.properties.startTime;
      const endTime = feature.properties.endTime;
      if (currentTime < startTime) continue;
      if (currentTime >= endTime || endTime <= startTime) {
        features.push(feature);
        continue;
      }

      const progress = (currentTime - startTime) / (endTime - startTime);
      const position = progress * (coordinates.length - 1);
      if (position <= 0) continue;
      const lastVisibleIndex = Math.floor(position);
      const visibleCoordinates = coordinates.slice(0, lastVisibleIndex + 1);
      const from = coordinates[lastVisibleIndex];
      const to = coordinates[lastVisibleIndex + 1];
      if (to && position > lastVisibleIndex) {
        const fraction = position - lastVisibleIndex;
        visibleCoordinates.push([
          from[0] + (to[0] - from[0]) * fraction,
          from[1] + (to[1] - from[1]) * fraction,
        ]);
      }
      if (visibleCoordinates.length > 1) {
        features.push({
          ...feature,
          geometry: { ...feature.geometry, coordinates: visibleCoordinates },
        });
      }
    }
    source.setData({ type: "FeatureCollection", features });
  }

  function updatePlaybackPosition(progress) {
    const playback = state.playback;
    if (!playback.track.length) return;
    playback.progress = Math.max(0, Math.min(1, progress));
    $("#playback-progress").value = String(Math.round(playback.progress * 1000));

    const first = playback.track[0];
    const last = playback.track.at(-1);
    const currentTime = first.date.getTime() + (last.date.getTime() - first.date.getTime()) * playback.progress;
    updatePlaybackSummary(currentTime, playback.progress >= 1);
    updateTimelineMarkers(currentTime, playback.progress >= 1);
    let low = 0;
    let high = playback.track.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (playback.track[middle].date.getTime() <= currentTime) low = middle;
      else high = middle - 1;
    }
    const start = playback.track[low];
    const end = playback.track[Math.min(low + 1, playback.track.length - 1)];
    const span = end.date.getTime() - start.date.getTime();
    const fraction = span > 0 ? (currentTime - start.date.getTime()) / span : 0;
    const lat = start.lat + (end.lat - start.lat) * fraction;
    const lng = start.lng + (end.lng - start.lng) * fraction;
    let bearing = null;
    for (let index = low + 1; index < playback.track.length; index += 1) {
      const next = playback.track[index];
      if (Math.abs(next.lat - lat) > 1e-8 || Math.abs(next.lng - lng) > 1e-8) {
        bearing = bearingBetween({ lat, lng }, next);
        break;
      }
    }
    if (bearing === null) {
      for (let index = low - 1; index >= 0; index -= 1) {
        const previous = playback.track[index];
        if (Math.abs(previous.lat - lat) > 1e-8 || Math.abs(previous.lng - lng) > 1e-8) {
          bearing = bearingBetween(previous, { lat, lng });
          break;
        }
      }
    }
    ensurePlaybackMarker(lng, lat, bearing || 0);
    if (playback.marker) {
      playback.marker.setLngLat([lng, lat]);
      if (bearing !== null) playback.marker.setRotation(bearing);
    }
    const animation = $("#playback-animation").value;
    if (animation === "full-route") {
      playback.followCamera = false;
    } else if (playback.progress < 1) {
      if (animation === "regional") followRegionalPlaybackCamera(lat, lng, bearing);
      else followPlaybackCamera(lat, lng, bearing);
    } else {
      fitPlaybackOverview();
    }
    updateAnimatedRoutes(currentTime, playback.progress >= 1);
    $("#playback-time").textContent = new Date(currentTime).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  function stopPlayback(reset = false) {
    const playback = state.playback;
    if (playback.frame) cancelAnimationFrame(playback.frame);
    playback.frame = 0;
    playback.playing = false;
    playback.track = [];
    playback.followCamera = false;
    resetPlaybackCamera();
    resetPlaybackSummary([]);
    if (reset) {
      playback.progress = 0;
      $("#playback-progress").value = "0";
      $("#playback-time").textContent = "Ready";
    }
    removePlaybackMarker();
    setPlaybackButton(false);
    updateCityLabelControl();
  }

  function pausePlayback() {
    const playback = state.playback;
    if (playback.frame) cancelAnimationFrame(playback.frame);
    playback.frame = 0;
    playback.playing = false;
    setPlaybackButton(false);
  }

  function runPlaybackFrame(now) {
    const playback = state.playback;
    if (!playback.playing) return;
    const speed = Number($("#playback-speed").value) || 1;
    const availableTime = playback.durationMs * (1 - playback.startedProgress) / speed;
    const progress = playback.startedProgress + Math.min(1, (now - playback.startedAt) / availableTime) * (1 - playback.startedProgress);
    updatePlaybackPosition(progress);
    if (progress >= 1) {
      playback.playing = false;
      playback.frame = 0;
      setPlaybackButton(false);
      return;
    }
    playback.frame = requestAnimationFrame(runPlaybackFrame);
  }

  function resumePlayback() {
    const playback = state.playback;
    if (!playback.track.length) {
      startPlayback(currentViewEvents());
      return;
    }
    playback.followCamera = $("#playback-animation").value !== "full-route";
    if (playback.progress >= 1) {
      resetPlaybackCamera();
      if (!playback.followCamera) fitPlaybackOverview(0);
      updatePlaybackPosition(0);
    }
    playback.startedProgress = playback.progress;
    playback.startedAt = performance.now();
    playback.playing = true;
    setPlaybackButton(true);
    playback.frame = requestAnimationFrame(runPlaybackFrame);
  }

  function startPlayback(events) {
    stopPlayback(true);
    const playback = state.playback;
    resetPlaybackSummary(events);
    playback.track = createPlaybackTrack(events);
    if (!playback.track.length) {
      $("#playback-time").textContent = "No mapped locations";
      $("#playback-toggle").disabled = true;
      $("#playback-progress").disabled = true;
      updateCityLabelControl();
      return;
    }
    playback.followCamera = $("#playback-animation").value !== "full-route";
    if (!playback.followCamera) fitPlaybackOverview(0);
    $("#playback-toggle").disabled = false;
    $("#playback-progress").disabled = false;
    const spanDays = Math.max(1, (playback.track.at(-1).date - playback.track[0].date) / 86400000);
    playback.durationMs = Math.min(30000, Math.max(8000, spanDays * 80));
    updatePlaybackPosition(0);
    resumePlayback();
    drawCityLabelLayer();
    updateCityLabelControl();
  }

  loadPhotonCache();
  input.addEventListener("change", (event) => {
    if (event.target.files?.length) readFiles([...event.target.files]);
    input.value = "";
  });
  $("#year-select").addEventListener("change", () => {
    const year = Number($("#year-select").value);
    const month = state.visibleMonth?.getMonth() || 0;
    state.visibleMonth = new Date(year, month, 1);
    renderCalendar();
  });
  $("#prev-month").addEventListener("click", () => {
    if (!state.visibleMonth) return;
    state.visibleMonth.setMonth(state.visibleMonth.getMonth() - 1);
    if ([...$("#year-select").options].some((option) => option.value === String(state.visibleMonth.getFullYear()))) {
      $("#year-select").value = String(state.visibleMonth.getFullYear());
    }
    renderCalendar();
  });
  $("#next-month").addEventListener("click", () => {
    if (!state.visibleMonth) return;
    state.visibleMonth.setMonth(state.visibleMonth.getMonth() + 1);
    if ([...$("#year-select").options].some((option) => option.value === String(state.visibleMonth.getFullYear()))) {
      $("#year-select").value = String(state.visibleMonth.getFullYear());
    }
    renderCalendar();
  });
  $("#draw-range").addEventListener("click", () => drawDateRange());
  $("#year-recap").addEventListener("click", () => {
    const years = [...new Set([...state.days.keys()].map((key) => key.slice(0, 4)))].sort();
    const year = years.at(-1);
    if (!year) {
      showToast("Load a timeline with dates before creating a year recap.");
      return;
    }
    state.visibleMonth = new Date(Number(year), 0, 1);
    $("#year-select").value = year;
    const yearStart = `${year}-01-01`;
    const yearEnd = `${year}-12-31`;
    const minDate = $("#range-start").min;
    const maxDate = $("#range-end").max;
    for (const selector of ["#range-start", "#range-end"]) {
      const input = $(selector);
      input.min = minDate && minDate < yearStart ? minDate : yearStart;
      input.max = maxDate && maxDate > yearEnd ? maxDate : yearEnd;
    }
    renderCalendar();
    drawDateRange(true, yearStart, yearEnd);
    if (state.recapActive) {
      showToast(`${year} recap ready. The full year and its stats are selected.`);
      if (window.matchMedia("(max-width: 1024px)").matches) {
        requestAnimationFrame(() => $("#recap-stats").scrollIntoView({ behavior: "smooth", block: "center" }));
      }
    }
  });
  $("#try-demo").addEventListener("click", loadDemoTrip);
  $("#retry-map").addEventListener("click", retryMap);
  $("#distance-unit").addEventListener("change", () => {
    if (state.recapActive) renderRecapStats(getRangeEvents());
  });
  $("#copy-recap-caption").addEventListener("click", copySocialCaption);
  $("#share-export").addEventListener("click", shareLastExport);
  $("#copy-caption").addEventListener("click", copySocialCaption);
  $("#back-to-day").addEventListener("click", returnToSelectedDay);
  $("#resolve-places").addEventListener("click", resolvePlaceNames);
  $("#resolve-city-labels").addEventListener("click", resolveCityLabels);
  $("#playback-toggle").addEventListener("click", () => {
    if (state.playback.playing) pausePlayback();
    else resumePlayback();
  });
  $("#playback-progress").addEventListener("input", (event) => {
    pausePlayback();
    updatePlaybackPosition(Number(event.target.value) / 1000);
  });
  $("#playback-speed").addEventListener("change", () => {
    if (!state.playback.playing) return;
    pausePlayback();
    resumePlayback();
  });
  $("#playback-animation").addEventListener("change", () => {
    const playback = state.playback;
    resetPlaybackCamera();
    playback.followCamera = $("#playback-animation").value !== "full-route";
    if (!playback.track.length) return;
    if (!playback.followCamera) fitPlaybackOverview(0);
    updatePlaybackPosition(playback.progress);
  });
  $("#map-view").addEventListener("change", updateMapView);
  $("#fit-map").addEventListener("click", () => {
    if (state.playback.track.length) fitPlaybackOverview();
    else drawMap();
  });
  $("#map-aspect").addEventListener("change", resizeMapFrame);
  $("#upload-car-avatar").addEventListener("click", () => $("#car-avatar-input").click());
  $("#car-avatar-input").addEventListener("change", async (event) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      const avatar = await createCarAvatar(file);
      state.carAvatarImage = avatar.image;
      state.carAvatarDataUrl = avatar.dataUrl;
      updatePlaybackCarAvatar();
      $("#upload-car-avatar").textContent = "Change avatar";
      $("#clear-car-avatar").hidden = false;
      showToast("Headshot cropped to a circular avatar and added to the car. It stays on this device.");
    } catch (error) {
      showToast(`Could not use that headshot: ${error.message}`);
    }
  });
  $("#clear-car-avatar").addEventListener("click", clearCarAvatar);
  $("#export-map-png").addEventListener("click", () => {
    exportMapPng().catch((error) => showToast(`Could not export map image: ${error.message}`));
  });
  for (const format of videoFormats) {
    const button = $(`#record-map-${format}`);
    button.hidden = !getVideoMimeType(format);
    button.addEventListener("click", () => {
      if (state.videoRecorder) {
        stopMapVideoRecording({ pausePlayback: true });
        return;
      }
      startMapVideoRecording(format).catch((error) => showToast(`Could not record ${videoFormatLabels[format]} video: ${error.message}`));
    });
  }
  updateVideoButtons();
  $("#clear-data").addEventListener("click", () => {
    stopMapVideoRecording({ discard: true });
    state.geocodeController?.abort();
    state.geocodeController = null;
    state.geocoding = false;
    state.geocodeMode = null;
    state.geocodeProgress = null;
    photonCache.clear();
    let cacheClearError = null;
    try {
      localStorage.removeItem(photonCacheKey);
    } catch (error) {
      cacheClearError = error;
    }
    stopPlayback(true);
    state.events = [];
    state.days.clear();
    state.selectedDay = null;
    state.viewMode = "day";
    state.rangeStart = null;
    state.rangeEnd = null;
    state.isDemo = false;
    state.recapActive = false;
    clearShareActions();
    workspace.classList.add("hidden");
    welcome.classList.remove("hidden");
    $("#demo-banner").classList.add("hidden");
    $("#recap-stats").classList.add("hidden");
    $("#year-recap").disabled = true;
    $("#year-recap").textContent = "My year on the map";
    $("#back-to-day").classList.add("hidden");
    $("#range-start").value = "";
    $("#range-end").value = "";
    clearCarAvatar();
    clearTimelineMapLayers();
    showToast(cacheClearError
      ? `Timeline data cleared, but cached Photon names could not be removed: ${cacheClearError.message}`
      : "Timeline data and cached Photon names cleared from this browser.");
  });
  let dragDepth = 0;
  window.addEventListener("dragenter", (event) => {
    event.preventDefault();
    dragDepth += 1;
    $("#drop-overlay").classList.remove("hidden");
  });
  window.addEventListener("dragover", (event) => event.preventDefault());
  window.addEventListener("dragleave", (event) => {
    event.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) $("#drop-overlay").classList.add("hidden");
  });
  window.addEventListener("drop", (event) => {
    event.preventDefault();
    dragDepth = 0;
    $("#drop-overlay").classList.add("hidden");
    if (event.dataTransfer?.files?.length) readFiles([...event.dataTransfer.files]);
  });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") $("#drop-overlay").classList.add("hidden");
  });
  if ("ResizeObserver" in window) {
    new ResizeObserver(resizeMapFrame).observe($("#map-wrap"));
  } else {
    window.addEventListener("resize", resizeMapFrame);
  }
})();
