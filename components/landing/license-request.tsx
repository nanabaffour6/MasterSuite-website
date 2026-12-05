import { useState, type FormEvent } from 'react';

const fields = [
 ['fullName','Full Name'],['schoolName','School Name'],['schoolId','School ID'],
 ['email','Email Address'],['phone','Phone / WhatsApp Number'],
 ['location','School Location (town, region, country)'],['machineId','Machine ID']
] as const;
const style='w-full rounded-lg border border-[#A9BED4] bg-white p-3 text-[#062B55]';
export function LicenseRequest(){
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
 return <section id="request-license" className="scroll-mt-24 bg-[#EFF8FF] px-4 py-14">
 <div className="mx-auto max-w-3xl rounded-2xl border border-[#DCE8F3] bg-white p-6 sm:p-10">
 <h2 className="text-3xl font-black text-[#062B55]">Request License</h2>
 <p className="my-3 text-[#35516F]">MasterSuite is 100% FREE. No Subscription. No Monthly Fees. No Hidden Charges.</p>
 <p className="mb-5 text-[#35516F]">Complete the form below. Copy your Machine ID from the activation screen. Expected licence delivery: 0–1 hour after submission.</p>
 {!done&&<form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
 {fields.map(([name,label])=><label key={name} className="grid gap-1 text-sm font-semibold text-[#062B55]">{label}<input className={style} name={name} type={name==='email'?'email':name==='phone'?'tel':'text'} required maxLength={name==='email'?254:200}/></label>)}
 <label className="grid gap-1 text-sm font-semibold text-[#062B55]">Position in School<select name="position" className={style} required defaultValue=""><option value="" disabled>Select position</option>{['Proprietor','Headteacher','Administrator','Teacher','Other'].map(x=><option key={x}>{x}</option>)}</select></label>
 <label className="grid gap-1 text-sm font-semibold text-[#062B55]">Request Type<select name="requestType" className={style} required defaultValue=""><option value="" disabled>Select request type</option>{['New','Renewal','Transfer'].map(x=><option key={x}>{x}</option>)}</select></label>
 <label className="grid gap-1 text-sm font-semibold text-[#062B55] sm:col-span-2">Additional Information (optional)<textarea name="additional" maxLength={1000} className={style}/></label>
 <div hidden aria-hidden="true"><input name="website" tabIndex={-1} autoComplete="off"/></div>
 <label className="flex gap-2 text-sm text-[#062B55] sm:col-span-2"><input type="checkbox" name="confirmed" value="yes" required/>I confirm that the information provided is accurate and may be used to process my licence request.</label>
 <button disabled={busy} className="rounded-lg bg-[#062B55] p-3 font-bold text-white disabled:opacity-50 sm:col-span-2">{busy?'Submitting…':'Submit License Request'}</button>
 </form>}
 <p role="status" aria-live="polite" className="mt-4 text-[#062B55]">{status}</p>
 <p className="mt-4 text-sm text-[#35516F]">Need assistance? <a className="underline" href="mailto:support@mastersuiteapp.net">support@mastersuiteapp.net</a> · 020 949 2966</p>
 </div></section>;
}
