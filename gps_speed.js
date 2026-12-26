   function startGpsTracking() {
     if (!navigator.geolocation) return;
     navigator.geolocation.watchPosition(
       (pos) => {
         if (simTimer) return;
         const { latitude, longitude, heading, speed, accuracy } = pos.coords;
         if (accuracy && accuracy > 150 && userPos) return;
         const speedKmh = speed !== null && speed >= 0 ? Math.round(speed * 3.6) : 0;
         handlePositionUpdate(latitude, longitude, heading, speedKmh);
       },
       (err) => {
         console.warn("GPS警告:", err);
         // 高精度でタイムアウトした場合は通常精度で1回取得を試みる
         if (!userPos) {
           navigator.geolocation.getCurrentPosition(
             (p) => handlePositionUpdate(p.coords.latitude, p.coords.longitude, p.coords.heading, 0),
             () => {},
             { enableHighAccuracy: false, maximumAge: 60000, timeout: 10000 }
           );
         }
       },
       { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
     );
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

     if (isNavigating && Date.now() - lastWeatherCheckTime > 900000) {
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

     // 侵入方向が設定されている場合、現在の進行方向との差が±60度以内か判定
     const isHeadingMatch = (targetHeading) => {
       if (targetHeading === null || targetHeading === undefined || isNaN(targetHeading)) return true;
       const curH = (userPos && typeof userPos.heading === "number") ? userPos.heading : null;
       if (curH === null) return true;
       const diff = Math.abs(((curH - targetHeading + 540) % 360) - 180);
       return diff <= 60;
     };

     // 1) 任意登録された標識・注意喚起（止まれ・横断歩道・速度設定・自由注意）をチェック
     mapAnnotations.forEach((item, idx) => {
       if (item.type === "stamp") {
         if (!isHeadingMatch(item.heading)) return;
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

     // 3) 制限速度の更新（安定化：短時間に道路を跨ぐたびに切り替わらないようにする）
     let targetLimit = null;
     if (customSpeedOverride !== null) {
       targetLimit = customSpeedOverride;
     } else if (roadSpeedWays.length > 0) {
       let bestDist = 30, matchedWay = null;
       for (const way of roadSpeedWays) {
         const snap = snapToRoute(lat, lng, way.coords);
         if (snap.distance < bestDist) { bestDist = snap.distance; matchedWay = way; }
       }
       if (matchedWay) targetLimit = matchedWay.maxspeed;
     }

     if (targetLimit !== null && targetLimit !== currentSpeedLimit) {
       window._rmSpeedLimitCandidate = window._rmSpeedLimitCandidate || { limit: null, count: 0 };
       if (window._rmSpeedLimitCandidate.limit === targetLimit) {
         window._rmSpeedLimitCandidate.count++;
       } else {
         window._rmSpeedLimitCandidate = { limit: targetLimit, count: 1 };
       }

       // 社内設定(customSpeedOverride)は即時反映、通常道路は3回連続で一致したら切り替え
       const requiredCount = customSpeedOverride !== null ? 1 : 3;
       const cooldownOk = !window._rmLastLimitChangeAt || (Date.now() - window._rmLastLimitChangeAt > 12000);
       if (window._rmSpeedLimitCandidate.count >= requiredCount && cooldownOk) {
         currentSpeedLimit = targetLimit;
         window._rmLastLimitChangeAt = Date.now();
         window._rmSpeedLimitCandidate = { limit: null, count: 0 };
         if (!activeHazardSign) renderSpeedWidgetSign();
         // 社内速度設定のアナウンスはせず、通常の標識切り替えもシンプルに表示更新のみ（音声は超過時にお知らせ）
       }
     } else {
       window._rmSpeedLimitCandidate = { limit: null, count: 0 };
     }

     // 4) 速度超過アラート（初回のみ音声案内、以降は速度改善まで「ポンポン♪」効果音のみ＆ポップアップ継続）
     const widget = document.getElementById("speedWidget");
     if (speedKmh > currentSpeedLimit) {
       widget.classList.add("overspeed");
       if (Date.now() >= overspeedDismissedUntil) {
         if (!isOverspeedModalActive) {
           // 初回：1回だけアナウンス＋ポップアップ表示
           window._rmLastOverspeedChimeAt = Date.now();
           showCenterWarning("速度超過しています", {
             subText: `制限速度 ${currentSpeedLimit} km/h（現在 ${speedKmh} km/h）`,
             persistent: true,
             speakText: `${currentSpeedLimit}キロ制限です。速度超過です。スピードを落としてください。`
           });
         } else {
           // 継続中：テキストだけ更新し、4秒おきに「ポンポン♪」効果音を鳴らす
           const subEl = document.getElementById("centerWarningSub");
           if (subEl) subEl.textContent = `制限速度 ${currentSpeedLimit} km/h（現在 ${speedKmh} km/h）`;
           if (!window._rmLastOverspeedChimeAt || Date.now() - window._rmLastOverspeedChimeAt > 4000) {
             window._rmLastOverspeedChimeAt = Date.now();
             if (typeof playChimePon === "function") {
               playChimePon().then(() => setTimeout(() => playChimePon(), 220));
             }
           }
         }
       }
     } else {
       widget.classList.remove("overspeed");
       overspeedDismissedUntil = 0;
       window._rmLastOverspeedChimeAt = 0;
       if (isOverspeedModalActive) {
         hideCenterWarning();
       }
     }
   }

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
