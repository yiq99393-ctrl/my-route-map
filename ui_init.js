// === 元の行番号: 2221 〜 3760 行目 ===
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
// === 元の行番号: 6700 〜 7130 行目 ===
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