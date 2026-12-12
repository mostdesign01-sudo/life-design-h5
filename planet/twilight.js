import * as THREE from "three";

// A quiet, reversible visit to the bench. The controls are deliberately
// separate from the score inputs and never own a reference to the diary.
export function createTwilight({ world, sound, reduceMotion, onEnter, onLeave, takePicture, toggle }) {
  const dialog = document.getElementById("twilight");
  const dial = document.getElementById("skyTime");
  const sky = document.getElementById("touchSky");
  const download = document.getElementById("skyDownload");
  const preview = document.getElementById("skyPreview");
  const mute = document.getElementById("skySound");
  const helper = document.getElementById("skyHelp");
  const meteor = new THREE.Vector3(.8,.8,-1);
  let elapsed = 0;
  let touch;
  let shotTime = -5;
  let position = .22;
  let nextStar = Infinity;
  function change(n) {
    position = THREE.MathUtils.clamp(n,0,1);
    dial.value = Math.round(position*100);
    dial.style.setProperty("--amount", dial.value + "%");
    dial.setAttribute("aria-valuetext", position < .36 ? "金色黄昏" : position < .67 ? "日落" : "星夜");
    world.setDusk(position, meteor);
  }
  function wish(x=.88,y=.855) {
    shotTime = elapsed;
    meteor.set(THREE.MathUtils.clamp(x,.48,.95),THREE.MathUtils.clamp(y,.71,.94),0);
    nextStar = elapsed + 12;
    sound.reply("bench");
  }
  function show() {
    if (dialog.open) return;
    elapsed = 0;
    nextStar = Infinity;
    shotTime = -5;
    meteor.z = -1;
    helper.textContent = "左右滑动调天色，轻点天空唤来流星";
    mute.setAttribute("aria-pressed",String(!sound.muted));
    mute.textContent = sound.muted ? "声音 关" : "声音 开";
    dialog.showModal();
    document.body.classList.add("at-dusk");
    sound.start();
    change(.22);
    onEnter();
  }
  function dismissPicture() {
    preview.hidden = true;
    preview.querySelector("img").removeAttribute("src");
    download.removeAttribute("href");
    document.getElementById("saveSky").focus({preventScroll:true});
  }
  function leave() {
    if (!preview.hidden) { dismissPicture(); return; }
    meteor.z = -1;
    touch = null;
    world.setDusk(-1, meteor);
    document.body.classList.remove("at-dusk");
    dialog.close();
    onLeave();
  }
  document.getElementById("sunsetBtn").addEventListener("click",show);
  document.getElementById("leaveSky").addEventListener("click",leave);
  mute.addEventListener("click",()=>{
    toggle();
    mute.setAttribute("aria-pressed",String(!sound.muted));
    mute.textContent = sound.muted ? "声音 关" : "声音 开";
  });
  dialog.addEventListener("cancel", e => {e.preventDefault();leave();});
  dialog.addEventListener("keydown",e=>e.stopPropagation());
  document.getElementById("saveSky").addEventListener("click",()=>{
    try {
      const url = takePicture();
      preview.querySelector("img").src = url;
      download.href = url;
      preview.hidden = false;
      document.getElementById("closePicture").focus({preventScroll:true});
    } catch (error) {
      helper.textContent = "这台设备暂时无法导出壁纸，请稍后再试。";
    }
  });
  document.getElementById("closePicture").addEventListener("click",dismissPicture);
  dial.addEventListener("input",()=>change(Number(dial.value)/100));
  sky.addEventListener("pointerdown", e => {
    if (!e.isPrimary || e.button!==0) return;
    touch = { x:e.clientX, y:e.clientY, at:position, id:e.pointerId };
    sky.setPointerCapture(e.pointerId);
  });
  sky.addEventListener("pointermove",e=>{
    if(touch?.id===e.pointerId && Math.abs(e.clientX-touch.x)>4) {
      change(touch.at+(e.clientX-touch.x)/Math.min(520,innerWidth*.64));
    }
  });
  sky.addEventListener("pointercancel",()=>{touch=null;});
  sky.addEventListener("pointerup",e=>{
    if (touch?.id!==e.pointerId) return;
    if (Math.hypot(e.clientX-touch.x,e.clientY-touch.y)<8) {
      wish(e.clientX/innerWidth+.09,1-e.clientY/innerHeight+.04);
    }
    touch=null;
  });
  sky.addEventListener("click",e=>{if(e.detail===0)wish();});
  return {
    show,
    get active(){return dialog.open;},
    get time(){return elapsed;},
    get position(){return position;},
    advance(dt) {
      if (!dialog.open || document.hidden || !preview.hidden) return;
      elapsed += Math.min(.2,dt);
      if (position < .67) nextStar = Infinity;
      if (!reduceMotion.matches && position>.74 && !Number.isFinite(nextStar)) nextStar=elapsed+3.5;
      if (!reduceMotion.matches && position>.74 && elapsed>nextStar) wish();
      const t = (elapsed-shotTime)/1.43;
      // Reduced motion keeps a single point of light in place.
      meteor.z = t >= 0 && t < 1 ? reduceMotion.matches ? .18 : t : -1;
      world.setDusk(position,meteor);
    }
  };
}
