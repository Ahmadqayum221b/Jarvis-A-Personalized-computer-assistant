// Reproducible local setup. Only downloads from official vendor/release/model hosts.
import { mkdir, access, stat, rename, unlink, writeFile } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const exec=promisify(execFile),base=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const data=path.join(base,'data'),voice=path.join(data,'voice');
const exists=async p=>{try{await access(p);return true;}catch{return false;}};
async function download(url,file){
  console.log('Downloading '+path.basename(file));const r=await fetch(url);if(!r.ok)throw new Error('Download HTTP '+r.status);
  await pipeline(Readable.fromWeb(r.body),createWriteStream(file+'.partial'));
  const size=Number(r.headers.get('content-length'));if(size&&(await stat(file+'.partial')).size!==size)throw new Error('Incomplete download');
  await rename(file+'.partial',file);
}
if(process.platform!=='win32')throw new Error('This setup script currently targets Windows.');
await mkdir(data,{recursive:true});await mkdir(voice,{recursive:true});
const ollama=path.join(process.env.LOCALAPPDATA,'Programs','Ollama','ollama.exe');
if(!await exists(ollama)){
  const installer=path.join(data,'OllamaSetup.exe');await download('https://ollama.com/download/OllamaSetup.exe',installer);
  const script="$ErrorActionPreference='Stop'; $s=Get-AuthenticodeSignature -LiteralPath $env:JARVIS_INSTALLER; if($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notmatch '(^|, )O=Ollama Inc\\.(,|$)'){throw 'Invalid Ollama signature'}; $p=Start-Process -FilePath $env:JARVIS_INSTALLER -ArgumentList '/VERYSILENT /NORESTART /SUPPRESSMSGBOXES' -WindowStyle Hidden -PassThru; $p.WaitForExit(); if($p.ExitCode -ne 0){throw 'Ollama install failed'}";
  await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{env:{...process.env,JARVIS_INSTALLER:installer},timeout:1800000,windowsHide:true});
  await unlink(installer);
}
try{await fetch('http://127.0.0.1:11434/api/tags',{signal:AbortSignal.timeout(2000)});}catch{
  const service=spawn(ollama,['serve'],{env:{...process.env,OLLAMA_HOST:'127.0.0.1:11434',OLLAMA_NO_CLOUD:'1'},detached:true,stdio:'ignore',windowsHide:true});service.unref();
}
for(let attempt=0;attempt<30;attempt++){try{const r=await fetch('http://127.0.0.1:11434/api/tags');if(r.ok)break;}catch{}await new Promise(r=>setTimeout(r,1000));}
console.log('Downloading Qwen3 4B Instruct (about 2.5 GB)…');
const pull=await fetch('http://127.0.0.1:11434/api/pull',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:'qwen3:4b-instruct',stream:true})});
if(!pull.ok)throw new Error('Model pull HTTP '+pull.status);
let pending='',last=-1;
for await(const chunk of pull.body){pending+=new TextDecoder().decode(chunk);let end;while((end=pending.indexOf('\n'))>=0){const line=pending.slice(0,end);pending=pending.slice(end+1);if(!line.trim())continue;const e=JSON.parse(line);if(e.error)throw new Error(e.error);if(e.total&&Number.isFinite(e.completed)){const percent=Math.floor(e.completed/e.total*10)*10;if(percent!==last){console.log(percent+'%');last=percent;}}}}
const binary=path.join(voice,'bin','Release','whisper-cli.exe');
if(!await exists(binary)){
  const archive=path.join(voice,'whisper.zip');await download('https://github.com/ggml-org/whisper.cpp/releases/download/v1.7.6/whisper-bin-x64.zip',archive);
  await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command','Expand-Archive -LiteralPath $env:JARVIS_ZIP -DestinationPath $env:JARVIS_DEST -Force'],{env:{...process.env,JARVIS_ZIP:archive,JARVIS_DEST:path.join(voice,'bin')},timeout:120000,windowsHide:true});
}
const speechModel=path.join(voice,'ggml-base.en.bin');if(!await exists(speechModel))await download('https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin',speechModel);
const {createStore}=await import('../src/store.js');const store=createStore(path.join(data,'jarvis.db'));store.set('model','qwen3:4b-instruct');store.set('aiEnabled',true);store.set('timezone','Asia/Karachi');store.db.close();
await mkdir(path.join(data,'desktop'),{recursive:true});await writeFile(path.join(data,'desktop','node-path.txt'),process.execPath);
console.log('Local AI and voice are ready. Double-click Start-Jarvis.cmd.');
