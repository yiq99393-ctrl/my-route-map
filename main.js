// ==========================================
   // 0. 初回起動時の同意画面制御
   // ==========================================
   const CONSENT_STORAGE_KEY = "routeMemoConsentAccepted_v1";
   const consentOverlay = document.getElementById("consentOverlay");
   const consentCheckbox = document.getElementById("consentCheckbox");
   const consentAgreeBtn = document.getElementById("consentAgreeBtn");

   function checkInitialConsent() {
     const accepted = localStorage.getItem(CONSENT_STORAGE_KEY);
     if (!accepted) {
       consentCheckbox.checked = false;
       consentAgreeBtn.disabled = true;
       consentOverlay.style.display = "flex";
     } else {
       consentOverlay.style.display = "none";
     }
   }

   consentCheckbox.addEventListener("change", () => {
     consentAgreeBtn.disabled = !consentCheckbox.checked;
   });

   consentAgreeBtn.addEventListener("click", () => {
     if (!consentCheckbox.checked) return;
     localStorage.setItem(CONSENT_STORAGE_KEY, new Date().toISOString());
     consentOverlay.style.display = "none";
   });

   document.getElementById("reopenConsentBtn").addEventListener("click", () => {
     consentCheckbox.checked = Boolean(localStorage.getItem(CONSENT_STORAGE_KEY));
     consentAgreeBtn.disabled = !consentCheckbox.checked;
     consentOverlay.style.display = "flex";
   });

   checkInitialConsent();

   // ==========================================
   // 1. 基本設定・スタッフリスト
   // ==========================================
   const GAS_URL = "https://script.google.com/macros/s/AKfycbzIHtqDmLTyV2qJMpS8JJ8B7BuDF3VweWT8ukeHwySKx0qKKtX6AN3QffFpKxk-tr9s/exec";
   const ANNOTATION_PIN_NAME = "__MAP_ANNOTATIONS__";
   const JUTAKU_STAMP_PIN_NAME = "__JUTAKU_STAMPS__";
   const LIVE_LOCATION_PREFIX = "__LIVE_LOC__:";
   const DISPATCH_CMD_PREFIX = "__DISPATCH_CMD__:";
   const ADHOC_COMPLETE_PREFIX = "__ADHOC_COMPLETE__:";

   const STAFF_LIST = {
     "1001":  { name: "管理者", isAdmin: true },
     "590":   { name: "村田修", isAdmin: false },
     "29308": { name: "渡邊稲穂", isAdmin: false },
     "29309": { name: "上麻琴", isAdmin: false },
     "29490": { name: "宮崎麻耶", isAdmin: false },
     "29772": { name: "千葉翼", isAdmin: false },
     "29835": { name: "高橋明裕", isAdmin: false },
     "29955": { name: "本間みき", isAdmin: false },
     "30193": { name: "神奏羽", isAdmin: false },
     "30257": { name: "幅田さくら", isAdmin: false }
   };

   let currentUser = null;
   let currentStaffCode = null;
   let isAdminMode = false;
   let savedPins = [];
   let searchDictPins = [];
   let liveStaffLocations = [];
   let liveStaffMarkers = [];
   let pinMarkers = [];
   let selectedFlagMarker = null;
   let lastSearchedAddress = "";
   let groupedPins = [];

   // リアルタイム同期・通知管理
   let syncIntervalTimer = null;
   let liveHeartbeatTimer = null;
   let lastLocationPushTime = 0;
   let knownCompletedPinIds = null;
   let knownActivePinIds = null;
   let knownAdhocCompleteIds = null;
   let lastAppliedDispatchId = localStorage.getItem("routeMemoLastDispatchId") || "";

   // 管理者用：スタッフ監視＆操作状態
   let watchedStaffCode = null;
   let adminPickMode = "none";
   let watchedStaffDestMarker = null;
   let lastWatchedRouteKey = "";

   // ピン位置修正モード用
   let movingGroupTarget = null;
   let movePinFlagMarker = null;

   // 地図・ナビ状態
   let map = null;
   let carMarker = null;
   let userPos = null;
   let followUser = true;
   let voiceEnabled = true;

   // ナビ経路状態
   let isPreviewingRoute = false;
   let isNavigating = false;
   let navDestination = null;
   let routeCoords = [];
   let routeSteps = [];
   let currentStepIndex = 0;
   let spokenFlags = {};
   let lastStraightSpokenTime = 0;

   // リルート制御
   let offRouteCount = 0;
   let isRerouting = false;
   let lastRerouteTime = 0;

   // 速度制限・道路情報キャッシュ（住宅街デフォルト30km/hルール対応）
   let currentSpeedLimit = 30;
   let activeHazardSign = null;
   let roadSpeedWays = [];
   let routeTrafficSignals = [];
   let routeStopSigns = [];
   let routeLevelCrossings = [];
   let lastLocalSpeedFetchPos = null;
   let lastLocalSpeedFetchTime = 0;
   let lastOverspeedSpoken = 0;
   const LIMIT_CYCLE = [20, 30, 40, 50, 60, 80];

   // 都道府県境チェック用
   let currentPrefecture = "";
   let lastPrefCheckTime = 0;

   // 管理者デモ走行
   let simTimer = null;
   let simProgressIdx = 0;

   // お絵描き・カスタム道路・標識モード状態（誤操作防止ロック＋微調整モード対応）
  let isSatelliteMode = false;
  let wasSatelliteBeforeRoadTool = false;
  const ERASER_BG_COLOR = "#f2efe9"; // 通常地図の背景色
  const MAP_BUILDING_FILL_COLOR = "#d9d0c9"; // 地図上の建物と同じ塗り色
  const MAP_BUILDING_LINE_COLOR = "#bfb5ab"; // 地図上の建物と同じ枠線色

  // すでに登録済みの青い建物（#3b82f6）を地図と同じ建物色（#d9d0c9）へ変換する
  function convertLegacyBlueBuildings() {
    if (!Array.isArray(mapAnnotations)) return false;
    let changed = false;
    mapAnnotations.forEach(item => {
      if (item && item.type === "building" && (!item.color || item.color.toLowerCase() === "#3b82f6")) {
        item.color = MAP_BUILDING_FILL_COLOR;
        changed = true;
      }
    });
    if (changed && typeof saveAnnotationsLocal === "function") {
      saveAnnotationsLocal();
    }
    return changed;
  }

  // 同じ住所・同じ部屋・同じ完了状態の重複ピンを自動排除する関数
  function deduplicatePins(pinList) {
    if (!Array.isArray(pinList)) return [];
    const seen = new Map();
    for (const p of pinList) {
      if (!p) continue;
     if (
        p.name === ANNOTATION_PIN_NAME ||
        p.id === "shared_annotations_v1" ||
        p.name === JUTAKU_STAMP_PIN_NAME ||
        p.id === "shared_jutaku_stamps_v1" ||
       (p.name && (String(p.name || "").startsWith(LIVE_LOCATION_PREFIX) || String(p.name || "").startsWith(DISPATCH_CMD_PREFIX) || String(p.name || "").startsWith(ADHOC_COMPLETE_PREFIX)))
      ) {
        seen.set(String(p.id || p.name), p);
        continue;
      }
      const meta = typeof parsePinExtra === "function" ? parsePinExtra(p.memo) : {};
      const normAddr = String(p.name || meta.address || "").replace(/\s+/g, "").trim();
      const normRoom = String(meta.room || "").replace(/\s+/g, "").trim();
      const statusKey = meta.completed ? "1" : "0";
      const staffKey = String(meta.assignee || p.staff || "全員").trim();
      const key = normAddr ? `${normAddr}_${normRoom}_${statusKey}_${staffKey}` : String(p.id || Math.random());

      seen.set(key, p);
    }
    return Array.from(seen.values());
  }


  let isDrawMode = false;
   let isFineAdjustMode = false;
   let activeDrawTool = "road";
   let activeDrawColor = "#3b82f6";
   let activeStampText = "🛑 止まれ";
   let activeStampKind = "stop";
   let selectedRoadSpeedLimit = 30;
   let selectedSpeedZoneLimit = 30;
   let activeSpeedZoneEditIndex = -1;
   const SPEEDZONE_COLORS = { 20: "#9333ea", 30: "#2563eb", 40: "#16a34a", 50: "#ea580c", 60: "#dc2626" };
   let selectedStampSpeedLimit = 30;
   let activePenWidth = 6;
   let mapAnnotations = JSON.parse(localStorage.getItem("routeMemoAnnotations") || "[]");
   let selectedAnnotationIndex = -1;
   let activeRoadEditIndex = -1;
   let annotationMarkers = [];
   let registeredAnnotationImageIds = new Set();
   let markerStrokePoints = [];
   let isDrawingStroke = false;

   // ==========================================
   // 2. チャイム音「ポン♪」＆ 聞き取りやすい優しい女性声
   // ==========================================
   let audioCtx = null;
   let selectedFemaleVoice = null;

   function loadPreferredJapaneseVoice() {
     if (!("speechSynthesis" in window)) return;
     const voices = window.speechSynthesis.getVoices();
     const jaVoices = voices.filter(v => v.lang && v.lang.toLowerCase().includes("ja"));
     if (!jaVoices.length) return;
     const preferredNames = ["kyoko", "o-ren", "nanami", "haruka", "sayaka", "female", "google 日本語"];
     for (const kw of preferredNames) {
       const found = jaVoices.find(v => v.name.toLowerCase().includes(kw));
       if (found) { selectedFemaleVoice = found; return; }
     }
     selectedFemaleVoice = jaVoices[0];
   }

   if ("speechSynthesis" in window) {
     loadPreferredJapaneseVoice();
     window.speechSynthesis.onvoiceschanged = loadPreferredJapaneseVoice;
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
     if (!selectedFemaleVoice) loadPreferredJapaneseVoice();

     const u = new SpeechSynthesisUtterance(text);
     u.lang = "ja-JP";
     if (selectedFemaleVoice) u.voice = selectedFemaleVoice;
     u.rate = 0.98;
     u.pitch = 1.08;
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

   // ==========================================
   // 3. 下部検索ドックの上下スライド
   // ==========================================
   const mainBottomDock = document.getElementById("mainBottomDock");
   const toggleDockBtn = document.getElementById("toggleDockBtn");
   let isDockCollapsed = false;

   function setDockCollapsed(collapsed) {
     isDockCollapsed = collapsed;
     mainBottomDock.classList.toggle("collapsed", collapsed);
     document.body.classList.toggle("dock-collapsed", collapsed);
     toggleDockBtn.textContent = collapsed ? "⌃" : "⌄";
   }

   toggleDockBtn.addEventListener("click", (e) => {
     e.stopPropagation();
     setDockCollapsed(!isDockCollapsed);
   });

   document.getElementById("searchInput").addEventListener("focus", () => {
     if (isDockCollapsed) setDockCollapsed(false);
   });

   let touchStartY = 0;
   const dockDragArea = document.getElementById("dockDragArea");
   dockDragArea.addEventListener("touchstart", (e) => { touchStartY = e.touches[0].clientY; }, { passive: true });
   dockDragArea.addEventListener("touchend", (e) => {
     const diffY = e.changedTouches[0].clientY - touchStartY;
     if (Math.abs(diffY) < 12) setDockCollapsed(!isDockCollapsed);
     else if (diffY > 20) setDockCollapsed(true);
     else if (diffY < -20) setDockCollapsed(false);
   });
   dockDragArea.addEventListener("click", () => setDockCollapsed(!isDockCollapsed));

   // ==========================================
   // 4. 時計・ログイン制御
   // ==========================================
   setInterval(() => {
     const now = new Date();
     document.getElementById("clockBadgeText").textContent =
       `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
   }, 1000);

   window.addEventListener("pageshow", () => { document.getElementById("staffCodeInput").value = ""; });

   document.getElementById("loginForm").addEventListener("submit", (e) => {
     e.preventDefault();
     try {
       const AudioContextClass = window.AudioContext || window.webkitAudioContext;
       if (AudioContextClass && !audioCtx) audioCtx = new AudioContextClass();
       if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
     } catch (err) {}

     const inputEl = document.getElementById("staffCodeInput");
     const code = inputEl.value.trim();
     inputEl.value = "";

     if (STAFF_LIST[code]) {
       currentUser = STAFF_LIST[code].name;
       currentStaffCode = code;
       isAdminMode = STAFF_LIST[code].isAdmin;
       knownCompletedPinIds = null;
       knownActivePinIds = null;
       knownAdhocCompleteIds = null;

       document.getElementById("staffBadgeText").textContent = currentUser;
       document.getElementById("drawModeBtn").style.display = "flex";
       document.getElementById("bulkImportDictBtn").style.display = isAdminMode ? "inline-block" : "none";
       document.getElementById("adminStaffTrackerBtn").style.display = isAdminMode ? "inline-block" : "none";
       document.getElementById("loginOverlay").style.display = "none";
       document.getElementById("loginError").textContent = "";

       if (liveHeartbeatTimer) clearInterval(liveHeartbeatTimer);
       if (!isAdminMode) {
         liveHeartbeatTimer = setInterval(() => {
           if (currentUser && !isAdminMode && userPos && document.visibilityState === "visible") {
             pushLiveLocationToGas(userPos.lat, userPos.lng, userPos.speedKmh || 0, true);
           }
         }, 12000);
       }

       initApp();
     } else {
       document.getElementById("loginError").textContent = "スタッフコードが正しくありません";
     }
   });

   document.getElementById("logoutBtn").addEventListener("click", () => {
     sendOfflineStatusToGas();
     if (liveHeartbeatTimer) { clearInterval(liveHeartbeatTimer); liveHeartbeatTimer = null; }
     stopNavigation();
     cancelRoutePreview();
     stopSimulation();
     exitDrawMode();
     cancelMovePinMode();
     stopAdminStaffWatch();
     if (syncIntervalTimer) { clearInterval(syncIntervalTimer); syncIntervalTimer = null; }
     currentUser = null;
     currentStaffCode = null;
     isAdminMode = false;
     document.getElementById("drawModeBtn").style.display = "none";
     document.getElementById("staffCodeInput").value = "";
     closeSheets();
     document.getElementById("loginOverlay").style.display = "flex";
   });

   // ==========================================
   // 5. 地図初期化（MapLibre GL JS ＋ 地図同色カスタム道路レイヤー）
   // ==========================================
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

   function buildStaffSelectOptionsHtml() {
     const onlineCodes = new Set(liveStaffLocations.map(s => String(s.staffCode)));
     let html = `<option value="">-- 転送先スタッフを選択 --</option>`;
     Object.entries(STAFF_LIST).forEach(([code, info]) => {
       if (info.isAdmin) return;
       const statusLabel = onlineCodes.has(code) ? "🟢 稼働中" : "⚪ 待機";
       html += `<option value="${code}">${escapeHtml(info.name)}（${statusLabel}）</option>`;
     });
     return html;
   }

   window.addEventListener("resize", () => {
     if (!map || !followUser || !userPos) return;
     const cam = getMapCameraForOrientation(isNavigating);
     map.easeTo({
       center: [userPos.lng, userPos.lat],
       zoom: cam.zoom,
       pitch: cam.pitch,
       padding: cam.padding,
       duration: 300
     });
   });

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
             openPinEditModal(null, flagPos.lat, flagPos.lng, { address: lastSearchedAddress });
             return;
           }
         }

         closeSheets();
         setTargetFlag(lat, lng, document.getElementById("searchInput").value.trim());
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

   // ==========================================
   // 6. お絵描き・道路作成・標識登録 ＆ 微調整モード（誤操作防止ロック）
   // ==========================================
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

  document.getElementById("satelliteToggleBtn").addEventListener("click", () => {
    setSatelliteMode(!isSatelliteMode);
  });
      
 document.getElementById("drawModeBtn").addEventListener("click", () => {
    if (isNavigating || isPreviewingRoute) return;
    closeSheets();
    convertLegacyBlueBuildings();
    isDrawMode = true;
    isFineAdjustMode = false;
    activeRoadEditIndex = -1;
    activeSpeedZoneEditIndex = -1;
    selectedAnnotationIndex = -1;
    updateFineAdjustButtonUI();

    // 管理者以外は「付箋・建物図形・ペン」のみ表示し、道路・標識・速度区間・消去は管理者専用にする
    const adminOnlyTools = ["eraser", "road", "stamp", "speedzone"];
    document.querySelectorAll(".draw-tab").forEach(tab => {
      const tool = tab.dataset.tool;
      const allowed = isAdminMode || !adminOnlyTools.includes(tool);
      tab.style.display = allowed ? "" : "none";
      tab.classList.remove("active");
    });

    if (!isAdminMode && adminOnlyTools.includes(activeDrawTool)) {
      activeDrawTool = "sticky";
    }
    const activeTabEl = document.querySelector(`.draw-tab[data-tool="${activeDrawTool}"]`);
    if (activeTabEl) activeTabEl.classList.add("active");

    wasSatelliteBeforeRoadTool = isSatelliteMode;
    if (activeDrawTool === "building" || (isAdminMode && activeDrawTool === "road")) {
      setSatelliteMode(true);
    }

    document.body.classList.add("draw-active");
    document.getElementById("mainBottomDock").style.display = "none";
    document.getElementById("speedWidget").style.display = "none";
    const hudEl = document.getElementById("rmBottomLeftHud");
    const tabBarEl = document.getElementById("rmBottomTabBar");
    const topRightEl = document.getElementById("rmTopRightGroup");
    const compassEl = document.getElementById("rmTopLeftCompass");
    if (hudEl) hudEl.style.display = "none";
    if (tabBarEl) tabBarEl.style.display = "none";
    if (topRightEl) topRightEl.style.display = "none";
    if (compassEl) compassEl.style.display = "none";
    document.getElementById("drawTopBar").style.display = "flex";
    document.getElementById("drawPaletteSheet").style.display = "block";
    document.getElementById("drawFloatingActions").style.display = "flex";
    updateDrawToolUI();
    renderAnnotations();
  });
  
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
  
  document.getElementById("toggleFineAdjustBtn").addEventListener("click", () => {
    isFineAdjustMode = !isFineAdjustMode;
    activeRoadEditIndex = -1;
    activeSpeedZoneEditIndex = -1;
    selectedAnnotationIndex = -1;
    updateFineAdjustButtonUI();
    renderAnnotations();
  });

  document.getElementById("finishCurrentRoadBtn").addEventListener("click", () => {
    activeRoadEditIndex = -1;
    selectedAnnotationIndex = -1;
    renderAnnotations();
  });

  document.getElementById("finishCurrentSpeedZoneBtn").addEventListener("click", () => {
    activeSpeedZoneEditIndex = -1;
    selectedAnnotationIndex = -1;
    renderAnnotations();
  });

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
  

  document.getElementById("exitDrawBtn").addEventListener("click", exitDrawMode);

  async function syncAnnotationsToGas() {
    saveAnnotationsLocal();
    try {
      await fetch(GAS_URL, {
        method: "POST",
        body: JSON.stringify({
          action: "save",
          id: "shared_annotations_v1",
          lat: "0",
          lng: "0",
          name: ANNOTATION_PIN_NAME,
          memo: JSON.stringify(mapAnnotations),
          staff: currentUser || "staff",
          updated: new Date().toLocaleString("ja-JP")
        })
      });
    } catch (e) {}
  }

  document.getElementById("saveDrawBtn").addEventListener("click", async () => {
    const saveBtn = document.getElementById("saveDrawBtn");
    saveBtn.textContent = "保存中...";
    await syncAnnotationsToGas();
    saveBtn.textContent = "保存（全員共有）";
    exitDrawMode();
  });

   document.querySelectorAll(".draw-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      const nextTool = tab.dataset.tool;
      if (!isAdminMode && ["eraser", "road", "stamp", "speedzone"].includes(nextTool)) return;

      document.querySelectorAll(".draw-tab").forEach(t => t.classList.remove("active"));
      tab.classList.add("active");
      const prevTool = activeDrawTool;
      activeDrawTool = nextTool;

      activeRoadEditIndex = -1;
      activeSpeedZoneEditIndex = -1;
      selectedAnnotationIndex = -1;

      if (activeDrawTool === "building") {
        activeDrawColor = MAP_BUILDING_FILL_COLOR;
        document.querySelectorAll("#buildingColorRow .color-dot").forEach(d => {
          d.classList.toggle("selected", d.dataset.color === MAP_BUILDING_FILL_COLOR);
        });
      }

      if (activeDrawTool === "road" || activeDrawTool === "building") {
        setSatelliteMode(true);
      } else if (prevTool === "road" || prevTool === "building") {
        setSatelliteMode(wasSatelliteBeforeRoadTool);
      }
      updateDrawToolUI();
      renderAnnotations();
    });
  });
 
  document.querySelectorAll("#roadSpeedChips .speed-chip").forEach(chip => {
    chip.addEventListener("click", () => {
      document.querySelectorAll("#roadSpeedChips .speed-chip").forEach(c => c.classList.remove("selected"));
      chip.classList.add("selected");
      selectedRoadSpeedLimit = parseInt(chip.dataset.speed, 10);
      if (activeRoadEditIndex !== -1 && mapAnnotations[activeRoadEditIndex] && mapAnnotations[activeRoadEditIndex].type === "road") {
        mapAnnotations[activeRoadEditIndex].speedLimit = selectedRoadSpeedLimit;
        saveAnnotationsLocal();
        renderAnnotations();
      }
    });
  });

  document.querySelectorAll("#speedzoneSpeedChips .speed-chip").forEach(chip => {
    chip.addEventListener("click", () => {
      document.querySelectorAll("#speedzoneSpeedChips .speed-chip").forEach(c => c.classList.remove("selected"));
      chip.classList.add("selected");
      selectedSpeedZoneLimit = parseInt(chip.dataset.speed, 10);
      if (activeSpeedZoneEditIndex !== -1 && mapAnnotations[activeSpeedZoneEditIndex] && mapAnnotations[activeSpeedZoneEditIndex].type === "speedzone") {
        mapAnnotations[activeSpeedZoneEditIndex].speedLimit = selectedSpeedZoneLimit;
        saveAnnotationsLocal();
        renderAnnotations();
      }
    });
  });

  document.querySelectorAll("#stampSpeedPicker .speed-chip").forEach(chip => {
    chip.addEventListener("click", () => {
      document.querySelectorAll("#stampSpeedPicker .speed-chip").forEach(c => c.classList.remove("selected"));
      chip.classList.add("selected");
      selectedStampSpeedLimit = parseInt(chip.dataset.speed, 10);
    });
  });

  document.querySelectorAll(".color-dot").forEach(dot => {
    dot.addEventListener("click", () => {
      document.querySelectorAll(".color-dot").forEach(d => d.classList.remove("selected"));
      dot.classList.add("selected");
      activeDrawColor = dot.dataset.color;
      if (isFineAdjustMode && selectedAnnotationIndex !== -1) {
        const target = mapAnnotations[selectedAnnotationIndex];
        if (target && (target.type === "building" || target.type === "sticky")) {
          target.color = activeDrawColor;
          saveAnnotationsLocal();
          renderAnnotations();
        }
      }
    });
  });

  document.querySelectorAll(".stamp-item").forEach(item => {
    item.addEventListener("click", () => {
      document.querySelectorAll(".stamp-item").forEach(i => i.classList.remove("selected"));
      item.classList.add("selected");
      activeStampText = item.dataset.stamp;
      activeStampKind = item.dataset.kind || "note";
      document.getElementById("stampSpeedPicker").style.display = activeStampKind === "speed" ? "flex" : "none";
    });
  });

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

  function syncSlidersToSelectedBuilding() {
    if (selectedAnnotationIndex === -1) return;
    const item = mapAnnotations[selectedAnnotationIndex];
    if (item && (item.type === "building" || item.type === "eraser")) {
      document.getElementById("shapeWidthSlider").value = item.wMeters || 18;
      document.getElementById("shapeHeightSlider").value = item.hMeters || 14;
      document.getElementById("shapeAngleSlider").value = item.angle || 0;
    }
  }

  document.getElementById("penWidthSlider").addEventListener("input", (e) => {
    activePenWidth = parseInt(e.target.value, 10);
    document.getElementById("penWidthLabel").textContent = `${activePenWidth}px`;
  });

  ["shapeWidthSlider", "shapeHeightSlider", "shapeAngleSlider"].forEach(id => {
    document.getElementById(id).addEventListener("input", () => {
      if (selectedAnnotationIndex === -1) {
        for (let i = mapAnnotations.length - 1; i >= 0; i--) {
          if (mapAnnotations[i] && (mapAnnotations[i].type === "building" || mapAnnotations[i].type === "eraser")) {
            selectedAnnotationIndex = i;
            break;
          }
        }
      }
      if (selectedAnnotationIndex === -1) return;
      const target = mapAnnotations[selectedAnnotationIndex];
      if (!target || (target.type !== "building" && target.type !== "eraser")) return;

      target.wMeters = parseInt(document.getElementById("shapeWidthSlider").value, 10);
      target.hMeters = parseInt(document.getElementById("shapeHeightSlider").value, 10);
      target.angle = parseInt(document.getElementById("shapeAngleSlider").value, 10);
      target.coords = buildRotatedRectangleCoords(target.centerLat, target.centerLng, target.wMeters, target.hMeters, target.angle);
      saveAnnotationsLocal();
      renderAnnotations();
    });
  });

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
      if (activeStampKind === "speed") {
        mapAnnotations.push({
          type: "stamp",
          kind: "speed",
          speedLimit: selectedStampSpeedLimit,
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
          lat,
          lng,
          text: `⚠️ ${msg.trim()}`
        });
      } else {
        mapAnnotations.push({
          type: "stamp",
          kind: activeStampKind,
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

   function syncAnnotationsToSavedPins(pushGas = false) {
     saveAnnotationsLocal();
     if (typeof savedPins !== "undefined" && Array.isArray(savedPins)) {
       const annoPin = savedPins.find(p => p && p.name === ANNOTATION_PIN_NAME);
       if (annoPin) {
         annoPin.memo = JSON.stringify(mapAnnotations);
       }
     }
     if (pushGas && typeof syncAnnotationsToGas === "function") {
       syncAnnotationsToGas();
     }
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

   document.getElementById("undoDrawBtn").addEventListener("click", () => {
     if (!isAdminMode) {
       for (let i = mapAnnotations.length - 1; i >= 0; i--) {
         if (["sticky", "building", "marker"].includes(mapAnnotations[i].type)) {
           mapAnnotations.splice(i, 1);
           break;
         }
       }
       selectedAnnotationIndex = -1;
       saveAnnotationsLocal();
       renderAnnotations();
       return;
     }
     if (activeRoadEditIndex !== -1 && mapAnnotations[activeRoadEditIndex] && mapAnnotations[activeRoadEditIndex].coords.length > 1) {
       mapAnnotations[activeRoadEditIndex].coords.pop();
     } else {
       mapAnnotations.pop();
       activeRoadEditIndex = -1;
     }
     selectedAnnotationIndex = mapAnnotations.length - 1;
     saveAnnotationsLocal();
     renderAnnotations();
   });

   document.getElementById("clearDrawBtn").addEventListener("click", async () => {
     if (!isAdminMode) {
       if (!confirm("付箋・建物図形・ペンをすべて消去しますか？（作成した道路・標識は残ります）")) return;
       mapAnnotations = mapAnnotations.filter(item => !["sticky", "building", "marker"].includes(item.type));
       selectedAnnotationIndex = -1;
       renderAnnotations();
       await syncAnnotationsToGas();
       return;
     }
     if (!confirm("地図上の道路・図形・標識・線をすべて消去しますか？（全端末からも消えます）")) return;
     mapAnnotations = [];
     activeRoadEditIndex = -1;
     selectedAnnotationIndex = -1;
     renderAnnotations();
     await syncAnnotationsToGas();
   });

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
   // ==========================================
   // 7. GPS追跡 ＆ 管理者向け現在地・目的地座標送信
   // ==========================================
   function startGpsTracking() {
     if (!navigator.geolocation) return;
     navigator.geolocation.watchPosition(
       (pos) => {
         if (simTimer) return;
         const { latitude, longitude, heading, speed, accuracy } = pos.coords;
         if (accuracy && accuracy > 80 && userPos) return;
         const speedKmh = speed !== null && speed >= 0 ? Math.round(speed * 3.6) : 0;
         handlePositionUpdate(latitude, longitude, heading, speedKmh);
       },
       (err) => console.warn("GPS警告:", err),
       { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 }
     );
   }

   function sendOfflineStatusToGas() {
     if (!currentStaffCode || isAdminMode) return;
     const payload = JSON.stringify({
       action: "save",
       id: `live_loc_${currentStaffCode}`,
       lat: "0",
       lng: "0",
       name: `${LIVE_LOCATION_PREFIX}${currentStaffCode}`,
       memo: JSON.stringify({
         online: false,
         staffName: currentUser || "",
         staffCode: currentStaffCode,
         ts: 0
       }),
       staff: currentUser || "",
       updated: new Date().toLocaleString("ja-JP")
     });
     try {
       if (navigator.sendBeacon) {
         navigator.sendBeacon(GAS_URL, new Blob([payload], { type: "text/plain;charset=UTF-8" }));
       } else {
         fetch(GAS_URL, { method: "POST", body: payload, keepalive: true });
       }
     } catch (e) {}
   }

   window.addEventListener("pagehide", sendOfflineStatusToGas);
   window.addEventListener("beforeunload", sendOfflineStatusToGas);
   document.addEventListener("visibilitychange", () => {
     if (!currentUser || isAdminMode) return;
     if (document.visibilityState === "hidden") {
       sendOfflineStatusToGas();
     } else if (document.visibilityState === "visible" && userPos) {
       pushLiveLocationToGas(userPos.lat, userPos.lng, userPos.speedKmh || 0, true);
     }
   });

   async function pushLiveLocationToGas(lat, lng, speedKmh, forceImmediate = false) {
     if (!currentUser || !currentStaffCode || isAdminMode) return;
     if (document.visibilityState === "hidden") return;
     if (!forceImmediate && Date.now() - lastLocationPushTime < 8000) return;
     lastLocationPushTime = Date.now();
     try {
       await fetch(GAS_URL, {
         method: "POST",
         body: JSON.stringify({
           action: "save",
           id: `live_loc_${currentStaffCode}`,
           lat: String(lat),
           lng: String(lng),
           name: `${LIVE_LOCATION_PREFIX}${currentStaffCode}`,
           memo: JSON.stringify({
             online: true,
             staffName: currentUser,
             staffCode: currentStaffCode,
             speedKmh: speedKmh || 0,
             isNavigating: isNavigating,
             destName: navDestination ? navDestination.name : "",
             destLat: navDestination ? navDestination.lat : null,
             destLng: navDestination ? navDestination.lng : null,
             updatedAt: new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
             ts: Date.now()
           }),
           staff: currentUser,
           updated: new Date().toLocaleString("ja-JP")
         })
       });
     } catch (e) {}
   }

 function calcRemainingDistanceAlongRoute(lat, lng, coords) {
     if (!coords || coords.length < 2) {
       return navDestination ? calcDistanceMeters(lat, lng, navDestination.lat, navDestination.lng) : 0;
     }
     const snap = snapToRoute(lat, lng, coords);
     let rem = snap.distance;
     const [nxLng, nxLat] = coords[Math.min(snap.segIdx + 1, coords.length - 1)];
     rem += calcDistanceMeters(snap.lat, snap.lng, nxLat, nxLng);
     for (let i = snap.segIdx + 1; i < coords.length - 1; i++) {
       const [x1, y1] = coords[i];
       const [x2, y2] = coords[i + 1];
       rem += calcDistanceMeters(y1, x1, y2, x2);
     }
     if (navDestination) {
       const directDist = calcDistanceMeters(lat, lng, navDestination.lat, navDestination.lng);
       return Math.max(rem, directDist);
     }
     return rem;
   }

   function handlePositionUpdate(rawLat, rawLng, rawHeading, speedKmh) {
     let displayLat = rawLat;
     let displayLng = rawLng;
     let displayHeading = (rawHeading !== null && rawHeading !== undefined && !isNaN(rawHeading))
       ? rawHeading
       : (userPos ? userPos.heading : 0) || 0;

     if (isNavigating && routeCoords.length >= 2) {
       const snap = snapToRoute(rawLat, rawLng, routeCoords);
       if (snap.distance <= 26) {
         displayLat = snap.lat;
         displayLng = snap.lng;
         displayHeading = snap.bearing;
         offRouteCount = 0;
       } else {
         offRouteCount++;
         if ((snap.distance > 38 || offRouteCount >= 2) && !isRerouting && Date.now() - lastRerouteTime > 4500) {
           offRouteCount = 0;
           triggerReroute(displayLat, displayLng, displayHeading, speedKmh);
         }
       }
     }

     userPos = { lat: displayLat, lng: displayLng, heading: displayHeading, speedKmh };
     carMarker.setLngLat([displayLng, displayLat]);
     carMarker.setRotation(displayHeading);

     pushLiveLocationToGas(displayLat, displayLng, speedKmh, false);

     if (followUser && map) {
       const cam = getMapCameraForOrientation(isNavigating);
       map.easeTo({
         center: [displayLng, displayLat],
         bearing: isNavigating ? displayHeading : 0,
         pitch: cam.pitch,
         zoom: isNavigating ? cam.zoom : map.getZoom(),
         padding: cam.padding,
         duration: 600
       });
     }

     if (!isNavigating && shouldFetchLocalRoadData(displayLat, displayLng)) {
       fetchRoadDataAroundArea(displayLat - 0.004, displayLng - 0.004, displayLat + 0.004, displayLng + 0.004);
     }

     if (Date.now() - lastPrefCheckTime > 30000) {
       lastPrefCheckTime = Date.now();
       checkPrefectureBoundary(displayLat, displayLng);
     }

     if (Date.now() - lastWeatherCheckTime > 900000) {
       checkLocalWeatherAndWarn(displayLat, displayLng);
     }

     updateSpeedAndLimit(displayLat, displayLng, speedKmh);
     if (isNavigating) updateNavigationProgress(displayLat, displayLng, speedKmh);
   }

   async function checkPrefectureBoundary(lat, lng) {
     try {
       const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=8&addressdetails=1`);
       const data = await res.json();
       const pref = data && data.address && (data.address.province || data.address.state);
       if (pref && pref !== currentPrefecture) {
         const prev = currentPrefecture;
         currentPrefecture = pref;
         if (prev && isNavigating) speakWithChime(`${pref}に入りました。`, false, true);
       }
     } catch (e) {}
   }

   function shouldFetchLocalRoadData(lat, lng) {
     if (Date.now() - lastLocalSpeedFetchTime < 15000) return false;
     if (!lastLocalSpeedFetchPos) return true;
     return calcDistanceMeters(lat, lng, lastLocalSpeedFetchPos.lat, lastLocalSpeedFetchPos.lng) > 250;
   }

   function snapToRoute(lat, lng, coords) {
     let minDist = Infinity, bestLat = lat, bestLng = lng, bestBearing = 0, bestSegIdx = 0;
     for (let i = 0; i < coords.length - 1; i++) {
       const [x1, y1] = coords[i], [x2, y2] = coords[i + 1];
       const dx = x2 - x1, dy = y2 - y1;
       const lenSq = dx * dx + dy * dy;
       let t = lenSq > 0 ? Math.max(0, Math.min(1, ((lng - x1) * dx + (lat - y1) * dy) / lenSq)) : 0;
       const projLng = x1 + t * dx, projLat = y1 + t * dy;
       const dist = calcDistanceMeters(lat, lng, projLat, projLng);
       if (dist < minDist) {
         minDist = dist; bestLat = projLat; bestLng = projLng;
         bestBearing = calcBearing(y1, x1, y2, x2);
         bestSegIdx = i;
       }
     }
     return { distance: minDist, lat: bestLat, lng: bestLng, bearing: bestBearing, segIdx: bestSegIdx };
   }

   // ==========================================
   // 8. ルートプレビュー ＆ ナビ開始（カスタム道路のルート・音声自動統合）
   // ==========================================
   function estimateRealisticSeconds(distanceMeters, stepsCount = 1) {
     const distKm = distanceMeters / 1000;
     let avgKmh = distKm >= 30 ? 42 : distKm >= 10 ? 36 : 30;
     return Math.max(60, Math.round((distKm / avgKmh) * 3600 + Math.max(0, stepsCount - 1) * 18));
   }

   async function openRoutePreview(destLat, destLng, destName) {
     closeSheets();
     if (!userPos) {
       alert("現在地を取得中です。少し待ってから再度お試しください。");
       return;
     }
     navDestination = { lat: destLat, lng: destLng, name: destName || "目的地" };
     isPreviewingRoute = true;
     isNavigating = false;

     document.getElementById("mainBottomDock").style.display = "none";
     document.getElementById("routePreviewBar").style.display = "flex";
     document.getElementById("previewSimBtn").style.display = isAdminMode ? "inline-block" : "none";

     await calculateRoute(userPos.lat, userPos.lng, destLat, destLng);

     if (routeCoords.length >= 2 && map) {
       const bounds = routeCoords.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(routeCoords[0], routeCoords[0]));
       map.fitBounds(bounds, { padding: { top: 60, bottom: 140, left: 40, right: 40 }, duration: 700 });
     }
   }

   function cancelRoutePreview() {
     isPreviewingRoute = false;
     document.getElementById("routePreviewBar").style.display = "none";
     if (!isNavigating && !isDrawMode) document.getElementById("mainBottomDock").style.display = "block";
     if (!isNavigating && map && map.getSource("route")) {
       map.getSource("route").setData({ type: "Feature", geometry: { type: "LineString", coordinates: [] } });
     }
   }

   document.getElementById("cancelPreviewBtn").addEventListener("click", cancelRoutePreview);
   document.getElementById("confirmStartNavBtn").addEventListener("click", () => beginTurnByTurnNavigation(false));
   document.getElementById("previewSimBtn").addEventListener("click", () => beginTurnByTurnNavigation(true));

   function beginTurnByTurnNavigation(withSimulation, customVoiceIntro = "") {
     if (!navDestination || routeCoords.length < 2) return;
     isPreviewingRoute = false;
     isNavigating = true;
     followUser = true;
     offRouteCount = 0;
     spokenFlags = {};
     currentStepIndex = 0;
     lastStraightSpokenTime = Date.now();

     if (userPos) pushLiveLocationToGas(userPos.lat, userPos.lng, userPos.speedKmh || 0, true);

     document.getElementById("routePreviewBar").style.display = "none";
     document.body.classList.add("nav-active");
     document.getElementById("navHudTop").style.display = "flex";
     document.getElementById("navHudBottom").style.display = "flex";

     updateHudStepDisplay();
     if (customVoiceIntro) {
       speakWithChime(customVoiceIntro, true, true);
     } else {
       const viaRoad = getMainViaRoadName(routeSteps);
       const viaPrefix = viaRoad ? `${viaRoad}を通るルートです。` : "";
       speakWithChime(`${viaPrefix}実際の交通規制に従って走行してください。`, true, true);
     }

     if (withSimulation) {
       document.getElementById("activeSimBtn").style.display = "inline-block";
       startSimulation();
     } else {
       document.getElementById("activeSimBtn").style.display = "none";
     }
   }

   function getMainViaRoadName(steps) {
     if (!steps || !steps.length) return "";
     let longest = null;
     for (const s of steps) {
       if (s.name && s.name.trim() && (!longest || s.distance > longest.distance)) longest = s;
     }
     return longest ? longest.name.trim() : "";
   }

   async function triggerReroute(curLat = null, curLng = null, curHeading = null, speedKmh = 0) {
     if (!isNavigating || !navDestination) return;
     const lat = curLat !== null ? curLat : (userPos ? userPos.lat : null);
     const lng = curLng !== null ? curLng : (userPos ? userPos.lng : null);
     if (lat === null || lng === null) return;

     isRerouting = true;
     lastRerouteTime = Date.now();
     speakWithChime("ルートを再探索します。", true, true);
     const headingToUse = (speedKmh >= 4 && curHeading !== null) ? curHeading : null;
     await calculateRoute(lat, lng, navDestination.lat, navDestination.lng, headingToUse);
     isRerouting = false;
   }

   // 目的地近くのカスタム道路を検索し、公道接続点〜目的地までの経路を合成する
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

  async function calculateRoute(startLat, startLng, endLat, endLng, headingDeg = null) {
     try {
       const customConn = findConnectingCustomRoadPath(endLat, endLng);
       const osrmTargetLat = customConn ? customConn.entryLat : endLat;
       const osrmTargetLng = customConn ? customConn.entryLng : endLng;

       const baseUrl = `https://router.project-osrm.org/route/v1/driving/${startLng},${startLat};${osrmTargetLng},${osrmTargetLat}?overview=full&geometries=geojson&steps=true&annotations=true&continue_straight=true`;
       let data = null;

       // 進行方向が分かっている場合はその場でUターンさせず前方進行のルートを優先検索
       if (headingDeg !== null && !isNaN(headingDeg)) {
         try {
           const bearingParam = `&bearings=${Math.round(((headingDeg % 360) + 360) % 360)},55;`;
           const resB = await fetch(baseUrl + bearingParam);
           const jsonB = await resB.json();
           if (jsonB && jsonB.routes && jsonB.routes.length) {
             data = jsonB;
           }
         } catch (e) {}
       }

       if (!data) {
         const res = await fetch(baseUrl);
         data = await res.json();
       }
       if (!data || !data.routes || !data.routes.length) return;

       const route = data.routes[0];
       let mergedCoords = [...route.geometry.coordinates];
       let mergedSteps = [...(route.legs[0].steps || [])];
       let totalDistance = route.distance;

       if (customConn && customConn.customCoords.length >= 2) {
         const arriveStep = mergedSteps.length && mergedSteps[mergedSteps.length - 1].maneuver.type === "arrive"
           ? mergedSteps.pop()
           : null;

         const customSteps = buildCustomRoadSteps(customConn.customCoords);
         mergedSteps.push(...customSteps);

         for (let i = 0; i < customConn.customCoords.length - 1; i++) {
           const [x1, y1] = customConn.customCoords[i];
           const [x2, y2] = customConn.customCoords[i + 1];
           totalDistance += calcDistanceMeters(y1, x1, y2, x2);
         }

         mergedCoords.push(...customConn.customCoords);
         if (arriveStep) {
           arriveStep.maneuver.location = [endLng, endLat];
           mergedSteps.push(arriveStep);
         } else {
           mergedSteps.push({
             name: navDestination ? navDestination.name : "目的地",
             distance: 0,
             maneuver: { type: "arrive", location: [endLng, endLat] }
           });
         }
       }

       routeCoords = mergedCoords;
       routeSteps = mergedSteps;
       currentStepIndex = 0;
       spokenFlags = {};

       if (map && map.getSource("route")) {
         map.getSource("route").setData({
           type: "Feature",
           geometry: { type: "LineString", coordinates: routeCoords }
         });
       }

       const realisticSec = Math.max(route.duration, estimateRealisticSeconds(totalDistance, routeSteps.length));
       const mins = Math.max(1, Math.round(realisticSec / 60));
       const km = (totalDistance / 1000).toFixed(1);
       const arrival = new Date(Date.now() + realisticSec * 1000);
       const hh = String(arrival.getHours()).padStart(2, "0");
       const mm = String(arrival.getMinutes()).padStart(2, "0");

       document.getElementById("previewArrivalText").innerHTML = `${hh}:${mm} <span style="font-size:13px; font-weight:700;">到着予定</span>`;
       document.getElementById("previewDistDurText").textContent = `所要 ${mins}分 ・ ${km} km`;
       updateEtaDisplay(totalDistance, realisticSec);
       updateHudStepDisplay();
       prefetchRouteRoadData(routeCoords);
     } catch (err) {}
   }

   function updateEtaDisplay(remMeters, remSeconds) {
     const mins = Math.max(1, Math.round(remSeconds / 60));
     const km = (remMeters / 1000).toFixed(1);
     const arrival = new Date(Date.now() + remSeconds * 1000);
     document.getElementById("etaClockText").textContent = `${String(arrival.getHours()).padStart(2, "0")}:${String(arrival.getMinutes()).padStart(2, "0")}着`;
     document.getElementById("etaMinsText").textContent = `(${mins}分)`;
     document.getElementById("etaRemDistText").textContent = `あと${km}km`;
   }

   async function prefetchRouteRoadData(coords) {
     if (!coords || coords.length < 2) return;
     let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
     coords.forEach(([lng, lat]) => {
       if (lat < minLat) minLat = lat;
       if (lat > maxLat) maxLat = lat;
       if (lng < minLng) minLng = lng;
       if (lng > maxLng) maxLng = lng;
     });
     const pad = 0.003;
     await fetchRoadDataAroundArea(minLat - pad, minLng - pad, maxLat + pad, maxLng + pad);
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

   // ==========================================
   // 9. ナビ進行・音声案内
   // ==========================================
   function updateNavigationProgress(lat, lng, speedKmh) {
     if (!routeSteps.length) return;

     // すでに通過済みの案内ポイントを後ろに残さないよう自動進行
     while (currentStepIndex < routeSteps.length - 1) {
       const curStep = routeSteps[currentStepIndex];
       const nextStep = routeSteps[currentStepIndex + 1];
       const [cLng, cLat] = curStep.maneuver.location;
       const [nLng, nLat] = nextStep.maneuver.location;
       const dCur = calcDistanceMeters(lat, lng, cLat, cLng);
       const dNext = calcDistanceMeters(lat, lng, nLat, nLng);
       if (dCur < 24 || (dNext < dCur && dCur < 65 && curStep.maneuver.type !== "depart")) {
         currentStepIndex++;
         updateHudStepDisplay();
       } else {
         break;
       }
     }

     const step = routeSteps[currentStepIndex];
     if (!step) return;

     const [maneuverLng, maneuverLat] = step.maneuver.location;
     const distToManeuver = calcDistanceMeters(lat, lng, maneuverLat, maneuverLng);

     if (distToManeuver >= 1000) {
       document.getElementById("navStepDistNum").textContent = (distToManeuver / 1000).toFixed(1);
       document.getElementById("navStepDistUnit").textContent = "km";
     } else {
       document.getElementById("navStepDistNum").textContent = Math.round(distToManeuver);
       document.getElementById("navStepDistUnit").textContent = "m";
     }

     // ルート外走行中でも現在地から目的地までの残距離・到着予定時刻をリアルタイムに減算更新
     const remainingMeters = calcRemainingDistanceAlongRoute(lat, lng, routeCoords);
     const remainingSteps = Math.max(1, routeSteps.length - currentStepIndex);
     updateEtaDisplay(remainingMeters, estimateRealisticSeconds(remainingMeters, remainingSteps));

     if (step.maneuver.type === "arrive" && distToManeuver < 35 && !spokenFlags["arrive"]) {
       spokenFlags["arrive"] = true;
       updateEtaDisplay(0, 0);
       const destTitle = (navDestination && navDestination.name) || "";
       speakWithChime(destTitle.includes("自宅") ? "お疲れさまでした。" : "目的地周辺です。ルート案内を終了します。", true, true);
       setTimeout(() => stopNavigation(), 4500);
       return;
     }

     if (step.maneuver.type !== "depart" && step.maneuver.type !== "arrive") {
       const dirWord = getTurnDirectionWord(step);
       const crossName = step.name && step.name.trim() ? `${step.name.trim()}を` : "";
       const laneMsg = buildJapaneseLaneGuidance(step);

       const keyFar = `step_${currentStepIndex}_far`;
       if (distToManeuver <= 720 && distToManeuver > 220 && !spokenFlags[keyFar]) {
         spokenFlags[keyFar] = true;
         const roundedDist = distToManeuver >= 550 ? "700m" : `${Math.round(distToManeuver / 50) * 50}m`;
         speakWithChime(`およそ${roundedDist}先、${crossName}${dirWord}です。${laneMsg}`, false, true);
       }

       const keyNear = `step_${currentStepIndex}_near`;
       if (distToManeuver <= 115 && distToManeuver > 20 && !spokenFlags[keyNear]) {
         spokenFlags[keyNear] = true;
         const signalCountAhead = countSignalsBetween(lat, lng, maneuverLat, maneuverLng);
         if (signalCountAhead >= 2 && signalCountAhead <= 4) {
           speakWithChime(`${signalCountAhead}つ目の信号を、${dirWord}です。`, true, true);
         } else {
           speakWithChime(`まもなく、${dirWord}です。`, true, true);
         }
       }
     } else if (distToManeuver > 1200 && Date.now() - lastStraightSpokenTime > 90000) {
       lastStraightSpokenTime = Date.now();
       speakWithChime("このまま道なりです。", false, true);
     }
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

   function updateHudStepDisplay() {
     const step = routeSteps[currentStepIndex];
     if (!step) return;
     const mod = step.maneuver.modifier || "";
     let arrow = step.maneuver.type === "arrive" ? "🏁" : mod.includes("left") ? "↰" : mod.includes("right") ? "↱" : "⬆";
     document.getElementById("navArrowIcon").textContent = arrow;
     document.getElementById("navStreetName").textContent = step.name || navDestination.name || "直進";

     const subStrip = document.getElementById("navSubStrip");
     const laneBar = document.getElementById("navLaneBar");
     const pill = document.getElementById("navThenPill");
     let hasSubContent = false;

     const next = routeSteps[currentStepIndex + 1];
     if (next && next.distance < 220 && next.maneuver.type !== "arrive") {
       const nMod = next.maneuver.modifier || "";
       pill.textContent = nMod.includes("left") ? "その先 ↰ 左方向" : "その先 ↱ 右方向";
       pill.style.display = "block";
       hasSubContent = true;
     } else { pill.style.display = "none"; }

     if (step.intersections && step.intersections[0] && step.intersections[0].lanes) {
       const lanes = step.intersections[0].lanes;
       laneBar.innerHTML = lanes.map(l => {
         const ind = (l.indications || [])[0] || "straight";
         const sym = ind.includes("left") ? "↰" : ind.includes("right") ? "↱" : "⬆";
         return `<span class="lane-arrow ${l.valid ? "active" : ""}">${sym}</span>`;
       }).join("");
       laneBar.style.display = "flex";
       hasSubContent = true;
     } else if (mod.includes("left") || mod.includes("right")) {
       laneBar.innerHTML = mod.includes("left")
         ? `<span class="lane-arrow active">↰</span><span class="lane-arrow">⬆</span><span class="lane-arrow">⬆</span>`
         : `<span class="lane-arrow">⬆</span><span class="lane-arrow">⬆</span><span class="lane-arrow active">↱</span>`;
       laneBar.style.display = "flex";
       hasSubContent = true;
     } else { laneBar.style.display = "none"; }

     subStrip.style.display = hasSubContent ? "flex" : "none";
   }

   function stopNavigation() {
     stopSimulation();
     isNavigating = false;
     isPreviewingRoute = false;
     navDestination = null;
     routeCoords = [];
     routeSteps = [];
     if (userPos) pushLiveLocationToGas(userPos.lat, userPos.lng, userPos.speedKmh || 0, true);
     document.body.classList.remove("nav-active");
     document.getElementById("mainBottomDock").style.display = "block";
     document.getElementById("routePreviewBar").style.display = "none";
     document.getElementById("navHudTop").style.display = "none";
     document.getElementById("navHudBottom").style.display = "none";
     if (map && map.getSource("route")) {
       map.getSource("route").setData({ type: "Feature", geometry: { type: "LineString", coordinates: [] } });
     }
   }

   // ==========================================
   // 9.5 カーナビ風 中央警告ポップアップ ＆ 天気スリップ注意
   // ==========================================
   let centerWarningTimer = null;
   let isOverspeedModalActive = false;
   let overspeedDismissedUntil = 0;
   let lastWeatherCheckTime = 0;
   let lastWeatherWarnKey = "";
   let lastWeatherWarnTime = 0;

   function showCenterWarning(title, options = {}) {
     const {
       subText = "",
       autoCloseMs = 5000,
       persistent = false,
       speakText = ""
     } = options;

     // 速度超過の継続警告が出ている間は、通常の5秒警告で上書きしない
     if (!persistent && isOverspeedModalActive) return;

     const modal = document.getElementById("centerWarningModal");
     const titleEl = document.getElementById("centerWarningTitle");
     const subEl = document.getElementById("centerWarningSub");
     if (!modal || !titleEl) return;

     if (centerWarningTimer) {
       clearTimeout(centerWarningTimer);
       centerWarningTimer = null;
     }

     titleEl.textContent = title;
     if (subText) {
       subEl.textContent = subText;
       subEl.style.display = "block";
     } else {
       subEl.style.display = "none";
     }

     isOverspeedModalActive = Boolean(persistent);
     modal.style.display = "flex";

     if (speakText) {
       speakWithChime(speakText, true, true);
     }

     if (!persistent && autoCloseMs > 0) {
       centerWarningTimer = setTimeout(() => {
         hideCenterWarning();
       }, autoCloseMs);
     }
   }

   function hideCenterWarning() {
     if (centerWarningTimer) {
       clearTimeout(centerWarningTimer);
       centerWarningTimer = null;
     }
     isOverspeedModalActive = false;
     const modal = document.getElementById("centerWarningModal");
     if (modal) modal.style.display = "none";
   }

   document.getElementById("centerWarningCloseBtn").addEventListener("click", () => {
     // 速度超過中に手動で「閉じる」を押した場合は10秒間だけ一時非表示（超過が続いていれば再表示）
     if (isOverspeedModalActive) {
       overspeedDismissedUntil = Date.now() + 10000;
     }
     hideCenterWarning();
   });

   // 現在地の天気を取得してスリップ・悪天候注意を案内（Open-Meteo API / 無料・キー不要）
   async function checkLocalWeatherAndWarn(lat, lng) {
     lastWeatherCheckTime = Date.now();
     try {
       const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,precipitation,snowfall,weather_code&timezone=Asia%2FTokyo`;
       const res = await fetch(url);
       if (!res.ok) return;
       const data = await res.json();
       const cur = data && data.current;
       if (!cur) return;

       const temp = typeof cur.temperature_2m === "number" ? cur.temperature_2m : null;
       const snowfall = cur.snowfall || 0;
       const precip = cur.precipitation || 0;
       const code = cur.weather_code || 0;

       const icyCodes = [56, 57, 66, 67, 71, 73, 75, 77, 85, 86];
       const severeWeatherCodes = [45, 48, 65, 82, 95, 96, 99];

       let warnKey = "";
       let title = "";
       let sub = "";
       let voice = "";

       if (snowfall > 0 || icyCodes.includes(code) || (temp !== null && temp <= 2.0)) {
         warnKey = "slip_ice";
         const tempLabel = temp !== null ? `現在気温 ${temp.toFixed(1)}℃` : "低温・降雪検知";
         title = "路面凍結・スリップ注意";
         sub = `${tempLabel} ／ 急発進・急ブレーキ厳禁`;
         voice = temp !== null
           ? `現在の気温は${Math.round(temp)}度です。路面凍結やスリップに注意して走行してください。`
           : "周辺は降雪または低温です。路面凍結やスリップに注意して走行してください。";
       } else if (severeWeatherCodes.includes(code) || precip >= 5.0) {
         warnKey = "heavy_weather";
         title = "悪天候・スリップ注意";
         sub = "雨・霧による視界不良とハイドロプレーニングに注意";
         voice = "周辺は悪天候です。視界不良やスリップに注意して走行してください。";
       }

       if (warnKey && (warnKey !== lastWeatherWarnKey || Date.now() - lastWeatherWarnTime > 1800000)) {
         lastWeatherWarnKey = warnKey;
         lastWeatherWarnTime = Date.now();
         showCenterWarning(title, {
           subText: sub,
           autoCloseMs: 5000,
           speakText: voice
         });
       }
     } catch (e) {}
   }

   // ==========================================
   // 10. 速度計・任意登録標識（止まれ・横断歩道・速度制限・注意喚起）判定
   // ==========================================
   function renderSpeedWidgetSign() {
     const signEl = document.getElementById("speedLimitSign");
     signEl.classList.remove("sign-stop", "sign-crosswalk", "sign-rail");
     if (activeHazardSign === "stop") {
       signEl.classList.add("sign-stop");
       signEl.textContent = "止まれ";
     } else if (activeHazardSign === "crosswalk") {
       signEl.classList.add("sign-crosswalk");
       signEl.textContent = "🚸";
     } else if (activeHazardSign === "rail") {
       signEl.classList.add("sign-rail");
       signEl.textContent = "🚂";
     } else {
       signEl.textContent = currentSpeedLimit;
     }
   }

   function updateSpeedAndLimit(lat, lng, speedKmh) {
     document.getElementById("speedValue").textContent = speedKmh;
     let nearHazard = null;
     let customSpeedOverride = null;

     // 1) 任意登録された標識・注意喚起（止まれ・横断歩道・速度設定・自由注意）をチェック
     mapAnnotations.forEach((item, idx) => {
       if (item.type === "stamp") {
         const d = calcDistanceMeters(lat, lng, item.lat, item.lng);
         if (item.kind === "stop" && d <= 65) {
           nearHazard = "stop";
           if (!spokenFlags[`custom_stop_${idx}`]) {
             spokenFlags[`custom_stop_${idx}`] = true;
             showCenterWarning("一時停止があります", {
               subText: "停止線の手前で確実に一時停止してください",
               autoCloseMs: 5000,
               speakText: "この先、一時停止があります。"
             });
           }
         } else if (item.kind === "crosswalk" && d <= 65) {
           if (!nearHazard) nearHazard = "crosswalk";
           if (!spokenFlags[`custom_cw_${idx}`]) {
             spokenFlags[`custom_cw_${idx}`] = true;
             showCenterWarning("横断歩道があります", {
               subText: "歩行者の横断に注意してください",
               autoCloseMs: 5000,
               speakText: "この先、横断歩道があります。歩行者に注意してください。"
             });
           }
         } else if (item.kind === "caution" && d <= 75) {
           if (!spokenFlags[`custom_caution_${idx}`]) {
             spokenFlags[`custom_caution_${idx}`] = true;
             const cText = item.cautionText || "前方に注意してください";
             showCenterWarning(cText, {
               subText: "登録された注意ポイントです",
               autoCloseMs: 5000,
               speakText: `注意ポイントです。${cText}`
             });
           }
         } else if (item.kind === "speed" && d <= 90) {
           customSpeedOverride = item.speedLimit || 30;
         }
       } else if ((item.type === "road" || item.type === "speedzone") && Array.isArray(item.coords) && item.coords.length >= 2) {
         const snap = snapToRoute(lat, lng, item.coords);
         if (snap.distance <= 25) {
           customSpeedOverride = item.speedLimit || 30;
         }
       }
     });

     // 2) 標準OSMデータの踏切・一時停止も併用チェック
     if (!nearHazard) {
       for (let i = 0; i < routeLevelCrossings.length; i++) {
         if (calcDistanceMeters(lat, lng, routeLevelCrossings[i].lat, routeLevelCrossings[i].lng) <= 90) {
           nearHazard = "rail";
           if (!spokenFlags[`rail_${i}`] && isNavigating) {
             spokenFlags[`rail_${i}`] = true;
             showCenterWarning("踏切があります", {
               subText: "踏切手前で一時停止・安全確認を行ってください",
               autoCloseMs: 5000,
               speakText: "この先、踏切があります。"
             });
           }
           break;
         }
       }
     }
     if (!nearHazard) {
       for (let i = 0; i < routeStopSigns.length; i++) {
         if (calcDistanceMeters(lat, lng, routeStopSigns[i].lat, routeStopSigns[i].lng) <= 60) {
           nearHazard = "stop";
           if (!spokenFlags[`stop_${i}`] && isNavigating) {
             spokenFlags[`stop_${i}`] = true;
             showCenterWarning("一時停止があります", {
               subText: "停止線の手前で確実に一時停止してください",
               autoCloseMs: 5000,
               speakText: "この先、一時停止があります。"
             });
           }
           break;
         }
       }
     }

     if (nearHazard !== activeHazardSign) {
       activeHazardSign = nearHazard;
       renderSpeedWidgetSign();
     }

     // 3) 制限速度の更新（任意登録の速度設定を最優先 → なければ住宅街30km/hルール適用済み道路データ）
     if (customSpeedOverride !== null) {
       if (customSpeedOverride !== currentSpeedLimit) {
         const prevLimit = currentSpeedLimit;
         currentSpeedLimit = customSpeedOverride;
         if (!activeHazardSign) renderSpeedWidgetSign();
         speakWithChime(`社内速度設定により、制限速度が${prevLimit}から${currentSpeedLimit}に変わりました。`, false, true);
       }
     } else if (roadSpeedWays.length > 0) {
       let bestDist = 35, matchedWay = null;
       for (const way of roadSpeedWays) {
         const snap = snapToRoute(lat, lng, way.coords);
         if (snap.distance < bestDist) { bestDist = snap.distance; matchedWay = way; }
       }
       if (matchedWay && matchedWay.maxspeed !== currentSpeedLimit) {
         const prevLimit = currentSpeedLimit;
         currentSpeedLimit = matchedWay.maxspeed;
         if (!activeHazardSign) renderSpeedWidgetSign();
         speakWithChime(matchedWay.isZone30 ? "住宅街エリア、30キロ制限です。" : `制限速度が${prevLimit}から${currentSpeedLimit}に変わりました。`, false, true);
       }
     }

     // 4) 速度超過アラート（制限速度内に戻るまで中央に表示し続ける）
     const widget = document.getElementById("speedWidget");
     if (speedKmh > currentSpeedLimit) {
       widget.classList.add("overspeed");
       if (Date.now() >= overspeedDismissedUntil) {
         const shouldSpeak = Date.now() - lastOverspeedSpoken > 9000;
         if (shouldSpeak) lastOverspeedSpoken = Date.now();

         if (!isOverspeedModalActive || shouldSpeak) {
           showCenterWarning("速度超過しています", {
             subText: `制限速度 ${currentSpeedLimit} km/h（現在 ${speedKmh} km/h）`,
             persistent: true,
             speakText: shouldSpeak ? `速度超過です。${currentSpeedLimit}キロ制限です。` : ""
           });
         } else {
           const subEl = document.getElementById("centerWarningSub");
           if (subEl) subEl.textContent = `制限速度 ${currentSpeedLimit} km/h（現在 ${speedKmh} km/h）`;
         }
       }
     } else {
       widget.classList.remove("overspeed");
       overspeedDismissedUntil = 0;
       if (isOverspeedModalActive) {
         hideCenterWarning();
       }
     }
   }

   document.getElementById("speedLimitSign").addEventListener("click", () => {
     if (!isAdminMode) return;
     activeHazardSign = null;
     const prevLimit = currentSpeedLimit;
     currentSpeedLimit = LIMIT_CYCLE[(LIMIT_CYCLE.indexOf(currentSpeedLimit) + 1) % LIMIT_CYCLE.length];
     renderSpeedWidgetSign();
     speakWithChime(`制限速度が${prevLimit}から${currentSpeedLimit}に変わりました。`, false, true);
   });

   // ==========================================
   // 11. 管理者（1001）デモ走行
   // ==========================================
   document.getElementById("activeSimBtn").addEventListener("click", () => stopSimulation());

   function startSimulation() {
     simProgressIdx = 0;
     simTimer = setInterval(() => {
       if (simProgressIdx >= routeCoords.length) { stopSimulation(); return; }
       const [lng, lat] = routeCoords[simProgressIdx];
       const nextIdx = Math.min(simProgressIdx + 1, routeCoords.length - 1);
       const [nLng, nLat] = routeCoords[nextIdx];
       handlePositionUpdate(lat, lng, calcBearing(lat, lng, nLat, nLng), currentSpeedLimit);
       simProgressIdx++;
     }, 700);
   }

   function stopSimulation() {
     if (simTimer) { clearInterval(simTimer); simTimer = null; }
     document.getElementById("activeSimBtn").style.display = "none";
   }

   // ==========================================
   // 12. データ読込（ピン・検索辞書・共有道路＆標識・スタッフ現在地＆ルート監視・通知）
   // ==========================================
   async function fetchPins(isBackgroundSync = false) {
  if (window._rmGasPosting && isBackgroundSync) return;
  if (window._rmLastGasPostAt && isBackgroundSync && Date.now() - window._rmLastGasPostAt < 3500) return;
  try {
    const res = await fetch(`${GAS_URL}?_t=${Date.now()}`, { cache: "no-store" });
    const fetched = await res.json();
    const rawArray = Array.isArray(fetched)
      ? fetched
      : (fetched && Array.isArray(fetched.pins) ? fetched.pins : (fetched && Array.isArray(fetched.data) ? fetched.data : []));
    const rawList = rawArray;

       // 1) 共有カスタム道路・標識・お絵描き図形
       const annoRows = rawList.filter(p => p.name === ANNOTATION_PIN_NAME);
       const sharedAnnoRow = annoRows.length > 0 ? annoRows[annoRows.length - 1] : null;
       if (sharedAnnoRow && sharedAnnoRow.memo) {
         try {
           const parsed = JSON.parse(sharedAnnoRow.memo);
           if (Array.isArray(parsed)) {
             mapAnnotations = parsed;
             convertLegacyBlueBuildings();
             saveAnnotationsLocal();
             renderAnnotations();
           }
         } catch (e) {}
       }

       // 1.5) 共有住宅地図・番地スタンプの同期
       const stampRows = rawList.filter(p => p.name === JUTAKU_STAMP_PIN_NAME || p.id === "shared_jutaku_stamps_v1");
       const sharedStampRow = stampRows.length > 0 ? stampRows[stampRows.length - 1] : null;
       if (sharedStampRow && sharedStampRow.memo) {
         try {
           const parsedStamps = JSON.parse(sharedStampRow.memo);
           if (Array.isArray(parsedStamps) && typeof window.rmApplySharedJutakuStamps === "function") {
             window.rmApplySharedJutakuStamps(parsedStamps);
           }
         } catch (e) {}
       } else if (typeof window.rmPushLocalJutakuStamps === "function") {
         window.rmPushLocalJutakuStamps();
       }

       // 2) リスト外完了通知の受信チェック（管理者側）
       const currentAdhocIds = new Set();
       rawList.forEach(p => {
         if (p.name && p.name.startsWith(ADHOC_COMPLETE_PREFIX)) {
           const aid = String(p.id);
           currentAdhocIds.add(aid);
           if (isAdminMode && knownAdhocCompleteIds !== null && !knownAdhocCompleteIds.has(aid)) {
             try {
               const info = JSON.parse(p.memo || "{}");
               if (info.staffName !== currentUser && (Date.now() - (info.ts || 0) < 300000)) {
                 const who = info.staffName || p.staff || "スタッフ";
                 const where = info.place || "リスト外の配達先";
                 const notePart = info.note ? `（${info.note}）` : "";
                 showLiveToast(
                   `✅ 【リスト外】${who}さんが「${where}」${notePart}の配達を完了しました`,
                   false,
                   `${who}さんがリスト外の配達先、${where}の配達を完了しました`
                 );
               }
             } catch (e) {}
           }
         }
       });
       knownAdhocCompleteIds = currentAdhocIds;

       // 3) 管理者からの行き先変更（転送）または現在地補正指令の受信チェック
       if (!isAdminMode && currentStaffCode) {
         const myCmdRows = rawList.filter(p => p.name === `${DISPATCH_CMD_PREFIX}${currentStaffCode}`);
         const latestCmdRow = myCmdRows.length > 0 ? myCmdRows[myCmdRows.length - 1] : null;
         if (latestCmdRow && latestCmdRow.memo) {
           try {
             const cmd = JSON.parse(latestCmdRow.memo);
             if (cmd.cmdId && cmd.cmdId !== lastAppliedDispatchId && (Date.now() - (cmd.ts || 0) < 300000)) {
               lastAppliedDispatchId = cmd.cmdId;
               localStorage.setItem("routeMemoLastDispatchId", cmd.cmdId);
               await applyIncomingDispatchCommand(cmd);
             }
           } catch (e) {}
         }
       }

       // 4) スタッフ現在地・向かっている目的地データ（ログイン中・45秒以内の更新のみ表示）
       const liveMap = new Map();
       rawList.forEach(p => {
         if (p.name && p.name.startsWith(LIVE_LOCATION_PREFIX)) {
           liveMap.set(p.name, p);
         }
       });
       liveStaffLocations = [];
       liveMap.forEach((row) => {
         try {
           const info = JSON.parse(row.memo || "{}");
           const lat = parseFloat(row.lat);
           const lng = parseFloat(row.lng);
           const isOnline = info.online !== false && info.ts && (Date.now() - Number(info.ts) <= 45000);
           if (isOnline && !isNaN(lat) && !isNaN(lng) && (lat !== 0 || lng !== 0) && info.staffCode !== currentStaffCode) {
             liveStaffLocations.push({
               lat,
               lng,
               staffName: info.staffName || row.staff || "スタッフ",
               staffCode: info.staffCode || "",
               speedKmh: info.speedKmh || 0,
               isNavigating: Boolean(info.isNavigating),
               destName: info.destName || "",
               destLat: info.destLat || null,
               destLng: info.destLng || null,
               updatedAt: info.updatedAt || row.updated || ""
             });
           }
         } catch (e) {}
       });
       renderLiveStaffMarkers();
       if (isAdminMode && document.getElementById("staffLiveSheet").style.display === "block") {
         renderStaffLiveListContent();
       }
       if (isAdminMode && watchedStaffCode) {
         const stillOnline = liveStaffLocations.some(s => s.staffCode === watchedStaffCode);
         if (!stillOnline) {
           stopAdminStaffWatch();
           showLiveToast("ℹ️ 監視中のスタッフがアプリを閉じたため監視を終了しました");
         } else {
           updateAdminWatchedStaffView();
         }
       }

      // 5) 配達ピン ＆ 検索辞書
       const allDataRows = rawList.filter(p =>
         p.name !== ANNOTATION_PIN_NAME &&
         p.name !== JUTAKU_STAMP_PIN_NAME &&
         !(p.name && p.name.startsWith(LIVE_LOCATION_PREFIX)) &&
         !(p.name && p.name.startsWith(DISPATCH_CMD_PREFIX)) &&
         !(p.name && p.name.startsWith(ADHOC_COMPLETE_PREFIX))
       );
       searchDictPins = [];
       savedPins = [];
       const currentCompletedIds = new Set();
       const currentActiveIds = new Set();
       let newlyArrivedOrders = [];

       allDataRows.forEach(p => {
         const meta = parsePinExtra(p.memo);
         if (meta.isSearchDict) {
           searchDictPins.push(p);
         } else {
           savedPins.push(p);
           const pid = String(p.id);
           currentActiveIds.add(pid);

           if (knownActivePinIds !== null && !knownActivePinIds.has(pid) && !meta.completed) {
             if (p.staff !== currentUser) {
               newlyArrivedOrders.push({ pin: p, meta });
             }
           }

           if (meta.completed) {
             currentCompletedIds.add(pid);
             if (isAdminMode && knownCompletedPinIds !== null && !knownCompletedPinIds.has(pid)) {
               const who = meta.completedBy || "スタッフ";
               const where = p.name || meta.address || "配達先";
               showLiveToast(`✅ ${who}さんが「${where}」の配達を完了しました`, false, `${who}さんが${where}の配達を完了しました`);
             }
           }
         }
       });

       if (newlyArrivedOrders.length > 0) {
         const latest = newlyArrivedOrders[newlyArrivedOrders.length - 1];
         const where = latest.pin.name || latest.meta.address || "新規配達先";
         const whoTag = latest.meta.assignee ? `【担当: ${latest.meta.assignee}】` : "【担当: 全員】";
         showLiveToast(
           `📦 新しい配達依頼が入りました ${whoTag} ${where}`,
           true,
           `新しい配達依頼が入りました。${latest.meta.assignee ? latest.meta.assignee + "さん担当、" : ""}${where}です。`
         );
       }

       knownActivePinIds = currentActiveIds;
       knownCompletedPinIds = currentCompletedIds;
       document.getElementById("pinCount").textContent = savedPins.length;
       renderPinsOnMap();
     } catch (e) {
       if (!isBackgroundSync) console.error("データ取得失敗:", e);
     }
   }

   // ==========================================
   // リスト外の配達完了通知送信処理
   // ==========================================
   async function sendAdhocCompletionNotification(placeName, noteText, lat, lng, alsoSavePin) {
     const posLat = lat || (userPos ? userPos.lat : (map ? map.getCenter().lat : 42.902));
     const posLng = lng || (userPos ? userPos.lng : (map ? map.getCenter().lng : 140.758));
     const resolvedPlace = (placeName || "").trim() ||
       (navDestination && navDestination.name) ||
       lastSearchedAddress ||
       `リスト外の配達先 (${Number(posLat).toFixed(4)}, ${Number(posLng).toFixed(4)})`;

     closeSheets();
     clearTargetFlag();

     const adhocId = `adhoc_${Date.now()}`;
     await fetch(GAS_URL, {
       method: "POST",
       body: JSON.stringify({
         action: "save",
         id: adhocId,
         lat: String(posLat),
         lng: String(posLng),
         name: `${ADHOC_COMPLETE_PREFIX}${adhocId}`,
         memo: JSON.stringify({
           staffName: currentUser || "スタッフ",
           staffCode: currentStaffCode || "",
           place: resolvedPlace,
           note: (noteText || "").trim(),
           ts: Date.now()
         }),
         staff: currentUser || "スタッフ",
         updated: new Date().toLocaleString("ja-JP")
       })
     });

      if (alsoSavePin) {
       const normPlace = resolvedPlace.replace(/\s+/g, "").trim();
       const existingCompleted = savedPins.find(p => {
         const m = parsePinExtra(p.memo);
         return m.completed && String(p.name || "").replace(/\s+/g, "").trim() === normPlace;
       });
       const saveId = existingCompleted ? existingCompleted.id : String(Date.now());

       const extraObj = {
         address: resolvedPlace,
         completed: true,
         completedBy: currentUser || "スタッフ",
         completedAt: new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })
       };
       await fetch(GAS_URL, {
         method: "POST",
         body: JSON.stringify({
           action: "save",
           id: saveId,
           lat: String(posLat),
           lng: String(posLng),
           name: resolvedPlace,
           memo: `${(noteText || "").trim()}||JSON:${JSON.stringify(extraObj)}`,
           staff: currentUser || "スタッフ",
           updated: new Date().toLocaleString("ja-JP")
         })
       });
       await fetchPins();
     }

     showLiveToast(`✅ 「${resolvedPlace}」の配達完了を管理者へ送信しました`, false, "配達完了を管理者へ送信しました。");
   }

   document.getElementById("unlistedCompleteBtn").addEventListener("click", () => {
     closeSheets();
     const flagPos = selectedFlagMarker ? selectedFlagMarker.getLngLat() : null;
     document.getElementById("unlistedPlaceInput").value =
       (navDestination && navDestination.name) || lastSearchedAddress || "";
     document.getElementById("unlistedNoteInput").value = "";
     document.getElementById("unlistedCompleteSheet").dataset.lat = flagPos ? flagPos.lat : "";
     document.getElementById("unlistedCompleteSheet").dataset.lng = flagPos ? flagPos.lng : "";
     document.getElementById("unlistedCompleteSheet").style.display = "block";
   });

   document.getElementById("sendUnlistedNotifyOnlyBtn").addEventListener("click", () => {
     const sheet = document.getElementById("unlistedCompleteSheet");
     sendAdhocCompletionNotification(
       document.getElementById("unlistedPlaceInput").value,
       document.getElementById("unlistedNoteInput").value,
       sheet.dataset.lat ? parseFloat(sheet.dataset.lat) : null,
       sheet.dataset.lng ? parseFloat(sheet.dataset.lng) : null,
       false
     );
   });

   document.getElementById("sendUnlistedSaveAndNotifyBtn").addEventListener("click", () => {
     const sheet = document.getElementById("unlistedCompleteSheet");
     sendAdhocCompletionNotification(
       document.getElementById("unlistedPlaceInput").value,
       document.getElementById("unlistedNoteInput").value,
       sheet.dataset.lat ? parseFloat(sheet.dataset.lat) : null,
       sheet.dataset.lng ? parseFloat(sheet.dataset.lng) : null,
       true
     );
   });

   document.getElementById("completeFromPinSheetBtn").addEventListener("click", () => {
     const lat = parseFloat(document.getElementById("editPinLat").value);
     const lng = parseFloat(document.getElementById("editPinLng").value);
     const place = document.getElementById("pinNameInput").value.trim() ||
       document.getElementById("pinAddressInput").value.trim();
     const note = document.getElementById("pinMemoInput").value.trim();
     sendAdhocCompletionNotification(place, note, lat, lng, false);
   });

   async function applyIncomingDispatchCommand(cmd) {
     if (cmd.cmdType === "override_staff_pos") {
       const newLat = parseFloat(cmd.staffLat);
       const newLng = parseFloat(cmd.staffLng);
       if (isNaN(newLat) || isNaN(newLng)) return;
       handlePositionUpdate(newLat, newLng, userPos ? userPos.heading : 0, 0);
       pushLiveLocationToGas(newLat, newLng, 0, true);
       showLiveToast("📍 管理者により現在地ピンが修正されました", true, "管理者により現在地ピンが修正されました。");
       if (isNavigating && navDestination) {
         await calculateRoute(newLat, newLng, navDestination.lat, navDestination.lng);
       }
       return;
     }

     const destLat = parseFloat(cmd.destLat);
     const destLng = parseFloat(cmd.destLng);
     const destName = cmd.destName || "管理者指定の目的地";
     if (isNaN(destLat) || isNaN(destLng)) return;

     showLiveToast(
       `📡 管理者から新しい行き先が転送されました：「${destName}」`,
       true,
       `管理者から新しい行き先が転送されました。${destName}へルートを変更します。`
     );

     if (userPos) {
       navDestination = { lat: destLat, lng: destLng, name: destName };
       await calculateRoute(userPos.lat, userPos.lng, destLat, destLng);
       if (isNavigating) {
         beginTurnByTurnNavigation(Boolean(simTimer), `新しい行き先、${destName}へルートを切り替えました。`);
       } else {
         openRoutePreview(destLat, destLng, destName);
       }
     } else {
       map.flyTo({ center: [destLng, destLat], zoom: 17 });
       setTargetFlag(destLat, destLng, destName);
     }
   }

   // ==========================================
   // 管理者画面：スタッフ現在地・ルート表示 ＆ 3ボタン操作
   // ==========================================
   function renderLiveStaffMarkers() {
     liveStaffMarkers.forEach(m => m.remove());
     liveStaffMarkers = [];
     document.getElementById("liveStaffCount").textContent = liveStaffLocations.length;
     if (!isAdminMode || !map) return;

     liveStaffLocations.forEach(st => {
       const el = document.createElement("div");
       el.className = "staff-live-marker" + (st.staffCode === watchedStaffCode ? " selected" : "");
       el.textContent = `🚚 ${st.staffName}${st.destName ? ` → ${st.destName}` : ""}`;
       el.addEventListener("click", (e) => {
         e.stopPropagation();
         startAdminStaffWatch(st.staffCode);
       });
       const marker = new maplibregl.Marker({ element: el, draggable: true })
         .setLngLat([st.lng, st.lat])
         .addTo(map);

       marker.on("dragend", () => {
         const p = marker.getLngLat();
         sendStaffLocationOverride(st.staffCode, p.lat, p.lng);
       });

       liveStaffMarkers.push(marker);
     });
   }

   document.getElementById("adminStaffTrackerBtn").addEventListener("click", openStaffLiveSheet);

   function renderStaffLiveListContent() {
     const container = document.getElementById("staffLiveListContainer");
     container.innerHTML = "";
     if (!liveStaffLocations.length) {
       container.innerHTML = `<div style="padding:16px; color:#64748b; text-align:center; font-weight:700;">現在ログイン中の配達スタッフはいません</div>`;
     } else {
       liveStaffLocations.forEach(st => {
         const div = document.createElement("div");
         div.style.cssText = "padding:12px; border-bottom:1px solid #e2e8f0; display:flex; justify-content:space-between; align-items:center; gap:10px;";
         div.innerHTML = `
          <div style="flex:1;">
            <div style="font-weight:900; font-size:15px;">🚚 ${escapeHtml(st.staffName)}（${escapeHtml(st.speedKmh)} km/h）</div>
            <div style="font-size:12px; color:#0284c7; font-weight:800;">${st.destName ? `📍 向かう先: ${escapeHtml(st.destName)}` : "待機中（目的地未設定）"}</div>
            <div style="font-size:11px; color:#64748b;">最終更新: ${escapeHtml(st.updatedAt)}</div>
          </div>
          <button class="solid-teal-btn" style="padding:8px 12px; font-size:12px;">ルート監視・変更</button>
        `;
         div.querySelector("button").onclick = () => {
           closeSheets();
           startAdminStaffWatch(st.staffCode);
         };
         container.appendChild(div);
       });
     }
   }

   function openStaffLiveSheet() {
     closeSheets();
     renderStaffLiveListContent();
     document.getElementById("staffLiveSheet").style.display = "block";
   }

   function resetAdminPickButtonsUI() {
     adminPickMode = "none";
     const posBtn = document.getElementById("toggleStaffPosPickBtn");
     const destBtn = document.getElementById("toggleTransferPickBtn");
     posBtn.textContent = "📍 スタッフ位置修正";
     posBtn.style.background = "#0d9488";
     destBtn.textContent = "🎯 行き先変更(転送)";
     destBtn.style.background = "#0284c7";
   }

   function startAdminStaffWatch(staffCode) {
     watchedStaffCode = staffCode;
     resetAdminPickButtonsUI();
     lastWatchedRouteKey = "";
     document.getElementById("adminTransferStatusText").style.display = "none";
     document.getElementById("adminDispatchControlBar").style.display = "flex";
     renderLiveStaffMarkers();
     updateAdminWatchedStaffView(true);
   }

   function stopAdminStaffWatch() {
     watchedStaffCode = null;
     resetAdminPickButtonsUI();
     lastWatchedRouteKey = "";
     document.getElementById("adminDispatchControlBar").style.display = "none";
     if (watchedStaffDestMarker) { watchedStaffDestMarker.remove(); watchedStaffDestMarker = null; }
     if (map && map.getSource("staff-watch-route")) {
       map.getSource("staff-watch-route").setData({ type: "Feature", geometry: { type: "LineString", coordinates: [] } });
     }
     renderLiveStaffMarkers();
   }

   document.getElementById("closeAdminWatchBtn").addEventListener("click", stopAdminStaffWatch);

   document.getElementById("toggleStaffPosPickBtn").addEventListener("click", () => {
     const nextMode = adminPickMode === "move_staff_pos" ? "none" : "move_staff_pos";
     resetAdminPickButtonsUI();
     adminPickMode = nextMode;
     if (adminPickMode === "move_staff_pos") {
       const posBtn = document.getElementById("toggleStaffPosPickBtn");
       posBtn.textContent = "👆 移動先の地図をタップ";
       posBtn.style.background = "#dc2626";
     }
   });

   document.getElementById("toggleTransferPickBtn").addEventListener("click", () => {
     const nextMode = adminPickMode === "transfer_dest" ? "none" : "transfer_dest";
     resetAdminPickButtonsUI();
     adminPickMode = nextMode;
     if (adminPickMode === "transfer_dest") {
       const destBtn = document.getElementById("toggleTransferPickBtn");
       destBtn.textContent = "👆 新しい行き先をタップ";
       destBtn.style.background = "#dc2626";
     }
   });

   document.getElementById("adminQuickAddOrderBtn").addEventListener("click", () => {
     const st = liveStaffLocations.find(s => s.staffCode === watchedStaffCode);
     const center = map ? map.getCenter() : { lat: 42.902, lng: 140.758 };
     const targetLat = st && st.destLat ? st.destLat : center.lat;
     const targetLng = st && st.destLng ? st.destLng : center.lng;
     openPinEditModal(null, targetLat, targetLng, {
       assignee: st ? st.staffName : ""
     });
   });

   async function sendStaffLocationOverride(targetStaffCode, newLat, newLng) {
     const st = liveStaffLocations.find(s => s.staffCode === targetStaffCode);
     const staffLabel = st ? st.staffName : targetStaffCode;
     resetAdminPickButtonsUI();

     const statusEl = document.getElementById("adminTransferStatusText");
     statusEl.textContent = `📡 ${staffLabel}さんの現在地ピン位置を更新中です...`;
     statusEl.style.display = "block";

     try {
       await fetch(GAS_URL, {
         method: "POST",
         body: JSON.stringify({
           action: "save",
           id: `live_loc_${targetStaffCode}`,
           lat: String(newLat),
           lng: String(newLng),
           name: `${LIVE_LOCATION_PREFIX}${targetStaffCode}`,
           memo: JSON.stringify({
             online: true,
             staffName: staffLabel,
             staffCode: targetStaffCode,
             speedKmh: st ? st.speedKmh : 0,
             isNavigating: st ? st.isNavigating : false,
             destName: st ? st.destName : "",
             destLat: st ? st.destLat : null,
             destLng: st ? st.destLng : null,
             updatedAt: new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
             ts: Date.now()
           }),
           staff: currentUser,
           updated: new Date().toLocaleString("ja-JP")
         })
       });

       await fetch(GAS_URL, {
         method: "POST",
         body: JSON.stringify({
           action: "save",
           id: `dispatch_cmd_${targetStaffCode}`,
           lat: String(newLat),
           lng: String(newLng),
           name: `${DISPATCH_CMD_PREFIX}${targetStaffCode}`,
           memo: JSON.stringify({
             cmdId: `cmd_${Date.now()}`,
             cmdType: "override_staff_pos",
             targetStaffCode,
             staffLat: newLat,
             staffLng: newLng,
             ts: Date.now()
           }),
           staff: currentUser,
           updated: new Date().toLocaleString("ja-JP")
         })
       });

       if (st) {
         st.lat = newLat;
         st.lng = newLng;
         lastWatchedRouteKey = "";
         renderLiveStaffMarkers();
         updateAdminWatchedStaffView(false);
       }

       statusEl.textContent = `✅ ${staffLabel}さんの現在地ピンを修正しました`;
       setTimeout(() => { statusEl.style.display = "none"; }, 4000);
     } catch (e) {
       statusEl.textContent = "⚠️ 位置修正の送信に失敗しました";
     }
   }

   async function updateAdminWatchedStaffView(fitMap = false) {
     if (!watchedStaffCode || !map) return;
     const st = liveStaffLocations.find(s => s.staffCode === watchedStaffCode);
     if (!st) return;

     document.getElementById("adminWatchTitle").textContent = `🚚 ${st.staffName} さんの現在地・ルート`;
     document.getElementById("adminWatchSubText").textContent = st.destName
       ? `📍 向かう先: ${st.destName}（${st.speedKmh} km/h）`
       : `待機中・フリー走行（${st.speedKmh} km/h）`;

     if (watchedStaffDestMarker) { watchedStaffDestMarker.remove(); watchedStaffDestMarker = null; }

     if (st.destLat && st.destLng) {
       const dEl = document.createElement("div");
       dEl.className = "staff-dest-target-marker";
       dEl.textContent = `🎯 ${st.staffName}の行き先: ${st.destName || "目的地"}`;
       watchedStaffDestMarker = new maplibregl.Marker({ element: dEl, anchor: "bottom" })
         .setLngLat([st.destLng, st.destLat])
         .addTo(map);

       const routeKey = `${st.lat.toFixed(4)},${st.lng.toFixed(4)}->${st.destLat},${st.destLng}`;
       if (routeKey !== lastWatchedRouteKey) {
         lastWatchedRouteKey = routeKey;
         try {
           const url = `https://router.project-osrm.org/route/v1/driving/${st.lng},${st.lat};${st.destLng},${st.destLat}?overview=full&geometries=geojson`;
           const res = await fetch(url);
           const data = await res.json();
           if (data.routes && data.routes.length && map.getSource("staff-watch-route")) {
             map.getSource("staff-watch-route").setData({ type: "Feature", geometry: data.routes[0].geometry });
           }
         } catch (e) {}
       }

       if (fitMap) {
         const bounds = new maplibregl.LngLatBounds([st.lng, st.lat], [st.lng, st.lat]).extend([st.destLng, st.destLat]);
         map.fitBounds(bounds, { padding: { top: 150, bottom: 160, left: 50, right: 60 }, duration: 600 });
       }
     } else {
       if (map.getSource("staff-watch-route")) {
         map.getSource("staff-watch-route").setData({ type: "Feature", geometry: { type: "LineString", coordinates: [] } });
       }
       if (fitMap) {
         map.flyTo({ center: [st.lng, st.lat], zoom: 16.5 });
       }
     }
   }

   async function sendRouteTransferToStaff(targetStaffCode, destLat, destLng, destName) {
     const st = liveStaffLocations.find(s => s.staffCode === targetStaffCode);
     const staffLabel = st ? st.staffName : targetStaffCode;
     resetAdminPickButtonsUI();

     const statusEl = document.getElementById("adminTransferStatusText");
     statusEl.textContent = `📡 ${staffLabel}さんへ「${destName}」を転送中です...`;
     statusEl.style.display = "block";

     const cmdPayload = {
       cmdId: `cmd_${Date.now()}`,
       cmdType: "transfer_dest",
       targetStaffCode,
       destLat,
       destLng,
       destName,
       ts: Date.now()
     };

     try {
       await fetch(GAS_URL, {
         method: "POST",
         body: JSON.stringify({
           action: "save",
           id: `dispatch_cmd_${targetStaffCode}`,
           lat: String(destLat),
           lng: String(destLng),
           name: `${DISPATCH_CMD_PREFIX}${targetStaffCode}`,
           memo: JSON.stringify(cmdPayload),
           staff: currentUser,
           updated: new Date().toLocaleString("ja-JP")
         })
       });

       if (st) {
         st.destLat = destLat;
         st.destLng = destLng;
         st.destName = destName;
         lastWatchedRouteKey = "";
         updateAdminWatchedStaffView(true);
       }

       statusEl.textContent = `✅ ${staffLabel}さんへ「${destName}」を転送しました`;
       setTimeout(() => { statusEl.style.display = "none"; }, 5000);
     } catch (e) {
       statusEl.textContent = "⚠️ 転送に失敗しました。通信を確認してください";
     }
   }

   function escapeHtml(str) {
     if (str == null) return "";
     return String(str)
       .replace(/&/g, "&amp;")
       .replace(/</g, "&lt;")
       .replace(/>/g, "&gt;")
       .replace(/"/g, "&quot;")
       .replace(/'/g, "&#39;");
   }

   function parsePinExtra(memoRaw) {
     if (!memoRaw) return { text: "" };
     const idx = memoRaw.indexOf("||JSON:");
     if (idx === -1) return { text: memoRaw };
     try {
       return { text: memoRaw.slice(0, idx), ...JSON.parse(memoRaw.slice(idx + 7)) };
     } catch (e) { return { text: memoRaw }; }
   }

   function renderPinsOnMap() {
     if (!map) return;
     pinMarkers.forEach(m => m.remove());
     pinMarkers = [];
     groupedPins = [];

     savedPins.forEach(pin => {
       const lat = parseFloat(pin.lat);
       const lng = parseFloat(pin.lng);
       if (isNaN(lat) || isNaN(lng)) return;

       const existing = groupedPins.find(g => calcDistanceMeters(lat, lng, g.lat, g.lng) < 12);
       if (existing) existing.items.push(pin);
       else groupedPins.push({ lat, lng, num: groupedPins.length + 1, items: [pin] });
     });

     groupedPins.forEach(group => {
       const allDone = group.items.every(it => parsePinExtra(it.memo).completed);
       const el = document.createElement("div");
       el.className = "num-badge-pin" + (allDone ? " done" : "");
       el.textContent = allDone ? "✓" : group.num;

       const marker = new maplibregl.Marker({ element: el }).setLngLat([group.lng, group.lat]).addTo(map);
       marker.getElement().addEventListener("click", (ev) => {
         ev.stopPropagation();

         if (isAdminMode && watchedStaffCode && adminPickMode === "transfer_dest") {
           const first = group.items[0];
           sendRouteTransferToStaff(watchedStaffCode, group.lat, group.lng, first.name || "指定配達先");
           return;
         }

         selectFeaturedGroup(group);
         openDeliveryCardSheet(group);
       });
       pinMarkers.push(marker);
     });

     if (groupedPins.length > 0) selectFeaturedGroup(groupedPins[groupedPins.length - 1]);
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

   function openDeliveryCardSheet(group) {
     closeSheets();
     const first = group.items[0];
     const firstMeta = parsePinExtra(first.memo);
     const allDone = group.items.every(it => parsePinExtra(it.memo).completed);

     document.getElementById("cardBuildingName").innerHTML = `${escapeHtml(first.name || "名称未設定")}` +
      (firstMeta.assignee ? `<span class="assignee-pill">👤 担当: ${escapeHtml(firstMeta.assignee)}</span>` : `<span class="assignee-pill">👤 担当: 全員</span>`);
     document.getElementById("cardAddressTitle").textContent = firstMeta.address || "住所未登録";
     document.getElementById("cardFacilityText").textContent = firstMeta.facility ? `🏢 ${firstMeta.facility}` : "";

     document.getElementById("cardPreviewNavBtn").onclick = () => openRoutePreview(group.lat, group.lng, first.name || "目的地");
     document.getElementById("cardMovePinBtn").onclick = () => startMovePinMode(group);
     document.getElementById("addMoreRoomBtn").onclick = () => {
       openPinEditModal(null, group.lat, group.lng, {
         name: first.name,
         address: firstMeta.address,
         facility: firstMeta.facility,
         assignee: firstMeta.assignee || ""
       });
     };

     const compBtn = document.getElementById("cardCompleteToggleBtn");
     if (allDone) {
       compBtn.textContent = "↩ 未配達に戻す（配達完了済み）";
       compBtn.classList.add("completed");
     } else {
       compBtn.textContent = "✅ 配達完了にする（管理者へ通知）";
       compBtn.classList.remove("completed");
     }
     compBtn.onclick = () => toggleGroupDeliveryCompletion(group, !allDone);

     const container = document.getElementById("packageCardsContainer");
     container.innerHTML = "";
     group.items.forEach(pin => {
       const meta = parsePinExtra(pin.memo);
       const card = document.createElement("div");
       card.className = "pizza-room-card" + (meta.completed ? " done" : "");
       card.innerHTML = `
        <div style="font-size:16px; font-weight:900; color:#0f172a; margin-bottom:4px;">
          ${meta.completed ? "✅ " : ""}${escapeHtml(meta.room || "部屋・目印メモ")}
          ${meta.assignee ? `<span class="assignee-pill">👤 ${escapeHtml(meta.assignee)}</span>` : ""}
        </div>
        <div style="font-size:13px; color:#334155; font-weight:700;">${escapeHtml(meta.text || "メモなし")}</div>
      `;
       card.addEventListener("click", () => openPinEditModal(pin, group.lat, group.lng));
       container.appendChild(card);
     });
const adminPinBox = document.getElementById("adminPinDispatchBox");
     if (isAdminMode) {
       adminPinBox.style.display = "block";
       const sel = document.getElementById("pinSheetDispatchStaffSelect");
       sel.innerHTML = buildStaffSelectOptionsHtml();
       document.getElementById("pinSheetDispatchSendBtn").onclick = async () => {
         const targetCode = sel.value;
         if (!targetCode) {
           alert("転送先のスタッフを選択してください。");
           return;
         }
         const targetLat = parseFloat(document.getElementById("editPinLat").value);
         const targetLng = parseFloat(document.getElementById("editPinLng").value);
         const destLabel = document.getElementById("pinNameInput").value.trim() ||
           document.getElementById("pinAddressInput").value.trim() ||
           "管理者指定地点";
         closeSheets();
         clearTargetFlag();
         await sendRouteTransferToStaff(targetCode, targetLat, targetLng, destLabel);
         showLiveToast(`📡 ${STAFF_LIST[targetCode].name}さんへ「${destLabel}」を転送しました`, true);
       };
     } else {
       adminPinBox.style.display = "none";
     }
     document.getElementById("deliveryCardSheet").style.display = "block";
   }

   async function toggleGroupDeliveryCompletion(group, markCompleted) {
     closeSheets();
     for (const pin of group.items) {
       const meta = parsePinExtra(pin.memo);
       const plainMemo = meta.text || "";
       const extraObj = {
         ...meta,
         completed: markCompleted,
         completedBy: markCompleted ? currentUser : "",
         completedAt: markCompleted ? new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" }) : ""
       };
       delete extraObj.text;

       await fetch(GAS_URL, {
         method: "POST",
         body: JSON.stringify({
           action: "save",
           id: pin.id,
           lat: String(pin.lat),
           lng: String(pin.lng),
           name: pin.name,
           memo: `${plainMemo}||JSON:${JSON.stringify(extraObj)}`,
           staff: currentUser,
           updated: new Date().toLocaleString("ja-JP")
         })
       });
     }
     await fetchPins();
   }

   // ==========================================
   // ピン位置修正モード
   // ==========================================
   function startMovePinMode(group) {
     closeSheets();
     clearTargetFlag();
     movingGroupTarget = group;

     const el = document.createElement("div");
     el.className = "target-flag-marker";
     el.textContent = "🚩";

     movePinFlagMarker = new maplibregl.Marker({ element: el, draggable: true })
       .setLngLat([group.lng, group.lat])
       .addTo(map);

     document.getElementById("pinMoveBanner").style.display = "flex";
     map.flyTo({ center: [group.lng, group.lat], zoom: Math.max(map.getZoom(), 18) });
   }

   function cancelMovePinMode() {
     movingGroupTarget = null;
     if (movePinFlagMarker) { movePinFlagMarker.remove(); movePinFlagMarker = null; }
     document.getElementById("pinMoveBanner").style.display = "none";
   }

   document.getElementById("cancelMovePinBtn").addEventListener("click", cancelMovePinMode);

   document.getElementById("confirmMovePinBtn").addEventListener("click", async () => {
     if (!movingGroupTarget || !movePinFlagMarker) return;
     const newPos = movePinFlagMarker.getLngLat();
     const targetItems = [...movingGroupTarget.items];
     const btn = document.getElementById("confirmMovePinBtn");
     btn.textContent = "更新中...";

     for (const pin of targetItems) {
       await fetch(GAS_URL, {
         method: "POST",
         body: JSON.stringify({
           action: "save",
           id: pin.id,
           lat: String(newPos.lat),
           lng: String(newPos.lng),
           name: pin.name,
           memo: pin.memo,
           staff: currentUser,
           updated: new Date().toLocaleString("ja-JP")
         })
       });
     }

     btn.textContent = "この位置に確定（全員共有）";
     cancelMovePinMode();
     await fetchPins();
   });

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

   async function fetchFullReverseAddress(lat, lng) {
     let muni = "", town = "";
     try {
       const gsiRes = await fetch(`https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress?lat=${lat}&lon=${lng}`);
       const gsiJson = await gsiRes.json();
       if (gsiJson && gsiJson.results && gsiJson.results.lv01Nm) {
         town = String(gsiJson.results.lv01Nm).trim();
       }
     } catch (e) {}

     try {
       const nomRes = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=ja`);
       const nomJson = await nomRes.json();
       if (nomJson && nomJson.address) {
         const a = nomJson.address;
         const pref = a.province || a.state || "";
         const county = a.county || "";
         const city = a.city || a.town || a.village || a.suburb || "";
         const sub = a.quarter || a.neighbourhood || a.suburb || town || "";
         const house = a.house_number ? ` ${a.house_number}` : "";
         muni = `${pref}${county}${city}${sub}${house}`.trim();
       }
     } catch (e) {}

     return muni || town || `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
   }

  function closePlaceDetailSheet(removeMarker = false) {
     document.body.classList.remove("rm-place-detail-open");
     const sheet = document.getElementById("rmPlaceDetailSheet");
     if (sheet) sheet.style.display = "none";
     const svBtn = document.getElementById("rmStreetViewFloatBtn");
     if (svBtn) svBtn.style.display = "none";
     if (removeMarker && selectedFlagMarker) {
       selectedFlagMarker.remove();
       selectedFlagMarker = null;
     }
   }

   async function openPlaceDetailSheet(lat, lng, presetAddr = "") {
     let sheet = document.getElementById("rmPlaceDetailSheet");
     let svBtn = document.getElementById("rmStreetViewFloatBtn");
     if (!sheet) {
       svBtn = document.createElement("button");
       svBtn.id = "rmStreetViewFloatBtn";
       svBtn.type = "button";
       svBtn.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:300px;z-index:8685;background:#ffffff;color:#0f172a;border:1px solid #e2e8f0;border-radius:999px;padding:9px 18px;font-size:13px;font-weight:900;box-shadow:0 4px 14px rgba(15,23,42,0.16);display:none;align-items:center;gap:6px;cursor:pointer;";
       svBtn.innerHTML = `<span style="font-size:15px;">🔄</span><span>360°ビュー</span>`;
       document.body.appendChild(svBtn);

       sheet = document.createElement("div");
       sheet.id = "rmPlaceDetailSheet";
       sheet.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:8680;background:#ffffff;border-radius:20px 20px 0 0;box-shadow:0 -6px 26px rgba(15,23,42,0.18);padding:10px 18px calc(env(safe-area-inset-bottom, 12px) + 14px);display:none;max-width:640px;margin:0 auto;";
       sheet.innerHTML = `
         <div style="width:38px;height:4px;background:#cbd5e1;border-radius:999px;margin:0 auto 10px;"></div>
         <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:12px;">
           <div id="rmPdAddress" style="font-size:19px;font-weight:900;color:#0f172a;line-height:1.35;flex:1;">住所を取得中...</div>
           <button type="button" id="rmPdStarBtn" style="border:none;background:none;font-size:22px;color:#64748b;cursor:pointer;padding:2px 4px;line-height:1;">☆</button>
           <button type="button" id="rmPdCloseBtn" style="width:30px;height:30px;border:none;background:#1e293b;color:#ffffff;border-radius:50%;font-size:15px;font-weight:900;cursor:pointer;flex-shrink:0;">✕</button>
         </div>
         <div style="font-size:13px;font-weight:900;color:#334155;margin-bottom:8px;">詳細情報</div>
         <div style="display:flex;flex-direction:column;gap:10px;padding:8px 0 14px;border-top:1px solid #f1f5f9;border-bottom:1px solid #f1f5f9;">
           <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
             <div style="display:flex;align-items:center;gap:10px;min-width:0;">
               <span style="font-size:16px;color:#64748b;width:22px;text-align:center;">📍</span>
               <span id="rmPdLatLng" style="font-size:14px;font-weight:700;color:#1e293b;overflow:hidden;text-overflow:ellipsis;"></span>
             </div>
             <button type="button" class="rm-pd-copy" data-copy-target="rmPdLatLng" style="border:none;background:#f1f5f9;color:#0d9488;border-radius:8px;padding:6px 9px;font-size:13px;font-weight:900;cursor:pointer;">📋</button>
           </div>
           <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
             <div style="display:flex;align-items:center;gap:10px;min-width:0;">
               <span style="font-size:16px;color:#64748b;width:22px;text-align:center;">⁘</span>
               <span id="rmPdPlusCode" style="font-size:14px;font-weight:700;color:#1e293b;"></span>
             </div>
             <button type="button" class="rm-pd-copy" data-copy-target="rmPdPlusCode" style="border:none;background:#f1f5f9;color:#0d9488;border-radius:8px;padding:6px 9px;font-size:13px;font-weight:900;cursor:pointer;">📋</button>
           </div>
           <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
             <div style="display:flex;align-items:center;gap:10px;min-width:0;">
               <span style="font-size:15px;font-weight:900;color:#e11d48;width:22px;text-align:center;">///</span>
               <a id="rmPdW3wLink" href="#" target="_blank" rel="noopener" style="font-size:13px;font-weight:800;color:#0369a1;text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">what3words / 地図リンクを開く</a>
             </div>
             <button type="button" class="rm-pd-copy" data-copy-target="rmPdAddress" style="border:none;background:#f1f5f9;color:#0d9488;border-radius:8px;padding:6px 9px;font-size:13px;font-weight:900;cursor:pointer;">📋</button>
           </div>
         </div>
         <div style="display:flex;gap:12px;margin-top:14px;">
           <button type="button" id="rmPdNavBtn" style="flex:1;height:46px;border-radius:999px;border:2px solid #0d9488;background:#ffffff;color:#0d9488;font-size:15px;font-weight:900;cursor:pointer;">▲ ナビ</button>
           <button type="button" id="rmPdRegBtn" style="flex:1;height:46px;border-radius:999px;border:none;background:#0d9488;color:#ffffff;font-size:15px;font-weight:900;cursor:pointer;">📦 荷物登録</button>
         </div>
       `;
       document.body.appendChild(sheet);

       sheet.querySelector("#rmPdCloseBtn").addEventListener("click", () => closePlaceDetailSheet(true));
       sheet.querySelectorAll(".rm-pd-copy").forEach(btn => {
         btn.addEventListener("click", async () => {
           const target = document.getElementById(btn.dataset.copyTarget);
           const txt = target ? target.textContent.trim() : "";
           if (!txt) return;
           try { await navigator.clipboard.writeText(txt); } catch (e) {}
           if (typeof showLiveToast === "function") showLiveToast(`📋 コピーしました: ${txt}`);
         });
       });
     }

     const latStr = Number(lat).toFixed(7);
     const lngStr = Number(lng).toFixed(7);
     const plusCode = encodePlusCode(Number(lat), Number(lng));
     const addrEl = document.getElementById("rmPdAddress");
     addrEl.textContent = presetAddr || "住所を取得中...";
     document.getElementById("rmPdLatLng").textContent = `${latStr},${lngStr}`;
     document.getElementById("rmPdPlusCode").textContent = plusCode;

     const w3wEl = document.getElementById("rmPdW3wLink");
     w3wEl.href = `https://what3words.com/${latStr},${lngStr}`;
     w3wEl.textContent = `what3words で位置を確認 (${plusCode})`;

     svBtn.onclick = () => {
       const svUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${latStr},${lngStr}`;
       window.open(svUrl, "_blank", "noopener");
     };

     document.getElementById("rmPdNavBtn").onclick = () => {
       const destName = addrEl.textContent.trim() || `${latStr}, ${lngStr}`;
       closePlaceDetailSheet(false);
       openRoutePreview(Number(lat), Number(lng), destName);
     };

     document.getElementById("rmPdRegBtn").onclick = () => {
       const destName = addrEl.textContent.trim();
       const cleanAddr = destName === "住所を取得中..." ? "" : destName;
       closePlaceDetailSheet(false);
       openPinEditModal(null, Number(lat), Number(lng), { address: cleanAddr, name: cleanAddr });
     };

     const starBtn = document.getElementById("rmPdStarBtn");
     starBtn.textContent = "☆";
     starBtn.style.color = "#64748b";
     starBtn.onclick = () => {
       const isFav = starBtn.textContent === "★";
       starBtn.textContent = isFav ? "☆" : "★";
       starBtn.style.color = isFav ? "#64748b" : "#f59e0b";
       if (!isFav && typeof showLiveToast === "function") {
         showLiveToast("⭐ 地点をブックマークしました");
       }
     };

     // 登録済みの住宅地図スタンプ・建物・付箋・ピン・検索辞書を周辺35mから検索
     const regItems = [];
     const tapLat = Number(lat), tapLng = Number(lng);
     const distM = (la1, ln1, la2, ln2) => Math.hypot((la1 - la2) * 111320, (ln1 - ln2) * 111320 * Math.cos(la1 * Math.PI / 180));

     if (typeof jutakuBuildings !== "undefined" && Array.isArray(jutakuBuildings)) {
       jutakuBuildings.forEach(b => {
         if (distM(tapLat, tapLng, b.lat, b.lng) <= 35) {
           const label = [b.name, b.banchi].filter(Boolean).join(" ");
           if (label) regItems.push({ kind: "住宅地図", text: label, area: b.area || "" });
         }
       });
     }
     if (typeof mapAnnotations !== "undefined" && Array.isArray(mapAnnotations)) {
       mapAnnotations.forEach(a => {
         if (!a) return;
         if (a.type === "building" && a.address) {
           const cLat = a.centerLat || (Array.isArray(a.coords) && a.coords[0] ? a.coords[0][1] : 0);
           const cLng = a.centerLng || (Array.isArray(a.coords) && a.coords[0] ? a.coords[0][0] : 0);
           if (cLat && distM(tapLat, tapLng, cLat, cLng) <= 45) {
             regItems.push({ kind: "登録建物", text: a.address, area: "" });
           }
         } else if (a.type === "sticky" && a.text && typeof a.lat === "number") {
           if (distM(tapLat, tapLng, a.lat, a.lng) <= 35) {
             regItems.push({ kind: "付箋メモ", text: a.text, area: "" });
           }
         }
       });
     }
     if (typeof savedPins !== "undefined" && Array.isArray(savedPins)) {
       savedPins.forEach(p => {
         if (!p || String(p.name || "").startsWith("__")) return;
         if (typeof p.lat === "number" && distM(tapLat, tapLng, p.lat, p.lng) <= 35) {
           const m = typeof parsePinExtra === "function" ? parsePinExtra(p.memo) : {};
           const label = [p.name, m.room, m.address].filter(Boolean).join(" / ");
           regItems.push({ kind: "登録ピン", text: label, area: "" });
         }
       });
     }

     let regBadgeBox = document.getElementById("rmPdRegisteredBox");
     if (!regBadgeBox) {
       regBadgeBox = document.createElement("div");
       regBadgeBox.id = "rmPdRegisteredBox";
       addrEl.parentElement.parentElement.insertBefore(regBadgeBox, addrEl.parentElement.nextSibling);
     }
     if (regItems.length > 0) {
       regBadgeBox.style.cssText = "background:#f0fdfa;border:1.5px solid #5eead4;border-radius:12px;padding:8px 12px;margin-bottom:10px;display:flex;flex-direction:column;gap:4px;";
       regBadgeBox.innerHTML = regItems.map(it =>
         `<div style="font-size:13.5px;font-weight:900;color:#0f172a;"><span style="display:inline-block;background:#0d9488;color:#fff;font-size:10px;padding:2px 6px;border-radius:6px;margin-right:6px;">${it.kind}</span>${it.text}</div>`
       ).join("");
     } else {
       regBadgeBox.style.display = "none";
       regBadgeBox.innerHTML = "";
     }

     document.body.classList.add("rm-place-detail-open");
     sheet.style.display = "block";
     svBtn.style.bottom = `${sheet.offsetHeight + 12}px`;
     svBtn.style.display = "flex";

     const primaryRegText = regItems.length > 0 ? regItems[0].text : "";
     if (primaryRegText && !presetAddr) {
       addrEl.textContent = primaryRegText;
     }

     if (!presetAddr) {
       const resolved = await fetchFullReverseAddress(tapLat, tapLng);
       if (resolved && sheet.style.display !== "none") {
         const combined = primaryRegText && !resolved.includes(primaryRegText)
           ? `${resolved} ${primaryRegText}`
           : (primaryRegText || resolved);
         addrEl.textContent = combined;
         lastSearchedAddress = combined;
         svBtn.style.bottom = `${sheet.offsetHeight + 12}px`;
       }
     }
   }

   function setTargetFlag(lat, lng, presetAddr = "") {
     if (!map) return;
     if (isNavigating || document.body.classList.contains("nav-active") || isDrawMode || window._rmBlockMapPin) return;
     if (presetAddr) lastSearchedAddress = presetAddr;
     if (selectedFlagMarker) { selectedFlagMarker.remove(); selectedFlagMarker = null; }

     const el = document.createElement("div");
     el.className = "target-flag-marker";
     el.style.cssText = "width:36px;height:46px;cursor:pointer;filter:drop-shadow(0 3px 6px rgba(15,23,42,0.35));";
     el.innerHTML = `
       <svg viewBox="0 0 36 46" width="36" height="46" xmlns="http://www.w3.org/2000/svg">
         <path d="M18 1C9.16 1 2 8.16 2 17c0 11.25 16 27 16 27s16-15.75 16-27C34 8.16 26.84 1 18 1z" fill="#ef4444" stroke="#ffffff" stroke-width="2.5"/>
         <circle cx="18" cy="17" r="6" fill="#ffffff"/>
       </svg>
     `;
     el.addEventListener("click", (e) => {
       e.stopPropagation();
       const pos = selectedFlagMarker.getLngLat();
       openPlaceDetailSheet(pos.lat, pos.lng, lastSearchedAddress);
     });

     selectedFlagMarker = new maplibregl.Marker({ element: el, draggable: true, anchor: "bottom" }).setLngLat([lng, lat]).addTo(map);
     selectedFlagMarker.on("dragend", () => {
       const pos = selectedFlagMarker.getLngLat();
       document.getElementById("editPinLat").value = pos.lat;
       document.getElementById("editPinLng").value = pos.lng;
       openPlaceDetailSheet(pos.lat, pos.lng, "");
     });

     openPlaceDetailSheet(lat, lng, presetAddr);
   }

   function clearTargetFlag() {
     closePlaceDetailSheet(true);
   }

   function openPinEditModal(pin, lat, lng, preset = {}) {
     closeSheets();
     setTargetFlag(lat, lng);
     const meta = pin ? parsePinExtra(pin.memo) : {};

     document.getElementById("editPinId").value = pin ? pin.id : "";
     document.getElementById("editPinLat").value = lat;
     document.getElementById("editPinLng").value = lng;
     document.getElementById("pinAddressInput").value = meta.address || preset.address || "";
     document.getElementById("pinNameInput").value = pin ? pin.name : (preset.name || "");
     document.getElementById("pinRoomInput").value = meta.room || "";
     document.getElementById("pinFacilityInput").value = meta.facility || preset.facility || "";
     document.getElementById("pinAssigneeSelect").value = meta.assignee || preset.assignee || "";
     document.getElementById("pinMemoInput").value = meta.text || "";

     document.getElementById("pinSheetTitle").textContent = pin ? "配達先メモを編集" : "新規配達先メモを登録";
     document.getElementById("deletePinBtn").style.display = pin ? "inline-block" : "none";
     document.getElementById("adminDictBtnRow").style.display = isAdminMode ? "flex" : "none";
    const adminPinBox = document.getElementById("adminPinDispatchBox");
     if (isAdminMode) {
       adminPinBox.style.display = "block";
       const sel = document.getElementById("pinSheetDispatchStaffSelect");
       sel.innerHTML = buildStaffSelectOptionsHtml();
       document.getElementById("pinSheetDispatchSendBtn").onclick = async () => {
         const targetCode = sel.value;
         if (!targetCode) {
           alert("転送先のスタッフを選択してください。");
           return;
         }
         const targetLat = parseFloat(document.getElementById("editPinLat").value);
         const targetLng = parseFloat(document.getElementById("editPinLng").value);
         const destLabel = document.getElementById("pinNameInput").value.trim() ||
           document.getElementById("pinAddressInput").value.trim() ||
           "管理者指定地点";
         closeSheets();
         clearTargetFlag();
         await sendRouteTransferToStaff(targetCode, targetLat, targetLng, destLabel);
         showLiveToast(`📡 ${STAFF_LIST[targetCode].name}さんへ「${destLabel}」を転送しました`, true);
       };
     } else {
       adminPinBox.style.display = "none";
     }
    
     document.getElementById("pinSheet").style.display = "block";
   }

   document.getElementById("savePinBtn").addEventListener("click", async () => {
     let id = document.getElementById("editPinId").value;
     const lat = document.getElementById("editPinLat").value;
     const lng = document.getElementById("editPinLng").value;
     const name = document.getElementById("pinNameInput").value.trim() || "名称未設定";
     const roomVal = document.getElementById("pinRoomInput").value.trim();
     const plainMemo = document.getElementById("pinMemoInput").value.trim();

     if (!id) {
       const normName = name.replace(/\s+/g, "").trim();
       const normRoom = roomVal.replace(/\s+/g, "").trim();
       const dup = savedPins.find(p => {
         const m = parsePinExtra(p.memo);
         return !m.completed &&
           String(p.name || "").replace(/\s+/g, "").trim() === normName &&
           String(m.room || "").replace(/\s+/g, "").trim() === normRoom;
       });
       id = dup ? dup.id : String(Date.now());
     }
    
     const extraObj = {
       address: document.getElementById("pinAddressInput").value.trim(),
       room: document.getElementById("pinRoomInput").value.trim(),
       facility: document.getElementById("pinFacilityInput").value.trim(),
       assignee: document.getElementById("pinAssigneeSelect").value
     };

     closeSheets();
     clearTargetFlag();
     await fetch(GAS_URL, {
       method: "POST",
       body: JSON.stringify({
         action: "save", id, lat, lng, name,
         memo: `${plainMemo}||JSON:${JSON.stringify(extraObj)}`,
         staff: currentUser,
         updated: new Date().toLocaleString("ja-JP")
       })
     });
     await fetchPins();
   });

   document.getElementById("saveSearchDictBtn").addEventListener("click", async () => {
     if (!isAdminMode) return;
     const id = document.getElementById("editPinId").value || `dict_${Date.now()}`;
     const lat = document.getElementById("editPinLat").value;
     const lng = document.getElementById("editPinLng").value;
     const addr = document.getElementById("pinAddressInput").value.trim();
     const name = document.getElementById("pinNameInput").value.trim() || addr || "登録住所";
     const plainMemo = document.getElementById("pinMemoInput").value.trim();

     const extraObj = {
       address: addr,
       room: document.getElementById("pinRoomInput").value.trim(),
       facility: document.getElementById("pinFacilityInput").value.trim(),
       isSearchDict: true
     };

     closeSheets();
     clearTargetFlag();
     await fetch(GAS_URL, {
       method: "POST",
       body: JSON.stringify({
         action: "save", id, lat, lng, name,
         memo: `${plainMemo}||JSON:${JSON.stringify(extraObj)}`,
         staff: currentUser,
         updated: new Date().toLocaleString("ja-JP")
       })
     });
     await fetchPins();
     alert(`「${name}」を検索用辞書（ピンなし）に登録しました。`);
   });

   document.getElementById("bulkImportDictBtn").addEventListener("click", async () => {
     if (!isAdminMode) return;
     const raw = prompt(
       "1行につき「住所または建物名, 緯度, 経度」の形式で貼り付けてください：\n" +
       "例：\n倶知安町高砂51-1, 42.90123, 140.75123\n倶知安町南1条東2丁目, 42.90345, 140.75456"
     );
     if (!raw || !raw.trim()) return;

     const lines = raw.trim().split(/\r?\n/);
     let successCount = 0;
     for (const line of lines) {
       const parts = line.split(/[,、\t]/).map(s => s.trim());
       if (parts.length < 3) continue;
       const label = parts[0];
       const lat = parseFloat(parts[1]);
       const lng = parseFloat(parts[2]);
       if (!label || isNaN(lat) || isNaN(lng)) continue;

       const extraObj = { address: label, isSearchDict: true };
       await fetch(GAS_URL, {
         method: "POST",
         body: JSON.stringify({
           action: "save",
           id: `dict_${Date.now()}_${successCount}`,
           lat: String(lat),
           lng: String(lng),
           name: label,
           memo: `検索辞書||JSON:${JSON.stringify(extraObj)}`,
           staff: currentUser,
           updated: new Date().toLocaleString("ja-JP")
         })
       });
       successCount++;
     }
     await fetchPins();
     alert(`${successCount}件の基本住所を検索辞書（ピンなし）に登録しました。`);
   });

   document.getElementById("deletePinBtn").addEventListener("click", async () => {
     const id = document.getElementById("editPinId").value;
     if (!id || !confirm("この登録を削除しますか？")) return;
     closeSheets();
     clearTargetFlag();
     await fetch(GAS_URL, { method: "POST", body: JSON.stringify({ action: "delete", id }) });
     await fetchPins();
   });

   document.getElementById("startNavFromPinBtn").addEventListener("click", () => {
     const lat = parseFloat(document.getElementById("editPinLat").value);
     const lng = parseFloat(document.getElementById("editPinLng").value);
     const name = document.getElementById("pinNameInput").value.trim() || document.getElementById("pinAddressInput").value.trim() || "目的地";
     openRoutePreview(lat, lng, name);
   });

   // ==========================================
   // 13. 検索（GoogleマップURL自動抽出 ＋ 住所のみ整形 ＋ 番地記号補完 ＋ 旗立て）・一覧・QR
   // ==========================================
   function extractCleanAddressFromInput(rawInput) {
     let text = (rawInput || "").trim();
     if (!text) return "";

     const urlMatch = text.match(/https?:\/\/[^\s]+/i);
     if (urlMatch) {
       try {
         const u = new URL(urlMatch[0]);
         const qParam = u.searchParams.get("q") || u.searchParams.get("query") || u.searchParams.get("destination") || u.searchParams.get("daddr");
         if (qParam) {
           text = decodeURIComponent(qParam.replace(/\+/g, " ")).trim();
         } else {
           const placeMatch = u.pathname.match(/\/place\/([^\/]+)/);
           if (placeMatch && placeMatch[1]) {
             text = decodeURIComponent(placeMatch[1].replace(/\+/g, " ")).trim();
           } else {
             const atMatch = urlMatch[0].match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
             if (atMatch) text = `${atMatch[1]},${atMatch[2]}`;
           }
         }
       } catch (e) {
         const qFallback = text.match(/[?&](?:q|query|destination)=([^&\s]+)/i);
         if (qFallback) {
           try { text = decodeURIComponent(qFallback[1].replace(/\+/g, " ")).trim(); } catch (err) {}
         }
       }
     }

     text = text.replace(/〒?\s*\d{3}[-ー－]\d{4}\s*/g, "").trim();
     return text;
   }

   function normalizeText(str) {
     return (str || "").toLowerCase()
       .replace(/[Ａ-Ｚａ-ｚ０-９]/g, s => String.fromCharCode(s.charCodeAt(0) - 0xFEE0))
       .replace(/[ー－―‐−–—]/g, "-")
       .replace(/[\u30a1-\u30f6]/g, s => String.fromCharCode(s.charCodeAt(0) - 0x60));
   }

   function normalizeAddressQuery(str) {
     return (str || "")
       .replace(/[０-９]/g, s => String.fromCharCode(s.charCodeAt(0) - 0xFEE0))
       .replace(/[ー－―‐−–—]/g, "-")
       .replace(/\s+/g, " ")
       .trim();
   }

  function parseQrAddressCandidates(rawInput) {
     let text = extractCleanAddressFromInput(rawInput);
     if (!text) return { cleaned: "", apartment: "", fullLot: "", chomeOnly: "", keywords: [] };

     // 伝票番号・電話番号・様/殿・改行などの不要文字を除去
     let cleaned = text
       .replace(/[\r\n\t]+/g, " ")
       .replace(/(?:お問い?合わせ|伝票|管理|荷物)\s*(?:番号|No\.?|NO\.?)\s*[:：]?\s*[A-Za-z0-9\-]+/gi, " ")
       .replace(/0\d{1,4}[-ー－]\d{1,4}[-ー－]\d{3,4}/g, " ")
       .replace(/\b\d{10,14}\b/g, " ")
       .replace(/〒?\s*\d{3}[-ー－]\d{4}/g, " ")
       .replace(/\s+/g, " ")
       .trim();

     // 部屋番号（例: 203号室, 102号, #301）を除いた建物名・アパート名を抽出
     const withoutRoom = cleaned
       .replace(/[\s\-]?\d{1,4}\s*(?:号室|号棟|階|F)\b/gi, "")
       .replace(/\s+#?\d{2,4}$/, "")
       .trim();

     // アパート・マンション・建物名候補を抽出（カタカナ・漢字・英数字の建物名）
     let apartment = "";
     const bldgPattern = withoutRoom.match(
       /([ァ-ヶー一-龠々A-Za-z0-9・\-]{2,20}(?:ハイツ|コーポ|メゾン|ハイム|レジデンス|ヴィラ|シャトー|パレス|コート|ガーデン|テラス|プラザ|パーク|マンション|アパート|ビル|荘|館|寮|棟)[A-Za-z0-9\-ⅠⅡⅢⅣⅤ]*)/
     );
     if (bldgPattern) {
       apartment = bldgPattern[1].trim();
     } else {
       // 番地（数字-数字 や 番地/号）の後ろに続く建物名を抽出
       const afterLotMatch = withoutRoom.match(/(?:\d+[-ー－]\d+|\d+番地?|\d+号)\s+([^\s\d]{2,20}[A-Za-z0-9\-ⅠⅡⅢⅣⅤ]*)/);
       if (afterLotMatch && !/(?:様|殿|方|北海道|都|道|府|県)$/.test(afterLotMatch[1])) {
         apartment = afterLotMatch[1].trim();
       }
     }

     // 丁目・条・番地を含む住所部分を抽出
     const normFull = normalizeAddressQuery(withoutRoom);
     let fullLot = "";
     const lotMatch = normFull.match(
       /((?:北海道)?(?:[^\s\d]{1,10}[市町村区])?[^\s\d]{1,12}(?:\d+条)?(?:\d+丁目|\d+番地?|\d+-\d+)(?:-\d+)?)/
     );
     if (lotMatch) {
       fullLot = lotMatch[1].trim();
     }

     // 丁目・条までのエリア住所を抽出
     let chomeOnly = "";
     const chomeMatch = normFull.match(
       /((?:北海道)?(?:[^\s\d]{1,10}[市町村区])?[^\s\d]{1,12}(?:\d+条)?\d+丁目)/
     );
     if (chomeMatch) {
       chomeOnly = chomeMatch[1].trim();
     } else if (fullLot) {
       chomeOnly = fullLot.replace(/-\d+(?:-\d+)?$/, "").replace(/\d+番地?$/, "").trim();
     }

     const keywords = Array.from(new Set(
       [apartment, fullLot, chomeOnly]
         .map(s => normalizeText(s))
         .filter(s => s && s.length >= 2)
     ));

     return { cleaned: withoutRoom, apartment, fullLot, chomeOnly, keywords };
   }

   async function executeSearch(queryText, isFromQr = false) {
     const inputEl = document.getElementById("searchInput");
     const rawInput = (queryText !== undefined ? queryText : inputEl.value).trim();
     if (!rawInput) return;
     inputEl.blur();

     const parsedQr = parseQrAddressCandidates(rawInput);
     const extracted = parsedQr.cleaned || extractCleanAddressFromInput(rawInput);
     if (!extracted) return;

     // QR読み取り時は抽出した住所・アパート名を検索欄に分かりやすくセット
     const displayQuery = isFromQr
       ? ([parsedQr.fullLot, parsedQr.apartment].filter(Boolean).join(" ") || extracted)
       : extracted;
     inputEl.value = displayQuery;

     const coordMatch = extracted.match(/^(-?\d+\.\d+)\s*[,、\s]\s*(-?\d+\.\d+)$/);
     if (coordMatch) {
       const lat = parseFloat(coordMatch[1]);
       const lng = parseFloat(coordMatch[2]);
       closeSheets();
       followUser = false;
       map.flyTo({ center: [lng, lat], zoom: 18 });
       setTargetFlag(lat, lng, extracted);
       return;
     }

     const tokens = normalizeText(displayQuery).split(/\s+/).filter(Boolean);
     const qrKeys = parsedQr.keywords;

     const matchesPinOrDict = (hayRaw) => {
       const hay = normalizeText(hayRaw);
       if (tokens.length > 0 && tokens.every(t => hay.includes(t))) return true;
       if (qrKeys.length > 0 && qrKeys.some(k => hay.includes(k))) return true;
       return false;
     };

     // 1) 登録済み配達ピンから検索（アパート名・番地・丁目）
     const memoMatches = savedPins.filter(p => matchesPinOrDict(`${p.name} ${p.memo}`));
     if (memoMatches.length === 1) {
       const hit = memoMatches[0];
       const lat = parseFloat(hit.lat);
       const lng = parseFloat(hit.lng);
       const meta = parsePinExtra(hit.memo);
       closeSheets();
       followUser = false;
       map.flyTo({ center: [lng, lat], zoom: 18 });
       setTargetFlag(lat, lng, meta.address || displayQuery);
       return;
     } else if (memoMatches.length > 1) {
       showPinList(memoMatches, `登録メモ検索結果（${memoMatches.length}件）`);
       return;
     }

     // 2) 登録済み建物図形の住所・アパート名から検索
     const buildingMatches = mapAnnotations.filter(a => a.type === "building" && a.address && matchesPinOrDict(a.address));
     if (buildingMatches.length === 1) {
       const hit = buildingMatches[0];
       closeSheets();
       followUser = false;
       map.flyTo({ center: [hit.centerLng, hit.centerLat], zoom: 18 });
       setTargetFlag(hit.centerLat, hit.centerLng, hit.address);
       return;
     } else if (buildingMatches.length > 1) {
       const asPseudoPins = buildingMatches.map((b, idx) => ({
         id: `bldg_${idx}`,
         lat: String(b.centerLat),
         lng: String(b.centerLng),
         name: `🏢 ${b.address}`,
         memo: `登録建物||JSON:${JSON.stringify({ address: b.address, isSearchDict: true })}`
       }));
       showPinList(asPseudoPins, `建物住所の検索結果（${buildingMatches.length}件）`);
       return;
     }

     // 3) 地図上の付箋から検索
     const stickyMatches = mapAnnotations.filter(a => a.type === "sticky" && a.text && matchesPinOrDict(a.text));
     if (stickyMatches.length === 1) {
       const hit = stickyMatches[0];
       closeSheets();
       followUser = false;
       map.flyTo({ center: [hit.lng, hit.lat], zoom: 18 });
       setTargetFlag(hit.lat, hit.lng, displayQuery);
       return;
     } else if (stickyMatches.length > 1) {
       const asPseudoPins = stickyMatches.map((st, idx) => ({
         id: `sticky_${idx}`,
         lat: String(st.lat),
         lng: String(st.lng),
         name: `📝 ${st.text}`,
         memo: `付箋ラベル||JSON:${JSON.stringify({ address: "地図上の付箋", isSearchDict: true })}`
       }));
       showPinList(asPseudoPins, `付箋の検索結果（${stickyMatches.length}件）`);
       return;
     }

     // 4) 基本住所辞書から検索
     const dictMatches = searchDictPins.filter(p => matchesPinOrDict(`${p.name} ${p.memo}`));
     if (dictMatches.length === 1) {
       const hit = dictMatches[0];
       const lat = parseFloat(hit.lat);
       const lng = parseFloat(hit.lng);
       const meta = parsePinExtra(hit.memo);
       closeSheets();
       followUser = false;
       map.flyTo({ center: [lng, lat], zoom: 18 });
       setTargetFlag(lat, lng, meta.address || displayQuery);
       return;
     } else if (dictMatches.length > 1) {
       showPinList(dictMatches, `基本住所の検索候補（${dictMatches.length}件）`);
       return;
     }

     // 5) 番地 → 丁目 → アパート名の順で国土地理院API＆OSM検索
     const cleanQ = normalizeAddressQuery(parsedQr.fullLot || displayQuery);
     const noSuffixLetterQ = cleanQ.replace(/(\d+)[A-Za-zＡ-Ｚａ-ｚ]+$/g, "$1").trim();
     const mainLotOnlyQ = noSuffixLetterQ.replace(/-\d+$/, "").trim();
     const chomeQ = parsedQr.chomeOnly ? normalizeAddressQuery(parsedQr.chomeOnly) : "";
     const aptQ = parsedQr.apartment || "";
     const searchQueries = Array.from(new Set([cleanQ, noSuffixLetterQ, mainLotOnlyQ, chomeQ, aptQ].filter(Boolean)));

     for (const sq of searchQueries) {
       // 国土地理院 住所検索API（日本の丁目・番地に強い）
       try {
         const gsiRes = await fetch(`https://msearch.gsi.go.jp/address-search/AddressSearch?q=${encodeURIComponent(sq)}`);
         if (gsiRes.ok) {
           const gsiList = await gsiRes.json();
           if (Array.isArray(gsiList) && gsiList.length >= 1 && gsiList[0].geometry) {
             const [lng, lat] = gsiList[0].geometry.coordinates;
             closeSheets();
             followUser = false;
             map.flyTo({ center: [lng, lat], zoom: 18 });
             setTargetFlag(lat, lng, displayQuery);
             return;
           }
         }
       } catch (e) {}

       // OpenStreetMap Nominatim フォールバック
       try {
         const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=jp&limit=6&q=${encodeURIComponent(sq)}`;
         const nomRes = await fetch(nomUrl);
         if (nomRes.ok) {
           const nomList = await nomRes.json();
           if (nomList && nomList.length >= 1) {
             const lat = parseFloat(nomList[0].lat);
             const lng = parseFloat(nomList[0].lon);
             closeSheets();
             followUser = false;
             map.flyTo({ center: [lng, lat], zoom: 18 });
             setTargetFlag(lat, lng, displayQuery);
             return;
           }
         }
       } catch (e) {}
     }

     alert(`「${displayQuery}」が見つかりませんでした。\n地図上で直接場所をタップして赤い旗（🚩）を立てられます。`);
   }

   document.getElementById("addressJumpBtn").addEventListener("click", () => {
     const currentVal = document.getElementById("searchInput").value.trim();
     if (currentVal) executeSearch(currentVal);
     else {
       const addr = prompt("検索したい住所・施設名・座標を入力してください：");
       if (addr) { document.getElementById("searchInput").value = addr; executeSearch(addr); }
     }
   });

   document.getElementById("openListBtn").addEventListener("click", () => showPinList(savedPins, `配達リスト（${savedPins.length}件）`));
   document.getElementById("mySpotsBtn").addEventListener("click", () => showPinList(savedPins, `My配達地点（${savedPins.length}件）`));
   document.getElementById("menuBtn").addEventListener("click", () => showPinList(savedPins, `管理メニュー・配達一覧（${savedPins.length}件）`));

   function showPinList(list, title) {
     closeSheets();
     document.getElementById("listSheetTitle").textContent = title;
     const container = document.getElementById("pinListContainer");
     container.innerHTML = "";
     if (!list.length) {
       container.innerHTML = `<div style="padding:16px; color:#64748b; text-align:center;">登録された配達先はまだありません</div>`;
     }
     list.forEach((p, idx) => {
       const meta = parsePinExtra(p.memo);
       const assigneeBadge = meta.assignee
        ? `<span class="assignee-pill">👤 ${escapeHtml(meta.assignee)}</span>`
        : (!meta.isSearchDict ? `<span class="assignee-pill">👤 全員</span>` : "");

      const div = document.createElement("div");
      div.style.cssText = "padding:12px; border-bottom:1px solid #e2e8f0; display:flex; justify-content:space-between; align-items:center; gap:10px;";
      div.innerHTML = `
        <div style="flex:1; cursor:pointer;">
          <div style="font-weight:900; font-size:15px;">${meta.completed ? "✅ " : `${idx + 1}. `}${escapeHtml(p.name)} ${meta.room ? `(${escapeHtml(meta.room)})` : ""}${assigneeBadge}</div>
          <div style="font-size:12px; color:#64748b;">${escapeHtml(meta.address || "")} ${meta.isSearchDict ? "【検索候補】" : escapeHtml(meta.text || "")}</div>
        </div>
        <button class="outline-teal-btn" style="padding:6px 12px;">▲ ナビ</button>
      `;
       div.querySelector("div").onclick = () => {
         const lat = parseFloat(p.lat), lng = parseFloat(p.lng);
         followUser = false;
         map.flyTo({ center: [lng, lat], zoom: 17 });
         if (meta.isSearchDict) {
           closeSheets();
           setTargetFlag(lat, lng, meta.address || p.name);
         } else {
           openDeliveryCardSheet({ lat, lng, num: idx + 1, items: [p] });
         }
       };
       div.querySelector("button").onclick = () => openRoutePreview(parseFloat(p.lat), parseFloat(p.lng), p.name || "目的地");
       container.appendChild(div);
     });
     document.getElementById("listSheet").style.display = "block";
   }

   // QRコード
   let qrStream = null;
   document.getElementById("qrBtn").addEventListener("click", async () => {
     closeSheets();
     document.getElementById("qrSheet").style.display = "block";
     const video = document.getElementById("qrVideo");
     try {
       qrStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
       video.srcObject = qrStream;
       video.play();
       requestAnimationFrame(scanQrTick);
     } catch (e) {
       alert("カメラを起動できませんでした。ブラウザのカメラ許可を確認してください。");
       stopQrScan();
     }
   });

   function scanQrTick() {
     const video = document.getElementById("qrVideo");
     const canvas = document.getElementById("qrCanvas");
     if (!qrStream) return;
     if (video.readyState === video.HAVE_ENOUGH_DATA) {
       canvas.width = video.videoWidth;
       canvas.height = video.videoHeight;
       const ctx = canvas.getContext("2d");
       ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
       const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
       const code = jsQR(img.data, img.width, img.height);
       if (code && code.data) {
         stopQrScan();
         handleQrData(code.data);
         return;
       }
     }
     requestAnimationFrame(scanQrTick);
   }

   function stopQrScan() {
     if (qrStream) {
       qrStream.getTracks().forEach(t => t.stop());
       qrStream = null;
     }
     document.getElementById("qrSheet").style.display = "none";
   }

    function handleQrData(text) {
     executeSearch(text, true);
   }

 // 右側ボタン・汎用関数
   document.getElementById("zoomInBtn").addEventListener("click", () => { if (map) map.zoomIn({ duration: 250 }); });
   document.getElementById("zoomOutBtn").addEventListener("click", () => { if (map) map.zoomOut({ duration: 250 }); });
   document.getElementById("locateBtn").addEventListener("click", () => {
     followUser = true;
     if (userPos && map) {
       const cam = getMapCameraForOrientation(isNavigating);
       map.easeTo({
         center: [userPos.lng, userPos.lat],
         zoom: cam.zoom,
         pitch: cam.pitch,
         padding: cam.padding,
         duration: 500
       });
     }
   });
   document.getElementById("voiceToggleBtn").addEventListener("click", (e) => {
     voiceEnabled = !voiceEnabled;
     e.target.textContent = voiceEnabled ? "🔊" : "🔇";
     e.target.classList.toggle("active", voiceEnabled);
   });
   document.getElementById("rerouteBtn").addEventListener("click", () => triggerReroute());
   document.getElementById("syncBtn").addEventListener("click", () => fetchPins());
   document.getElementById("endNavBtn").addEventListener("click", () => stopNavigation());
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

   if ("serviceWorker" in navigator) {
     navigator.serviceWorker.register("./sw.js").catch(() => {});
   }
/* =========================================================
   Route Memo 統合UIスクリプト（微調整モード・リスト削除・レイヤー統合版）
   ========================================================= */
(function initRouteMemoCleanUI() {
  [
    "rmTopLeftCompass", "rmTopRightGroup", "rmBottomLeftHud",
    "rmCleanPanel", "rmBottomTabBar", "rmLayerModal",
    "rmSearchOverlayScreen", "rmSearchScreenCustomStyle",
    "rmNavCompleteBtn", "rmRoutePatternBar",
    "rmJutakuDrawBanner", "rmJutakuInputOverlay", "rmMyTakuhaiModal",
    "rmJutakuStampLayer", "rmPinManagerModal"
  ].forEach(id => {
    const old = document.getElementById(id);
    if (old) old.remove();
  });

  let isJutakuOn = false;
  let isTrafficOn = false;
  let mapThemeMode = "auto";
  let routeCandidates = [];
  let selectedCandidateIdx = 0;

  function normalizeSearchStr(str) {
    return String(str || "")
      .replace(/[！-～]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
      .replace(/[ー－―‐‑–—]/g, "-")
      .replace(/[\s ]+/g, "")
      .toLowerCase();
  }

  function detectStaffContext() {
    let activeCode = "";
    let activeName = "";
    const codeSet = new Set();

    const varCandidates = [
      window.currentStaffCode, window.loggedInStaffCode, window.currentUserCode,
      window.staffCode, window.empCode, window.employeeCode, window.loginCode,
      window.currentUser && (window.currentUser.code || window.currentUser.staffCode || window.currentUser.id),
      window.currentStaff && (window.currentStaff.code || window.currentStaff.id)
    ];
    for (const v of varCandidates) {
      if (v !== undefined && v !== null && String(v).trim() !== "" && String(v).trim() !== "undefined") {
        activeCode = String(v).trim();
        break;
      }
    }

    const selEls = document.querySelectorAll("select, [data-staff-code], #currentStaffBadge, #staffSelect, #loginStaffSelect, #staffCodeSelect");
    selEls.forEach(el => {
      if (el.tagName === "SELECT") {
        const idOrCls = `${el.id} ${el.className}`.toLowerCase();
        if (idOrCls.includes("staff") || idOrCls.includes("emp") || idOrCls.includes("code") || idOrCls.includes("driver")) {
          Array.from(el.options).forEach(opt => {
            const val = String(opt.value || "").trim();
            if (val && val !== "all" && val !== "全員") codeSet.add(val);
          });
          if (!activeCode && el.value && el.value !== "all" && el.value !== "全員") {
            activeCode = String(el.value).trim();
            activeName = el.options[el.selectedIndex] ? el.options[el.selectedIndex].textContent.trim() : "";
          }
        }
      } else if (el.dataset && el.dataset.staffCode) {
        codeSet.add(el.dataset.staffCode);
        if (!activeCode) activeCode = el.dataset.staffCode;
      }
    });

    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || k.startsWith("rm_")) continue;
        const kl = k.toLowerCase();
        const raw = localStorage.getItem(k);
        if (!raw) continue;

        if (kl.includes("staff") || kl.includes("emp") || kl.includes("code") || kl.includes("login") || kl.includes("user")) {
          if (raw.startsWith("{")) {
            const obj = JSON.parse(raw);
            const c = obj.code || obj.staffCode || obj.empCode || obj.employeeCode || obj.id;
            if (c) {
              codeSet.add(String(c));
              if (!activeCode && (kl.includes("current") || kl.includes("login") || kl.includes("active") || kl.includes("user"))) {
                activeCode = String(c);
                activeName = obj.name || obj.staffName || "";
              }
            }
          } else if (raw.startsWith("[")) {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr)) {
              arr.forEach(item => {
                if (typeof item === "string" || typeof item === "number") {
                  codeSet.add(String(item));
                } else if (item && typeof item === "object") {
                  const c = item.code || item.staffCode || item.empCode || item.id;
                  if (c) codeSet.add(String(c));
                }
              });
            }
          } else if (raw.length <= 24 && !raw.includes(" ")) {
            if (!activeCode && (kl.includes("current") || kl.includes("login") || kl.includes("selected") || kl.includes("active") || kl.includes("code"))) {
              activeCode = raw.trim();
            }
            codeSet.add(raw.trim());
          }
        }
      }
    } catch (e) {}

    if (typeof savedPins !== "undefined" && Array.isArray(savedPins)) {
      savedPins.forEach(p => {
        if (!p) return;
        const nm = String(p.name || "");
        if (nm.includes("STAFF") || nm.includes("EMP") || nm.includes("CODE")) {
          try {
            const parsed = JSON.parse(p.memo || "[]");
            if (Array.isArray(parsed)) {
              parsed.forEach(x => {
                const c = typeof x === "object" ? (x.code || x.id) : x;
                if (c) codeSet.add(String(c));
              });
            }
          } catch (e) {}
        }
        const m = String(p.memo || "").match(/担当[:：]\s*([A-Za-z0-9\-_]+)/);
        if (m && m[1] && m[1] !== "全員") codeSet.add(m[1]);
      });
    }

    if (activeCode) codeSet.add(activeCode);
    return {
      activeCode,
      activeName,
      codes: Array.from(codeSet)
    };
  }

  let currentEmpId = localStorage.getItem("rm_employee_id") || "";
  let manualOverrideEmp = false;
  let deliveryLogs = JSON.parse(localStorage.getItem("rm_daily_delivery_logs_v1") || "[]");

  function syncEmployeeFromApp() {
    const ctx = detectStaffContext();
    if (!manualOverrideEmp && ctx.activeCode && ctx.activeCode !== currentEmpId) {
      currentEmpId = ctx.activeCode;
      localStorage.setItem("rm_employee_id", currentEmpId);
    }
    if (!currentEmpId) {
      currentEmpId = ctx.codes[0] || "未ログイン";
    }
    return ctx;
  }

  let rawBuildings = JSON.parse(localStorage.getItem("rm_jutaku_buildings_v1") || "[]");
  let jutakuBuildings = rawBuildings.map(b => {
    const lng = typeof b.lng === "number" ? b.lng : (b.center ? b.center[0] : (b.coords && b.coords[0] ? b.coords[0][0] : 0));
    const lat = typeof b.lat === "number" ? b.lat : (b.center ? b.center[1] : (b.coords && b.coords[0] ? b.coords[0][1] : 0));
    return {
      id: b.id || Date.now() + Math.random(),
      name: b.name || "",
      banchi: b.banchi || "",
      area: b.area || "",
      size: b.size || "md",
      lng,
      lat
    };
  }).filter(b => b.lng !== 0 && b.lat !== 0);

  let isJutakuPlacing = false;
  let isFineTuneMode = false;
  let editingBuildingId = null;
  let pendingCoord = null;
  let selectedStampSize = "md";
  let mgrActiveTab = "pins";
  let _jutakuSyncRunning = false;
  let _jutakuSyncQueued = false;

  async function syncJutakuStampsToGas() {
    if (typeof GAS_URL === "undefined") return;
    if (_jutakuSyncRunning) {
      _jutakuSyncQueued = true;
      return;
    }
    _jutakuSyncRunning = true;
    window._lastJutakuSaveTs = Date.now();
    try {
      await fetch(GAS_URL, {
        method: "POST",
        body: JSON.stringify({
          action: "save",
          id: "shared_jutaku_stamps_v1",
          lat: "0",
          lng: "0",
          name: JUTAKU_STAMP_PIN_NAME,
          memo: JSON.stringify(jutakuBuildings),
          staff: (typeof currentUser !== "undefined" && currentUser) ? currentUser : "staff",
          updated: new Date().toLocaleString("ja-JP")
        })
      });
    } catch (e) {} finally {
      window._lastJutakuSaveTs = Date.now();
      _jutakuSyncRunning = false;
      if (_jutakuSyncQueued) {
        _jutakuSyncQueued = false;
        syncJutakuStampsToGas();
      }
    }
  }

  function saveJutakuStamps() {
    window._lastJutakuSaveTs = Date.now();
    localStorage.setItem("rm_jutaku_buildings_v1", JSON.stringify(jutakuBuildings));
    syncJutakuStampsToGas();
  }

  window.rmApplySharedJutakuStamps = function(parsedStamps) {
    if (!Array.isArray(parsedStamps)) return;
    if (_jutakuSyncRunning || _jutakuSyncQueued || isJutakuPlacing) return;
    const recentlySavedLocal = window._lastJutakuSaveTs && (Date.now() - window._lastJutakuSaveTs < 20000);
    if (recentlySavedLocal) return;

    if (!window._jutakuInitialMerged && jutakuBuildings.length > 0) {
      window._jutakuInitialMerged = true;
      const existingIds = new Set(parsedStamps.map(s => String(s.id)));
      const localOnly = jutakuBuildings.filter(b => !existingIds.has(String(b.id)));
      if (localOnly.length > 0) {
        jutakuBuildings = parsedStamps.concat(localOnly);
        saveJutakuStamps();
      } else {
        jutakuBuildings = parsedStamps;
        localStorage.setItem("rm_jutaku_buildings_v1", JSON.stringify(jutakuBuildings));
      }
    } else {
      window._jutakuInitialMerged = true;
      jutakuBuildings = parsedStamps;
      localStorage.setItem("rm_jutaku_buildings_v1", JSON.stringify(jutakuBuildings));
    }
    renderJutakuStampElements();
  };

  window.rmPushLocalJutakuStamps = function() {
    if (jutakuBuildings.length > 0) {
      window._jutakuInitialMerged = true;
      syncJutakuStampsToGas();
    }
  };

  async function resolveAreaName(lng, lat) {
    let gsiTown = "";
    try {
      const res = await fetch(`https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress?lat=${lat}&lon=${lng}`);
      const json = await res.json();
      if (json && json.results && json.results.lv01Nm) {
        gsiTown = String(json.results.lv01Nm).trim();
      }
    } catch (e) {}

    try {
      const nomRes = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=ja`);
      const nomJson = await nomRes.json();
      if (nomJson && nomJson.address) {
        const a = nomJson.address;
        const pref = a.province || a.state || "";
        const county = a.county || "";
        const city = a.city || a.town || a.village || "";
        const sub = a.quarter || a.neighbourhood || a.suburb || gsiTown || "";
        const full = `${pref}${county}${city}${sub}`.trim();
        if (full) return full;
      }
    } catch (e) {}

    if (gsiTown) return gsiTown;

    if (typeof savedPins !== "undefined" && Array.isArray(savedPins)) {
      let nearestAddr = "";
      let minD = 0.005;
      savedPins.forEach(p => {
        if (!p || String(p.name || "").startsWith("__")) return;
        const meta = typeof parsePinExtra === "function" ? parsePinExtra(p.memo) : {};
        const addrCand = String(meta.address || "").trim();
        if (!addrCand) return;
        const d = Math.hypot((p.lng - lng), (p.lat - lat));
        if (d < minD) { minD = d; nearestAddr = addrCand; }
      });
      if (nearestAddr) {
        return nearestAddr.replace(/[0-9０-９\-ー－―‐]+.*$/, "").trim();
      }
    }

    return "";
  }

  async function backfillMissingAreas() {
    let updated = false;
    for (const b of jutakuBuildings) {
      if (!b.area) {
        const area = await resolveAreaName(b.lng, b.lat);
        if (area) {
          b.area = area;
          updated = true;
        }
      }
    }
    if (updated) saveJutakuStamps();
  }

  function getTodayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function recordDeliveryCompletion(targetLabel) {
    syncEmployeeFromApp();
    const today = getTodayStr();
    const nowTime = new Date().toTimeString().slice(0, 5);
    deliveryLogs.unshift({
      id: Date.now(),
      date: today,
      time: nowTime,
      empId: currentEmpId || "未ログイン",
      label: targetLabel || "配達完了"
    });
    localStorage.setItem("rm_daily_delivery_logs_v1", JSON.stringify(deliveryLogs));
  }

  function checkIsAdminMode() {
    if (typeof isAdmin !== "undefined" && isAdmin) return true;
    const trackerBtn = document.getElementById("adminStaffTrackerBtn");
    if (trackerBtn && trackerBtn.style.display !== "none" && trackerBtn.style.display !== "") return true;
    const adminBar = document.getElementById("adminDispatchControlBar");
    if (adminBar && adminBar.style.display !== "none" && adminBar.style.display !== "") return true;
    return false;
  }

  document.querySelectorAll("#rightMapStack button").forEach(btn => {
    const id = (btn.id || "").toLowerCase();
    const title = (btn.title || btn.getAttribute("aria-label") || "");
    if (id.includes("sat") || title.includes("衛星") || btn.innerHTML.includes("🛰")) {
      btn.style.setProperty("display", "none", "important");
    }
  });

  const extraStyle = document.createElement("style");
  extraStyle.id = "rmSearchScreenCustomStyle";
  extraStyle.textContent = `
    #rmSearchOverlayScreen {
      position: fixed !important; inset: 0 !important;
      width: 100% !important; height: 100% !important;
      z-index: 9900 !important; background: #ffffff !important;
      display: none; flex-direction: column;
      padding-top: calc(env(safe-area-inset-top, 12px) + 10px);
      pointer-events: auto !important;
    }
    .rm-so-top { display: flex; align-items: center; gap: 8px; padding: 0 12px 12px; }
    .rm-so-side-btn {
      width: 38px; height: 38px; border: none; background: none;
      font-size: 26px; font-weight: 600; color: #1e293b;
      display: flex; align-items: center; justify-content: center;
      cursor: pointer; padding: 0; flex-shrink: 0;
    }
    .rm-so-pill {
      flex: 1; display: flex; align-items: center; gap: 8px;
      border: 1.5px solid #cbd5e1; border-radius: 24px;
      height: 44px; padding: 0 14px; background: #ffffff;
      box-shadow: 0 1px 4px rgba(0,0,0,0.04);
    }
    .rm-so-pill input {
      flex: 1; border: none; background: transparent;
      font-size: 16px; font-weight: 600; color: #0f172a; outline: none; min-width: 0;
    }
    .rm-so-4grid {
      display: grid; grid-template-columns: repeat(4, 1fr);
      padding: 8px 16px 14px; border-bottom: 1px solid #f1f5f9; text-align: center;
    }
    .rm-so-qbtn {
      background: none; border: none; display: flex; flex-direction: column;
      align-items: center; gap: 6px; cursor: pointer; padding: 6px 4px;
    }
    .rm-so-qbtn span { font-size: 11px; font-weight: 800; color: #1e293b; }
    .rm-so-body { flex: 1; overflow-y: auto; padding: 14px 20px; }
    .rm-so-hist-head {
      display: flex; justify-content: space-between; align-items: center;
      font-size: 14px; font-weight: 900; color: #0f172a; margin-bottom: 10px;
    }
    .rm-so-hist-item {
      display: flex; align-items: center; justify-content: space-between;
      padding: 13px 2px; border-bottom: 1px solid #f1f5f9;
      font-size: 15px; font-weight: 700; color: #1e293b; cursor: pointer;
    }
    .rm-so-hit-badge {
      display: inline-block;
      background: #f0fdfa;
      color: #0d9488;
      border: 1px solid #99f6e4;
      font-size: 11px;
      font-weight: 900;
      padding: 2px 7px;
      border-radius: 6px;
      margin-right: 6px;
    }
  `;
  document.head.appendChild(extraStyle);

  function setSatelliteOnlyMode(enable) {
    document.body.classList.toggle("satellite-mode", enable);
    if (typeof map === "undefined" || !map || !map.isStyleLoaded()) return;

    if (!map.getSource("rm-gsi-aerial")) {
      map.addSource("rm-gsi-aerial", {
        type: "raster",
        tiles: ["https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg"],
        tileSize: 256,
        attribution: "国土地理院"
      });
      const layers = map.getStyle().layers || [];
      const firstLabel = layers.find(l => l.type === "symbol");
      map.addLayer({
        id: "rm-gsi-aerial-layer",
        type: "raster",
        source: "rm-gsi-aerial",
        layout: { visibility: "none" }
      }, firstLabel ? firstLabel.id : undefined);
    }
    map.setLayoutProperty("rm-gsi-aerial-layer", "visibility", enable ? "visible" : "none");
  }

  const stampLayer = document.createElement("div");
  stampLayer.id = "rmJutakuStampLayer";
  document.body.appendChild(stampLayer);

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderJutakuStampElements() {
    stampLayer.innerHTML = "";
    jutakuBuildings.forEach(b => {
      const el = document.createElement("div");
      const szCls = b.size === "sm" ? "sz-sm" : (b.size === "lg" ? "sz-lg" : "");
      el.className = `rm-jutaku-stamp ${szCls}`.trim();
      el.dataset.sid = String(b.id);
      el.innerHTML = `
        ${b.name ? `<span class="rm-js-name">${escapeHtml(b.name)}</span>` : ""}
        ${b.banchi ? `<span class="rm-js-banchi">${escapeHtml(b.banchi)}</span>` : ""}
      `;

      let startX = 0, startY = 0, moved = false, dragging = false;

      const canEditStampNow = () => Boolean(isFineAdjustMode || isFineTuneMode);

      const onStart = (clientX, clientY) => {
        if (!canEditStampNow()) return;
        startX = clientX;
        startY = clientY;
        moved = false;
        dragging = true;
        el.classList.add("dragging");
      };

      const onMove = (clientX, clientY) => {
        if (!dragging || !canEditStampNow() || typeof map === "undefined" || !map) return;
        const dx = clientX - startX;
        const dy = clientY - startY;
        if (Math.hypot(dx, dy) > 4) moved = true;
        if (moved) {
          const lngLat = map.unproject([clientX, clientY]);
          b.lng = lngLat.lng;
          b.lat = lngLat.lat;
          updateJutakuStampPositions();
        }
      };

      const onEnd = (e) => {
        if (!dragging) return;
        dragging = false;
        el.classList.remove("dragging");
        if (!canEditStampNow()) return;
        if (moved) {
          saveJutakuStamps();
          if (typeof showLiveToast === "function") showLiveToast("📍 スタンプ位置を保存しました");
        } else {
          if (e) e.stopPropagation();
          if (!isJutakuPlacing) {
            openJutakuInputModal([b.lng, b.lat], b);
          }
        }
      };

      el.addEventListener("touchstart", (e) => {
        if (!canEditStampNow() || e.touches.length !== 1) return;
        e.stopPropagation();
        onStart(e.touches[0].clientX, e.touches[0].clientY);
      }, { passive: true });

      el.addEventListener("touchmove", (e) => {
        if (!dragging || !canEditStampNow() || e.touches.length !== 1) return;
        e.preventDefault();
        e.stopPropagation();
        onMove(e.touches[0].clientX, e.touches[0].clientY);
      }, { passive: false });

      el.addEventListener("touchend", (e) => {
        if (!canEditStampNow()) return;
        onEnd(e);
      });

      el.addEventListener("click", (e) => {
        if (!canEditStampNow() || moved) return;
        e.stopPropagation();
        if (!isJutakuPlacing) {
          openJutakuInputModal([b.lng, b.lat], b);
        }
      });

      stampLayer.appendChild(el);
    });
    updateJutakuStampPositions();
  }

  function updateJutakuStampPositions() {
    if (!isJutakuOn || typeof map === "undefined" || !map) return;
    const z = map.getZoom();
    if (z < 15.2) {
      stampLayer.style.visibility = "hidden";
      return;
    }
    stampLayer.style.visibility = "visible";

    const scale = z < 16.5 ? 0.85 : (z > 18.2 ? 1.15 : 1.0);
    const w = window.innerWidth;
    const h = window.innerHeight;

    const nodes = stampLayer.children;
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const b = jutakuBuildings[i];
      if (!b) continue;
      const pt = map.project([b.lng, b.lat]);
      if (pt.x < -120 || pt.x > w + 120 || pt.y < -80 || pt.y > h + 80) {
        el.style.display = "none";
      } else {
        el.style.display = "block";
        el.style.transform = `translate(${pt.x}px, ${pt.y}px) translate(-50%, -50%) scale(${scale})`;
      }
    }
  }

  function applyMapTheme() {
    const isNavigating = document.body.classList.contains("nav-active");
    const useNight = mapThemeMode === "night" || (mapThemeMode === "auto" && isNavigating);
    document.body.classList.toggle("map-theme-night", useNight);

    if (typeof map !== "undefined" && map && map.isStyleLoaded()) {
      if (map.getLayer("rm-dark-osm-layer")) map.removeLayer("rm-dark-osm-layer");
      if (map.getSource("rm-dark-osm")) map.removeSource("rm-dark-osm");

      if (map.getLayer("custom-roads-fill")) {
        map.setPaintProperty("custom-roads-fill", "line-color", useNight ? "#64748b" : "#ffffff");
      }
      if (map.getLayer("custom-roads-casing")) {
        map.setPaintProperty("custom-roads-casing", "line-color", useNight ? "#94a3b8" : "#c8c4bc");
      }
      if (map.getLayer("custom-buildings-fill")) {
        map.setPaintProperty("custom-buildings-fill", "fill-color", useNight ? "#334155" : ["coalesce", ["get", "color"], "#e2e8f0"]);
      }
    }
  }

  /* =========================================================
     ピン・配達リスト・建物・付箋・標識 確実削除エンジン
     ========================================================= */
  function ensurePinUids() {
    if (typeof savedPins === "undefined" || !Array.isArray(savedPins)) return;
    let changed = false;
    savedPins.forEach((p, idx) => {
      if (!p) return;
      if (!p._rmUid) {
        p._rmUid = p.id !== undefined && p.id !== null && String(p.id) !== ""
          ? String(p.id)
          : `rmp_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
        changed = true;
      }
    });
    if (changed && typeof savePinsToStorage === "function") {
      try { savePinsToStorage(); } catch (e) {}
    }
  }

  const _deletedPinBlockMap = new Map();

  function markPinDeletedLocally(id) {
    if (id !== undefined && id !== null && String(id) !== "") {
      _deletedPinBlockMap.set(String(id), Date.now());
    }
  }

  function sendPinDeleteToGas(id) {
    if (!id || typeof GAS_URL === "undefined") return;
    markPinDeletedLocally(id);
    window._rmGasPosting = true;
    window._rmLastGasPostAt = Date.now();
    fetch(GAS_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "delete", id: String(id) })
    })
      .then((res) => res.text())
      .then((txt) => console.log("[GAS delete応答]", txt))
      .catch((err) => {
        console.error("[GAS delete失敗]", err);
        if (typeof showLiveToast === "function") showLiveToast("⚠️ ドライブへの削除反映に失敗しました");
      })
      .finally(() => {
        window._rmLastGasPostAt = Date.now();
        window._rmGasPosting = false;
      });
  }

  function syncAllPinViews(syncAnnos = false) {
    if (typeof renderPinsOnMap === "function") renderPinsOnMap();
    const countEl = document.getElementById("pinCount");
    if (countEl && typeof savedPins !== "undefined") countEl.textContent = savedPins.length;
    if (typeof renderAnnotations === "function") renderAnnotations();
    if (syncAnnos && typeof syncAnnotationsToGas === "function") {
      window._lastAnnoSaveTs = Date.now();
      syncAnnotationsToGas();
    }
  }

  function deletePinByRef(uidOrId, fallbackName) {
    if (typeof savedPins === "undefined" || !Array.isArray(savedPins)) return false;
    ensurePinUids();
    let idx = savedPins.findIndex(p => p && (
      (uidOrId && (String(p._rmUid) === String(uidOrId) || String(p.id) === String(uidOrId)))
    ));
    if (idx < 0 && fallbackName) {
      idx = savedPins.findIndex(p => p && !String(p.name || "").startsWith("__") && String(p.name).trim() === String(fallbackName).trim());
    }
    if (idx >= 0) {
      const removed = savedPins.splice(idx, 1)[0];
      if (removed && removed.id) sendPinDeleteToGas(removed.id);
      syncAllPinViews(false);
      return true;
    }
    return false;
  }

  function deleteAllDeliveryPins(onlyCompleted) {
    if (typeof savedPins === "undefined" || !Array.isArray(savedPins)) return 0;
    const before = savedPins.length;
    for (let i = savedPins.length - 1; i >= 0; i--) {
      const p = savedPins[i];
      if (!p || String(p.name || "").startsWith("__")) continue;
      if (onlyCompleted) {
        const m = typeof parsePinExtra === "function" ? parsePinExtra(p.memo) : {};
        if (!m.completed && !String(p.memo || "").includes("[DONE]")) continue;
      }
      const removed = savedPins.splice(i, 1)[0];
      if (removed && removed.id) sendPinDeleteToGas(removed.id);
    }
    const removedCount = before - savedPins.length;
    if (removedCount > 0) {
      syncAllPinViews(false);
    }
    return removedCount;
  }

  function getItemSampleCoords(item) {
    if (!item || typeof item !== "object") return [];
    const pts = [];
    const lng = item.lng ?? item.lon ?? item.longitude;
    const lat = item.lat ?? item.latitude;
    if (typeof lng === "number" && typeof lat === "number") pts.push([lng, lat]);
    if (Array.isArray(item.coord) && item.coord.length >= 2) pts.push([Number(item.coord[0]), Number(item.coord[1])]);
    if (Array.isArray(item.center) && item.center.length >= 2) pts.push([Number(item.center[0]), Number(item.center[1])]);
    if (Array.isArray(item.coords)) {
      item.coords.forEach(c => {
        if (Array.isArray(c) && c.length >= 2) pts.push([Number(c[0]), Number(c[1])]);
        else if (c && typeof c === "object" && typeof c.lng === "number") pts.push([c.lng, c.lat]);
      });
    }
    if (Array.isArray(item.points)) {
      item.points.forEach(c => {
        if (Array.isArray(c) && c.length >= 2) pts.push([Number(c[0]), Number(c[1])]);
      });
    }
    if (item.geometry && Array.isArray(item.geometry.coordinates)) {
      const flat = item.geometry.coordinates.flat(2);
      for (let i = 0; i + 1 < flat.length; i += 2) {
        if (typeof flat[i] === "number" && typeof flat[i + 1] === "number") {
          pts.push([flat[i], flat[i + 1]]);
        }
      }
    }
    if (pts.length > 1) {
      let sx = 0, sy = 0;
      pts.forEach(p => { sx += p[0]; sy += p[1]; });
      pts.push([sx / pts.length, sy / pts.length]);
    }
    return pts;
  }

  function eraseItemAtScreenPoint(point, lngLat) {
    if (typeof map === "undefined" || !map) return false;
    const tapPt = point || map.project([lngLat.lng, lngLat.lat]);
    let removedSomething = false;

    // 1. 住宅地図 文字スタンプ
    let nearStampIdx = -1;
    let minStampPx = 44;
    jutakuBuildings.forEach((b, i) => {
      const pt = map.project([b.lng, b.lat]);
      const d = Math.hypot(pt.x - tapPt.x, pt.y - tapPt.y);
      if (d < minStampPx) { minStampPx = d; nearStampIdx = i; }
    });
    if (nearStampIdx >= 0) {
      const removed = jutakuBuildings.splice(nearStampIdx, 1)[0];
      saveJutakuStamps();
      renderJutakuStampElements();
      if (typeof showLiveToast === "function") showLiveToast(`🗑 文字スタンプ「${removed.name || removed.banchi}」を削除しました`);
      return true;
    }

    // 2. 登録済み配達ピン
    if (typeof savedPins !== "undefined" && Array.isArray(savedPins)) {
      ensurePinUids();
      let hitPin = null;
      let bestPinPx = 46;
      savedPins.forEach(p => {
        if (!p || String(p.name || "").startsWith("__")) return;
        const lng = p.lng ?? p.lon;
        const lat = p.lat;
        if (typeof lng === "number" && typeof lat === "number") {
          const pt = map.project([lng, lat]);
          const d = Math.hypot(pt.x - tapPt.x, pt.y - tapPt.y);
          if (d < bestPinPx) { bestPinPx = d; hitPin = p; }
        }
      });
      if (hitPin) {
        deletePinByRef(hitPin._rmUid, hitPin.name);
        if (typeof showLiveToast === "function") showLiveToast(`🗑 「${hitPin.name}」を削除しました`);
        return true;
      }

      // 3. 付箋・建物・標識・道路・速度ゾーン（mapAnnotations）
      if (typeof mapAnnotations !== "undefined" && Array.isArray(mapAnnotations)) {
        let hitIdx = -1;
        let bestPx = 54;
        mapAnnotations.forEach((item, idx) => {
          const pts = getItemSampleCoords(item);
          pts.forEach(c => {
            const pt = map.project(c);
            const d = Math.hypot(pt.x - tapPt.x, pt.y - tapPt.y);
            if (d < bestPx) { bestPx = d; hitIdx = idx; }
          });
        });
        if (hitIdx >= 0) {
          mapAnnotations.splice(hitIdx, 1);
          syncAllPinViews(true);
          removedSomething = true;
        }
      }
    }

    // 4. DOMマーカー（標識・付箋・ピンマーカー等）
    document.querySelectorAll(".maplibregl-marker").forEach(mk => {
      const rect = mk.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      if (Math.hypot(cx - tapPt.x, cy - tapPt.y) < 44) {
        mk.remove();
        removedSomething = true;
      }
    });

  // 5. MapLibreレイヤー上のカスタム建物・付箋・アイコン（queryRenderedFeatures）
    if (!removedSomething && typeof map.queryRenderedFeatures === "function") {
      const bbox = [[tapPt.x - 16, tapPt.y - 16], [tapPt.x + 16, tapPt.y + 16]];
      const feats = map.queryRenderedFeatures(bbox) || [];
      const customFeat = feats.find(f => f && f.layer && /custom|anno|sticky|speed|sign|building|stamp|pin/i.test(f.layer.id));
      if (customFeat && typeof savedPins !== "undefined" && Array.isArray(savedPins)) {
        const fId = customFeat.properties && (customFeat.properties.id || customFeat.properties._id);
        for (const p of savedPins) {
          if (!p || !p.name || !String(p.name || "").startsWith("__")) continue;
          try {
            const arr = JSON.parse(p.memo || "[]");
            if (Array.isArray(arr) && arr.length > 0) {
              const beforeLen = arr.length;
              const filtered = fId !== undefined
                ? arr.filter(x => String(x.id) !== String(fId))
                : arr;
              if (filtered.length < beforeLen) {
                p.memo = JSON.stringify(filtered);
                syncAllPinViews();
                removedSomething = true;
                break;
              }
            }
          } catch (e) {}
        }
      }
    }

    if (removedSomething && typeof showLiveToast === "function") {
      showLiveToast("🗑 タップしたピン・建物・付箋・標識を削除しました");
    }
    return removedSomething;
  }
  /* =========================================================
     既存シート（ピン詳細・配達リスト）への削除ボタン自動注入
     ========================================================= */
  function injectDeleteControlsToSheets() {
    if (typeof savedPins === "undefined" || !Array.isArray(savedPins)) return;
    ensurePinUids();

    // A. ピン詳細シートの「閉じる」横に「🗑 削除」注入
    const allBtns = Array.from(document.querySelectorAll("button"));
    const closeBtn = allBtns.find(b => b.textContent.trim() === "閉じる" && b.offsetParent !== null);
    if (closeBtn) {
      const btnRow = closeBtn.parentElement;
      if (btnRow && !btnRow.querySelector(".rm-pin-sheet-del-btn")) {
        const sheetRoot = btnRow.closest(".modal-sheet, [id*='Sheet'], [id*='Modal'], div[style*='fixed']") || btnRow.parentElement;
        const sheetText = sheetRoot ? sheetRoot.textContent : "";
        const matchedPin = savedPins.find(p => p && !String(p.name || "").startsWith("__") && p.name && sheetText.includes(p.name));
        if (matchedPin) {
          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "rm-pin-sheet-del-btn";
          delBtn.textContent = "🗑 削除";
          delBtn.style.cssText = "border:none;background:#fee2e2;color:#dc2626;border-radius:12px;padding:10px 12px;font-size:13px;font-weight:900;cursor:pointer;white-space:nowrap;";
          delBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            if (confirm(`「${matchedPin.name}」を削除しますか？`)) {
              deletePinByRef(matchedPin._rmUid, matchedPin.name);
              closeBtn.click();
              if (typeof showLiveToast === "function") showLiveToast(`🗑 「${matchedPin.name}」を削除しました`);
            }
          });
          btnRow.insertBefore(delBtn, closeBtn.nextSibling);
        }
      }
    }

    // B. 「配達リスト」シートへの全消去ボタン＆各行の個別削除ボタン注入
    const headings = Array.from(document.querySelectorAll("h1, h2, h3, div, span"));
    const listTitleEl = headings.find(el => {
      if (el.offsetParent === null || el.children.length > 0) return false;
      const t = el.textContent.trim();
      return t === "配達リスト" || t.startsWith("配達リスト（") || t === "配達状況一覧";
    });

 　　if (listTitleEl) {
      const sheetContainer = listTitleEl.closest(".modal-sheet, [id*='Sheet'], [id*='Modal'], div[style*='fixed']") || listTitleEl.parentElement.parentElement;
      if (sheetContainer) {
        const naviBtns = Array.from(sheetContainer.querySelectorAll("button")).filter(b => b.textContent.includes("ナビ"));
        const normalPins = savedPins.filter(p => p && !String(p.name || "").startsWith("__"));

        naviBtns.forEach((navBtn, rowIdx) => {
          const rowEl = navBtn.closest("div[style*='flex'], li, .pin-item, .list-item") || navBtn.parentElement;
          if (!rowEl || rowEl.querySelector(".rm-list-item-del-btn")) return;

          const rowTxt = rowEl.textContent || "";
          const numMatch = rowTxt.match(/^\s*(\d+)\./);
          const pinIdx = numMatch ? (Number(numMatch[1]) - 1) : rowIdx;
          const targetPin = normalPins[pinIdx] || normalPins.find(p => p.name && rowTxt.includes(p.name));

          const rowDelBtn = document.createElement("button");
          rowDelBtn.type = "button";
          rowDelBtn.className = "rm-list-item-del-btn";
          rowDelBtn.textContent = "🗑";
          rowDelBtn.title = "この項目を削除";
          rowDelBtn.style.cssText = "margin-left:6px;border:none;background:#fee2e2;color:#dc2626;border-radius:999px;width:30px;height:30px;font-size:13px;font-weight:900;cursor:pointer;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;";
          rowDelBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const label = targetPin ? targetPin.name : "この項目";
            if (!confirm(`「${label}」をリストから削除しますか？`)) return;
            if (targetPin) {
              deletePinByRef(targetPin._rmUid, targetPin.name);
            } else {
              deletePinByRef(null, rowTxt.replace(/^\s*\d+\.\s*/, "").replace(/全員.*$/, "").trim());
            }
            rowEl.remove();
            if (typeof showLiveToast === "function") showLiveToast(`🗑 「${label}」を削除しました`);
          });

          navBtn.parentElement.insertBefore(rowDelBtn, navBtn.nextSibling);
        });
      }
    }
  }

  /* =========================================================
     左上コンパス & 右上コントロール（レイヤー・住宅地図のみ）
     ========================================================= */
  const compass = document.createElement("div");
  compass.id = "rmTopLeftCompass";
  compass.innerHTML = `<span class="n-txt">N</span><span class="n-arr" id="rmCompassArr">▲</span>`;
  compass.addEventListener("click", () => {
    if (typeof map !== "undefined" && map) map.easeTo({ bearing: 0, pitch: 0, duration: 300 });
  });
  document.body.appendChild(compass);

  const topRight = document.createElement("div");
  topRight.id = "rmTopRightGroup";
  topRight.innerHTML = `
    <button type="button" id="rmLayerOpenBtn" class="rm-circle-white" title="レイヤー・微調整・削除">
      <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="#0f172a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
        <polyline points="2 12 12 17 22 12"></polyline>
        <polyline points="2 17 12 22 22 17"></polyline>
      </svg>
    </button>
    <button type="button" id="rmJutakuBtn" class="rm-circle-white rm-jutaku-btn">
      <span>住宅<br>地図</span>
      <span id="rmJutakuState" style="font-size:10px;margin-top:1px;">OFF</span>
    </button>
    <button type="button" id="rmJutakuQuickAddBtn" class="rm-jutaku-add-pill">＋ 番地登録</button>
  `;
  document.body.appendChild(topRight);

let continuousRegCount = 0;

  const drawBanner = document.createElement("div");
  drawBanner.id = "rmJutakuDrawBanner";
  drawBanner.innerHTML = `
    <div class="rm-jdb-msg" id="rmJdbMsg">連続登録中：建物の位置をタップ</div>
    <div class="rm-jdb-actions">
      <button type="button" class="rm-jdb-btn list" id="rmJdbOpenMgrBtn" style="display:none;">一覧管理</button>
      <button type="button" class="rm-jdb-btn cancel" id="rmJdbCancelBtn" style="background:#0d9488;color:#ffffff;">保存して終了</button>
    </div>
  `;
  document.body.appendChild(drawBanner);

  const inputOverlay = document.createElement("div");
  inputOverlay.id = "rmJutakuInputOverlay";
  inputOverlay.innerHTML = `
    <div class="rm-ji-card">
      <div style="font-size:16px;font-weight:900;color:#0f172a;margin-bottom:6px;">番地・表札スタンプ登録</div>
      <div id="rmJiAutoAddrBadge" style="font-size:12px;font-weight:800;color:#0d9488;background:#f0fdfa;border:1px solid #99f6e4;border-radius:8px;padding:6px 10px;margin-bottom:10px;">📍 住所を自動取得中...</div>
      <label style="font-size:12px;font-weight:800;color:#475569;">番地・号（赤紫文字）</label>
      <input type="text" id="rmJiBanchi" class="rm-ji-input" placeholder="例: 51-1 / 208-42" />
      <label style="font-size:12px;font-weight:800;color:#475569;">アパート名・建物名・表札（黒文字・任意）</label>
      <input type="text" id="rmJiName" class="rm-ji-input" placeholder="例: Wood Maison I / 鈴木" />

      <div id="rmJiNudgeSection" style="display:none;">
        <label style="font-size:11px;font-weight:800;color:#475569;">位置の微調整（地図上で指ドラッグ移動も可）</label>
        <div class="rm-nudge-pad" style="margin-top:4px;">
          <button type="button" class="rm-nudge-btn" data-dlat="0.000012" data-dlng="0">↑ 上</button>
          <button type="button" class="rm-nudge-btn" data-dlat="-0.000012" data-dlng="0">↓ 下</button>
          <button type="button" class="rm-nudge-btn" data-dlat="0" data-dlng="-0.000015">← 左</button>
          <button type="button" class="rm-nudge-btn" data-dlat="0" data-dlng="0.000015">→ 右</button>
        </div>
      </div>

      <label style="font-size:11px;font-weight:800;color:#475569;">文字サイズ</label>
      <div style="display:flex;gap:6px;margin:4px 0 10px;" id="rmJiSizeRow">
        <button type="button" class="rm-sz-btn" data-sz="sm">小</button>
        <button type="button" class="rm-sz-btn active" data-sz="md">標準</button>
        <button type="button" class="rm-sz-btn" data-sz="lg">大</button>
      </div>

      <label style="font-size:11px;font-weight:800;color:#64748b;">検索用 住所・町名（自動入力・編集可）</label>
      <input type="text" id="rmJiArea" class="rm-ji-input" style="height:36px;font-size:12px;background:#f8fafc;" placeholder="自動取得中..." />
      <div style="display:flex;gap:8px;margin-top:4px;">
        <button type="button" id="rmJiDeleteBtn" style="display:none;border:none;background:#fee2e2;color:#dc2626;border-radius:12px;padding:10px 12px;font-size:13px;font-weight:900;cursor:pointer;">削除</button>
        <button type="button" id="rmJiCancelBtn" style="flex:1;border:none;background:#f1f5f9;color:#475569;border-radius:12px;padding:10px;font-size:13px;font-weight:900;cursor:pointer;">スキップ</button>
        <button type="button" id="rmJiSaveBtn" style="flex:1.5;border:none;background:#0d9488;color:#ffffff;border-radius:12px;padding:10px;font-size:13px;font-weight:900;cursor:pointer;">追加して次へ</button>
      </div>
    </div>
  `;
  document.body.appendChild(inputOverlay);

  inputOverlay.querySelectorAll(".rm-nudge-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      if (editingBuildingId === null) return;
      const target = jutakuBuildings.find(b => String(b.id) === String(editingBuildingId));
      if (!target) return;
      target.lat += Number(btn.dataset.dlat || 0);
      target.lng += Number(btn.dataset.dlng || 0);
      saveJutakuStamps();
      updateJutakuStampPositions();
    });
  });

  inputOverlay.querySelectorAll(".rm-sz-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      inputOverlay.querySelectorAll(".rm-sz-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      selectedStampSize = btn.dataset.sz;
    });
  });

  function updateJutakuBannerState() {
    const msgEl = document.getElementById("rmJdbMsg");
    const closeBtn = document.getElementById("rmJdbCancelBtn");
    if (isJutakuPlacing) {
      msgEl.textContent = continuousRegCount > 0
        ? `連続登録中（${continuousRegCount}件追加済）：次の建物をタップ`
        : "連続登録中：地図上の建物をタップしてください";
      closeBtn.textContent = "保存して終了";
      closeBtn.style.background = "#0d9488";
      closeBtn.style.color = "#ffffff";
    } else if (isFineTuneMode) {
      msgEl.textContent = "微調整中：ピン・建物・付箋・標識をタップで削除／スタンプは調整・削除";
      closeBtn.textContent = "終了";
      closeBtn.style.background = "#ef4444";
      closeBtn.style.color = "#ffffff";
    }
  }

  function startJutakuRegisterMode() {
    stopFineTuneMode();
    if (typeof closePlaceDetailSheet === "function") closePlaceDetailSheet(true);
    if (!isJutakuOn) {
      isJutakuOn = true;
      document.getElementById("rmJutakuBtn").classList.add("active");
      document.getElementById("rmJutakuState").textContent = "ON";
      document.body.classList.add("jutaku-map-on");
      updateJutakuStampPositions();
    }
    continuousRegCount = 0;
    isJutakuPlacing = true;
    window._rmBlockMapPin = true;
    document.getElementById("rmJdbOpenMgrBtn").style.display = "none";
    updateJutakuBannerState();
    drawBanner.style.display = "flex";
  }

  function stopJutakuRegisterMode(flushSave = false) {
    const wasPlacing = isJutakuPlacing;
    isJutakuPlacing = false;
    window._rmBlockMapPin = Boolean(isFineTuneMode);
    if (!isFineTuneMode) drawBanner.style.display = "none";
    if (wasPlacing && flushSave) {
      saveJutakuStamps();
      if (typeof showLiveToast === "function") {
        showLiveToast(`✅ 番地スタンプを保存しました（今回 ${continuousRegCount}件追加）`);
      }
    }
    continuousRegCount = 0;
  }

  function startFineTuneMode() {
    stopJutakuRegisterMode(false);
    if (typeof closePlaceDetailSheet === "function") closePlaceDetailSheet(true);
    isFineTuneMode = true;
    window._rmBlockMapPin = true;
    document.body.classList.add("rm-finetune-active");
    if (!isJutakuOn && jutakuBuildings.length > 0) {
      isJutakuOn = true;
      document.getElementById("rmJutakuBtn").classList.add("active");
      document.getElementById("rmJutakuState").textContent = "ON";
      document.body.classList.add("jutaku-map-on");
      updateJutakuStampPositions();
    }
    document.getElementById("rmJdbOpenMgrBtn").style.display = "inline-block";
    updateJutakuBannerState();
    drawBanner.style.display = "flex";
  }

  function stopFineTuneMode() {
    isFineTuneMode = false;
    window._rmBlockMapPin = Boolean(isJutakuPlacing);
    document.body.classList.remove("rm-finetune-active");
    document.getElementById("rmJdbOpenMgrBtn").style.display = "none";
    if (!isJutakuPlacing) drawBanner.style.display = "none";
  }

  async function openJutakuInputModal(coord, existingObj) {
    pendingCoord = coord;
    editingBuildingId = existingObj ? existingObj.id : null;
    document.getElementById("rmJiName").value = existingObj ? (existingObj.name || "") : "";
    document.getElementById("rmJiBanchi").value = existingObj ? (existingObj.banchi || "") : "";
    const areaInput = document.getElementById("rmJiArea");
    const addrBadge = document.getElementById("rmJiAutoAddrBadge");
    areaInput.value = existingObj ? (existingObj.area || "") : "";
    addrBadge.textContent = areaInput.value ? `📍 ${areaInput.value}` : "📍 住所を自動取得中...";
    document.getElementById("rmJiDeleteBtn").style.display = existingObj ? "block" : "none";
    document.getElementById("rmJiNudgeSection").style.display = existingObj ? "block" : "none";
    document.getElementById("rmJiSaveBtn").textContent = existingObj ? "保存して閉じる" : (isJutakuPlacing ? "追加して次へ" : "保存して表示");

    selectedStampSize = (existingObj && existingObj.size) ? existingObj.size : "md";
    inputOverlay.querySelectorAll(".rm-sz-btn").forEach(b => {
      b.classList.toggle("active", b.dataset.sz === selectedStampSize);
    });

    inputOverlay.style.display = "flex";
    if (!existingObj) setTimeout(() => document.getElementById("rmJiBanchi").focus(), 50);

    if (!areaInput.value && coord) {
      const detected = await resolveAreaName(coord[0], coord[1]);
      if (detected) {
        if (!areaInput.value) areaInput.value = detected;
        addrBadge.textContent = `📍 ${detected}`;
      } else {
        addrBadge.textContent = `📍 座標: ${coord[1].toFixed(5)}, ${coord[0].toFixed(5)}`;
      }
    }
  }

  function attachMapStampListeners() {
    if (typeof map === "undefined" || !map || map._rmStampHooked) return;
    map._rmStampHooked = true;

    map.on("move", updateJutakuStampPositions);
    map.on("zoom", updateJutakuStampPositions);
    map.on("rotate", updateJutakuStampPositions);

    map.on("click", (e) => {
      if (isFineTuneMode) {
        eraseItemAtScreenPoint(e.point, e.lngLat);
        return;
      }
      if (!isJutakuPlacing) return;
      openJutakuInputModal([e.lngLat.lng, e.lngLat.lat], null);
    });
  }

  document.getElementById("rmJutakuQuickAddBtn").addEventListener("click", startJutakuRegisterMode);
  document.getElementById("rmJdbOpenMgrBtn").addEventListener("click", () => {
    openPinManagerModal("pins");
  });
  document.getElementById("rmJdbCancelBtn").addEventListener("click", () => {
    stopJutakuRegisterMode(true);
    stopFineTuneMode();
  });

  document.getElementById("rmJiCancelBtn").addEventListener("click", () => {
    inputOverlay.style.display = "none";
  });

  document.getElementById("rmJiDeleteBtn").addEventListener("click", () => {
    if (editingBuildingId !== null) {
      jutakuBuildings = jutakuBuildings.filter(b => String(b.id) !== String(editingBuildingId));
      saveJutakuStamps();
      renderJutakuStampElements();
      if (pinManagerModal.style.display === "flex") renderPinManagerModal();
    }
    inputOverlay.style.display = "none";
  });

  document.getElementById("rmJiSaveBtn").addEventListener("click", async () => {
    const nameVal = document.getElementById("rmJiName").value.trim();
    const banchiVal = document.getElementById("rmJiBanchi").value.trim();
    let areaVal = document.getElementById("rmJiArea").value.trim();
    if (!nameVal && !banchiVal) {
      alert("番地・号 または アパート名・表札 のどちらかを入力してください");
      return;
    }
    if (!areaVal && pendingCoord) {
      areaVal = await resolveAreaName(pendingCoord[0], pendingCoord[1]);
    }
    if (editingBuildingId !== null) {
      const idx = jutakuBuildings.findIndex(b => String(b.id) === String(editingBuildingId));
      if (idx >= 0) {
        jutakuBuildings[idx].name = nameVal;
        jutakuBuildings[idx].banchi = banchiVal;
        jutakuBuildings[idx].area = areaVal;
        jutakuBuildings[idx].size = selectedStampSize;
      }
    } else if (pendingCoord) {
      jutakuBuildings.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: nameVal,
        banchi: banchiVal,
        area: areaVal,
        size: selectedStampSize,
        lng: pendingCoord[0],
        lat: pendingCoord[1]
      });
      if (isJutakuPlacing) {
        continuousRegCount += 1;
        updateJutakuBannerState();
      }
    }
    saveJutakuStamps();
    renderJutakuStampElements();
    if (pinManagerModal.style.display === "flex") renderPinManagerModal();
    inputOverlay.style.display = "none";
  });

  renderJutakuStampElements();
  setTimeout(backfillMissingAreas, 1500);

 /* =========================================================
     走行ルート自動学習 ＆ 次回優先案内（UI非表示・完全自動）
     ========================================================= */
  (function initAutoRouteMemory() {
    if (window._rmAutoRouteMemoryReady) return;
    window._rmAutoRouteMemoryReady = true;

    const STORAGE_KEY = "rm_learned_routes_v1";
    let learnedRoutes = [];
    try {
      learnedRoutes = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      if (!Array.isArray(learnedRoutes)) learnedRoutes = [];
    } catch (e) {
      learnedRoutes = [];
    }

    let activeTrip = null; // { start: [lng, lat], dest: [lng, lat], coords: [[lng, lat], ...], saved: false }

    function calcDistM(lng1, lat1, lng2, lat2) {
      const rad = Math.PI / 180;
      const dLat = (lat2 - lat1) * 111320;
      const dLng = (lng2 - lng1) * 111320 * Math.cos(((lat1 + lat2) / 2) * rad);
      return Math.hypot(dLat, dLng);
    }

    function calcPathDistM(coords) {
      let total = 0;
      for (let i = 1; i < coords.length; i++) {
        total += calcDistM(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
      }
      return total;
    }

    function encodePolyline(coords, precision) {
      let lastLat = 0, lastLng = 0, result = "";
      const encodeVal = (v) => {
        let val = v < 0 ? ~(v << 1) : (v << 1);
        while (val >= 0x20) {
          result += String.fromCharCode((0x20 | (val & 0x1f)) + 63);
          val >>= 5;
        }
        result += String.fromCharCode(val + 63);
      };
      for (const [lng, lat] of coords) {
        const iLat = Math.round(lat * precision);
        const iLng = Math.round(lng * precision);
        encodeVal(iLat - lastLat);
        encodeVal(iLng - lastLng);
        lastLat = iLat;
        lastLng = iLng;
      }
      return result;
    }

    function persistLearnedRoutes() {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(learnedRoutes.slice(0, 40)));
      if (typeof GAS_URL !== "undefined") {
        fetch(GAS_URL, {
          method: "POST",
          body: JSON.stringify({
            action: "save",
            id: "shared_learned_routes_v1",
            lat: "0",
            lng: "0",
            name: "__VETERAN_ROUTES__",
            memo: JSON.stringify(learnedRoutes.slice(0, 40)),
            staff: (typeof currentUser !== "undefined" && currentUser) ? currentUser : "driver",
            updated: new Date().toLocaleString("ja-JP")
          })
        }).catch(() => {});
      }
    }

    function findMatchingRoute(startLng, startLat, destLng, destLat) {
      let best = null;
      let bestScore = Infinity;
      for (const r of learnedRoutes) {
        if (!r || !Array.isArray(r.coords) || r.coords.length < 3) continue;
        const dStart = calcDistM(startLng, startLat, r.start[0], r.start[1]);
        const dDest = calcDistM(destLng, destLat, r.dest[0], r.dest[1]);
        if (dStart <= 250 && dDest <= 250) {
          const score = dStart + dDest;
          if (score < bestScore) {
            bestScore = score;
            best = r;
          }
        }
      }
      return best;
    }

    function saveCompletedTrip(trip) {
      if (!trip || trip.saved || trip.coords.length < 4) return;
      const totalDist = calcPathDistM(trip.coords);
      if (totalDist < 300) return; // 300m未満の極短距離は除外
      trip.saved = true;

      const fullCoords = [trip.start].concat(trip.coords).concat([trip.dest]);
      // 同じ出発地・目的地ペアの古い学習ルートを置き換え
      learnedRoutes = learnedRoutes.filter(r => {
        if (!r || !r.start || !r.dest) return false;
        const sameStart = calcDistM(trip.start[0], trip.start[1], r.start[0], r.start[1]) <= 250;
        const sameDest = calcDistM(trip.dest[0], trip.dest[1], r.dest[0], r.dest[1]) <= 250;
        return !(sameStart && sameDest);
      });

      learnedRoutes.unshift({
        start: trip.start,
        dest: trip.dest,
        coords: fullCoords,
        distance: Math.round(totalDist),
        updatedAt: Date.now()
      });
      persistLearnedRoutes();
    }

    // GPS移動の自動記録（ナビ中・案内プレビュー後の移動を裏側で記録）
    if (navigator.geolocation && navigator.geolocation.watchPosition) {
      const origWatch = navigator.geolocation.watchPosition.bind(navigator.geolocation);
      navigator.geolocation.watchPosition = function(successCb, errorCb, options) {
        const wrappedSuccess = (pos) => {
          try {
            if (activeTrip && !activeTrip.saved && pos && pos.coords) {
              const lng = pos.coords.longitude;
              const lat = pos.coords.latitude;
              const lastPt = activeTrip.coords[activeTrip.coords.length - 1];
              if (!lastPt || calcDistM(lastPt[0], lastPt[1], lng, lat) >= 25) {
                activeTrip.coords.push([lng, lat]);
              }
              // 目的地から80m以内に到着したらそのルートを自動学習
              if (calcDistM(lng, lat, activeTrip.dest[0], activeTrip.dest[1]) <= 80) {
                saveCompletedTrip(activeTrip);
              }
            }
          } catch (e) {}
          if (typeof successCb === "function") successCb(pos);
        };
        return origWatch(wrappedSuccess, errorCb, options);
      };
    }

    // ルート検索API（OSRM等）をフックして学習済みルートを優先適用
    const origFetch = window.fetch.bind(window);
    window.fetch = async function(input, init) {
      const url = typeof input === "string" ? input : (input && input.url ? input.url : "");
      const routeMatch = url.match(/\/route\/v1\/[^/]+\/([0-9.\-,;]+)/);
      if (routeMatch) {
        const pairs = routeMatch[1].split(";").map(p => p.split(",").map(Number));
        if (pairs.length === 2 && pairs[0].length === 2 && pairs[1].length === 2) {
          const [startLng, startLat] = pairs[0];
          const [destLng, destLat] = pairs[1];

          // 今回の移動を新規記録対象としてセット（リルート途中では出発地を上書きしない）
          if (!activeTrip || activeTrip.saved || calcDistM(destLng, destLat, activeTrip.dest[0], activeTrip.dest[1]) > 250) {
            activeTrip = {
              start: [startLng, startLat],
              dest: [destLng, destLat],
              coords: [[startLng, startLat]],
              saved: false
            };
          }

          // 過去に同じ出発地→目的地を走った記録があればそのルートを即座に返す
          const matched = findMatchingRoute(startLng, startLat, destLng, destLat);
          if (matched) {
            const coords = [[startLng, startLat]].concat(matched.coords.slice(1, -1)).concat([[destLng, destLat]]);
            const dist = calcPathDistM(coords);
            const duration = Math.round(dist / 9.7); // 約35km/h換算

            let geomFormat = "polyline";
            if (url.includes("geometries=geojson")) geomFormat = "geojson";
            else if (url.includes("geometries=polyline6")) geomFormat = "polyline6";

            const geometry = geomFormat === "geojson"
              ? { type: "LineString", coordinates: coords }
              : encodePolyline(coords, geomFormat === "polyline6" ? 1e6 : 1e5);

            const body = {
              code: "Ok",
              routes: [{
                geometry,
                legs: [{
                  steps: [],
                  summary: "いつも通るルート",
                  weight: duration,
                  duration,
                  distance: dist
                }],
                weight_name: "routability",
                weight: duration,
                duration,
                distance: dist
              }],
              waypoints: [
                { location: [startLng, startLat], name: "" },
                { location: [destLng, destLat], name: "" }
              ]
            };

            return new Response(JSON.stringify(body), {
              status: 200,
              headers: { "Content-Type": "application/json" }
            });
          }
        }
      }
      return origFetch(input, init);
    };
  })();
  /* =========================================================
     統合 微調整・登録リスト・ピン・建物・付箋・標識 削除管理モーダル
     ========================================================= */
  const pinManagerModal = document.createElement("div");
  pinManagerModal.id = "rmPinManagerModal";
  pinManagerModal.innerHTML = `
    <div class="rm-layer-head">
      <span style="font-size:16px;font-weight:900;color:#0f172a;">微調整・登録データ削除管理</span>
      <button type="button" id="rmClosePinMgrBtn" style="width:36px;height:36px;border:none;background:none;font-size:24px;cursor:pointer;">✕</button>
    </div>
    <div class="rm-mgr-tabs" id="rmMgrTabs">
      <button type="button" class="rm-mgr-tab active" data-mtab="pins">配達リスト・ピン</button>
      <button type="button" class="rm-mgr-tab" data-mtab="stamps">文字スタンプ</button>
      <button type="button" class="rm-mgr-tab" data-mtab="annos">建物・付箋・標識</button>
    </div>
    <div class="rm-layer-body" id="rmPinMgrBody"></div>
  `;
  document.body.appendChild(pinManagerModal);

  pinManagerModal.querySelectorAll(".rm-mgr-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      mgrActiveTab = tab.dataset.mtab;
      renderPinManagerModal();
    });
  });

  function renderPinManagerModal() {
    ensurePinUids();
    const normalPins = (typeof savedPins !== "undefined" && Array.isArray(savedPins))
      ? savedPins.filter(p => p && !String(p.name || "").startsWith("__"))
      : [];

    let annoEntries = [];
    if (typeof mapAnnotations !== "undefined" && Array.isArray(mapAnnotations)) {
      mapAnnotations.forEach((item, iIdx) => {
        if (item) {
          annoEntries.push({
            pinIdx: 0,
            itemIdx: iIdx,
            catName: item.type || "annotation",
            item
          });
        }
      });
    }

    const tabs = pinManagerModal.querySelectorAll(".rm-mgr-tab");
    tabs.forEach(t => {
      const k = t.dataset.mtab;
      t.classList.toggle("active", k === mgrActiveTab);
      if (k === "pins") t.textContent = `リスト・ピン (${normalPins.length})`;
      if (k === "stamps") t.textContent = `文字スタンプ (${jutakuBuildings.length})`;
      if (k === "annos") t.textContent = `建物・付箋・標識 (${annoEntries.length})`;
    });

    const body = document.getElementById("rmPinMgrBody");
    let html = "";

    if (mgrActiveTab === "pins") {
      html += `
        <div style="display:flex;gap:8px;margin-bottom:12px;">
          <button type="button" id="rmMgrClearAllPinsBtn" style="flex:1.3;border:none;background:#dc2626;color:#ffffff;border-radius:12px;padding:11px 8px;font-size:12.5px;font-weight:900;cursor:pointer;">🗑 配達リストを全消去 (${normalPins.length}件)</button>
          <button type="button" id="rmMgrClearDonePinsBtn" style="flex:1;border:none;background:#fee2e2;color:#dc2626;border-radius:12px;padding:11px 8px;font-size:12px;font-weight:900;cursor:pointer;">完了済みのみ消去</button>
        </div>
      `;
      if (!normalPins.length) {
        html += `<div style="color:#94a3b8;font-size:13px;text-align:center;padding:28px 0;">登録済みの配達リスト・ピンはありません</div>`;
      } else {
        html += normalPins.map((p, idx) => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;background:#f8fafc;border-radius:12px;margin-bottom:8px;gap:8px;">
            <div style="min-width:0;flex:1;">
              <div style="font-size:13.5px;font-weight:900;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${idx + 1}. ${escapeHtml(p.name || "名称なし")}</div>
            </div>
            <button type="button" data-jump-pin="${escapeHtml(p._rmUid)}" style="border:none;background:#f0fdfa;color:#0d9488;border-radius:8px;padding:6px 9px;font-size:11.5px;font-weight:900;cursor:pointer;flex-shrink:0;">地図へ</button>
            <button type="button" data-del-pin="${escapeHtml(p._rmUid)}" data-del-name="${escapeHtml(p.name || "")}" style="border:none;background:#fee2e2;color:#dc2626;border-radius:8px;padding:6px 11px;font-size:12px;font-weight:900;cursor:pointer;flex-shrink:0;">削除</button>
          </div>
        `).join("");
      }
    } else if (mgrActiveTab === "stamps") {
      html += `
        <div style="display:flex;gap:8px;margin-bottom:12px;">
          <button type="button" id="rmMgrAddStampBtn" style="flex:1;border:none;background:#0d9488;color:#ffffff;border-radius:12px;padding:11px 8px;font-size:12.5px;font-weight:900;cursor:pointer;">＋ 新規文字スタンプ登録</button>
          ${jutakuBuildings.length > 0 ? `<button type="button" id="rmMgrClearStampsBtn" style="border:none;background:#fee2e2;color:#dc2626;border-radius:12px;padding:11px 12px;font-size:12px;font-weight:900;cursor:pointer;">全消去</button>` : ""}
        </div>
      `;
      if (!jutakuBuildings.length) {
        html += `<div style="color:#94a3b8;font-size:13px;text-align:center;padding:28px 0;">登録済みの文字スタンプはありません</div>`;
      } else {
        html += jutakuBuildings.map(b => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;background:#f8fafc;border-radius:12px;margin-bottom:8px;gap:6px;">
            <div style="min-width:0;flex:1;">
              <div style="font-size:13.5px;font-weight:900;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(b.name || "（建物名なし）")} <span style="color:#c026d3;">${escapeHtml(b.banchi || "")}</span></div>
              ${b.area ? `<div style="font-size:11px;color:#64748b;">${escapeHtml(b.area)}</div>` : ""}
            </div>
            <button type="button" data-edit-stamp="${escapeHtml(b.id)}" style="border:none;background:#e0f2fe;color:#0369a1;border-radius:8px;padding:6px 9px;font-size:11.5px;font-weight:900;cursor:pointer;flex-shrink:0;">微調整</button>
            <button type="button" data-del-stamp="${escapeHtml(b.id)}" style="border:none;background:#fee2e2;color:#dc2626;border-radius:8px;padding:6px 10px;font-size:11.5px;font-weight:900;cursor:pointer;flex-shrink:0;">削除</button>
          </div>
        `).join("");
      }
    } else if (mgrActiveTab === "annos") {
      html += `
        <div style="display:flex;gap:8px;margin-bottom:12px;">
          <button type="button" id="rmMgrMapTapTuneBtn" style="flex:1;border:none;background:#0f172a;color:#ffffff;border-radius:12px;padding:11px 8px;font-size:12px;font-weight:900;cursor:pointer;">👆 地図タップで建物・付箋・標識を削除</button>
        </div>
        <button type="button" id="rmClearAllAnnosBtn" style="width:100%;border:none;background:#dc2626;color:#ffffff;border-radius:12px;padding:12px;font-size:13px;font-weight:900;cursor:pointer;margin-bottom:12px;">🗑 地図上の建物・付箋・標識・マーカーをすべて消去 (${annoEntries.length}件)</button>
      `;
      if (!annoEntries.length) {
        html += `<div style="color:#94a3b8;font-size:13px;text-align:center;padding:24px 0;">保存済みの建物・付箋・標識データはありません</div>`;
      } else {
        html += annoEntries.map((ent, i) => {
          const it = ent.item || {};
          const rawLabel = it.text || it.label || it.name || it.type || ent.catName.replace(/__/g, "");
          return `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;background:#f8fafc;border-radius:12px;margin-bottom:8px;gap:8px;">
              <div style="min-width:0;flex:1;">
                <div style="font-size:13px;font-weight:900;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${i + 1}. ${escapeHtml(String(rawLabel))}</div>
              </div>
              <button type="button" data-del-anno-p="${ent.pinIdx}" data-del-anno-i="${ent.itemIdx}" style="border:none;background:#fee2e2;color:#dc2626;border-radius:8px;padding:6px 11px;font-size:12px;font-weight:900;cursor:pointer;flex-shrink:0;">削除</button>
            </div>
          `;
        }).join("");
      }
    }

    body.innerHTML = html;

    // イベントバインド（配達リスト・ピン）
    const clearAllPinsBtn = document.getElementById("rmMgrClearAllPinsBtn");
    if (clearAllPinsBtn) {
      clearAllPinsBtn.addEventListener("click", () => {
        if (!normalPins.length) return;
        if (!confirm(`配達リストの登録データ（${normalPins.length}件）をすべて消去しますか？`)) return;
        const cnt = deleteAllDeliveryPins(false);
        if (typeof showLiveToast === "function") showLiveToast(`🗑 ${cnt}件のリストを消去しました`);
        renderPinManagerModal();
      });
    }
    const clearDonePinsBtn = document.getElementById("rmMgrClearDonePinsBtn");
    if (clearDonePinsBtn) {
      clearDonePinsBtn.addEventListener("click", () => {
        const cnt = deleteAllDeliveryPins(true);
        if (typeof showLiveToast === "function") showLiveToast(cnt > 0 ? `🗑 完了済み${cnt}件を消去しました` : "完了済みの項目はありません");
        renderPinManagerModal();
      });
    }
    body.querySelectorAll("[data-jump-pin]").forEach(btn => {
      btn.addEventListener("click", () => {
        const target = normalPins.find(p => String(p._rmUid) === String(btn.dataset.jumpPin));
        if (target && typeof map !== "undefined" && map) {
          pinManagerModal.style.display = "none";
          map.flyTo({ center: [target.lng, target.lat], zoom: 18, duration: 450 });
        }
      });
    });
    body.querySelectorAll("[data-del-pin]").forEach(btn => {
      btn.addEventListener("click", () => {
        deletePinByRef(btn.dataset.delPin, btn.dataset.delName);
        renderPinManagerModal();
      });
    });

    // イベントバインド（文字スタンプ）
    const addStampBtn = document.getElementById("rmMgrAddStampBtn");
    if (addStampBtn) {
      addStampBtn.addEventListener("click", () => {
        pinManagerModal.style.display = "none";
        startJutakuRegisterMode();
      });
    }
    const clearStampsBtn = document.getElementById("rmMgrClearStampsBtn");
    if (clearStampsBtn) {
      clearStampsBtn.addEventListener("click", () => {
        if (!confirm("登録済みの文字スタンプをすべて削除しますか？")) return;
        jutakuBuildings = [];
        saveJutakuStamps();
        renderJutakuStampElements();
        renderPinManagerModal();
      });
    }
    body.querySelectorAll("[data-edit-stamp]").forEach(btn => {
      btn.addEventListener("click", () => {
        const st = jutakuBuildings.find(b => String(b.id) === String(btn.dataset.editStamp));
        if (!st) return;
        if (!isJutakuOn) {
          isJutakuOn = true;
          document.getElementById("rmJutakuBtn").classList.add("active");
          document.getElementById("rmJutakuState").textContent = "ON";
          document.body.classList.add("jutaku-map-on");
          updateJutakuStampPositions();
        }
        if (typeof map !== "undefined" && map) {
          map.flyTo({ center: [st.lng, st.lat], zoom: 18.2, duration: 350 });
        }
        openJutakuInputModal([st.lng, st.lat], st);
      });
    });
    body.querySelectorAll("[data-del-stamp]").forEach(btn => {
      btn.addEventListener("click", () => {
        jutakuBuildings = jutakuBuildings.filter(b => String(b.id) !== String(btn.dataset.delStamp));
        saveJutakuStamps();
        renderJutakuStampElements();
        renderPinManagerModal();
      });
    });

    // イベントバインド（建物・付箋・標識）
    const mapTapTuneBtn = document.getElementById("rmMgrMapTapTuneBtn");
    if (mapTapTuneBtn) {
      mapTapTuneBtn.addEventListener("click", () => {
        pinManagerModal.style.display = "none";
        startFineTuneMode();
      });
    }
    body.querySelectorAll("[data-del-anno-p]").forEach(btn => {
      btn.addEventListener("click", () => {
        const iIdx = Number(btn.dataset.delAnnoI);
        if (typeof mapAnnotations !== "undefined" && Array.isArray(mapAnnotations) && iIdx >= 0 && iIdx < mapAnnotations.length) {
          mapAnnotations.splice(iIdx, 1);
          syncAllPinViews(true);
        }
        renderPinManagerModal();
      });
    });
    const clearAnnoBtn = document.getElementById("rmClearAllAnnosBtn");
    if (clearAnnoBtn) {
      clearAnnoBtn.addEventListener("click", () => {
        if (!confirm("地図上の建物・付箋・標識・道路をすべて消去しますか？")) return;
        if (typeof mapAnnotations !== "undefined" && Array.isArray(mapAnnotations)) {
          mapAnnotations.length = 0;
        }
       syncAllPinViews(true);
        if (typeof showLiveToast === "function") showLiveToast("🗑 地図上の建物・付箋・標識を消去しました");
        renderPinManagerModal();
      });
    }
  }

  function openPinManagerModal(initialTab) {
    if (initialTab) mgrActiveTab = initialTab;
    renderPinManagerModal();
    pinManagerModal.style.display = "flex";
  }

  document.getElementById("rmClosePinMgrBtn").addEventListener("click", () => {
    pinManagerModal.style.display = "none";
  });

  /* =========================================================
     左下スケール・交通情報 & ルート検索パターンバー
     ========================================================= */
  const bottomLeft = document.createElement("div");
  bottomLeft.id = "rmBottomLeftHud";
  bottomLeft.innerHTML = `
    <div class="rm-scale-wrap">
      <div id="rmZoomText">15.7</div>
      <div id="rmScaleText">200 m</div>
      <div class="rm-scale-line"></div>
    </div>
    <button type="button" id="rmTrafficBtn" class="rm-traffic-pill">交通情報 OFF</button>
  `;
  document.body.appendChild(bottomLeft);

  const routePatternBar = document.createElement("div");
  routePatternBar.id = "rmRoutePatternBar";
  routePatternBar.innerHTML = `
    <div class="rm-rp-header">
      <button type="button" id="rmRpBackBtn" class="rm-rp-back" title="戻る">‹</button>
      <span class="rm-rp-title">ルート検索結果</span>
      <span style="width:28px;"></span>
    </div>
    <div class="rm-rp-tabs" id="rmRpTabsContainer"></div>
  `;
  document.body.appendChild(routePatternBar);

  document.getElementById("rmRpBackBtn").addEventListener("click", () => {
    const cancelBtn = document.getElementById("cancelPreviewBtn") || document.getElementById("closePreviewBtn");
    if (cancelBtn) {
      cancelBtn.click();
    } else {
      const pb = document.getElementById("routePreviewBar");
      if (pb) pb.style.display = "none";
      document.body.classList.remove("route-preview-active");
    }
    routeCandidates = [];
  });

  async function loadAlternativeRoutes() {
    const tabsBox = document.getElementById("rmRpTabsContainer");
    if (!tabsBox) return;

    const etaEl = document.querySelector("#routePreviewBar .preview-eta-time");
    const subEl = document.querySelector("#routePreviewBar .preview-eta-sub");
    const baseTimeTxt = etaEl ? etaEl.textContent.trim() : "案内ルート";
    const baseDistTxt = subEl ? subEl.textContent.trim() : "";

    let startCoord = null;
    let destCoord = (typeof currentRouteDest !== "undefined" && Array.isArray(currentRouteDest)) ? currentRouteDest : null;
    if (typeof lastUserPos !== "undefined" && Array.isArray(lastUserPos)) startCoord = lastUserPos;
    else if (typeof userPos !== "undefined" && Array.isArray(userPos)) startCoord = userPos;
    else if (typeof map !== "undefined" && map) {
      const c = map.getCenter();
      startCoord = [c.lng, c.lat];
    }

    routeCandidates = [{ label: "推奨", timeText: baseTimeTxt, distText: baseDistTxt, routeObj: null }];

    if (startCoord && destCoord) {
      try {
        const url = `https://router.project-osrm.org/route/v1/driving/${startCoord[0]},${startCoord[1]};${destCoord[0]},${destCoord[1]}?overview=full&geometries=geojson&alternatives=true&steps=true`;
        const res = await fetch(url);
        const data = await res.json();
        if (data && Array.isArray(data.routes) && data.routes.length > 0) {
          const labels = ["推奨", "距離", "別ルート"];
          routeCandidates = data.routes.slice(0, 3).map((r, idx) => {
            const mins = Math.max(1, Math.round(r.duration / 60));
            const km = r.distance >= 1000 ? `${(r.distance / 1000).toFixed(1)}km` : `${Math.round(r.distance)}m`;
            return {
              label: labels[idx] || `候補${idx + 1}`,
              timeText: `${mins}分`,
              distText: km,
              routeObj: r
            };
          });
        }
      } catch (e) {}
    }

    selectedCandidateIdx = 0;
    renderRoutePatternTabs();
  }

  function renderRoutePatternTabs() {
    const tabsBox = document.getElementById("rmRpTabsContainer");
    if (!tabsBox) return;
    tabsBox.style.gridTemplateColumns = `repeat(${Math.max(1, routeCandidates.length)}, 1fr)`;
    tabsBox.innerHTML = routeCandidates.map((c, idx) => `
      <button type="button" class="rm-rp-tab ${idx === selectedCandidateIdx ? "active" : ""}" data-ridx="${idx}">
        <span class="rm-rp-tab-lbl">${c.label}</span>
        <span class="rm-rp-tab-time">${c.timeText}</span>
        <span class="rm-rp-tab-dist">${c.distText}</span>
      </button>
    `).join("");

    tabsBox.querySelectorAll(".rm-rp-tab").forEach(btn => {
      btn.addEventListener("click", () => {
        selectedCandidateIdx = Number(btn.dataset.ridx);
        renderRoutePatternTabs();
        const chosen = routeCandidates[selectedCandidateIdx];
        if (!chosen) return;

        const etaEl = document.querySelector("#routePreviewBar .preview-eta-time");
        const subEl = document.querySelector("#routePreviewBar .preview-eta-sub");
        if (etaEl && chosen.timeText) etaEl.textContent = chosen.timeText;
        if (subEl && chosen.distText) subEl.textContent = `残り ${chosen.distText}`;

        if (chosen.routeObj && typeof map !== "undefined" && map) {
          const geo = { type: "Feature", geometry: chosen.routeObj.geometry };
          ["route", "route-source", "nav-route", "preview-route"].forEach(srcId => {
            const src = map.getSource(srcId);
            if (src && typeof src.setData === "function") src.setData(geo);
          });
          if (typeof currentRouteData !== "undefined") window.currentRouteData = chosen.routeObj;
        }
      });
    });
  }

  const dock = document.getElementById("mainBottomDock");
  const origInput = document.getElementById("searchInput");

  if (dock) {
    const cleanPanel = document.createElement("div");
    cleanPanel.id = "rmCleanPanel";
    cleanPanel.innerHTML = `
      <div class="rm-4icon-grid">
        <button type="button" class="rm-5icon-btn" id="rmCleanAddrBtn">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="#14b8a6"><path d="M3 17h6v-4h6V9h6v10H3v-2zm2-8h4V5H5v4z"/></svg>
          <span>住所・番地</span>
        </button>
        <button type="button" class="rm-5icon-btn" id="rmCleanZipBtn">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#14b8a6" stroke-width="2.6"><line x1="4" y1="5" x2="20" y2="5"></line><line x1="4" y1="10" x2="20" y2="10"></line><line x1="12" y1="10" x2="12" y2="21"></line></svg>
          <span>郵便番号</span>
        </button>
        <button type="button" class="rm-5icon-btn" id="rmCleanQrBtn">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#14b8a6" stroke-width="2.2"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="10" height="10" rx="1"/></svg>
          <span>伝票読取</span>
        </button>
        <button type="button" class="rm-5icon-btn" id="rmCleanMyDelivBtn">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="#14b8a6"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
          <span>マイ宅配</span>
        </button>
      </div>
      <div class="rm-deliv-header">
        <span class="rm-deliv-title">配達地点</span>
        <button type="button" id="rmCleanRouteBtn" class="rm-route-btn"><span>⇄</span><span>ルート検索</span></button>
      </div>
      <div class="rm-stats-card" id="rmCleanStatsCard">
        <div>完了率 <span class="rate-val" id="rmRateVal">0 %</span></div>
        <div class="cnt-group">
          <span>未配 <b id="rmUnfinVal">0</b></span>
          <span>不在 <b id="rmAbsentVal">0</b></span>
          <span>完了 <b id="rmCompVal">0</b></span>
        </div>
      </div>
    `;
    dock.appendChild(cleanPanel);

    const dragArea = dock.querySelector(".dock-drag-area");
    let touchStartY = 0;
    if (dragArea) {
      dragArea.addEventListener("click", () => {
        const collapsed = dock.classList.toggle("collapsed");
        document.body.classList.toggle("dock-collapsed", collapsed);
      });
      dragArea.addEventListener("touchstart", (e) => { touchStartY = e.touches[0].clientY; }, { passive: true });
      dragArea.addEventListener("touchend", (e) => {
        const diff = e.changedTouches[0].clientY - touchStartY;
        if (Math.abs(diff) > 20) {
          const shouldCollapse = diff > 0;
          dock.classList.toggle("collapsed", shouldCollapse);
          document.body.classList.toggle("dock-collapsed", shouldCollapse);
        }
      }, { passive: true });
    }
  }

  document.addEventListener("click", (e) => {
    const btn = e.target && e.target.closest("button");
    if (!btn || btn.id === "rmNavCompleteBtn") return;
    const txt = btn.textContent || "";
    if (txt.includes("配達完了にする")) {
      const sheet = btn.closest(".modal-sheet, [id*='Sheet'], [id*='Modal'], div");
      let label = "配達完了";
      if (sheet && typeof savedPins !== "undefined" && Array.isArray(savedPins)) {
        const matched = savedPins.find(p => p && !String(p.name || "").startsWith("__") && p.name && sheet.textContent.includes(p.name));
        if (matched) label = matched.name;
      }
      recordDeliveryCompletion(label);
    }
  });

  const navHudBottom = document.getElementById("navHudBottom");
  if (navHudBottom) {
    const doneBtn = document.createElement("button");
    doneBtn.type = "button";
    doneBtn.id = "rmNavCompleteBtn";
    doneBtn.className = "rm-nav-done-btn";
    doneBtn.textContent = "✓ 宅配完了";

    const endBtn = document.getElementById("endNavBtn");
    if (endBtn && endBtn.parentNode === navHudBottom) {
      navHudBottom.insertBefore(doneBtn, endBtn);
    } else {
      navHudBottom.appendChild(doneBtn);
    }

    doneBtn.addEventListener("click", () => {
      let completedLabel = "配達先";

      if (typeof savedPins !== "undefined" && Array.isArray(savedPins)) {
        let targetPin = null;
        const dest = (typeof currentRouteDest !== "undefined" && currentRouteDest) ? currentRouteDest : null;

        if (dest && Array.isArray(dest)) {
          let bestDist = Infinity;
          savedPins.forEach(p => {
            if (!p || String(p.name || "").startsWith("__")) return;
            const m = typeof parsePinExtra === "function" ? parsePinExtra(p.memo) : {};
            if (m.completed) return;
            const d = Math.hypot((p.lng - dest[0]), (p.lat - dest[1]));
            if (d < bestDist) { bestDist = d; targetPin = p; }
          });
        }
        if (!targetPin) {
          targetPin = savedPins.find(p => {
            if (!p || String(p.name || "").startsWith("__")) return false;
            const m = typeof parsePinExtra === "function" ? parsePinExtra(p.memo) : {};
            return !m.completed;
          });
        }

        if (targetPin) {
          completedLabel = targetPin.name || "配達先";
          const memoStr = String(targetPin.memo || "");
          if (!memoStr.includes("[DONE]")) {
            targetPin.memo = memoStr ? `${memoStr} [DONE]` : "[DONE]";
          }
          if (typeof savePinsToStorage === "function") savePinsToStorage();
          if (typeof renderSavedPins === "function") renderSavedPins();
        }
      }

      recordDeliveryCompletion(completedLabel);

      if (typeof showLiveToast === "function") {
        showLiveToast(`✅ 社員コード ${currentEmpId}：「${completedLabel}」を完了記録しました`);
      }

      const endNavBtn = document.getElementById("endNavBtn");
      if (endNavBtn) endNavBtn.click();
    });
  }

  /* =========================================================
     マイ宅配モーダル
     ========================================================= */
  const myTakuhaiModal = document.createElement("div");
  myTakuhaiModal.id = "rmMyTakuhaiModal";
  myTakuhaiModal.innerHTML = `
    <div class="rm-layer-head">
      <span style="font-size:16px;font-weight:900;color:#0f172a;">マイ宅配・日別完了記録</span>
      <button type="button" id="rmCloseTakuhaiBtn" style="width:36px;height:36px;border:none;background:none;font-size:24px;cursor:pointer;">✕</button>
    </div>
    <div class="rm-layer-body">
      <div class="rm-gray-box" style="margin-bottom:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <span style="font-size:12px;font-weight:800;color:#475569;">ログイン中の社員コード</span>
          <span id="rmLoginSyncBadge" style="font-size:11px;font-weight:900;color:#0d9488;background:#f0fdfa;padding:2px 8px;border-radius:999px;">自動連動中</span>
        </div>
        <div id="rmStaffCodeChips" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;"></div>
        <div style="display:flex;gap:8px;">
          <input type="text" id="rmEmpIdInput" placeholder="社員コード" style="flex:1;height:38px;border:1.5px solid #cbd5e1;border-radius:10px;padding:0 12px;font-size:14px;font-weight:800;background:#ffffff;" />
          <button type="button" id="rmSaveEmpIdBtn" style="border:none;background:#0d9488;color:#ffffff;border-radius:10px;padding:0 14px;font-size:12px;font-weight:900;cursor:pointer;">切替</button>
        </div>
      </div>

      <div id="rmTakuhaiSummaryCard" style="background:linear-gradient(135deg,#0f172a,#1e293b);color:#ffffff;border-radius:18px;padding:18px;margin-bottom:16px;"></div>

      <div style="display:flex;justify-content:space-between;align-items:center;margin:14px 0 8px;">
        <span style="font-size:14px;font-weight:900;color:#0f172a;">日別 完了件数一覧（社員コード：<span id="rmEmpTitleBadge"></span>）</span>
        <button type="button" id="rmAddManualCountBtn" style="border:none;background:#f0fdfa;color:#0d9488;border-radius:8px;padding:5px 10px;font-size:12px;font-weight:900;cursor:pointer;">＋1件手動追加</button>
      </div>
      <div id="rmTakuhaiDailyList"></div>

      <div class="rm-sec-title">本日の完了履歴</div>
      <div id="rmTakuhaiTodayLogs"></div>
    </div>
  `;
  document.body.appendChild(myTakuhaiModal);

  function renderMyTakuhaiModal() {
    const ctx = syncEmployeeFromApp();
    const emp = currentEmpId || "未ログイン";
    document.getElementById("rmEmpIdInput").value = emp;
    document.getElementById("rmEmpTitleBadge").textContent = emp;

    const badge = document.getElementById("rmLoginSyncBadge");
    badge.textContent = ctx.activeCode ? `ログイン中: ${ctx.activeCode}` : "社員コード連動";

    const chipsBox = document.getElementById("rmStaffCodeChips");
    if (ctx.codes.length > 0) {
      chipsBox.innerHTML = ctx.codes.map(c => `
        <button type="button" data-pick-emp="${escapeHtml(c)}" style="border:1.5px solid ${String(c) === String(emp) ? "#0d9488" : "#cbd5e1"};background:${String(c) === String(emp) ? "#f0fdfa" : "#ffffff"};color:${String(c) === String(emp) ? "#0d9488" : "#334155"};border-radius:999px;padding:4px 10px;font-size:12px;font-weight:900;cursor:pointer;">
          ${escapeHtml(c)}${String(c) === String(ctx.activeCode) ? " (ログイン中)" : ""}
        </button>
      `).join("");
      chipsBox.querySelectorAll("[data-pick-emp]").forEach(b => {
        b.addEventListener("click", () => {
          manualOverrideEmp = (b.dataset.pickEmp !== ctx.activeCode);
          currentEmpId = b.dataset.pickEmp;
          localStorage.setItem("rm_employee_id", currentEmpId);
          renderMyTakuhaiModal();
        });
      });
    } else {
      chipsBox.innerHTML = "";
    }

    const myLogs = deliveryLogs.filter(x => String(x.empId) === String(emp));
    const today = getTodayStr();
    const todayLogs = myLogs.filter(x => x.date === today);

    document.getElementById("rmTakuhaiSummaryCard").innerHTML = `
      <div style="font-size:12px;color:#94a3b8;font-weight:800;">社員コード：${escapeHtml(emp)} ${ctx.activeName ? `（${escapeHtml(ctx.activeName)}）` : ""}</div>
      <div style="display:flex;align-items:baseline;justify-content:space-between;margin-top:8px;">
        <div>
          <span style="font-size:13px;font-weight:800;color:#cbd5e1;">本日（${today}）</span>
          <div style="font-size:36px;font-weight:900;color:#2dd4bf;line-height:1.15;margin-top:2px;">${todayLogs.length}<span style="font-size:16px;color:#ffffff;margin-left:4px;">件完了</span></div>
        </div>
        <div style="text-align:right;">
          <span style="font-size:11px;color:#94a3b8;">累計完了</span>
          <div style="font-size:20px;font-weight:900;color:#ffffff;">${myLogs.length} 件</div>
        </div>
      </div>
    `;

    const byDate = {};
    myLogs.forEach(item => {
      byDate[item.date] = (byDate[item.date] || 0) + 1;
    });
    if (!byDate[today]) byDate[today] = 0;

    const sortedDates = Object.keys(byDate).sort((a, b) => b.localeCompare(a));
    document.getElementById("rmTakuhaiDailyList").innerHTML = sortedDates.map(dt => `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 14px;background:#f8fafc;border-radius:12px;margin-bottom:8px;">
        <div>
          <div style="font-size:14px;font-weight:900;color:#0f172a;">${dt}${dt === today ? "（今日）" : ""}</div>
          <div style="font-size:11px;font-weight:700;color:#64748b;">社員コード：${escapeHtml(emp)}</div>
        </div>
        <div style="font-size:18px;font-weight:900;color:#0d9488;">${byDate[dt]} <span style="font-size:12px;color:#334155;">件</span></div>
      </div>
    `).join("");

    const logBox = document.getElementById("rmTakuhaiTodayLogs");
    if (!todayLogs.length) {
      logBox.innerHTML = `<div style="color:#94a3b8;font-size:13px;text-align:center;padding:20px 0;">本日の完了履歴はまだありません</div>`;
    } else {
      logBox.innerHTML = todayLogs.map(l => `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 4px;border-bottom:1px solid #f1f5f9;font-size:13px;font-weight:700;color:#1e293b;">
          <span>✅ ${escapeHtml(l.label)}</span>
          <span style="color:#64748b;font-size:12px;">${escapeHtml(l.time)}</span>
        </div>
      `).join("");
    }
  }

  function openMyTakuhaiModal() {
    manualOverrideEmp = false;
    renderMyTakuhaiModal();
    myTakuhaiModal.style.display = "flex";
  }

  document.getElementById("rmCloseTakuhaiBtn").addEventListener("click", () => {
    myTakuhaiModal.style.display = "none";
  });
  document.getElementById("rmSaveEmpIdBtn").addEventListener("click", () => {
    const val = document.getElementById("rmEmpIdInput").value.trim();
    if (!val) return;
    manualOverrideEmp = true;
    currentEmpId = val;
    localStorage.setItem("rm_employee_id", currentEmpId);
    renderMyTakuhaiModal();
  });
  document.getElementById("rmAddManualCountBtn").addEventListener("click", () => {
    recordDeliveryCompletion("手動カウント追加");
    renderMyTakuhaiModal();
  });

  /* =========================================================
     最下部 4タブバー
     ========================================================= */
  const tabBar = document.createElement("nav");
  tabBar.id = "rmBottomTabBar";
  tabBar.innerHTML = `
    <button type="button" class="rm-tab-item active" data-tab="map">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/></svg>
      <span>地図</span>
    </button>
    <button type="button" class="rm-tab-item" data-tab="list">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>
      <span>配達リスト</span>
    </button>
    <button type="button" class="rm-tab-item" data-tab="record">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><rect x="4" y="3" width="16" height="18" rx="2"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="16" x2="12" y2="16"/></svg>
      <span>記録</span>
    </button>
    <button type="button" class="rm-tab-item" data-tab="settings">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
      <span>設定</span>
    </button>
  `;
  document.body.appendChild(tabBar);

  /* =========================================================
     レイヤー・微調整・削除統合モーダル
     ========================================================= */
  const layerModal = document.createElement("div");
  layerModal.id = "rmLayerModal";
  layerModal.innerHTML = `
    <div class="rm-layer-head">
      <span style="font-size:16px;font-weight:900;color:#0f172a;">レイヤー・微調整・地図編集</span>
      <button type="button" id="rmCloseLayerBtn" style="width:36px;height:36px;border:none;background:none;font-size:24px;cursor:pointer;">✕</button>
    </div>
    <div class="rm-layer-body">
      <div class="rm-sec-title">地図の種類</div>
      <div class="rm-gray-box">
        <div class="rm-grid-3" id="rmTypeGrp">
          <button type="button" class="rm-opt-btn selected" data-type="normal"><div class="rm-thumb" style="background:#e8f0e8;">🗺️</div><span class="rm-opt-label">通常地図</span></button>
          <button type="button" class="rm-opt-btn" data-type="address"><div class="rm-thumb" style="background:#f3e8ff;">🏘️</div><span class="rm-opt-label">住宅地図</span></button>
          <button type="button" class="rm-opt-btn" data-type="satellite"><div class="rm-thumb" style="background:#1e293b;">🛰️</div><span class="rm-opt-label">航空写真</span></button>
        </div>
      </div>

      <div class="rm-sec-title">微調整・削除（図形・建物・付箋・マーカー・標識・文字スタンプ）</div>
      <div class="rm-gray-box">
        <div style="margin-bottom:8px;">
          <button type="button" class="rm-finetune-hero-btn" id="rmLayerFineTuneBtn" style="width:100%;">
            <span style="font-size:22px;">🛠️</span>
            <span style="font-size:13px;font-weight:900;color:#0d9488;">微調整モード開始（✕ボタンで削除・移動）</span>
            <span style="font-size:10.5px;font-weight:700;color:#475569;">図形・付箋・ペン線・建物の移動と✕個別削除</span>
          </button>
        </div>
        <div class="rm-grid-4">
          <button type="button" class="rm-opt-btn" id="rmLayerJutakuRegBtn"><div class="rm-thumb" style="background:#f0fdfa;">🏠</div><span class="rm-opt-label">文字スタンプ<br>番地登録</span></button>
          <button type="button" class="rm-opt-btn" data-draw="building"><div class="rm-thumb" style="background:#dbeafe;">🏢</div><span class="rm-opt-label">建物図形<br>(航空写真)</span></button>
          <button type="button" class="rm-opt-btn" data-draw="sticky"><div class="rm-thumb" style="background:#fef9c3;font-size:12px;">テキスト</div><span class="rm-opt-label">付箋<br>追加・削除</span></button>
          <button type="button" class="rm-opt-btn" data-draw="marker"><div class="rm-thumb">🖍️</div><span class="rm-opt-label">マーカー<br>追加・削除</span></button>
          <button type="button" class="rm-opt-btn rm-admin-only" data-draw="road"><div class="rm-thumb" style="background:#e0f2fe;">🛣️</div><span class="rm-opt-label">道路作成</span></button>
          <button type="button" class="rm-opt-btn rm-admin-only" data-draw="speedzone"><div class="rm-thumb" style="background:#fee2e2;color:#dc2626;font-size:14px;">30</div><span class="rm-opt-label">速度設定</span></button>
          <button type="button" class="rm-opt-btn rm-admin-only" data-draw="stamp"><div class="rm-thumb" style="background:#fef3c7;">🚸</div><span class="rm-opt-label">標識・スタンプ</span></button>
        </div>
      </div>

      <div class="rm-sec-title">地図の色</div>
      <div class="rm-gray-box">
        <div class="rm-grid-3" id="rmThemeGrp">
          <button type="button" class="rm-opt-btn selected" data-theme="auto"><div class="rm-thumb" style="background:linear-gradient(135deg,#f8fafc 50%,#0f172a 50%);"></div><span class="rm-opt-label">自動（案内時夜）</span></button>
          <button type="button" class="rm-opt-btn" data-theme="day"><div class="rm-thumb" style="background:#f8fafc;">☀️</div><span class="rm-opt-label">昼</span></button>
          <button type="button" class="rm-opt-btn" data-theme="night"><div class="rm-thumb" style="background:#0f172a;">🌙</div><span class="rm-opt-label">夜</span></button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(layerModal);

  function openLayerModalWithRoleCheck() {
    const admin = checkIsAdminMode();
    layerModal.querySelectorAll(".rm-admin-only").forEach(el => {
      el.style.display = admin ? "flex" : "none";
    });
    layerModal.style.display = "flex";
  }

  document.getElementById("rmLayerFineTuneBtn").addEventListener("click", () => {
    layerModal.style.display = "none";
    const db = document.getElementById("drawModeBtn");
    if (db) db.click();
    setTimeout(() => {
      const fineBtn = document.getElementById("toggleFineAdjustBtn");
      if (fineBtn && fineBtn.textContent.includes("OFF")) {
        fineBtn.click();
      }
    }, 60);
  });

  document.getElementById("rmLayerJutakuRegBtn").addEventListener("click", () => {
    layerModal.style.display = "none";
    startJutakuRegisterMode();
  });

  /* =========================================================
     検索オーバーレイ画面
     ========================================================= */
  const searchScreen = document.createElement("div");
  searchScreen.id = "rmSearchOverlayScreen";
  searchScreen.innerHTML = `
    <div class="rm-so-top">
      <button type="button" id="rmSoBackBtn" class="rm-so-side-btn" title="戻る">‹</button>
      <form id="rmSoForm" class="rm-so-pill" action="javascript:void(0);">
        <input type="search" id="rmSoInput" placeholder="アパート名・番地・住所で検索" enterkeyhint="search" autocomplete="off" />
        <button type="button" id="rmSoMicBtn" style="border:none;background:none;padding:2px;cursor:pointer;display:flex;align-items:center;" title="音声入力">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="#0f172a">
            <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5-3c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z"/>
          </svg>
        </button>
      </form>
      <button type="button" id="rmSoClearBtn" class="rm-so-side-btn" style="font-size:20px;" title="閉じる/クリア">✕</button>
    </div>
    <div class="rm-so-4grid">
      <button type="button" class="rm-so-qbtn" data-hint="アパート名・番地・住所で検索">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="#14b8a6"><path d="M3 17h6v-4h6V9h6v10H3v-2zm2-8h4V5H5v4z"/></svg>
        <span>住所・番地</span>
      </button>
      <button type="button" class="rm-so-qbtn" data-hint="郵便番号を入力（例: 049-5721）">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#14b8a6" stroke-width="2.6"><line x1="4" y1="5" x2="20" y2="5"></line><line x1="4" y1="10" x2="20" y2="10"></line><line x1="12" y1="10" x2="12" y2="21"></line></svg>
        <span>郵便番号</span>
      </button>
      <button type="button" class="rm-so-qbtn" id="rmSoQrBtn">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#14b8a6" stroke-width="2.2"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="10" height="10" rx="1"/></svg>
        <span>伝票読取</span>
      </button>
      <button type="button" class="rm-so-qbtn" id="rmSoMyDelivBtn">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="#14b8a6"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
        <span>マイ宅配</span>
      </button>
    </div>
    <div class="rm-so-body">
      <div id="rmSoLiveMatchBox" style="margin-bottom:14px;"></div>
      <div class="rm-so-hist-head">
        <span>検索履歴</span>
        <button type="button" id="rmSoClearHistBtn" style="border:none;background:none;color:#64748b;font-size:12px;font-weight:800;cursor:pointer;">履歴消去</button>
      </div>
      <div id="rmSoHistList"></div>
    </div>
  `;
  document.body.appendChild(searchScreen);

  const soInput = document.getElementById("rmSoInput");
  let historyList = JSON.parse(localStorage.getItem("rm_search_history_v2") || "[]");

  function addSearchHistory(q) {
    const clean = String(q || "").trim();
    if (!clean) return;
    historyList = [clean, ...historyList.filter(x => x !== clean)].slice(0, 15);
    localStorage.setItem("rm_search_history_v2", JSON.stringify(historyList));
  }

  function searchJutakuBuildings(query) {
    const qNorm = normalizeSearchStr(query);
    if (!qNorm) return [];
    return jutakuBuildings.filter(b => {
      const nNorm = normalizeSearchStr(b.name);
      const bnNorm = normalizeSearchStr(b.banchi);
      const areaNorm = normalizeSearchStr(b.area);
      const combined = `${areaNorm}${nNorm}${bnNorm}`;
      const combinedAlt = `${areaNorm}${bnNorm}${nNorm}`;
      return (
        nNorm.includes(qNorm) ||
        bnNorm.includes(qNorm) ||
        combined.includes(qNorm) ||
        combinedAlt.includes(qNorm)
      );
    });
  }

  function jumpToJutakuBuilding(b) {
    if (!b) return;
    const label = `${b.area || ""}${b.name ? " " + b.name : ""} ${b.banchi || ""}`.trim();
    addSearchHistory(label);
    soInput.blur();
    searchScreen.style.display = "none";

    if (!isJutakuOn) {
      isJutakuOn = true;
      document.getElementById("rmJutakuBtn").classList.add("active");
      document.getElementById("rmJutakuState").textContent = "ON";
      document.body.classList.add("jutaku-map-on");
      updateJutakuStampPositions();
    }

    if (typeof map !== "undefined" && map) {
      map.flyTo({ center: [b.lng, b.lat], zoom: 18.2, duration: 500 });
    }
    if (typeof showLiveToast === "function") {
      showLiveToast(`🏠 ${label}`);
    }
  }

  function renderLiveMatches(keyword) {
    const box = document.getElementById("rmSoLiveMatchBox");
    const matches = searchJutakuBuildings(keyword);
    if (!matches.length) {
      box.innerHTML = "";
      return;
    }
    box.innerHTML = `
      <div style="font-size:12px;font-weight:900;color:#0d9488;margin-bottom:6px;">登録済み住宅地図（アパート名・番地）ヒット</div>
      ${matches.map((b, idx) => `
        <div class="rm-so-hist-item" data-jhit="${idx}">
          <div>
            <span class="rm-so-hit-badge">住宅地図</span>
            ${b.area ? `<span style="color:#64748b;font-size:12px;margin-right:4px;">${escapeHtml(b.area)}</span>` : ""}
            <span>${escapeHtml(b.name || "")}</span>
            ${b.banchi ? `<span style="color:#c026d3;margin-left:4px;font-size:14px;font-weight:900;">${escapeHtml(b.banchi)}</span>` : ""}
          </div>
          <span style="color:#0d9488;font-size:13px;">移動 ›</span>
        </div>
      `).join("")}
    `;
    box.querySelectorAll("[data-jhit]").forEach(row => {
      row.addEventListener("click", () => {
        jumpToJutakuBuilding(matches[Number(row.dataset.jhit)]);
      });
    });
  }

  function renderHistory() {
    const box = document.getElementById("rmSoHistList");
    if (!historyList.length) {
      box.innerHTML = `<div style="color:#94a3b8;font-size:13px;text-align:center;padding:28px 0;">検索履歴はありません</div>`;
      return;
    }
    box.innerHTML = historyList.map((txt, i) => `
      <div class="rm-so-hist-item" data-val="${escapeHtml(txt)}">
        <span>🕒 ${escapeHtml(txt)}</span>
        <button type="button" data-del="${i}" style="border:none;background:none;color:#94a3b8;font-size:16px;padding:4px 8px;cursor:pointer;">✕</button>
      </div>
    `).join("");

    box.querySelectorAll(".rm-so-hist-item").forEach(row => {
      row.addEventListener("click", (e) => {
        if (e.target.dataset.del !== undefined) {
          historyList.splice(Number(e.target.dataset.del), 1);
          localStorage.setItem("rm_search_history_v2", JSON.stringify(historyList));
          renderHistory();
          return;
        }
        submitToOriginalSearch(row.dataset.val);
      });
    });
  }

  function openSearchScreen(e, hintText) {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    if (origInput) origInput.blur();
    soInput.placeholder = hintText || "アパート名・番地・住所で検索";
    soInput.value = origInput ? origInput.value : "";
    renderLiveMatches(soInput.value);
    renderHistory();
    searchScreen.style.display = "flex";
    soInput.focus();
  }

  function submitToOriginalSearch(keyword) {
    const q = String(keyword || "").trim();
    if (!q) return;

    const jMatches = searchJutakuBuildings(q);
    if (jMatches.length > 0) {
      jumpToJutakuBuilding(jMatches[0]);
      return;
    }

    addSearchHistory(q);
    soInput.blur();
    searchScreen.style.display = "none";
    if (origInput) origInput.value = q;
    if (typeof executeSearch === "function") executeSearch(q, false);
  }

  soInput.addEventListener("input", () => {
    renderLiveMatches(soInput.value);
  });

  if (typeof handleQrData === "function") {
    const origHandleQr = handleQrData;
    window.handleQrData = function (text) {
      if (text) addSearchHistory(text);
      origHandleQr(text);
    };
  }

  const dockSearchWrap = document.querySelector(".dock-search-wrap");
  if (origInput) {
    origInput.readOnly = true;
    origInput.addEventListener("focus", (e) => openSearchScreen(e));
    origInput.addEventListener("click", (e) => openSearchScreen(e));
  }
  if (dockSearchWrap) {
    dockSearchWrap.addEventListener("click", (e) => openSearchScreen(e));
  }

  document.getElementById("rmSoBackBtn").addEventListener("click", () => {
    soInput.blur();
    searchScreen.style.display = "none";
  });

  document.getElementById("rmSoClearBtn").addEventListener("click", () => {
    if (soInput.value.trim() !== "") {
      soInput.value = "";
      renderLiveMatches("");
      if (origInput) origInput.value = "";
      soInput.focus();
    } else {
      soInput.blur();
      searchScreen.style.display = "none";
    }
  });

  document.getElementById("rmSoClearHistBtn").addEventListener("click", () => {
    historyList = [];
    localStorage.removeItem("rm_search_history_v2");
    renderHistory();
  });

  document.getElementById("rmSoForm").addEventListener("submit", (e) => {
    e.preventDefault();
    submitToOriginalSearch(soInput.value);
  });

  searchScreen.querySelectorAll("[data-hint]").forEach(b => {
    b.addEventListener("click", () => {
      soInput.placeholder = b.dataset.hint;
      soInput.focus();
    });
  });

  function triggerQrAction() {
    const btn = document.getElementById("qrBtn");
    if (btn) btn.click();
  }

  function triggerListAction(titleText) {
    if (typeof showPinList === "function" && typeof savedPins !== "undefined") {
      const normalPins = savedPins.filter(p => p && !String(p.name || "").startsWith("__"));
      showPinList(normalPins, titleText || `配達リスト（${normalPins.length}件）`);
      return;
    }
    const btn = document.getElementById("mySpotsBtn") || document.getElementById("openListBtn");
    if (btn) btn.click();
  }

  document.getElementById("rmSoQrBtn").addEventListener("click", () => {
    soInput.blur();
    searchScreen.style.display = "none";
    triggerQrAction();
  });

  document.getElementById("rmSoMyDelivBtn").addEventListener("click", () => {
    soInput.blur();
    searchScreen.style.display = "none";
    openMyTakuhaiModal();
  });

  document.getElementById("rmSoMicBtn").addEventListener("click", () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { alert("このブラウザは音声入力に対応していません"); return; }
    const r = new SR();
    r.lang = "ja-JP";
    r.onresult = (ev) => submitToOriginalSearch(ev.results[0][0].transcript);
    r.start();
  });

  document.getElementById("rmJutakuBtn").addEventListener("click", () => {
    isJutakuOn = !isJutakuOn;
    document.getElementById("rmJutakuBtn").classList.toggle("active", isJutakuOn);
    document.getElementById("rmJutakuState").textContent = isJutakuOn ? "ON" : "OFF";
    document.body.classList.toggle("jutaku-map-on", isJutakuOn);
    updateJutakuStampPositions();
    if (typeof map !== "undefined" && map && isJutakuOn && map.getZoom() < 16.8) {
      map.easeTo({ zoom: 17.5, duration: 350 });
    }
  });

  document.getElementById("rmTrafficBtn").addEventListener("click", (e) => {
    isTrafficOn = !isTrafficOn;
    e.currentTarget.textContent = isTrafficOn ? "交通情報 ON" : "交通情報 OFF";
    e.currentTarget.classList.toggle("active", isTrafficOn);
  });

  document.getElementById("rmLayerOpenBtn").addEventListener("click", openLayerModalWithRoleCheck);
  document.getElementById("rmCloseLayerBtn").addEventListener("click", () => { layerModal.style.display = "none"; });

  document.getElementById("rmCleanAddrBtn").addEventListener("click", (e) => openSearchScreen(e, "アパート名・番地・住所で検索"));
  document.getElementById("rmCleanZipBtn").addEventListener("click", (e) => openSearchScreen(e, "郵便番号を入力（例: 049-5721）"));
  document.getElementById("rmCleanQrBtn").addEventListener("click", () => triggerQrAction());
  document.getElementById("rmCleanMyDelivBtn").addEventListener("click", openMyTakuhaiModal);
  document.getElementById("rmCleanStatsCard").addEventListener("click", () => triggerListAction("配達状況一覧"));
  document.getElementById("rmCleanRouteBtn").addEventListener("click", () => {
    const rb = document.getElementById("startNavBtn") || document.getElementById("calcRouteBtn") || document.getElementById("optimalRouteBtn");
    if (rb) { rb.click(); return; }
    triggerListAction("ルート検索する配達先を選択");
  });

  tabBar.querySelectorAll(".rm-tab-item").forEach(btn => {
    btn.addEventListener("click", () => {
      tabBar.querySelectorAll(".rm-tab-item").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      const t = btn.dataset.tab;
      if (typeof closeSheets === "function") closeSheets();
      if (t === "list") triggerListAction("配達リスト");
      if (t === "record") openMyTakuhaiModal();
      if (t === "settings") openLayerModalWithRoleCheck();
    });
  });

  layerModal.querySelectorAll("#rmTypeGrp .rm-opt-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      layerModal.querySelectorAll("#rmTypeGrp .rm-opt-btn").forEach(b => b.classList.remove("selected"));
      btn.classList.add("selected");
      const tp = btn.dataset.type;
      setSatelliteOnlyMode(tp === "satellite");
      if (typeof setSatelliteMode === "function") setSatelliteMode(false);
      if (tp === "address" && !isJutakuOn) {
        isJutakuOn = true;
        document.getElementById("rmJutakuBtn").classList.add("active");
        document.getElementById("rmJutakuState").textContent = "ON";
        document.body.classList.add("jutaku-map-on");
        updateJutakuStampPositions();
      }
    });
  });

  layerModal.querySelectorAll("[data-draw]").forEach(btn => {
    btn.addEventListener("click", () => {
      const toolName = btn.dataset.draw;
      const admin = checkIsAdminMode();
      if (!admin && (toolName === "road" || toolName === "speed" || toolName === "sign")) {
        alert("この機能は管理モード専用です");
        return;
      }
      layerModal.style.display = "none";
      const db = document.getElementById("drawModeBtn");
      if (db) db.click();
      setTimeout(() => {
        document.querySelectorAll(".draw-tab").forEach(tab => {
          const t = tab.dataset.tool || "";
          const txt = tab.textContent || "";
          const isRestricted = t === "road" || t === "speed" || t === "sign" || /道路|速度|標識/.test(txt);
          if (isRestricted) tab.style.display = admin ? "" : "none";
        });
        const dt = document.querySelector(`.draw-tab[data-tool="${toolName}"]`);
        if (dt) dt.click();
      }, 60);
    });
  });

  layerModal.querySelectorAll("#rmThemeGrp .rm-opt-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      layerModal.querySelectorAll("#rmThemeGrp .rm-opt-btn").forEach(b => b.classList.remove("selected"));
      btn.classList.add("selected");
      mapThemeMode = btn.dataset.theme;
      applyMapTheme();
    });
  });

  let wasPreviewing = false;

  setInterval(() => {
    syncEmployeeFromApp();
    attachMapStampListeners();
    updateJutakuStampPositions();
    applyMapTheme();
    injectDeleteControlsToSheets();

    const previewBar = document.getElementById("routePreviewBar");
    const isPreviewing = Boolean(previewBar && window.getComputedStyle(previewBar).display !== "none");
    document.body.classList.toggle("route-preview-active", isPreviewing);

    if (isPreviewing && !wasPreviewing) {
      loadAlternativeRoutes();
    }
    wasPreviewing = isPreviewing;

    if (dock) {
      document.body.classList.toggle("dock-collapsed", dock.classList.contains("collapsed"));
    }

    if (typeof savedPins !== "undefined" && Array.isArray(savedPins)) {
      let u = 0, a = 0, c = 0;
      savedPins.forEach(p => {
        if (!p || p.name === "__MAP_ANNOTATIONS__" || String(p.name || "").startsWith("__")) return;
        const m = typeof parsePinExtra === "function" ? parsePinExtra(p.memo) : {};
        if (m.completed) c++;
        else if (String(p.memo || "").includes("不在")) a++;
        else u++;
      });
      const tot = u + a + c;
      document.getElementById("rmRateVal").textContent = `${tot > 0 ? Math.round((c / tot) * 100) : 0} %`;
      document.getElementById("rmUnfinVal").textContent = u;
      document.getElementById("rmAbsentVal").textContent = a;
      document.getElementById("rmCompVal").textContent = c;
      document.getElementById("rmCleanRouteBtn").classList.toggle("ready", (u + a) > 0);
    }
    if (typeof map !== "undefined" && map) {
      const z = map.getZoom();
      document.getElementById("rmZoomText").textContent = z.toFixed(1);
      const m = Math.round(156543 * Math.cos(map.getCenter().lat * Math.PI / 180) / Math.pow(2, z) * 78);
      document.getElementById("rmScaleText").textContent = m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`;
      document.getElementById("rmCompassArr").style.transform = `rotate(${-map.getBearing()}deg)`;
    }
  }, 300);
})();
 // === ドライブ反映・別端末同期ガード（既存機能はそのまま） ===
  (function installDriveSyncGuard() {
    if (window._rmDriveSyncGuardInstalled) return;
    window._rmDriveSyncGuardInstalled = true;

    const origFetch = window.fetch.bind(window);
    window.fetch = async (input, init = {}) => {
      const url = typeof input === "string" ? input : (input && input.url ? input.url : "");
      const method = String((init && init.method) || "GET").toUpperCase();
      const isGas = typeof GAS_URL === "string" && GAS_URL && url.startsWith(GAS_URL);

      if (isGas && method === "POST") {
        window._rmGasPosting = true;
        window._rmLastGasPostAt = Date.now();
        const nextInit = {
          ...init,
          headers: {
            "Content-Type": "text/plain;charset=utf-8",
            ...(init.headers || {})
          }
        };
        try {
          const res = await origFetch(input, nextInit);
          if (!res.ok) {
            console.error("[GAS POST HTTPエラー]", res.status);
            if (typeof showLiveToast === "function") showLiveToast(`⚠️ ドライブ同期エラー (${res.status})`);
          }
          return res;
        } catch (err) {
          console.error("[GAS POST 通信エラー]", err);
          if (typeof showLiveToast === "function") showLiveToast("⚠️ ドライブへの保存に失敗しました（通信確認）");
          throw err;
        } finally {
          window._rmLastGasPostAt = Date.now();
          window._rmGasPosting = false;
        }
      }

      if (isGas && method === "GET") {
        const sep = url.includes("?") ? "&" : "?";
        const noCacheUrl = url.includes("_t=") ? url : `${url}${sep}_t=${Date.now()}`;
        return origFetch(noCacheUrl, { ...init, cache: "no-store" });
      }

      return origFetch(input, init);
    };

    // 別端末でタブやアプリを開き直した瞬間に最新データを取得
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && typeof fetchPins === "function" && !window._rmGasPosting) {
        fetchPins(false);
      }
    });
  })();