"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { useI18n } from "@/components/providers/AppProvider";

const WIDTH = 72;


export function NumberPicker({value,onChange,min:MIN,max:MAX,label,unit,secondary}:{value:number;onChange:(value:number)=>void;min:number;max:number;label:string;unit:string;secondary?:string}) {
  const clamp = (n:number) => Math.max(MIN, Math.min(MAX, Math.round(n)));
  const {lang} = useI18n();
  const bn = lang === "bn";
  const reduced = useReducedMotion();
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{x:number;scroll:number;moved:boolean} | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const change = useRef(onChange);
  useLayoutEffect(()=>{change.current=onChange;},[onChange]);
  const [selection,setSelection] = useState(()=>({
    value, min:MIN, max:MAX, position:clamp(value), draft:String(clamp(value)),
  }));
  // Reset interaction state when the controlled value or bounds change, before
  // committing a render. DOM scrolling remains an effect of those same props.
  if(selection.value!==value || selection.min!==MIN || selection.max!==MAX) {
    setSelection({value,min:MIN,max:MAX,position:clamp(value),draft:String(clamp(value))});
  }
  const {position,draft} = selection;
  const setPosition = (position:number)=>setSelection(current=>({...current,position}));
  const setDraft = (draft:string)=>setSelection(current=>({...current,draft}));
  const [edge,setEdge] = useState(0);
  useEffect(()=>{const node=viewport.current;if(!node)return;const resize=()=>setEdge(Math.max(0,(node.clientWidth-WIDTH)/2));resize();const observer=new ResizeObserver(resize);observer.observe(node);return ()=>observer.disconnect();},[]);
  const [dragging,setDragging] = useState(false);
  const format = (n:number)=>n.toLocaleString(bn ? "bn-BD":"en-US");

  useEffect(()=>{
    const node=viewport.current;
    if(node && !drag.current && Math.abs(node.scrollLeft-(clamp(value)-MIN)*WIDTH)>2)
      node.scrollTo({left:(clamp(value)-MIN)*WIDTH,behavior:"instant"});
  },[value,edge,MIN,MAX]);
  useEffect(()=>()=>clearTimeout(timer.current),[]);

  function choose(age:number) {
    const next=clamp(age);
    clearTimeout(timer.current);
    setDraft(String(next));
    viewport.current?.scrollTo({left:(next-MIN)*WIDTH,behavior:reduced?"instant":"smooth"});
    // Commit on settling so the spring/scroll animation never saves intermediate ages.
    timer.current=setTimeout(()=>change.current(next),reduced?0:220);
  }
  function settle() {
    if(drag.current) return;
    const node=viewport.current;
    if(!node) return;
    const next=clamp(MIN+node.scrollLeft/WIDTH);
    node.scrollTo({left:(next-MIN)*WIDTH,behavior:reduced?"instant":"smooth"});
    change.current(next);
    setDraft(String(next));
  }
  function finish() {
    const state=drag.current;
    drag.current=null;setDragging(false);
    if(state?.moved) settle();
  }
  return <div className="rounded-3xl border border-forest/10 bg-white px-4 py-6 sm:px-8 text-center shadow-sm">
    <p className="text-xs uppercase tracking-[0.18em] font-semibold text-[#2C5E53]">{label}</p>
    <p className="mt-2 text-sm text-forest/55">{bn?"টেনে বা সোয়াইপ করে বেছে নিন":"Drag or swipe to choose"}</p>
    <div className="relative mt-6">
      <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-2 bottom-2 w-[72px] -translate-x-1/2 rounded-2xl bg-[#D8F0A5]/50 border border-[#A5D52E]/45" />
      <div ref={viewport} role="slider" tabIndex={0} aria-label={label} aria-valuemin={MIN} aria-valuemax={MAX}
        aria-valuenow={clamp(position)} aria-valuetext={format(clamp(position))+" "+unit}
        className="relative h-32 overflow-x-auto overflow-y-hidden no-scrollbar select-none rounded-2xl focus-visible:outline-2 focus-visible:outline-[#2C5E53] focus-visible:outline-offset-4"
        style={{touchAction:"pan-x",cursor:dragging?"grabbing":"grab",scrollSnapType:dragging?"none":"x mandatory",overscrollBehaviorX:"contain"}}
        onScroll={()=>{
          const node=viewport.current;if(!node)return;
          setPosition(MIN+node.scrollLeft/WIDTH);
          clearTimeout(timer.current);timer.current=setTimeout(settle,160);
        }}
        onKeyDown={e=>{
          const current=clamp(position);
          const next=e.key==="ArrowRight"||e.key==="ArrowUp"?current+1:e.key==="ArrowLeft"||e.key==="ArrowDown"?current-1:e.key==="Home"?MIN:e.key==="End"?MAX:null;
          if(next!==null){e.preventDefault();choose(next);}
        }}
        onPointerDown={e=>{
          if(e.pointerType!=="mouse" || e.button!==0)return;
          clearTimeout(timer.current);
          drag.current={x:e.clientX,scroll:e.currentTarget.scrollLeft,moved:false};
          e.currentTarget.setPointerCapture(e.pointerId);setDragging(true);
        }}
        onPointerMove={e=>{
          const state=drag.current;if(!state)return;
          const dx=e.clientX-state.x;
          if(Math.abs(dx)>3)state.moved=true;
          if(state.moved)e.currentTarget.scrollLeft=state.scroll-dx;
        }}
        onPointerUp={e=>{
          const state=drag.current;
          if(state && !state.moved) {
            const rect=e.currentTarget.getBoundingClientRect();
            const offset=e.clientX-(rect.left+rect.width/2);
            drag.current=null;setDragging(false);
            choose(MIN+(e.currentTarget.scrollLeft+offset)/WIDTH);
          }else finish();
          if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);
        }}
        onPointerCancel={finish} onLostPointerCapture={()=>{if(drag.current)finish();}}
      >
        <div aria-hidden="true" className="flex h-full items-center" style={{width:"max-content",paddingInline:edge}}>
          {Array.from({length:MAX-MIN+1},(_,i)=>{
            const age=MIN+i;const distance=Math.min(3,Math.abs(age-position));
            return <span key={age} className="shrink-0 flex h-full items-center justify-center font-heading font-extrabold tabular-nums text-[48px]"
              style={{width:WIDTH,scrollSnapAlign:"center",color:distance<.5?"#162623":"#6f857b",opacity:Math.max(.2,1-distance*.27),transform:`scale(${1-distance*.14})`,transition:reduced||dragging?"none":"color 180ms ease"}}
            >{format(age)}</span>;
          })}
        </div>
      </div>
      <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-12 bg-gradient-to-r from-white to-transparent rounded-l-2xl" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-white to-transparent rounded-r-2xl" />
    </div>
    <p className="mt-2 text-sm font-medium text-[#2C5E53]">{unit}{secondary && <span className="block mt-1 text-xs text-forest/45">{secondary}</span>}</p>
    <div className="mt-5 flex items-center justify-center gap-3">
      <button type="button" aria-label={(bn?"কমান":"Decrease")+" "+label} disabled={clamp(position)<=MIN} onClick={()=>choose(clamp(position)-1)} className="h-10 w-10 rounded-full border border-forest/15 text-xl disabled:opacity-30">−</button>
      <label className="text-xs text-forest/55">{bn?"অথবা লিখুন":"Or type"}
        <input type="number" min={MIN} max={MAX} step={1} value={draft} onChange={e=>setDraft(e.target.value)}
          onBlur={()=>{const n=Number(draft);choose(draft!==""&&Number.isFinite(n)?n:value);}}
          onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}
          className="ml-2 w-16 rounded-xl border border-forest/15 px-2 py-2 text-center text-base font-semibold text-forest" />
      </label>
      <button type="button" aria-label={(bn?"বাড়ান":"Increase")+" "+label} disabled={clamp(position)>=MAX} onClick={()=>choose(clamp(position)+1)} className="h-10 w-10 rounded-full border border-forest/15 text-xl disabled:opacity-30">+</button>
    </div>
    <p className="mt-3 text-xs text-forest/40">{format(MIN)}–{format(MAX)} {unit}</p>
  </div>;
}
