/* ===== IP1234 独立工具子页交互脚本（routing / webrtc / latency / dnsleak） ===== */
(() => {
  "use strict";
  const THEME_KEY = "whatip.theme.v1";
  const $ = (id) => document.getElementById(id);
  const create = (tag, cls) => { const el = document.createElement(tag); if (cls) el.className = cls; return el; };

  /* ---------- 主题同步 ---------- */
  const savedTheme = localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = savedTheme;
  const themeBtn = $("themeToggle");
  if (themeBtn) {
    themeBtn.textContent = savedTheme === "dark" ? "☼" : "◐";
    themeBtn.addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      localStorage.setItem(THEME_KEY, next);
      themeBtn.textContent = next === "dark" ? "☼" : "◐";
    });
  }

  /* ---------- 通用工具 ---------- */
  async function fetchWithTimeout(url, options = {}, timeout = 8000) {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(id);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (e) {
      clearTimeout(id);
      throw e;
    }
  }

  function validCountryCode(code) {
    return typeof code === "string" && /^[a-zA-Z]{2}$/.test(code) ? code.toLowerCase() : "";
  }

  function flagImg(code) {
    const cc = validCountryCode(code);
    if (!cc) return null;
    const img = create("img", "flag-img");
    img.src = `https://flagcdn.com/w20/${cc}.png`;
    img.alt = "";
    img.setAttribute("aria-hidden", "true");
    return img;
  }

  function isIPv4(ip) { return /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ip); }
  function isIPv6(ip) { return Boolean(ip && ip.includes(":")); }
  function sameFamily(a, b) { return (isIPv4(a) && isIPv4(b)) || (isIPv6(a) && isIPv6(b)); }
  function isPrivateIPv4(ip) {
    const p = ip.split(".").map(Number);
    if (p.length !== 4) return false;
    return p[0] === 10 || p[0] === 127 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 169 && p[1] === 254);
  }

  function makeRow(label) {
    const row = create("div", "ipview-row");
    const lab = create("div", "ipview-row-label");
    lab.textContent = label;
    lab.title = label;
    row.append(lab);
    return row;
  }

  function makeSkeleton(row) {
    const sk = create("div", "ipview-skeleton");
    sk.append(create("span"), create("span"));
    row.append(sk);
  }

  function makeRefresh(row, loading, onClick) {
    const btn = create("button", "ipview-refresh");
    btn.type = "button";
    btn.innerHTML = "&#x21bb;";
    btn.title = "重新检测";
    btn.setAttribute("aria-label", "重新检测");
    if (loading) btn.classList.add("spinning");
    btn.addEventListener("click", onClick);
    row.append(btn);
    return btn;
  }

  async function fetchGeoByIp(ip) {
    const res = await fetchWithTimeout(`https://api.ip.sb/geoip/${encodeURIComponent(ip)}`, {}, 7000);
    return await res.json();
  }

  async function fetchCfTrace() {
    const res = await fetchWithTimeout("https://1.1.1.1/cdn-cgi/trace", {}, 7000);
    const text = await res.text();
    return {
      ip: (text.match(/^ip=(.+)$/m) || [])[1]?.trim() || "",
      loc: (text.match(/^loc=(.+)$/m) || [])[1]?.trim() || "",
      colo: (text.match(/^colo=(.+)$/m) || [])[1]?.trim() || ""
    };
  }

  /* ========== 1. 网站分流检测 (/routing) ========== */
  function initRoutingTool() {
    const list = $("routingList");
    if (!list) return;
    const TARGET_SITES = [
      { id: "x", name: "X", domain: "x.com" },
      { id: "chatgpt", name: "ChatGPT", domain: "chatgpt.com" },
      { id: "openai", name: "OpenAI", domain: "openai.com" },
      { id: "claude", name: "Claude", domain: "claude.ai" },
      { id: "anthropic", name: "Anthropic", domain: "anthropic.com" },
      { id: "grok", name: "Grok", domain: "grok.com" }
    ];
    const state = {};
    const ipCache = {};

    async function fetchDnsA(domain) {
      const res = await fetchWithTimeout(
        `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=A`,
        { headers: { Accept: "application/dns-json" } }
      );
      const data = await res.json();
      const aRec = (data.Answer || []).filter(a => a.type === 1);
      if (aRec.length > 0) return aRec[0].data;
      const cname = (data.Answer || []).filter(a => a.type === 5);
      if (cname.length > 0) return await fetchDnsA(cname[0].data);
      throw new Error("未找到 DNS A 记录");
    }

    function renderRow(siteId) {
      const site = TARGET_SITES.find(s => s.id === siteId);
      const st = state[siteId];
      if (!st) return;
      const existing = $(`rt-${siteId}`);
      if (existing) existing.remove();
      const row = makeRow(site.name);
      row.id = `rt-${siteId}`;
      if (st.loading) {
        makeSkeleton(row);
      } else if (st.error) {
        const err = create("div", "ipview-row-error");
        err.textContent = st.error;
        row.append(err);
      } else if (st.data) {
        const geo = st.data.geo;
        const content = create("div", "ipview-row-content");
        const ipEl = create("div", "ipview-row-ip");
        ipEl.textContent = st.data.ip;
        content.append(ipEl);
        const meta = create("div", "ipview-row-meta");
        if (geo?.country_code) { const f = flagImg(geo.country_code); if (f) meta.append(f); }
        if (geo?.country) { const t = create("span", "meta-text"); t.textContent = geo.country; meta.append(t); }
        if (geo?.organization || geo?.asn_organization) { const o = create("span", "meta-org"); o.textContent = geo.organization || geo.asn_organization; meta.append(o); }
        if (geo?.asn) { const a = create("span", "asn-chip"); a.textContent = "AS" + geo.asn; meta.append(a); }
        content.append(meta);
        row.append(content);
      }
      makeRefresh(row, st.loading, () => loadOne(siteId));
      list.append(row);
    }

    async function loadOne(siteId) {
      const site = TARGET_SITES.find(s => s.id === siteId);
      state[siteId] = { loading: true, data: null, error: null };
      renderRow(siteId);
      try {
        const ip = await fetchDnsA(site.domain);
        const geo = ipCache[ip] || (ipCache[ip] = await fetchGeoByIp(ip));
        state[siteId] = { loading: false, data: { ip, geo }, error: null };
      } catch (err) {
        state[siteId] = { loading: false, data: null, error: err.message === "Failed to fetch" ? "DNS 查询失败" : err.message };
      }
      renderRow(siteId);
    }

    const refreshAll = $("routingRefreshAll");
    if (refreshAll) refreshAll.addEventListener("click", () => TARGET_SITES.forEach(s => loadOne(s.id)));
    TARGET_SITES.forEach(s => loadOne(s.id));
  }

  /* ========== 2. WebRTC 泄露检测 (/webrtc) ========== */
  function initWebrtcTool() {
    const list = $("webrtcList");
    if (!list) return;
    const COUNTRY_NAMES = { CN:"中国",HK:"中国香港",MO:"中国澳门",TW:"中国台湾",US:"美国",JP:"日本",KR:"韩国",SG:"新加坡",GB:"英国",DE:"德国",FR:"法国",RU:"俄罗斯",CA:"加拿大",AU:"澳大利亚",NL:"荷兰" };
    const STUN_SERVERS = [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }];
    let st = { loading: true, webrtcIPs: [], webrtcError: null, cfIP: null, cfCountryCode: null, cfError: null, webrtcGeo: null, leakStatus: "checking", leakReason: "" };

    function getWebRTCIPs() {
      return new Promise((resolve) => {
        const ips = new Set();
        let doneFlag = false;
        let pc;
        try { pc = new RTCPeerConnection({ iceServers: STUN_SERVERS }); } catch { resolve([]); return; }
        const finish = () => { if (doneFlag) return; doneFlag = true; try { pc.close(); } catch {} resolve([...ips]); };
        const timer = setTimeout(finish, 5000);
        pc.onicecandidate = (e) => {
          if (!e.candidate) { clearTimeout(timer); finish(); return; }
          const parts = e.candidate.candidate.split(" ");
          if (parts.length >= 6) {
            const addr = parts[4];
            if (!addr.includes(".local") && addr !== "::" && (isIPv4(addr) || isIPv6(addr))) ips.add(addr);
          }
        };
        try { pc.createDataChannel(""); pc.createOffer().then(o => pc.setLocalDescription(o)).catch(finish); } catch { finish(); }
      });
    }

    function render() {
      list.innerHTML = "";
      const rowW = makeRow("WebRTC");
      if (st.loading) makeSkeleton(rowW);
      else if (st.webrtcError) { const e = create("div", "ipview-row-error"); e.textContent = st.webrtcError; rowW.append(e); }
      else {
        const content = create("div", "ipview-row-content");
        const pub = st.webrtcIPs.filter(ip => !isPrivateIPv4(ip));
        if (pub.length) {
          pub.forEach(ip => {
            const line = create("div", "ipview-row-meta");
            const ipEl = create("span", "ipview-row-ip"); ipEl.textContent = ip; line.append(ipEl);
            const chip = create("span", "ver-chip"); chip.textContent = ip.includes(":") ? "IPv6" : "IPv4"; line.append(chip);
            content.append(line);
          });
        } else {
          const b = create("div", "ipview-row-blank"); b.textContent = "未获取到公网 IP（仅内网或已拦截）"; content.append(b);
        }
        if (st.webrtcGeo) {
          const meta = create("div", "ipview-row-meta");
          if (st.webrtcGeo.countryCode) { const f = flagImg(st.webrtcGeo.countryCode); if (f) meta.append(f); }
          const t = create("span", "meta-text"); t.textContent = st.webrtcGeo.country || st.webrtcGeo.countryCode; meta.append(t);
          content.append(meta);
        }
        rowW.append(content);
      }
      makeRefresh(rowW, st.loading, run);
      list.append(rowW);

      const rowC = makeRow("Cloudflare");
      if (st.loading) makeSkeleton(rowC);
      else if (st.cfError) { const e = create("div", "ipview-row-error"); e.textContent = st.cfError; rowC.append(e); }
      else {
        const content = create("div", "ipview-row-content");
        const line = create("div", "ipview-row-meta");
        const ipEl = create("span", "ipview-row-ip"); ipEl.textContent = st.cfIP || "—"; line.append(ipEl);
        if (st.cfIP) { const chip = create("span", "ver-chip"); chip.textContent = st.cfIP.includes(":") ? "IPv6" : "IPv4"; line.append(chip); }
        content.append(line);
        if (st.cfCountryCode) {
          const meta = create("div", "ipview-row-meta");
          const f = flagImg(st.cfCountryCode); if (f) meta.append(f);
          const t = create("span", "meta-text"); t.textContent = COUNTRY_NAMES[st.cfCountryCode] || st.cfCountryCode; meta.append(t);
          content.append(meta);
        }
        rowC.append(content);
      }
      makeRefresh(rowC, st.loading, run);
      list.append(rowC);

      if (!st.loading) {
        const map = { safe: "未泄露", leak: "疑似泄露", uncertain: "无法确认" };
        const rowV = create("div", "ipview-verdict");
        const lab = create("div", "verdict-label"); lab.textContent = "结论"; rowV.append(lab);
        const wrap = create("div"); wrap.style.cssText = "flex:1;display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap";
        const vt = create("span", `verdict-text ${st.leakStatus}`); vt.textContent = map[st.leakStatus] || "检测完成"; wrap.append(vt);
        const rs = create("span", "verdict-reason"); rs.textContent = st.leakReason; wrap.append(rs);
        rowV.append(wrap);
        list.append(rowV);
      }
    }

    async function run() {
      st = { loading: true, webrtcIPs: [], webrtcError: null, cfIP: null, cfCountryCode: null, cfError: null, webrtcGeo: null, leakStatus: "checking", leakReason: "" };
      render();
      const [ips, cfRes] = await Promise.allSettled([getWebRTCIPs(), fetchCfTrace()]);
      const webrtcIPs = ips.status === "fulfilled" ? ips.value : [];
      const cfIP = cfRes.status === "fulfilled" ? cfRes.value.ip : null;
      const cfCountryCode = cfRes.status === "fulfilled" ? cfRes.value.loc : null;
      const cfError = cfRes.status === "rejected" ? "无法获取公网出口 IP" : null;
      const pubV4 = webrtcIPs.filter(ip => isIPv4(ip) && !isPrivateIPv4(ip));
      const pubV6 = webrtcIPs.filter(ip => isIPv6(ip) && !ip.startsWith("fe80:") && !ip.startsWith("fd") && !ip.startsWith("fc"));
      const allPub = [...pubV4, ...pubV6];
      let webrtcGeo = null;
      const targetIP = cfIP ? (allPub.find(ip => sameFamily(ip, cfIP)) || allPub[0]) : (pubV4[0] || allPub[0]);
      if (targetIP) {
        try { const g = await fetchGeoByIp(targetIP); webrtcGeo = { country: g.country || "", countryCode: g.country_code || "" }; } catch {}
      }
      let leakStatus = "uncertain", leakReason = "请核对 WebRTC 公网 IP 是否与代理出口一致";
      if (webrtcIPs.length === 0) { leakStatus = "safe"; leakReason = "浏览器已阻止 WebRTC 获取 IP，未泄露真实 IP"; }
      else if (allPub.length === 0) { leakStatus = "safe"; leakReason = "WebRTC 仅返回内网地址，未泄露公网 IP"; }
      else if (cfIP && allPub.includes(cfIP)) { leakStatus = "safe"; leakReason = "WebRTC 公网 IP 与 Cloudflare 出口 IP 一致，未发现泄露"; }
      else if (webrtcGeo?.countryCode && cfCountryCode && webrtcGeo.countryCode !== cfCountryCode) {
        leakStatus = "leak"; leakReason = `WebRTC 归属地(${COUNTRY_NAMES[webrtcGeo.countryCode] || webrtcGeo.countryCode})与公网出口(${COUNTRY_NAMES[cfCountryCode] || cfCountryCode})不一致，疑似泄露`;
      } else if (webrtcGeo?.countryCode && cfCountryCode && webrtcGeo.countryCode === cfCountryCode) {
        leakStatus = "safe"; leakReason = `WebRTC 归属地与公网出口一致(${COUNTRY_NAMES[cfCountryCode] || cfCountryCode})，未发现明显泄露`;
      }
      st = { loading: false, webrtcIPs, webrtcError: webrtcIPs.length === 0 ? "浏览器阻止了 WebRTC 或未返回 IP" : null, cfIP, cfCountryCode, cfError, webrtcGeo, leakStatus, leakReason };
      render();
    }

    const btn = $("webrtcRefreshBtn");
    if (btn) btn.addEventListener("click", run);
    run();
  }

  /* ========== 3. 网站延迟测试 (/ping) ========== */
  function initLatencyTool() {
    const list = $("latencyList");
    if (!list) return;
    const TARGETS = [
      { id: "baidu", name: "百度", url: "https://www.baidu.com/favicon.ico" },
      { id: "bilibili", name: "哔哩哔哩", url: "https://i0.hdslb.com/bfs/face/member/noface.jpg@24w_24h_1c" },
      { id: "qq", name: "腾讯", url: "https://res.wx.qq.com/a/wx_fed/assets/res/NTI4MWU5.ico" },
      { id: "google", name: "Google", url: "https://www.google.com/favicon.ico" },
      { id: "github", name: "GitHub", url: "https://github.com/favicon.ico" },
      { id: "cloudflare", name: "Cloudflare", url: "https://www.cloudflare.com/favicon.ico" }
    ];
    const TIMES = 12, TIMEOUT = 2500;
    const state = {};
    let runningAll = false;
    TARGETS.forEach(t => { state[t.id] = { status: "idle", history: Array(TIMES).fill(null), average: 0 }; });

    const clsOf = (ms, ok = true) => {
      if (!ok || ms >= TIMEOUT) return "fail";
      if (ms < 100) return "good";
      if (ms < 200) return "ok";
      if (ms < 400) return "warn";
      if (ms < 800) return "slow";
      return "fail";
    };

    async function pingOnce(url) {
      const t0 = performance.now();
      const ac = new AbortController();
      const id = setTimeout(() => ac.abort(), TIMEOUT);
      try {
        await fetch(`${url}?t=${Date.now()}${Math.random()}`, { method: "HEAD", mode: "no-cors", cache: "no-store", signal: ac.signal });
        clearTimeout(id);
        return { success: true, time: Math.round(performance.now() - t0) };
      } catch {
        clearTimeout(id);
        return { success: false, time: TIMEOUT };
      }
    }

    function renderRow(siteId) {
      const site = TARGETS.find(s => s.id === siteId);
      const st = state[siteId];
      const existing = $(`lt-${siteId}`);
      if (existing) existing.remove();
      const row = create("div", "latency-row");
      row.id = `lt-${siteId}`;
      const lab = create("div", "latency-row-label");
      const icon = create("img", "latency-icon");
      icon.src = site.url; icon.alt = ""; icon.onerror = () => { icon.style.display = "none"; };
      const span = create("span"); span.textContent = site.name;
      lab.append(icon, span);
      row.append(lab);
      const dots = create("div", "latency-dots");
      for (let i = 0; i < TIMES; i++) {
        const r = st.history[i];
        const d = create("div", `latency-dot ${r ? clsOf(r.time, r.success) : ""}`);
        d.title = r ? (r.success ? `${r.time}ms` : "超时") : "等待中";
        dots.append(d);
      }
      row.append(dots);
      const timing = create("div", "latency-timing");
      const tEl = create("div", `latency-time ${st.average ? clsOf(st.average) : ""}`);
      tEl.textContent = st.status === "idle" ? "-" : (st.status === "running" && !st.average ? "..." : (st.average ? `${st.average}ms` : "超时"));
      timing.append(tEl);
      makeRefresh(timing, st.status === "running", () => testOne(siteId));
      row.append(timing);
      list.append(row);
    }

    async function testOne(siteId) {
      const site = TARGETS.find(s => s.id === siteId);
      state[siteId] = { status: "running", history: Array(TIMES).fill(null), average: 0 };
      renderRow(siteId);
      await pingOnce(site.url);
      const valid = [];
      for (let i = 0; i < TIMES; i++) {
        const res = await pingOnce(site.url);
        state[siteId].history[i] = res;
        renderRow(siteId);
        if (res.success && res.time < TIMEOUT) valid.push(res.time);
        if (i < TIMES - 1) await new Promise(r => setTimeout(r, 40));
      }
      if (valid.length >= 3) { valid.sort((a, b) => a - b); valid.pop(); }
      state[siteId].average = valid.length ? Math.round(valid.reduce((a, b) => a + b, 0) / valid.length) : 0;
      state[siteId].status = "done";
      renderRow(siteId);
    }

    async function testAll() {
      if (runningAll) return;
      runningAll = true;
      const btn = $("latencyTestAll");
      if (btn) btn.classList.add("testing");
      for (let i = 0; i < TARGETS.length; i += 3) {
        await Promise.all(TARGETS.slice(i, i + 3).map(s => testOne(s.id)));
      }
      runningAll = false;
      if (btn) btn.classList.remove("testing");
    }

    const btn = $("latencyTestAll");
    if (btn) btn.addEventListener("click", testAll);
    TARGETS.forEach(t => renderRow(t.id));
    testAll();
  }

  /* ========== 4. DNS 泄露检测 (/dns) ========== */
  function initDnsLeakTool() {
    const list = $("dnsLeakList");
    if (!list) return;
    const PUBLIC_DNS = ["google", "cloudflare", "opendns", "quad9", "level3", "verisign", "comodo", "dnswatch", "amazon", "mullvad"];
    const isPub = (aso) => Boolean(aso && PUBLIC_DNS.some(p => aso.toLowerCase().includes(p)));
    const st = { status: "idle", servers: [], userIp: "", userOrg: "", error: null };

    async function fetchTextFallback(url) {
      for (const u of [`/api/proxy?url=${encodeURIComponent(url)}`, url]) {
        try { const r = await fetchWithTimeout(u, {}, 8000); return await r.text(); } catch {}
      }
      throw new Error("请求失败");
    }

    async function run() {
      st.status = "running"; st.servers = []; st.error = null;
      render();
      try {
        const geoRes = await fetchWithTimeout("https://api.ip.sb/geoip", {}, 6000);
        const geo = await geoRes.json();
        st.userIp = geo.ip || "";
        st.userOrg = geo.asn_organization || geo.isp || "";
      } catch {}

      let cf = null;
      try { cf = await fetchCfTrace(); } catch {}
      let bashOk = false;
      try {
        const html = await fetchTextFallback("https://bash.ws/dnsleak/test");
        const m = html.match(/leak-id[^>]*value="([^"]+)"/);
        if (m) {
          const testId = m[1];
          for (let i = 0; i < 8; i++) {
            const rand = Math.random().toString(36).slice(2, 12);
            new Image().src = `https://${rand}.bash.ws/dnsleak/test/${testId}`;
          }
          await new Promise(r => setTimeout(r, 4500));
          const txt = await fetchTextFallback(`https://bash.ws/dnsleak/test/${testId}?json`);
          const arr = JSON.parse(txt);
          if (Array.isArray(arr)) {
            const found = arr.filter(r => r.ip && r.type !== "conclusion" && r.type !== "dnsleak_test" && r.type !== "ip");
            if (found.length) { st.servers = found; bashOk = true; }
          }
        }
      } catch {}

      if (!bashOk && cf?.ip) {
        st.servers = [{ ip: cf.ip, aso: "Cloudflare Trace Endpoint", country: cf.loc, country_code: cf.loc, city: cf.colo, isTrace: true }];
      }
      st.status = st.servers.length ? "done" : "error";
      if (st.status === "error") st.error = "DNS 泄露测试服务暂不可用，请稍后重试。";
      render();
    }

    function render() {
      list.innerHTML = "";
      const btn = $("dnsLeakStart");
      if (st.status === "running") {
        if (btn) btn.classList.add("testing");
        const row = makeRow("检测中");
        makeSkeleton(row);
        list.append(row);
        return;
      }
      if (btn) btn.classList.remove("testing");
      if (st.status === "error") {
        const row = makeRow("提示");
        const err = create("div", "ipview-row-error"); err.textContent = st.error; row.append(err);
        list.append(row);
        return;
      }
      if (st.status === "done") {
        const uRow = makeRow("网络出口");
        const uC = create("div", "ipview-row-content");
        const uIp = create("div", "ipview-row-ip"); uIp.textContent = st.userIp || "未知"; uC.append(uIp);
        const uM = create("div", "ipview-row-meta"); const t = create("span", "meta-text"); t.textContent = st.userOrg || "未知 ISP"; uM.append(t); uC.append(uM);
        uRow.append(uC); list.append(uRow);

        st.servers.forEach((srv, idx) => {
          const row = makeRow(srv.isTrace ? "CF 出口" : `DNS ${idx + 1}`);
          const c = create("div", "ipview-row-content");
          const ipEl = create("div", "ipview-row-ip"); ipEl.textContent = srv.ip; c.append(ipEl);
          const meta = create("div", "ipview-row-meta");
          if (srv.country_code) { const f = flagImg(srv.country_code); if (f) meta.append(f); }
          const mt = create("span", "meta-text"); mt.textContent = `${srv.aso || "未知 ISP"} · ${srv.country || "未知"}${srv.city ? " · " + srv.city : ""}`; meta.append(mt);
          if (!srv.isTrace && isPub(srv.aso)) { const chip = create("span", "asn-chip"); chip.textContent = "公共 DNS"; meta.append(chip); }
          c.append(meta); row.append(c); list.append(row);
        });

        let vStatus = "uncertain", vText = "请人工核对", vReason = "对比上方 DNS 解析出口与网络出口归属是否一致";
        if (st.servers[0]?.isTrace) {
          if (st.userIp && st.servers[0].ip === st.userIp) { vStatus = "safe"; vText = "网络出口一致"; vReason = "Cloudflare 出口 IP 与公网 IP 一致"; }
          else if (st.userIp) { vStatus = "leak"; vText = "出口 IP 不一致"; vReason = "Cloudflare 观测出口与公网 IP 不同，请检查代理/DNS 分流"; }
        } else if (st.servers.every(s => isPub(s.aso))) {
          vStatus = "safe"; vText = "使用公共 DNS"; vReason = "解析请求经公共加密 DNS 发出，未见运营商直连泄露";
        } else {
          vStatus = "safe"; vText = "检测完成"; vReason = "已列出全部响应的 DNS 解析服务器，请核对是否与代理出口一致";
        }
        const vRow = create("div", "ipview-verdict");
        const vLab = create("div", "verdict-label"); vLab.textContent = "结论"; vRow.append(vLab);
        const vWrap = create("div"); vWrap.style.cssText = "flex:1;display:flex;align-items:center;gap:8px;flex-wrap:wrap";
        const vt = create("span", `verdict-text ${vStatus}`); vt.textContent = vText;
        const vr = create("span", "verdict-reason"); vr.textContent = vReason;
        vWrap.append(vt, vr); vRow.append(vWrap); list.append(vRow);
      }
    }

    const btn = $("dnsLeakStart");
    if (btn) btn.addEventListener("click", run);
    run();
  }

  const mode = document.body.dataset.tool;
  if (mode === "routing") initRoutingTool();
  else if (mode === "webrtc") initWebrtcTool();
  else if (mode === "latency") initLatencyTool();
  else if (mode === "dnsleak") initDnsLeakTool();
})();
