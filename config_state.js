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
   // バックアップ（動作確認後に削除OK）
// const GAS_URL = "https://script.google.com/macros/s/AKfycbzIHtqDmLTyV2qJMpS8JJ8B7BuDF3VweWT8ukeHwySKx0qKKtX6AN3QffFpKxk-tr9s/exec";
　　const GAS_URL = "";
　　const FIREBASE_DB_URL = "https://route-memo-364d5-default-rtdb.asia-southeast1.firebasedatabase.app";
   const ANNOTATION_PIN_NAME = "__MAP_ANNOTATIONS__";
   const JUTAKU_STAMP_PIN_NAME = "__JUTAKU_STAMPS__";
   const LIVE_LOCATION_PREFIX = "__LIVE_LOC__:";
   const DISPATCH_CMD_PREFIX = "__DISPATCH_CMD__:";
   const ADHOC_COMPLETE_PREFIX = "__ADHOC_COMPLETE__:";

   const STAFF_LIST = {
     "1001":  { name: "管理者", isAdmin: true, isStore: false },
     "9001":  { name: "倶知安ニセコ店", isAdmin: true, isStore: true },
     "590":   { name: "村田修", isAdmin: false, isStore: false },
     "29308": { name: "渡邊稲穂", isAdmin: false, isStore: false },
     "29309": { name: "上麻琴", isAdmin: false, isStore: false },
     "29490": { name: "宮崎麻耶", isAdmin: false, isStore: false },
     "29772": { name: "千葉翼", isAdmin: false, isStore: false },
     "29835": { name: "高橋明裕", isAdmin: false, isStore: false },
     "29955": { name: "本間みき", isAdmin: false, isStore: false },
     "30193": { name: "神奏羽", isAdmin: false, isStore: false },
     "30257": { name: "幅田さくら", isAdmin: false, isStore: false }
   };


   let currentUser = null;
   let currentStaffCode = null;
   let isAdminMode = false;
   let isStoreMode = false;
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



   if ("speechSynthesis" in window) {
     loadPreferredJapaneseVoice();
     window.speechSynthesis.onvoiceschanged = loadPreferredJapaneseVoice;
   }








   // ==========================================
   // 3. 下部検索ドックの上下スライド
   // ==========================================
   const mainBottomDock = document.getElementById("mainBottomDock");
   const toggleDockBtn = document.getElementById("toggleDockBtn");
   let isDockCollapsed = false;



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
     const timeStr = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
     const badgeEl = document.getElementById("clockBadgeText");
     if (badgeEl) badgeEl.textContent = timeStr;

     let navClock = document.getElementById("rmNavClockAboveSpeed");
     if (!navClock) {
       navClock = document.createElement("div");
       navClock.id = "rmNavClockAboveSpeed";
       document.body.appendChild(navClock);
     }
     navClock.textContent = timeStr;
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
       isStoreMode = Boolean(STAFF_LIST[code].isStore);
       isAdminMode = Boolean(STAFF_LIST[code].isAdmin) && !isStoreMode;
       if (STAFF_LIST[code]) {
  currentUser = STAFF_LIST[code].name;
  currentStaffCode = code;
  isStoreMode = Boolean(STAFF_LIST[code].isStore);
  isAdminMode = Boolean(STAFF_LIST[code].isAdmin) && !isStoreMode;

  if (isStoreMode) {
    window.location.href = "dispatch.html";
    return;
  }
       knownCompletedPinIds = null;
       knownActivePinIds = null;
       knownAdhocCompleteIds = null;

       document.getElementById("staffBadgeText").textContent = currentUser;
       document.getElementById("drawModeBtn").style.display = isStoreMode ? "none" : "flex";
       document.getElementById("bulkImportDictBtn").style.display = isAdminMode ? "inline-block" : "none";
       document.getElementById("adminStaffTrackerBtn").style.display = (isAdminMode || isStoreMode) ? "inline-block" : "none";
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










   // ==========================================
   // 6. お絵描き・道路作成・標識登録 ＆ 微調整モード（誤操作防止ロック）
   // ==========================================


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



  

  document.getElementById("exitDrawBtn").addEventListener("click", exitDrawMode);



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





   // ==========================================
   // 7. GPS追跡 ＆ 管理者向け現在地・目的地座標送信
   // ==========================================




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














   // ==========================================
   // 8. ルートプレビュー ＆ ナビ開始（カスタム道路のルート・音声自動統合）
   // ==========================================






   document.getElementById("cancelPreviewBtn").addEventListener("click", cancelRoutePreview);
   document.getElementById("confirmStartNavBtn").addEventListener("click", () => beginTurnByTurnNavigation(false));
   document.getElementById("previewSimBtn").addEventListener("click", () => beginTurnByTurnNavigation(true));







   // 目的地近くのカスタム道路を検索し、公道接続点〜目的地までの経路を合成する












   // ==========================================
   // 9. ナビ進行・音声案内
   // ==========================================










   // ==========================================
   // 9.5 カーナビ風 中央警告ポップアップ ＆ 天気スリップ注意
   // ==========================================
   let centerWarningTimer = null;
   let isOverspeedModalActive = false;
   let overspeedDismissedUntil = 0;
   let lastWeatherCheckTime = 0;
   let lastWeatherWarnKey = "";
   let lastWeatherWarnTime = 0;





   document.getElementById("centerWarningCloseBtn").addEventListener("click", () => {
     // 速度超過中に手動で「閉じる」を押した場合は10秒間だけ一時非表示（超過が続いていれば再表示）
     if (isOverspeedModalActive) {
       overspeedDismissedUntil = Date.now() + 10000;
     }
     hideCenterWarning();
   });


   // 現在地の天気を取得してスリップ・悪天候注意を案内（Open-Meteo API / 無料・キー不要）


   // ==========================================
   // 10. 速度計・任意登録標識（止まれ・横断歩道・速度制限・注意喚起）判定
   // ==========================================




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





   // ==========================================
   // 12. データ読込（ピン・検索辞書・共有道路＆標識・スタッフ現在地＆ルート監視・通知）
   // ==========================================


   // ==========================================
   // リスト外の配達完了通知送信処理
   // ==========================================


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




   // ==========================================
   // 管理者画面：スタッフ現在地・ルート表示 ＆ 3ボタン操作
   // ==========================================


   document.getElementById("adminStaffTrackerBtn").addEventListener("click", openStaffLiveSheet);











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




















   // ==========================================
   // ピン位置修正モード
   // ==========================================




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
  window.jutakuBuildings = jutakuBuildings;

  let isJutakuPlacing = false;
  let isFineTuneMode = false;
  let editingBuildingId = null;
  let pendingCoord = null;
  let selectedStampSize = "md";
  let mgrActiveTab = "pins";
  let _jutakuSyncRunning = false;
  let _jutakuSyncQueued = false;

 async function syncJutakuStampsToGas() {
  if (typeof fbPut !== "function" || typeof fbDelete !== "function") return;
  if (_jutakuSyncRunning) {
    _jutakuSyncQueued = true;
    return;
  }
  _jutakuSyncRunning = true;
  window._lastJutakuSaveTs = Date.now();
  try {
    if (!Array.isArray(jutakuBuildings) || jutakuBuildings.length === 0) {
      await fbDelete("shared_jutaku_stamps_v1");
    } else {
      await fbPut("shared_jutaku_stamps_v1", jutakuBuildings);
    }
  } catch (e) {
    console.error("住所スタンプ同期エラー:", e);
  } finally {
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
    const navHud = document.getElementById("navHudTop");
    const trulyNavigating =
      (typeof isNavigating !== "undefined" && Boolean(isNavigating)) ||
      Boolean(navHud && navHud.style.display !== "none" && navHud.offsetParent !== null);

    if (!trulyNavigating && document.body.classList.contains("nav-active")) {
      document.body.classList.remove("nav-active");
    }

    // ★ 現在時刻で昼夜を自動判定（17時〜翌6時を「夜」とする）
    const hour = new Date().getHours();
    const isNightTime = hour >= 17 || hour < 6;

    const useNight =
      mapThemeMode === "night" ||
      (mapThemeMode === "auto" && isNightTime);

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

      const APT_WORD_MAP = [
    ["garden", "ガーデン"],
    ["crystal", "クリスタル"],
    ["wood", "ウッド"],
    ["maison", "メゾン"],
    ["mansion", "マンション"],
    ["villa", "ヴィラ"],
    ["lodge", "ロッジ"],
    ["chalet", "シャレー"],
    ["house", "ハウス"],
    ["home", "ホーム"],
    ["court", "コート"],
    ["park", "パーク"],
    ["heights", "ハイツ"],
    ["hills", "ヒルズ"],
    ["hill", "ヒル"],
    ["residence", "レジデンス"],
    ["view", "ビュー"],
    ["snow", "スノー"],
    ["white", "ホワイト"],
    ["green", "グリーン"],
    ["forest", "フォレスト"],
    ["river", "リバー"],
    ["lake", "レイク"],
    ["mountain", "マウンテン"],
    ["north", "ノース"],
    ["south", "サウス"],
    ["east", "イースト"],
    ["west", "ウエスト"],
    ["central", "セントラル"],
    ["royal", "ロイヤル"],
    ["grand", "グランド"],
    ["palace", "パレス"],
    ["plaza", "プラザ"],
    ["square", "スクエア"],
    ["terrace", "テラス"],
    ["tower", "タワー"],
    ["niseko", "ニセコ"],
    ["kutchan", "倶知安"],
    ["hirafu", "ヒラフ"],
    ["annupuri", "アンヌプリ"],
    ["kabayama", "樺山"],
    ["takasago", "高砂"],
    ["birch", "バーチ"],
    ["pine", "パイン"],
    ["maple", "メープル"],
    ["star", "スター"],
    ["sun", "サン"],
    ["sky", "スカイ"],
    ["wind", "ウインド"],
    ["dream", "ドリーム"],
    ["shine", "シャイン"],
    ["bright", "ブライト"],
    ["pearl", "パール"],
    ["diamond", "ダイヤモンド"]
  ];

  function toMatchKey(str) {
    let s = normalizeSearchStr(str).toLowerCase();
    s = s.replace(/[\u3041-\u3096]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0x60));
    APT_WORD_MAP.forEach(([en, ja]) => {
      s = s.split(en).join(ja);
    });
    s = s.replace(/ヴィ/g, "ビ").replace(/ヴァ/g, "バ").replace(/ヴェ/g, "ベ").replace(/ヴォ/g, "ボ");
    return s;
  }

  function searchJutakuBuildings(query) {
    const qNorm = normalizeSearchStr(query);
    if (!qNorm) return [];

    const qKey = toMatchKey(query);
    const qCore = qNorm.replace(/^(北海道)?([^町市村]+郡)?/, "");

    return jutakuBuildings.filter(b => {
      const nNorm = normalizeSearchStr(b.name);
      const bnNorm = normalizeSearchStr(b.banchi);
      const areaNorm = normalizeSearchStr(b.area);
      const areaCore = areaNorm.replace(/^(北海道)?([^町市村]+郡)?/, "");

      const combined = `${areaNorm}${nNorm}${bnNorm}`;
      const combinedAlt = `${areaNorm}${bnNorm}${nNorm}`;
      const combinedCore = `${areaCore}${nNorm}${bnNorm}`;

      const nKey = toMatchKey(b.name);
      const fullKey = toMatchKey(`${b.area || ""}${b.name || ""}${b.banchi || ""}`);

      if (
        nNorm.includes(qNorm) ||
        bnNorm.includes(qNorm) ||
        combined.includes(qNorm) ||
        combinedAlt.includes(qNorm) ||
        (qCore && (combinedCore.includes(qCore) || bnNorm.includes(qCore)))
      ) {
        return true;
      }

      if (qKey && (nKey.includes(qKey) || fullKey.includes(qKey))) {
        return true;
      }

      const m = qNorm.match(/(\d+(?:-\d+)+)$/);
      if (m && bnNorm === m[1]) {
        if (!areaNorm) return true;
        const prefix = qCore.replace(m[1], "");
        if (!prefix || areaCore.includes(prefix)) return true;
      }

      return false;
    });
  }

  window.rmSearchJutaku = searchJutakuBuildings;
  window.rmJumpJutaku = jumpToJutakuBuilding;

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
    if (typeof setTargetFlag === "function") {
      setTargetFlag(b.lat, b.lng, label, true);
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
    const raw = String(keyword || "").trim();
    if (!raw) return;

    const cleaned = raw.replace(/[（）\(\)［］\[\]]/g, " ").trim();
    const coordMatch = cleaned.match(/(-?\d{1,2}\.\d+)\s*[,、\s]\s*(-?\d{1,3}\.\d+)/);
    if (coordMatch) {
      const lat = parseFloat(coordMatch[1]);
      const lng = parseFloat(coordMatch[2]);
      if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        addSearchHistory(`${lat.toFixed(6)}, ${lng.toFixed(6)}`);
        soInput.blur();
        searchScreen.style.display = "none";
        if (origInput) origInput.value = `${lat}, ${lng}`;
        if (typeof map !== "undefined" && map) {
          map.flyTo({ center: [lng, lat], zoom: 18, duration: 500 });
        }
        if (typeof setTargetFlag === "function") {
          setTargetFlag(lat, lng, `座標 (${lat.toFixed(5)}, ${lng.toFixed(5)})`, true);
        }
        return;
      }
    }

    let jMatches = searchJutakuBuildings(raw);

    if (jMatches.length === 0) {
      const banchiOnly = raw.match(/(\d+(?:-\d+)+)/);
      if (banchiOnly && banchiOnly[1]) {
        jMatches = searchJutakuBuildings(banchiOnly[1]);
      }
    }

    if (jMatches.length > 0) {
      jumpToJutakuBuilding(jMatches[0]);
      return;
    }

    addSearchHistory(raw);
    soInput.blur();
    searchScreen.style.display = "none";
    if (origInput) origInput.value = raw;
    if (typeof executeSearch === "function") executeSearch(raw, false);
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
  
  soInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.keyCode === 13) {
      e.preventDefault();
      submitToOriginalSearch(soInput.value);
    }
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
// ==========================================
// 専用「設定」画面（ライトデザイン・GPS/サーバー分割・実用設定）
// ※ 設定内容はスマホ内（localStorage）に自動保存されます
// ==========================================
(function setupDedicatedSettingsScreenV2() {
  const PREFS_KEY = "rm_app_prefs_v1";

  function loadPrefs() {
    const def = {
      voiceName: "",
      voiceRate: 1.0,
      routeLearning: true
    };
    try {
      return Object.assign({}, def, JSON.parse(localStorage.getItem(PREFS_KEY) || "{}"));
    } catch (e) {
      return def;
    }
  }

  function savePrefs(patch) {
    const next = Object.assign({}, loadPrefs(), patch);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch (e) {}
    return next;
  }

  function formatBytesJa(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  // 1) CSS（白ベースのシンプルデザイン）
  if (!document.getElementById("rmSettingsScreenStyle")) {
    const style = document.createElement("style");
    style.id = "rmSettingsScreenStyle";
    style.textContent = `
      #rmSettingsOverlay {
        position: fixed;
        inset: 0;
        background: #f8fafc;
        color: #0f172a;
        z-index: 99990;
        display: none;
        flex-direction: column;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      #rmSettingsOverlay.open { display: flex; }
      .rm-set-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 16px;
        border-bottom: 1px solid #e2e8f0;
        background: #ffffff;
        font-size: 16px;
        font-weight: 800;
        color: #0f172a;
      }
      .rm-set-back-btn, .rm-set-close-btn {
        background: none;
        border: none;
        color: #0284c7;
        font-size: 15px;
        font-weight: 700;
        padding: 4px 8px;
        cursor: pointer;
      }
      .rm-set-body {
        flex: 1;
        overflow-y: auto;
        padding: 12px 16px 32px;
      }
      .rm-set-section-title {
        font-size: 12px;
        font-weight: 700;
        color: #64748b;
        margin: 16px 4px 6px;
      }
      .rm-set-list {
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 12px;
        overflow: hidden;
      }
      .rm-set-item {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 15px 14px;
        border-bottom: 1px solid #f1f5f9;
        font-size: 15px;
        font-weight: 600;
        cursor: pointer;
      }
      .rm-set-item:last-child { border-bottom: none; }
      .rm-set-item:active { background: #f1f5f9; }
      .rm-set-arrow { color: #94a3b8; font-size: 18px; }
      .rm-status-card {
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 12px;
        padding: 14px;
        font-size: 14px;
        color: #0f172a;
      }
      .rm-status-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-weight: 800;
        margin-bottom: 12px;
      }
      .rm-btn-primary {
        background: #0284c7;
        color: #fff;
        border: none;
        border-radius: 8px;
        padding: 6px 12px;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }
      .rm-btn-primary:disabled { background: #94a3b8; }
      .rm-btn-danger {
        background: #fef2f2;
        color: #dc2626;
        border: 1px solid #fecaca;
        border-radius: 8px;
        padding: 8px 12px;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        width: 100%;
        margin-top: 12px;
      }
      .rm-status-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin: 10px 0;
        gap: 8px;
      }
      .rm-status-label { color: #475569; font-weight: 600; }
      .rm-status-value { font-weight: 700; color: #0f172a; }
      .rm-status-value.ok { color: #059669; }
      .rm-status-value.err { color: #dc2626; }
      .rm-status-bar-bg {
        width: 100%;
        height: 7px;
        background: #e2e8f0;
        border-radius: 999px;
        overflow: hidden;
        margin-top: 4px;
      }
      .rm-status-bar-fill {
        height: 100%;
        width: 0%;
        background: #0284c7;
        border-radius: 999px;
        transition: width 0.3s ease;
      }
      .rm-select {
        width: 100%;
        padding: 10px;
        border-radius: 8px;
        border: 1px solid #cbd5e1;
        background: #fff;
        font-size: 14px;
        margin-top: 6px;
      }
      .rm-toggle {
        width: 48px;
        height: 28px;
        accent-color: #0284c7;
      }
    `;
    document.head.appendChild(style);
  }

  // 2) GPS情報取得
  function refreshGpsView(ov) {
    const statusEl = ov.querySelector("#rmGpsStatus");
    const accEl = ov.querySelector("#rmGpsAcc");
    const timeEl = ov.querySelector("#rmGpsTime");
    if (!statusEl) return;

    if (typeof lastGpsAccuracy === "number" && lastGpsAccuracy > 0) {
      const acc = Math.round(lastGpsAccuracy);
      statusEl.textContent = acc <= 15 ? "良好" : acc <= 40 ? "普通" : "弱い";
      statusEl.className = "rm-status-value " + (acc <= 40 ? "ok" : "err");
      accEl.textContent = `±${acc} m`;
      timeEl.textContent = new Date().toLocaleTimeString("ja-JP");
    } else if (typeof currentPos !== "undefined" && currentPos) {
      statusEl.textContent = "取得済み";
      statusEl.className = "rm-status-value ok";
      accEl.textContent = "精度情報なし";
      timeEl.textContent = new Date().toLocaleTimeString("ja-JP");
    } else {
      statusEl.textContent = "未取得";
      statusEl.className = "rm-status-value err";
      accEl.textContent = "-";
      timeEl.textContent = "-";
    }
  }

  // 3) サーバー接続＆ストレージ使用量（実測 / 1GB）取得
  async function refreshServerView(ov) {
    const btn = ov.querySelector("#rmServerRefreshBtn");
    const srvEl = ov.querySelector("#rmSrvStatus");
    const pingEl = ov.querySelector("#rmSrvPing");
    const stgEl = ov.querySelector("#rmSrvStorage");
    const barEl = ov.querySelector("#rmSrvStorageBar");
    if (!srvEl) return;

    if (btn) {
      btn.disabled = true;
      btn.textContent = "確認中...";
    }

    try {
      const t0 = performance.now();
      const res = await fetch(`${FIREBASE_DB_URL}/.json?_t=${Date.now()}`, { cache: "no-store" });
      const ms = Math.round(performance.now() - t0);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const text = await res.text();
      const bytes = new Blob([text]).size;
      const pct = (bytes / (1024 * 1024 * 1024)) * 100;

      srvEl.textContent = "オンライン";
      srvEl.className = "rm-status-value ok";
      pingEl.textContent = `${ms} ms`;
      stgEl.textContent = `${formatBytesJa(bytes)} / 1 GB`;
      if (barEl) barEl.style.width = `${Math.min(100, Math.max(bytes > 0 ? 1 : 0, pct))}%`;
    } catch (e) {
      srvEl.textContent = "オフライン / エラー";
      srvEl.className = "rm-status-value err";
      pingEl.textContent = "-";
      stgEl.textContent = "取得不可";
      if (barEl) barEl.style.width = "0%";
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "更新";
      }
    }
  }

  // 4) 案内音声リスト読み込み
  function populateVoices(ov) {
    const sel = ov.querySelector("#rmVoiceSelect");
    if (!sel || !("speechSynthesis" in window)) return;
    const prefs = loadPrefs();
    const voices = window.speechSynthesis.getVoices().filter(v => v.lang && v.lang.startsWith("ja"));
    sel.innerHTML = `<option value="">端末の標準音声</option>`;
    voices.forEach(v => {
      const opt = document.createElement("option");
      opt.value = v.name;
      opt.textContent = v.name;
      if (v.name === prefs.voiceName) opt.selected = true;
      sel.appendChild(opt);
    });
  }

  // 5) 設定画面の土台
  function ensureOverlay() {
    let ov = document.getElementById("rmSettingsOverlay");
    if (ov) return ov;

    const prefs = loadPrefs();
    ov = document.createElement("div");
    ov.id = "rmSettingsOverlay";
    ov.innerHTML = `
      <div class="rm-set-header">
        <button type="button" id="rmSetBackBtn" class="rm-set-back-btn" style="visibility:hidden;">‹ 戻る</button>
        <span id="rmSetTitle">設定</span>
        <button type="button" id="rmSetCloseBtn" class="rm-set-close-btn">閉じる</button>
      </div>
      <div class="rm-set-body">
        <!-- トップ：項目一覧 -->
        <div id="rmSetMenuView">
          <div class="rm-set-section-title">システム状況</div>
          <div class="rm-set-list">
            <div class="rm-set-item" data-sub="gps">
              <span>GPS信号状況</span>
              <span class="rm-set-arrow">›</span>
            </div>
            <div class="rm-set-item" data-sub="server">
              <span>サーバー接続・保存容量</span>
              <span class="rm-set-arrow">›</span>
            </div>
          </div>

          <div class="rm-set-section-title">ナビ・アプリ設定（スマホに保存）</div>
          <div class="rm-set-list">
            <div class="rm-set-item" data-sub="voice">
              <span>案内音声</span>
              <span class="rm-set-arrow">›</span>
            </div>
            <div class="rm-set-item" data-sub="learning">
              <span>ルートの学習</span>
              <span class="rm-set-arrow">›</span>
            </div>
          </div>

          <div class="rm-set-section-title">データ</div>
          <div class="rm-set-list">
            <div class="rm-set-item" data-sub="sync">
              <span>データ管理・同期</span>
              <span class="rm-set-arrow">›</span>
            </div>
          </div>
        </div>

        <!-- 詳細1：GPS -->
        <div id="rmSetViewGps" style="display:none;">
          <div class="rm-status-card">
            <div class="rm-status-header">
              <span>GPS信号状況</span>
              <button type="button" id="rmGpsRefreshBtn" class="rm-btn-primary">更新</button>
            </div>
            <div class="rm-status-row">
              <span class="rm-status-label">受信状態</span>
              <span id="rmGpsStatus" class="rm-status-value">確認中...</span>
            </div>
            <div class="rm-status-row">
              <span class="rm-status-label">誤差（精度）</span>
              <span id="rmGpsAcc" class="rm-status-value">-</span>
            </div>
            <div class="rm-status-row">
              <span class="rm-status-label">最終確認</span>
              <span id="rmGpsTime" class="rm-status-value">-</span>
            </div>
          </div>
        </div>

        <!-- 詳細2：サーバー -->
        <div id="rmSetViewServer" style="display:none;">
          <div class="rm-status-card">
            <div class="rm-status-header">
              <span>サーバー状況</span>
              <button type="button" id="rmServerRefreshBtn" class="rm-btn-primary">更新</button>
            </div>
            <div class="rm-status-row">
              <span class="rm-status-label">接続状態</span>
              <span id="rmSrvStatus" class="rm-status-value">確認中...</span>
            </div>
            <div class="rm-status-row">
              <span class="rm-status-label">応答速度</span>
              <span id="rmSrvPing" class="rm-status-value">-</span>
            </div>
            <div class="rm-status-row">
              <span class="rm-status-label">ストレージ使用量</span>
              <span id="rmSrvStorage" class="rm-status-value">-</span>
            </div>
            <div class="rm-status-bar-bg">
              <div id="rmSrvStorageBar" class="rm-status-bar-fill"></div>
            </div>
          </div>
        </div>

        <!-- 詳細3：案内音声 -->
        <div id="rmSetViewVoice" style="display:none;">
          <div class="rm-status-card">
            <div class="rm-status-label">使用する音声（日本語）</div>
            <select id="rmVoiceSelect" class="rm-select"></select>

            <div class="rm-status-row" style="margin-top:16px;">
              <span class="rm-status-label">話す速さ</span>
              <span id="rmVoiceRateLabel" class="rm-status-value">${prefs.voiceRate.toFixed(1)}倍</span>
            </div>
            <input type="range" id="rmVoiceRateRange" min="0.8" max="1.5" step="0.1" value="${prefs.voiceRate}" style="width:100%;">

            <button type="button" id="rmVoiceTestBtn" class="rm-btn-primary" style="width:100%; margin-top:14px; padding:10px;">🔊 テスト再生</button>
          </div>
        </div>

        <!-- 詳細4：ルート学習 -->
        <div id="rmSetViewLearning" style="display:none;">
          <div class="rm-status-card">
            <div class="rm-status-row">
              <span class="rm-status-label">よく通るルートを学習する</span>
              <input type="checkbox" id="rmLearningToggle" class="rm-toggle" ${prefs.routeLearning ? "checked" : ""}>
            </div>
            <div style="font-size:12px; color:#64748b; margin-top:6px;">
              ※ 設定はこのスマホ内に保存されます。
            </div>
            <button type="button" id="rmLearningResetBtn" class="rm-btn-danger">学習データをリセット</button>
          </div>
        </div>

        <!-- 詳細5：データ管理・同期 -->
        <div id="rmSetViewSync" style="display:none;">
          <div class="rm-status-card">
            <div class="rm-status-row">
              <span class="rm-status-label">最新データ同期</span>
              <button type="button" id="rmSetSyncNowBtn" class="rm-btn-primary">今すぐ同期</button>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(ov);

    const backBtn = ov.querySelector("#rmSetBackBtn");
    const closeBtn = ov.querySelector("#rmSetCloseBtn");
    const titleEl = ov.querySelector("#rmSetTitle");
    const views = {
      menu: ov.querySelector("#rmSetMenuView"),
      gps: ov.querySelector("#rmSetViewGps"),
      server: ov.querySelector("#rmSetViewServer"),
      voice: ov.querySelector("#rmSetViewVoice"),
      learning: ov.querySelector("#rmSetViewLearning"),
      sync: ov.querySelector("#rmSetViewSync")
    };

    function showView(key, title) {
      Object.values(views).forEach(el => (el.style.display = "none"));
      views[key].style.display = "block";
      backBtn.style.visibility = key === "menu" ? "hidden" : "visible";
      titleEl.textContent = title;
    }

    backBtn.onclick = () => showView("menu", "設定");
    closeBtn.onclick = () => {
      showView("menu", "設定");
      ov.classList.remove("open");
    };

    ov.querySelectorAll(".rm-set-item").forEach(item => {
      item.addEventListener("click", () => {
        const sub = item.getAttribute("data-sub");
        if (sub === "gps") {
          showView("gps", "GPS信号状況");
          refreshGpsView(ov);
        } else if (sub === "server") {
          showView("server", "サーバー状況");
          refreshServerView(ov);
        } else if (sub === "voice") {
          showView("voice", "案内音声");
          populateVoices(ov);
        } else if (sub === "learning") {
          showView("learning", "ルートの学習");
        } else if (sub === "sync") {
          showView("sync", "データ管理・同期");
        }
      });
    });

    // ボタン・入力イベント
    ov.querySelector("#rmGpsRefreshBtn").onclick = () => refreshGpsView(ov);
    ov.querySelector("#rmServerRefreshBtn").onclick = () => refreshServerView(ov);

    ov.querySelector("#rmVoiceSelect").onchange = e => savePrefs({ voiceName: e.target.value });
    ov.querySelector("#rmVoiceRateRange").oninput = e => {
      const rate = parseFloat(e.target.value);
      ov.querySelector("#rmVoiceRateLabel").textContent = `${rate.toFixed(1)}倍`;
      savePrefs({ voiceRate: rate });
    };
    ov.querySelector("#rmVoiceTestBtn").onclick = () => {
      if (!("speechSynthesis" in window)) return;
      const p = loadPrefs();
      const u = new SpeechSynthesisUtterance("およそ100メートル先、右方向です。");
      u.lang = "ja-JP";
      u.rate = p.voiceRate || 1.0;
      if (p.voiceName) {
        const found = window.speechSynthesis.getVoices().find(v => v.name === p.voiceName);
        if (found) u.voice = found;
      }
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    };

    ov.querySelector("#rmLearningToggle").onchange = e => savePrefs({ routeLearning: e.target.checked });
    ov.querySelector("#rmLearningResetBtn").onclick = () => {
      if (!confirm("このスマホに保存されたルート学習データをリセットしますか？")) return;
      Object.keys(localStorage).forEach(k => {
        if (k.toLowerCase().includes("learn")) localStorage.removeItem(k);
      });
      alert("リセットしました。");
    };

    ov.querySelector("#rmSetSyncNowBtn").onclick = () => {
      const existingSync = document.getElementById("syncBtn");
      if (existingSync) existingSync.click();
    };

    if ("speechSynthesis" in window) {
      window.speechSynthesis.onvoiceschanged = () => populateVoices(ov);
    }

    return ov;
  }

  // 6) 下部タブの「設定」が押されたときだけ開く
  document.addEventListener(
    "click",
    (e) => {
      const target = e.target && e.target.closest("button, div, a, span");
      if (!target) return;
      const text = (target.textContent || "").trim();
      if (text === "設定" && target.closest("nav, footer, [class*='tab'], [class*='bottom']")) {
        e.preventDefault();
        e.stopPropagation();
        ensureOverlay().classList.add("open");
      }
    },
    true
  );
})();

// ==========================================
// マイ宅配（当日1日のみ端末保存・0時自動消去・名前表示）
// ==========================================
(function setupMyDeliveryDaily() {
  const MY_DELIVERY_KEY = "rm_my_deliveries_daily_v1";

  function getTodayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function getNowTimeStr() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  // ログイン中の名前を取得
  function getLoggedInStaffName() {
    const badge = document.getElementById("staffBadgeText");
    const name = badge && badge.textContent ? badge.textContent.trim() : "";
    if (name && name !== "担当") return name;
    return localStorage.getItem("staffName") || localStorage.getItem("staffCode") || "スタッフ";
  }

  // 当日データ読み込み（0時を過ぎて別の日になっていたら自動消去）
  function loadTodayDeliveries() {
    const today = getTodayStr();
    try {
      const saved = JSON.parse(localStorage.getItem(MY_DELIVERY_KEY) || "null");
      if (saved && saved.date === today && Array.isArray(saved.items)) {
        return saved.items;
      }
    } catch (e) {}
    // 日付が違う or データなし → 0時リセット
    saveTodayDeliveries([]);
    return [];
  }

  function saveTodayDeliveries(items) {
    try {
      localStorage.setItem(
        MY_DELIVERY_KEY,
        JSON.stringify({ date: getTodayStr(), items: items })
      );
    } catch (e) {}
  }

  // 現在ルート案内中かどうかを判定
  function isCurrentlyNavigating() {
    const hud = document.getElementById("navHudTop");
    return !!(hud && hud.style.display !== "none" && hud.offsetParent !== null);
  }

  // 管理者（サーバー）から転送された新規配達を追加する関数
  window.addTransferredDeliveryToMyList = function (order) {
    const items = loadTodayDeliveries();
    const newItem = {
      id: order.id || `ord_${Date.now()}`,
      name: order.name || order.buildingName || "転送された配達先",
      address: order.address || "",
      lat: Number(order.lat),
      lng: Number(order.lng),
      receivedAt: getNowTimeStr(),
      done: false,
      doneAt: ""
    };
    items.unshift(newItem);
    saveTodayDeliveries(items);
    window.renderMyDeliveryScreen();

    // 現在ルート案内中じゃなければ自動でルート案内開始
    if (!isCurrentlyNavigating() && !Number.isNaN(newItem.lat) && !Number.isNaN(newItem.lng)) {
      window.currentActiveDeliveryId = newItem.id;
      if (typeof startNavigationTo === "function") {
        startNavigationTo(newItem.lat, newItem.lng, newItem.name);
      } else if (typeof startRoutePreview === "function") {
        startRoutePreview(newItem.lat, newItem.lng, newItem.name);
      }
    }
  };

  // 配達完了（「済み」＋時刻記録）
  window.markMyDeliveryDone = function (id) {
    const items = loadTodayDeliveries();
    const target = id
      ? items.find(x => x.id === id)
      : items.find(x => !x.done);
    if (!target) return;
    target.done = true;
    target.doneAt = getNowTimeStr();
    saveTodayDeliveries(items);
    window.renderMyDeliveryScreen();
  };

  // 「ナビ終了」ボタンが押されたら自動で「済み」にして当日記録に残す
  document.addEventListener("click", (e) => {
    const btn = e.target && e.target.closest("#endNavBtn");
    if (!btn) return;
    window.markMyDeliveryDone(window.currentActiveDeliveryId || null);
    window.currentActiveDeliveryId = null;
  });

  // 画面描画（コード検索欄の代わりに名前＋当日一覧を表示）
  window.renderMyDeliveryScreen = function () {
    const overlay = document.getElementById("rmMyDeliveryOverlay");
    if (!overlay) return;

    const staffName = getLoggedInStaffName();
    const items = loadTodayDeliveries();
    const doneCount = items.filter(x => x.done).length;

    overlay.querySelector("#rmMdStaffName").textContent = staffName;
    overlay.querySelector("#rmMdDateLabel").textContent = `本日 (${getTodayStr()})`;
    overlay.querySelector("#rmMdDoneCount").textContent = `${doneCount}`;
    overlay.querySelector("#rmMdTotalCount").textContent = `${items.length}`;

    const listEl = overlay.querySelector("#rmMdList");
    if (items.length === 0) {
      listEl.innerHTML = `<div style="text-align:center; color:#64748b; padding:24px 0; font-size:13px;">本日の配達はまだありません</div>`;
      return;
    }

    listEl.innerHTML = items
      .map(
        it => `
        <div class="rm-md-item ${it.done ? "is-done" : ""}">
          <div style="flex:1; min-width:0;">
            <div class="rm-md-item-title">${it.name}</div>
            <div class="rm-md-item-sub">${it.address || "住所情報なし"} ・ 受信 ${it.receivedAt}</div>
          </div>
          <div style="text-align:right; flex-shrink:0;">
            ${
              it.done
                ? `<span class="rm-md-badge-done">済み</span><div class="rm-md-time">${it.doneAt}</div>`
                : `<button type="button" class="rm-md-btn-done" data-done-id="${it.id}">完了</button>`
            }
          </div>
        </div>`
      )
      .join("");

    listEl.querySelectorAll("[data-done-id]").forEach(b => {
      b.onclick = () => window.markMyDeliveryDone(b.getAttribute("data-done-id"));
    });
  };

  // 専用オーバーレイ作成
  function ensureOverlay() {
    let ov = document.getElementById("rmMyDeliveryOverlay");
    if (ov) return ov;

    if (!document.getElementById("rmMyDeliveryStyle")) {
      const style = document.createElement("style");
      style.id = "rmMyDeliveryStyle";
      style.textContent = `
        #rmMyDeliveryOverlay {
          position: fixed; inset: 0; background: #f8fafc; color: #0f172a;
          z-index: 99985; display: none; flex-direction: column;
        }
        #rmMyDeliveryOverlay.open { display: flex; }
        .rm-md-header {
          display: flex; justify-content: space-between; align-items: center;
          padding: 14px 16px; background: #fff; border-bottom: 1px solid #e2e8f0;
          font-weight: 800; font-size: 16px;
        }
        .rm-md-hero {
          background: #0f172a; color: #fff; border-radius: 14px;
          padding: 16px; margin: 12px 16px;
        }
        .rm-md-list {
          flex: 1; overflow-y: auto; padding: 0 16px 24px;
        }
        .rm-md-item {
          display: flex; align-items: center; gap: 10px;
          background: #fff; border: 1px solid #e2e8f0; border-radius: 12px;
          padding: 12px 14px; margin-bottom: 8px;
        }
        .rm-md-item.is-done { opacity: 0.78; background: #f1f5f9; }
        .rm-md-item-title { font-weight: 800; font-size: 14px; color: #0f172a; }
        .rm-md-item-sub { font-size: 12px; color: #64748b; margin-top: 2px; }
        .rm-md-badge-done {
          display: inline-block; background: #dcfce7; color: #15803d;
          font-weight: 800; font-size: 12px; padding: 3px 8px; border-radius: 999px;
        }
        .rm-md-time { font-size: 11px; color: #64748b; margin-top: 2px; }
        .rm-md-btn-done {
          background: #0284c7; color: #fff; border: none; border-radius: 8px;
          padding: 6px 12px; font-size: 12px; font-weight: 700; cursor: pointer;
        }
      `;
      document.head.appendChild(style);
    }

    ov = document.createElement("div");
    ov.id = "rmMyDeliveryOverlay";
    ov.innerHTML = `
      <div class="rm-md-header">
        <span>マイ宅配（本日記録）</span>
        <button type="button" id="rmMdCloseBtn" style="background:none;border:none;color:#0284c7;font-size:18px;font-weight:800;cursor:pointer;">✕</button>
      </div>
      <div class="rm-md-hero">
        <div style="font-size:12px;color:#cbd5e1;">ログイン中：<strong id="rmMdStaffName" style="color:#fff;">-</strong></div>
        <div id="rmMdDateLabel" style="font-size:13px;margin-top:6px;">本日</div>
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:6px;">
          <div><span id="rmMdDoneCount" style="font-size:32px;font-weight:900;color:#2dd4bf;">0</span> <span style="font-size:14px;">件完了</span></div>
          <div style="font-size:12px;color:#cbd5e1;">本日の合計 <span id="rmMdTotalCount">0</span> 件（0時自動リセット）</div>
        </div>
      </div>
      <div class="rm-md-list" id="rmMdList"></div>
    `;
    document.body.appendChild(ov);
    ov.querySelector("#rmMdCloseBtn").onclick = () => ov.classList.remove("open");
    return ov;
  }

    // 「My配達地点」／「マイ宅配」／下タブの「記録」が押されたときに新しい画面だけを開く
  document.addEventListener("click", (e) => {
    const btn = e.target && e.target.closest("#mySpotsBtn, button, div, a, span");
    if (!btn) return;
    const text = (btn.textContent || "").trim();
    const isRecordTab = text === "記録" && btn.closest("nav, footer, [class*='tab'], [class*='bottom']");

    if (btn.id === "mySpotsBtn" || text === "マイ宅配" || isRecordTab) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const ov = ensureOverlay();
      window.renderMyDeliveryScreen();
      ov.classList.add("open");
    }
  }, true);
})();

// ==========================================
// マイ宅配（本日記録）＋ 専用「宅配完了」ポップ ＋ 転送受信修正
// ==========================================
(function setupMyDeliveryDaily() {
  const MY_DELIVERY_KEY = "rm_my_deliveries_daily_v1";

  function getTodayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function getNowTimeStr() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  function getLoggedInStaffName() {
    const badge = document.getElementById("staffBadgeText");
    const name = badge && badge.textContent ? badge.textContent.trim() : "";
    if (name && name !== "担当") return name;
    return localStorage.getItem("staffName") || localStorage.getItem("staffCode") || "スタッフ";
  }

  function loadTodayDeliveries() {
    const today = getTodayStr();
    try {
      const saved = JSON.parse(localStorage.getItem(MY_DELIVERY_KEY) || "null");
      if (saved && saved.date === today && Array.isArray(saved.items)) {
        return saved.items;
      }
    } catch (e) {}
    saveTodayDeliveries([]);
    return [];
  }

  function saveTodayDeliveries(items) {
    try {
      localStorage.setItem(MY_DELIVERY_KEY, JSON.stringify({ date: getTodayStr(), items }));
    } catch (e) {}
  }

  function isCurrentlyNavigating() {
    const hud = document.getElementById("navHudTop");
    return !!(hud && hud.style.display !== "none" && hud.offsetParent !== null);
  }

  // ① 専用「宅配完了」ポップ（横断歩道とは別・押すまでずっと表示）
  function ensureArrivalPopup() {
    let modal = document.getElementById("rmArrivalDoneModal");
    if (modal) return modal;

    modal = document.createElement("div");
    modal.id = "rmArrivalDoneModal";
    modal.style.cssText = `
      position: fixed; inset: 0; z-index: 99995;
      display: none; align-items: center; justify-content: center;
      background: rgba(15, 23, 42, 0.35); padding: 20px;
    `;
    modal.innerHTML = `
      <div style="width:100%; max-width:340px; background:#0f172a; color:#fff; border-radius:20px; overflow:hidden; box-shadow:0 20px 40px rgba(0,0,0,0.4); text-align:center;">
        <div style="padding:26px 20px 20px;">
          <div style="font-size:44px; line-height:1;">📦</div>
          <div id="rmArrivalTitle" style="font-size:20px; font-weight:900; margin-top:12px;">目的地付近に到着しました</div>
          <div id="rmArrivalSub" style="font-size:13px; color:#cbd5e1; margin-top:6px;">配達が終わったら下のボタンを押してください</div>
        </div>
        <button type="button" id="rmArrivalConfirmBtn" style="width:100%; border:none; background:#10b981; color:#fff; padding:16px; font-size:16px; font-weight:900; cursor:pointer;">
          ✓ 宅配完了（押すまで表示）
        </button>
      </div>
    `;
    document.body.appendChild(modal);

    modal.querySelector("#rmArrivalConfirmBtn").onclick = () => {
      modal.style.display = "none";
      window.markMyDeliveryDone(window.currentActiveDeliveryId || null);
      window.currentActiveDeliveryId = null;
      const endBtn = document.getElementById("endNavBtn");
      if (endBtn) endBtn.click();
    };
    return modal;
  }

  window.showArrivalDonePopup = function (placeName) {
    const modal = ensureArrivalPopup();
    modal.querySelector("#rmArrivalSub").textContent = placeName
      ? `「${placeName}」の配達が完了したら押してください`
      : "配達が終わったら下のボタンを押してください";
    modal.style.display = "flex";
  };

    // ③ 店舗・管理者から転送された新規配達を受け取る（destLat/destLng＋配達時間対応）
  window.addTransferredDeliveryToMyList = function (order) {
    const items = loadTodayDeliveries();
    const id = order.cmdId || order.id || `ord_${Date.now()}`;
    // 重複防止
    if (items.some(x => x.id === id)) return;

    const lat = Number(order.destLat ?? order.lat);
    const lng = Number(order.destLng ?? order.lng);
    const name = order.destName || order.name || order.buildingName || "転送された配達先";
    const deliveryTime = order.deliveryTime || "";

    const newItem = {
      id,
      name,
      address: order.address || "",
      deliveryTime,
      lat: Number.isNaN(lat) ? null : lat,
      lng: Number.isNaN(lng) ? null : lng,
      receivedAt: getNowTimeStr(),
      done: false,
      doneAt: ""
    };
    items.unshift(newItem);
    saveTodayDeliveries(items);
    window.renderMyDeliveryScreen();

    // 現在ルート案内中じゃなければ自動でルート案内開始
    if (!isCurrentlyNavigating() && newItem.lat !== null && newItem.lng !== null) {
      window.currentActiveDeliveryId = newItem.id;
      if (typeof openRoutePreview === "function") {
        openRoutePreview(newItem.lat, newItem.lng, newItem.name);
      } else if (typeof startNavigationTo === "function") {
        startNavigationTo(newItem.lat, newItem.lng, newItem.name);
      }
    }
  };

  // ② 完了記録（「済み」＋時刻を確実にマイ宅配へ追加）
  window.markMyDeliveryDone = function (id, fallbackLabel) {
    const items = loadTodayDeliveries();
    let target = id ? items.find(x => x.id === id) : items.find(x => !x.done);

    if (target) {
      target.done = true;
      target.doneAt = getNowTimeStr();
    } else {
      // リストに無い通常の配達（検索→ナビ完了など）も当日の「済み」として記録する
      const label = fallbackLabel || (typeof navDestination !== "undefined" && navDestination && navDestination.name) || "配達先";
      items.unshift({
        id: `done_${Date.now()}`,
        name: label,
        address: "",
        deliveryTime: "",
        lat: null,
        lng: null,
        receivedAt: getNowTimeStr(),
        done: true,
        doneAt: getNowTimeStr()
      });
    }
    saveTodayDeliveries(items);
    window.renderMyDeliveryScreen();
  };

  // 下部の「✓ 宅配完了」ボタン（#rmNavCompleteBtn）や「ナビ終了」に連動
  document.addEventListener("click", (e) => {
    const doneBtn = e.target && e.target.closest("#rmNavCompleteBtn");
    if (doneBtn) {
      window.markMyDeliveryDone(window.currentActiveDeliveryId || null);
      window.currentActiveDeliveryId = null;
      return;
    }
  });

    // 画面描画（未完了の配達先に「ナビ」ボタンを追加）
  window.renderMyDeliveryScreen = function () {
    const overlay = document.getElementById("rmMyDeliveryOverlay");
    if (!overlay) return;

    const items = loadTodayDeliveries();
    const doneCount = items.filter(x => x.done).length;

    overlay.querySelector("#rmMdStaffName").textContent = getLoggedInStaffName();
    overlay.querySelector("#rmMdDateLabel").textContent = `本日 (${getTodayStr()})`;
    overlay.querySelector("#rmMdDoneCount").textContent = `${doneCount}`;
    overlay.querySelector("#rmMdTotalCount").textContent = `${items.length}`;

    const listEl = overlay.querySelector("#rmMdList");
    if (items.length === 0) {
      listEl.innerHTML = `<div style="text-align:center; color:#64748b; padding:24px 0; font-size:13px;">本日の配達はまだありません</div>`;
      return;
    }

    listEl.innerHTML = items.map(it => {
      const hasCoord = it.lat !== null && it.lng !== null && !Number.isNaN(Number(it.lat)) && !Number.isNaN(Number(it.lng));
      return `
        <div class="rm-md-item ${it.done ? "is-done" : ""}">
          <div style="flex:1; min-width:0;">
            <div class="rm-md-item-title">${it.name}</div>
            <div class="rm-md-item-sub">${it.address || "本日の配達"} ・ ${it.receivedAt}</div>
          </div>
          <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
            ${it.done
              ? `<div style="text-align:right;"><span class="rm-md-badge-done">済み</span><div class="rm-md-time">${it.doneAt}</div></div>`
              : `
                ${hasCoord ? `<button type="button" class="rm-md-btn-nav" data-nav-id="${it.id}" style="background:#0d9488;color:#fff;border:none;border-radius:8px;padding:6px 10px;font-size:12px;font-weight:800;cursor:pointer;">ナビ</button>` : ""}
                <button type="button" class="rm-md-btn-done" data-done-id="${it.id}">完了</button>
              `
            }
          </div>
        </div>
      `;
    }).join("");

    // 「ナビ」ボタン：マイ宅配を閉じてその配達先へそのままナビ開始
    listEl.querySelectorAll("[data-nav-id]").forEach(b => {
      b.onclick = () => {
        const target = items.find(x => x.id === b.getAttribute("data-nav-id"));
        if (!target) return;
        window.currentActiveDeliveryId = target.id;
        overlay.classList.remove("open");
        if (typeof startNavigationTo === "function") {
          startNavigationTo(Number(target.lat), Number(target.lng), target.name);
        } else if (typeof openRoutePreview === "function") {
          openRoutePreview(Number(target.lat), Number(target.lng), target.name);
          setTimeout(() => {
            const goBtn = document.getElementById("confirmStartNavBtn");
            if (goBtn) goBtn.click();
          }, 600);
        }
      };
    });

    // 「完了」ボタン
    listEl.querySelectorAll("[data-done-id]").forEach(b => {
      b.onclick = () => window.markMyDeliveryDone(b.getAttribute("data-done-id"));
    });
  };
  function ensureOverlay() {
    let ov = document.getElementById("rmMyDeliveryOverlay");
    if (ov) return ov;

    if (!document.getElementById("rmMyDeliveryStyle")) {
      const style = document.createElement("style");
      style.id = "rmMyDeliveryStyle";
      style.textContent = `
        #rmMyDeliveryOverlay {
          position: fixed; inset: 0; background: #f8fafc; color: #0f172a;
          z-index: 99985; display: none; flex-direction: column;
        }
        #rmMyDeliveryOverlay.open { display: flex; }
        .rm-md-header {
          display: flex; justify-content: space-between; align-items: center;
          padding: 14px 16px; background: #fff; border-bottom: 1px solid #e2e8f0;
          font-weight: 800; font-size: 16px;
        }
        .rm-md-hero {
          background: #0f172a; color: #fff; border-radius: 14px;
          padding: 16px; margin: 12px 16px;
        }
        .rm-md-list { flex: 1; overflow-y: auto; padding: 0 16px 24px; }
        .rm-md-item {
          display: flex; align-items: center; gap: 10px;
          background: #fff; border: 1px solid #e2e8f0; border-radius: 12px;
          padding: 12px 14px; margin-bottom: 8px;
        }
        .rm-md-item.is-done { opacity: 0.78; background: #f1f5f9; }
        .rm-md-item-title { font-weight: 800; font-size: 14px; color: #0f172a; }
        .rm-md-item-sub { font-size: 12px; color: #64748b; margin-top: 2px; }
        .rm-md-badge-done {
          display: inline-block; background: #dcfce7; color: #15803d;
          font-weight: 800; font-size: 12px; padding: 3px 8px; border-radius: 999px;
        }
        .rm-md-time { font-size: 11px; color: #64748b; margin-top: 2px; }
        .rm-md-btn-done {
          background: #0284c7; color: #fff; border: none; border-radius: 8px;
          padding: 6px 12px; font-size: 12px; font-weight: 700; cursor: pointer;
        }
      `;
      document.head.appendChild(style);
    }

    ov = document.createElement("div");
    ov.id = "rmMyDeliveryOverlay";
    ov.innerHTML = `
      <div class="rm-md-header">
        <span>マイ宅配（本日記録）</span>
        <button type="button" id="rmMdCloseBtn" style="background:none;border:none;color:#0284c7;font-size:18px;font-weight:800;cursor:pointer;">✕</button>
      </div>
      <div class="rm-md-hero">
        <div style="font-size:12px;color:#cbd5e1;">ログイン中：<strong id="rmMdStaffName" style="color:#fff;">-</strong></div>
        <div id="rmMdDateLabel" style="font-size:13px;margin-top:6px;">本日</div>
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:6px;">
          <div><span id="rmMdDoneCount" style="font-size:32px;font-weight:900;color:#2dd4bf;">0</span> <span style="font-size:14px;">件完了</span></div>
          <div style="font-size:12px;color:#cbd5e1;">本日の合計 <span id="rmMdTotalCount">0</span> 件（0時自動リセット）</div>
        </div>
      </div>
      <div class="rm-md-list" id="rmMdList"></div>
    `;
    document.body.appendChild(ov);
    ov.querySelector("#rmMdCloseBtn").onclick = () => ov.classList.remove("open");
    return ov;
  }

  document.addEventListener("click", (e) => {
    const btn = e.target && e.target.closest("#mySpotsBtn, button, div, a, span");
    if (!btn) return;
    const text = (btn.textContent || "").trim();
    const isRecordTab = text === "記録" && btn.closest("nav, footer, [class*='tab'], [class*='bottom']");

    if (btn.id === "mySpotsBtn" || text === "マイ宅配" || isRecordTab) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const ov = ensureOverlay();
      window.renderMyDeliveryScreen();
      ov.classList.add("open");
    }
  }, true);
})();

  // ★ 直近のナビ先（建物名・住所）を記憶して、完了時に必ず「配達先」ではなく実名で記録する
  window._lastNavLabel = "";
  window._lastNavAddress = "";

  if (typeof openRoutePreview === "function") {
    const _origPreview = openRoutePreview;
    window.openRoutePreview = function (lat, lng, name, ...rest) {
      if (name) {
        window._lastNavLabel = String(name).trim();
        window._lastNavAddress = String(name).trim();
      }
      return _origPreview.call(this, lat, lng, name, ...rest);
    };
  }

  // ★ 警告ポップ（止まれ・横断歩道・速度超過）の閉じるボタンに「宅配完了」を出させないガード
  setInterval(() => {
    const warnClose = document.getElementById("centerWarningCloseBtn");
    if (warnClose && warnClose.textContent.includes("宅配完了")) {
      warnClose.textContent = "閉じる";
      warnClose.style.background = "";
    }
  }, 200);

  // ★ 下部「✓ 宅配完了」ボタンを押したときに、実名・住所付きでマイ宅配へ記録
  const _origMarkDone = window.markMyDeliveryDone;
  window.markMyDeliveryDone = function (id, fallbackLabel) {
    const realName =
      fallbackLabel ||
      (typeof navDestination !== "undefined" && navDestination && navDestination.name) ||
      window._lastNavLabel ||
      (typeof lastSearchedAddress !== "undefined" && lastSearchedAddress) ||
      "配達先";
    return _origMarkDone(id, realName);
  };

      // ★ QRコード読み込み強化（URLデコード → 住宅地図の建物名/番地を最優先ヒット）
  if (typeof handleQrData === "function") {
    const _origHandleQr = handleQrData;
    window.handleQrData = function (rawText) {
      let text = String(rawText || "").trim();
      if (!text) return;

      // 1) GoogleマップURL（?q=...）なら、q= の中身だけを取り出して日本語デコード
      try {
        if (/^https?:\/\//i.test(text)) {
          const u = new URL(text);
          const qParam = u.searchParams.get("q") || u.searchParams.get("query");
          if (qParam) {
            text = decodeURIComponent(qParam).replace(/\+/g, " ").trim();
          }
        }
      } catch (e) {}

      // 2) 緯度・経度が含まれている場合はその座標へ即ピン移動
      const cleaned = text.replace(/[（）\(\)［］\[\]]/g, " ");
      const coord = cleaned.match(/(-?\d{1,2}\.\d{3,})\s*[,、\s]\s*(-?\d{1,3}\.\d{3,})/);
      if (coord) {
        const lat = parseFloat(coord[1]);
        const lng = parseFloat(coord[2]);
        if (!isNaN(lat) && !isNaN(lng)) {
          window._lastNavLabel = `QR座標 (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
          if (typeof map !== "undefined" && map) map.flyTo({ center: [lng, lat], zoom: 18, duration: 500 });
          if (typeof setTargetFlag === "function") setTargetFlag(lat, lng, window._lastNavLabel, true);
          if (typeof stopQrScan === "function") stopQrScan();
          return;
        }
      }

      const compact = text.replace(/\r?\n/g, " ").trim();
      window._lastNavLabel = compact;
      window._lastNavAddress = compact;
      if (typeof stopQrScan === "function") stopQrScan();

      // 3) まず登録済みの「住宅地図」で探す（全文 → 番地だけ抽出 例: 208-25）
      if (typeof window.rmSearchJutaku === "function" && typeof window.rmJumpJutaku === "function") {
        let jMatches = window.rmSearchJutaku(compact);
        if (jMatches.length === 0) {
          const banchiOnly = compact.match(/(\d+(?:-\d+)+)/);
          if (banchiOnly && banchiOnly[1]) {
            jMatches = window.rmSearchJutaku(banchiOnly[1]);
          }
        }
        if (jMatches.length > 0) {
          window.rmJumpJutaku(jMatches[0]);
          return;
        }
      }

      // 4) 住宅地図に無い場合だけ通常の住所検索へ渡す
      if (typeof executeSearch === "function") {
        executeSearch(compact, false);
      } else {
        _origHandleQr(compact);
      }
    };
  }

  // ★ ナビ中に目的地から35m以内に入ったら、自動消去されない専用の「宅配完了」ポップを出す
  let _arrivalPopupShownFor = "";
  setInterval(() => {
    if (typeof isNavigating === "undefined" || !isNavigating) {
      _arrivalPopupShownFor = "";
      return;
    }
    if (typeof navDestination === "undefined" || !navDestination || typeof userPos === "undefined" || !userPos) return;

    const destKey = `${navDestination.lat}_${navDestination.lng}`;
    if (_arrivalPopupShownFor === destKey) return;

    const dLat = (navDestination.lat - userPos.lat) * 111320;
    const dLng = (navDestination.lng - userPos.lng) * 111320 * Math.cos((userPos.lat * Math.PI) / 180);
    const distM = Math.hypot(dLat, dLng);

    if (distM <= 35) {
      _arrivalPopupShownFor = destKey;
      // 既存の警告ポップが出ていたら閉じて、専用ポップだけを押すまで表示
      if (typeof hideCenterWarning === "function") hideCenterWarning();
      window.showArrivalDonePopup(navDestination.name || window._lastNavLabel || "");
    }
  }, 1000);

  