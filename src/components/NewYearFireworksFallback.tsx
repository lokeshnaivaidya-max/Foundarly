import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { NewYearFireworks3DHandle } from '@/components/NewYearFireworks3D';

/** Small, projected-particle fallback while WebGL loads or is unavailable. */
type Props = { mode: 'celebration' | 'ambient'; light?: boolean };
type Particle = { x:number; y:number; z:number; vx:number; vy:number; vz:number; life:number; max:number; hue:number };
const COLORS = [204, 356, 198, 160, 210, 185];

export default forwardRef<NewYearFireworks3DHandle, Props>(function NewYearFireworksFallback({ mode, light = false }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const burstRef = useRef<(x:number,y:number,scale?:number)=>void>(()=>{});
  useImperativeHandle(ref, () => ({
    burstAtScreenPoint: (x,y,scale) => burstRef.current(x,y,scale),
    launchAtScreenPoint: (x,y,opts) => burstRef.current(x,y,opts?.scale),
    triggerFinaleSalvo: () => {
      burstRef.current(window.innerWidth*.22,window.innerHeight*.30,1.2);
      burstRef.current(window.innerWidth*.78,window.innerHeight*.32,1.2);
    }
  }), []);
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let w = 1, h = 1, frame = 0, last = performance.now(), lastPaint = 0, start = last, wave = 0;
    let particles: Particle[] = [];
    const intro = mode === 'celebration';
    const resize = () => {
      w = window.innerWidth; h = window.innerHeight;
      const ratio = Math.min(window.devicePixelRatio || 1,1.35);
      canvas.width = Math.round(w*ratio); canvas.height = Math.round(h*ratio);
      ctx.setTransform(ratio,0,0,ratio,0,0);
    };
    resize();
    window.addEventListener('resize',resize);
    const burst = (x:number,y:number,scale=1) => {
      const hue = COLORS[wave++ % COLORS.length];
      const count = intro ? (w<600 ? 50 : 72) : 38;
      const speed = Math.min(w,h)*.22*scale;
      if (particles.length > (intro ? 650 : 300)) particles = particles.slice(-(intro ? 450 : 200));
      for(let i=0;i<count;i++){
        const angle = i*2.39996323, z = 1-2*(i+.5)/count, radius = Math.sqrt(1-z*z);
        const v = speed*(.65+Math.random()*.35);
        const life = 1.05+Math.random()*.75;
        particles.push({x,y,z:0,vx:Math.cos(angle)*radius*v,vy:Math.sin(angle)*radius*v,vz:z*.9,life,max:life,hue:i%4===0 ? -1 : hue});
      }
    };
    burstRef.current=burst;
    const cues = intro ? [
      [.02,.15,.27],[.14,.83,.22],[.35,.51,.13],[.68,.10,.65],[.92,.92,.56],
      [1.25,.28,.19],[1.55,.73,.18],[1.84,.08,.42],[2.12,.92,.39],[2.55,.24,.72],
      [2.78,.76,.69],[3.1,.40,.12],[3.4,.62,.15],[3.75,.13,.27],[3.9,.87,.25]
    ] : [];
    let cue=0, ambientNext=0;
    const project = (p:Particle) => {
      const depth=1/(1+p.z*.22);
      return {x:w/2+(p.x-w/2)*depth,y:h/2+(p.y-h/2)*depth,depth};
    };
    const tick=(now:number)=>{
      frame=requestAnimationFrame(tick);
      if(now-lastPaint < (intro ? 30 : 40)) return;
      const dt=Math.min(.065,(now-last)/1000);
      last=now;lastPaint=now;
      if(document.hidden) return;
      const elapsed=(now-start)/1000;
      while(cue<cues.length && elapsed>=cues[cue][0]){
        const [,x,y]=cues[cue++]; burst(w*x,h*y,.95);
      }
      if(!intro && elapsed>=ambientNext){
        const x=wave % 2 === 0 ? .13 : .87;
        burst(w*x,h*(.15+Math.random()*.55),.8);
        ambientNext=elapsed+2.4+Math.random()*1.3;
      }
      ctx.clearRect(0,0,w,h);
      ctx.globalCompositeOperation=light?'source-over':'lighter';
      ctx.lineCap='round';
      for(const p of particles){
        const prev=project(p);
        p.life-=dt; p.vx*=Math.pow(.982,dt*60); p.vy=p.vy*Math.pow(.982,dt*60)+65*dt;
        p.x+=p.vx*dt; p.y+=p.vy*dt; p.z+=p.vz*dt;
        const pos=project(p);
        if(p.life<=0) continue;
        const a=Math.pow(p.life/p.max,1.45)*(light ? .65 : .92);
        ctx.strokeStyle='hsla('+p.hue+', '+(p.hue===-1?0:86)+'%, '+(light?39:78)+'%, '+a+')';
        ctx.lineWidth=Math.max(.7,1.4*pos.depth);
        ctx.beginPath();ctx.moveTo(prev.x,prev.y);ctx.lineTo(pos.x,pos.y);ctx.stroke();
        ctx.fillStyle='hsla('+p.hue+', '+(p.hue===-1?0:82)+'%, '+(light?37:93)+'%, '+a+')';
        ctx.beginPath();ctx.arc(pos.x,pos.y,Math.max(.55,pos.depth),0,Math.PI*2);ctx.fill();
      }
      particles=particles.filter(p=>p.life>0);
    };
    frame=requestAnimationFrame(tick);
    return ()=>{cancelAnimationFrame(frame);window.removeEventListener('resize',resize);burstRef.current=()=>{};};
  },[mode,light]);
  return <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />;
});

