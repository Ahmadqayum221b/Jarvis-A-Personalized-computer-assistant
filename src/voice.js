import path from 'node:path';
import { access, mkdir, writeFile, readFile, unlink, readdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
const exec = promisify(execFile);
export async function voiceStatus(base) {
  try {
    const binary = await findWhisper(path.join(base,'data','voice','bin'));
    await access(path.join(base,'data','voice','ggml-base.en.bin'));
    return {ready:true,engine:'Whisper.cpp base.en',local:true,binary};
  } catch {return {ready:false,engine:'Whisper.cpp base.en',local:true,error:'Offline speech model is not installed yet.'};}
}
async function findWhisper(dir) {
  for (const entry of await readdir(dir,{withFileTypes:true})) {
    if(entry.isFile()&&entry.name==='whisper-cli.exe')return path.join(dir,entry.name);
    if(entry.isDirectory()){try{return await findWhisper(path.join(dir,entry.name));}catch{}}
  }
  throw new Error('Whisper executable is missing.');
}
export function validateWav(buffer) {
  if(buffer.length<44||buffer.length>2000000||buffer.toString('ascii',0,4)!=='RIFF'||buffer.toString('ascii',8,12)!=='WAVE'||buffer.toString('ascii',12,16)!=='fmt '||buffer.readUInt32LE(16)!==16||buffer.readUInt16LE(20)!==1||buffer.readUInt16LE(22)!==1||buffer.readUInt32LE(24)!==16000||buffer.readUInt16LE(34)!==16||buffer.toString('ascii',36,40)!=='data'||buffer.readUInt32LE(40)!==buffer.length-44) throw new Error('Expected mono 16-bit PCM WAV at 16 kHz, up to 60 seconds.');
}
export async function transcribe(base, encoded) {
  if(typeof encoded!=='string'||encoded.length>2700000||!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded))throw new Error('Invalid voice recording.');
  const buffer=Buffer.from(encoded,'base64');validateWav(buffer);
  const status=await voiceStatus(base);if(!status.ready)throw new Error(status.error);
  const dir=path.join(base,'data','voice','recordings');await mkdir(dir,{recursive:true});
  const file=path.join(dir,randomUUID()+'.wav');const output=file+'.out';
  try {
    await writeFile(file,buffer);
    await exec(status.binary,['-m',path.join(base,'data','voice','ggml-base.en.bin'),'-f',file,'-l','en','-nt','-otxt','-of',output,'-t','4','-ng'],{timeout:90000,maxBuffer:1000000,windowsHide:true});
    const text=(await readFile(output+'.txt','utf8')).trim().replace(/\[(?:BLANK_AUDIO|SILENCE)\]/g,'').trim();
    if(!text)throw new Error('I did not hear speech. Please try again closer to your microphone.');
    return {text,engine:'Whisper.cpp',local:true};
  } finally {await Promise.all([unlink(file).catch(()=>{}),unlink(output+'.txt').catch(()=>{})]);}
}
export async function synthesize(text) {
  if(process.platform!=='win32')throw new Error('Offline speech output currently requires Windows.');
  if(typeof text!=='string'||!text.trim()||text.length>3000)throw new Error('Speech text must be 1–3,000 characters.');
  const script=`$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; $m=New-Object System.IO.MemoryStream; try {$s.SetOutputToWaveStream($m); $s.Speak($env:JARVIS_SPEECH_TEXT); $s.SetOutputToNull(); [Convert]::ToBase64String($m.ToArray())} finally {$s.Dispose(); $m.Dispose()}`;
  const {stdout}=await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{env:{...process.env,JARVIS_SPEECH_TEXT:text},timeout:60000,maxBuffer:16000000,windowsHide:true});
  return Buffer.from(stdout.trim(),'base64');
}
