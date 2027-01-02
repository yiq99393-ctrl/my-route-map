   function loadPreferredJapaneseVoice() {
     if (!("speechSynthesis" in window)) return;
     const voices = window.speechSynthesis.getVoices();
     const jaVoices = voices.filter(v => v.lang && v.lang.toLowerCase().includes("ja"));
     if (!jaVoices.length) return;
     const preferredNames = ["o-ren", "kyoko", "nanami", "haruka", "sayaka", "female", "google 日本語"];
     for (const kw of preferredNames) {
       const found = jaVoices.find(v => v.name.toLowerCase().includes(kw));
       if (found) { selectedFemaleVoice = found; return; }
     }
     selectedFemaleVoice = jaVoices[0];
   }

   function playChimePon() {
     return new Promise((resolve) => {
       try {
         const AudioContextClass = window.AudioContext || window.webkitAudioContext;
         if (!AudioContextClass) { resolve(); return; }
         if (!audioCtx) audioCtx = new AudioContextClass();
         if (audioCtx.state === "suspended") audioCtx.resume();

         const now = audioCtx.currentTime;
         const osc = audioCtx.createOscillator();
         const gain = audioCtx.createGain();
         osc.type = "sine";
         osc.frequency.setValueAtTime(698.46, now);
         osc.frequency.exponentialRampToValueAtTime(692.0, now + 0.35);
         gain.gain.setValueAtTime(0.001, now);
         gain.gain.linearRampToValueAtTime(0.22, now + 0.015);
         gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.38);
         osc.connect(gain);
         gain.connect(audioCtx.destination);
         osc.start(now);
         osc.stop(now + 0.4);
         setTimeout(resolve, 340);
       } catch (e) { resolve(); }
     });
   }

   async function speakWithChime(text, interrupt = false, withPon = true) {
     if (!voiceEnabled || !("speechSynthesis" in window)) return;
     if (interrupt) window.speechSynthesis.cancel();
     if (withPon) await playChimePon();
     async function speakWithChime(text, interrupt = false, withPon = true) {
  if (!voiceEnabled || !("speechSynthesis" in window)) return;
  if (interrupt) window.speechSynthesis.cancel();
  if (withPon) await playChimePon();

  const u = new SpeechSynthesisUtterance(text);
  u.lang = "ja-JP";
  // ↓ u.voice を指定しないことで、iPhoneの「設定 → アクセシビリティ → 声」がそのまま使われます
  u.rate = 0.98;
  u.pitch = 1.0; // 1.08 → 1.0 に下げると、カーナビっぽい落ち着いたトーンになります
  u.volume = 1.0;
  window.speechSynthesis.speak(u);
}

   function showLiveToast(message, isDispatch = false, speakText = "") {
     const banner = document.getElementById("liveToastBanner");
     banner.classList.toggle("dispatch", isDispatch);
     document.getElementById("liveToastText").textContent = message;
     banner.style.display = "flex";
     if (speakText) speakWithChime(speakText, true, true);
   }

   function setDockCollapsed(collapsed) {
     isDockCollapsed = collapsed;
     mainBottomDock.classList.toggle("collapsed", collapsed);
     document.body.classList.toggle("dock-collapsed", collapsed);
     toggleDockBtn.textContent = collapsed ? "⌃" : "⌄";
   }

  function getMapCameraForOrientation(navActive) {
     const isLandscape = window.innerWidth > window.innerHeight;
     if (navActive) {
       return {
         zoom: isLandscape ? 15.8 : 17.5,
         pitch: isLandscape ? 30 : 48,
         padding: isLandscape ? { top: 90, bottom: 52, left: 0, right: 0 } : { top: 0, bottom: 0, left: 0, right: 0 }
       };
     }
     return {
       zoom: isLandscape ? 15.6 : 17.5,
       pitch: 0,
       padding: { top: 0, bottom: 0, left: 0, right: 0 }
     };
   }

   function initApp() {
     if (!map) {
       const initLandscape = window.innerWidth > window.innerHeight;
       map = new maplibregl.Map({
         container: "map",
         style: {
           version: 8,
           sources: {
             osm: {
               type: "raster",
               tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
               tileSize: 256,
               attribution: "© OpenStreetMap"
             }
           },
           layers: [{ id: "osm", type: "raster", source: "osm" }]
         },
         center: [140.758, 42.902],
         zoom: initLandscape ? 14.0 : 15,
         pitch: 0
       });

            map.on("load", () => {
        // 航空写真ソース＆レイヤー（初期は非表示）
        map.addSource("satellite", {
          type: "raster",
          tiles: ["https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg"],
          tileSize: 256,
          maxzoom: 18,
          attribution: "© 国土地理院"
        });
        map.addLayer({
          id: "satellite",
          type: "raster",
          source: "satellite",
          layout: { visibility: "none" }
        });

        // 消した道路・建物（元の地図の上から背景色で塗りつぶして隠すレイヤー・全スタッフ表示）
        map.addSource("custom-erasers", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] }
        });
        map.addLayer({
          id: "custom-erasers-fill",
          type: "fill",
          source: "custom-erasers",
          paint: { "fill-color": ERASER_BG_COLOR, "fill-opacity": 1.0 }
        });

        // カスタム道路（OpenStreetMap白道路と同色：白塗り＋グレー縁取り・全スタッフ表示）
        map.addSource("custom-roads", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] }
        });
        map.addLayer({
          id: "custom-roads-casing",
          type: "line",
          source: "custom-roads",
          layout: { "line-join": "round", "line-cap": "butt" },
          paint: {
            "line-color": "#c8c4bc",
            "line-width": ["interpolate", ["exponential", 2], ["zoom"], 13, 3, 15, 7, 17, 15, 19, 32]
          }
        });
        map.addLayer({
          id: "custom-roads-fill",
          type: "line",
          source: "custom-roads",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": "#ffffff",
            "line-width": ["interpolate", ["exponential", 2], ["zoom"], 13, 1.8, 15, 5, 17, 12, 19, 27]
          }
        });

       // 建物ぬり図形（地図上の建物と同じ色・質感で全スタッフ表示）
        map.addSource("custom-buildings", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] }
        });
        map.addLayer({
          id: "custom-buildings-fill",
          type: "fill",
          source: "custom-buildings",
          paint: {
            "fill-color": ["coalesce", ["get", "color"], MAP_BUILDING_FILL_COLOR],
            "fill-opacity": 0.96
          }
        });
         map.addLayer({
          id: "custom-buildings-line",
          type: "line",
          source: "custom-buildings",
          paint: {
            "line-color": ["coalesce", ["get", "lineColor"], MAP_BUILDING_LINE_COLOR],
            "line-width": 1.2
          }
        });

        // 速度区間ライン＆ラベル（管理者のみ表示）
        map.addSource("custom-speedzones", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] }
        });
        map.addLayer({
          id: "custom-speedzones-line",
          type: "line",
          source: "custom-speedzones",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": ["get", "color"],
            "line-width": 7,
            "line-opacity": 0.78
          }
        });
        map.addLayer({
          id: "custom-speedzones-label",
          type: "symbol",
          source: "custom-speedzones",
          layout: {
            "symbol-placement": "line",
            "text-field": ["concat", ["to-string", ["get", "speedLimit"]], "km/h"],
            "text-size": 12
          },
          paint: {
            "text-color": "#ffffff",
            "text-halo-color": ["get", "color"],
            "text-halo-width": 2
          }
        });

        // ナビ誘導ルート線
        map.addSource("route", {
          type: "geojson",
          data: { type: "Feature", geometry: { type: "LineString", coordinates: [] } }
        });
        map.addLayer({
          id: "route-outline",
          type: "line",
          source: "route",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "#1e3a8a", "line-width": 11 }
        });
        map.addLayer({
          id: "route-line",
          type: "line",
          source: "route",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "#3b82f6", "line-width": 7 }
        });

        // 管理者画面用：選択中スタッフの走行予定ルート線
        map.addSource("staff-watch-route", {
          type: "geojson",
          data: { type: "Feature", geometry: { type: "LineString", coordinates: [] } }
        });
        map.addLayer({
          id: "staff-watch-route-outline",
          type: "line",
          source: "staff-watch-route",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "#0c4a6e", "line-width": 10 }
        });
        map.addLayer({
          id: "staff-watch-route-line",
          type: "line",
          source: "staff-watch-route",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "#38bdf8", "line-width": 6 }
        });

        // フリーハンドマーカーペン（管理者のみ表示）
        map.addSource("custom-markers", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] }
        });
        map.addLayer({
          id: "custom-markers-line",
          type: "line",
          source: "custom-markers",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": ["get", "color"],
            "line-width": ["get", "width"],
            "line-opacity": 0.88
          }
        });

        // 付箋・標識・注意スタンプ専用地図固定レイヤー（管理者のみ表示）
        map.addSource("custom-annotations", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] }
        });
        map.addLayer({
          id: "custom-annotations-layer",
          type: "symbol",
          source: "custom-annotations",
          minzoom: 16,
          layout: {
            "icon-image": ["get", "iconImage"],
            "icon-anchor": "center",
            "icon-allow-overlap": true,
            "icon-ignore-placement": true
          }
        });

        renderAnnotations();
      });
      
  // 建物のホバー時カーソル変更
        map.on("mouseenter", "custom-buildings-fill", () => {
          if (!isDrawMode) map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", "custom-buildings-fill", () => {
          map.getCanvas().style.cursor = "";
        });

        // 建物をタップしたときに登録住所とスタッフ転送リストをポップアップ表示
        map.on("click", "custom-buildings-fill", (e) => {
          if (isDrawMode) return;
          const feat = e.features && e.features[0];
          if (!feat) return;

          const addr = (feat.properties && feat.properties.address) ? String(feat.properties.address).trim() : "";
          const cLat = Number(feat.properties && feat.properties.centerLat);
          const cLng = Number(feat.properties && feat.properties.centerLng);

          if (!addr) return;

          const container = document.createElement("div");
          const adminTransferHtml = (isAdminMode && !isNaN(cLat) && !isNaN(cLng))
            ? `<div style="margin-top:8px; padding-top:8px; border-top:1px solid #e2e8f0;">
                 <div style="font-size:11px; font-weight:800; color:#0369a1; margin-bottom:4px;">📡 スタッフへ行き先転送</div>
                 <select class="building-popup-staff-select" style="width:100%; padding:5px 6px; border-radius:6px; border:1px solid #cbd5e1; font-size:12px; font-weight:700; margin-bottom:5px;">
                   ${buildStaffSelectOptionsHtml()}
                 </select>
                 <button type="button" class="building-addr-transfer-btn" style="width:100%; background:#0d9488; color:#fff; border:none; border-radius:8px; padding:6px 10px; font-size:12px; font-weight:800; cursor:pointer;">📡 選択スタッフへ飛ばす</button>
               </div>`
            : "";

          container.innerHTML = `
            <div class="building-addr-title">🏢 登録住所・建物名</div>
            <div class="building-addr-text"></div>
            ${(!isNaN(cLat) && !isNaN(cLng)) ? `<button type="button" class="building-addr-nav-btn">▲ ここへナビ</button>` : ""}
            ${adminTransferHtml}
          `;
          container.querySelector(".building-addr-text").textContent = addr;

          const popup = new maplibregl.Popup({
            closeButton: true,
            closeOnClick: true,
            className: "building-addr-popup",
            offset: 8
          })
            .setLngLat(e.lngLat)
            .setDOMContent(container)
            .addTo(map);

          const navBtn = container.querySelector(".building-addr-nav-btn");
          if (navBtn) {
            navBtn.addEventListener("click", () => {
              popup.remove();
              openRoutePreview(cLat, cLng, addr);
            });
          }

          const transferBtn = container.querySelector(".building-addr-transfer-btn");
          if (transferBtn) {
            transferBtn.addEventListener("click", async () => {
              const sel = container.querySelector(".building-popup-staff-select");
              const targetCode = sel ? sel.value : "";
              if (!targetCode) {
                alert("転送先のスタッフを選択してください。");
                return;
              }
              popup.remove();
              await sendRouteTransferToStaff(targetCode, cLat, cLng, addr);
              showLiveToast(`📡 ${STAFF_LIST[targetCode].name}さんへ「${addr}」を転送しました`, true);
            });
          }
        });

       map.on("dragstart", () => { followUser = false; });

       map.on("click", (e) => {
         const { lat, lng } = e.lngLat;

         if (movingGroupTarget) return;

         if (isAdminMode && watchedStaffCode && adminPickMode !== "none") {
           if (adminPickMode === "move_staff_pos") {
             sendStaffLocationOverride(watchedStaffCode, lat, lng);
           } else if (adminPickMode === "transfer_dest") {
             sendRouteTransferToStaff(watchedStaffCode, lat, lng, "管理者指定地点");
           }
           return;
         }

         if (isDrawMode) {
           handleDrawMapClick(lat, lng);
           return;
         }

         if (isNavigating || document.body.classList.contains("nav-active") || window._rmBlockMapPin) {
           return;
         }

         // 住所登録済みの建物をタップした場合はポップアップ表示のみ行い、赤い旗を立てない
         if (map.getLayer("custom-buildings-fill")) {
           const hitBuildings = map.queryRenderedFeatures(e.point, { layers: ["custom-buildings-fill"] });
           if (hitBuildings && hitBuildings.some(f => f.properties && String(f.properties.address || "").trim() !== "")) {
             return;
           }
         }

         if (selectedFlagMarker) {
           const flagPos = selectedFlagMarker.getLngLat();
           if (calcDistanceMeters(lat, lng, flagPos.lat, flagPos.lng) < 15) {
             return;
           }
         }

   　　  closeSheets();
         setTargetFlag(lat, lng, "");
       });

       map.on("mousedown", (e) => {
         if (isDrawMode && activeDrawTool === "marker") {
           isDrawingStroke = true;
           map.dragPan.disable();
           markerStrokePoints = [[e.lngLat.lng, e.lngLat.lat]];
         }
       });
       map.on("mousemove", (e) => {
         if (isDrawingStroke && activeDrawTool === "marker") {
           markerStrokePoints.push([e.lngLat.lng, e.lngLat.lat]);
           renderAnnotations(true);
         }
       });
       map.on("mouseup", () => finishMarkerStroke());
       map.on("touchstart", (e) => {
         if (isDrawMode && activeDrawTool === "marker" && e.points.length === 1) {
           isDrawingStroke = true;
           map.dragPan.disable();
           markerStrokePoints = [[e.lngLat.lng, e.lngLat.lat]];
         }
       });
       map.on("touchmove", (e) => {
         if (isDrawingStroke && activeDrawTool === "marker") {
           markerStrokePoints.push([e.lngLat.lng, e.lngLat.lat]);
           renderAnnotations(true);
         }
       });
       map.on("touchend", () => finishMarkerStroke());

       const el = document.createElement("div");
       el.className = "car-marker";
       el.textContent = "▲";
       carMarker = new maplibregl.Marker({ element: el, rotationAlignment: "map" })
         .setLngLat([140.758, 42.902])
         .addTo(map);

       startGpsTracking();
     }

     renderAnnotations();
     fetchPins();
     if (syncIntervalTimer) clearInterval(syncIntervalTimer);
     syncIntervalTimer = setInterval(() => {
       if (currentUser && !isDrawMode && !movingGroupTarget) {
         fetchPins(true);
       }
     }, 6000);
   }

   function updateAnnotationZoomRange() {
     if (!map || !map.getLayer("custom-annotations-layer")) return;
     map.setLayerZoomRange("custom-annotations-layer", isDrawMode ? 0 : 15.5, 24);
   }

   function ensureAnnotationBadgeImage(type, text, kind = "") {
     if (!map) return "";
     const safeText = String(text || "").trim();
     const imgId = `anno_${type}_${kind}_${safeText}`;
     if (registeredAnnotationImageIds.has(imgId) && map.hasImage(imgId)) {
       return imgId;
     }

     const dpr = 2;
     const fontSize = 11 * dpr;
     const padX = 7 * dpr;
     const padY = 4 * dpr;
     const radius = (type === "sticky" ? 4 : 6) * dpr;
     const borderW = 1.8 * dpr;

     const canvas = document.createElement("canvas");
     const ctx = canvas.getContext("2d");
     const fontSpec = `900 ${fontSize}px -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Noto Sans JP", sans-serif`;
     ctx.font = fontSpec;

     const textMetrics = ctx.measureText(safeText);
     const maxTextW = 160 * dpr;
     const textW = Math.min(Math.ceil(textMetrics.width), maxTextW);
     const w = textW + padX * 2 + borderW * 2;
     const h = fontSize + padY * 2 + borderW * 2;

     canvas.width = w;
     canvas.height = h;

     ctx.font = fontSpec;
     ctx.textBaseline = "middle";
     ctx.textAlign = "center";

     const bx = borderW;
     const by = borderW;
     const bw = w - borderW * 2;
     const bh = h - borderW * 2;

     ctx.beginPath();
     ctx.moveTo(bx + radius, by);
     ctx.lineTo(bx + bw - radius, by);
     ctx.quadraticCurveTo(bx + bw, by, bx + bw, by + radius);
     ctx.lineTo(bx + bw, by + bh - radius);
     ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw - radius, by + bh);
     ctx.lineTo(bx + radius, by + bh);
     ctx.quadraticCurveTo(bx, by + bh, bx, by + bh - radius);
     ctx.lineTo(bx, by + radius);
     ctx.quadraticCurveTo(bx, by, bx + radius, by);
     ctx.closePath();

     let fill = "rgba(255, 255, 255, 0.96)";
     let stroke = "#0d9488";
     let textColor = "#0f172a";

     if (type === "sticky") {
       fill = "#fef08a";
       stroke = "#ca8a04";
     } else if (kind === "stop") {
       fill = "#dc2626";
       stroke = "#ffffff";
       textColor = "#ffffff";
     } else if (kind === "crosswalk") {
       fill = "#0284c7";
       stroke = "#ffffff";
       textColor = "#ffffff";
     } else if (kind === "speed") {
       fill = "#ffffff";
       stroke = "#dc2626";
       textColor = "#0f172a";
     } else if (kind === "caution") {
       fill = "#facc15";
       stroke = "#0f172a";
       textColor = "#0f172a";
     }

     ctx.fillStyle = fill;
     ctx.fill();

     ctx.lineWidth = borderW;
     ctx.strokeStyle = stroke;
     ctx.stroke();

     ctx.fillStyle = textColor;
     ctx.fillText(safeText, w / 2, h / 2 + 1, maxTextW);

     const imgData = ctx.getImageData(0, 0, w, h);
     if (map.hasImage(imgId)) map.removeImage(imgId);
     map.addImage(imgId, imgData, { pixelRatio: dpr });
     registeredAnnotationImageIds.add(imgId);
     return imgId;
   }

   function finishMarkerStroke() {
     if (!isDrawingStroke) return;
     isDrawingStroke = false;
     map.dragPan.enable();
     if (markerStrokePoints.length >= 2) {
       mapAnnotations.push({
         type: "marker",
         color: activeDrawColor,
         width: activePenWidth,
         coords: [...markerStrokePoints]
       });
       selectedAnnotationIndex = mapAnnotations.length - 1;
       saveAnnotationsLocal();
     }
     markerStrokePoints = [];
     renderAnnotations();
   }

   function setSatelliteMode(enabled) {
    isSatelliteMode = Boolean(enabled);
    const btn = document.getElementById("satelliteToggleBtn");
    if (btn) btn.classList.toggle("active", isSatelliteMode);

    if (!map) return;
    if (map.getLayer("satellite")) {
      map.setLayoutProperty("satellite", "visibility", isSatelliteMode ? "visible" : "none");
    }
    // 航空写真モード時は背景色塗りつぶし（地図消去）を自動で非表示にする
    if (map.getLayer("custom-erasers-fill")) {
      map.setLayoutProperty("custom-erasers-fill", "visibility", isSatelliteMode ? "none" : "visible");
    }
  }

　function updateFineAdjustButtonUI() {
    const btn = document.getElementById("toggleFineAdjustBtn");
    if (isFineAdjustMode) {
      btn.textContent = "🔓 微調整: ON";
      btn.classList.add("active");
      document.body.classList.add("rm-fine-adjust-on");
      if (typeof jutakuBuildings !== "undefined" && jutakuBuildings.length > 0 && !isJutakuOn) {
        isJutakuOn = true;
        document.body.classList.add("jutaku-map-on");
        if (typeof updateJutakuStampPositions === "function") updateJutakuStampPositions();
      }
    } else {
      btn.textContent = "🔒 微調整: OFF";
      btn.classList.remove("active");
      document.body.classList.remove("rm-fine-adjust-on");
    }
  }

  function exitDrawMode() {
    isDrawMode = false;
    isFineAdjustMode = false;
    activeRoadEditIndex = -1;
    activeSpeedZoneEditIndex = -1;
    selectedAnnotationIndex = -1;
    markerStrokePoints = [];
    if (map) map.dragPan.enable();
    setSatelliteMode(wasSatelliteBeforeRoadTool);

    document.body.classList.remove("draw-active");
    document.body.classList.remove("rm-fine-adjust-on");
    document.getElementById("drawTopBar").style.display = "none";
    document.getElementById("drawPaletteSheet").style.display = "none";
    document.getElementById("drawFloatingActions").style.display = "none";
    if (!isNavigating && !isPreviewingRoute) {
      document.getElementById("mainBottomDock").style.display = "block";
    }
    document.getElementById("speedWidget").style.display = "flex";
    const hudEl = document.getElementById("rmBottomLeftHud");
    const tabBarEl = document.getElementById("rmBottomTabBar");
    const topRightEl = document.getElementById("rmTopRightGroup");
    const compassEl = document.getElementById("rmTopLeftCompass");
    if (hudEl) hudEl.style.display = "";
    if (tabBarEl) tabBarEl.style.display = "";
    if (topRightEl) topRightEl.style.display = "";
    if (compassEl) compassEl.style.display = "";
    renderAnnotations();
  }

  function updateDrawToolUI() {
    document.getElementById("roadToolPanel").style.display = activeDrawTool === "road" ? "block" : "none";
    document.getElementById("speedzoneToolPanel").style.display = activeDrawTool === "speedzone" ? "block" : "none";
    document.getElementById("stampToolPanel").style.display = activeDrawTool === "stamp" ? "block" : "none";
    document.getElementById("stickyHintBox").style.display = activeDrawTool === "sticky" ? "block" : "none";

    const isBoxShapeTool = activeDrawTool === "building" || activeDrawTool === "eraser";
    document.getElementById("buildingSizePanel").style.display = isBoxShapeTool ? "block" : "none";
    document.getElementById("buildingColorRow").style.display = activeDrawTool === "building" ? "flex" : "none";
    document.getElementById("eraserHintBanner").style.display = activeDrawTool === "eraser" ? "block" : "none";

    document.getElementById("penWidthPanel").style.display = activeDrawTool === "marker" ? "block" : "none";
    syncSlidersToSelectedBuilding();
  }

  function handleDrawMapClick(lat, lng) {
    if (isFineAdjustMode) return;
    if (!isAdminMode && ["road", "speedzone", "stamp", "eraser"].includes(activeDrawTool)) return;

    if (activeDrawTool === "road") {
      if (activeRoadEditIndex === -1 || !mapAnnotations[activeRoadEditIndex] || mapAnnotations[activeRoadEditIndex].type !== "road") {
        mapAnnotations.push({
          type: "road",
          speedLimit: selectedRoadSpeedLimit,
          coords: [[lng, lat]]
        });
        activeRoadEditIndex = mapAnnotations.length - 1;
        selectedAnnotationIndex = activeRoadEditIndex;
      } else {
        mapAnnotations[activeRoadEditIndex].coords.push([lng, lat]);
      }
      saveAnnotationsLocal();
      renderAnnotations();
      return;
    }

    if (activeDrawTool === "speedzone") {
      if (activeSpeedZoneEditIndex === -1 || !mapAnnotations[activeSpeedZoneEditIndex] || mapAnnotations[activeSpeedZoneEditIndex].type !== "speedzone") {
        mapAnnotations.push({
          type: "speedzone",
          speedLimit: selectedSpeedZoneLimit,
          coords: [[lng, lat]]
        });
        activeSpeedZoneEditIndex = mapAnnotations.length - 1;
        selectedAnnotationIndex = activeSpeedZoneEditIndex;
      } else {
        mapAnnotations[activeSpeedZoneEditIndex].coords.push([lng, lat]);
      }
      saveAnnotationsLocal();
      renderAnnotations();
      return;
    }

    if (activeDrawTool === "stamp") {
      // 侵入方向の入力（全方位なら空欄・OKでOK）
      const askHeading = () => {
        const ans = prompt("反応する侵入方向を選択（空欄=全方向）:\n0=北向き(上) / 90=東向き(右) / 180=南向き(下) / 270=西向き(左)", "");
        if (ans === null || ans.trim() === "") return null;
        const num = parseInt(ans.trim(), 10);
        return (!isNaN(num) && num >= 0 && num <= 360) ? num : null;
      };

      if (activeStampKind === "speed") {
        mapAnnotations.push({
          type: "stamp",
          kind: "speed",
          speedLimit: selectedStampSpeedLimit,
          heading: askHeading(),
          lat,
          lng,
          text: `🔢 ${selectedStampSpeedLimit}km制限`
        });
      } else if (activeStampKind === "caution") {
        const msg = prompt("注意喚起の音声・表示内容を入力してください（例：冬道スリップ注意、段差あり）：");
        if (!msg || !msg.trim()) return;
        mapAnnotations.push({
          type: "stamp",
          kind: "caution",
          cautionText: msg.trim(),
          heading: askHeading(),
          lat,
          lng,
          text: `⚠️ ${msg.trim()}`
        });
      } else {
        mapAnnotations.push({
          type: "stamp",
          kind: activeStampKind,
          heading: askHeading(),
          lat,
          lng,
          text: activeStampText
        });
      }
      selectedAnnotationIndex = -1;
      saveAnnotationsLocal();
      renderAnnotations();
    } else if (activeDrawTool === "sticky") {
      const label = prompt("付箋に表示する文字（建物名・入口目印など）:");
      if (label && label.trim()) {
        mapAnnotations.push({ type: "sticky", lat, lng, text: label.trim(), color: activeDrawColor });
        selectedAnnotationIndex = -1;
        saveAnnotationsLocal();
        renderAnnotations();
      }
    } else if (activeDrawTool === "building" || activeDrawTool === "eraser") {
      let buildingAddress = "";
      if (activeDrawTool === "building") {
        const inputAddr = prompt("この建物に登録する住所・建物名を入力してください（不要な場合は空欄でOK）：");
        if (inputAddr === null) return;
        buildingAddress = inputAddr.trim();
      }

      const wMeters = parseInt(document.getElementById("shapeWidthSlider").value, 10);
      const hMeters = parseInt(document.getElementById("shapeHeightSlider").value, 10);
      const angle = parseInt(document.getElementById("shapeAngleSlider").value, 10);
      const coords = buildRotatedRectangleCoords(lat, lng, wMeters, hMeters, angle);
      mapAnnotations.push({
        type: activeDrawTool,
        color: activeDrawTool === "eraser" ? ERASER_BG_COLOR : (activeDrawColor || MAP_BUILDING_FILL_COLOR),
        address: buildingAddress,
        centerLat: lat,
        centerLng: lng,
        wMeters,
        hMeters,
        angle,
        coords
      });
      selectedAnnotationIndex = mapAnnotations.length - 1;
      saveAnnotationsLocal();
      renderAnnotations();
    }
  }

   function buildRotatedRectangleCoords(lat, lng, wMeters, hMeters, angleDeg) {
     const rad = (angleDeg * Math.PI) / 180;
     const cosA = Math.cos(rad);
     const sinA = Math.sin(rad);
     const halfW = wMeters / 2;
     const halfH = hMeters / 2;
     const corners = [
       [-halfW, -halfH],
       [halfW, -halfH],
       [halfW, halfH],
       [-halfW, halfH],
       [-halfW, -halfH]
     ];
     const metersPerDegLat = 111320;
     const metersPerDegLng = 111320 * Math.cos((lat * Math.PI) / 180);
     return corners.map(([x, y]) => {
       const rx = x * cosA - y * sinA;
       const ry = x * sinA + y * cosA;
       return [lng + rx / metersPerDegLng, lat + ry / metersPerDegLat];
     });
   }

   function deleteAnnotationAtIndex(idx) {
     if (idx < 0 || idx >= mapAnnotations.length) return;
     mapAnnotations.splice(idx, 1);
     if (activeRoadEditIndex === idx) activeRoadEditIndex = -1;
     if (activeSpeedZoneEditIndex === idx) activeSpeedZoneEditIndex = -1;
     selectedAnnotationIndex = mapAnnotations.length - 1;
     syncAnnotationsToSavedPins(true);
     renderAnnotations();
   }

   function saveAnnotationsLocal() {
     localStorage.setItem("routeMemoAnnotations", JSON.stringify(mapAnnotations));
   }

   function renderAnnotations(isPreviewStroke = false) {
    if (!map) return;

    annotationMarkers.forEach(m => m.remove());
    annotationMarkers = [];

    const roadFeatures = [];
    const buildingFeatures = [];
    const eraserFeatures = [];
    const speedzoneFeatures = [];
    const annotationFeatures = [];
    const markerFeatures = [];

    mapAnnotations.forEach((item, idx) => {
      // 1. 全スタッフ共有表示：作成した道路（元々ある道の表示もそのまま）
      if (item.type === "road" && Array.isArray(item.coords) && item.coords.length >= 1) {
        if (item.coords.length >= 2) {
          roadFeatures.push({
            type: "Feature",
            properties: { speedLimit: item.speedLimit || 30 },
            geometry: { type: "LineString", coordinates: item.coords }
          });
        }

        const showRoadHandles = isAdminMode && isDrawMode && (isFineAdjustMode || idx === activeRoadEditIndex);
        if (showRoadHandles) {
          item.coords.forEach(([cLng, cLat], ptIdx) => {
            const wrap = document.createElement("div");
            wrap.className = "building-handle-wrap";

            const dot = document.createElement("div");
            const isEnd = ptIdx === 0 || ptIdx === item.coords.length - 1;
            dot.className = "road-vertex-handle" + (isEnd ? " endpoint" : "");
            wrap.appendChild(dot);

            if (ptIdx === 0 && isFineAdjustMode) {
              const delBtn = document.createElement("button");
              delBtn.type = "button";
              delBtn.className = "item-inline-del-btn";
              delBtn.textContent = "✕";
              delBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                deleteAnnotationAtIndex(idx);
              });
              wrap.appendChild(delBtn);
            }

            const vm = new maplibregl.Marker({ element: wrap, anchor: "center", draggable: isFineAdjustMode })
              .setLngLat([cLng, cLat])
              .addTo(map);

            if (isFineAdjustMode) {
              vm.on("dragend", () => {
                const p = vm.getLngLat();
                item.coords[ptIdx] = [p.lng, p.lat];
                saveAnnotationsLocal();
                renderAnnotations();
              });
            }
            annotationMarkers.push(vm);
          });
        }

      // 2. 全スタッフ共有表示：作成した建物図形 ＆ 消した道路・建物
      } else if ((item.type === "building" || item.type === "eraser") && item.coords) {
        const isMapDefaultColor = !item.color || item.color === MAP_BUILDING_FILL_COLOR || item.color.toLowerCase() === "#3b82f6";
        const fillColor = item.type === "eraser"
          ? ERASER_BG_COLOR
          : (isMapDefaultColor ? MAP_BUILDING_FILL_COLOR : item.color);
        const lineColor = item.type === "eraser"
          ? ERASER_BG_COLOR
          : (isMapDefaultColor ? MAP_BUILDING_LINE_COLOR : item.color);

        const polyFeature = {
          type: "Feature",
          properties: {
            color: fillColor,
            lineColor: lineColor,
            address: item.address || "",
            centerLat: item.centerLat || "",
            centerLng: item.centerLng || ""
          },
          geometry: { type: "Polygon", coordinates: [item.coords] }
        };
        if (item.type === "eraser") {
          eraserFeatures.push(polyFeature);
        } else {
          buildingFeatures.push(polyFeature);
        }

        if ((!item.centerLat || !item.centerLng) && Array.isArray(item.coords) && item.coords.length > 0) {
          const validPts = item.coords.slice(0, Math.max(1, item.coords.length - 1));
          let sLng = 0, sLat = 0;
          validPts.forEach(([cLng, cLat]) => { sLng += Number(cLng); sLat += Number(cLat); });
          item.centerLng = sLng / validPts.length;
          item.centerLat = sLat / validPts.length;
        }

        const canEditBuilding = item.type === "building" ? (isDrawMode && isFineAdjustMode) : (isAdminMode && isDrawMode && isFineAdjustMode);
        if (canEditBuilding && item.centerLat && item.centerLng) {
          const handleWrap = document.createElement("div");
          handleWrap.className = "building-handle-wrap";

          const handleEl = document.createElement("div");
          handleEl.className = "building-drag-handle" + (idx === selectedAnnotationIndex ? " selected" : "");
          handleEl.textContent = item.type === "eraser" ? "🧹" : "✥";
          handleEl.addEventListener("click", (e) => {
            e.stopPropagation();
            selectedAnnotationIndex = idx;
            syncSlidersToSelectedBuilding();
            if (item.type === "building") {
              const editedAddr = prompt("この建物の登録住所・建物名を編集：", item.address || "");
              if (editedAddr !== null) {
                item.address = editedAddr.trim();
                syncAnnotationsToSavedPins(false);
              }
            }
            renderAnnotations();
          });

          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "item-inline-del-btn";
          delBtn.textContent = "✕";
          delBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            deleteAnnotationAtIndex(idx);
          });

          handleWrap.appendChild(handleEl);
          handleWrap.appendChild(delBtn);

          const hm = new maplibregl.Marker({ element: handleWrap, draggable: true })
            .setLngLat([item.centerLng, item.centerLat])
            .addTo(map);
          hm.on("dragend", () => {
            const pos = hm.getLngLat();
            item.centerLat = pos.lat;
            item.centerLng = pos.lng;
            item.coords = buildRotatedRectangleCoords(pos.lat, pos.lng, item.wMeters || 18, item.hMeters || 14, item.angle || 0);
            selectedAnnotationIndex = idx;
            syncAnnotationsToSavedPins(false);
            renderAnnotations();
          });
          annotationMarkers.push(hm);
        }

      // 3. 付箋は全スタッフ表示・編集可 ／ 標識・注意マークは管理者のみ地図表示
      } else if (item.type === "sticky" || (isAdminMode && item.type === "stamp")) {
        const iconImage = ensureAnnotationBadgeImage(item.type, item.text, item.kind || "");
        if (iconImage) {
          annotationFeatures.push({
            type: "Feature",
            properties: { iconImage },
            geometry: { type: "Point", coordinates: [item.lng, item.lat] }
          });
        }

        const canEditPoint = item.type === "sticky" ? (isDrawMode && isFineAdjustMode) : (isAdminMode && isDrawMode && isFineAdjustMode);
        if (canEditPoint) {
          const handleWrap = document.createElement("div");
          handleWrap.className = "building-handle-wrap";

          const handleEl = document.createElement("div");
          handleEl.className = "building-drag-handle" + (idx === selectedAnnotationIndex ? " selected" : "");
          handleEl.textContent = "✥";

          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "item-inline-del-btn";
          delBtn.textContent = "✕";
          delBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            deleteAnnotationAtIndex(idx);
          });

          handleWrap.appendChild(handleEl);
          handleWrap.appendChild(delBtn);

          const m = new maplibregl.Marker({ element: handleWrap, anchor: "center", draggable: true })
            .setLngLat([item.lng, item.lat])
            .addTo(map);

          handleEl.addEventListener("click", (e) => {
            e.stopPropagation();
            selectedAnnotationIndex = idx;
            if (item.type === "sticky") {
              const edited = prompt("付箋の文字を編集:", item.text);
              if (edited !== null && edited.trim() !== "") {
                item.text = edited.trim();
                syncAnnotationsToSavedPins(false);
                renderAnnotations();
              }
            }
          });

          m.on("dragend", () => {
            const p = m.getLngLat();
            item.lat = p.lat;
            item.lng = p.lng;
            syncAnnotationsToSavedPins(false);
            renderAnnotations();
          });

          annotationMarkers.push(m);
        }

      // 4. 全スタッフ共有表示：お絵描きフリーハンドペン（微調整: ON時は始点に✕ボタンを表示）
      } else if (item.type === "marker" && Array.isArray(item.coords) && item.coords.length > 0) {
        markerFeatures.push({
          type: "Feature",
          properties: { color: item.color || "#ef4444", width: item.width || 6 },
          geometry: { type: "LineString", coordinates: item.coords }
        });

        if (isDrawMode && isFineAdjustMode) {
          const startPt = item.coords[0];
          if (Array.isArray(startPt) && startPt.length >= 2) {
            const handleWrap = document.createElement("div");
            handleWrap.className = "building-handle-wrap";

            const delBtn = document.createElement("button");
            delBtn.type = "button";
            delBtn.className = "item-inline-del-btn";
            delBtn.textContent = "✕";
            delBtn.addEventListener("click", (e) => {
              e.stopPropagation();
              deleteAnnotationAtIndex(idx);
            });
            handleWrap.appendChild(delBtn);

            const pm = new maplibregl.Marker({ element: handleWrap, anchor: "center", draggable: false })
              .setLngLat([startPt[0], startPt[1]])
              .addTo(map);
            annotationMarkers.push(pm);
          }
        }

      // 5. 管理者のみ地図表示：速度設定の線
      } else if (isAdminMode && item.type === "speedzone" && Array.isArray(item.coords) && item.coords.length >= 1) {
        const spd = item.speedLimit || 30;
        if (item.coords.length >= 2) {
          speedzoneFeatures.push({
            type: "Feature",
            properties: { speedLimit: spd, color: SPEEDZONE_COLORS[spd] || "#2563eb" },
            geometry: { type: "LineString", coordinates: item.coords }
          });
        }
        const showHandles = isDrawMode && (isFineAdjustMode || idx === activeSpeedZoneEditIndex);
        if (showHandles) {
          item.coords.forEach(([cLng, cLat], ptIdx) => {
            const wrap = document.createElement("div");
            wrap.className = "building-handle-wrap";
            const dot = document.createElement("div");
            dot.className = "road-vertex-handle" + ((ptIdx === 0 || ptIdx === item.coords.length - 1) ? " endpoint" : "");
            wrap.appendChild(dot);

            if (ptIdx === 0 && isFineAdjustMode) {
              const delBtn = document.createElement("button");
              delBtn.type = "button";
              delBtn.className = "item-inline-del-btn";
              delBtn.textContent = "✕";
              delBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                if (activeSpeedZoneEditIndex === idx) activeSpeedZoneEditIndex = -1;
                deleteAnnotationAtIndex(idx);
              });
              wrap.appendChild(delBtn);
            }

            const vm = new maplibregl.Marker({ element: wrap, anchor: "center", draggable: isFineAdjustMode })
              .setLngLat([cLng, cLat])
              .addTo(map);
            if (isFineAdjustMode) {
              vm.on("dragend", () => {
                const p = vm.getLngLat();
                item.coords[ptIdx] = [p.lng, p.lat];
                saveAnnotationsLocal();
                renderAnnotations();
              });
            }
            annotationMarkers.push(vm);
          });
        }
      }
    });

    if (isPreviewStroke && markerStrokePoints.length >= 2) {
      markerFeatures.push({
        type: "Feature",
        properties: { color: activeDrawColor, width: activePenWidth },
        geometry: { type: "LineString", coordinates: markerStrokePoints }
      });
    }

    if (map.getSource("custom-erasers")) {
      map.getSource("custom-erasers").setData({ type: "FeatureCollection", features: eraserFeatures });
    }
    if (map.getSource("custom-roads")) {
      map.getSource("custom-roads").setData({ type: "FeatureCollection", features: roadFeatures });
    }
    if (map.getSource("custom-buildings")) {
      map.getSource("custom-buildings").setData({ type: "FeatureCollection", features: buildingFeatures });
    }
    if (map.getSource("custom-speedzones")) {
      map.getSource("custom-speedzones").setData({ type: "FeatureCollection", features: speedzoneFeatures });
    }
    if (map.getSource("custom-annotations")) {
      map.getSource("custom-annotations").setData({ type: "FeatureCollection", features: annotationFeatures });
    }
    if (map.getSource("custom-markers")) {
      map.getSource("custom-markers").setData({ type: "FeatureCollection", features: markerFeatures });
    }

    updateAnnotationZoomRange();
  }

   function estimateRealisticSeconds(distanceMeters, stepsCount = 1) {
     const distKm = distanceMeters / 1000;
     let avgKmh = distKm >= 30 ? 42 : distKm >= 10 ? 36 : 30;
     return Math.max(60, Math.round((distKm / avgKmh) * 3600 + Math.max(0, stepsCount - 1) * 18));
   }

   function getMainViaRoadName(steps) {
     if (!steps || !steps.length) return "";
     let longest = null;
     for (const s of steps) {
       if (s.name && s.name.trim() && (!longest || s.distance > longest.distance)) longest = s;
     }
     return longest ? longest.name.trim() : "";
   }

   function findConnectingCustomRoadPath(destLat, destLng) {
     const customRoads = mapAnnotations.filter(a => a.type === "road" && Array.isArray(a.coords) && a.coords.length >= 2);
     if (!customRoads.length) return null;

     let bestRoad = null;
     let bestSnap = null;
     for (const road of customRoads) {
       const snap = snapToRoute(destLat, destLng, road.coords);
       if (snap.distance <= 55 && (!bestSnap || snap.distance < bestSnap.distance)) {
         bestRoad = road;
         bestSnap = snap;
       }
     }
     if (!bestRoad || !bestSnap) return null;

     const startPt = bestRoad.coords[0];
     const endPt = bestRoad.coords[bestRoad.coords.length - 1];
     const distStartToDest = calcDistanceMeters(startPt[1], startPt[0], destLat, destLng);
     const distEndToDest = calcDistanceMeters(endPt[1], endPt[0], destLat, destLng);

     let orderedCoords = [...bestRoad.coords];
     let segIdx = bestSnap.segIdx;
     if (distStartToDest < distEndToDest) {
       orderedCoords.reverse();
       segIdx = (orderedCoords.length - 2) - segIdx;
     }

     const trimmed = [];
     for (let i = 0; i < orderedCoords.length; i++) {
       trimmed.push(orderedCoords[i]);
       if (i >= segIdx) {
         trimmed.push([bestSnap.lng, bestSnap.lat]);
         break;
       }
     }
     const entryCoord = trimmed[0]; // 公道と接するカスタム道路入口 [lng, lat]
     return {
       entryLat: entryCoord[1],
       entryLng: entryCoord[0],
       customCoords: trimmed,
       speedLimit: bestRoad.speedLimit || 30
     };
   }

   function buildCustomRoadSteps(coords) {
     const steps = [];
     for (let i = 0; i < coords.length - 1; i++) {
       const [lng1, lat1] = coords[i];
       const [lng2, lat2] = coords[i + 1];
       const dist = calcDistanceMeters(lat1, lng1, lat2, lng2);
       let modifier = "straight";
       if (i > 0) {
         const [lng0, lat0] = coords[i - 1];
         const b1 = calcBearing(lat0, lng0, lat1, lng1);
         const b2 = calcBearing(lat1, lng1, lat2, lng2);
         const diff = ((b2 - b1 + 540) % 360) - 180;
         if (diff <= -30) modifier = "left";
         else if (diff >= 30) modifier = "right";
       } else {
         modifier = "left";
       }
       steps.push({
         name: "登録道路（私道・細道）",
         distance: dist,
         maneuver: {
           type: i === 0 ? "turn" : "continue",
           modifier,
           location: [lng1, lat1]
         }
       });
     }
     return steps;
   }

   async function fetchRoadDataAroundArea(minLat, minLng, maxLat, maxLng) {
     lastLocalSpeedFetchTime = Date.now();
     lastLocalSpeedFetchPos = { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 };
     const bbox = `${minLat},${minLng},${maxLat},${maxLng}`;
     const query = `[out:json][timeout:12];(
       way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)$"](${bbox});
       node["highway"="traffic_signals"](${bbox});
       node["highway"="stop"](${bbox});
       node["railway"~"^(level_crossing|crossing)$"](${bbox});
     );out body;>;out skel qt;`;

     try {
       const res = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: "data=" + encodeURIComponent(query) });
       const data = await res.json();
       const nodesMap = {}, ways = [], signals = [], stops = [], crossings = [];

       (data.elements || []).forEach(el => {
         if (el.type === "node") {
           nodesMap[el.id] = [el.lon, el.lat];
           if (el.tags) {
             if (el.tags.highway === "traffic_signals") signals.push({ lat: el.lat, lng: el.lon });
             if (el.tags.highway === "stop") stops.push({ lat: el.lat, lng: el.lon });
             if (el.tags.railway === "level_crossing" || el.tags.railway === "crossing") crossings.push({ lat: el.lat, lng: el.lon });
           }
         }
       });

       (data.elements || []).forEach(el => {
         if (el.type === "way" && el.nodes && el.tags && el.tags.highway) {
           const wayCoords = el.nodes.map(nid => nodesMap[nid]).filter(Boolean);
           if (wayCoords.length < 2) return;
           const hw = el.tags.highway;
           let speed = null, isZone30 = false;

           // 社内ルール：住宅街・生活道路・細い路地は法定60km/h標識なしでもデフォルト30km/h制限に統一
           if (hw === "living_street" || hw === "residential" || hw === "unclassified" || hw === "service") {
             speed = 30;
             isZone30 = true;
           } else if (el.tags["zone:maxspeed"] === "JP:30" || el.tags["maxspeed:type"] === "JP:zone30") {
             speed = 30;
             isZone30 = true;
           } else if (el.tags.maxspeed) {
             const parsed = parseInt(el.tags.maxspeed, 10);
             if (!isNaN(parsed)) speed = parsed;
           }

           if (!speed) {
             speed = hw === "tertiary" ? 40 : (hw === "secondary" || hw === "primary") ? 50 : hw === "trunk" ? 60 : hw === "motorway" ? 80 : 30;
           }
           ways.push({ coords: wayCoords, maxspeed: speed, isZone30 });
         }
       });

       if (ways.length > 0) roadSpeedWays = ways;
       if (signals.length > 0) routeTrafficSignals = signals;
       if (stops.length > 0) routeStopSigns = stops;
       if (crossings.length > 0) routeLevelCrossings = crossings;
     } catch (e) {}
   }

   function countSignalsBetween(lat1, lng1, lat2, lng2) {
     const totalDist = calcDistanceMeters(lat1, lng1, lat2, lng2);
     if (totalDist > 260) return 0;
     let count = 0;
     for (const s of routeTrafficSignals) {
       if (calcDistanceMeters(lat1, lng1, s.lat, s.lng) + calcDistanceMeters(s.lat, s.lng, lat2, lng2) <= totalDist + 22) count++;
     }
     return count;
   }

   function getTurnDirectionWord(step) {
     const mod = step.maneuver.modifier || "";
     if (step.maneuver.type === "uturn" || mod.includes("uturn")) return "Uターン";
     if (mod.includes("left")) return "左方向";
     if (mod.includes("right")) return "右方向";
     return "直進方向";
   }

   function buildJapaneseLaneGuidance(step) {
     if (!step.intersections || !step.intersections[0] || !step.intersections[0].lanes) return "";
     const lanes = step.intersections[0].lanes;
     const valid = lanes.filter(l => l.valid);
     if (!valid.length || valid.length === lanes.length) return "";
     if (valid.length === 1 && valid[0] === lanes[0]) return "一番左の車線にお進みください。";
     if (valid[0] === lanes[0]) return "この先、左車線をお進みください。";
     if (valid[valid.length - 1] === lanes[lanes.length - 1]) return "この先、右車線をお進みください。";
     return "";
   }

   function selectFeaturedGroup(group) {
     const first = group.items[0];
     const meta = parsePinExtra(first.memo);
     const allDone = group.items.every(it => parsePinExtra(it.memo).completed);
     const badgeEl = document.getElementById("featuredPinNum");
     badgeEl.textContent = allDone ? "✓" : group.num;
     badgeEl.classList.toggle("done", allDone);

     const assigneeTag = meta.assignee ? ` [${meta.assignee}]` : "";
     document.getElementById("featuredPinName").textContent = `${first.name || "名称未設定"}${assigneeTag}`;
     document.getElementById("featuredPinAddr").textContent = meta.address || meta.text || "タップして詳細確認";

     document.getElementById("featuredPinInfo").onclick = () => {
       map.flyTo({ center: [group.lng, group.lat], zoom: 17 });
       openDeliveryCardSheet(group);
     };
     document.getElementById("featuredPinNavBtn").onclick = () => {
       openRoutePreview(group.lat, group.lng, first.name || "目的地");
     };
   }

   function encodePlusCode(lat, lng) {
     const ALPHABET = "23456789CFGHJMPQRVWX";
     let clat = Math.min(Math.max(lat, -90), 90) + 90;
     let clng = Math.min(Math.max(lng, -180), 180) + 180;
     if (clat >= 180) clat = 179.999999;
     let code = "";
     let latRes = 400, lngRes = 400;
     for (let i = 0; i < 5; i++) {
       latRes /= 20; lngRes /= 20;
       const latDigit = Math.floor(clat / latRes);
       const lngDigit = Math.floor(clng / lngRes);
       clat -= latDigit * latRes;
       clng -= lngDigit * lngRes;
       code += ALPHABET[latDigit] + ALPHABET[lngDigit];
       if (i === 3) code += "+";
     }
     const latSub = Math.min(4, Math.floor(clat / (latRes / 5)));
     const lngSub = Math.min(3, Math.floor(clng / (lngRes / 4)));
     code += ALPHABET[latSub * 4 + lngSub];
     return code;
   }

   function normalizeText(str) {
     return (str || "").toLowerCase()
       .replace(/[Ａ-Ｚａ-ｚ０-９]/g, s => String.fromCharCode(s.charCodeAt(0) - 0xFEE0))
       .replace(/[ー－―‐−–—]/g, "-")
       .replace(/[\u30a1-\u30f6]/g, s => String.fromCharCode(s.charCodeAt(0) - 0x60));
   }

   function closeSheets() {
     document.querySelectorAll(".modal-sheet").forEach(el => el.style.display = "none");
   }

   function calcDistanceMeters(lat1, lon1, lat2, lon2) {
     const R = 6371000;
     const dLat = (lat2 - lat1) * Math.PI / 180;
     const dLon = (lon2 - lon1) * Math.PI / 180;
     const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
     return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
   }

   function calcBearing(lat1, lon1, lat2, lon2) {
     const y = Math.sin((lon2 - lon1) * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180);
     const x = Math.cos(lat1 * Math.PI / 180) * Math.sin(lat2 * Math.PI / 180) -
       Math.sin(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.cos((lon2 - lon1) * Math.PI / 180);
     return ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
   }
