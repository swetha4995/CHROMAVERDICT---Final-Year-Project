// CHROMAVERDICT - live dashboard served by the ESP32 at http://192.168.4.1
// Self-contained (no internet needed): the phone is connected to the
// ESP32's own Wi-Fi hotspot.
#pragma once
#include <Arduino.h>

const char INDEX_HTML[] PROGMEM = R"rawliteral(<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>CHROMAVERDICT</title>
<style>
:root{--bg:#0f1419;--card:#1a2129;--line:#263040;--txt:#e6edf3;--mut:#8b98a5;--ok:#2ea043;--warn:#d29922;--bad:#f85149}
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--txt)}
header{padding:14px 16px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
h1{margin:0;font-size:18px;letter-spacing:.5px}
.mut{color:var(--mut);font-size:13px}
main{padding:16px;max-width:1000px;margin:auto;display:grid;gap:14px}
.status{padding:16px;border-radius:12px;color:#fff;background:var(--line)}
.status b{font-size:24px;display:block}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}
.card{background:var(--card);border-radius:12px;padding:14px;border-left:5px solid var(--line)}
.val{font-size:36px;font-weight:700}
.unit{color:var(--mut)}
.row{display:flex;justify-content:space-between;font-size:13px;margin-top:6px}
canvas{width:100%;height:70px;margin-top:8px;display:block}
h2{font-size:15px;margin:0 0 8px}
ul,ol{margin:0;padding-left:20px}li{margin:6px 0}
table{width:100%;border-collapse:collapse;font-size:13px}
td,th{padding:6px 4px;border-bottom:1px solid var(--line);text-align:left}
th{color:var(--mut);font-weight:500}
input,select,button{background:var(--bg);color:var(--txt);border:1px solid #344050;border-radius:6px;padding:7px 9px;font-size:14px}
button{cursor:pointer}
.ctl{margin-top:10px;display:flex;gap:6px;flex-wrap:wrap}
</style></head><body>
<header><h1>CHROMAVERDICT &middot; Test Environment</h1><span class="mut" id="meta">connecting&hellip;</span></header>
<main>
  <div class="status" id="status">Waiting for data&hellip;</div>
  <div class="grid" id="cards"></div>
  <div class="grid">
    <div class="card"><h2>Alerts</h2><ul id="alerts"></ul></div>
    <div class="card"><h2>Suggestions</h2><ol id="sug"></ol></div>
  </div>
  <div class="card"><h2>Limits</h2><table id="limits"></table>
    <div class="ctl">
      <select id="selS"><option value="light">Light</option><option value="temp">Temperature</option><option value="hum">Humidity</option></select>
      <select id="selF"><option value="min">min</option><option value="max">max</option><option value="band">caution band</option></select>
      <input id="inV" type="number" step="0.1" style="width:100px" placeholder="value">
      <button onclick="setLim()">Save</button><button onclick="resetLim()">Defaults</button>
    </div><div class="mut" id="msg" style="margin-top:6px"></div>
  </div>
</main>
<script>
const LC={"OK":"--ok","NEAR MIN":"--warn","NEAR MAX":"--warn","TOO LOW":"--bad","TOO HIGH":"--bad","NOT CONNECTED":"--bad"};
const SC={"READY":"--ok","CAUTION":"--warn","WAIT":"--warn","NOT READY":"--bad"};
const AR={RISING:"&uarr; rising",FALLING:"&darr; falling",STABLE:"&rarr; stable","-":""};
const $=id=>document.getElementById(id);
const css=v=>getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const esc=t=>String(t).replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));

function draw(cv,data,mn,mx,col){
  const r=window.devicePixelRatio||1,w=cv.clientWidth,h=cv.clientHeight;
  cv.width=w*r;cv.height=h*r;const g=cv.getContext("2d");g.scale(r,r);
  const vals=data.filter(v=>v!==null);if(!vals.length)return;
  let lo=Math.min(mn,...vals),hi=Math.max(mx,...vals);const p=(hi-lo)*0.1||1;lo-=p;hi+=p;
  const y=v=>h-(v-lo)/(hi-lo)*h,x=i=>i/Math.max(data.length-1,1)*w;
  g.strokeStyle="rgba(248,81,73,.55)";g.setLineDash([4,4]);g.lineWidth=1;
  [mn,mx].forEach(l=>{g.beginPath();g.moveTo(0,y(l));g.lineTo(w,y(l));g.stroke()});
  g.setLineDash([]);g.strokeStyle=col;g.lineWidth=2;g.beginPath();let on=false;
  data.forEach((v,i)=>{if(v===null){on=false;return}on?g.lineTo(x(i),y(v)):g.moveTo(x(i),y(v));on=true});g.stroke();
}

function render(d){
  const st=$("status");st.style.background=css(SC[d.status]||"--line");
  st.innerHTML=`<b>${d.status}</b>${esc(d.meaning)}`+(d.status==="WAIT"?`<br>Stable for ${d.stable_s} of ${d.stable_needed_s} s`:"");
  const cards=$("cards");
  if(!cards.children.length){
    cards.innerHTML=d.sensors.map((s,i)=>`<div class="card" id="c${i}"><b>${s.name}</b>
      <div><span class="val" id="v${i}"></span> <span class="unit">${s.unit}</span></div>
      <div class="row"><b id="l${i}"></b><span class="mut" id="t${i}"></span></div>
      <div class="row mut"><span>min <span id="mn${i}"></span></span><span>max <span id="mx${i}"></span></span></div>
      <canvas id="g${i}"></canvas></div>`).join("");
  }
  d.sensors.forEach((s,i)=>{
    const col=css(LC[s.level]||"--mut");
    $("c"+i).style.borderLeftColor=col;
    $("v"+i).textContent=s.value===null?"---":s.value.toFixed(1);
    $("l"+i).textContent=s.level;$("l"+i).style.color=col;
    $("t"+i).innerHTML=AR[s.trend]||"";
    $("mn"+i).textContent=s.min;$("mx"+i).textContent=s.max;
    draw($("g"+i),s.history,s.min,s.max,col);
  });
  $("alerts").innerHTML=d.alerts.length
    ?d.alerts.map(a=>`<li style="color:${css(a.type==="alert"?"--bad":"--warn")}"><b>${esc(a.title)}</b><br><span class="mut">${esc(a.detail)}</span></li>`).join("")
    :`<li style="color:${css("--ok")}">No alerts - all values within limits</li>`;
  $("sug").innerHTML=d.suggestions.length?d.suggestions.map(s=>`<li>${esc(s)}</li>`).join(""):"<li class='mut'>None</li>";
  $("limits").innerHTML="<tr><th></th><th>Min</th><th>Max</th><th>Caution band</th></tr>"
    +d.sensors.map(s=>`<tr><td>${s.name}</td><td>${s.min} ${s.unit}</td><td>${s.max} ${s.unit}</td><td>${s.band}</td></tr>`).join("");
}

async function tick(){
  try{const d=await (await fetch("/api/data",{cache:"no-store"})).json();render(d);
    const t=d.uptime_s;$("meta").textContent=`Reading #${d.sample} · running ${Math.floor(t/3600)}h ${Math.floor(t/60)%60}m ${t%60}s`;}
  catch(e){$("meta").textContent="Connection lost – retrying…";}
}
async function setLim(){
  const r=await fetch(`/api/set?sensor=${$("selS").value}&field=${$("selF").value}&value=${encodeURIComponent($("inV").value)}`);
  $("msg").textContent=await r.text();tick();
}
async function resetLim(){const r=await fetch("/api/reset");$("msg").textContent=await r.text();tick();}
setInterval(tick,2000);tick();
</script></body></html>)rawliteral";
