import { createHash } from 'node:crypto';
import { createClient } from 'redis';
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).json({message:'Method not allowed.'});}
 // Fail closed until durable storage and rate limiting are provisioned.
 if(process.env.LICENSE_REQUEST_ENABLED!=='true'||!process.env.REDIS_URL||!process.env.RESEND_API_KEY)return res.status(503).json({message:'Online requests are not yet available. Please contact MasterSuite Support.'});
 const d=req.body;
 if(!d||typeof d!=='object'||Array.isArray(d)||d.website||d.confirmed!=='yes')return res.status(400).json({message:'Invalid request.'});
 const labels={fullName:'Full Name',schoolName:'School Name',schoolId:'School ID',position:'Position in School',email:'Email Address',phone:'Phone / WhatsApp Number',location:'School Location',machineId:'Machine ID',requestType:'Request Type',additional:'Additional Information'};
 const clean={};
 for(const k of Object.keys(labels)){const v=d[k]??'';if(typeof v!=='string'||v.length>(k==='additional'?1000:k==='email'?254:200)||(v.trim().length<(k==='additional'?10:k==='email'?5:3)))return res.status(400).json({message:'Please complete all required fields.'});clean[k]=v.trim();}
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email)||!['New','Renewal','Transfer'].includes(clean.requestType)||!['Proprietor','Headteacher','Administrator','Teacher','Other'].includes(clean.position))return res.status(400).json({message:'Please check your email and selections.'});
 const phone=clean.phone.replace(/[\s().-]/g,'');
 if(!/^\+?\d{9,15}$/.test(phone)||/^(\d)\1+$/.test(phone.replace(/^\+/,'')))return res.status(400).json({message:'Enter a valid phone or WhatsApp number.'});
 for(const k of ['fullName','schoolName','location'])if(!/\p{L}/u.test(clean[k])||/^(test|fake|unknown|none|n\/a|asdf|qwerty|xxx|abc)$/i.test(clean[k]))return res.status(400).json({message:'Please enter genuine name, school and location details.'});
 if(/^(test|fake|unknown|none|n\/a|asdf|qwerty|xxx|abc|0+)$/i.test(clean.schoolId)||/^(test|fake|unknown|none|n\/a|asdf|qwerty|xxx|abc|0+)$/i.test(clean.machineId)||/@(?:example\.(?:com|net|org)|mailinator\.com|guerrillamail\.com|tempmail\.com)$/i.test(clean.email))return res.status(400).json({message:'Please use genuine school, machine and email details.'});
 clean.email=clean.email.toLowerCase();clean.phone=phone;
 const hash=s=>createHash('sha256').update(s).digest('hex');
 const reference='MS-'+hash(JSON.stringify(clean)).slice(0,20).toUpperCase();
 const key='license:'+reference;
 const client=createClient({url:process.env.REDIS_URL,socket:{connectTimeout:5000,reconnectStrategy:false}});
 client.on('error',()=>{});
 async function redis(...command){return client.sendCommand(command.map(String));}
 async function mail(to,subject,text,kind){const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':reference+'/'+kind},body:JSON.stringify({from:'MasterSuite Support <support@mastersuiteapp.net>',to:[to],reply_to:'support@mastersuiteapp.net',subject,text})});if(!r.ok)throw Error('Email unavailable');}
 try{
 await client.connect();
 const existing=await redis('GET',key);
 if(existing){return res.status(200).json({reference,message:'This request has already been recorded. Contact support if you have not received confirmation.'});}
 const ip=String(req.headers['x-vercel-forwarded-for']||req.socket?.remoteAddress||'unknown');
 const rate=await redis('EVAL',"local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],3600) end; return n",1,'license:rate:'+hash(ip));
 if(rate>5)return res.status(429).json({message:'Too many requests. Please try again later.'});
 const limits=[['email',clean.email,3],['phone',clean.phone,3],['machine',clean.machineId.toUpperCase().replace(/\s/g,''),3]];
 for(const [kind,value,max] of limits){const n=await redis('EVAL',"local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],86400) end; return n",1,'license:rate:'+kind+':'+hash(value));if(n>max)return res.status(429).json({message:'Daily request limit reached. Please contact support.'});}
 const record={reference,submittedAt:new Date().toISOString(),status:'Awaiting processing',details:clean};
 const stored=await redis('SET',key,JSON.stringify(record),'NX','EX',2592000);
 if(!stored)return res.status(200).json({reference,message:'Request already recorded.'});
 let admin=false,applicant=false;
 try{await mail('bafcreativegh@gmail.com','New MasterSuite licence request '+reference,'Reference: '+reference+'\nSubmitted: '+record.submittedAt+'\nStatus: Awaiting processing\n'+Object.entries(labels).map(([k,l])=>l+': '+clean[k]).join('\n')+'\nAccuracy confirmed: Yes','admin');admin=true;}catch{}
 if(admin){try{await mail(clean.email,'MasterSuite licence request received — '+reference,'Dear '+clean.fullName+',\n\nThank you for choosing MasterSuite.\nYour licence request for '+clean.schoolName+' has been successfully received and is awaiting processing.\n\nRequest Reference: '+reference+'\nExpected Licence Delivery Time: 0–1 hour\n\nYour activation licence will be sent to your registered email address once processed.\n\nMasterSuite remains 100% FREE.\nNo Subscription. No Monthly Fees. No Hidden Charges.\n\nFor enquiries contact 020 949 2966.\n\nKind regards,\nMasterSuite Support Team\nBAF Creative\nPhone/WhatsApp: 020 949 2966\nwww.mastersuiteapp.net','applicant');applicant=true;}catch{}}
 try{await redis('SET',key,JSON.stringify({...record,adminNotified:admin,applicantNotified:applicant}),'XX','KEEPTTL');}catch{}
 return res.status(200).json({reference,message:admin&&applicant?'Confirmation email sent. Expected delivery: 0–1 hour.':'Your request is saved, but email delivery is incomplete. Please contact 020 949 2966 with your reference.'});
 }catch{return res.status(503).json({message:'Unable to confirm submission. Please contact support or retry.'});}finally{if(client.isOpen)client.destroy();}
}
