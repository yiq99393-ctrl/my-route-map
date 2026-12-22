// === 元の行番号: 1 〜 2220 行目 ===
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
