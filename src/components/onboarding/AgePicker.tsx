"use client";
import { NumberPicker } from "./NumberPicker";
import { useI18n } from "@/components/providers/AppProvider";
export function AgePicker({value,onChange}:{value:number;onChange:(age:number)=>void}) {
 const {lang}=useI18n();
 return <NumberPicker value={value} onChange={onChange} min={13} max={100} label={lang==="bn"?"আপনার বয়স":"Your age"} unit={lang==="bn"?"বছর":"years old"} />;
}
