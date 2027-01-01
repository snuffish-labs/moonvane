(async(p,M)=>{
const O="/mnt/project-files/own-server/phone/";
await p.goto("https://north.example.ts.net/");await p.getByText("Add order export").waitFor();await p.waitForTimeout(800);await p.evaluate("document.fonts.ready");
// A copy that React no longer changes, so that each direction starts from the real page.
await p.evaluate(()=>{const r=document.getElementById("root");const c=r.cloneNode(true);r.replaceWith(c);window.now=c.innerHTML;});
await p.screenshot({path:O+"today.png"});
const HELP=()=>{
 const r=document.getElementById("root");r.innerHTML=window.now;const q=s=>r.querySelector(s);
 window.q=q;window.ring=`<svg class="kd-ring" data-state="waiting" width="14" height="14" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7"/></svg>`;
 window.html=s=>{const t=document.createElement("template");t.innerHTML=s.trim();return t.content};
 window.row=(mark,name,line,at,o="")=>`<li><button type="button" class="kp-row">${mark}<span class="kp-text"><span class="kp-name">${name}</span><span class="kp-line" style="${o}">${line}</span></span><span class="kp-at">${at}</span></button></li>`;
 window.page=(name,body,foot)=>{q(".kp").innerHTML=`<div class="kp-body"><header class="kp-top"><button type="button" class="kp-link">‹ Needs you</button><span class="kp-who">${window.ring}${name}</span></header>${body}</div>${foot?`<footer class="kp-foot">${foot}</footer>`:""}`};
 window.btn=(t,v)=>`<button type="button" class="kd-button" data-variant="${v}">${t}</button>`;
};
const D={
 A1(){q(".kp-rows").prepend(html(row(ring,"north","The disk is nearly full","2 min")))},
 A2(){page("north",`<h1>The disk is nearly full</h1><p class="kp-note">north · 2 GB free of 80 · since 08:52</p><p>Sessions stop when there is no room left to write. 41 GB is in the worktrees of sessions that have ended.</p><p>Delete what you don't need in MoonVane, under Settings › Your server. This goes away by itself once there is room.</p>`,btn("Put it away","secondary"))},
 B1(){q(".kp-note").after(html(`<p class="kp-lost" style="background:var(--waiting-surface)"><b style="color:var(--waiting)">The disk on north is nearly full.</b> 2 GB free of 80. Sessions stop when there is no room left to write.</p>`))},
 B2(){q(".kp-note").textContent="north · started again at 03:12 · heard from just now";q(".kp-note").after(html(`<p class="kp-lost" style="background:var(--waiting-surface)"><b style="color:var(--waiting)">Claude is signed out on north since 03:12.</b> Your sessions wait. Sign in from MoonVane, under Settings › Your server.</p>`))},
 C1(){q(".kp-body").append(html(`<h2>Server</h2><ul class="kp-rows">${row(ring,"north","Disk nearly full · running for 6 days","2 min")}</ul>`))},
 C2(){const r=(n,v,w)=>`<li><div class="kp-row" style="justify-content:space-between;align-items:center"><span class="kp-name" style="margin:0">${n}</span><span class="kp-line" style="margin:0;${w?"color:var(--waiting);font-weight:600":""}">${v}</span></div></li>`;
  page("north",`<h1>Running for 6 days</h1><p class="kp-note">It started again by itself on Monday at 03:12</p><ul class="kp-rows">${r("Disk","2 GB free of 80",1)}${r("Memory","3.1 of 8 GB")}${r("Claude plan","41% of 5 hours")}${r("Accounts","signed in")}${r("Version","0.42 ready")}</ul><p class="kp-note">Sessions stop when there is no room left to write. 41 GB is in the worktrees of sessions that have ended.</p>`,btn("Pause all","secondary"))},
};
for(const [n,f] of Object.entries(D)){await p.evaluate(`(${HELP})();(${f.toString().replace(/^\w+\(/,"function(")})()`);await p.screenshot({path:O+n+".png"});}
})
