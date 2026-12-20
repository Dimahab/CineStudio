"use strict";
if(new URLSearchParams(location.search).has("live")){
const gameBase="http://127.0.0.1:8765", storageKey="CineStudio.live";
let key=sessionStorage.getItem(storageKey);
if(location.hash){
 const fresh=location.hash.slice(1);
 history.replaceState(null,"",location.pathname+"?live=1");
 if(/^[a-f0-9-]{36}$/.test(fresh)){
  key=fresh; sessionStorage.setItem(storageKey,key);
 }
}
async function fromGame(url,opts={}){
 if(!key)throw Error("Connect");
 const result=await fetch(gameBase+url,{...opts,headers:{...opts.headers,"X-Cine-Session":key},credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",signal:AbortSignal.timeout(6000)});
 if(result.status===403){key=null;sessionStorage.removeItem(storageKey);connection(false);throw Error("Reconnect")}
 return result
}
function liveControls(h){
 btn(h,T("Подключить Minecraft","Connect Minecraft"),()=>location.assign(gameBase+"/pair"),"take").id="connect";
 btn(h,T("Редактор схем","Layout editor"),()=>location.assign("./"));
 btn(h,T("Локальный пульт ↗","Local studio ↗"),()=>window.open(gameBase+"/studio","_blank","noopener"));
 const info=el("div",h);info.id="guide";info.style.width="100%";info.style.color="#aac1d4";
 connection(false)
}
function connection(ok){
 let label=$("header small");
 label.textContent=ok?"● LIVE · MINECRAFT":"○ OFFLINE";
 label.style.color=ok?"#46d8b5":"#ffc270";
 $("#connect").hidden=ok;
 $("#guide").hidden=ok;
 $("#guide").textContent=T("Запустите Minecraft с CineStudio 0.3.0 на этом ПК. Нажмите F6 и подтвердите подключение сайта. Разрешите браузеру доступ к локальной сети.","Start CineStudio 0.3.0 on this PC, press F6, connect and allow local network access.");
 $("main").hidden=!ok;
 $("main").style.display=ok?"":"none";
}


"use strict";
const path = "/studio",
  ui = ["/", "/studio", "/multiview"].includes(path),
  wall = path === "/multiview";
const $ = (s) => document.querySelector(s),
  clone = structuredClone,
  ru = (localStorage.lang || "ru") === "ru",
  T = (a, b) => (ru ? a : b);
function el(tag, parent, text) {
  let e = document.createElement(tag);
  if (parent) parent.append(e);
  if (text != null) e.textContent = text;
  return e;
}
function btn(parent, name, fn, cls = "") {
  let e = el("button", parent, name);
  e.className = cls;
  e.onclick = fn;
  return e;
}
function canvas(w, h) {
  let c = el("canvas");
  c.width = w;
  c.height = h;
  return c;
}
function scene() {
  return { name: T("Сцена", "Scene"), layers: [] };
}
function box(id, x = 0, y = 0, w = 1, h = 1) {
  return { id, x, y, w, h, alpha: 1, zoom: 1 };
}
let p,
  ver = "",
  dirty = false,
  saving = false,
  timer,
  selected = 0,
  tab = 0,
  cam = 0,
  drag,
  previous = null,
  start = 0,
  lastPaint = 0;
const feeds = new Map(),
  assets = new Map(),
  cutouts = new Map(),
  tiles = new Map();
const error = (m) => {
  if (ui) $("#msg").textContent = m;
};
const post = (url, body) => fromGame(url, { method: "POST", headers: { "X-Cine": "1", "If-Match": ver }, body });
function change() {
  dirty = true;
  clearTimeout(timer);
  timer = setTimeout(save, 160);
}
async function save() {
  if (pilot || saving || !dirty) return;
  saving = true;
  dirty = false;
  try {
    let res = await post("/state", JSON.stringify(p));
    if (!res.ok)
      throw Error(
        res.status === 409
          ? T("Проект изменился. Обновите страницу", "Project changed. Reload")
          : T("Проверьте поля и размер проекта", "Check fields and project size"),
      );
    ver = await res.text();
    error("");
  } catch (e) {
    error(e.message);
    dirty = true;
  } finally {
    saving = false;
  }
}
function normalize(data) {
  let x = Object.assign(
    {
      draft: scene(),
      program: scene(),
      composite: scene(),
      scenes: [],
      images: {},
      width: 1920,
      height: 1080,
      fps: 60,
      duration: 650,
      effect: "Crossfade",
      priority: 0,
      audioCamera: -1,
      audioVoice: true,
    },
    data,
  );
  for (let c of x.cameras) {
    c.quality ??= 80;
    c.entity ??= 0;
    c.hideClouds ??= false;
    c.hideParticles ??= false;
  }
  if (!data.draft && x.cameras.length) x.draft.layers = [box(x.cameras[0].id)];
  return x;
}
let assetToken=null;
async function refresh() {
  if (pilot || dirty || saving || drag) return;
  try {
    let r = await fromGame("/state", { headers: { "If-None-Match": ver, ...(!ui && assetToken ? {"X-Assets":assetToken} : {}) } });
    if (r.status === 304) { connection(true);
      error("");
      return;
    }
    if (!r.ok) throw Error();
    let data = await r.json();
    if (pilot || dirty || saving || drag) return;
    connection(true); ver = r.headers.get("X-Version");
    const token=r.headers.get("X-Assets");
    if(!ui && token && token===assetToken && !data.images && p) data.images=p.images;
    else { assets.clear(); cutouts.clear(); }
    assetToken=token;
    p = normalize(data);
    for (let [id, f] of feeds)
      if (!p.cameras.some((c) => c.id === id)) {
        f.frame?.close();
        feeds.delete(id);
      }
    if (ui) build();
  } catch {
    connection(false);
  }
}
function image(id) {
  if (!assets.has(id) && /^data:image\/png;base64,/.test(p.images[id])) {
    let a = new Image();
    a.onload=()=>drawRevision++;
    a.src = p.images[id];
    assets.set(id, a);
  }
  let a = assets.get(id);
  return a?.naturalWidth ? a : null;
}
function regions(img) {
  let w = img.width,
    h = img.height;
  if (w * h > 9000000) throw Error("PNG > 9 MP");
  let c = canvas(w, h),
    g = c.getContext("2d");
  g.drawImage(img, 0, 0);
  let a = g.getImageData(0, 0, w, h).data,
    q = new Int32Array(w * h),
    out = [];
  function visit(i) {
    if (a[4 * i + 3] < 250) {
      a[4 * i + 3] = 255;
      q[n++] = i;
    }
  }
  let n;
  for (let i = 0; i < w * h; i++) {
    if (a[i * 4 + 3] >= 250) continue;
    n = 0;
    visit(i);
    let x = w,
      y = h,
      X = 0,
      Y = 0;
    for (let j = 0; j < n; j++) {
      let k = q[j],
        u = k % w,
        v = Math.floor(k / w);
      x = Math.min(x, u);
      y = Math.min(y, v);
      X = Math.max(X, u);
      Y = Math.max(Y, v);
      if (u) visit(k - 1);
      if (u < w - 1) visit(k + 1);
      if (v) visit(k - w);
      if (v < h - 1) visit(k + w);
    }
    if (n < 32) continue;
    let mw = X - x + 1,
      mh = Y - y + 1,
      m = canvas(mw, mh),
      ctx = m.getContext("2d"),
      d = ctx.createImageData(mw, mh);
    for (let j = 0; j < n; j++) {
      let k = q[j];
      d.data[((Math.floor(k / w) - y) * mw + (k % w) - x) * 4 + 3] = 255;
    }
    ctx.putImageData(d, 0, 0);
    out.push({ x: x / w, y: y / h, w: mw / w, h: mh / h, mask: m });
    if (out.length >= 128) break;
  }
  return out;
}
function draw(c, s) {
  let W = c.width,
    H = c.height,
    g = c.getContext("2d");
  g.fillStyle = "black";
  g.fillRect(0, 0, W, H);
  for (let l of s.layers) {
    let x = l.x * W,
      y = l.y * H,
      w = l.w * W,
      h = l.h * H;
    g.save();
    g.globalAlpha = l.alpha;
    if (l.text != null) {
      g.font = "bold " + h + "px system-ui";
      g.fillStyle = "white";
      g.fillText(l.text, x, y + h * 0.84, w);
    } else if (l.image) {
      let a = image(l.image);
      if (a) g.drawImage(a, x, y, w, h);
    } else {
      let a = feeds.get(l.id)?.frame;
      if (a) {
        let ctx = g,
          mask;
        if (l.mask) {
          let img = image(l.mask);
          if (!img) {
            g.restore();
            continue;
          }
          if (!cutouts.has(l.mask)) cutouts.set(l.mask, regions(img));
          mask = cutouts.get(l.mask)[l.region]?.mask;
          if (!mask) {
            g.restore();
            continue;
          }
          const sw=Math.max(1,Math.round(w)), sh=Math.max(1,Math.round(h));
          if(scratch.width!==sw || scratch.height!==sh){ scratch.width=sw; scratch.height=sh; }
          ctx = scratch.getContext("2d");
          ctx.clearRect(0,0,sw,sh);
          x = y = 0;
        }
        ctx.save();
        ctx.beginPath();
        if (l.oval) ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        else ctx.rect(x, y, w, h);
        ctx.clip();
        let scale = Math.max(w / a.width, h / a.height) * l.zoom,
          dw = a.width * scale,
          dh = a.height * scale;
        ctx.drawImage(a, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
        if (mask) {
          ctx.globalCompositeOperation = "destination-in";
          ctx.drawImage(mask, 0, 0, w, h);
        }
        ctx.restore();
        if (mask) g.drawImage(scratch, l.x * W, l.y * H, w, h);
      }
    }
    g.restore();
  }
}
const scratch = canvas(1, 1),
  stage = canvas(1, 1);
let shown,
  hasProgram = false, drawRevision=0, shownRevision=-1, shownProgram=null, shownCanvas=null;
function renderProgram(c) {
  if (p.black) {
    hasProgram = false;
    shownProgram=null;
    draw(c, scene());
    return;
  }
  if (p.freeze && hasProgram) return;
  hasProgram = true;
  if (shown !== p.take) {
    previous = canvas(c.width, c.height);
    previous.getContext("2d").drawImage(c, 0, 0);
    start = performance.now();
    shown = p.take;
  }
  let g = c.getContext("2d"),
    W = c.width,
    H = c.height,
    t = Math.min(1, (performance.now() - start) / Math.max(1, p.duration));
  if (!previous || t >= 1 || p.transition === "Cut") {
    // OBS can repaint at 60 Hz even when the game has no new picture yet.
    if(!ui && !previous && shownProgram===p.program && shownCanvas===c && shownRevision===drawRevision) return;
    draw(c,p.program);
    shownProgram=p.program;
    shownCanvas=c;
    shownRevision=drawRevision;
    previous = null;
    return;
  }
  draw(stage,p.program);
  g.save();
  g.drawImage(previous, 0, 0);
  if (p.transition === "Slide") g.drawImage(stage, (1 - t) * W, 0);
  else if (p.transition === "Wipe") {
    g.beginPath();
    g.rect(0, 0, t * W, H);
    g.clip();
    g.drawImage(stage, 0, 0);
  } else if (p.transition === "Fade") {
    g.fillStyle = "black";
    g.fillRect(0, 0, W, H);
    g.globalAlpha = Math.abs(2 * t - 1);
    g.drawImage(t < 0.5 ? previous : stage, 0, 0);
  } else {
    g.globalAlpha = t;
    g.drawImage(stage, 0, 0);
  }
  g.restore();
}
// A rectangular camera can hide lower layers only if it actually has a frame.
function visibleCameras(scene) {
  const ids=new Set(), covers=[];
  for(let i=scene.layers.length-1;i>=0;i--){
    const l=scene.layers[i];
    if(!l.id||l.image||l.text!=null||l.alpha<=0||l.w<=0||l.h<=0)continue;
    const left=Math.max(0,l.x),top=Math.max(0,l.y);
    const right=Math.min(1,l.x+l.w),bottom=Math.min(1,l.y+l.h);
    if(right<=left||bottom<=top)continue;
    if(covers.some(r=>r.left<=left&&r.top<=top&&r.right>=right&&r.bottom>=bottom))continue;
    ids.add(l.id);
    if(l.alpha===1&&!l.mask&&!l.oval&&l.zoom>=1&&feeds.get(l.id)?.frame)
      covers.push({left,top,right,bottom});
  }
  return ids;
}

const visibleTiles=new Set();
const observer=ui?new IntersectionObserver(entries=>{
  for(const entry of entries){
    if(entry.isIntersecting)visibleTiles.add(entry.target);
    else visibleTiles.delete(entry.target);
  }
}):null;
function inView(element){
  if(!element)return false;
  if(document.fullscreenElement&&!document.fullscreenElement.contains(element))return false;
  const r=element.getBoundingClientRect();
  return r.width>0&&r.height>0&&r.right>0&&r.bottom>0&&r.left<innerWidth&&r.top<innerHeight;
}
async function pull(c, f, tier) {
  f.busy = true;
  f.last=performance.now();
  try {
    let r = await fromGame("/frame/" + c.id + (tier==="full"?"":"?tier="+tier), f.frame && f.version ? {headers:{"If-None-Match":f.version}} : {});
    if(r.status===304){ f.time=Date.now(); return; }
    if (r.status === 200) {
      const received=performance.now();
      let frame = await createImageBitmap(await r.blob());
      f.frame?.close();
      f.frame = frame;
      drawRevision++;
      f.version = r.headers.get("X-Version");
      f.rate = r.headers.get("X-FPS");
      if(!ui) {
        const sample=Number(r.headers.get("X-Capture-Age"));
        const ready=performance.now();
        f.decodedAt=ready;
        f.age=sample+ready-received;
      }
      f.time = Date.now();
    } else if (r.status === 204) {
      f.frame?.close();
      f.frame = null;
      drawRevision++;
    }
  } catch {
  } finally {
    f.busy = false;
    if(f.frame && f.version && f.cap>=30){
      clearTimeout(f.timer);
      f.timer=setTimeout(()=>{
        const now=performance.now();
        if(!f.busy && f.tier && now-f.seenAt<120 && !(ui&&document.hidden)
            && now-f.last>=1000/f.cap-1) pull(c,f,f.tier);
      }, Math.max(0,1000/f.cap-(performance.now()-f.last)));
    }
  }
}
function paint(now) {
  requestAnimationFrame(paint);
  if (!p || now - lastPaint < 1000 / p.fps - 1) return;
  const period=1000/p.fps;
  lastPaint = now-lastPaint>=2*period ? now : lastPaint+period;
  let solo = path.startsWith("/camera/") ? Number(path.split("/")[2]) : path === "/clean" ? p.priority : 0;
  let source = path === "/composite" ? p.composite : p.program;
  // CULL_START
  if(ui && document.hidden)return;

  const paused=!solo&&path!=="/composite"&&(p.black||(p.freeze&&hasProgram));
  const live=solo?new Set([solo]):paused||wall||(ui&&!inView($("#pg")))?new Set():visibleCameras(source);
  const preview=ui&&!wall&&inView($("#pv"))?visibleCameras(p.draft):new Set();
  for (let c of p.cameras) {
    const card=tiles.get(c.id);
    const enlarged=card&&card===document.fullscreenElement;
    const seen=card&&visibleTiles.has(card)&&(!document.fullscreenElement||enlarged||document.fullscreenElement===document.documentElement);
    const compact=seen && card.clientWidth*devicePixelRatio<=720;
    const tier=live.has(c.id)||enlarged?"full":preview.has(c.id)?"preview":seen?(compact?"tile":"preview"):null;
    if(!tier){
      let cached=feeds.get(c.id);
      if(cached){ cached.tier=null; clearTimeout(cached.timer); }
      if(cached?.frame && now-cached.last>2500){
        cached.frame.close();
        cached.frame=null;
      }
      if(card&&card.dataset.tier!=="sleep"){
        card.dataset.tier="sleep";
        card.lastChild.textContent=c.name+" · "+T("Сон","Sleep");
        card.firstChild.getContext("2d").clearRect(0,0,card.firstChild.width,card.firstChild.height);
        card.style.outline="";
      }
      continue;
    }
    const cap=Math.min(c.fps,p.fps);
    // CULL_END
    if (!feeds.has(c.id)) feeds.set(c.id, { last: 0 });
    let f = feeds.get(c.id);
    const changed=tier!==f.tier;
    f.seenAt=performance.now();
    f.tier=tier;
    f.cap=cap;
    if (!f.busy && (changed || f.seenAt-f.last>=1000/cap-1)) {
      clearTimeout(f.timer);
      pull(c, f, tier);
    }
    if (Date.now() - f.time > 3000) {
      f.frame?.close();
      f.frame = null;
      drawRevision++;
    }
    let tile = tiles.get(c.id);
    if (tile && seen) {
      if(tile.dataset.tier!==tier || tile.rendered!==f.frame){
        tile.dataset.tier=tier;
        tile.rendered=f.frame;
        if(tier!=="layout" && (tile.firstChild.width!==c.width || tile.firstChild.height!==c.height)){
          tile.firstChild.width=c.width;tile.firstChild.height=c.height;
        }
        draw(tile.firstChild, { layers: [box(c.id)] });
      }
      const label = c.name + "   ·   " + (f.frame ? f.rate + " FPS" : "—");
      if(tile.lastChild.textContent!==label) tile.lastChild.textContent=label;
      tile.style.outline = p.program.layers.some((l) => l.id === c.id) ? "2px solid #ff5269" : "";
    }
  }
  if (wall) return;
  let pg = $("#pg"),
    camera = p.cameras.find((c) => c.id === solo);
  for (let c of [stage, pg, $("#pv")])
    if (c) {
      let w = camera?.width || p.width,
        h = camera?.height || p.height;
      if (c.width !== w || c.height !== h) {
        drawRevision++;
        c.width = w;
        c.height = h;
      }
    }
  if (ui) draw($("#pv"), p.draft);
  if (solo) draw(pg, { layers: [box(solo)] });
  else if (path === "/composite") draw(pg, source);
  else renderProgram(pg);
  if(!ui) for(const f of feeds.values()){
    if(f.frame && f.displayed!==f.version && f.decodedAt){
      f.displayed=f.version;
      const drawn=performance.now();
      f.outputAgeMs=f.age+drawn-f.decodedAt;
      f.drawn=(f.drawn||0)+1;
      f.since??=drawn;
      if(drawn-f.since>=1000){
        f.outputFps=f.drawn*1000/(drawn-f.since);
        f.since=drawn; f.drawn=0;
      }
    }
  }
}
function choose(s) {
  p.draft = clone(s);
  selected = 0;
  change();
  build();
}
function take(effect) {
  p.program = clone(p.draft);
  p.composite = clone(p.draft);
  p.priority = p.program.layers.find((l) => l.id)?.id || 0;
  p.take = Date.now();
  p.transition = effect;
  p.freeze = p.black = false;
  change();
  save();
  build();
}
function grid(n) {
  let s = scene(),
    cols = Math.ceil(Math.sqrt(n)),
    rows = Math.ceil(n / cols);
  for (let i = 0; i < n; i++) {
    let id = p.cameras[i % p.cameras.length]?.id;
    if (!id) break;
    let count = Math.min(cols, n - Math.floor(i / cols) * cols);
    s.layers.push(box(id, (i % cols) / count, Math.floor(i / cols) / rows, 1 / count, 1 / rows));
  }
  choose(s);
}
function upload(fn, accept = "image/png") {
  let input = el("input");
  input.type = "file";
  input.accept = accept;
  input.onchange = async () => {
    try {
      if (input.files[0]) await fn(input.files[0]);
    } catch (e) {
      error(e.message);
    }
  };
  input.click();
}
async function png(file, frame) {
  if (file.size > 16000000) throw Error("PNG > 16 MB");
  let reader = new FileReader(),
    src = await new Promise((ok, no) => {
      reader.onload = () => ok(reader.result);
      reader.onerror = no;
      reader.readAsDataURL(file);
    });
  if (!src.startsWith("data:image/png;base64,")) throw Error("PNG");
  let img = new Image();
  img.src = src;
  await img.decode();
  let id = crypto.randomUUID(),
    layers = p.draft.layers;
  if (frame) {
    let holes = regions(img);
    if (!holes.length) throw Error(T("Нет прозрачных окон", "No transparent areas"));
    cutouts.set(id, holes);
    layers = p.draft.layers = holes.map(({ x, y, w, h }, i) => ({
      ...box(p.cameras[i % p.cameras.length]?.id, x, y, w, h),
      mask: id,
      region: i,
    }));
  }
  p.images[id] = src;
  layers.push({ ...box(0, 0, 0, frame ? 1 : 0.2, frame ? 1 : 0.2), image: id });
  selected = frame ? 0 : layers.length - 1;
  change();
  build();
}
const liveMotion=true;
const moveKeys=new Set(["KeyW","KeyS","KeyA","KeyD","KeyQ","KeyE","ArrowLeft","ArrowRight","ArrowUp","ArrowDown"]);
const held=new Set();
let pilot=null, lastStep=0, lastSent=0, fast=false, movingTimer, sending=false, pendingMove=null;

async function sendMove(c){
  if(!liveMotion) return;
  const {id,x,y,z,yaw,pitch}=c;
  pendingMove=JSON.stringify({id,x,y,z,yaw,pitch});
  if(sending) return;
  sending=true;
  try {
    while(pendingMove){
      const packet=pendingMove;
      pendingMove=null;
      const response=await post("/motion",packet);
      if(!response.ok && response.status!==409) {
        error(T("Для плавного движения нужен CineStudio 0.7.0","Smooth motion requires CineStudio 0.7.0"));
        break;
      }
    }
  } catch { error(T("Нет связи · F10","Offline · F10")); }
  finally { sending=false; }
}

function advance(now, final=false){
  const c=pilot;
  if(!c) return;
  const dt=Math.max(0,Math.min(0.08,(now-lastStep)/1000));
  lastStep=now;
  const axis=(a,b)=>Number(held.has(a))-Number(held.has(b));
  const turn=axis("ArrowRight","ArrowLeft"), tilt=axis("ArrowDown","ArrowUp");
  const yaw=(c.yaw+turn*30*dt)*Math.PI/180;
  const f=axis("KeyW","KeyS"), l=axis("KeyA","KeyD"), up=axis("KeyE","KeyQ");
  const step=dt*c.speed*(fast?30:6)/Math.max(1,Math.hypot(f,l,up));
  c.x+=(l*Math.cos(yaw)-f*Math.sin(yaw))*step;
  c.z+=(f*Math.cos(yaw)+l*Math.sin(yaw))*step;
  c.y+=up*step;
  c.yaw+=turn*60*dt;
  c.pitch=Math.max(-90,Math.min(90,c.pitch+tilt*60*dt));
  if(final || now-lastSent>=30){
    lastSent=now;
    sendMove(c);
  }
}
function stopFlight(event){
  if(!pilot) return;
  advance(performance.now(),true);
  held.clear();
  pilot=null;
  clearInterval(movingTimer);
  change();
  if(event?.type!=="pointerdown" && tab===1 && !document.activeElement?.matches("input,select")) editor();
}
function fly(e,c){
  if(!moveKeys.has(e.code) || e.altKey || e.ctrlKey || e.metaKey) return false;
  e.preventDefault();
  if(e.repeat || held.has(e.code)) return true;
  if(pilot && pilot!==c) stopFlight();
  const now=performance.now();
  if(!pilot){
    if(dirty) save();
    pilot=c;
    lastStep=now;
    lastSent=0;
    clearTimeout(timer);
    movingTimer=setInterval(()=>advance(performance.now()),16);
  } else advance(now);
  fast=e.shiftKey;
  held.add(e.code);
  return true;
}
window.addEventListener("keyup",e=>{
  if(!pilot) return;
  fast=e.shiftKey;
  if(!held.has(e.code)) return;
  if(held.size===1) stopFlight();
  else { advance(performance.now()); held.delete(e.code); }
});
window.addEventListener("keydown",e=>{ if(pilot) fast=e.shiftKey; });
window.addEventListener("blur",stopFlight);
window.addEventListener("pointerdown",stopFlight,true);
document.addEventListener("visibilitychange",()=>{ if(document.hidden) stopFlight(); });

function layout() {
  document.body.className = ui ? (wall ? "wall" : "") : "output";
  if (!ui) {
    el("canvas", document.body).id = "pg";
    return;
  }
  document.body.innerHTML =
    '<header><strong>Cine<b>Studio</b></strong><span id="msg"></span><small>CONNECTING</small></header><main><aside></aside><div><div class="monitors"><section><h3 style="color:#46d8b5">PREVIEW</h3><canvas id="pv"></canvas></section><section><h3 class="red">● PROGRAM</h3><canvas id="pg"></canvas></section></div><nav></nav><section id="tools"><nav></nav><div id="editor"></div></section><article><h3>MULTIVIEW</h3><div id="wall"></div></article></div></main>';
  let h = $("header"); liveControls(h);
  
  btn(h, "RU / EN", () => {
    localStorage.lang = ru ? "en" : "ru";
    location.reload();
  });
  btn(h, T("Экспорт", "Export"), () => {
    let a = el("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(p)], { type: "application/json" }));
    a.download = "CineStudio.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  btn(h, T("Импорт", "Import"), () =>
    upload(async (file) => {
      let data = normalize(JSON.parse(await file.text()));
      if (
        !Array.isArray(data.cameras) ||
        !Array.isArray(data.draft.layers) ||
        !confirm(T("Заменить проект?", "Replace project?"))
      )
        return;
      let r = await post("/state", JSON.stringify(data));
      if (!r.ok) throw Error("Import failed");
      location.reload();
    }, ".json"),
  );
  btn(h, T("Новый", "New"), () => {
    if (confirm(T("Очистить проект?", "Clear project?"))) {
      p = normalize({ cameras: [] });
      change();
      build();
    }
  });
  btn(h, "⛶", () => document.documentElement.requestFullscreen());
  let pv = $("#pv");
  pv.onpointerdown = (e) => {
    let l = p.draft.layers[selected];
    if (!l) return;
    drag = { l, orig: clone(l), x: e.clientX, y: e.clientY, size: e.shiftKey };
    pv.setPointerCapture(e.pointerId);
  };
  pv.onpointermove = (e) => {
    if (!drag) return;
    let { l, orig, x, y, size } = drag,
      dx = (e.clientX - x) / pv.clientWidth,
      dy = (e.clientY - y) / pv.clientHeight;
    if (size) {
      l.w = Math.max(0.01, Math.min(2, orig.w + dx));
      l.h = Math.max(0.01, Math.min(2, orig.h + dy));
    } else {
      l.x = orig.x + dx;
      l.y = orig.y + dy;
    }
  };
  pv.onpointerup = pv.onpointercancel = () => {
    drag = null;
    change();
    editor();
  };
  window.onkeydown = (e) => {
    if (e.target.matches("input,select")) return;
    if (tab === 1 && !wall) {
      let c = p.cameras.find((x) => x.id === cam) || p.cameras[0];
      if(c?.mode==="free" && fly(e,c)) return;
    }
    if (e.altKey && p.scenes[+e.key - 1]) {
      e.preventDefault();
      choose(p.scenes[+e.key - 1]);
      take(p.effect);
    }
  };
}
function build() {
  let a = $("aside"),
    nav = $("main nav"),
    w = $("#wall");
  a.replaceChildren();
  nav.replaceChildren();
  w.replaceChildren();
  tiles.clear();
  observer?.disconnect();
  visibleTiles.clear();
  el("h3", a, T("КАМЕРЫ  /  F7", "CAMERAS  /  F7"));
  if (!p.cameras.length) el("p", a, T("Нажмите F7 в мире Minecraft", "Press F7 in Minecraft"));
  for (let c of p.cameras) {
    let select = () => {
      cam = c.id;
      tab = 1;
      choose({ name: c.name, layers: [box(c.id)] });
    };
    btn(a, c.name, select);
    let tile = el("figure", w);
    tile.append(canvas(400, 225));
    el("figcaption", tile, c.name);
    tile.onclick = select;
    tile.ondblclick = () => tile.requestFullscreen();
    tile.oncontextmenu = (e) => {
      e.preventDefault();
      copy("/camera/" + c.id);
    };
    tiles.set(c.id, tile);
    observer?.observe(tile);
  }
  el("hr", a);
  el("h3", a, T("СЦЕНЫ", "SCENES"));
  p.scenes.forEach((s, i) => btn(a, i + 1 + "   " + s.name, () => choose(s)));
  btn(a, T("+ Сохранить сцену", "+ Save scene"), () => {
    let name = prompt(T("Название", "Name"), p.draft.name);
    if (!name) return;
    p.draft.name = name;
    let i = p.scenes.findIndex((s) => s.name === name);
    if (i < 0) p.scenes.push(clone(p.draft));
    else p.scenes[i] = clone(p.draft);
    change();
    build();
  });
  el("hr", a);
  el("h3", a, T("ЗВУК ЭФИРА", "AUDIO"));
  el("div", a).id = "audioState";
  audioStatus();
  el("hr", a);
  el("h3", a, "OBS");
  for (let s of ["program", "composite", "clean"]) {
    btn(a, "⧉  /" + s, () => copy("/" + s));
    btn(a, "↗  " + s, () => window.open(gameBase + "/" + s, "_blank", "popup,width=1920,height=1080"));
  }
  btn(nav, "CUT", () => take("Cut"));
  btn(nav, "AUTO", () => take(p.effect));
  btn(nav, "TAKE", () => take("Cut"), "take");
  for (let k of ["freeze", "black"])
    btn(
      nav,
      k.toUpperCase(),
      () => {
        p[k] = !p[k];
        change();
        build();
      },
      p[k] ? "on" : "",
    );
  let t = $("#tools nav");
  t.replaceChildren();
  [
    T("Композиция", "Composition"),
    T("Камера", "Camera"),
    T("Траектория", "Timeline"),
    T("Выход", "Output"),
  ].forEach((v, i) =>
    btn(
      t,
      v,
      () => {
        tab = i;
        build();
      },
      tab === i ? "on" : "",
    ),
  );
  editor();
}
async function copy(s) {
  await navigator.clipboard.writeText(gameBase + s);
  error("✓ " + s);
}
async function audioStatus() {
  let panel = $("#audioState");
  if (!panel) return;
  try {
    let { camera, installed, voice } = await (await fromGame("/audio-status")).json();
    panel.replaceChildren();
    el(
      "div",
      panel,
      camera
        ? "♫ " + (p.cameras.find((c) => c.id === camera)?.name || camera)
        : T("♫ Вид игры", "♫ Game view"),
    );
    let v = el(
      "small",
      panel,
      !installed
        ? T("Plasmo не установлен", "Plasmo absent")
        : voice
          ? T("Plasmo • камера", "Plasmo • camera")
          : T("Plasmo • штатный режим", "Plasmo • default"),
    );
    v.style.color = voice ? "#46d8b5" : "#aab8ca";
  } catch {
    panel.textContent = "—";
  }
}
if (ui && !wall) setInterval(audioStatus, 1000);
function editor() {
  let a = $("#editor");
  a.replaceChildren();
  function field(name, obj, key, opts, fn = change) {
    let l = el("label", a, name),
      value = obj[key],
      i = el(Array.isArray(opts) ? "select" : "input", l);
    if (Array.isArray(opts)) {
      for (let v of opts) {
        let o = el("option", i, Array.isArray(v) ? v[1] : v);
        o.value = Array.isArray(v) ? v[0] : v;
      }
    } else if (typeof value === "boolean") {
      i.type = "checkbox";
      i.checked = value;
    } else if (typeof value === "number") {
      i.type = "number";
      i.step = "any";
      if (opts) {
        i.min = opts.min;
        i.max = opts.max;
      }
    }
    i.value = value;
    i.onchange = () => {
      if (!i.checkValidity() || (i.type === "number" && !i.value)) {
        i.value = value;
        return;
      }
      obj[key] = i.type === "checkbox" ? i.checked : typeof value === "number" ? Number(i.value) : i.value;
      fn();
    };
  }
  let cameras = p.cameras.map((c) => [c.id, c.name]),
    c = p.cameras.find((c) => c.id === cam) || p.cameras[0];
  let layers = p.draft.layers,
    l = layers[selected];
  if (tab === 0) {
    for (let n of [1, 2, 4, 5, 9]) btn(a, String(n), () => grid(n));
    btn(a, "PiP", () => {
      grid(2);
      if (p.draft.layers.length) {
        Object.assign(p.draft.layers[0], box(p.draft.layers[0].id));
        Object.assign(p.draft.layers[1], { x: 0.68, y: 0.65, w: 0.3, h: 0.32 });
        change();
        editor();
      }
    });
    btn(a, "1 + 4", () => {
      grid(5);
      p.draft.layers.forEach((l, i) =>
        Object.assign(l, i ? { x: 0.75, y: (i - 1) / 4, w: 0.25, h: 0.25 } : { x: 0, y: 0, w: 0.75, h: 1 }),
      );
      change();
      editor();
    });
    btn(a, T("Рамка PNG", "PNG frame"), () => upload((f) => png(f, true)), "on");
    btn(a, "+ PNG", () => upload((f) => png(f, false)));
    function add(l) {
      layers.push(l);
      selected = layers.length - 1;
      change();
      editor();
    }
    btn(a, T("+ Текст", "+ Text"), () => add({ ...box(0, 0.1, 0.7, 0.5, 0.1), text: "CineStudio" }));
    if (c) btn(a, T("+ Маска", "+ Mask"), () => add(box(c.id, 0.1, 0.1, 0.35, 0.35)));
    el("hr", a);
    if (!layers.length) return;
    field(
      T("Слой", "Layer"),
      { i: selected },
      "i",
      layers.map((l, i) => [i, i + 1 + "  " + (l.image ? "PNG" : (l.text ?? "CAM " + l.id))]),
    );
    a.lastChild.lastChild.onchange = (e) => {
      selected = +e.target.value;
      editor();
    };
    if (!l) return;
    if (l.text != null) field(T("Текст", "Text"), l, "text");
    else if (!l.image) {
      l.id ??= c?.id || 0;
      field("CAM", l, "id", cameras, () => {
        change();
        editor();
      });
      field("Zoom", l, "zoom", { min: 0.1, max: 10 });
      l.oval ??= false;
      field("◯", l, "oval");
    }
    for (let k of ["x", "y", "w", "h", "alpha"])
      field(k, l, k, k === "alpha" ? { min: 0, max: 1 } : { min: "wh".includes(k) ? 0.01 : -2, max: 2 });
    for (let d of [-1, 1])
      btn(a, d < 0 ? "↓" : "↑", () => {
        if (layers[selected + d]) {
          layers.splice(selected, 1);
          layers.splice((selected += d), 0, l);
          change();
          editor();
        }
      });
    btn(
      a,
      "×",
      () => {
        layers.splice(selected, 1);
        selected = 0;
        change();
        editor();
      },
      "red",
    );
    el("small", a, T("Тяните слой в Preview · Shift для размера", "Drag layer in Preview · Shift to resize"));
  } else if (tab === 3) {
    field(T("Звук игры", "Game audio"), p, "audioCamera", [
      [-1, T("Следовать за Program", "Follow Program")],
      [0, T("Вид игры", "Game view")],
      ...cameras,
    ]);
    field(T("Plasmo Voice от камеры", "Camera voice"), p, "audioVoice");
    el(
      "small",
      a,
      T(
        "В OBS добавьте захват звука Minecraft. В Plasmo включите Camera Sound Listener.",
        "Capture Minecraft application audio in OBS. Enable Camera Sound Listener in Plasmo.",
      ),
    );
    el("hr", a);
    for (let h of [720, 1080, 1440, 2160])
      btn(a, h + "p", () => {
        p.width = (h * 16) / 9;
        p.height = h;
        change();
        editor();
      });
    field("Width", p, "width", { min: 16, max: 3840 });
    field("Height", p, "height", { min: 16, max: 2160 });
    field("FPS", p, "fps", [24, 30, 60]);
    field("AUTO", p, "effect", ["Fade", "Slide", "Wipe", "Crossfade", "Cut"]);
    field("ms", p, "duration", { min: 1, max: 30000 });
  } else if (c) {
    field("CAM", { id: c.id }, "id", cameras);
    a.lastChild.lastChild.onchange = (e) => {
      cam = +e.target.value;
      editor();
    };
    field(T("Режим", "Mode"), c, "mode", ["fixed", "free", "follow", "aim", "orbit", "path"], () => {
      change();
      editor();
    });
    if (c.mode === "free") el("small", a, "WASD · Q/E · ← ↑ ↓ → · Shift");
    if (tab === 1) {
      field(T("Название", "Name"), c, "name", null, () => {
        change();
        build();
      });
      let ranges = {
        width: [16, 3840],
        height: [16, 2160],
        fps: [1, 60],
        fov: [5, 160],
        quality: [10, 100],
        pitch: [-90, 90],
      };
      let labels = ru
        ? {
            width: "Ширина",
            height: "Высота",
            quality: "Качество",
            radius: "Радиус",
            speed: "Скорость",
            entity: "ID сущности",
            hideClouds: "Без облаков",
            hideParticles: "Без частиц",
          }
        : {};
      for (let k of [
        "x",
        "y",
        "z",
        "yaw",
        "pitch",
        "roll",
        "fov",
        "radius",
        "speed",
        "width",
        "height",
        "fps",
        "quality",
        "entity",
        "hud",
        "hideClouds",
        "hideParticles",
      ])
        field(labels[k] || k, c, k, ranges[k] ? { min: ranges[k][0], max: ranges[k][1] } : null);
      btn(a, "⧉ OBS", () => copy("/camera/" + c.id));
      btn(
        a,
        T("Удалить", "Delete"),
        () => {
          if (confirm(c.name + "?")) {
            p.cameras = p.cameras.filter((o) => o !== c);
            change();
            build();
          }
        },
        "red",
      );
    } else {
      field("×", c, "speed");
      field("Loop", c, "loop");
      btn(a, T("+ Ключ", "+ Key"), () => {
        let { x, y, z, yaw, pitch, roll, fov } = c;
        c.keys.push({ t: (c.keys.at(-1)?.t ?? -2) + 2, x, y, z, yaw, pitch, roll, fov });
        change();
        editor();
      });
      btn(a, "▶", async () => {
        c.mode = "path";
        change();
        await save();
        await post("/play");
        editor();
      });
      c.keys.forEach((k, i) => {
        el("hr", a);
        for (let key of Object.keys(k)) field(key, k, key);
        btn(a, "×", () => {
          c.keys.splice(i, 1);
          change();
          editor();
        });
      });
    }
  }
}
layout();
refresh();
setInterval(()=>{if(key)refresh()},700);
setInterval(() => {
  if (dirty && !saving) save();
}, 1500);
requestAnimationFrame(paint);

}else{
"use strict";
const path = "/studio",
  ui = ["/", "/studio", "/multiview"].includes(path),
  wall = path === "/multiview";
const $ = (s) => document.querySelector(s),
  clone = structuredClone,
  ru = (localStorage.lang || "ru") === "ru",
  T = (a, b) => (ru ? a : b);
function el(tag, parent, text) {
  let e = document.createElement(tag);
  if (parent) parent.append(e);
  if (text != null) e.textContent = text;
  return e;
}
function btn(parent, name, fn, cls = "") {
  let e = el("button", parent, name);
  e.className = cls;
  e.onclick = fn;
  return e;
}
function canvas(w, h) {
  let c = el("canvas");
  c.width = w;
  c.height = h;
  return c;
}
function scene() {
  return { name: T("Сцена", "Scene"), layers: [] };
}
function box(id, x = 0, y = 0, w = 1, h = 1) {
  return { id, x, y, w, h, alpha: 1, zoom: 1 };
}
let p,
  ver = "",
  dirty = false,
  saving = false,
  timer,
  selected = 0,
  tab = 0,
  cam = 0,
  drag,
  previous = null,
  start = 0,
  lastPaint = 0;
const feeds = new Map(),
  assets = new Map(),
  cutouts = new Map(),
  tiles = new Map();
const error = (m) => {
  if (ui) $("#msg").textContent = m;
};
const local="http://127.0.0.1:8765";
function makeCam(id){return {id,name:"CAM "+id,x:0,y:64,z:0,yaw:0,pitch:0,roll:0,fov:70,width:1920,height:1080,fps:60,hud:false,mode:"fixed",radius:6,speed:1,keys:[],loop:true,entity:0,hideClouds:false,hideParticles:false,quality:80}}
const database=new Promise((ok,no)=>{
 const req=indexedDB.open("cinestudio-"+location.pathname,1);
 req.onupgradeneeded=()=>req.result.createObjectStore("project");
 req.onsuccess=()=>ok(req.result);
 req.onerror=()=>no(req.error);
});
async function projectRead(){
 const db=await database;
 const saved=await new Promise((ok,no)=>{let r=db.transaction("project").objectStore("project").get("current");r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
 let start={cameras:[1,2,3,4,5].map(makeCam),draft:{name:"MultiView",layers:[box(1,0,0,.5,.5),box(2,.5,0,.5,.5),...Array.from({length:3},(_,i)=>box(i+3,i/3,.5,1/3,.5))]}};
 return new Response(saved||JSON.stringify(start))
}
async function post(url,body){
 const db=await database;
 await new Promise((ok,no)=>{let t=db.transaction("project","readwrite");t.objectStore("project").put(body,"current");t.oncomplete=ok;t.onabort=()=>no(t.error)});
 return new Response("saved")
}


function change() {
  dirty = true;
  clearTimeout(timer);
  timer = setTimeout(save, 160);
}
async function save() {
  if (pilot || saving || !dirty) return;
  saving = true;
  dirty = false;
  try {
    let res = await post("/state", JSON.stringify(p));
    if (!res.ok)
      throw Error(
        res.status === 409
          ? T("Проект изменился. Обновите страницу", "Project changed. Reload")
          : T("Проверьте поля и размер проекта", "Check fields and project size"),
      );
    ver = await res.text();
    error("");
  } catch (e) {
    error(e.message);
    dirty = true;
  } finally {
    saving = false;
  }
}
function normalize(data) {
  let x = Object.assign(
    {
      draft: scene(),
      program: scene(),
      composite: scene(),
      scenes: [],
      images: {},
      width: 1920,
      height: 1080,
      fps: 60,
      duration: 650,
      effect: "Crossfade",
      priority: 0,
      audioCamera: -1,
      audioVoice: true,
    },
    data,
  );
  for (let c of x.cameras) {
    c.quality ??= 80;
    c.entity ??= 0;
    c.hideClouds ??= false;
    c.hideParticles ??= false;
  }
  if (!data.draft && x.cameras.length) x.draft.layers = [box(x.cameras[0].id)];
  return x;
}
let assetToken=null;
async function refresh() {
  if (pilot || dirty || saving || drag) return;
  try {
    let r = await projectRead();
    if (r.status === 304) {
      error("");
      return;
    }
    if (!r.ok) throw Error();
    let data = await r.json();
    if (pilot || dirty || saving || drag) return;
    ver = r.headers.get("X-Version");
    const token=r.headers.get("X-Assets");
    if(!ui && token && token===assetToken && !data.images && p) data.images=p.images;
    else { assets.clear(); cutouts.clear(); }
    assetToken=token;
    p = normalize(data);
    for (let [id, f] of feeds)
      if (!p.cameras.some((c) => c.id === id)) {
        f.frame?.close?.();
        feeds.delete(id);
      }
    if (ui) build();
  } catch {
    error(T("Нет связи · F10", "Offline · F10"));
  }
}
function image(id) {
  if (!assets.has(id) && /^data:image\/png;base64,/.test(p.images[id])) {
    let a = new Image();
    a.onload=()=>drawRevision++;
    a.src = p.images[id];
    assets.set(id, a);
  }
  let a = assets.get(id);
  return a?.naturalWidth ? a : null;
}
function regions(img) {
  let w = img.width,
    h = img.height;
  if (w * h > 9000000) throw Error("PNG > 9 MP");
  let c = canvas(w, h),
    g = c.getContext("2d");
  g.drawImage(img, 0, 0);
  let a = g.getImageData(0, 0, w, h).data,
    q = new Int32Array(w * h),
    out = [];
  function visit(i) {
    if (a[4 * i + 3] < 250) {
      a[4 * i + 3] = 255;
      q[n++] = i;
    }
  }
  let n;
  for (let i = 0; i < w * h; i++) {
    if (a[i * 4 + 3] >= 250) continue;
    n = 0;
    visit(i);
    let x = w,
      y = h,
      X = 0,
      Y = 0;
    for (let j = 0; j < n; j++) {
      let k = q[j],
        u = k % w,
        v = Math.floor(k / w);
      x = Math.min(x, u);
      y = Math.min(y, v);
      X = Math.max(X, u);
      Y = Math.max(Y, v);
      if (u) visit(k - 1);
      if (u < w - 1) visit(k + 1);
      if (v) visit(k - w);
      if (v < h - 1) visit(k + w);
    }
    if (n < 32) continue;
    let mw = X - x + 1,
      mh = Y - y + 1,
      m = canvas(mw, mh),
      ctx = m.getContext("2d"),
      d = ctx.createImageData(mw, mh);
    for (let j = 0; j < n; j++) {
      let k = q[j];
      d.data[((Math.floor(k / w) - y) * mw + (k % w) - x) * 4 + 3] = 255;
    }
    ctx.putImageData(d, 0, 0);
    out.push({ x: x / w, y: y / h, w: mw / w, h: mh / h, mask: m });
    if (out.length >= 128) break;
  }
  return out;
}
function draw(c, s) {
  let W = c.width,
    H = c.height,
    g = c.getContext("2d");
  g.fillStyle = "black";
  g.fillRect(0, 0, W, H);
  for (let l of s.layers) {
    let x = l.x * W,
      y = l.y * H,
      w = l.w * W,
      h = l.h * H;
    g.save();
    g.globalAlpha = l.alpha;
    if (l.text != null) {
      g.font = "bold " + h + "px system-ui";
      g.fillStyle = "white";
      g.fillText(l.text, x, y + h * 0.84, w);
    } else if (l.image) {
      let a = image(l.image);
      if (a) g.drawImage(a, x, y, w, h);
    } else {
      let a = feeds.get(l.id)?.frame;
      if (a) {
        let ctx = g,
          mask;
        if (l.mask) {
          let img = image(l.mask);
          if (!img) {
            g.restore();
            continue;
          }
          if (!cutouts.has(l.mask)) cutouts.set(l.mask, regions(img));
          mask = cutouts.get(l.mask)[l.region]?.mask;
          if (!mask) {
            g.restore();
            continue;
          }
          const sw=Math.max(1,Math.round(w)), sh=Math.max(1,Math.round(h));
          if(scratch.width!==sw || scratch.height!==sh){ scratch.width=sw; scratch.height=sh; }
          ctx = scratch.getContext("2d");
          ctx.clearRect(0,0,sw,sh);
          x = y = 0;
        }
        ctx.save();
        ctx.beginPath();
        if (l.oval) ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        else ctx.rect(x, y, w, h);
        ctx.clip();
        let scale = Math.max(w / a.width, h / a.height) * l.zoom,
          dw = a.width * scale,
          dh = a.height * scale;
        ctx.drawImage(a, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
        if (mask) {
          ctx.globalCompositeOperation = "destination-in";
          ctx.drawImage(mask, 0, 0, w, h);
        }
        ctx.restore();
        if (mask) g.drawImage(scratch, l.x * W, l.y * H, w, h);
      }
    }
    g.restore();
  }
}
const scratch = canvas(1, 1),
  stage = canvas(1, 1);
let shown,
  hasProgram = false, drawRevision=0, shownRevision=-1, shownProgram=null, shownCanvas=null;
function renderProgram(c) {
  if (p.black) {
    hasProgram = false;
    shownProgram=null;
    draw(c, scene());
    return;
  }
  if (p.freeze && hasProgram) return;
  hasProgram = true;
  if (shown !== p.take) {
    previous = canvas(c.width, c.height);
    previous.getContext("2d").drawImage(c, 0, 0);
    start = performance.now();
    shown = p.take;
  }
  let g = c.getContext("2d"),
    W = c.width,
    H = c.height,
    t = Math.min(1, (performance.now() - start) / Math.max(1, p.duration));
  if (!previous || t >= 1 || p.transition === "Cut") {
    // OBS can repaint at 60 Hz even when the game has no new picture yet.
    if(!ui && !previous && shownProgram===p.program && shownCanvas===c && shownRevision===drawRevision) return;
    draw(c,p.program);
    shownProgram=p.program;
    shownCanvas=c;
    shownRevision=drawRevision;
    previous = null;
    return;
  }
  draw(stage,p.program);
  g.save();
  g.drawImage(previous, 0, 0);
  if (p.transition === "Slide") g.drawImage(stage, (1 - t) * W, 0);
  else if (p.transition === "Wipe") {
    g.beginPath();
    g.rect(0, 0, t * W, H);
    g.clip();
    g.drawImage(stage, 0, 0);
  } else if (p.transition === "Fade") {
    g.fillStyle = "black";
    g.fillRect(0, 0, W, H);
    g.globalAlpha = Math.abs(2 * t - 1);
    g.drawImage(t < 0.5 ? previous : stage, 0, 0);
  } else {
    g.globalAlpha = t;
    g.drawImage(stage, 0, 0);
  }
  g.restore();
}
// A rectangular camera can hide lower layers only if it actually has a frame.
function visibleCameras(scene) {
  const ids=new Set(), covers=[];
  for(let i=scene.layers.length-1;i>=0;i--){
    const l=scene.layers[i];
    if(!l.id||l.image||l.text!=null||l.alpha<=0||l.w<=0||l.h<=0)continue;
    const left=Math.max(0,l.x),top=Math.max(0,l.y);
    const right=Math.min(1,l.x+l.w),bottom=Math.min(1,l.y+l.h);
    if(right<=left||bottom<=top)continue;
    if(covers.some(r=>r.left<=left&&r.top<=top&&r.right>=right&&r.bottom>=bottom))continue;
    ids.add(l.id);
    if(l.alpha===1&&!l.mask&&!l.oval&&l.zoom>=1&&feeds.get(l.id)?.frame)
      covers.push({left,top,right,bottom});
  }
  return ids;
}

const visibleTiles=new Set();
const observer=ui?new IntersectionObserver(entries=>{
  for(const entry of entries){
    if(entry.isIntersecting)visibleTiles.add(entry.target);
    else visibleTiles.delete(entry.target);
  }
}):null;
function inView(element){
  if(!element)return false;
  if(document.fullscreenElement&&!document.fullscreenElement.contains(element))return false;
  const r=element.getBoundingClientRect();
  return r.width>0&&r.height>0&&r.right>0&&r.bottom>0&&r.left<innerWidth&&r.top<innerHeight;
}
function paint(now) {
  requestAnimationFrame(paint);
  if (!p || now - lastPaint < 1000 / p.fps - 1) return;
  const period=1000/p.fps;
  lastPaint = now-lastPaint>=2*period ? now : lastPaint+period;
  let solo = path.startsWith("/camera/") ? Number(path.split("/")[2]) : path === "/clean" ? p.priority : 0;
  let source = path === "/composite" ? p.composite : p.program;
  for(let c of p.cameras){
    if (!feeds.has(c.id)) feeds.set(c.id, { last: 0 });
    let f = feeds.get(c.id);
    if(!f.frame||f.name!==c.name){
    f.name=c.name;f.time=Date.now();
    f.frame=canvas(800,450);
    let g=f.frame.getContext("2d");
    g.fillStyle="hsl("+((c.id*53+125)%360)+" 42% 23%)";g.fillRect(0,0,800,450);
    g.strokeStyle="#ffffff18";
    for(let i=0;i<800;i+=50){g.strokeRect(i,0,50,450);g.strokeRect(0,i,800,50)}
    g.fillStyle="white";g.font="bold 42px system-ui";g.textAlign="center";g.fillText(c.name,400,225,560);
    g.font="22px system-ui";g.fillText(T("СХЕМА","LAYOUT"),400,268)
  }
  let tile = tiles.get(c.id);
    if (tile) {
      { const tier="layout",enlarged=false;
        tile.dataset.tier=tier;
        tile.rendered=f.frame;
        if(tier!=="layout" && (tile.firstChild.width!==c.width || tile.firstChild.height!==c.height)){
          tile.firstChild.width=c.width;tile.firstChild.height=c.height;
        }
        draw(tile.firstChild, { layers: [box(c.id)] });
      }
      const label = c.name + "   ·   " + T("Схема","Layout");
      if(tile.lastChild.textContent!==label) tile.lastChild.textContent=label;
      tile.style.outline = p.program.layers.some((l) => l.id === c.id) ? "2px solid #ff5269" : "";
    }
  }
  if (wall) return;
  let pg = $("#pg"),
    camera = p.cameras.find((c) => c.id === solo);
  for (let c of [stage, pg, $("#pv")])
    if (c) {
      let w = camera?.width || p.width,
        h = camera?.height || p.height;
      if (c.width !== w || c.height !== h) {
        drawRevision++;
        c.width = w;
        c.height = h;
      }
    }
  if (ui) draw($("#pv"), p.draft);
  if (solo) draw(pg, { layers: [box(solo)] });
  else if (path === "/composite") draw(pg, source);
  else renderProgram(pg);
  if(!ui) for(const f of feeds.values()){
    if(f.frame && f.displayed!==f.version && f.decodedAt){
      f.displayed=f.version;
      const drawn=performance.now();
      f.outputAgeMs=f.age+drawn-f.decodedAt;
      f.drawn=(f.drawn||0)+1;
      f.since??=drawn;
      if(drawn-f.since>=1000){
        f.outputFps=f.drawn*1000/(drawn-f.since);
        f.since=drawn; f.drawn=0;
      }
    }
  }
}
function choose(s) {
  p.draft = clone(s);
  selected = 0;
  change();
  build();
}
function take(effect) {
  p.program = clone(p.draft);
  p.composite = clone(p.draft);
  p.priority = p.program.layers.find((l) => l.id)?.id || 0;
  p.take = Date.now();
  p.transition = effect;
  p.freeze = p.black = false;
  change();
  save();
  build();
}
function grid(n) {
  let s = scene(),
    cols = Math.ceil(Math.sqrt(n)),
    rows = Math.ceil(n / cols);
  for (let i = 0; i < n; i++) {
    let id = p.cameras[i % p.cameras.length]?.id;
    if (!id) break;
    let count = Math.min(cols, n - Math.floor(i / cols) * cols);
    s.layers.push(box(id, (i % cols) / count, Math.floor(i / cols) / rows, 1 / count, 1 / rows));
  }
  choose(s);
}
function upload(fn, accept = "image/png") {
  let input = el("input");
  input.type = "file";
  input.accept = accept;
  input.onchange = async () => {
    try {
      if (input.files[0]) await fn(input.files[0]);
    } catch (e) {
      error(e.message);
    }
  };
  input.click();
}
async function png(file, frame) {
  if (file.size > 16000000) throw Error("PNG > 16 MB");
  let reader = new FileReader(),
    src = await new Promise((ok, no) => {
      reader.onload = () => ok(reader.result);
      reader.onerror = no;
      reader.readAsDataURL(file);
    });
  if (!src.startsWith("data:image/png;base64,")) throw Error("PNG");
  let img = new Image();
  img.src = src;
  await img.decode();
  let id = crypto.randomUUID(),
    layers = p.draft.layers;
  if (frame) {
    let holes = regions(img);
    if (!holes.length) throw Error(T("Нет прозрачных окон", "No transparent areas"));
    cutouts.set(id, holes);
    layers = p.draft.layers = holes.map(({ x, y, w, h }, i) => ({
      ...box(p.cameras[i % p.cameras.length]?.id, x, y, w, h),
      mask: id,
      region: i,
    }));
  }
  p.images[id] = src;
  layers.push({ ...box(0, 0, 0, frame ? 1 : 0.2, frame ? 1 : 0.2), image: id });
  selected = frame ? 0 : layers.length - 1;
  change();
  build();
}
const liveMotion=false;
const moveKeys=new Set(["KeyW","KeyS","KeyA","KeyD","KeyQ","KeyE","ArrowLeft","ArrowRight","ArrowUp","ArrowDown"]);
const held=new Set();
let pilot=null, lastStep=0, lastSent=0, fast=false, movingTimer, sending=false, pendingMove=null;

async function sendMove(c){
  if(!liveMotion) return;
  const {id,x,y,z,yaw,pitch}=c;
  pendingMove=JSON.stringify({id,x,y,z,yaw,pitch});
  if(sending) return;
  sending=true;
  try {
    while(pendingMove){
      const packet=pendingMove;
      pendingMove=null;
      const response=await post("/motion",packet);
      if(!response.ok && response.status!==409) {
        error(T("Для плавного движения нужен CineStudio 0.7.0","Smooth motion requires CineStudio 0.7.0"));
        break;
      }
    }
  } catch { error(T("Нет связи · F10","Offline · F10")); }
  finally { sending=false; }
}

function advance(now, final=false){
  const c=pilot;
  if(!c) return;
  const dt=Math.max(0,Math.min(0.08,(now-lastStep)/1000));
  lastStep=now;
  const axis=(a,b)=>Number(held.has(a))-Number(held.has(b));
  const turn=axis("ArrowRight","ArrowLeft"), tilt=axis("ArrowDown","ArrowUp");
  const yaw=(c.yaw+turn*30*dt)*Math.PI/180;
  const f=axis("KeyW","KeyS"), l=axis("KeyA","KeyD"), up=axis("KeyE","KeyQ");
  const step=dt*c.speed*(fast?30:6)/Math.max(1,Math.hypot(f,l,up));
  c.x+=(l*Math.cos(yaw)-f*Math.sin(yaw))*step;
  c.z+=(f*Math.cos(yaw)+l*Math.sin(yaw))*step;
  c.y+=up*step;
  c.yaw+=turn*60*dt;
  c.pitch=Math.max(-90,Math.min(90,c.pitch+tilt*60*dt));
  if(final || now-lastSent>=30){
    lastSent=now;
    sendMove(c);
  }
}
function stopFlight(event){
  if(!pilot) return;
  advance(performance.now(),true);
  held.clear();
  pilot=null;
  clearInterval(movingTimer);
  change();
  if(event?.type!=="pointerdown" && tab===1 && !document.activeElement?.matches("input,select")) editor();
}
function fly(e,c){
  if(!moveKeys.has(e.code) || e.altKey || e.ctrlKey || e.metaKey) return false;
  e.preventDefault();
  if(e.repeat || held.has(e.code)) return true;
  if(pilot && pilot!==c) stopFlight();
  const now=performance.now();
  if(!pilot){
    if(dirty) save();
    pilot=c;
    lastStep=now;
    lastSent=0;
    clearTimeout(timer);
    movingTimer=setInterval(()=>advance(performance.now()),16);
  } else advance(now);
  fast=e.shiftKey;
  held.add(e.code);
  return true;
}
window.addEventListener("keyup",e=>{
  if(!pilot) return;
  fast=e.shiftKey;
  if(!held.has(e.code)) return;
  if(held.size===1) stopFlight();
  else { advance(performance.now()); held.delete(e.code); }
});
window.addEventListener("keydown",e=>{ if(pilot) fast=e.shiftKey; });
window.addEventListener("blur",stopFlight);
window.addEventListener("pointerdown",stopFlight,true);
document.addEventListener("visibilitychange",()=>{ if(document.hidden) stopFlight(); });

function layout() {
  document.body.className = ui ? (wall ? "wall" : "") : "output";
  if (!ui) {
    el("canvas", document.body).id = "pg";
    return;
  }
  document.body.innerHTML =
    '<header><strong>Cine<b>Studio</b></strong><span id="msg"></span><small>OFFLINE EDITOR</small></header><main><aside></aside><div><div class="monitors"><section><h3 style="color:#46d8b5">PREVIEW</h3><canvas id="pv"></canvas></section><section><h3 class="red">● PROGRAM</h3><canvas id="pg"></canvas></section></div><nav></nav><section id="tools"><nav></nav><div id="editor"></div></section><article><h3>MULTIVIEW</h3><div id="wall"></div></article></div></main>';
  let h = $("header");
 btn(h,T("Подключить Minecraft","Connect Minecraft"),async()=>{if(dirty)await save(); if(!dirty&&!saving)location.assign(local+"/pair")},"take");
 btn(h,T("Локальный пульт ↗","Local studio ↗"),()=>window.open(local+"/studio","_blank","noopener"));
 let note=el("div",h,T("Редактор схем • Камеры обозначены цветом. Проект хранится в браузере. Для эфира запустите CineStudio 0.9.0, нажмите F6 в игре и подключите Minecraft на этом ПК.","Layout editor • Colors represent cameras. Projects stay in this browser. Start CineStudio 0.9.0 with F6 and connect Minecraft on this PC."));note.style.width="100%";note.style.color="#aac1d4";
  
  btn(h, "RU / EN", () => {
    localStorage.lang = ru ? "en" : "ru";
    location.reload();
  });
  btn(h, T("Экспорт", "Export"), () => {
    let a = el("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(p)], { type: "application/json" }));
    a.download = "CineStudio.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  btn(h, T("Импорт", "Import"), () =>
    upload(async (file) => {
      let data = normalize(JSON.parse(await file.text()));
      if (
        !Array.isArray(data.cameras) ||
        !Array.isArray(data.draft.layers) ||
        !confirm(T("Заменить проект?", "Replace project?"))
      )
        return;
      let r = await post("/state", JSON.stringify(data));
      if (!r.ok) throw Error("Import failed");
      location.reload();
    }, ".json"),
  );
  btn(h, T("Новый", "New"), () => {
    if (confirm(T("Очистить проект?", "Clear project?"))) {
      p = normalize({ cameras: [] });
      change();
      build();
    }
  });
  btn(h, "⛶", () => document.documentElement.requestFullscreen());
  let pv = $("#pv");
  pv.onpointerdown = (e) => {
    let l = p.draft.layers[selected];
    if (!l) return;
    drag = { l, orig: clone(l), x: e.clientX, y: e.clientY, size: e.shiftKey };
    pv.setPointerCapture(e.pointerId);
  };
  pv.onpointermove = (e) => {
    if (!drag) return;
    let { l, orig, x, y, size } = drag,
      dx = (e.clientX - x) / pv.clientWidth,
      dy = (e.clientY - y) / pv.clientHeight;
    if (size) {
      l.w = Math.max(0.01, Math.min(2, orig.w + dx));
      l.h = Math.max(0.01, Math.min(2, orig.h + dy));
    } else {
      l.x = orig.x + dx;
      l.y = orig.y + dy;
    }
  };
  pv.onpointerup = pv.onpointercancel = () => {
    drag = null;
    change();
    editor();
  };
  window.onkeydown = (e) => {
    if (e.target.matches("input,select")) return;
    if (tab === 1 && !wall) {
      let c = p.cameras.find((x) => x.id === cam) || p.cameras[0];
      if(c?.mode==="free" && fly(e,c)) return;
    }
    if (e.altKey && p.scenes[+e.key - 1]) {
      e.preventDefault();
      choose(p.scenes[+e.key - 1]);
      take(p.effect);
    }
  };
}
function build() {
  let a = $("aside"),
    nav = $("main nav"),
    w = $("#wall");
  a.replaceChildren();
  nav.replaceChildren();
  w.replaceChildren();
  tiles.clear();
  observer?.disconnect();
  visibleTiles.clear();
  el("h3",a,T("КАМЕРЫ","CAMERAS"));btn(a,T("+ Камера","+ Camera"),()=>{p.cameras.push(makeCam(p.cameras.reduce((n,c)=>Math.max(c.id,n),0)+1));change();build()});
 for (let c of p.cameras) {
    let select = () => {
      cam = c.id;
      tab = 1;
      choose({ name: c.name, layers: [box(c.id)] });
    };
    btn(a, c.name, select);
    let tile = el("figure", w);
    tile.append(canvas(400, 225));
    el("figcaption", tile, c.name);
    tile.onclick = select;
    tile.ondblclick = () => tile.requestFullscreen();
    tile.oncontextmenu = (e) => {
      e.preventDefault();
      copy("/camera/" + c.id);
    };
    tiles.set(c.id, tile);
    observer?.observe(tile);
  }
  el("hr", a);
  el("h3", a, T("СЦЕНЫ", "SCENES"));
  p.scenes.forEach((s, i) => btn(a, i + 1 + "   " + s.name, () => choose(s)));
  btn(a, T("+ Сохранить сцену", "+ Save scene"), () => {
    let name = prompt(T("Название", "Name"), p.draft.name);
    if (!name) return;
    p.draft.name = name;
    let i = p.scenes.findIndex((s) => s.name === name);
    if (i < 0) p.scenes.push(clone(p.draft));
    else p.scenes[i] = clone(p.draft);
    change();
    build();
  });
  el("hr", a);
  btn(a,T("Рамка PNG ↓","PNG frame ↓"),()=>{let link=el("a");link.href="./frame.png";link.download="frame.png";link.click()});btn(nav, "CUT", () => take("Cut"));
  btn(nav, "AUTO", () => take(p.effect));
  btn(nav, "TAKE", () => take("Cut"), "take");
  for (let k of ["freeze", "black"])
    btn(
      nav,
      k.toUpperCase(),
      () => {
        p[k] = !p[k];
        change();
        build();
      },
      p[k] ? "on" : "",
    );
  let t = $("#tools nav");
  t.replaceChildren();
  [
    T("Композиция", "Composition"),
    T("Камера", "Camera"),
    T("Траектория", "Timeline"),
    T("Выход", "Output"),
  ].forEach((v, i) =>
    btn(
      t,
      v,
      () => {
        tab = i;
        build();
      },
      tab === i ? "on" : "",
    ),
  );
  editor();
}
async function copy(s) {
  await navigator.clipboard.writeText(local + s);
  error("✓ " + s);
}
function editor() {
  let a = $("#editor");
  a.replaceChildren();
  function field(name, obj, key, opts, fn = change) {
    let l = el("label", a, name),
      value = obj[key],
      i = el(Array.isArray(opts) ? "select" : "input", l);
    if (Array.isArray(opts)) {
      for (let v of opts) {
        let o = el("option", i, Array.isArray(v) ? v[1] : v);
        o.value = Array.isArray(v) ? v[0] : v;
      }
    } else if (typeof value === "boolean") {
      i.type = "checkbox";
      i.checked = value;
    } else if (typeof value === "number") {
      i.type = "number";
      i.step = "any";
      if (opts) {
        i.min = opts.min;
        i.max = opts.max;
      }
    }
    i.value = value;
    i.onchange = () => {
      if (!i.checkValidity() || (i.type === "number" && !i.value)) {
        i.value = value;
        return;
      }
      obj[key] = i.type === "checkbox" ? i.checked : typeof value === "number" ? Number(i.value) : i.value;
      fn();
    };
  }
  let cameras = p.cameras.map((c) => [c.id, c.name]),
    c = p.cameras.find((c) => c.id === cam) || p.cameras[0];
  let layers = p.draft.layers,
    l = layers[selected];
  if (tab === 0) {
    for (let n of [1, 2, 4, 5, 9]) btn(a, String(n), () => grid(n));
    btn(a, "PiP", () => {
      grid(2);
      if (p.draft.layers.length) {
        Object.assign(p.draft.layers[0], box(p.draft.layers[0].id));
        Object.assign(p.draft.layers[1], { x: 0.68, y: 0.65, w: 0.3, h: 0.32 });
        change();
        editor();
      }
    });
    btn(a, "1 + 4", () => {
      grid(5);
      p.draft.layers.forEach((l, i) =>
        Object.assign(l, i ? { x: 0.75, y: (i - 1) / 4, w: 0.25, h: 0.25 } : { x: 0, y: 0, w: 0.75, h: 1 }),
      );
      change();
      editor();
    });
    btn(a, T("Рамка PNG", "PNG frame"), () => upload((f) => png(f, true)), "on");
    btn(a, "+ PNG", () => upload((f) => png(f, false)));
    function add(l) {
      layers.push(l);
      selected = layers.length - 1;
      change();
      editor();
    }
    btn(a, T("+ Текст", "+ Text"), () => add({ ...box(0, 0.1, 0.7, 0.5, 0.1), text: "CineStudio" }));
    if (c) btn(a, T("+ Маска", "+ Mask"), () => add(box(c.id, 0.1, 0.1, 0.35, 0.35)));
    el("hr", a);
    if (!layers.length) return;
    field(
      T("Слой", "Layer"),
      { i: selected },
      "i",
      layers.map((l, i) => [i, i + 1 + "  " + (l.image ? "PNG" : (l.text ?? "CAM " + l.id))]),
    );
    a.lastChild.lastChild.onchange = (e) => {
      selected = +e.target.value;
      editor();
    };
    if (!l) return;
    if (l.text != null) field(T("Текст", "Text"), l, "text");
    else if (!l.image) {
      l.id ??= c?.id || 0;
      field("CAM", l, "id", cameras, () => {
        change();
        editor();
      });
      field("Zoom", l, "zoom", { min: 0.1, max: 10 });
      l.oval ??= false;
      field("◯", l, "oval");
    }
    for (let k of ["x", "y", "w", "h", "alpha"])
      field(k, l, k, k === "alpha" ? { min: 0, max: 1 } : { min: "wh".includes(k) ? 0.01 : -2, max: 2 });
    for (let d of [-1, 1])
      btn(a, d < 0 ? "↓" : "↑", () => {
        if (layers[selected + d]) {
          layers.splice(selected, 1);
          layers.splice((selected += d), 0, l);
          change();
          editor();
        }
      });
    btn(
      a,
      "×",
      () => {
        layers.splice(selected, 1);
        selected = 0;
        change();
        editor();
      },
      "red",
    );
    el("small", a, T("Тяните слой в Preview · Shift для размера", "Drag layer in Preview · Shift to resize"));
  } else if (tab === 3) {
    field(T("Звук игры", "Game audio"), p, "audioCamera", [
      [-1, T("Следовать за Program", "Follow Program")],
      [0, T("Вид игры", "Game view")],
      ...cameras,
    ]);
    field(T("Plasmo Voice от камеры", "Camera voice"), p, "audioVoice");
    el(
      "small",
      a,
      T(
        "В OBS добавьте захват звука Minecraft. В Plasmo включите Camera Sound Listener.",
        "Capture Minecraft application audio in OBS. Enable Camera Sound Listener in Plasmo.",
      ),
    );
    el("hr", a);
    for (let h of [720, 1080, 1440, 2160])
      btn(a, h + "p", () => {
        p.width = (h * 16) / 9;
        p.height = h;
        change();
        editor();
      });
    field("Width", p, "width", { min: 16, max: 3840 });
    field("Height", p, "height", { min: 16, max: 2160 });
    field("FPS", p, "fps", [24, 30, 60]);
    field("AUTO", p, "effect", ["Fade", "Slide", "Wipe", "Crossfade", "Cut"]);
    field("ms", p, "duration", { min: 1, max: 30000 });
  } else if (c) {
    field("CAM", { id: c.id }, "id", cameras);
    a.lastChild.lastChild.onchange = (e) => {
      cam = +e.target.value;
      editor();
    };
    field(T("Режим", "Mode"), c, "mode", ["fixed", "free", "follow", "aim", "orbit", "path"], () => {
      change();
      editor();
    });
    if (c.mode === "free") el("small", a, "WASD · Q/E · ← ↑ ↓ → · Shift");
    if (tab === 1) {
      field(T("Название", "Name"), c, "name", null, () => {
        change();
        build();
      });
      let ranges = {
        width: [16, 3840],
        height: [16, 2160],
        fps: [1, 60],
        fov: [5, 160],
        quality: [10, 100],
        pitch: [-90, 90],
      };
      let labels = ru
        ? {
            width: "Ширина",
            height: "Высота",
            quality: "Качество",
            radius: "Радиус",
            speed: "Скорость",
            entity: "ID сущности",
            hideClouds: "Без облаков",
            hideParticles: "Без частиц",
          }
        : {};
      for (let k of [
        "x",
        "y",
        "z",
        "yaw",
        "pitch",
        "roll",
        "fov",
        "radius",
        "speed",
        "width",
        "height",
        "fps",
        "quality",
        "entity",
        "hud",
        "hideClouds",
        "hideParticles",
      ])
        field(labels[k] || k, c, k, ranges[k] ? { min: ranges[k][0], max: ranges[k][1] } : null);
      btn(a, "⧉ OBS", () => copy("/camera/" + c.id));
      btn(
        a,
        T("Удалить", "Delete"),
        () => {
          if (confirm(c.name + "?")) {
            p.cameras = p.cameras.filter((o) => o !== c);
            change();
            build();
          }
        },
        "red",
      );
    } else {
      field("×", c, "speed");
      field("Loop", c, "loop");
      btn(a, T("+ Ключ", "+ Key"), () => {
        let { x, y, z, yaw, pitch, roll, fov } = c;
        c.keys.push({ t: (c.keys.at(-1)?.t ?? -2) + 2, x, y, z, yaw, pitch, roll, fov });
        change();
        editor();
      });
      btn(a, "▶", async () => {
        c.mode = "path";
        change();
        await save();
        error(T("Воспроизведение доступно в живом пульте","Playback requires the live studio"));
        editor();
      });
      c.keys.forEach((k, i) => {
        el("hr", a);
        for (let key of Object.keys(k)) field(key, k, key);
        btn(a, "×", () => {
          c.keys.splice(i, 1);
          change();
          editor();
        });
      });
    }
  }
}
layout();
refresh();

setInterval(() => {
  if (dirty && !saving) save();
}, 1500);
requestAnimationFrame(paint);

}