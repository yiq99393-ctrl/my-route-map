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
         const pLat = Number(p.lat);
         const pLng = Number(p.lng);
         if (!Number.isNaN(pLat) && !Number.isNaN(pLng) && distM(tapLat, tapLng, pLat, pLng) <= 35) {
           const m = typeof parsePinExtra === "function" ? parsePinExtra(p.memo) : {};
           const label = [m.address || p.name, p.name !== m.address ? p.name : "", m.room].filter(Boolean).join(" ");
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

            let fallbackRegText = "";
     let bestDist = Infinity;

     const considerCandidate = (latRaw, lngRaw, labelRaw, maxDistM, kindLabel) => {
       const pLat = Number(latRaw);
       const pLng = Number(lngRaw);
       const label = String(labelRaw || "").trim();
       if (Number.isNaN(pLat) || Number.isNaN(pLng) || !label) return;
       const d = distM(tapLat, tapLng, pLat, pLng);
       if (!Number.isNaN(d) && d <= maxDistM && d < bestDist) {
         bestDist = d;
         fallbackRegText = label;
         if (!regItems.some(it => it.text === label)) {
           regItems.push({ kind: kindLabel || "辞書", text: label, area: "" });
         }
       }
     };

     if (typeof searchDictPins !== "undefined" && Array.isArray(searchDictPins)) {
       searchDictPins.forEach(item => {
         if (!item) return;
         const m = typeof parsePinExtra === "function" ? parsePinExtra(item.memo) : {};
         const label = [m.address || item.address || item.name, item.room, m.room].filter(Boolean).join(" ");
         considerCandidate(item.lat, item.lng, label, 80, "検索辞書");
       });
     }

     if (typeof savedPins !== "undefined" && Array.isArray(savedPins)) {
       savedPins.forEach(p => {
         if (!p) return;
         const m = typeof parsePinExtra === "function" ? parsePinExtra(p.memo) : {};
         if (m.isSearchDict || String(p.name || "").startsWith("__")) {
           const label = [m.address || p.name, m.room].filter(Boolean).join(" ");
           considerCandidate(p.lat, p.lng, label, 80, "検索辞書");
         }
       });
     }

     if (typeof jutakuBuildings !== "undefined" && Array.isArray(jutakuBuildings)) {
       jutakuBuildings.forEach(b => {
         const label = [b.area, b.name, b.banchi].filter(Boolean).join(" ").trim();
         considerCandidate(b.lat, b.lng, label, 80, "住宅地図");
       });
     }

     const primaryRegText = regItems.length > 0 ? regItems[0].text : fallbackRegText;
     const hasLotInPreset = /\d+[-ー－]\d+|\d+番地?|\d+号/.test(presetAddr || "");

     if (primaryRegText && (!presetAddr || !hasLotInPreset)) {
       const merged = presetAddr && !primaryRegText.includes(presetAddr)
         ? `${presetAddr} ${primaryRegText}`.trim()
         : primaryRegText;
       addrEl.textContent = merged;
       lastSearchedAddress = merged;
       svBtn.style.bottom = `${sheet.offsetHeight + 12}px`;
     }

     if (!presetAddr) {
       if (primaryRegText) {
         addrEl.textContent = primaryRegText;
         lastSearchedAddress = primaryRegText;
         svBtn.style.bottom = `${sheet.offsetHeight + 12}px`;
         return;
       }
       const resolved = await fetchFullReverseAddress(tapLat, tapLng);
       if (resolved && sheet.style.display !== "none") {
         addrEl.textContent = resolved;
         lastSearchedAddress = resolved;
         svBtn.style.bottom = `${sheet.offsetHeight + 12}px`;
       }
     }
   }
