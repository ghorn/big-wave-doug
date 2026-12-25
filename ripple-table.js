import {wasm} from './native.js';
import {rippleRequest} from './ripple-mode.js';

async function load(){
  const name=rippleRequest===1?'bay-mean.bin':'bay-full.bin';
  const url=new URL(name,import.meta.url);
  try{
    let data;
    if(url.protocol==='file:'){
      const fs=await import(String('node:fs/promises'));
      data=await fs.readFile(url);
    }else{
      const response=await fetch(url);
      if(!response.ok)return false;
      data=new Uint8Array(await response.arrayBuffer());
    }
    if(!wasm.open_ripple_loaded(rippleRequest,data.byteLength))return false;
    new Uint8Array(wasm.memory.buffer,wasm.open_ripple_table(),data.byteLength).set(data);
    return true;
  }catch{
    return false;
  }
}

export const rippleAvailable=rippleRequest!==0&&await load();
