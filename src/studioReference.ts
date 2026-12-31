// Prepare audio locally. Browser decoders support WAV and available compressed codecs.
// Both sample rates are derived from the very same span of speech.
export function encodePcm(samples: Float32Array, rate: number, wav: boolean) {
  const header=wav?44:0;
  const bytes=new Uint8Array(header+samples.length*2);
  const view=new DataView(bytes.buffer);
  if(wav){
    const mark=(offset:number,s:string)=>Array.from(s).forEach((c,i)=>view.setUint8(offset+i,c.charCodeAt(0)));
    mark(0,"RIFF"); view.setUint32(4,bytes.length-8,true);mark(8,"WAVEfmt ");
    view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
    view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);
    view.setUint16(32,2,true);view.setUint16(34,16,true);mark(36,"data");
    view.setUint32(40,bytes.length-44,true);
  }
  for(let i=0;i<samples.length;i++)
    view.setInt16(header+i*2, Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),true);
  return bytes;
}

export function as64(bytes: Uint8Array) {
  let data="";
  for(let i=0;i<bytes.length;i+=16384) data+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(data);
}

export function cleanReference(input:Float32Array) {
  const rate=24000, frame=480;
  let first=-1,last=0,peak=0,loud=0,clipped=0;
  if(input.length<rate*5 || input.length>rate*30) throw Error("length");
  for(let i=0;i+frame<=input.length;i+=frame){
    let energy=0;
    for(let j=i;j<i+frame;j++){
      const x=Math.abs(input[j]);
      peak=Math.max(peak,x);
      if(x>.998)clipped++;
      energy+=x*x;
    }
    if(energy/frame>.000025){
      if(first<0)first=i;
      last=i+frame;loud++;
    }
  }
  if(loud<100 || clipped>input.length*.01 || !Number.isFinite(peak))throw Error("audio");
  const start=Math.min(Math.max(0,first-2400),input.length-5*rate);
  const end=Math.min(input.length,start+rate*10,Math.max(last+2400,start+rate*5));
  const out=input.slice(start,end);
  const gain=Math.min(5,.9/peak);
  for(let i=0;i<out.length;i++)out[i]*=gain;
  return out;
}

export async function prepareReference(file:Blob) {
  if (!file.size || file.size>10*1024*1024) throw Error("length");
  const decoder=new OfflineAudioContext(1,1,24000);
  const audio=await decoder.decodeAudioData(await file.arrayBuffer());
  if(audio.duration>30 || audio.numberOfChannels>2)throw Error("length");
  const mono=audio.getChannelData(0).slice();
  if(audio.numberOfChannels===2){
    const other=audio.getChannelData(1);
    for(let i=0;i<mono.length;i++)mono[i]=(mono[i]+other[i])/2;
  }
  const samples=cleanReference(mono);
  const down=new OfflineAudioContext(1,Math.round(samples.length*2/3),16000);
  const source=down.createBufferSource();
  source.buffer=down.createBuffer(1,samples.length,24000);
  source.buffer.copyToChannel(samples,0);
  source.connect(down.destination);source.start();
  const waveform=(await down.startRendering()).getChannelData(0);
  return {pcm:as64(encodePcm(samples,24000,false)), wav:as64(encodePcm(waveform,16000,true)),
    url:URL.createObjectURL(new Blob([encodePcm(samples,24000,true)],{type:"audio/wav"}))};
}
