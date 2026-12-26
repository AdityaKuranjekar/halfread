// Written after test W, to see which message was dropped. Not part of the plan. Usage: node w_which_message.mjs
import {readFileSync} from "node:fs";import {build,prompt} from "../docs/contract.js";
const src=readFileSync(new URL("w_ollama_other_ways.mjs",import.meta.url),"utf8");const teams=eval(/teams = (\[.*?\]), jobs/.exec(src)[1]),jobs=eval(/jobs = (\[.*?\]);/.exec(src)[1]);
const NOTES=Array.from({length:90},(_,i)=>`${teams[i%6]} club: ${jobs[(i*5+(i/6|0))%6]} before the open day; somebody will bring biscuits and tea.`).join("\n");
const c=build(21001,"S"),M=[{role:"user",content:`Here is our contract. I will ask about it later.\n\n${c.text}`},{role:"assistant",content:"Thank you. I have the contract."},{role:"user",content:`Also keep these meeting notes.\n\n${NOTES}`},{role:"assistant",content:"Thank you. I have the notes."},{role:"user",content:prompt(c)}];
const go=async(n,messages,extra={},num_ctx=8192)=>{const r=await fetch("http://localhost:11434/api/chat",{method:"POST",body:JSON.stringify({model:"qwen3.5:4b",stream:false,think:false,options:{temperature:0,seed:1,num_predict:60,num_ctx},messages,...extra})});const j=await r.json();console.log(n,r.status,j.prompt_eval_count,JSON.stringify(j.error??j.message.content).slice(0,200))};
await go("as tested",M);await go("without message 1",M.slice(1));await go("without messages 1-2",M.slice(2));await go("truncate:false",M,{truncate:false});
await go("asked directly",[...M.slice(0,4),{role:"user",content:"Which contract did I give you at the start of this chat, and who are the parties?"}]);
