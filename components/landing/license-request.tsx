import { useState, useRef, useEffect, type FormEvent } from 'react';

const fields = [
 ['fullName','Full Name'],['schoolName','School Name'],['schoolId','School ID'],
 ['email','Email Address'],['phone','Phone / WhatsApp Number'],
 ['location','School Location (town, region, country)'],['machineId','Machine ID']
] as const;
const style='w-full rounded-lg border border-[#A9BED4] bg-white p-3 text-[#062B55]';
export function LicenseButton({className='',onOpen}:{className?:string;onOpen?:()=>void}){return <button type="button" onClick={()=>{onOpen?.();window.dispatchEvent(new Event('mastersuite:license'));}} className={'inline-flex items-center justify-center rounded-lg bg-[#087DE2] px-4 py-3 text-sm font-bold text-white shadow-md hover:bg-[#062B55] focus-visible:ring-2 focus-visible:ring-[#1688E8] '+className}>Request License</button>;}
export function LicenseRequest(){
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const open=()=>{if(dialog.current&&!dialog.current.open&&!busy){setRequestType('');setDone(false);setStatus('');dialog.current.showModal();}};window.addEventListener('mastersuite:license',open);return()=>window.removeEventListener('mastersuite:license',open);},[busy]);

 const [requestType,setRequestType]=useState('');
 const [status,setStatus]=useState('');
 const [busy,setBusy]=useState(false);
 const [done,setDone]=useState(false);
 async function submit(e:FormEvent<HTMLFormElement>){
 e.preventDefault(); if(busy||done)return;
 const data=Object.fromEntries(new FormData(e.currentTarget));
 setBusy(true);setStatus('');
 try{
 const response=await fetch('/api/license-request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
 const result=await response.json();
 if(!response.ok)throw new Error(result.message||'Unable to submit.');
 setDone(true);setStatus('Request received. Reference: '+result.reference+'. '+result.message);
 }catch(err){setStatus(err instanceof Error?err.message:'Unable to submit. Please contact support.');}finally{setBusy(false);}
 }
 return <dialog onCancel={e=>{if(busy)e.preventDefault();}} ref={dialog} aria-labelledby="license-title" className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto rounded-2xl border border-[#DCE8F3] bg-white p-5 shadow-2xl backdrop:bg-[#062B55]/60 sm:p-8">
 <div className="flex items-center justify-between gap-3"><h2 id="license-title" className="text-2xl font-black text-[#062B55]">Request License</h2><button type="button" aria-label="Close licence request" disabled={busy} onClick={()=>dialog.current?.close()} className="rounded-lg px-3 py-2 text-2xl text-[#062B55] hover:bg-[#EFF8FF]">×</button></div>
 <p className="my-3 text-[#35516F]">MasterSuite is 100% FREE. No Subscription. No Monthly Fees. No Hidden Charges.</p>
 {requestType&&<p className="mb-5 text-[#35516F]">Complete the form below. Copy your Machine ID from the activation screen. Expected licence delivery: 0–1 hour after submission.</p>}
 {!done&&!requestType&&<div className="grid gap-3"><p className="font-semibold text-[#062B55]">Step 1 of 2 — Select your request type</p>{[['New','New License','For schools activating MasterSuite for the first time.'],['Renewal','License Renewal','For existing users whose licence has expired or is approaching expiry.'],['Transfer','License Transfer','For existing users moving MasterSuite to another computer.']].map(([value,title,description])=><button key={value} type="button" onClick={()=>setRequestType(value)} className="rounded-xl border border-[#A9BED4] p-4 text-left hover:border-[#087DE2] hover:bg-[#EFF8FF]"><span className="block font-bold text-[#087DE2]">{title}</span><span className="text-sm text-[#35516F]">{description}</span></button>)}</div>}
 {!done&&requestType&&<form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
 <div className="flex items-center justify-between gap-2 sm:col-span-2"><strong className="text-[#062B55]">Step 2 of 2 — {requestType} License</strong><button type="button" disabled={busy} onClick={()=>setRequestType('')} className="text-sm font-bold text-[#087DE2]">Change type</button></div><input type="hidden" name="requestType" value={requestType}/>
 {fields.map(([name,label])=><label key={name} className="grid gap-1 text-sm font-semibold text-[#062B55]">{label}<input className={style} name={name} type={name==='email'?'email':name==='phone'?'tel':'text'} required minLength={name==='email'?5:3} maxLength={name==='email'?254:200}/></label>)}
 <label className="grid gap-1 text-sm font-semibold text-[#062B55]">Position in School<select name="position" className={style} required defaultValue=""><option value="" disabled>Select position</option>{['Proprietor','Headteacher','Administrator','Teacher','Other'].map(x=><option key={x}>{x}</option>)}</select></label>
 <label className="grid gap-1 text-sm font-semibold text-[#062B55] sm:col-span-2">Additional Information (reason for request)<textarea required minLength={10} name="additional" maxLength={1000} className={style}/></label>
 <div hidden aria-hidden="true"><input name="website" tabIndex={-1} autoComplete="off"/></div>
 <label className="flex gap-2 text-sm text-[#062B55] sm:col-span-2"><input type="checkbox" name="confirmed" value="yes" required/>I confirm that the information provided is accurate and may be used to process my licence request.</label>
 <button disabled={busy} className="rounded-lg bg-[#062B55] p-3 font-bold text-white disabled:opacity-50 sm:col-span-2">{busy?'Submitting…':'Submit License Request'}</button>
 </form>}
 <p role="status" aria-live="polite" className="mt-4 text-[#062B55]">{status}</p>
 <p className="mt-4 text-sm text-[#35516F]">Need assistance? <a className="underline" href="mailto:support@mastersuiteapp.net">support@mastersuiteapp.net</a> · 020 949 2966</p>
 </dialog>;
}
