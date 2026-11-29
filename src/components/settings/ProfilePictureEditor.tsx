"use client";
import { useRef, useState } from "react";
import { useAppStore, syncAccountData } from "@/store/useAppStore";
import { useI18n } from "@/components/providers/AppProvider";

async function preparePicture(file: File): Promise<string> {
  if (!["image/jpeg","image/png","image/webp"].includes(file.type))
    throw new Error("Choose a JPG, PNG, or WebP image.");
  if (file.size > 5 * 1024 * 1024) throw new Error("Choose an image smaller than 5 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("This image could not be opened.");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Your browser could not prepare this image.");
    context.fillStyle = "#eef3f1";
    context.fillRect(0,0,256,256);
    const size = Math.min(image.naturalWidth,image.naturalHeight);
    context.drawImage(image,(image.naturalWidth-size)/2,(image.naturalHeight-size)/2,size,size,0,0,256,256);
    const result = canvas.toDataURL("image/jpeg",0.82);
    if (!result.startsWith("data:image/jpeg;base64,") || result.length > 150000)
      throw new Error("This image is too detailed. Please choose another photo.");
    return result;
  } finally { URL.revokeObjectURL(url); }
}

export function ProfilePictureEditor({name}:{name:string}) {
  const picture = useAppStore(s=>s.profilePicture);
  const {lang} = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [error,setError] = useState("");
  const bn = lang === "bn";
  async function change(file: File | null) {
    const owner = useAppStore.getState().user?.id;
    setBusy(true);setError("");setMessage("");
    try {
      const next = file ? await preparePicture(file) : null;
      if (!owner || useAppStore.getState().user?.id !== owner) return;
      useAppStore.getState().setProfilePicture(next);
      await syncAccountData();
      setMessage(bn ? "প্রোফাইল ছবি সংরক্ষিত হয়েছে।" : "Profile picture saved.");
    } catch(e) {
      setError(e instanceof Error ? e.message : "Could not update your picture. Please retry.");
    } finally { setBusy(false); }
  }
  return <div className="shrink-0 max-w-[240px]">
    <div className="w-20 h-20 overflow-hidden rounded-full bg-lime flex items-center justify-center font-bold text-forest text-xl border-2 border-white shadow-md">
      {picture ? <img src={picture} alt={bn ? "প্রোফাইল ছবি" : "Profile picture"} className="w-full h-full object-cover" /> : name.charAt(0).toUpperCase()}
    </div>
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={bn ? "প্রোফাইল ছবি আপলোড করুন" : "Upload profile picture"} disabled={busy}
      onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file) void change(file);}} />
    <div className="flex flex-wrap gap-2 mt-3">
      <button type="button" disabled={busy} onClick={()=>input.current?.click()} className="rounded-full bg-[#2C5E53] text-white px-3 py-1.5 text-xs disabled:opacity-50">
        {busy ? (bn ? "সংরক্ষণ হচ্ছে…" : "Saving…") : (bn ? "ছবি আপলোড" : picture ? "Change photo" : "Upload photo")}
      </button>
      {picture && <button type="button" disabled={busy} onClick={()=>void change(null)} className="rounded-full border border-forest/15 px-3 py-1.5 text-xs">{bn ? "মুছুন" : "Remove"}</button>}
    </div>
    <p className="mt-2 text-xs text-forest/60">{bn ? "JPG, PNG বা WebP • সর্বোচ্চ 5 MB। মাঝের অংশ বর্গাকারে কাটা হবে।" : "JPG, PNG or WebP · Up to 5 MB. Automatically cropped to the centre."}</p>
    {message && <p role="status" className="mt-2 text-xs text-[#2C5E53]">{message}</p>}
    {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
  </div>;
}
